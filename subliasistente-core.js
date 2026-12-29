/* subliasistente-core.js · R288 — SubliAsistente 2.0 · lógica compartida (web, APK, extensión y servidor).
   Sin dependencias ni datos de clientes. En el navegador queda en window.SubliAsistenteCore; en Node, module.exports. */
(function (root) {
  'use strict';
  var VARIABLES = ['nombre', 'plataforma', 'precio', 'duracion', 'vencimiento', 'limite', 'vendedor'];
  var VACIAS = ['una', 'con', 'por', 'que', 'los', 'las', 'del', 'para', 'como', 'esta', 'mas', 'muy'];
  var TONOS_ASESOR = ['amable', 'profesional', 'empatico', 'firme', 'comercial'];
  var MODOS_ASESOR = ['mejorar', 'recomendar', 'analizar', 'entrenar'];

  function norm(s) { return String(s == null ? '' : s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim(); }

  // Orden: comando exacto > comando que empieza igual > título > sinónimos > cuerpo (guía p. 5)
  function puntaje(r, q) {
    if (!q) return 1;
    var cmd = norm(r.cmd);
    if (q.charAt(0) === '/') { var c = q.slice(1); return cmd === c ? 1000 : (c && cmd.indexOf(c) === 0 ? 200 : 0); }
    if (cmd === q) return 900;
    var tit = norm(r.title), keys = norm(r.keys), cuerpo = norm((r.texts || [])[1] || (r.texts || [])[0] || '');
    var s = 0;
    if (tit === q) s += 500; else if (tit.indexOf(q) >= 0) s += 120;
    if (keys.indexOf(q) >= 0) s += 80;
    if (cmd.indexOf(q) === 0) s += 60;
    var palabras = q.split(/[^a-z0-9ñ]+/).filter(function (w) { return w.length > 2 && VACIAS.indexOf(w) < 0; });
    var tw = (tit + ' ' + cmd).split(/[^a-z0-9ñ]+/), kw = keys.split(/[^a-z0-9ñ]+/);
    palabras.forEach(function (w) {
      if (tw.indexOf(w) >= 0) s += 30; else if (tit.indexOf(w) >= 0 || cmd.indexOf(w) >= 0) s += 14;
      if (kw.indexOf(w) >= 0) s += 18; else if (keys.indexOf(w) >= 0) s += 8;
      if (cuerpo.indexOf(w) >= 0) s += 2;
    });
    return s;
  }
  function buscar(lista, consulta) {
    var q = norm(consulta);
    return (lista || []).map(function (r) { return [r, puntaje(r, q)]; })
      .filter(function (x) { return x[1] > 0; })
      .sort(function (a, b) { return b[1] - a[1] || String(a[0].cmd).localeCompare(String(b[0].cmd)); })
      .map(function (x) { return x[0]; });
  }

  // Personaliza {variables}. El precio solo entra si viene verificado (con fuente y vigencia).
  function personalizar(texto, datos) {
    datos = datos || {};
    return String(texto || '').replace(/\{(\w+)\}/g, function (m, k) {
      if (k === 'precio') {
        var p = datos.precio;
        if (!p || !p.verificado || !(Number(p.monto) > 0)) return m;
        return 'L' + Number(p.monto).toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
      }
      var v = datos[k]; return v == null || String(v).trim() === '' ? m : String(v).trim();
    });
  }
  function pendientes(texto) { var out = []; String(texto || '').replace(/\{(\w+)\}/g, function (m, k) { if (out.indexOf(k) < 0) out.push(k); return m; }); return out; }
  function puedeCopiar(texto) { var p = pendientes(texto); return { ok: !p.length, faltan: p }; }

  // Validación del banco v2 (16 categorías, textos por tono, comandos e IDs únicos, variables conocidas)
  function validarBanco(j) {
    var errores = [];
    if (!j || j.version !== 2) errores.push('El archivo no es la versión 2.');
    var cats = (j && j.categorias) || [], tonos = (j && j.tonos) || [], rs = (j && j.respuestas) || [];
    if (!Array.isArray(rs) || !rs.length) errores.push('No trae respuestas.');
    var ids = {}, cmds = {}, duplicados = [];
    rs.forEach(function (r, i) {
      var donde = 'Fila ' + (i + 1) + (r && r.cmd ? ' (/' + r.cmd + ')' : '');
      if (!r || typeof r.id !== 'string' || !/^[-a-z0-9]{2,60}$/.test(r.id)) errores.push(donde + ': id no válido.');
      if (!r || typeof r.cmd !== 'string' || !/^[a-z0-9-]{1,40}$/.test(r.cmd)) errores.push(donde + ': comando no válido.');
      if (!r || !Number.isInteger(r.cat) || !cats[r.cat]) errores.push(donde + ': categoría no válida.');
      if (!r || typeof r.title !== 'string' || !r.title.trim() || r.title.length > 120) errores.push(donde + ': título no válido.');
      if (!r || !Array.isArray(r.texts) || r.texts.length !== tonos.length || r.texts.some(function (t) { return typeof t !== 'string' || !t.trim() || t.length > 600; })) errores.push(donde + ': textos por tono incompletos.');
      (r && r.texts || []).forEach(function (t) { pendientes(t).forEach(function (k) { if (VARIABLES.indexOf(k) < 0) errores.push(donde + ': variable desconocida {' + k + '}.'); }); });
      if (r && ids[r.id]) duplicados.push('id ' + r.id); if (r && cmds[r.cmd]) duplicados.push('/' + r.cmd);
      if (r) { ids[r.id] = 1; cmds[r.cmd] = 1; }
    });
    if (duplicados.length) errores.push('Duplicados: ' + duplicados.slice(0, 10).join(', '));
    return { ok: !errores.length, errores: errores.slice(0, 50), total: rs.length, textos: rs.reduce(function (t, r) { return t + ((r && r.texts) || []).length; }, 0) };
  }

  // Quita datos privados antes de mandar texto al asesor IA (guía p. 9)
  function depurar(texto) {
    var t = String(texto || '').slice(0, 4000), quitados = 0;
    var reglas = [
      [/https?:\/\/\S+/gi, '[enlace]'],
      [/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[correo]'],
      [/\b(?:\d[ -]?){13,19}\b/g, '[número]'],
      [/(?:\+?\d{1,3}[ -]?)?\(?\d{3,4}\)?[ -]?\d{3,4}[ -]?\d{3,4}\b/g, '[teléfono]'],
      [/\b\d{4}[ -]\d{4}\b/g, '[teléfono]'],
      [/\b(clave|contrase(?:ñ|n)a|password|pass|pin|c(?:o|ó)digo)\s*[:=]?\s*\S+/gi, '$1 [oculto]'],
      [/\b\d{4,8}\b/g, '[código]']
    ];
    reglas.forEach(function (r) { t = t.replace(r[0], function () { quitados++; return r[1].replace('$1', arguments[1] || ''); }); });
    return { texto: t, quitados: quitados };
  }

  // Contrato del asesor (contrato.json)
  var INTENCIONES = ['saludo', 'compra', 'soporte', 'renovacion', 'reclamo', 'otro'];
  function validarContrato(o) {
    if (!o || typeof o !== 'object' || Array.isArray(o)) return 'No es un objeto.';
    var req = { respuesta: 450, observacion: 300, nota: 350, siguiente: 220 };
    for (var k in req) { if (typeof o[k] !== 'string') return 'Falta ' + k + '.'; if (o[k].length > req[k]) return k + ' muy largo.'; }
    if (INTENCIONES.indexOf(o.intencion) < 0) return 'Intención no válida.';
    if (!Array.isArray(o.fuentes) || o.fuentes.some(function (f) { return typeof f !== 'string'; })) return 'Fuentes no válidas.';
    if (typeof o.revision !== 'boolean') return 'Falta revision.';
    var extra = Object.keys(o).filter(function (k2) { return ['respuesta', 'intencion', 'observacion', 'nota', 'siguiente', 'fuentes', 'revision'].indexOf(k2) < 0; });
    if (extra.length) return 'Campos de más: ' + extra.join(', ');
    if (!o.respuesta.trim()) return 'Respuesta vacía.';
    return '';
  }

  // Lo que nunca debe salir en el texto para el cliente aunque lo proponga la IA
  function respuestaSegura(texto) {
    var t = norm(texto);
    if (/(envie|mande|compart\w*|pase\w*)\s+(me\s+)?(su\s+|la\s+|el\s+)?(clave|contrasena|codigo|qr|pin)/.test(t)) return false;
    if (/pago (confirmado|acreditado)|ya (se )?acredito/.test(t)) return false;
    return true;
  }

  var api = { VARIABLES: VARIABLES, TONOS_ASESOR: TONOS_ASESOR, MODOS_ASESOR: MODOS_ASESOR, INTENCIONES: INTENCIONES,
    norm: norm, puntaje: puntaje, buscar: buscar, personalizar: personalizar, pendientes: pendientes, puedeCopiar: puedeCopiar,
    validarBanco: validarBanco, depurar: depurar, validarContrato: validarContrato, respuestaSegura: respuestaSegura };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.SubliAsistenteCore = api;
})(typeof window !== 'undefined' ? window : this);
