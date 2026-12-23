/* alianzas-web.js · R215 — Sublichat Web › Finanzas › Alianzas (Centro de alianzas, solo Sublicuentas).
   Lee y opera contra /api/alianza con la sesión normal de Sublichat (el interceptor pone el token).
   Sublicuentas ve TODO de Publinexthn; aquí pone y corrige costos, revisa pérdidas, reintenta el libro y cierra
   sesiones. El pago real de cada corte se registra en Finanzas › Pendientes (cuenta por cobrar «Publinexthn»). */
(function () {
  'use strict';
  if (window.SublichatAlianzasWeb) return;
  var ALZ = 'publinexthn';
  function esc(v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function fecha(ymd) { if (!ymd) return '—'; var t = String(ymd); if (t.indexOf('T') > 0) t = new Date(t).toLocaleDateString('en-CA', { timeZone: 'America/Tegucigalpa' }); var x = t.slice(0, 10).split('-'); return x[2] + '/' + x[1] + '/' + x[0]; }
  function corteNombre(id) { var m = /^(\d{4})-(\d{2})-([AB])$/.exec(id || ''); if (!m) return id || ''; return (m[3] === 'A' ? '1–15 ' : '16–fin ') + ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'][+m[2] - 1] + ' ' + m[1]; }
  function hoyHN() { return new Date().toLocaleDateString('en-CA', { timeZone: 'America/Tegucigalpa' }); }
  function corteAnterior() { var p = hoyHN().split('-').map(Number); if (p[2] > 15) return p[0] + '-' + String(p[1]).padStart(2, '0') + '-A'; return p[1] === 1 ? (p[0] - 1) + '-12-B' : p[0] + '-' + String(p[1] - 1).padStart(2, '0') + '-B'; }

  function api(accion, datos) {
    // R241 · en la APK la llamada la hace la app (con su sesión de Firebase); en la web, el interceptor pone el token
    var CFG = window.AlianzasConfig || {};
    if (typeof CFG.post === 'function') return Promise.resolve(CFG.post(Object.assign({ accion: accion, allianceId: ALZ }, datos || {}))).then(function (j) { if (!j || j.ok === false) throw new Error((j && j.error) || 'No se pudo completar.'); return j; });
    return fetch('/api/alianza', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(Object.assign({ accion: accion, allianceId: ALZ }, datos || {})) })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok || j.ok === false) throw new Error(j.error || 'No se pudo completar.'); return j; }); });
  }

  var host = null, sub = 'resumen', datos = null, error = '', entregando = '';
  var SUBS = [['resumen', 'Resumen'], ['entregar', 'Entregar cuenta'], ['nuestras', 'Cuentas Sublicuentas'], ['ventas', 'Ventas para Diana'], ['pedidos', 'Pedidos'], ['renovaciones', 'Renovaciones'], ['movimientos', 'Movimientos de Diana'], ['completas', 'Cuentas completas'], ['costos', 'Costos'], ['cortes', 'Cortes'], ['clientes', 'Clientes'], ['sorteos', 'Sorteos'], ['sesiones', 'Accesos']];

  function cargar() {
    datos = null; error = ''; pintar();
    var p;
    if (sub === 'resumen') p = Promise.all([api('tablero'), api('ver_corte')]).then(function (r) { return { t: r[0], c: r[1] }; });
    else if (sub === 'costos') p = Promise.all([api('mi_negocio'), api('listar_cobros'), api('listar_cargos'), api('listar_cuentas'), api('ver_tabla_diana')]).then(function (r) { return { n: r[0], cobros: r[1].cobros.filter(function (x) { return !x.corteId; }), cg: r[2], ctas: r[3], tb: r[4] }; });
    else if (sub === 'cortes') p = Promise.all([api('listar_cortes'), api('ver_corte', { periodoId: corteAnterior() }), api('ver_corte'), api('listar_cobros').catch(function () { return { cobros: [] }; })]).then(function (r) { return { l: r[0], ant: r[1], act: r[2], sinCosto: r[3].cobros.filter(function (x) { return !x.corteId && !x.costoVerificado; }) }; });
    else if (sub === 'pedidos') p = api('listar_pedidos');
    else if (sub === 'movimientos') p = api('movimientos_diana'); // R257
    else if (sub === 'completas') p = api('cuentas_completas'); // R263
    else if (sub === 'nuestras') p = api('cuentas_sin_amarrar'); // R267
    else if (sub === 'entregar') p = Promise.all([api('listar_clientes'), api('inventario_libre'), api('cuentas_entregadas')]).then(function (r) { enF.cuentas = null; enF.plat = ''; return { cl: r[0].clientes.filter(function (c) { return c.estado === 'activo'; }), plats: r[1].plataformas, ent: r[2].entregas }; }); // R241
    else if (sub === 'renovaciones') p = Promise.all([api('tablero'), api('listar_cobros')]).then(function (r) { return { t: r[0], cobros: r[1].cobros }; }); // R237
    else if (sub === 'ventas') p = Promise.all([api('listar_clientes'), api('listar_combos'), api('listar_cobros', { pendientes: true })]).then(function (r) { return { cl: r[0].clientes.filter(function (c) { return c.estado === 'activo'; }), combos: r[1].combos, pend: r[2].cobros }; });
    else if (sub === 'sorteos') p = api('listar_sorteos');
    else if (sub === 'clientes') p = Promise.all([api('listar_clientes'), api('listar_lotes')]).then(function (r) { return { total: r[0].total, clientes: r[0].clientes, lotes: r[1].lotes }; });
    else p = Promise.all([api('listar_sesiones'), api('telegram_estado'), api('estado_alianza'), api('estado_usuario_alianza').catch(function () { return null; })]).then(function (r) { return { sesiones: r[0].sesiones, tg: r[1].vinculos, est: r[2], usr: r[3] }; });
    p.then(function (r) { datos = r; }).catch(function (e) { error = e.message; }).then(pintar);
  }

  function fila(a, b) { return '<div class="pw-row al-fila"><span>' + a + '</span><b>' + b + '</b></div>'; }
  // R275 · una sola cifra: «Diana paga» y de dónde sale (ventas que registró + cuentas completas + clientes en cuentas Sublicuentas)
  // R280 · revisar un corte cerrado: qué ventas llevaron tabla estando en una cuenta completa, y rebajarlo en el corte que corre
  var revDobles = null;
  function doblesHtml(v) { var hay = v.dobles.length;
    return '<div class="fz-card" style="margin-top:10px;border:2px solid #111"><h3>Doble cobro · ' + esc(corteNombre(v.periodoId)) + '</h3>' +
      (hay ? '<p class="fz-sub">Estas ventas llevaron precio de tabla aunque el cliente está en una cuenta completa de Diana (esa cuenta ya la paga entera):</p><table class="pw-t"><thead><tr><th>Cliente</th><th>Cuenta</th><th class="n">Cobró</th><th class="n">Se le cobró de más</th></tr></thead><tbody>' +
        v.dobles.map(function (x) { return '<tr><td>' + esc(x.cliente) + '<small> ' + fecha(x.fechaCobro) + '</small></td><td>' + esc(x.plataforma) + '<br><small>' + esc(x.correo) + ' · cuenta ' + esc(x.cuentaPrecio) + '</small></td><td class="n">' + esc(x.cobrado) + '</td><td class="n"><b>' + esc(x.deMas) + '</b></td></tr>'; }).join('') +
        '</tbody></table>' + fila('Diana pagó en ese corte', esc(v.aPagar)) + fila('<b>Se le cobró de más</b>', '<b class="al-rojo">' + esc(v.total) + '</b>') + fila('Lo correcto era', '<b>' + esc(v.quedaba) + '</b>') +
        (v.ajusteAplicado ? '<p class="fz-sub">✅ Ajuste ya aplicado: ' + esc(v.ajusteAplicado.monto) + ' se rebaja en ' + esc(corteNombre(v.ajusteAplicado.periodoAplica)) + '.</p>' : '<button type="button" class="fz-btn" data-al-ajustar="' + esc(v.periodoId) + '">Rebajarle ' + esc(v.total) + ' en el corte que corre</button>')
        : '<p class="fz-sub">✅ Ese corte no tiene doble cobro.</p>') + ' <button type="button" class="fz-btn sec" data-al-dobles-cerrar>Cerrar</button></div>'; }
  function resumenCorte(r) { var d = r.desglose; if (!d) return resumenCorteViejo(r);
    var lista = function (t) { return (r.cargos || []).filter(function (c) { return c.reparto === 'diana' && c.tipo === t; }).map(function (c) { return fila(esc(c.descripcion), esc(c.costo)); }).join(''); };
    var grupo = function (tit, g, det) { if (!g.n) return ''; return det ? '<details class="al-desp"><summary><b>' + tit + '</b> <small>' + g.n + '</small><span>' + esc(g.total) + '</span></summary>' + det + '</details>' : fila('<b>' + tit + '</b> <small>' + g.n + '</small>', esc(g.total)); };
    var ventasDet = (r.costosPorPlataforma || []).map(function (x) { return fila(esc(x.plataforma) + ' <small>' + x.ventas + ' venta' + (x.ventas === 1 ? '' : 's') + '</small>', esc(x.costo)); }).join('');
    return '<div class="al-pagar" style="display:flex;justify-content:space-between;align-items:baseline;border:2px solid #111;border-radius:12px;padding:12px 14px;margin:6px 0 10px"><span style="font-weight:700">Diana paga</span><b class="al-rojo" style="font-size:24px">' + esc(r.aPagar) + '</b></div>' +
      '<p class="fz-sub" style="margin:0 0 6px">Sale de esto (toque cada grupo para ver el detalle):</p>' +
      grupo('Ventas y renovaciones que registró', d.ventas, ventasDet) + grupo('Cuentas completas', d.completas, lista('cuenta_completa')) + grupo('Clientes en cuentas de Sublicuentas', d.sublicuentas, lista('cuenta_sublicuentas')) +
      (d.ajustes && d.ajustes.n ? d.ajustes.lista.map(function (a) { return fila('✅ ' + esc(a.descripcion), '<b>' + esc(a.monto) + '</b>'); }).join('') : '') +
      (d.otros && d.otros.total !== 'L0.00' ? fila('Otros', esc(d.otros.total)) : '') + fila('<b>Total</b>', '<b>' + esc(r.aPagar) + '</b>') +
      '<p class="fz-sub" style="margin:6px 0 0">Diana cobró ' + esc(r.ingresos) + ' a sus clientes (' + r.incluidos + ' cobros); eso es de ella y no suma aquí.</p>'; }
  function resumenCorteViejo(r) { return fila('Cobrado (' + r.incluidos + ')', esc(r.ingresos)) + fila('Costo de cuentas', esc(r.costos)) + fila('Ganancia', esc(r.utilidad)) + fila('Parte Diana', esc(r.parteDiana)) + fila('Parte Sublicuentas', esc(r.parteSublicuentas)) + (r.cargos || []).map(function (c) { return fila(esc(c.descripcion) + (c.reparto === '50/50' ? ' (50/50)' : ''), esc(c.costo)); }).join('') + fila('<b>Diana paga</b>', '<span class="al-rojo">' + esc(r.aPagar) + '</span>'); }

  // R241 · Entregar cuenta: estado del formulario y plazos
  var enF = { plat: '', cuentas: null };
  function enSumar(ymd, k) {
    var p = ymd.split('-').map(Number);
    if (k === 'd31') { var d = new Date(Date.UTC(p[0], p[1] - 1, p[2] + 31, 12)); return d.toISOString().slice(0, 10); }
    var n = Number(k.slice(1)), t = new Date(Date.UTC(p[0], p[1] - 1 + n, 1, 12)), ult = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0, 12)).getUTCDate();
    t.setUTCDate(Math.min(p[2], ult)); return t.toISOString().slice(0, 10);
  }
  function enCargarCuentas(plat) {
    var sel = host.querySelector('[data-en="inv"]'); if (!sel) return;
    enF.plat = plat; sel.disabled = true; sel.innerHTML = '<option value="">' + (plat ? 'Buscando cuentas libres…' : 'Primero elija el servicio') + '</option>';
    if (!plat) return;
    api('inventario_libre', { plataforma: plat }).then(function (r) {
      if (enF.plat !== plat) return;
      // R286 · siempre se puede escribir la cuenta a mano (la que se está creando en ese momento), con su costo
      sel.innerHTML = (r.cuentas.length ? '<option value="">— Elegir cuenta (' + r.cuentas.length + ' con espacio) —</option>' + r.cuentas.map(function (c) { return '<option value="' + esc(c.id) + '">' + esc(c.correo) + ' · ' + c.libres + ' libre' + (c.libres === 1 ? '' : 's') + ' de ' + c.capacidad + (c.proveedor ? ' · ' + esc(c.proveedor) : '') + '</option>'; }).join('') : '<option value="">No hay libres de ' + esc(r.nombre) + ' en el inventario</option>') +
        '<option value="__mano"' + (r.cuentas.length ? '' : ' selected') + '>✍️ Escribir la cuenta a mano</option>';
      sel.disabled = false; enMano();
    }).catch(function (e) { sel.innerHTML = '<option value="">' + esc(e.message) + '</option><option value="__mano">✍️ Escribir la cuenta a mano</option>'; sel.disabled = false; enMano(); });
  }

  function enMano() { var sel = host.querySelector('[data-en="inv"]'), box = host.querySelector('[data-en-mano]'); if (box) box.hidden = !(sel && sel.value === '__mano'); }
  // R251 · Disney, HBO Max, Prime Video y Crunchyroll se entregan con PIN de perfil; en Netflix VIP el PIN es opcional
  function pinTexto(plat) { var p = String(plat || '').toLowerCase(); if (/disney|hbo|max|prime|crunchy/.test(p)) return 'PIN del perfil <small>(' + (/disney/.test(p) ? 'Disney' : /hbo|max/.test(p) ? 'HBO Max' : /prime/.test(p) ? 'Prime Video' : 'Crunchyroll') + ' lleva PIN)</small>'; return 'PIN del perfil <small>(opcional' + (/vip/.test(p) ? ', VIP' : '') + ')</small>'; }
  function pinLleva(plat) { return /disney|hbo|max|prime|crunchy/.test(String(plat || '').toLowerCase()); }

  // R263 · Cuentas completas de Diana: usted pone precio mensual y fecha; entran al corte cuando les toca renovar
  var ccF = { edit: null, pre: null };
  // R273 · buscador de Cuentas completas y Correos en las fichas (correo, plataforma, cliente o código PUB)
  var ccQ = '';
  var ccNorm = function (t) { return String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, ''); };
  var ccVe = function (txt) { var q = ccNorm(ccQ).trim(); return !q || q.split(/\s+/).every(function (w) { return txt.indexOf(w) >= 0; }); };
  function ccFiltrar() { if (!host) return; var tot = { c: 0, d: 0 };
    host.querySelectorAll('[data-ccq]').forEach(function (el) { var ve = ccVe(el.getAttribute('data-ccq')); el.hidden = !ve; if (ve) tot[el.getAttribute('data-ccg')]++; });
    ['c', 'd'].forEach(function (g) { var n = host.querySelector('[data-ccn="' + g + '"]'); if (n) n.textContent = ccQ.trim() ? tot[g] + ' encontrada(s)' : ''; }); }
  // R270 · reemplazar correo y/o clave de una cuenta en TODAS las fichas de clientes de Diana que la usan
  var rcF = null;
  function rcForm(d) { return '<div class="fz-form al-venta" style="margin-top:10px" data-rc-form><label>Correo nuevo <small>(déjelo igual si solo cambia la clave)</small><input data-rc="correo" value="' + esc(d.correo) + '" autocomplete="off"></label>' +
      '<label>Clave nueva<input data-rc="clave" autocomplete="off" placeholder="Clave de la cuenta"></label><label class="w2">Motivo <small>(opcional)</small><input data-rc="motivo" placeholder="Ej. la cuenta se cayó"></label>' +
      '<div class="w2"><button type="button" class="fz-btn" data-rc-ok>Cambiar en las ' + d.perfiles + ' ficha(s)</button> <button type="button" class="fz-btn sec" data-rc-cancel>Cancelar</button></div></div>'; }
  function ccForm() { var e = ccF.edit || ccF.pre || {};
    return '<div class="fz-card" id="ccForm"><h3>' + (ccF.edit ? 'Editar cuenta completa' : 'Agregar cuenta completa') + '</h3><div class="fz-form al-venta">' +
      '<label>Plataforma<input data-cc="plataforma" list="ccPl" value="' + esc(e.plataforma || '') + '" placeholder="Netflix VIP"><datalist id="ccPl">' + ['Netflix VIP', 'Netflix', 'Disney+', 'HBO Max', 'Prime Video', 'Crunchyroll', 'Paramount+', 'Spotify', 'YouTube', 'ViX'].map(function (n) { return '<option value="' + n + '">'; }).join('') + '</datalist></label>' +
      '<label>Correo de la cuenta<input data-cc="correo" value="' + esc(e.correo || '') + '" autocomplete="off"></label>' +
      '<label>Clave <small>(opcional)</small><input data-cc="clave" value="' + esc(e.clave || '') + '" autocomplete="off"></label>' +
      '<label>Perfiles que trae<input data-cc="capacidad" inputmode="numeric" value="' + esc(String(e.capacidad || '')) + '" placeholder="5"></label>' +
      '<label>Diana le paga al mes (L)<input data-cc="precio" inputmode="decimal" value="' + (e.precioValor != null ? e.precioValor : '') + '" placeholder="75"></label>' +
      '<label>Renueva el<input type="date" data-cc="vence" value="' + esc(e.vence || '') + '"></label>' +
      (ccF.edit ? '<p class="fz-sub w2">🔁 Si cambia el correo o la clave (reemplazo), se cambia también en las fichas y enlaces de todos los clientes que usan esta cuenta.</p>' : '') +
      '<div class="w2"><button type="button" class="fz-btn" data-cc-ok>' + (ccF.edit ? 'Guardar cambios' : 'Agregar cuenta') + '</button>' + (ccF.edit || ccF.pre ? ' <button type="button" class="fz-btn sec" data-cc-cancel>Cancelar</button>' : '') + '</div></div></div>'; }
  function ccHtml() { var r = datos;
    return ccForm() + '<div class="fz-card" style="padding:12px 16px"><input type="search" data-cc-q value="' + esc(ccQ) + '" placeholder="🔎 Buscar por correo, plataforma, cliente o código (PUB-0001)…" autocomplete="off" style="width:100%;box-sizing:border-box;padding:10px 12px;border:1px solid #d1d5db;border-radius:10px;font-size:15px;background:#fff"></div>' +
      '<div class="fz-card"><h3>Cuentas completas de Diana <small>' + r.cuentas.filter(function (c) { return c.estado === 'activa'; }).length + ' · ' + esc(r.totalMensual) + ' al mes</small></h3><p class="fz-sub">Cada cuenta entra completa al corte (15 o último) en que le toca renovar, tenga o no perfiles vendidos. Al cerrar el corte la fecha avanza sola un mes. Los perfiles de adentro son de Diana: no pagan tabla.</p>' +
      '<p class="fz-sub" data-ccn="c"></p>' + (r.cuentas.length ? '<div class="rz-lista">' + r.cuentas.map(function (c, i) {
        var qc = ccNorm([c.plataforma, c.correo, c.estado === 'activa' ? '' : 'baja'].concat(c.perfiles.map(function (p) { return p.codigo + ' ' + p.nombre; })).join(' '));
        return '<div class="rz-item" data-ccg="c" data-ccq="' + esc(qc) + '"' + (ccVe(qc) ? '' : ' hidden') + (c.estado !== 'activa' ? ' style="opacity:.55"' : '') + '><div class="rz-fila"><div class="rz-info"><b>' + esc(c.plataforma) + '</b> · ' + esc(c.correo) + (c.estado !== 'activa' ? ' <span class="rz-chip">de baja</span>' : '') +
          '<div class="rz-det">' + (c.capacidad - c.libres) + '/' + c.capacidad + ' perfiles · ' + c.perfiles.map(function (p) { return esc(p.codigo + ' ' + p.nombre); }).join(', ') + '</div>' +
          '<div class="rz-det">Renueva <b' + (c.vencida ? ' style="color:#dc2626"' : '') + '>' + fecha(c.vence) + '</b> · Diana paga <b>' + esc(c.precio) + '</b> al mes</div></div>' +
          (c.estado === 'activa' ? '<div class="rz-btns"><button type="button" class="fz-btn sec sm" data-cc-ed="' + i + '">✏️ Editar</button><button type="button" class="fz-btn sec sm" data-cc-baja="' + i + '">Dar de baja</button></div>' : '') + '</div></div>';
      }).join('') + '</div>' : '<p class="fz-sub">Todavía no hay cuentas completas.</p>') + '</div>' +
      (r.detectadas && r.detectadas.length ? '<div class="fz-card"><h3>Correos en las fichas de Diana <small>' + r.detectadas.length + '</small></h3><p class="fz-sub">Salen de los clientes que ella subió (Excel). Si alguno es una cuenta completa de ella, tóquelo para ponerle precio y fecha.</p><p class="fz-sub" data-ccn="d"></p><div class="rz-lista">' + r.detectadas.map(function (d, i) {
        var qd = ccNorm([d.plataforma, d.correo].concat((d.clientes || []).map(function (p) { return (p.codigo || '') + ' ' + (p.nombre || ''); })).join(' '));
        return '<div class="rz-item" data-ccg="d" data-ccq="' + esc(qd) + '"' + (ccVe(qd) ? '' : ' hidden') + '><div class="rz-fila"><div class="rz-info"><b>' + esc(d.plataforma) + '</b> · ' + esc(d.correo) + '<div class="rz-det">' + d.perfiles + ' perfil(es) con clientes' + ((d.clientes || []).length ? ' · ' + d.clientes.map(function (p) { return esc((p.codigo + ' ' + p.nombre).trim()); }).join(', ') : '') + '</div></div><div class="rz-btns"><button type="button" class="fz-btn sec sm" data-rc-abrir="' + i + '">🔁 Reemplazar</button><button type="button" class="fz-btn sec sm" data-cc-det="' + i + '">Hacer cuenta completa</button></div></div>' + (rcF === i ? rcForm(d) : '') + '</div>'; }).join('') + '</div></div>' : ''); }

  // R267 · Clientes de Diana en cuentas de Sublicuentas: lo que debe pagar sí o sí, y las cuentas nuestras que falta amarrar
  function amHtml() { var r = datos, debe = r.amarradas.filter(function (a) { return a.meses > 0; });
    return '<div class="fz-card"><h3>💰 Diana paga por cuentas Sublicuentas <small>corte ' + esc(r.periodoId) + '</small></h3>' +
      '<p class="fz-sub">Cada cliente de Diana que está en una cuenta suya del Inventario paga la tabla <b>cada mes que ocupa el puesto</b>, aunque Diana no registre la venta. Si ella ya registró la venta de ese cliente, esos meses no se cobran dos veces. Esto entra a su corte y, al cerrarlo, a Finanzas como cuenta por cobrar.</p>' +
      '<div class="pw-row al-fila"><span>Entra a este corte (' + debe.length + ')</span><b>' + esc(r.totalCorte) + '</b></div>' +
      (r.amarradas.length ? '<div class="rz-lista">' + r.amarradas.map(function (a) {
        var est = a.sinTabla ? '<span class="rz-chip">sin precio en la tabla</span>' : a.meses > 0 ? '<b>' + esc(a.debe) + '</b>' + (a.meses > 1 ? ' <small>(' + a.meses + ' meses)</small>' : '') : '<span class="rz-chip">pagado hasta ' + fecha(a.desde) + '</span>';
        return '<div class="rz-item"><div class="rz-fila"><div class="rz-info"><b>' + esc(a.codigo) + ' ' + esc(a.nombre) + '</b> · ' + esc(a.plataforma) + '<div class="rz-det">' + esc(a.correo) + (a.precioMes ? ' · ' + esc(a.precioMes) + ' al mes' : '') + (a.meses > 0 ? ' · desde ' + fecha(a.desde) : '') + '</div></div><div>' + est + '</div></div></div>'; }).join('') + '</div>' : '<p class="fz-sub">Todavía no hay clientes de Diana en cuentas de Sublicuentas.</p>') + '</div>' +
      '<div class="fz-card"><h3>📌 Cuentas nuestras sin amarrar <small>' + r.sinAmarrar.length + '</small></h3>' +
      '<p class="fz-sub">Correos de las fichas de Diana que son de su Inventario pero no ocupan su puesto (se pusieron a mano o vinieron del Excel). Al <b>Amarrar</b>, el puesto se rebaja en el Inventario y desde hoy entra al corte de Diana.</p>' +
      (r.sinAmarrar.length ? '<div class="rz-lista">' + r.sinAmarrar.map(function (a, i) { var llena = a.libres < 1 && !a.yaEnInventario;
        return '<div class="rz-item"><div class="rz-fila"><div class="rz-info"><b>' + esc(a.codigo) + ' ' + esc(a.nombre) + '</b> · ' + esc(a.plataforma) + (a.perfil ? ' · perfil ' + esc(a.perfil) : '') +
          '<div class="rz-det">' + esc(a.correo) + ' · ' + a.ocupados + '/' + a.capacidad + ' ocupados' + (llena ? ' <span class="rz-chip" style="color:#b45309">llena</span>' : '') + (a.yaEnInventario ? ' · ya aparece en el Inventario' : '') + '</div>' +
          (a.dianaPaga ? '<div class="rz-det">Diana pagará <b>' + esc(a.dianaPaga) + '</b> ' + (a.unidad === 'mes' ? 'al mes' : 'por plan') + '</div>' : '<div class="rz-det">Esta plataforma no está en la tabla de Diana</div>') + '</div>' +
          '<div class="rz-btns"><button type="button" class="fz-btn sm" data-am="' + i + '"' + (llena ? ' data-am-llena="1"' : '') + '>' + (llena ? 'Amarrar igual' : 'Amarrar') + '</button></div></div></div>'; }).join('') + '</div>' : '<p class="fz-sub">Todo está amarrado. 👍</p>') + '</div>'; }

  // R257 · Movimientos de Diana (correo sí, clave nunca)
  var MV_TIPOS = [['todos', 'Todos'], ['venta', 'Ventas'], ['renovacion', 'Renovaciones'], ['movido', 'Cuentas pasadas'], ['edicion', 'Cambios de cuenta'], ['fecha', 'Fechas cambiadas'], ['quitado', 'Quitados']];
  var MV_TXT = { venta: '🛒 Venta', renovacion: '🔄 Renovación', movido: '🔁 Pasó la cuenta', edicion: '✏️ Cambió', quitado: '🗑️ Quitó' };
  var mvF = { q: '', qc: '', t: 'todos' };
  function mvLista() {
    var q = mvF.q.trim().toLowerCase();
    var xs = datos.movimientos.filter(function (m) { return (mvF.t === 'todos' || m.tipo === mvF.t || (mvF.t === 'fecha' && m.fechaNueva)) && (!q || [m.cliente, m.destino, m.plataforma, m.correo, m.correoNuevo].join(' ').toLowerCase().indexOf(q) >= 0); });
    if (!xs.length) return '<p class="fz-sub">Nada todavía.</p>';
    return '<div class="rz-lista">' + xs.slice(0, 200).map(function (m) {
      var det = m.tipo === 'movido' ? 'De <b>' + esc(m.cliente) + '</b> a <b>' + esc(m.destino || '—') + '</b>' : m.tipo === 'edicion' ? esc(m.cliente) + ' · cambió ' + esc((m.cambios || []).join(', ')) + (m.correoNuevo ? ' · nuevo: ' + esc(m.correoNuevo) : '') + (m.fechaNueva ? '<br>📅 ' + esc(m.fechaAntes || '—') + ' → <b>' + esc(m.fechaNueva) + '</b>' + (m.alargoSinVenta ? ' <span class="rz-chip" style="background:#fee2e2;color:#b91c1c">alargó sin venta</span>' : '') : '') : esc(m.cliente);
      var plata = m.precio ? '<div class="rz-det">Cobró <b>' + esc(m.precio) + '</b>' + (m.paraSublicuentas ? ' · le toca a usted <b>' + esc(m.paraSublicuentas) + '</b> · Diana gana ' + esc(m.ganaDiana) : ' · costo por verificar') + (m.meses ? ' · ' + m.meses + (m.meses === 1 ? ' mes' : ' meses') : '') + (m.cobrado ? '' : ' · <span class="rz-chip">pendiente de cobro</span>') + '</div>' : '';
      return '<div class="rz-item"><div class="rz-fila"><div class="rz-info"><b>' + (MV_TXT[m.tipo] || esc(m.tipo)) + '</b> · ' + esc(m.plataforma || '') + '<div class="rz-det">' + det + '</div>' + (m.correo ? '<div class="rz-det">📧 ' + esc(m.correo) + '</div>' : '') + (m.motivo ? '<div class="rz-det">Motivo: ' + esc(m.motivo) + '</div>' : '') + plata + '</div><div class="rz-det" style="text-align:right">' + fecha(String(m.at || '').slice(0, 10)) + '<br><small>' + esc(m.por) + '</small></div></div></div>';
    }).join('') + '</div>';
  }
  function mvCuentas() {
    var q = mvF.qc.trim().toLowerCase();
    var xs = datos.cuentas.filter(function (c) { return !q || [c.correo, c.cliente, c.plataforma].join(' ').toLowerCase().indexOf(q) >= 0; });
    if (!xs.length) return '<p class="fz-sub">Nada coincide.</p>';
    return '<table class="pw-t"><thead><tr><th>Correo</th><th>Lo tiene</th><th>Vence</th><th class="n">Le deja por mes</th></tr></thead><tbody>' + xs.slice(0, 300).map(function (c) {
      return '<tr><td>' + esc(c.correo) + '<br><small>' + esc(c.plataforma) + (c.perfil ? ' · perfil ' + esc(c.perfil) : '') + '</small></td><td>' + esc(c.cliente) + (c.desde ? '<br><small>desde ' + fecha(String(c.desde).slice(0, 10)) + '</small>' : '') + (c.antes.length ? '<br><small>antes: ' + esc(c.antes.join(', ')) + '</small>' : '') + '</td><td>' + fecha(c.vence) + '</td><td class="n"><b>' + esc(c.porMes || '—') + '</b></td></tr>';
    }).join('') + '</tbody></table>';
  }

  // R246 · Reemplazar cuenta: tabla con buscador y formulario en la misma fila
  var rzF = { q: '', abierta: '', modo: 'manual', cuentas: null, msg: null, pend: null, que: 'ambos' };
  function rzClave(x) { return x.clienteId + ':' + x.idx; }
  function rzTabla() {
    var q = rzF.q.trim().toLowerCase();
    var xs = datos.ent.filter(function (x) { return !q || [x.codigo, x.nombre, x.plataforma, x.correo, x.perfil].join(' ').toLowerCase().indexOf(q) >= 0; });
    if (!xs.length) return '<p class="fz-sub">Nada coincide con la búsqueda.</p>';
    // R248 · tarjetas (no tabla): el botón Editar siempre se ve, también en celular y en la APK
    return '<div class="rz-lista">' + xs.slice(0, 200).map(function (x) {
      var k = rzClave(x), abierta = rzF.abierta === k;
      return '<div class="rz-item' + (abierta ? ' rz-on' : '') + '"><div class="rz-fila"><div class="rz-info"><b>' + esc(x.codigo) + '</b> ' + esc(x.nombre) +
        '<div class="rz-det">' + esc(x.plataforma) + ' <small>· ' + esc(x.origen) + '</small> · vence ' + fecha(x.vence) + '</div>' +
        '<div class="rz-det">📧 ' + esc(x.correo || '—') + (x.perfil ? ' · perfil ' + esc(x.perfil) : '') + (x.reemplazadaAt ? ' <span class="rz-chip">✏️ Cambiada ' + fecha(x.reemplazadaAt) + '</span>' : '') + (x.visibilidad && x.visibilidad.modo !== 'plataforma' ? ' <span class="rz-chip">👁️ ' + esc(visTexto(x.visibilidad)) + '</span>' : '') + '</div></div>' +
        '<div class="rz-btns"><button type="button" class="fz-btn sec sm rz-btn" data-rz-msg="' + esc(k) + '">📲 Enviar a Diana</button><button type="button" class="fz-btn ' + (abierta ? 'sec ' : '') + 'sm rz-btn" data-rz-abrir="' + esc(k) + '">' + (abierta ? 'Cerrar' : '✏️ Editar') + '</button></div></div>' +
        (rzF.msg && rzF.msg.k === k ? rzMsgHtml(rzF.msg) : '') + (abierta ? rzForm(x) : '') + '</div>';
    }).join('') + '</div>' + (xs.length > 200 ? '<p class="fz-sub">Mostrando 200 de ' + xs.length + '. Use el buscador.</p>' : '');
  }
  // R249 · Mensaje de entrega para DIANA (su WhatsApp, nunca un grupo): accesos + enlace de la ficha del cliente
  function rzTexto(d, que) { // que: 'ambos' | 'acceso' | 'ficha' (R250)
    que = que || 'ambos';
    var tit = d.tipo === 'reemplazo' ? '🔁 Reemplazo de acceso ' : d.tipo === 'actualizacion' ? '✏️ Actualización de acceso ' : '🔥 Entrega de acceso ';
    var base = String((window.AlianzasConfig || {}).apiBase || location.origin).replace(/\/$/, '');
    var esCorreo = /@/.test(d.correo || '');
    var l = [tit + d.plataforma + (d.tipo === 'entrega' ? ' 🔥' : ''), '', '👤 Cliente: *' + d.nombre + '*'];
    if (que !== 'ficha') {
      l.push((esCorreo ? '📧 Correo: ' : '👤 Usuario: ') + (d.correo || '—'), '🔑 Contraseña: ' + (d.clave || '—'));
      if (d.perfil) l.push('🙋 Perfil: ' + d.perfil);
      if (d.pin) l.push('🔢 PIN: ' + d.pin);
      if (d.dispositivo) l.push('📺 Dispositivo: ' + d.dispositivo);
    }
    l.push('📅 Renovación: ' + (d.vence || '—'));
    if (que !== 'acceso' && d.token) l.push('', '🔗 Ficha del cliente:', base + '/c/' + d.token);
    l.push('', '🚨 Condiciones del servicio:', '📌 Garantía vigente durante el periodo contratado.', '', '🚀 Publinexthn');
    return l.join('\n');
  }
  function rzMsgHtml(m) {
    if (m.cargando) return '<div class="rz-msg"><p class="fz-sub">Armando el mensaje…</p></div>';
    if (m.error) return '<div class="rz-msg"><p class="fz-sub">' + esc(m.error) + '</p></div>';
    return '<div class="rz-msg"><div class="fz-sub" style="margin-bottom:6px">Mensaje para Diana' + (m.d.telefonoDiana ? ' · WhatsApp +' + esc(m.d.telefonoDiana) : '') + ' <small>(mándelo a ella directo, no a grupos)</small></div><div class="vz-chips" style="margin:0 0 8px">' + [['ambos', 'Acceso + ficha'], ['acceso', 'Solo acceso'], ['ficha', 'Solo ficha (enlace)']].filter(function (o) { return m.d.token || o[0] === 'acceso'; }).map(function (o) { return '<button type="button" class="vz-chip" data-rz-que="' + o[0] + '" aria-pressed="' + (rzQue(m) === o[0]) + '">' + o[1] + '</button>'; }).join('') + '</div><pre class="rz-pre">' + esc(rzTexto(m.d, rzQue(m))) + '</pre>' +
      '<div class="rz-btns" style="justify-content:flex-start"><button type="button" class="fz-btn sm" data-rz-wa>WhatsApp a Diana</button><button type="button" class="fz-btn sec sm" data-rz-copiar>Copiar mensaje</button>' + (m.d.token ? '<button type="button" class="fz-btn sec sm" data-rz-copiar-link>Copiar enlace de la ficha</button>' : '') + '<button type="button" class="fz-btn sec sm" data-rz-msg-cerrar>Cerrar</button></div></div>';
  }
  function rzQue(m) { return m.d && !m.d.token ? 'acceso' : (rzF.que || 'ambos'); }
  function rzAbrirMsg(x) {
    var k = rzClave(x); rzF.msg = { k: k, cargando: true }; var t0 = host.querySelector('[data-en-tabla]'); if (t0) t0.innerHTML = rzTabla();
    api('acceso_para_diana', { clienteId: x.clienteId, idx: x.idx }).then(function (d) { if (rzF.msg && rzF.msg.k === k) rzF.msg = { k: k, d: d }; })
      .catch(function (e) { if (rzF.msg && rzF.msg.k === k) rzF.msg = { k: k, error: e.message }; })
      .then(function () { var t = host.querySelector('[data-en-tabla]'); if (t) t.innerHTML = rzTabla(); var el = host.querySelector('.rz-msg'); if (el && el.scrollIntoView) el.scrollIntoView({ block: 'nearest' }); });
  }
  function rzCopiar(txt, ok) { var hecho = function () { alert(ok); }; if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(txt).then(hecho, function () { prompt('Copie el texto:', txt); }); else prompt('Copie el texto:', txt); }

  function rzForm(x) {
    var inv = rzF.modo === 'inventario';
    return '<div class="rz-form"><div class="rz-antes">Cuenta actual: <b>' + esc(x.correo || '—') + '</b>' + (x.perfil ? ' · perfil ' + esc(x.perfil) : '') + ' · vence ' + fecha(x.vence) + '</div>' +
      '<div class="rz-vis"><b>📅 Fecha de vencimiento</b><div class="fz-form al-venta"><label>Vence<input type="date" data-rz-fecha value="' + esc(x.vence || '') + '"></label><label>Motivo<input data-rz-fmot maxlength="200" placeholder="Ej.: se corrigió la fecha"></label></div><button type="button" class="fz-btn sec sm" data-rz-fechaok style="margin-top:6px">Guardar fecha</button></div>' + // R262
      visHtml(x.visibilidad) +
      '<div class="vz-chips" style="margin:8px 0">' + [['manual', '✏️ Editar correo, clave o PIN'], ['inventario', '🔁 Otra cuenta del Inventario']].map(function (m) { return '<button type="button" class="vz-chip" data-rz-modo="' + m[0] + '" aria-pressed="' + (rzF.modo === m[0]) + '">' + m[1] + '</button>'; }).join('') + '</div>' +
      '<div class="fz-form al-venta">' +
      (inv ? (x.platKey ? '<label class="w2">Cuenta nueva de ' + esc(x.plataforma) + '<select data-rz="inv" disabled><option>Buscando cuentas libres…</option></select></label>' : '<p class="fz-sub w2">Este servicio no está en el Inventario: use «Escribirla a mano».</p>')
        : '<label>Correo<input data-rz="correo" maxlength="120" autocomplete="off" value="' + esc(x.correo || '') + '"></label><label>Clave nueva<input data-rz="clave" maxlength="120" autocomplete="off" placeholder="Vacío = la misma si el correo no cambia"></label>') +
      '<label>Perfil <small>(opcional)</small><input data-rz="perfil" maxlength="60" value="' + esc(x.perfil || '') + '"></label>' +
      '<label>' + pinTexto(x.plataforma + ' ' + x.platKey) + '<input data-rz="pin" inputmode="numeric" maxlength="8" placeholder="' + (inv ? '1234' : 'Vacío = el mismo') + '"></label>' +
      '<label>Costo nuevo de la cuenta <small>(opcional, L)</small><input data-rz="costo" inputmode="decimal" placeholder="Igual que la anterior"></label>' +
      '<label>Motivo <small>(opcional)</small><input data-rz="motivo" maxlength="200" placeholder="Ej.: la cuenta se cayó"></label>' +
      '<div class="w2"><button type="button" class="fz-btn" data-rz-ok="' + esc(rzClave(x)) + '">Guardar</button></div></div></div>';
  }
  // R261 · Qué ve el cliente de Diana en su enlace (como en las fichas de Sublicuentas)
  var VIS_OPC = [['plataforma', 'Según la plataforma (normal)'], ['todos', 'Todos los datos'], ['correo_clave', 'Correo y clave'], ['solo_correo', 'Solo correo'], ['solo_pin', 'Solo PIN'], ['personalizado', 'Personalizado…']];
  function visHtml(v) { v = v || { modo: 'plataforma' };
    return '<div class="rz-vis"><b>👁️ Qué ve el cliente en su enlace</b><div class="fz-form al-venta"><label class="w2"><select data-rz-vis>' + VIS_OPC.map(function (o) { return '<option value="' + o[0] + '"' + (v.modo === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select></label></div>' +
      '<div class="rz-vis-c" data-rz-vis-c' + (v.modo === 'personalizado' ? '' : ' hidden') + '>' + [['correo', 'Correo'], ['clave', 'Clave'], ['pin', 'PIN']].map(function (k) { return '<label><input type="checkbox" data-rz-visc="' + k[0] + '"' + (v.modo !== 'personalizado' || v[k[0]] ? ' checked' : '') + '> ' + k[1] + '</label>'; }).join('') + '</div>' +
      '<button type="button" class="fz-btn sec sm" data-rz-visok style="margin-top:6px">Guardar qué ve</button></div>'; }
  function visTexto(v) { v = v || {}; return ({ plataforma: '', todos: 've todo', correo_clave: 've correo y clave', solo_correo: 've solo correo', solo_pin: 've solo PIN' })[v.modo] != null ? ({ plataforma: '', todos: 've todo', correo_clave: 've correo y clave', solo_correo: 've solo correo', solo_pin: 've solo PIN' })[v.modo] : 've: ' + ['correo', 'clave', 'pin'].filter(function (k) { return v[k]; }).join(', '); }

  function rzCargarInv() {
    var x = rzActual(); var sel = host.querySelector('[data-rz="inv"]'); if (!x || !sel || !x.platKey) return;
    var k = rzF.abierta;
    api('inventario_libre', { plataforma: x.platKey }).then(function (r) {
      if (rzF.abierta !== k) return; sel = host.querySelector('[data-rz="inv"]'); if (!sel) return;
      var cs = r.cuentas.filter(function (c) { return c.correo.toLowerCase() !== String(x.correo || '').toLowerCase(); });
      sel.innerHTML = cs.length ? '<option value="">— Elegir cuenta (' + cs.length + ' con espacio) —</option>' + cs.map(function (c) { return '<option value="' + esc(c.id) + '">' + esc(c.correo) + ' · ' + c.libres + ' libre' + (c.libres === 1 ? '' : 's') + ' de ' + c.capacidad + (c.proveedor ? ' · ' + esc(c.proveedor) : '') + '</option>'; }).join('') : '<option value="">No hay cuentas libres de ' + esc(r.nombre) + ': escríbala a mano</option>';
      sel.disabled = !cs.length;
    }).catch(function (e) { sel.innerHTML = '<option value="">' + esc(e.message) + '</option>'; });
  }
  function rzActual() { return (datos && datos.ent || []).filter(function (x) { return rzClave(x) === rzF.abierta; })[0] || null; }
  function rzRepintar() { var t = host.querySelector('[data-en-tabla]'); if (t) t.innerHTML = rzTabla(); if (rzF.modo === 'inventario') rzCargarInv(); }

  // R239 · Vencimientos con filtros y colores (estado, nombre, servicio, fechas); el filtro se conserva al actualizar
  var VZ_EST = [['urg', 'Urgentes'], ['vencido', 'Vencidos'], ['hoy', 'Vence hoy'], ['manana', 'Mañana'], ['semana', 'Próximos 7 días'], ['mes', 'Próximos 30 días'], ['todos', 'Todos']];
  var vzF = { est: 'urg', q: '', sv: '', desde: '', hasta: '' };
  function vzLista() {
    var t = datos.t, hoy = t.hoy, base = t.vencimientos || [].concat(t.enRiesgo || [], t.vencen30 || t.vencenPronto || []);
    return base.map(function (v) { var d = Math.round((new Date(v.vence + 'T12:00:00Z') - new Date(hoy + 'T12:00:00Z')) / 864e5);
      var e = d < 0 ? ['vencido', 'Venció hace ' + (-d) + ' d'] : d === 0 ? ['hoy', 'Vence hoy'] : d === 1 ? ['manana', 'Mañana'] : d <= 7 ? ['semana', 'En ' + d + ' días'] : d <= 30 ? ['mes', 'En ' + d + ' días'] : ['ok', 'En ' + d + ' días'];
      return Object.assign({}, v, { dias: d, est: e[0], estTxt: e[1] }); });
  }
  function vzPasa(v, k) { return k === 'todos' || (k === 'urg' ? v.dias <= 7 : k === 'semana' ? v.dias >= 0 && v.dias <= 7 : k === 'mes' ? v.dias >= 0 && v.dias <= 30 : v.est === k); }
  function vzServicios(xs) { var o = {}; xs.forEach(function (v) { o[v.plataforma] = 1; }); return Object.keys(o).sort(); }
  function vzTabla(VZ) {
    var q = vzF.q.toLowerCase();
    var xs = VZ.filter(function (v) { return vzPasa(v, vzF.est) && (!q || (v.codigo + ' ' + v.nombre + ' ' + v.plataforma).toLowerCase().indexOf(q) >= 0) && (!vzF.sv || v.plataforma === vzF.sv) && (!vzF.desde || v.vence >= vzF.desde) && (!vzF.hasta || v.vence <= vzF.hasta); });
    return xs.length ? '<div class="vz-scroll"><table class="pw-t vz-t"><thead><tr><th>Cliente</th><th>Servicio</th><th>Vence</th><th>Estado</th><th class="n">Último precio</th></tr></thead><tbody>' + xs.map(function (v) {
      return '<tr class="vz-f vz-' + v.est + '"><td><b>' + esc(v.codigo) + '</b> ' + esc(v.nombre) + '</td><td>' + esc(v.plataforma) + '</td><td>' + fecha(v.vence) + '</td><td><span class="vz-pill vz-' + v.est + '">' + v.estTxt + '</span></td><td class="n">' + (v.precio && v.precio !== 'L0.00' ? esc(v.precio) : '—') + '</td></tr>'; }).join('') + '</tbody></table></div><p class="fz-sub">' + xs.length + ' de ' + VZ.length + '</p>' : '<p class="fz-sub">No hay vencimientos con ese filtro.</p>';
  }
  var VZ_CSS = '.rz-vis{margin:8px 0 10px;padding:10px;border:1px solid #e3e8ef;border-radius:10px;background:#fff}.rz-vis-c{display:flex;gap:14px;flex-wrap:wrap;margin:6px 0}.rz-q{width:100%;max-width:420px;border:1px solid #e3e8ef;border-radius:10px;padding:9px 12px;margin:4px 0 10px;font:inherit}.rz-chip{display:inline-block;margin-top:3px;padding:1px 8px;border-radius:999px;background:#eef4ff;color:#1d4ed8;font-size:11px;font-weight:700}.rz-lista{display:grid;gap:8px}.rz-item{border:1px solid #e3e8ef;border-radius:12px;padding:10px 12px;background:#fff}.rz-item.rz-on{background:#f8fafc}.rz-fila{display:flex;flex-wrap:wrap;gap:10px;align-items:center;justify-content:space-between}.rz-info{min-width:0;flex:1 1 240px;overflow-wrap:anywhere}.rz-det{font-size:13px;color:#475569;margin-top:2px}.rz-btn{flex:0 0 auto;white-space:nowrap}.rz-btns{display:flex;flex-wrap:wrap;gap:6px;justify-content:flex-end}.rz-msg{margin-top:10px;border-top:1px dashed #e3e8ef;padding-top:10px}.rz-pre{white-space:pre-wrap;overflow-wrap:anywhere;background:#f8fafc;border:1px solid #e3e8ef;border-radius:10px;padding:10px 12px;font-family:inherit;font-size:13px;line-height:1.45;margin:0 0 8px;max-height:360px;overflow:auto}.rz-form{padding:4px 2px 8px}.rz-antes{font-size:13px;color:#475569}.rz-form .fz-form{margin-top:4px}' +
    '.vz-chips{display:flex;flex-wrap:wrap;gap:8px;margin:6px 0 12px}.vz-chip{border:1px solid #e3e8ef;background:#fff;border-radius:999px;padding:7px 12px;font-weight:700;font-size:13px;cursor:pointer;color:#13243a}.vz-chip b{display:inline-block;min-width:20px;margin-left:4px;padding:1px 6px;border-radius:999px;background:#f1f3f6;font-size:12px}' +
    '.vz-chip[aria-pressed="true"]{color:#fff;border-color:transparent;background:#13243a}.vz-chip[aria-pressed="true"] b{background:rgba(255,255,255,.22);color:#fff}.vz-chip.vz-vencido[aria-pressed="true"]{background:#d71920}.vz-chip.vz-hoy[aria-pressed="true"]{background:#e8590c}.vz-chip.vz-manana[aria-pressed="true"]{background:#c77700}.vz-chip.vz-semana[aria-pressed="true"]{background:#9a7400}.vz-chip.vz-mes[aria-pressed="true"]{background:#1f6fd1}' +
    '.vz-filtros{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-bottom:10px}.vz-filtros input,.vz-filtros select{border:1px solid #e3e8ef;border-radius:10px;padding:8px 10px;font:inherit;font-size:13px;background:#fff}.vz-filtros input[type=search]{flex:1 1 240px;min-width:0}.vz-filtros label{display:flex;align-items:center;gap:6px;font-size:12px;font-weight:700;color:#5b6675}' +
    '.vz-scroll{max-height:560px;overflow:auto}.vz-t tr.vz-f td:first-child{border-left:4px solid transparent}.vz-t tr.vz-vencido td:first-child{border-left-color:#d71920}.vz-t tr.vz-hoy td:first-child{border-left-color:#e8590c}.vz-t tr.vz-manana td:first-child{border-left-color:#e0a526}.vz-t tr.vz-semana td:first-child{border-left-color:#f0c419}.vz-t tr.vz-mes td:first-child{border-left-color:#1f6fd1}.vz-t tr.vz-ok td:first-child{border-left-color:#1a7f3c}' +
    '.vz-t tr.vz-vencido{background:#fff7f7}.vz-t tr.vz-hoy{background:#fff8f2}.vz-pill{display:inline-block;padding:3px 9px;border-radius:999px;font-weight:800;font-size:12px;white-space:nowrap}.vz-pill.vz-vencido{background:#fdecec;color:#b4141a}.vz-pill.vz-hoy{background:#fff1e6;color:#c2410c}.vz-pill.vz-manana{background:#fff6dc;color:#9a5b00}.vz-pill.vz-semana{background:#fffbe6;color:#8a6a00}.vz-pill.vz-mes{background:#eaf2fd;color:#1a5fb4}.vz-pill.vz-ok{background:#e8f6ee;color:#1a7f3c}' +
    '.al-desp{border:1px solid #e3e8ef;border-radius:10px;margin:8px 0;padding:0 12px}.al-desp summary{display:flex;gap:8px;align-items:baseline;padding:10px 0;cursor:pointer}.al-desp summary span{margin-left:auto;font-weight:800}.al-desp[open]{padding-bottom:8px}' +
    '.vz-dos{display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:12px;align-items:start}.vz-cobrado{border-top:4px solid #1a7f3c}.vz-tot{color:#1a7f3c;font-size:1.1em}';
  function vzCss() { if (document.getElementById('alVzCss')) return; var st = document.createElement('style'); st.id = 'alVzCss'; st.textContent = VZ_CSS; document.head.appendChild(st); }
  var vzTimer = null;
  function vzAuto() { // cada minuto, sin parpadeo y sin perder el filtro
    clearInterval(vzTimer);
    vzTimer = setInterval(function () {
      if (sub !== 'renovaciones' || !host || !host.isConnected || document.hidden) return;
      var act = document.activeElement; if (act && act.closest && act.closest('[data-al-vf]')) return; // está escribiendo en el filtro
      Promise.all([api('tablero'), api('listar_cobros')]).then(function (r) { if (sub !== 'renovaciones') return; datos = { t: r[0], cobros: r[1].cobros }; pintar(); }).catch(function () {});
    }, 60000);
  }

  function vista() {
    if (error) return '<div class="fz-card fz-err">' + esc(error) + ' <button type="button" class="fz-btn sec" data-al-re>Reintentar</button></div>';
    if (!datos) return '<div class="fz-card fz-vacio"><span class="fz-spin"></span> Cargando…</div>';
    if (sub === 'resumen') {
      var q = datos.t.periodos.quincena, m = datos.t.periodos.mes, c = datos.c;
      return '<div class="al-kpis">' +
        kpi('Cobrado por Diana (quincena)', q.cobrado, q.ventas + ' nuevas · ' + q.renovaciones + ' renovaciones') +
        kpi('Le toca a Sublicuentas (quincena)', q.cuota, q.cuentas ? 'ventas ' + q.cuotaTabla + ' · cuentas ' + q.cuentas : 'según su tabla') + kpi('Cobrado del mes', m.cobrado, 'ganancia Diana ' + m.ganancia) +
        kpi('Clientes de Diana', datos.t.clientes.total, datos.t.clientes.conServicioVigente + ' con servicio vigente') + '</div>' +
        (q.sinCosto ? '<div class="fz-card pw-aviso">' + q.sinCosto + ' cobro(s) de la quincena sin costo. <button type="button" class="fz-btn sec" data-al-sub="costos">Poner costos</button></div>' : '') +
        '<div class="fz-card"><h3>Corte en curso' + (c.periodoId ? ' · ' + esc(corteNombre(c.periodoId)) : '') + '</h3>' + (c.estado === 'ABIERTO' ? resumenCorte(c.resumen) + '<p class="fz-sub">Va sumando hasta el cierre. Lo atrasado de un corte sin cerrar se queda en ese corte (no se suma dos veces). Entra al libro solo cuando Diana lo cierre.</p>' : '<p class="fz-sub">' + esc(c.estado) + '</p>') + '</div>' +
        // R244 · lo que Diana le debe a Sublicuentas en el corte, por plataforma (lo mismo que ella ve en su Finanzas)
        (c.estado === 'ABIERTO' && c.resumen && c.resumen.costosPorPlataforma && !c.resumen.desglose ? '<div class="fz-card"><h3>Lo que Diana le paga a Sublicuentas · por plataforma</h3>' + (c.resumen.costosPorPlataforma.length ? c.resumen.costosPorPlataforma.map(function (x) { return '<details class="al-desp"><summary><b>' + esc(x.plataforma) + '</b> <small>' + x.ventas + ' venta' + (x.ventas === 1 ? '' : 's') + '</small><span>' + esc(x.costo) + '</span></summary>' + fila('Vendido por Diana', esc(x.vendido)) + fila('Costo de las cuentas', esc(x.costo)) + '</details>'; }).join('') : '<p class="fz-sub">Todavía no hay ventas en este corte.</p>') +
          fila('Costo de las cuentas vendidas', esc(c.resumen.costos)) + fila('Parte de la ganancia para Sublicuentas', esc(c.resumen.parteSublicuentas)) + (c.resumen.costosFijosDiana && c.resumen.costosFijosDiana !== 'L0.00' ? fila('Costos fijos', esc(c.resumen.costosFijosDiana)) : '') + (c.resumen.cuposVacios && c.resumen.cuposVacios !== 'L0.00' ? fila('Cupos vacíos (50/50)', esc(c.resumen.cuposVacios)) : '') + fila('<b>Total que paga Diana</b>', '<b>' + esc(c.resumen.aPagar) + '</b>') + '</div>' : '');
    }
    if (sub === 'costos') {
      var sin = datos.cobros.filter(function (x) { return !x.costoVerificado; });
      var ctas = datos.ctas.cuentas;
      // R252 · reparto de la ganancia por plataforma (% de Diana). Netflix VIP: 100 % Diana; lo demás 50/50.
      // R253 · Tabla de precios de Diana: lo que le paga a Sublicuentas por cada venta (× meses o por plan); toda la ganancia es de ella
      var htmlRep = '<div class="fz-card"><h3>Tabla de precios de Diana</h3><p class="fz-sub">Por cada venta, Diana le paga este precio: lo mensual por cada mes; lo que va por activación (Open English, Office, Microsoft 365, McAfee) una vez por venta. Ella vende al precio que quiera y la diferencia es su ganancia. Sin costos fijos ni cupos vacíos. Aplica a los cortes que no se han cerrado; al cerrar, el precio usado queda guardado. Netflix VIP: si la cuenta cuesta L76 o más, se cobra el precio de «cuenta de L76».</p>' +
        '<table class="pw-t"><thead><tr><th>Servicio</th><th>Cómo</th><th class="n">Diana paga</th><th></th></tr></thead><tbody>' + datos.tb.productos.map(function (x) { return '<tr><td>' + esc(x.nombre) + '</td><td>' + esc(x.unidad) + '</td><td class="n"><input class="al-tb-in" data-al-tb="' + esc(x.producto) + '" inputmode="decimal" value="' + x.valor + '" style="width:80px;text-align:right"></td><td class="n"><button type="button" class="fz-btn sec sm" data-al-tbok="' + esc(x.producto) + '">Guardar</button></td></tr>'; }).join('') + '</tbody></table></div>';
      // R223 · costo de CADA cuenta que subió Diana: cada venta o renovación de un cliente de esa cuenta lo toma solo.
      var htmlCtas = '<div class="fz-card"><h3>Costo de cada cuenta de Diana <small>' + ctas.length + '</small></h3><p class="fz-sub">Ponga el costo por cliente al mes de cada cuenta. Cada venta o renovación de un cliente de esa cuenta lo toma solo; si una cuenta no tiene costo, se usa el de su plataforma.' + (datos.ctas.sinCosto ? ' <b class="al-rojo">' + datos.ctas.sinCosto + ' sin costo.</b>' : '') + '</p>' +
        (ctas.length ? '<table class="pw-t"><thead><tr><th>Plataforma</th><th>Cuenta</th><th>Clientes</th><th class="n">Costo</th><th></th></tr></thead><tbody>' + ctas.map(function (x) {
          return '<tr><td>' + esc(x.plataforma) + '</td><td>' + esc(x.correo) + '</td><td>' + x.clientes.map(function (c) { return esc(c.nombre) + (c.vence ? ' <small>' + esc(c.vence) + '</small>' : ''); }).join('<br>') + '</td>' +
            '<td class="n"><input data-al-ccosto="' + esc(x.id) + '" inputmode="decimal" style="width:90px" value="' + (x.costoValor != null ? esc(x.costoValor) : '') + '" placeholder="' + esc(x.costoPlataforma ? String(x.costoPlataforma).replace(/^L/, '') : 'L') + '"></td>' +
            '<td><button type="button" class="fz-btn sm" data-al-gcosto="' + esc(x.id) + '">Guardar</button></td></tr>';
        }).join('') + '</tbody></table>' : '<p class="fz-sub">Cuando Diana suba su Excel o usted le entregue servicios, aquí salen sus cuentas.</p>') + '</div>';
      return htmlRep + htmlCtas + '<div class="fz-card"><h3>Costo por plataforma</h3><p class="fz-sub">Se aplica a los cobros nuevos de Diana. Cada cambio queda en la bitácora.</p>' +
        (datos.n.costos.length ? datos.n.costos.map(function (k) { return fila(esc(k.plataforma), esc(k.costo)); }).join('') : '<p class="fz-sub">Todavía no hay costos.</p>') +
        '<div class="fz-form in" style="margin-top:10px"><label>Plataforma<input data-al-plat placeholder="Netflix"></label><label>Costo por cupo<input data-al-cos inputmode="decimal" placeholder="75"></label><button type="button" class="fz-btn" data-al-fijar>Guardar costo</button></div></div>' +
        '<div class="fz-card"><h3>Costos fijos de Diana</h3><p class="fz-sub">Los paga completos en cada corte, venda o no venda (por ejemplo Netflix VIP). No se reparten.</p>' +
        (datos.cg.fijos.length ? datos.cg.fijos.map(function (f) { return '<div class="pw-row al-fila"><span>' + esc(f.plataforma) + (f.cuentaRef ? ' · ' + esc(f.cuentaRef) : '') + ' · desde ' + fecha(f.desde) + '</span><span><b>' + esc(f.costo) + '</b> por corte <button type="button" class="fz-btn sec sm" data-al-qfijo="' + esc(f.id) + '">Quitar</button></span></div>'; }).join('') : '<p class="fz-sub">Sin costos fijos.</p>') +
        '<div class="fz-form in" style="margin-top:10px"><label>Plataforma<input data-al-fplat placeholder="Netflix VIP"></label><label>Cuenta<input data-al-fcta placeholder="VIP #3"></label><label>Costo por corte<input data-al-fcos inputmode="decimal" placeholder="300"></label><button type="button" class="fz-btn" data-al-fijo>Agregar costo fijo</button></div></div>' +
        '<div class="fz-card"><h3>Cupos vacíos · corte ' + esc(datos.cg.periodoId) + '</h3><p class="fz-sub"><b>Con la tabla de precios, los cupos vacíos y costos fijos ya no se le cobran a Diana (quedan solo de registro).</b> Cupos sin vender de cuentas compartidas con clientes de Diana: su costo se reparte 50/50 en este corte.</p>' +
        (datos.cg.cuposVacios.length ? datos.cg.cuposVacios.map(function (c) { return '<div class="pw-row al-fila"><span>' + esc(c.descripcion) + '</span><span><b>' + esc(c.costo) + '</b> <button type="button" class="fz-btn sec sm" data-al-qcargo="' + esc(c.id) + '">Quitar</button></span></div>'; }).join('') : '<p class="fz-sub">Sin cupos vacíos registrados.</p>') +
        '<div class="fz-form in" style="margin-top:10px"><label>Plataforma<input data-al-cplat placeholder="Disney+"></label><label>Cuenta<input data-al-ccta placeholder="Disney #7"></label><label>Cupos vacíos<input data-al-ccup inputmode="numeric" placeholder="2"></label><label>Costo del cupo<input data-al-ccos inputmode="decimal" placeholder="45"></label><button type="button" class="fz-btn" data-al-cupos>Agregar</button></div></div>' +
        '<div class="fz-card"><h3>Cobros de Diana sin cerrar</h3>' + (datos.cobros.length ? '<table class="pw-t"><thead><tr><th>Cliente</th><th>Servicio</th><th class="n">Precio</th><th class="n">Costo</th><th></th></tr></thead><tbody>' + datos.cobros.map(function (x) {
          return '<tr><td><b>' + esc(x.clienteCodigo) + '</b> ' + esc(x.clienteNombre) + '<small> ' + (x.cobrado ? fecha(x.fechaCobro) : 'pendiente de cobro') + '</small></td><td>' + esc(x.plataforma) + (x.cuenta ? '<br><small>📧 ' + esc(x.cuenta) + '</small>' : '<br><small class="al-rojo">sin cuenta: Diana debe agregar el correo en la ficha</small>') + '</td><td class="n">' + esc(x.precio) + '</td><td class="n">' + (x.costoVerificado ? esc(x.costo) : '<span class="fz-pill">sin costo</span>') + '</td><td class="n"><button type="button" class="fz-btn sec" data-al-edit="' + esc(x.id) + '" data-al-costo="' + esc(x.costo ? String(x.costo).replace(/[L,]/g, '') : '') + '">Editar costo</button></td></tr>';
        }).join('') + '</tbody></table>' : '<p class="fz-sub">No hay cobros abiertos.</p>') + (sin.length ? '<p class="fz-sub">' + sin.length + ' sin costo: bloquean el cierre del corte.</p>' : '') + '</div>';
    }
    // R274 · los cobros que bloquean el cierre, con su cuenta y botón para ponerles costo ahí mismo
    function sinCostoHtml(xs) { return '<table class="pw-t" style="margin-top:8px"><thead><tr><th>Cliente</th><th>Servicio y cuenta</th><th class="n">Cobró</th><th></th></tr></thead><tbody>' + xs.map(function (x) {
      return '<tr><td><b>' + esc(x.clienteCodigo) + '</b> ' + esc(x.clienteNombre) + '<small> ' + (x.fechaCobro ? fecha(x.fechaCobro) : '') + '</small></td><td>' + esc(x.plataforma) + '<br><small>' + (x.cuenta ? '📧 ' + esc(x.cuenta) : '<span class="al-rojo">sin cuenta: Diana debe agregar el correo en la ficha (Editar → Agregar cuenta suya)</span>') + '</small></td><td class="n">' + esc(x.precio) + '</td>' +
        '<td class="n"><button type="button" class="fz-btn sm" data-al-edit="' + esc(x.id) + '" data-al-costo="">Poner costo</button></td></tr>'; }).join('') + '</tbody></table><p class="fz-sub">Netflix VIP con cuenta: también puede ponerle costo a la cuenta en Costos → Costo de cada cuenta (sus ventas lo toman solas).</p>'; }
    if (sub === 'cortes') {
      var a = datos.ant, ya = datos.l.cortes.some(function (x) { return x.periodoId === corteAnterior(); });
      return (!ya && a.estado === 'ABIERTO' && (a.resumen.incluidos + a.resumen.porVerificarCosto) ? '<div class="fz-card"><h3>' + esc(corteNombre(corteAnterior())) + ' · listo para que Diana cierre</h3>' + resumenCorte(a.resumen) +
          (a.resumen.porVerificarCosto ? '<p class="pw-aviso">' + a.resumen.porVerificarCosto + ' cobro(s) sin costo bloquean el cierre.</p>' : '') +
          (datos.sinCosto && datos.sinCosto.length ? sinCostoHtml(datos.sinCosto) : '') +
          (a.resumen.conPerdida ? '<div class="fz-form in"><label>Nota de revisión de la pérdida<input data-al-nota></label><button type="button" class="fz-btn" data-al-perdida="' + esc(corteAnterior()) + '">Autorizar cierre con pérdida</button></div>' : '') + '</div>' : '') +
        '<div class="fz-card"><h3>Cortes cerrados</h3>' + (datos.l.cortes.length ? '<table class="pw-t"><thead><tr><th>Corte</th><th>Cerrado</th><th class="n">Diana paga</th><th class="n">Avisó pago</th><th>Libro</th></tr></thead><tbody>' + datos.l.cortes.map(function (x) {
          var lib = x.libro === 'asentado' ? '<span class="fz-pill ok">En Pendientes</span>' : x.libro === 'sin_monto' ? '<span class="fz-pill">Sin monto</span>' : '<button type="button" class="fz-btn sec" data-al-libro="' + esc(x.periodoId) + '">Reintentar</button>';
          return '<tr><td>' + esc(corteNombre(x.periodoId)) + '</td><td>' + fecha(x.cerradoAt) + '</td><td class="n"><b>' + esc(x.aPagar) + '</b></td><td class="n">' + esc(x.reportado) + '</td><td>' + lib + ' <button type="button" class="fz-btn sec sm" data-al-dobles="' + esc(x.periodoId) + '">Revisar doble cobro</button></td></tr>';
        }).join('') + '</tbody></table>' + (revDobles ? doblesHtml(revDobles) : '') + '<p class="fz-sub">Cuando el dinero entre al banco, regístrelo en Pendientes (cliente «Publinexthn»), con la fecha real.</p><button type="button" class="fz-btn sec" data-fz-tab="pendientes">Ir a Pendientes</button>' : '<p class="fz-sub">Diana aún no ha cerrado cortes.</p>') + '</div>';
    }
    if (sub === 'ventas') {
      var hoy = hoyHN();
      return '<div class="fz-card"><h3>Nueva venta para Diana</h3><p class="fz-sub">Queda «pendiente de pago Diana» hasta que ella pague o la confirme. Entra a su corte con la fecha de pago y se reparte 50/50 igual que sus ventas.</p>' +
        '<div class="fz-form al-venta">' +
        '<label>Cliente de Diana<select data-v="cli"><option value="">— Elegir —</option>' + datos.cl.map(function (c) { return '<option value="' + esc(c.id) + '">' + esc(c.codigo) + ' · ' + esc(c.nombre) + '</option>'; }).join('') + '<option value="__nuevo">+ Cliente nuevo…</option></select></label>' +
        '<label data-v-nuevo hidden>Nombre del cliente nuevo<input data-v="nom" maxlength="80"></label>' +
        (datos.combos.length ? '<label>Combo (opcional)<select data-v="combo"><option value="">— Servicio suelto —</option>' + datos.combos.map(function (c) { return '<option value="' + esc(c.id) + '">' + esc(c.nombre) + ' · ' + esc(c.precio) + '</option>'; }).join('') + '</select></label>' : '') +
        '<label>Servicio<input data-v="plat" maxlength="60" placeholder="Netflix"></label>' +
        '<label>Tipo<select data-v="tipo"><option value="nueva">Venta nueva</option><option value="renovacion">Renovación</option></select></label>' +
        '<label>Precio al cliente<input data-v="pre" inputmode="decimal" placeholder="150"></label>' +
        '<label>Vence<input data-v="ven" type="date"></label>' +
        '<label>Cuenta entregada (sin claves)<input data-v="cta" maxlength="120" placeholder="Netflix #12 · perfil 3"></label>' +
        '<label class="fz-check"><input type="checkbox" data-v="pag"> Diana ya pagó (fecha de hoy)</label>' +
        '<div class="w2"><button type="button" class="fz-btn" data-al-vender>Registrar venta</button></div></div></div>' +
        '<div class="fz-card"><h3>Pendiente de pago Diana <small>' + datos.pend.length + '</small></h3>' + (datos.pend.length ? '<table class="pw-t"><thead><tr><th>Cliente</th><th>Servicio</th><th class="n">Precio</th><th>Registró</th><th></th></tr></thead><tbody>' + datos.pend.map(function (x) {
          return '<tr><td><b>' + esc(x.clienteCodigo) + '</b> ' + esc(x.clienteNombre) + '</td><td>' + esc(x.plataforma) + '<small> ' + (x.vence ? 'vence ' + fecha(x.vence) : '') + '</small></td><td class="n">' + esc(x.precio) + '</td><td>' + (x.origen === 'sublicuentas' ? 'Sublicuentas' : 'Diana') + '</td><td class="n"><button type="button" class="fz-btn sec sm" data-al-pagado="' + esc(x.id) + '">Marcar pagado</button> <button type="button" class="fz-btn sec sm" data-al-anular="' + esc(x.id) + '">Anular</button></td></tr>';
        }).join('') + '</tbody></table>' : '<p class="fz-sub">Nada pendiente.</p>') + '</div>';
    }
    if (sub === 'entregar') { // R241 · le entrega a Diana una cuenta de su inventario, directo a la ficha, sin precio
      var hoyE = hoyHN();
      return '<div class="fz-card"><h3>🎁 Entregar cuenta a Diana</h3><p class="fz-sub">Elija el cliente de Diana y una cuenta libre de su Inventario. Los accesos (correo, clave, perfil y PIN) quedan en la ficha del cliente en Publinexthn. <b>No lleva precio</b>: Diana pone el precio cuando le cobra. No crea venta ni entra al corte; el costo de la cuenta lo toma de Costos.</p>' +
        '<div class="fz-form al-venta">' +
        '<label>Cliente de Diana<select data-en="cli"><option value="">— Elegir —</option>' + datos.cl.map(function (c) { return '<option value="' + esc(c.id) + '">' + esc(c.codigo) + ' · ' + esc(c.nombre) + '</option>'; }).join('') + '<option value="__nuevo">+ Cliente nuevo…</option></select></label>' +
        '<label data-en-nuevo hidden>Nombre del cliente nuevo<input data-en="nom" maxlength="80" placeholder="Nombre y apellido"></label>' +
        '<label>Servicio<select data-en="plat"><option value="">— Elegir —</option>' + datos.plats.map(function (x) { return '<option value="' + esc(x.k) + '">' + esc(x.n) + '</option>'; }).join('') + '</select></label>' +
        '<label>Cuenta del inventario<select data-en="inv" disabled><option value="">Primero elija el servicio</option></select></label>' +
        '<div class="w2" data-en-mano hidden style="border:1px solid #e5e7eb;border-radius:12px;padding:10px;display:grid;grid-template-columns:1fr 1fr;gap:8px"><b style="grid-column:1/-1">✍️ Cuenta escrita a mano</b>' +
          '<label>Correo de la cuenta<input data-en="mcorreo" type="email" autocomplete="off" placeholder="correo@ejemplo.com"></label><label>Clave<input data-en="mclave" autocomplete="off"></label>' +
          '<label>Costo de la cuenta (L al mes)<input data-en="mcosto" inputmode="decimal" placeholder="L120"></label><p class="fz-sub" style="margin:0;align-self:end">Lo que le cuesta a Sublicuentas. Diana paga según su tabla.</p></div>' +
        '<label>Perfil (opcional)<input data-en="perfil" maxlength="60" placeholder="Nombre del perfil"></label>' +
        '<label data-en-pinlab>PIN del perfil (opcional)<input data-en="pin" inputmode="numeric" maxlength="8" placeholder="1234"></label>' +
        '<div class="w2"><span class="fz-sub" style="display:block;margin-bottom:6px">¿Hasta cuándo es la cuenta? (desde hoy)</span><div class="vz-chips" style="margin:0">' + [['d31', '+31 días'], ['m1', '1 mes'], ['m2', '2 meses'], ['m3', '3 meses'], ['m6', '6 meses'], ['m12', '12 meses']].map(function (x) { return '<button type="button" class="vz-chip" data-en-plazo="' + x[0] + '" aria-pressed="' + (x[0] === 'm1') + '">' + x[1] + '</button>'; }).join('') + '</div></div>' +
        '<label>Vence<input data-en="ven" type="date" value="' + enSumar(hoyE, 'm1') + '"></label>' +
        '<div class="w2"><button type="button" class="fz-btn" data-al-entregar-cuenta>Entregar a Diana</button></div></div></div>' +
        '<div class="fz-card"><h3>🔁 Cuentas de los clientes de Diana <small>' + datos.ent.length + '</small></h3><p class="fz-sub">Toque <b>✏️ Editar</b> en cada cliente para cambiar el correo, la clave o el PIN (opcional, en VIP), o para ponerle otra cuenta del Inventario. La fecha de vencimiento, la venta y el enlace del cliente no cambian. Si la cuenta nueva cuesta distinto, escriba el costo nuevo.</p>' +
        (datos.ent.length ? '<input type="search" class="rz-q" data-en-q placeholder="Buscar cliente, código, servicio o correo" value="' + esc(rzF.q) + '"><div class="vz-scroll" data-en-tabla>' + rzTabla() + '</div>' : '<p class="fz-sub">Todavía no hay cuentas en las fichas de Diana.</p>') + '</div>';
    }
    if (sub === 'completas') { vzCss(); return ccHtml(); } // R263
    if (sub === 'nuestras') { vzCss(); return amHtml(); } // R267
    if (sub === 'movimientos') { vzCss(); return '<div class="fz-card"><h3>Movimientos de Diana</h3><p class="fz-sub">Ventas, renovaciones, cambios de cuenta, cuentas pasadas a otro cliente y servicios quitados. Se ve el correo; la clave nunca.</p><input type="search" class="rz-q" data-mv-q placeholder="Buscar cliente, servicio o correo" value="' + esc(mvF.q) + '"><div class="vz-chips" style="margin:6px 0 10px">' + MV_TIPOS.map(function (t) { return '<button type="button" class="vz-chip" data-mv-t="' + t[0] + '" aria-pressed="' + (mvF.t === t[0]) + '">' + t[1] + '</button>'; }).join('') + '</div><div data-mv-lista>' + mvLista() + '</div></div>' +
      '<div class="fz-card"><h3>Cuentas de Diana <small>' + datos.cuentas.length + '</small></h3><p class="fz-sub">Cada correo: quién lo tiene ahora, desde cuándo, quién lo tuvo antes y cuánto le deja a usted por mes según la tabla.</p><input type="search" class="rz-q" data-mv-qc placeholder="Buscar correo o cliente" value="' + esc(mvF.qc) + '"><div data-mv-cuentas>' + mvCuentas() + '</div></div>'; }
    if (sub === 'renovaciones') { // R237/R239 · quiénes renuevan de Publinexthn, con filtros y colores; lo cobrado por banco
      var tq = datos.t.periodos.quincena, tm = datos.t.periodos.mes, VZ = vzLista();
      var cuenta = function (k) { return VZ.filter(function (v) { return vzPasa(v, k); }).length; };
      var todos = datos.cobros;
      var cent = function (t) { return Math.round(Number(String(t || '0').replace(/[L,\s]/gi, '')) * 100) || 0; };
      var Lf = function (c) { return 'L' + (c / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); };
      // partes de cada cobro por banco (si pagó en dos bancos, cada uno con su monto)
      var partes = function (x) { return x.pagos && x.pagos.length ? x.pagos.map(function (pg) { return { banco: pg.banco, c: cent(pg.monto) }; }) : [{ banco: x.banco || 'Sin banco anotado', c: cent(x.precio) }]; };
      var cobradoPorBanco = function () {
        var rango = function (pp) { return todos.filter(function (x) { return x.cobrado && x.fechaCobro && x.fechaCobro >= pp.desde && x.fechaCobro <= pp.hasta; }); };
        var tabla = function (xs) { var g = {}, tot = 0; xs.forEach(function (x) { partes(x).forEach(function (pp) { g[pp.banco] = (g[pp.banco] || 0) + pp.c; tot += pp.c; }); }); var ks = Object.keys(g).sort(function (a, b) { return g[b] - g[a]; });
          return ks.length ? ks.map(function (k) { return fila(esc(k), Lf(g[k])); }).join('') + fila('<b>Total</b>', '<span class="vz-tot">' + Lf(tot) + '</span>') : '<p class="fz-sub">Nada cobrado todavía.</p>'; };
        var q = rango(tq), mm = rango(tm);
        return '<div class="vz-dos"><div class="fz-card vz-cobrado"><h3>Lo que lleva cobrado Diana · quincena <small>' + fecha(tq.desde) + ' – ' + fecha(tq.hasta) + ' · ' + q.length + ' cobros</small></h3>' + tabla(q) + '</div>' +
          '<div class="fz-card vz-cobrado"><h3>Lo que lleva cobrado Diana · mes <small>' + mm.length + ' cobros</small></h3>' + tabla(mm) + '</div></div>';
      };
      var bancoTxt = function (x) { return x.pagos && x.pagos.length ? x.pagos.map(function (pg) { return esc(pg.banco) + ' <small>' + esc(pg.monto) + '</small>'; }).join('<br>') : (x.banco ? esc(x.banco) : '<small>—</small>'); };
      return '<div class="al-kpis">' +
        kpi('Vencidos', cuenta('vencido'), 'sin renovar, últimos 90 días') + kpi('Vencen hoy', cuenta('hoy'), cuenta('manana') + ' vencen mañana') +
        kpi('Próximos 7 días', cuenta('semana'), cuenta('mes') + ' en los próximos 30 días') + kpi('Renovaron', tq.renovaciones + ' / ' + tm.renovaciones, 'quincena / mes · ' + tm.ventas + ' ventas nuevas en el mes') + '</div>' +
        cobradoPorBanco() +
        '<div class="fz-card"><h3>Vencimientos de Publinexthn <small>' + VZ.length + ' servicios · se actualiza solo cada minuto</small></h3><p class="fz-sub">Clientes que subió por Excel y los que vende Diana, según la fecha en que vence cada servicio. Cuando Diana registra una renovación, el cliente pasa a su nueva fecha.</p>' +
          '<div class="vz-chips">' + VZ_EST.map(function (e) { return '<button type="button" class="vz-chip vz-' + e[0] + '" data-al-vz="' + e[0] + '" aria-pressed="' + (vzF.est === e[0]) + '">' + e[1] + ' <b>' + cuenta(e[0]) + '</b></button>'; }).join('') + '</div>' +
          '<div class="vz-filtros"><input type="search" data-al-vf="q" placeholder="Buscar nombre, código o servicio" value="' + esc(vzF.q) + '"><select data-al-vf="sv"><option value="">Todos los servicios</option>' + vzServicios(VZ).map(function (x) { return '<option' + (vzF.sv === x ? ' selected' : '') + '>' + esc(x) + '</option>'; }).join('') + '</select>' +
          '<label>Desde <input type="date" data-al-vf="desde" value="' + esc(vzF.desde) + '"></label><label>Hasta <input type="date" data-al-vf="hasta" value="' + esc(vzF.hasta) + '"></label></div>' +
          '<div data-al-vzlista>' + vzTabla(VZ) + '</div></div>' +
        '<div class="fz-card"><h3>Cobros de Diana <small>' + todos.length + '</small></h3><p class="fz-sub">Ventas y renovaciones que registró Diana (o usted por ella), con el banco donde le pagaron. Si pagó en dos bancos, sale cada uno con su monto.</p>' + (todos.length ? '<div class="vz-scroll"><table class="pw-t vz-t"><thead><tr><th>Fecha</th><th>Cliente</th><th>Servicio</th><th>Nuevo vence</th><th>Banco</th><th>Estado</th><th class="n">Pagó</th></tr></thead><tbody>' + todos.slice(0, 150).map(function (x) {
          return '<tr class="vz-f ' + (x.cobrado ? 'vz-ok' : 'vz-hoy') + '"><td>' + (x.fechaCobro ? fecha(x.fechaCobro) : '<small>sin cobrar</small>') + '</td><td><b>' + esc(x.clienteCodigo) + '</b> ' + esc(x.clienteNombre) + '</td><td>' + esc(x.plataforma) + ' <small>' + (x.tipo === 'renovacion' ? 'renovación' : 'nueva') + (x.pedidoId ? ' · de pedido' : x.entregaCompraId ? ' · cuenta entregada' : '') + (x.origen === 'sublicuentas' ? ' · registrada por Sublicuentas' : '') + '</small></td><td>' + fecha(x.vence) + '</td><td>' + bancoTxt(x) + '</td><td><span class="vz-pill ' + (x.cobrado ? 'vz-ok' : 'vz-hoy') + '">' + (x.cobrado ? 'Pago confirmado' : 'Pago pendiente') + '</span></td><td class="n">' + esc(x.precio) + '</td></tr>'; }).join('') + '</tbody></table></div>' : '<p class="fz-sub">Todavía no hay cobros registrados. Aparecen aquí cuando Diana registra una venta o renovación.</p>') + '</div>';
    }
    if (sub === 'pedidos') {
      var EST = { SOLICITADO: 'Solicitado', EN_PROCESO: 'En proceso', ENTREGADO: 'Entregado', INCIDENCIA: 'Incidencia', RESUELTO: 'Resuelto', RECHAZADO: 'Rechazado' };
      var BOT = { SOLICITADO: [['EN_PROCESO', 'En proceso'], ['FORM', 'Entregar'], ['RECHAZADO', 'Rechazar']], EN_PROCESO: [['FORM', 'Entregar'], ['RECHAZADO', 'Rechazar']], INCIDENCIA: [['EN_PROCESO', 'Atender'], ['RESUELTO', 'Resuelto']] };
      var formEntrega = function (x) { var v = new Date(); v.setDate(v.getDate() + 30); var vy = v.toISOString().slice(0, 10);
        if (x.cuentaCompleta) return '<tr><td colspan="6"><div class="fz-form al-entrega" data-al-ccform="' + esc(x.id) + '">' + // R272 · pedido de cuenta completa
          '<label>Plataforma<input data-k="plataforma" value="' + esc(String(x.plataforma).replace(/\s*\(cuenta completa\)\s*$/i, '')) + '"></label><label>Correo de la cuenta<input data-k="correo" autocomplete="off"></label><label>Clave<input data-k="clave" autocomplete="off"></label>' +
          '<label>Perfiles que trae<input data-k="capacidad" inputmode="numeric" placeholder="5"></label><label>Diana le paga al mes (L)<input data-k="precio" inputmode="decimal" placeholder="300"></label><label>Fecha de pago (renueva el)<input type="date" data-k="vence" value="' + vy + '"></label>' +
          '<div class="w2"><button type="button" class="fz-btn" data-al-ccent="' + esc(x.id) + '">Entregar cuenta completa</button> <button type="button" class="fz-btn sec" data-al-cancelar>Cancelar</button></div>' +
          '<p class="fz-sub w2">Queda en «Cuentas completas» de Diana (y en «Mis cuentas» de su portal) con este precio y fecha; entra al corte cuando le toca pagar. ' + (x.clienteId ? 'Es para su cliente ' + esc(x.clienteCodigo) + ' ' + esc(x.clienteNombre) + ': Diana le asigna los perfiles desde «Mis cuentas».' : 'Es para ella: reparte los perfiles desde «Mis cuentas».') + '</p></div></td></tr>';
        return '<tr><td colspan="6"><div class="fz-form al-entrega" data-al-form="' + esc(x.id) + '"><label>Correo<input data-e="correo" autocomplete="off"></label><label>Clave<input data-e="clave" autocomplete="off"></label><label>Perfil<input data-e="perfil" placeholder="' + esc(x.clienteNombre) + '"></label><label>' + pinTexto(x.plataforma) + '<input data-e="pin" inputmode="numeric" maxlength="8"></label><label>Dispositivo<select data-e="disp"><option value="">—</option>' + [['tv', 'TV'], ['cel', 'Celular'], ['pc', 'PC'], ['tablet', 'Tablet']].map(function (o) { return '<option value="' + o[0] + '"' + (String(x.dispositivo || '').toLowerCase().replace('celular', 'cel') === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select></label><label>Vence<input data-e="vence" type="date" value="' + vy + '"></label><label>Cuenta (referencia)<input data-e="cta" placeholder="' + esc(x.plataforma) + ' #12"></label><label>Precio al cliente (opcional)<input data-e="precio" inputmode="decimal" placeholder="Registra la venta pendiente de pago Diana"></label>' +
          '<div class="w2"><button type="button" class="fz-btn" data-al-entregar="' + esc(x.id) + '">Entregar y crear ficha</button> <button type="button" class="fz-btn sec" data-al-ped="' + esc(x.id) + '" data-al-est="ENTREGADO">Entregar sin acceso</button> <button type="button" class="fz-btn sec" data-al-cancelar>Cancelar</button></div><p class="fz-sub w2">El correo y la clave van solo a la ficha segura del cliente (con la marca Publinexthn). No salen en avisos, Telegram ni bitácora.</p></div></td></tr>'; };
      var abiertos = datos.pedidos.filter(function (x) { return BOT[x.estado]; }), resto = datos.pedidos.filter(function (x) { return !BOT[x.estado]; });
      var tabla = function (xs, acc) { return xs.length ? '<table class="pw-t"><thead><tr><th>Pedido</th><th>Cliente</th><th>Servicio</th><th>Estado</th><th>Detalle</th>' + (acc ? '<th></th>' : '') + '</tr></thead><tbody>' + xs.map(function (x) {
        return '<tr><td><b>' + esc(x.codigo) + '</b><small> ' + fecha(x.creadoAt) + '</small></td><td><b>' + esc(x.clienteCodigo) + '</b> ' + esc(x.clienteNombre) + '</td><td>' + esc(x.plataforma) + '<small> ' + (x.dispositivo ? '· ' + esc(x.dispositivo) : (x.tipo === 'renovacion' ? 'renovación' : 'nueva')) + '</small>' + (x.cobroId ? ' <span class="fz-pill ok">Venta registrada</span>' : '') + '</td><td><span class="fz-pill' + (x.estado === 'ENTREGADO' || x.estado === 'RESUELTO' ? ' ok' : '') + '">' + EST[x.estado] + '</span></td><td>' + esc(x.incidencia || x.nota || x.cuentaRef || x.respuesta || '—') + '</td>' +
          (acc ? '<td class="n">' + (BOT[x.estado] || []).map(function (bt) { return bt[0] === 'FORM' ? '<button type="button" class="fz-btn sm" data-al-abrir="' + esc(x.id) + '">' + bt[1] + '</button>' : '<button type="button" class="fz-btn sec sm" data-al-ped="' + esc(x.id) + '" data-al-est="' + bt[0] + '">' + bt[1] + '</button>'; }).join(' ') + '</td>' : '') + '</tr>' + (acc && entregando === x.id ? formEntrega(x) : '');
      }).join('') + '</tbody></table>' : '<p class="fz-sub">Nada aquí.</p>'; };
      return '<div class="fz-card"><h3>Pedidos por atender <small>' + abiertos.length + '</small></h3>' + tabla(abiertos, true) + '<p class="fz-sub">Al entregar escriba solo la referencia de la cuenta (nunca claves). La ficha con la marca de Publinexthn las entrega aparte.</p></div>' +
        '<div class="fz-card"><h3>Historial</h3>' + tabla(resto.slice(0, 30), false) + '</div>';
    }
    if (sub === 'sorteos') {
      var ES = { borrador: 'Por revisar', rechazado: 'Devuelto con cambios', aprobado: 'Aprobado (sin publicar)', activo: 'Publicado', sorteado: 'Realizado', anulado: 'Anulado' };
      var hoyS = hoyHN();
      var formS = function (x) { x = x || { reglas: { compra: true, renovacion: true, combo: true, boletosPorCobro: 1, maxPorCliente: 10 }, premio: {} };
        return '<div class="fz-form al-sorteo" data-al-sform="' + esc(x.id || '') + '"><label>Título<input data-s="tit" value="' + esc(x.titulo || '') + '"></label><label>Nombre del premio (opcional)<input data-s="pre" value="' + esc(x.premio.nombre || '') + '"></label>' +
          '<label>Detalle del premio<input data-s="pred" value="' + esc(x.premio.descripcion || '') + '"></label><label>Desde<input type="date" data-s="ini" value="' + esc(x.fechaInicio || hoyS) + '"></label><label>Hasta<input type="date" data-s="fin" value="' + esc(x.fechaFin || '') + '"></label>' +
          '<label>Boletos por cobro<input type="number" min="1" max="5" data-s="bpc" value="' + x.reglas.boletosPorCobro + '"></label><label>Máx. por cliente<input type="number" min="1" max="50" data-s="max" value="' + x.reglas.maxPorCliente + '"></label><label>Compra mínima<input data-s="min" inputmode="decimal" value="' + (x.reglas.montoMinimoCentavos ? x.reglas.montoMinimoCentavos / 100 : '') + '"></label>' +
          '<label class="fz-check"><input type="checkbox" data-s="com"' + (x.reglas.compra ? ' checked' : '') + '> Compras</label><label class="fz-check"><input type="checkbox" data-s="ren"' + (x.reglas.renovacion ? ' checked' : '') + '> Renovaciones</label><label class="fz-check"><input type="checkbox" data-s="cmb"' + (x.reglas.combo ? ' checked' : '') + '> Combos</label>' +
          (window.SubliSorteoTemas ? '<div class="w2 al-sst">' + window.SubliSorteoTemas.controlesHtml(x, 'hs') + '<div class="al-sst-prev" data-al-sprev></div></div>' : '') +
          '<label class="w2">Descripción (puede usar emojis 🎉)<input data-s="des" value="' + esc(x.descripcion || '') + '"></label><label class="w2">Condiciones<textarea data-s="con" rows="4">' + esc(x.condiciones || '') + '</textarea></label>' +
          '<div class="w2"><button type="button" class="fz-btn" data-al-sguardar="' + esc(x.id || '') + '">Guardar sorteo</button> <button type="button" class="fz-btn sec" data-al-scerrarf>Cancelar</button></div>' + (x.estado === 'activo' ? '<p class="fz-sub w2">Está publicado: si cambia reglas o fechas, los boletos se recalculan para todos los clientes.</p>' : '') + '</div>'; };
      var abierto = host.dataset.alSform;
      return '<div class="fz-card"><h3>Sorteos de Publinexthn</h3><p class="fz-sub">Sublicuentas puede crear y editar los sorteos de Diana (quedan aprobados). Los que arma Diana llegan aquí para revisión.</p>' + (abierto === 'nuevo' ? formS() : '<button type="button" class="fz-btn" data-al-snuevo>Nuevo sorteo para Diana</button>') + '</div>' +
      (datos.sorteos.length ? datos.sorteos.map(function (x) {
        return '<div class="fz-card"><h3>' + (x.emoji ? x.emoji + ' ' : '') + esc(x.titulo) + ' <span class="fz-pill' + (x.estado === 'borrador' ? '' : ' ok') + '">' + ES[x.estado] + '</span></h3><p class="fz-sub">' + fecha(x.fechaInicio) + ' – ' + fecha(x.fechaFin) + ' · Premio: ' + esc(x.premio.nombre) + ' · ' + x.totalBoletos + ' boletos de ' + x.participantes + ' clientes</p>' +
          '<div class="al-cond">' + esc(x.condiciones).replace(/\n/g, '<br>') + '</div>' +
          (x.ganador ? '<p class="fz-sub"><b>Ganador:</b> ' + esc(x.ganador.clienteCodigo) + ' ' + esc(x.ganador.clienteNombre) + ' · boleto ' + esc(x.ganador.codigo) + ' · huella ' + esc(String((x.auditoria || {}).huellaLista || '').slice(0, 16)) + '…</p>' : '') +
          (x.estado === 'borrador' ? '<div class="fz-form in"><label>Nota<input data-al-snota="' + esc(x.id) + '" placeholder="Obligatoria si pide cambios"></label><button type="button" class="fz-btn" data-al-saprobar="' + esc(x.id) + '">Aprobar condiciones</button><button type="button" class="fz-btn sec" data-al-scambios="' + esc(x.id) + '">Pedir cambios</button></div>' : '') +
          (abierto === x.id ? formS(x) : '') +
          (['borrador', 'rechazado', 'aprobado', 'activo'].includes(x.estado) && abierto !== x.id ? '<button type="button" class="fz-btn sec sm" data-al-seditar="' + esc(x.id) + '">Editar</button> ' : '') +
          (x.estado === 'aprobado' ? '<button type="button" class="fz-btn sm" data-al-spub="' + esc(x.id) + '">Publicar</button> ' : '') +
          (x.estado === 'activo' && hoyS > x.fechaFin ? '<button type="button" class="fz-btn sm" data-al-ssort="' + esc(x.id) + '">Realizar sorteo</button> ' : '') +
          (x.estado !== 'anulado' ? '<button type="button" class="fz-btn sec sm" data-al-sanular="' + esc(x.id) + '">Anular</button>' : '') + '</div>';
      }).join('') : '<div class="fz-card fz-vacio">Aún no hay sorteos.</div>');
    }
    if (sub === 'clientes') {
      return sociaHtml() + importarHtml() + '<div class="fz-card"><h3>Clientes de Publinexthn <small>' + datos.total + '</small></h3>' + (datos.clientes.length ? '<table class="pw-t"><thead><tr><th>Código</th><th>Nombre</th><th>WhatsApp</th><th>Estado</th></tr></thead><tbody>' + datos.clientes.map(function (c) {
        return '<tr><td><b>' + esc(c.codigo) + '</b></td><td>' + esc(c.nombre) + '</td><td>' + esc(c.telefono || '—') + '</td><td>' + (c.estado === 'activo' ? '<span class="fz-pill ok">Activo</span>' : '<span class="fz-pill">Inactivo</span>') + '</td></tr>';
      }).join('') + '</tbody></table>' : '<p class="fz-sub">Diana aún no tiene clientes.</p>') + '</div>';
    }
    var est = datos.est || {};
    // R230 · ¿Diana puede entrar? Revisión del usuario sin mostrar claves ni huellas.
    var u = datos.usr, si = function (b) { return b ? '✅' : '❌'; };
    var usrHtml = '<div class="fz-card"><h3>Usuario de Publinexthn para entrar</h3>' + (!u ? '<p class="fz-sub">No se pudo revisar.</p>' :
      '<p class="pw-aviso">' + esc(u.consejo) + '</p>' + (u.usuarios.length ? '<table class="pw-t"><thead><tr><th>Usuario</th><th>Dónde</th><th>Rol de alianza</th><th>Huella de clave</th><th>No choca con otro usuario</th><th>En minúsculas</th><th></th></tr></thead><tbody>' + u.usuarios.map(function (x) {
        return '<tr><td><b>' + esc(x.usuario) + '</b></td><td>' + esc(x.origen || '') + '</td><td>' + si(x.rolOk) + ' ' + esc(x.alianza) + '</td><td>' + si(x.huellaOk) + '</td><td>' + si(!x.chocaConAuth) + '</td><td>' + si(x.minusculas) + '</td><td>' + (x.listo ? '<span class="fz-pill ok">Listo</span>' : '<span class="fz-pill">Revisar</span>') + '</td></tr>'; }).join('') + '</tbody></table>' : '') +
      '<p class="fz-sub">Si «choca con otro usuario», ese nombre ya existe en AUTH_USERS_JSON (por ejemplo, la vendedora «diana») y el login usa ese otro: cree el de la alianza con el usuario <b>publinexthn</b>.</p>') +
      '<div class="fz-form in"><label>Usuario<input data-al-uusr value="publinexthn" autocomplete="off" autocapitalize="none"></label><label>Clave nueva<input data-al-uclave type="password" autocomplete="new-password" placeholder="Mín. 10, letras y números"></label><label>Repetir clave<input data-al-uclave2 type="password" autocomplete="new-password"></label><button type="button" class="fz-btn" data-al-uok>Crear o cambiar clave</button></div>' +
      '<p class="fz-sub">Solo se guarda la huella de la clave (no la clave). Al cambiarla se cierran las sesiones abiertas y se quita el bloqueo por intentos. Déle la clave a Diana en persona o por llamada, no por chat.</p></div>';
    var switchHtml = usrHtml + '<div class="fz-card"><h3>Estado de la alianza</h3>' + (est.pausada
      ? '<p class="pw-aviso">En pausa: Diana no entra a Web, APK ni bot. Motivo: ' + esc((est.pausa || {}).motivo || '') + '</p><button type="button" class="fz-btn" data-al-reanudar>Reanudar acceso</button>'
      : '<p class="fz-sub">Activa. Si algo falla en el lanzamiento, ponga la alianza en pausa: Diana deja de entrar y sus datos quedan intactos.</p><div class="fz-form in"><label>Motivo<input data-al-pmot placeholder="Ej.: revisión antes del lanzamiento"></label><button type="button" class="fz-btn sec" data-al-pausar>Poner en pausa</button></div>') + '</div>';
    return switchHtml + '<div class="fz-card"><h3>Accesos abiertos de la alianza</h3>' + (datos.sesiones.length ? datos.sesiones.map(function (s) {
      return '<div class="pw-row al-fila"><span><b>' + esc(s.usuario) + '</b> · entró ' + fecha(s.creadaAt) + ' · vence ' + esc(new Date(s.venceAt).toLocaleString('es-HN', { timeZone: 'America/Tegucigalpa', hour: 'numeric', minute: '2-digit', day: 'numeric', month: 'short' })) + '</span><button type="button" class="fz-btn sec" data-al-cerrar="' + esc(s.sid) + '">Cerrar acceso</button></div>';
    }).join('') : '<p class="fz-sub">Nadie de la alianza tiene sesión abierta.</p>') + '<p class="fz-sub">Para quitar el acceso para siempre, retire al usuario en Permisos.</p></div>' +
      '<div class="fz-card"><h3>Telegram de la alianza</h3>' + (datos.tg.length ? datos.tg.map(function (v) { return '<div class="pw-row al-fila"><span><b>' + esc(v.usuario) + '</b>' + (v.nombre ? ' · ' + esc(v.nombre) : '') + ' · desde ' + fecha(v.desde) + '</span><button type="button" class="fz-btn sec" data-al-tgx="' + esc(v.id) + '">Desconectar</button></div>'; }).join('') : '<p class="fz-sub">Diana aún no conecta Telegram.</p>') + '<p class="fz-sub">En el bot, Sublicuentas usa /alianza para atender pedidos y ver lo pendiente de pago.</p></div>';
  }
  // R223 · Sublicuentas sube el Excel de clientes de Diana (mismas reglas que en su portal: vista previa en el servidor,
  // sin teléfonos, sin claves, sin filas de ejemplo; no crea cobros ni entra a cortes; se puede revertir).
  var imp = { filas: null, previa: null, error: '', leyendo: false };
  function importarHtml() {
    var p = imp.previa, lotes = (datos && datos.lotes) || [];
    var errores = p ? p.avisos.filter(function (a) { return a.nivel === 'error'; }) : [], avisos = p ? p.avisos.filter(function (a) { return a.nivel !== 'error'; }) : [];
    return '<div class="fz-card"><h3>Subir clientes de Diana desde Excel</h3>' +
      '<p class="fz-sub">Use la plantilla de Publinexthn: una fila por servicio, con la plataforma elegida de la lista, correo y clave de la cuenta y fecha de renovación. Correo y clave van directo a la ficha de cada cliente. El mismo nombre en varias filas queda como un solo cliente con sus combos. No se importan teléfonos. Primero sale una vista previa; nada se guarda hasta que toque «Importar». Lo importado no crea cobros ni entra a cortes. Después ponga el costo de cada cuenta en Costos.</p>' +
      '<div class="fz-form in"><label>Archivo<input type="file" data-al-iarch accept=".xlsx,.xls,.csv"></label><button type="button" class="fz-btn sec" data-al-iplant>Descargar plantilla</button></div>' +
      (imp.leyendo ? '<p class="fz-sub">Leyendo el archivo…</p>' : '') + (imp.error ? '<p class="pw-aviso">' + esc(imp.error) + '</p>' : '') +
      (p ? '<div class="al-kpis" style="grid-template-columns:repeat(3,minmax(0,1fr))">' + kpi('Clientes', String(p.personas), p.cruzados.length ? p.cruzados.length + ' con 2 o más plataformas' : '') + kpi('Servicios', String(p.servicios), p.conAcceso + ' con acceso para la ficha' + (p.libres ? ' · ' + p.libres + ' cupos libres' : '')) + kpi('Errores', String(p.errores), p.errores ? 'Corríjalos en el Excel y vuelva a subirlo' : 'Listo para importar') + '</div>' +
        (errores.length ? '<p class="pw-aviso">' + errores.slice(0, 20).map(function (a) { return donde(a) + ': ' + esc(a.texto); }).join('<br>') + '</p>' : '') +
        (avisos.length ? '<p class="fz-sub">' + avisos.slice(0, 12).map(function (a) { return donde(a) + ': ' + esc(a.texto); }).join('<br>') + (avisos.length > 12 ? '<br>… y ' + (avisos.length - 12) + ' avisos más.' : '') + '</p>' : '') +
        (p.cruzados.length ? '<p class="fz-sub"><b>Clientes en varias plataformas:</b> ' + p.cruzados.slice(0, 20).map(function (x) { return esc(x.nombre) + ' (' + x.plataformas.map(esc).join(' + ') + ')'; }).join(' · ') + '</p>' : '') +
        (p.muestra.length ? '<table class="pw-t"><thead><tr><th>Cliente</th><th>Servicio</th><th>Precio</th><th>Renovación</th><th>Acceso</th></tr></thead><tbody>' + p.muestra.map(function (x) { return '<tr><td>' + esc(x.cliente) + '</td><td>' + esc(x.servicio) + '</td><td>' + esc(x.precio || '—') + '</td><td>' + (x.vence ? fecha(x.vence) : '—') + '</td><td>' + (x.conClave ? 'Correo y clave' : x.cuenta ? 'Solo correo' : '—') + '</td></tr>'; }).join('') + '</tbody></table>' + (p.servicios > p.muestra.length ? '<p class="fz-sub">Se muestran ' + p.muestra.length + ' de ' + p.servicios + ' servicios.</p>' : '') : '') +
        '<button type="button" class="fz-btn" data-al-iok' + (p.listo ? '' : ' disabled') + '>Importar ' + p.servicios + ' servicio(s)</button>' : '') +
      (lotes.length ? '<h3 style="margin-top:14px">Importaciones</h3>' + lotes.map(function (x) { return '<div class="pw-row al-fila"><span>' + fecha(x.creadoAt) + ' · ' + x.resumen.clientesNuevos + ' nuevos, ' + x.resumen.clientesExistentes + ' existentes, ' + x.resumen.servicios + ' servicios' + (x.estado === 'revertido' ? ' · <span class="fz-pill">Revertida</span>' : '') + '</span>' + (x.estado === 'aplicado' ? '<button type="button" class="fz-btn sec" data-al-irev="' + esc(x.loteId) + '">Revertir</button>' : '') + '</div>'; }).join('') : '') + '</div>';
  }
  function donde(a) { return (a.hoja ? esc(a.hoja) + ' · ' : '') + 'fila ' + a.fila; }
  function leerExcel(archivo) {
    if (!window.XLSX) return Promise.reject(new Error('No cargó el lector de Excel. Recargue la página.'));
    return archivo.arrayBuffer().then(function (buf) {
      var wb = window.XLSX.read(buf, { type: 'array', cellDates: true });
      var hojas = wb.SheetNames.slice(0, 40).map(function (n) {
        return { nombre: String(n).slice(0, 60), filas: window.XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, raw: false, dateNF: 'yyyy-mm-dd', defval: '' }).map(function (f) { return f.slice(0, 40).map(function (c) { return String(c == null ? '' : c).slice(0, 300); }); }).filter(function (f) { return f.some(function (c) { return String(c).trim(); }); }) };
      }).filter(function (h) { return h.filas.length; });
      var plana = hojas.filter(function (h) { var k = (h.filas[0] || []).map(function (x) { return String(x).toLowerCase().trim(); }); return k.indexOf('nombre cliente') >= 0 && k.indexOf('servicio') >= 0; })[0];
      return plana ? { filas: plana.filas.slice(0, 2001) } : { hojas: hojas.filter(function (h) { return !/^instrucciones/i.test(h.nombre); }) };
    });
  }
  function kpi(t, v, s) { return '<div class="fz-card al-kpi"><small>' + esc(t) + '</small><strong>' + esc(v) + '</strong><span>' + esc(s) + '</span></div>'; }

  // R229 · Diana ES Publinexthn: lo que en Sublicuentas está a nombre de Diana pasa a su cartera (se copia; nada se borra).
  var socia = { previa: null, error: '', cargando: false, hecho: null };
  function sociaHtml() {
    var p = socia.previa;
    return '<div class="fz-card"><h3>🤝 Lo de Diana en Sublicuentas → Publinexthn</h3><p class="fz-sub">Los clientes y servicios que en Sublicuentas tienen vendedor <b>Diana</b> pasan a la cartera de Publinexthn con su ficha (correo y clave solo en la ficha). No se crean cobros ni entran a cortes, y en Sublicuentas no se borra nada. Después de la primera vez, lo nuevo, las renovaciones y los cambios de cuenta pasan solos.</p>' +
      (socia.hecho ? '<p class="pw-aviso">Listo: ' + socia.hecho.clientesNuevos + ' clientes nuevos, ' + socia.hecho.clientesExistentes + ' ya existían, ' + socia.hecho.servicios + ' servicios, ' + (socia.hecho.actualizados || 0) + ' actualizados, ' + socia.hecho.fichas + ' fichas nuevas.</p>' : '') +
      (socia.error ? '<p class="pw-aviso">' + esc(socia.error) + '</p>' : '') +
      (!p ? '<button type="button" class="fz-btn" data-al-socia-previa' + (socia.cargando ? ' disabled' : '') + '>' + (socia.cargando ? 'Revisando…' : 'Ver qué se pasa') + '</button>'
        : '<p class="fz-sub"><b>' + p.clientes + '</b> clientes · <b>' + p.servicios + '</b> servicios nuevos · <b>' + (p.actualizados || 0) + '</b> por actualizar</p>' +
          (p.lista.length ? '<div class="al-cond"><table class="pw-t"><thead><tr><th>Cliente</th><th>Servicios</th></tr></thead><tbody>' + p.lista.map(function (x) { return '<tr><td>' + esc(x.nombre) + (x.codigoSubli ? ' <small>' + esc(x.codigoSubli) + '</small>' : '') + '</td><td>' + x.servicios.map(function (v) { return esc(v.plataforma) + (v.vence ? ' · vence ' + esc(v.vence) : '') + (v.conAcceso ? ' 🔑' : ''); }).join('<br>') + '</td></tr>'; }).join('') + '</tbody></table></div>' : '') +
          '<button type="button" class="fz-btn" data-al-socia-ok="' + esc(p.loteId) + '">' + (!p.servicios && !p.actualizados ? 'Activar el paso automático' : 'Pasar a Publinexthn') + '</button> <button type="button" class="fz-btn sec" data-al-socia-cancelar>Cancelar</button>') + '</div>';
  }
  // R229 · tema, emoji y premio de todo tipo con vista previa (archivo compartido /sorteo-temas.js)
  var sstCtl = null;
  function conectarSorteo() {
    var T = window.SubliSorteoTemas, f = host && host.querySelector('[data-al-sform]'); sstCtl = null;
    if (!T || !f || !f.querySelector('.sst-ctl')) return;
    T.ponerCss();
    var v = function (k) { var el = f.querySelector('[data-s="' + k + '"]'); return el ? el.value : ''; };
    var prev = function () { if (!sstCtl) return; var c = sstCtl.valores(); f.querySelector('[data-al-sprev]').innerHTML = T.tarjetaHtml({ titulo: v('tit'), descripcion: v('des'), tema: c.tema, emoji: c.emoji, premio: Object.assign({}, c.premio, { nombre: v('pre'), descripcion: v('pred') }), fechaInicio: v('ini'), fechaFin: v('fin') }, { fecha: fecha }); };
    sstCtl = T.conectar(f.querySelector('.sst-ctl'), 'hs', prev);
    f.addEventListener('input', prev); prev();
  }
  function pintar() {
    if (!host || !host.isConnected) return;
    host.innerHTML = '<div class="al-head"><img src="/assets/alianza/publinexthn-logo.jpg" alt="Publinexthn"><div class="pw-chips">' + SUBS.map(function (x) { return '<button type="button" class="fz-tab' + (sub === x[0] ? ' on' : '') + '" data-al-sub="' + x[0] + '">' + x[1] + '</button>'; }).join('') + '</div></div>' + vista();
    conectarSorteo();
    if (sub === 'renovaciones' && datos && datos.t) { vzCss(); vzAuto(); }
    if (sub === 'entregar' || sub === 'resumen') vzCss();
    if (sub === 'entregar' && datos && rzF.abierta && rzF.modo === 'inventario') rzCargarInv(); // R246
    if (sub === 'entregar' && datos && datos.ent && rzF.pend) { // R249 · recién entregada o cambiada: abre el mensaje para Diana
      var pd = rzF.pend; rzF.pend = null;
      var cand = datos.ent.filter(function (x) { return x.clienteId === pd.clienteId && (pd.idx != null ? x.idx === pd.idx : x.plataforma === pd.plataforma); }).sort(function (a2, b2) { return String(b2.entregadoAt || '').localeCompare(String(a2.entregadoAt || '')) || b2.idx - a2.idx; })[0];
      if (cand) { rzF.q = ''; var qi = host.querySelector('[data-en-q]'); if (qi) qi.value = ''; rzAbrirMsg(cand); }
    }
  }

  function accion(btn, fn) { btn.disabled = true; fn().then(cargar).catch(function (e) { alert(e.message); btn.disabled = false; }); }

  function enFiltroVz(e) { // R239 · filtros de vencimientos: solo repinta la lista (no pierde el cursor)
    if (e.target.matches && e.target.matches('[data-cc-q]')) { ccQ = e.target.value; ccFiltrar(); return; } // R273
    if (e.target.matches && e.target.matches('[data-rz-vis]')) { var cv = host.querySelector('[data-rz-vis-c]'); if (cv) cv.hidden = e.target.value !== 'personalizado'; return; } // R261
    if (e.target.matches && e.target.matches('[data-mv-q]')) { mvF.q = e.target.value; var l1 = host.querySelector('[data-mv-lista]'); if (l1) l1.innerHTML = mvLista(); return; } // R257
    if (e.target.matches && e.target.matches('[data-mv-qc]')) { mvF.qc = e.target.value; var l2 = host.querySelector('[data-mv-cuentas]'); if (l2) l2.innerHTML = mvCuentas(); return; }
    if (e.target.matches && e.target.matches('[data-en-q]')) { rzF.q = e.target.value; var tq = host.querySelector('[data-en-tabla]'); if (tq) tq.innerHTML = rzTabla(); if (rzF.abierta && rzF.modo === 'inventario') rzCargarInv(); return; } // R246
    var el = e.target.closest && e.target.closest('[data-al-vf]'); if (!el || sub !== 'renovaciones' || !datos || !datos.t) return;
    vzF[el.dataset.alVf] = el.value; var l = host.querySelector('[data-al-vzlista]'); if (l) l.innerHTML = vzTabla(vzLista());
  }
  function enCambio(e) {
    if (e.target.matches('[data-en="inv"]')) { enMano(); return; } // R286
    if (e.target.matches('[data-en="plat"]')) { var lb = host.querySelector('[data-en-pinlab]'); if (lb && lb.firstChild) { lb.firstChild.remove(); lb.insertAdjacentHTML('afterbegin', '<span>' + pinTexto(e.target.value) + '</span>'); } enCargarCuentas(e.target.value); return; } // R241 · R251 PIN según plataforma
    if (e.target.matches('[data-en="cli"]')) { var nn = host.querySelector('[data-en-nuevo]'); if (nn) nn.hidden = e.target.value !== '__nuevo'; return; }
    if (e.target.matches('[data-al-iarch]')) {
      var f = e.target.files && e.target.files[0]; if (!f) return;
      imp = { filas: null, previa: null, error: '', leyendo: true }; pintar();
      leerExcel(f).then(function (carga) { imp.filas = carga; return api('importar_previa', carga); }).then(function (r) { imp.previa = r; }).catch(function (err) { imp.error = err.message; }).then(function () { imp.leyendo = false; pintar(); });
      return;
    }
    enCambioVenta(e);
  }
  function enCambioVenta(e) { if (e.target.matches('[data-v="cli"]')) { var n = host.querySelector('[data-v-nuevo]'); if (n) n.hidden = e.target.value !== '__nuevo'; } }
  function enClick(e) {
    var b = e.target.closest('button'); if (!b || !host.contains(b)) return;
    if (b.dataset.am) { var am = datos.sinAmarrar[Number(b.dataset.am)], forz = b.dataset.amLlena === '1'; // R267
      if (!confirm((forz ? 'La cuenta ' + am.correo + ' ya está llena (' + am.ocupados + '/' + am.capacidad + '). ¿Amarrarla igual? Quedará con un puesto de más en el Inventario.\n\n' : '¿Amarrar ' + am.plataforma + ' de ' + am.codigo + ' ' + am.nombre + ' a la cuenta ' + am.correo + '?\n\n') + 'Desde hoy Diana paga ' + (am.dianaPaga || 'la tabla') + ' al mes mientras el cliente siga en esa cuenta.')) return;
      accion(b, function () { return api('amarrar_cuenta', { clienteId: am.clienteId, idx: am.idx, huella: am.huella, inventarioId: am.inventarioId, forzar: forz }); }); return; }
    if (b.dataset.rcAbrir) { rcF = Number(b.dataset.rcAbrir); pintar(); return; } // R270
    if (b.hasAttribute('data-rc-cancel')) { rcF = null; pintar(); return; }
    if (b.hasAttribute('data-rc-ok') && rcF != null) { var dr = datos.detectadas[rcF], gv = function (k) { var el = host.querySelector('[data-rc="' + k + '"]'); return el ? el.value.trim() : ''; };
      var cn = gv('correo') || dr.correo, cl = gv('clave'); if (!cl && cn.toLowerCase() === String(dr.correo).toLowerCase()) { alert('Escriba el correo nuevo o la clave nueva.'); return; } if (!cl) { alert('Escriba la clave de la cuenta nueva.'); return; }
      if (!confirm('¿Cambiar ' + dr.correo + (cn.toLowerCase() !== String(dr.correo).toLowerCase() ? ' por ' + cn : ' (solo la clave)') + ' en las fichas de ' + dr.perfiles + ' cliente(s)? Sus enlaces mostrarán el acceso nuevo.')) return;
      accion(b, function () { return api('reemplazar_cuenta_en_fichas', { correoViejo: dr.correo, correoNuevo: cn, clave: cl, plataforma: dr.plataforma, motivo: gv('motivo') }).then(function (r) { rcF = null; if (r && r.saltadas) alert(r.saltadas + ' perfil(es) están en cuentas del Inventario de Sublicuentas y no se tocaron: cámbielos con «Reemplazar» en cada cliente.'); }); }); return; }
    if (b.dataset.ccEd) { ccF = { edit: datos.cuentas[Number(b.dataset.ccEd)], pre: null }; pintar(); var fe = host.querySelector('#ccForm'); if (fe && fe.scrollIntoView) fe.scrollIntoView({ block: 'start' }); return; } // R263
    if (b.dataset.ccDet) { var d0 = datos.detectadas[Number(b.dataset.ccDet)]; ccF = { edit: null, pre: { plataforma: d0.plataforma, correo: d0.correo, clave: d0.clave, capacidad: Math.max(d0.perfiles, 1) } }; pintar(); var fd = host.querySelector('#ccForm'); if (fd && fd.scrollIntoView) fd.scrollIntoView({ block: 'start' }); return; }
    if (b.hasAttribute('data-cc-cancel')) { ccF = { edit: null, pre: null }; pintar(); return; }
    if (b.dataset.ccBaja) { var cb = datos.cuentas[Number(b.dataset.ccBaja)]; if (!confirm('¿Dar de baja ' + cb.plataforma + ' · ' + cb.correo + '? Ya no se le cobra a Diana en los próximos cortes. Los clientes no se tocan.')) return; accion(b, function () { return api('baja_cuenta_completa', { id: cb.id }); }); return; }
    if (b.hasAttribute('data-cc-ok')) { var g = function (k) { var el = host.querySelector('[data-cc="' + k + '"]'); return el ? el.value.trim() : ''; };
      if (!g('plataforma') || !g('correo') || !g('capacidad') || !g('precio') || !g('vence')) { alert('Llene plataforma, correo, perfiles, precio y fecha.'); return; }
      var body = { id: ccF.edit ? ccF.edit.id : undefined, plataforma: g('plataforma'), correo: g('correo'), clave: g('clave'), capacidad: Number(g('capacidad')), precio: g('precio').replace(/[L,\s]/gi, ''), vence: g('vence') };
      accion(b, function () { return api('guardar_cuenta_completa', body).then(function () { ccF = { edit: null, pre: null }; }); }); return; }
    if (b.dataset.mvT) { mvF.t = b.dataset.mvT; host.querySelectorAll('[data-mv-t]').forEach(function (x) { x.setAttribute('aria-pressed', String(x === b)); }); var l3 = host.querySelector('[data-mv-lista]'); if (l3) l3.innerHTML = mvLista(); return; } // R257
    if (b.dataset.rzMsg) { var xm = (datos.ent || []).filter(function (x) { return rzClave(x) === b.dataset.rzMsg; })[0]; if (rzF.msg && rzF.msg.k === b.dataset.rzMsg) { rzF.msg = null; rzRepintar(); return; } if (xm) rzAbrirMsg(xm); return; } // R249
    if (b.dataset.rzQue) { rzF.que = b.dataset.rzQue; rzRepintar(); return; } // R250 · acceso, ficha o ambos
    if (b.hasAttribute('data-rz-msg-cerrar')) { rzF.msg = null; rzRepintar(); return; }
    if (b.hasAttribute('data-rz-copiar') && rzF.msg && rzF.msg.d) { rzCopiar(rzTexto(rzF.msg.d, rzQue(rzF.msg)), 'Mensaje copiado.'); return; }
    if (b.hasAttribute('data-rz-copiar-link') && rzF.msg && rzF.msg.d) { rzCopiar(String((window.AlianzasConfig || {}).apiBase || location.origin).replace(/\/$/, '') + '/c/' + rzF.msg.d.token, 'Enlace copiado.'); return; }
    if (b.hasAttribute('data-rz-wa') && rzF.msg && rzF.msg.d) { var uw = 'https://wa.me/' + (rzF.msg.d.telefonoDiana || '') + '?text=' + encodeURIComponent(rzTexto(rzF.msg.d, rzQue(rzF.msg))); var CFw = window.AlianzasConfig || {}; if (typeof CFw.abrir === 'function') CFw.abrir(uw); else window.open(uw, '_blank', 'noopener'); return; }
    if (b.hasAttribute('data-rz-fechaok')) { var xf = rzActual(); if (!xf) return; var fv = host.querySelector('[data-rz-fecha]').value, fm = host.querySelector('[data-rz-fmot]').value.trim(); // R262
      if (!fv) { alert('Elija la fecha.'); return; } if (fv === xf.vence) { alert('Es la misma fecha.'); return; } if (!fm) { alert('Escriba el motivo.'); return; }
      accion(b, function () { return api('fecha_servicio', { clienteId: xf.clienteId, idx: xf.idx, huella: xf.huella, vence: fv, motivo: fm }).then(function (r) { alert('Listo: ' + r.codigo + ' · ' + r.plataforma + ' ahora vence el ' + r.nueva + '. Diana recibe el aviso.'); }); }); return; }
    if (b.hasAttribute('data-rz-visok')) { var xv = rzActual(); if (!xv) return; var sv2 = host.querySelector('[data-rz-vis]').value, vis = { modo: sv2 };
      if (sv2 === 'personalizado') ['correo', 'clave', 'pin'].forEach(function (k) { vis[k] = !!(host.querySelector('[data-rz-visc="' + k + '"]') || {}).checked; });
      accion(b, function () { return api('visibilidad_servicio', { clienteId: xv.clienteId, idx: xv.idx, huella: xv.huella, visibilidad: vis }).then(function () { alert('Listo: el enlace de ' + xv.codigo + ' ya muestra solo lo que eligió.'); }); }); return; } // R261
    if (b.dataset.rzAbrir) { rzF.abierta = rzF.abierta === b.dataset.rzAbrir ? '' : b.dataset.rzAbrir; rzF.modo = 'manual'; rzRepintar(); return; } // R246
    if (b.dataset.rzModo) { rzF.modo = b.dataset.rzModo; rzRepintar(); return; }
    if (b.dataset.rzOk) {
      var xr = rzActual(); if (!xr) return;
      var vr = function (k) { var el = host.querySelector('[data-rz="' + k + '"]'); return el ? el.value.trim() : ''; };
      var manual = rzF.modo === 'manual';
      if (!manual && !vr('inv')) { alert('Elija la cuenta nueva del Inventario.'); return; }
      if (manual && !vr('correo')) { alert('Escriba el correo.'); return; }
      var mismoR = manual && vr('correo').toLowerCase() === String(xr.correo || '').toLowerCase();
      if (manual && !mismoR && !vr('clave')) { alert('El correo cambió: escriba también la clave nueva.'); return; }
      if (vr('pin') && !/^\d{4,8}$/.test(vr('pin'))) { alert('El PIN lleva solo números (4 a 8).'); return; }
      var costoR = vr('costo').replace(/[L,\s]/gi, '');
      if (!confirm((mismoR ? '¿Guardar los cambios de la cuenta de ' : '¿Reemplazar la cuenta de ') + xr.codigo + ' ' + xr.nombre + ' (' + xr.plataforma + ')?' + (costoR ? '\nCosto nuevo: L' + costoR : ''))) return;
      var opR = 'rz-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
      accion(b, function () {
        return api('reemplazar_cuenta', { clienteId: xr.clienteId, idx: xr.idx, huella: xr.huella, modo: manual ? 'manual' : 'inventario', inventarioId: manual ? undefined : vr('inv'), correo: manual ? vr('correo') : undefined, clave: manual ? host.querySelector('[data-rz="clave"]').value : undefined, perfil: vr('perfil'), pin: vr('pin'), costo: costoR || undefined, motivo: vr('motivo'), operationId: opR })
          .then(function (r) { rzF.abierta = ''; rzF.pend = { clienteId: xr.clienteId, idx: xr.idx }; alert('Listo: ' + r.codigo + ' · ' + r.plataforma + (r.edicion ? ' quedó actualizada en su ficha.' : ' ya tiene la cuenta nueva en su ficha.') + (r.costo ? '\nCosto de la cuenta: ' + r.costo : '') + '\nAbajo le sale el mensaje para mandárselo a Diana.'); });
      }); return;
    }
    if (b.dataset.enPlazo) { host.querySelectorAll('[data-en-plazo]').forEach(function (x) { x.setAttribute('aria-pressed', String(x === b)); }); host.querySelector('[data-en="ven"]').value = enSumar(hoyHN(), b.dataset.enPlazo); return; } // R241
    if (b.hasAttribute('data-al-entregar-cuenta')) {
      var ve = function (k) { var el = host.querySelector('[data-en="' + k + '"]'); return el ? el.value.trim() : ''; };
      var cliE = ve('cli'), opE = 'ent-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
      if (!cliE) { alert('Elija el cliente de Diana.'); return; }
      if (cliE === '__nuevo' && !ve('nom')) { alert('Escriba el nombre del cliente nuevo.'); return; }
      var manoE = ve('inv') === '__mano'; // R286
      if (!ve('inv')) { alert('Elija la cuenta del inventario o «Escribir la cuenta a mano».'); return; }
      if (manoE && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(ve('mcorreo'))) { alert('Escriba el correo de la cuenta.'); return; }
      if (!ve('ven')) { alert('Elija hasta cuándo es la cuenta.'); return; }
      if (pinLleva(ve('plat')) && !ve('pin') && !confirm('Este servicio lleva PIN de perfil. ¿Entregar sin PIN?')) return; // R251
      accion(b, function () {
        var paso = cliE === '__nuevo' ? api('crear_cliente', { nombre: ve('nom'), operationId: opE + '-c' }).then(function (r) { return r.clienteId; }) : Promise.resolve(cliE);
        return paso.then(function (id) { return api('entregar_cuenta', manoE ? { clienteId: id, manual: { plataforma: ve('plat'), correo: ve('mcorreo'), clave: ve('mclave'), costo: ve('mcosto').replace(/[L,\s]/gi, '') || undefined }, perfil: ve('perfil'), pin: ve('pin'), vence: ve('ven'), operationId: opE } : { clienteId: id, inventarioId: ve('inv'), perfil: ve('perfil'), pin: ve('pin'), vence: ve('ven'), operationId: opE }); })
          .then(function (r) { rzF.pend = { clienteId: r.clienteId, plataforma: r.plataforma }; alert('Listo: ' + r.codigo + ' · ' + r.plataforma + ' ya está en la ficha de Diana.\nAbajo le sale el mensaje para mandárselo a Diana.'); });
      }); return;
    }
    if (b.dataset.alVz) { vzF.est = b.dataset.alVz; pintar(); return; } // R239
    if (b.dataset.alSub) { sub = b.dataset.alSub; rzF = { q: '', abierta: '', modo: 'manual', cuentas: null, msg: null, pend: null, que: 'ambos' }; imp = { filas: null, previa: null, error: '', leyendo: false }; cargar(); return; }
    if (b.hasAttribute('data-al-iplant')) { var aP = document.createElement('a'); aP.href = '/assets/alianza/Plantilla_Publinexthn.xlsx'; aP.download = 'Plantilla_Publinexthn.xlsx'; document.body.appendChild(aP); aP.click(); aP.remove(); return; }
    if (b.hasAttribute('data-al-iok')) { if (!imp.previa || !imp.previa.listo) return; if (!confirm('¿Importar ' + imp.previa.servicios + ' servicio(s) de ' + imp.previa.personas + ' cliente(s) de Diana?')) return; accion(b, function () { return api('importar_confirmar', Object.assign({ loteId: imp.previa.loteId }, imp.filas)).then(function (r) { imp = { filas: null, previa: null, error: '', leyendo: false }; alert(r.duplicado ? 'Ese archivo ya estaba importado.' : 'Listo: ' + r.clientesNuevos + ' clientes nuevos, ' + r.servicios + ' servicios y ' + (r.fichas || 0) + ' fichas.'); }); }); return; }
    if (b.dataset.alIrev) { var mI = prompt('Motivo para revertir la importación:', ''); if (!mI) return; accion(b, function () { return api('importar_revertir', { loteId: b.dataset.alIrev, motivo: mI }); }); return; }
    if (b.hasAttribute('data-al-re')) { cargar(); return; }
    if (b.dataset.alTbok) { var tin = host.querySelector('[data-al-tb="' + b.dataset.alTbok + '"]'), tv = tin ? tin.value.trim().replace(/[L,\s]/gi, '') : ''; if (!/^\d+(\.\d{1,2})?$/.test(tv)) { alert('Escriba el precio en lempiras.'); return; } if (!confirm('¿Diana le paga L' + tv + ' por ' + b.closest('tr').firstChild.textContent + '?')) return; accion(b, function () { return api('fijar_precio_diana', { producto: b.dataset.alTbok, precio: tv }); }); return; } // R253
    if (b.hasAttribute('data-al-rep')) { var rp = host.querySelector('[data-al-rplat]').value.trim(), rc = host.querySelector('[data-al-rpct]').value.trim(); if (!rp || rc === '') { alert('Escriba la plataforma y el % de Diana.'); return; } if (!confirm('¿' + rp + ': ' + rc + ' % de la ganancia para Diana y ' + (100 - Number(rc)) + ' % para Sublicuentas?')) return; accion(b, function () { return api('fijar_reparto', { plataforma: rp, porcentajeDiana: rc }); }); return; } // R252
    if (b.hasAttribute('data-al-fijar')) { var pl = host.querySelector('[data-al-plat]').value, co = host.querySelector('[data-al-cos]').value.replace(/[L,\s]/gi, ''); accion(b, function () { return api('fijar_costo_plataforma', { plataforma: pl, costo: co }); }); return; }
    if (b.dataset.alEdit) {
      var c = prompt('Costo de este cobro (lempiras):', b.dataset.alCosto || ''); if (c == null) return;
      var mo = prompt('Motivo del cambio:', ''); if (!mo) return;
      accion(b, function () { return api('editar_costo', { cobroId: b.dataset.alEdit, costo: c.replace(/[L,\s]/gi, ''), motivo: mo }); }); return;
    }
    if (b.hasAttribute('data-al-vender')) {
      var v = function (k) { var el = host.querySelector('[data-v="' + k + '"]'); return el ? (el.type === 'checkbox' ? el.checked : el.value) : ''; };
      var op = 'alv-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8), cli = v('cli');
      if (!cli) { alert('Elija el cliente.'); return; }
      accion(b, function () {
        var paso = cli === '__nuevo' ? api('crear_cliente', { nombre: v('nom'), operationId: op + '-c' }).then(function (r) { return r.clienteId; }) : Promise.resolve(cli);
        return paso.then(function (id) { return api('registrar_cobro', { clienteId: id, comboId: v('combo') || undefined, plataforma: v('plat'), tipo: v('tipo'), precio: String(v('pre')).replace(/[L,\s]/gi, ''), vence: v('ven') || null, cuentaRef: v('cta'), cobrado: v('pag') === true, fechaCobro: hoyHN(), operationId: op }); });
      }); return;
    }
    if (b.dataset.alPagado) { var f = prompt('Fecha en que Diana pagó (AAAA-MM-DD):', hoyHN()); if (!f) return; accion(b, function () { return api('confirmar_cobros', { ids: [b.dataset.alPagado], fechaCobro: f }); }); return; }
    if (b.dataset.alAnular) { var mo2 = prompt('Motivo para anular esta venta:', ''); if (!mo2) return; accion(b, function () { return api('anular_cobro', { cobroId: b.dataset.alAnular, motivo: mo2 }); }); return; }
    if (b.dataset.alAbrir) { entregando = b.dataset.alAbrir; pintar(); return; }
    if (b.dataset.alDobles) { accion(b, function () { return api('revisar_corte_cerrado', { periodoId: b.dataset.alDobles }).then(function (v) { revDobles = v; }); }); return; } // R280
    if (b.hasAttribute('data-al-dobles-cerrar')) { revDobles = null; pintar(); return; }
    if (b.dataset.alAjustar) { if (!confirm('¿Rebajarle a Diana lo cobrado de más? Se descuenta en el corte que está corriendo.')) return;
      var pid = b.dataset.alAjustar; accion(b, function () { return api('aplicar_ajuste_corte', { periodoId: pid }).then(function () { return api('revisar_corte_cerrado', { periodoId: pid }); }).then(function (v) { revDobles = v; }); }); return; }
    if (b.dataset.alCcent) { var fk = host.querySelector('[data-al-ccform="' + b.dataset.alCcent + '"]'), gk = function (k) { return fk.querySelector('[data-k="' + k + '"]').value.trim(); }; // R272
      if (!gk('plataforma') || !gk('correo') || !gk('capacidad') || !gk('precio') || !gk('vence')) { alert('Llene plataforma, correo, perfiles, precio y fecha de pago.'); return; }
      var bk = { pedidoId: b.dataset.alCcent, plataforma: gk('plataforma'), correo: gk('correo'), clave: gk('clave'), capacidad: Number(gk('capacidad')), precio: gk('precio').replace(/[L,\s]/gi, ''), vence: gk('vence') };
      accion(b, function () { return api('guardar_cuenta_completa', bk).then(function () { entregando = ''; }); }); return; }
    if (b.hasAttribute('data-al-cancelar')) { entregando = ''; pintar(); return; }
    if (b.dataset.alEntregar) {
      var fm = host.querySelector('[data-al-form="' + b.dataset.alEntregar + '"]'), g = function (k) { return fm.querySelector('[data-e="' + k + '"]').value; };
      var pedE = (datos.pedidos || []).filter(function (x) { return x.id === b.dataset.alEntregar; })[0] || {};
      var precio = String(g('precio')).replace(/[L,\s]/gi, '');
      accion(b, function () {
        return api('entregar_servicio', { pedidoId: pedE.id, correo: g('correo'), clave: g('clave'), perfil: g('perfil'), pin: g('pin'), dispositivo: g('disp'), vence: g('vence'), cuentaRef: g('cta') }).then(function () {
          entregando = '';
          if (precio) return api('registrar_cobro', { clienteId: pedE.clienteId, pedidoId: pedE.id, plataforma: pedE.plataforma, tipo: pedE.tipo, precio: precio, vence: g('vence'), cuentaRef: g('cta'), operationId: 'alp-' + pedE.id });
        });
      }); return;
    }
    if (b.dataset.alGcosto) { var cta = (datos.ctas.cuentas || []).filter(function (x) { return x.id === b.dataset.alGcosto; })[0]; var vc = (host.querySelector('[data-al-ccosto="' + b.dataset.alGcosto + '"]') || {}).value || ''; vc = vc.replace(/[L,\s]/gi, ''); if (!cta || !vc) { alert('Escriba el costo.'); return; } accion(b, function () { return api('fijar_costo_cuenta', { plataforma: cta.plataforma, correo: cta.correo, costo: vc }); }); return; }
    if (b.hasAttribute('data-al-fijo')) { accion(b, function () { return api('guardar_fijo', { plataforma: host.querySelector('[data-al-fplat]').value, cuentaRef: host.querySelector('[data-al-fcta]').value, costo: host.querySelector('[data-al-fcos]').value.replace(/[L,\s]/gi, '') }); }); return; }
    if (b.dataset.alQfijo) { if (!confirm('¿Quitar este costo fijo? Deja de cobrarse desde hoy; los cortes pasados no cambian.')) return; accion(b, function () { return api('quitar_fijo', { id: b.dataset.alQfijo }); }); return; }
    if (b.hasAttribute('data-al-cupos')) { accion(b, function () { return api('agregar_cupos_vacios', { periodoId: datos.cg.periodoId, plataforma: host.querySelector('[data-al-cplat]').value, cuentaRef: host.querySelector('[data-al-ccta]').value, cupos: host.querySelector('[data-al-ccup]').value, costoCupo: host.querySelector('[data-al-ccos]').value.replace(/[L,\s]/gi, '') }); }); return; }
    if (b.dataset.alQcargo) { accion(b, function () { return api('quitar_cargo', { id: b.dataset.alQcargo, periodoId: datos.cg.periodoId }); }); return; }
    if (b.hasAttribute('data-al-uok')) { var uu = host.querySelector('[data-al-uusr]').value.trim().toLowerCase(), c1 = host.querySelector('[data-al-uclave]').value, c2 = host.querySelector('[data-al-uclave2]').value;
      if (c1 !== c2) { alert('Las dos claves no son iguales.'); return; }
      accion(b, function () { return api('fijar_clave_alianza', { usuario: uu, clave: c1 }).then(function (r) { alert('Listo: «' + r.usuario + '» ' + (r.nuevo ? 'creado' : 'con clave nueva') + '. Sesiones cerradas: ' + r.sesionesCerradas + '.'); }); }); return; }
    if (b.hasAttribute('data-al-socia-previa')) { socia = { previa: null, error: '', cargando: true, hecho: null }; pintar(); api('traer_socia_previa').then(function (r) { socia.previa = r; }).catch(function (e2) { socia.error = e2.message; }).then(function () { socia.cargando = false; pintar(); }); return; }
    if (b.hasAttribute('data-al-socia-cancelar')) { socia = { previa: null, error: '', cargando: false, hecho: null }; pintar(); return; }
    if (b.dataset.alSociaOk) { if (!confirm('¿Pasar a Publinexthn lo de Diana? Desde ahora lo nuevo pasa solo.')) return; var lote = b.dataset.alSociaOk; accion(b, function () { return api('traer_socia_confirmar', { loteId: lote }).then(function (r) { socia = { previa: null, error: '', cargando: false, hecho: r }; }); }); return; }
    if (b.hasAttribute('data-al-snuevo')) { host.dataset.alSform = 'nuevo'; pintar(); return; }
    if (b.dataset.alSeditar) { host.dataset.alSform = b.dataset.alSeditar; pintar(); return; }
    if (b.hasAttribute('data-al-scerrarf')) { host.dataset.alSform = ''; pintar(); return; }
    if (b.hasAttribute('data-al-sguardar')) {
      var f2 = b.closest('[data-al-sform]'), v2 = function (k) { var el = f2.querySelector('[data-s="' + k + '"]'); return el.type === 'checkbox' ? el.checked : el.value; };
      var idS = b.dataset.alSguardar || undefined;
      var look = sstCtl ? sstCtl.valores() : { premio: {} };
      accion(b, function () { return api('guardar_sorteo', { id: idS, titulo: v2('tit'), tema: look.tema, emoji: look.emoji, premio: Object.assign({}, look.premio, { nombre: v2('pre'), descripcion: v2('pred') }), fechaInicio: v2('ini'), fechaFin: v2('fin'), descripcion: v2('des'), condiciones: v2('con'),
        reglas: { compra: v2('com'), renovacion: v2('ren'), combo: v2('cmb'), boletosPorCobro: v2('bpc'), maxPorCliente: v2('max') }, montoMinimo: String(v2('min')).replace(/[L,\s]/gi, '') || undefined }).then(function () { host.dataset.alSform = ''; }); }); return;
    }
    if (b.dataset.alSpub) { accion(b, function () { return api('publicar_sorteo', { id: b.dataset.alSpub }); }); return; }
    if (b.dataset.alSsort) { if (!confirm('¿Realizar el sorteo ahora? Se elige un boleto al azar y no se puede repetir.')) return; accion(b, function () { return api('realizar_sorteo', { id: b.dataset.alSsort }); }); return; }
    if (b.hasAttribute('data-al-pausar')) { var pm = host.querySelector('[data-al-pmot]').value; if (!pm) { alert('Escriba el motivo.'); return; } if (!confirm('¿Poner la alianza en pausa? Diana deja de entrar de inmediato.')) return; accion(b, function () { return api('pausar_alianza', { motivo: pm }); }); return; }
    if (b.hasAttribute('data-al-reanudar')) { accion(b, function () { return api('reanudar_alianza'); }); return; }
    if (b.dataset.alSaprobar || b.dataset.alScambios) {
      var sid = b.dataset.alSaprobar || b.dataset.alScambios, nota = (host.querySelector('[data-al-snota="' + sid + '"]') || {}).value || '';
      if (b.dataset.alScambios && !nota) { alert('Escriba qué debe corregir Diana.'); return; }
      accion(b, function () { return api('revisar_sorteo', { id: sid, aprobar: !!b.dataset.alSaprobar, nota: nota }); }); return;
    }
    if (b.dataset.alSanular) { var mo3 = prompt('Motivo para anular el sorteo:', ''); if (!mo3) return; accion(b, function () { return api('anular_sorteo', { id: b.dataset.alSanular, motivo: mo3 }); }); return; }
    if (b.dataset.alPed) {
      var est = b.dataset.alEst, extra = {}, venta = null;
      if (est === 'ENTREGADO') { var ref = prompt('Referencia de la cuenta entregada (sin claves):', ''); if (!ref) return; extra.cuentaRef = ref;
        var pr = prompt('¿Registrar también la venta (pendiente de pago Diana)? Escriba el precio al cliente, o deje vacío para no registrarla:', ''); if (pr) venta = String(pr).replace(/[L,\s]/gi, ''); }
      if (est === 'RECHAZADO' || est === 'RESUELTO') { var resp = prompt(est === 'RECHAZADO' ? 'Motivo del rechazo:' : '¿Qué se hizo?', ''); if (!resp) return; extra.respuesta = resp; }
      var pedObj = (datos.pedidos || []).filter(function (x) { return x.id === b.dataset.alPed; })[0] || {};
      accion(b, function () { return api('actualizar_pedido', Object.assign({ id: b.dataset.alPed, estado: est }, extra)).then(function () { if (venta) return api('registrar_cobro', { clienteId: pedObj.clienteId, pedidoId: b.dataset.alPed, plataforma: pedObj.plataforma, tipo: pedObj.tipo, precio: venta, cuentaRef: extra.cuentaRef, operationId: 'alp-' + b.dataset.alPed }); }); }); return;
    }
    if (b.dataset.alPerdida) { var n = host.querySelector('[data-al-nota]').value; accion(b, function () { return api('revisar_perdida', { periodoId: b.dataset.alPerdida, nota: n }); }); return; }
    if (b.dataset.alLibro) { accion(b, function () { return api('reintentar_libro', { periodoId: b.dataset.alLibro }); }); return; }
    if (b.dataset.alTgx) { if (!confirm('¿Desconectar este Telegram de la alianza?')) return; accion(b, function () { return api('desvincular_telegram', { id: b.dataset.alTgx }); }); return; }
    if (b.dataset.alCerrar) { if (!confirm('¿Cerrar este acceso? Tendrá que entrar de nuevo.')) return; accion(b, function () { return api('revocar_sesion', { sid: b.dataset.alCerrar }); }); }
  }

  window.SublichatAlianzasWeb = {
    montar: function (el) { if (host) { host.removeEventListener('click', enClick); host.removeEventListener('change', enCambio); host.removeEventListener('input', enFiltroVz); } host = el; host.addEventListener('click', enClick); host.addEventListener('change', enCambio); host.addEventListener('input', enFiltroVz); cargar(); },
    visible: function () { try { return (localStorage.getItem('sublichat_user') || '') === 'naara' || (localStorage.getItem('sublichat_role') || '') === 'admin'; } catch (_) { return false; } },
  };
})();
