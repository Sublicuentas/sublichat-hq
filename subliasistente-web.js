/* subliasistente-web.js · R288 — SubliAsistente 2.0 (Sublichat web y APK). Requiere subliasistente-core.js.
   Banco de respuestas, contexto del cliente, asesor IA, editor con revisión, Academia, métricas y vínculo de la extensión.
   Copiar es humano: nada se envía solo. Sin red funciona con la copia aprobada guardada (por usuario). */
(function () {
  'use strict';
  var C = window.SubliAsistenteCore;
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var VAR_ET = { nombre: 'Nombre', plataforma: 'Servicio', precio: 'Precio (L)', duracion: 'Duración', vencimiento: 'Vencimiento', limite: 'Límite', vendedor: 'Vendedor' };
  var RAPIDOS = ['spam', 'codigo', 'netflix', 'molesto', 'renovar', 'reglas'];
  var LECCIONES = [['01 · Una pregunta a la vez', 'Si solo saluda, averigüe qué necesita antes de ofrecer el catálogo.', 'hola'], ['02 · Compra', 'Confirme el equipo y cotice con el precio vigente.', 'compra'], ['03 · Cierre', 'Repase duración, uso permitido y monto antes del pago.', 'pedido'], ['04 · Pago', 'Recibir una imagen no confirma la acreditación.', 'recibido'], ['05 · Televisión', 'Identifique la pantalla. Tras dos intentos cambie de método.', 'codigo'], ['06 · Paciencia', 'Si insiste, confirme recepción y evite reproches.', 'spam'], ['07 · Condiciones', 'Diferencie dispositivos registrados y reproducciones simultáneas.', 'simultaneo'], ['08 · Reclamos', 'Reconozca el esfuerzo antes de solicitar otro paso.', 'complicado'], ['09 · Fidelización', 'Tras un acceso difícil, compruebe al día siguiente si sigue funcionando.', 'postsoporte'], ['10 · Despedida', 'Si se disculpa por pedir ayuda, quite presión y agradezca.', 'molestia']];
  var TONO_ASESOR_ET = { amable: 'Amable', profesional: 'Profesional', empatico: 'Empático', firme: 'Firme', comercial: 'Comercial' };
  var MODO_ET = { mejorar: 'Mejorar mi respuesta', recomendar: 'Recomendar respuesta', analizar: 'Analizar conversación', entrenar: 'Entrenar' };

  function crear(opts) {
    opts = opts || {};
    var host = null, st = { vista: 'Todas', q: '', tono: 1, banco: null, cursor: '', favs: [], recientes: {}, rol: 'vendedor', usuario: '', cfg: { ia: true, insercion: true },
      ctx: {}, ctxClave: 0, buscadoAt: 0, asesor: null, asesorPide: 0, cargando: false, error: '', offline: false, met: null, imp: null, quiz: {}, cola: [] };
    var apiBase = opts.apiBase || '';
    function usuarioActual() { try { return String((opts.usuario && opts.usuario()) || localStorage.getItem('sublichat_user') || localStorage.getItem('subli_usuario') || '').toLowerCase(); } catch (_) { return ''; } }
    function clave(k) { return 'sa2:' + (usuarioActual() || 'anon') + ':' + k; } // espacio local por usuario (guía p. 6)
    function leerL(k, d) { try { var v = JSON.parse(localStorage.getItem(clave(k)) || 'null'); return v == null ? d : v; } catch (_) { return d; } }
    function guardarL(k, v) { try { localStorage.setItem(clave(k), JSON.stringify(v)); } catch (_) {} }
    async function api(accion, cuerpo) {
      var f = opts.fetch || window.fetch.bind(window);
      var r = await f(apiBase + '/api/subliasistente', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(Object.assign({ accion: accion }, cuerpo || {})) });
      var j = await r.json().catch(function () { return {}; });
      if (!r.ok || j.ok === false) { var e = new Error(j.error || ('Error ' + r.status)); e.status = r.status; e.datos = j; throw e; }
      return j;
    }
    function toast(t) { var d = document.createElement('div'); d.className = 'sa2-toast'; d.setAttribute('role', 'status'); d.textContent = t; document.body.appendChild(d); setTimeout(function () { d.remove(); }, 2600); }
    function idEv() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 10); }
    function evento(tipo, extra) { var ev = Object.assign({ tipo: tipo, eventoId: idEv() }, extra || {}); api('evento', ev).catch(function () { st.cola.push(['evento', ev]); guardarL('cola', st.cola); }); }
    async function vaciarCola() { var c = leerL('cola', []); if (!c.length) return; var quedan = []; for (var i = 0; i < c.length; i++) { try { await api(c[i][0], c[i][1]); } catch (e) { if (!e.status) quedan.push(c[i]); } } st.cola = quedan; guardarL('cola', quedan); }

    // ---------- datos ----------
    async function cargar(completo) {
      st.cargando = true; pintar();
      var local = leerL('banco', null);
      if (local && !st.banco) { st.banco = local.banco; st.cursor = local.cursor; st.favs = local.favs || []; }
      try {
        var e = await api('estado'); st.rol = e.rol; st.usuario = e.usuario; st.cfg = e.config || st.cfg;
        var r = await api('plantillas', { desde: completo || !st.banco || st.banco.semilla ? '' : st.cursor });
        if (r.semilla || r.completo || !st.banco) st.banco = { semilla: !!r.semilla, categorias: r.categorias, tonos: r.tonos, plantillas: r.plantillas };
        else { var mapa = {}; st.banco.plantillas.forEach(function (p) { mapa[p.id] = p; }); r.plantillas.forEach(function (p) { mapa[p.id] = p; }); (r.retiradas || []).forEach(function (id) { delete mapa[id]; }); st.banco.plantillas = Object.keys(mapa).map(function (k) { return mapa[k]; }); }
        st.cursor = r.cursor || st.cursor; st.favs = r.favoritos || []; st.offline = false; st.error = '';
        guardarL('banco', { banco: st.banco, cursor: st.cursor, favs: st.favs, at: Date.now() }); vaciarCola();
      } catch (e) { st.offline = !e.status; st.error = st.banco ? '' : (e.message || 'No se pudo cargar.'); if (e.status === 401 || e.status === 403) st.error = e.message; }
      st.recientes = leerL('recientes', {}); st.cargando = false; pintar();
    }
    function cats() { return (st.banco && st.banco.categorias) || []; }
    function lista() {
      if (!st.banco) return [];
      var q = st.q.trim(), v = st.vista, base = st.banco.plantillas.filter(function (p) { return p.estado !== 'archivado'; });
      var rs = C.buscar(base, q);
      if (v === '★ Favoritos') rs = rs.filter(function (p) { return st.favs.indexOf(p.id) >= 0; });
      else if (v === '◷ Recientes') rs = rs.filter(function (p) { return st.recientes[p.id]; }).sort(function (a, b) { return st.recientes[b.id] - st.recientes[a.id]; });
      else if (v === '✎ Mis borradores') rs = rs.filter(function (p) { return p.alcance === 'privado' || p.estado === 'revision'; });
      else if (v !== 'Todas') rs = rs.filter(function (p) { return cats()[p.cat] === v; });
      return rs;
    }
    function datosCtx() { var c = st.ctx; return { nombre: c.nombre, plataforma: c.plataforma, duracion: c.duracion, vencimiento: c.vencimiento, limite: c.limite, vendedor: c.vendedor || st.usuario, precio: c.precioMonto ? { monto: Number(String(c.precioMonto).replace(/[^0-9.]/g, '')), verificado: !!(c.precioFuente && c.precioVigencia && c.precioVigencia >= new Date().toISOString().slice(0, 10)) } : null }; }

    // ---------- pintar ----------
    function navItems() {
      var a = ['Todas', '★ Favoritos', '◷ Recientes', '✎ Mis borradores', '✧ Asesor IA', '🎓 Academia', '🔗 Extensión'];
      if (st.rol !== 'vendedor') a.push('📊 Métricas', '🛠 Supervisión');
      return a;
    }
    function pintar() {
      if (!host) return;
      var items = navItems(), cs = cats();
      var nav = '<nav class="sa2-nav" aria-label="Secciones de SubliAsistente">' + items.map(function (x) { return '<button type="button" data-sa-ir="' + esc(x) + '" aria-current="' + (st.vista === x) + '">' + esc(x) + '</button>'; }).join('') +
        '<small>CATEGORÍAS</small>' + cs.map(function (x) { return '<button type="button" data-sa-ir="' + esc(x) + '" aria-current="' + (st.vista === x) + '">' + esc(x) + '</button>'; }).join('') + '</nav>';
      var mov = '<select class="sa2-movil" data-sa-movil aria-label="Sección">' + items.concat(cs).map(function (x) { return '<option' + (st.vista === x ? ' selected' : '') + '>' + esc(x) + '</option>'; }).join('') + '</select>';
      var cuerpo;
      if (st.error) cuerpo = '<div class="sa2-aviso mal">' + esc(st.error) + '</div>';
      else if (!st.banco) cuerpo = '<div class="sa2-vacio">Cargando respuestas…</div>';
      else if (st.vista === '✧ Asesor IA') cuerpo = vAsesor();
      else if (st.vista === '🎓 Academia') cuerpo = vAcademia();
      else if (st.vista === '🔗 Extensión') cuerpo = vExtension();
      else if (st.vista === '📊 Métricas') cuerpo = vMetricas();
      else if (st.vista === '🛠 Supervisión') cuerpo = vSupervision();
      else cuerpo = vBanco();
      host.innerHTML = '<div class="sa2">' + nav + '<div class="sa2-main">' + mov +
        '<div class="sa2-cab"><h2>SubliAsistente</h2><span class="sa2-chip-ci">' + esc(st.vista === 'Todas' ? 'Respuestas rápidas' : st.vista) + '</span>' +
        (st.offline ? '<span class="sa2-tag borrador">Sin conexión · copia guardada</span>' : '') + (st.banco && st.banco.semilla ? '<span class="sa2-tag revision">Banco base (falta importar)</span>' : '') + '</div>' +
        vCtx() + cuerpo + '</div></div>';
    }
    function vCtx() {
      var c = st.ctx, d = datosCtx();
      var precioEstado = c.precioMonto ? (d.precio && d.precio.verificado ? '<span class="sa2-tag">Precio verificado · ' + esc(c.precioFuente) + ' · vigente al ' + esc(c.precioVigencia) + '</span>' : '<span class="sa2-falta">Precio sin verificar: ponga fuente y vigencia</span>') : '';
      return '<details class="sa2-ctx" ' + (c.nombre || c.plataforma ? 'open' : '') + '><summary style="cursor:pointer;min-height:32px;display:flex;align-items:center;gap:8px;width:100%"><b>👤 ' + esc(c.nombre || 'Sin cliente') + '</b>' + (c.plataforma ? ' · ' + esc(c.plataforma) : '') + (c.vencimiento ? ' · vence ' + esc(c.vencimiento) : '') + '<span style="margin-left:auto"></span></summary>' +
        '<div class="sa2-vars" style="width:100%;margin-top:8px">' + C.VARIABLES.filter(function (k) { return k !== 'precio'; }).map(function (k) { return '<label>' + VAR_ET[k] + '<input data-sa-var="' + k + '" value="' + esc(c[k] || '') + '" autocomplete="off"></label>'; }).join('') +
        '<label>Precio (L)<input data-sa-var="precioMonto" inputmode="decimal" value="' + esc(c.precioMonto || '') + '"></label><label>Fuente del precio<input data-sa-var="precioFuente" placeholder="Catálogo, lista de precios…" value="' + esc(c.precioFuente || '') + '"></label><label>Vigente hasta<input type="date" data-sa-var="precioVigencia" value="' + esc(c.precioVigencia || '') + '"></label>' +
        '<div style="display:flex;align-items:end;gap:8px"><button type="button" class="sa2-btn sm" data-sa-limpiar>Cambiar de cliente</button></div></div>' + precioEstado + '</details>';
    }
    function vBanco() {
      var rs = lista(), tonos = st.banco.tonos || [], d = datosCtx();
      var h = '<div class="sa2-buscar"><input type="search" data-sa-q placeholder="Buscar: /comando, palabra o situación" value="' + esc(st.q) + '" aria-label="Buscar respuesta"><kbd>Ctrl K</kbd><button type="button" class="sa2-btn sm" data-sa-nueva>+ Nueva</button></div>' +
        '<div class="sa2-fila">' + RAPIDOS.map(function (k) { return '<button type="button" class="sa2-chip" data-sa-rapido="' + k + '">/' + k + '</button>'; }).join('') + '<span style="flex:1"></span>' +
        tonos.map(function (t, i) { return '<button type="button" class="sa2-chip" data-sa-tono="' + i + '" aria-pressed="' + (st.tono === i) + '">' + esc(t) + '</button>'; }).join('') + '</div>' +
        '<div class="sa2-nota">' + rs.length + ' resultado' + (rs.length === 1 ? '' : 's') + '</div>';
      if (!rs.length) { return h + '<div class="sa2-vacio">Sin coincidencias. <button type="button" class="sa2-btn sm" data-sa-ir="Todas" data-sa-limpiarq>Ver todas</button> <button type="button" class="sa2-btn sm ci" data-sa-ir="✧ Asesor IA">Preguntar al asesor</button></div>'; }
      return h + '<div class="sa2-grid">' + rs.slice(0, 60).map(function (p) {
        var t = C.personalizar(p.texts[st.tono] || p.texts[0], d), faltan = C.pendientes(t), fav = st.favs.indexOf(p.id) >= 0;
        return '<article class="sa2-card"><div class="sa2-fila"><span class="sa2-tag">' + esc(cats()[p.cat] || '') + '</span>' + (p.estado !== 'publicado' ? '<span class="sa2-tag ' + esc(p.estado) + '">' + esc(p.estado === 'revision' ? 'En revisión' : 'Borrador privado') + '</span>' : '') +
          '<button type="button" class="sa2-star" data-sa-fav="' + esc(p.id) + '" aria-pressed="' + fav + '" aria-label="' + (fav ? 'Quitar de favoritos' : 'Marcar favorito') + '">★</button></div>' +
          '<h3>' + esc(p.title) + '</h3><p class="sa2-txt">' + esc(t) + '</p>' + (faltan.length ? '<span class="sa2-falta">Falta: ' + faltan.map(function (k) { return VAR_ET[k] || k; }).join(', ') + '</span>' : '') +
          '<div class="sa2-pie"><code>/' + esc(p.cmd) + '</code><button type="button" class="sa2-btn sm" data-sa-editar="' + esc(p.id) + '">Editar</button><button type="button" class="sa2-btn rojo" data-sa-copiar="' + esc(p.id) + '"' + (faltan.length ? ' disabled title="Complete los datos del cliente"' : '') + '>Copiar</button></div></article>';
      }).join('') + '</div>' + (rs.length > 60 ? '<div class="sa2-nota">Mostrando 60 de ' + rs.length + '. Afine la búsqueda.</div>' : '');
    }
    function vAsesor() {
      var a = st.asesor || {}, modo = a.modo || 'recomendar', tono = a.tono || 'amable';
      var h = '<div class="sa2-card"><div class="sa2-fila">' + Object.keys(MODO_ET).map(function (m) { return '<button type="button" class="sa2-chip" data-sa-modo="' + m + '" aria-pressed="' + (m === modo) + '">' + MODO_ET[m] + '</button>'; }).join('') + '</div>' +
        '<div class="sa2-fila">' + Object.keys(TONO_ASESOR_ET).map(function (t) { return '<button type="button" class="sa2-chip" data-sa-atono="' + t + '" aria-pressed="' + (t === tono) + '">' + TONO_ASESOR_ET[t] + '</button>'; }).join('') + '</div>' +
        '<textarea class="sa2-area" data-sa-atexto placeholder="Pegue el chat o su borrador. No incluya claves, códigos, QR ni números de cuenta (se ocultan solos).">' + esc(a.texto || '') + '</textarea>' +
        '<div class="sa2-nota">Captura de pantalla: escriba lo que dice el mensaje (transcripción), sin datos personales. No se guardan imágenes.</div>' +
        '<div class="sa2-fila"><button type="button" class="sa2-btn rojo" data-sa-preguntar' + (a.pensando ? ' disabled' : '') + '>' + (a.pensando ? 'Pensando…' : 'Pedir sugerencia') + '</button>' + (!st.cfg.ia ? '<span class="sa2-tag borrador">IA apagada: le daré plantillas</span>' : '') + '</div></div>';
      var r = a.res;
      if (r && r.ia) {
        var o = r.resultado;
        h += '<div class="sa2-card"><h3>Borrador sugerido (edítelo antes de copiar)</h3><textarea class="sa2-area" data-sa-borrador>' + esc(o.respuesta) + '</textarea>' +
          (o.revision ? '<div class="sa2-aviso">⚠️ Requiere revisión humana antes de responder (pago, sanción, devolución o falta evidencia).</div>' : '') +
          (o.observacion ? '<div class="sa2-nota"><b>Lo que se observa:</b> ' + esc(o.observacion) + '</div>' : '') + (o.siguiente ? '<div class="sa2-nota"><b>Siguiente paso:</b> ' + esc(o.siguiente) + '</div>' : '') +
          (o.nota ? '<div class="sa2-aviso"><b>Nota interna (no se copia):</b> ' + esc(o.nota) + '</div>' : '') + (r.depurados ? '<div class="sa2-nota">Se ocultaron ' + r.depurados + ' dato(s) privados antes de consultar.</div>' : '') +
          '<div class="sa2-pie"><button type="button" class="sa2-btn rojo" data-sa-copiarborrador>Copiar borrador</button></div></div>';
      } else if (r) h += '<div class="sa2-aviso">' + esc(r.motivo || 'Sin respuesta de la IA.') + '</div>';
      if (r && r.respaldo && r.respaldo.length) h += '<div class="sa2-nota">Plantillas más parecidas:</div><div class="sa2-grid">' + r.respaldo.map(function (p) { var t = C.personalizar(p.texto, datosCtx()); return '<article class="sa2-card"><h3>' + esc(p.title) + '</h3><p class="sa2-txt">' + esc(t) + '</p><div class="sa2-pie"><code>/' + esc(p.cmd) + '</code><button type="button" class="sa2-btn rojo" data-sa-copiar="' + esc(p.id) + '"' + (C.pendientes(t).length ? ' disabled' : '') + '>Copiar</button></div></article>'; }).join('') + '</div>';
      return h;
    }
    function vAcademia() {
      var plant = st.banco.plantillas;
      return '<div class="sa2-nota">Una lección a la vez. Practique: elija la mejor respuesta y vea la explicación.</div>' + LECCIONES.map(function (l, i) {
        var q = st.quiz[i], buena = plant.filter(function (p) { return p.cmd === l[2]; })[0];
        var h = '<details class="sa2-card"' + (q ? ' open' : '') + '><summary style="cursor:pointer;font-weight:700;min-height:32px">' + esc(l[0]) + '</summary><p>' + esc(l[1]) + '</p>';
        if (buena) {
          var ops = q ? q.ops : null;
          if (!ops) { var otras = plant.filter(function (p) { return p.cmd !== l[2] && p.cat !== buena.cat; }); ops = [buena.id]; while (ops.length < 3 && otras.length) { var x = otras.splice(Math.floor(Math.random() * otras.length), 1)[0]; ops.push(x.id); } ops.sort(function () { return Math.random() - .5; }); }
          h += '<div data-sa-quiz="' + i + '" data-ops="' + esc(ops.join(',')) + '">' + ops.map(function (id) { var p = plant.filter(function (z) { return z.id === id; })[0]; var estado = q && q.elegida ? (id === buena.id ? ' data-ok="1"' : id === q.elegida ? ' data-ok="0"' : '') : ''; return '<button type="button" class="sa2-btn sa2-op" data-sa-op="' + esc(id) + '"' + estado + '>' + esc(p ? (p.texts[1] || p.texts[0]) : '') + '</button>'; }).join('') + '</div>';
          if (q && q.elegida) h += '<div class="sa2-aviso ' + (q.elegida === buena.id ? 'ok' : '') + '">' + (q.elegida === buena.id ? '✅ Correcto. ' : '❌ Mejor la marcada en verde. ') + esc(l[1]) + '</div>';
        }
        return h + '<button type="button" class="sa2-btn sm" data-sa-rapido="' + esc(l[2]) + '">Ver /' + esc(l[2]) + '</button></details>';
      }).join('');
    }
    function vExtension() {
      return '<div class="sa2-card"><h3>Extensión de WhatsApp Web</h3><p class="sa2-nota">Instale la extensión «SubliAsistente» en Chrome (carpeta extension → chrome://extensions → Cargar descomprimida). En el panel toque <b>Vincular</b> y escriba este código. Vence en 10 minutos y sirve una sola vez. La extensión solo escribe un borrador: usted revisa y envía.</p>' +
        (st.vinculo ? '<div class="sa2-aviso ok" style="font-size:28px;font-weight:800;letter-spacing:.2em;text-align:center">' + esc(st.vinculo) + '</div>' : '') +
        '<div class="sa2-pie"><button type="button" class="sa2-btn rojo" data-sa-vincular>Generar código</button><button type="button" class="sa2-btn" data-sa-desvincular>Cerrar sesión en mis extensiones</button></div></div>';
    }
    function vMetricas() {
      var m = st.met; if (!m) { setTimeout(function () { api('metricas').then(function (r) { st.met = r; pintar(); }).catch(function (e) { st.met = { error: e.message }; pintar(); }); }, 0); return '<div class="sa2-vacio">Cargando métricas…</div>'; }
      if (m.error) return '<div class="sa2-aviso mal">' + esc(m.error) + '</div>';
      var seg = function (ms) { return ms ? (ms / 1000).toFixed(1) + ' s' : '—'; };
      return '<div class="sa2-grid">' + [['Copias', m.copias], ['Inserciones (borrador)', m.inserciones], ['Búsquedas sin resultado', m.sinResultado], ['Tiempo búsqueda → copia (mediana)', seg(m.medianaBusquedaCopiaMs)], ['Sugerencias de IA', m.asesor], ['IA con respaldo (falló o apagada)', m.asesorFallos]].map(function (x) { return '<div class="sa2-card"><div class="sa2-nota">' + x[0] + '</div><b style="font-size:24px">' + esc(x[1]) + '</b></div>'; }).join('') + '</div>' +
        '<div class="sa2-card"><h3>Comandos más usados · ' + esc(m.desde) + ' a ' + esc(m.hasta) + ' (hora de Honduras)</h3><table class="sa2-t">' + (m.topComandos || []).map(function (x) { return '<tr><td>/' + esc(x.cmd) + '</td><td>' + x.n + '</td></tr>'; }).join('') + '</table></div>' +
        '<div class="sa2-card"><h3>Por vendedor</h3><table class="sa2-t">' + (m.porVendedor || []).map(function (x) { return '<tr><td>' + esc(x.usuario) + '</td><td>' + x.n + '</td></tr>'; }).join('') + '</table><p class="sa2-nota">Copiar no es enviar ni vender: la conversión se mide con ventas verificadas en Sublichat.</p></div>';
    }
    function vSupervision() {
      var pend = st.banco.plantillas.filter(function (p) { return p.estado === 'revision'; }), imp = st.imp;
      var h = '<div class="sa2-card"><h3>Pendientes de revisión <span class="sa2-tag revision">' + pend.length + '</span></h3>' + (pend.length ? pend.map(function (p) { return '<div class="sa2-fila" style="border-bottom:1px solid #E3E7EF;padding:8px 0"><b>/' + esc(p.cmd) + '</b> ' + esc(p.title) + ' <span class="sa2-nota">de ' + esc(p.autor) + '</span><span style="flex:1"></span><button type="button" class="sa2-btn sm" data-sa-editar="' + esc(p.id) + '">Revisar</button><button type="button" class="sa2-btn sm rojo" data-sa-publicar="' + esc(p.id) + '">Publicar al equipo</button></div>'; }).join('') : '<p class="sa2-nota">No hay borradores esperando.</p>') + '</div>';
      h += '<div class="sa2-card"><h3>Importar banco</h3><p class="sa2-nota">Importa el banco v2 de 200 situaciones (o un respaldo v1/v2). Primero simula; nada se reemplaza sin su aprobación.</p><div class="sa2-pie"><button type="button" class="sa2-btn" data-sa-simular>Simular banco v2</button><label class="sa2-btn">Subir respaldo JSON<input type="file" accept="application/json" data-sa-archivo hidden></label></div>';
      if (imp && imp.resumen) { var r = imp.resumen; h += '<table class="sa2-t"><tr><td>Total</td><td>' + r.total + ' (' + r.textos + ' textos)</td></tr><tr><td>Nuevas</td><td>' + r.nuevos + '</td></tr><tr><td>Iguales</td><td>' + r.iguales + '</td></tr><tr><td>Cambiadas</td><td>' + r.cambiados.length + (r.cambiados.length ? ': ' + r.cambiados.slice(0, 12).map(function (x) { return '/' + esc(x.cmd); }).join(', ') : '') + '</td></tr><tr><td>Comando ya usado</td><td>' + r.choques.length + '</td></tr><tr><td>Sin correspondencia</td><td>' + (r.sinCorrespondencia || []).length + '</td></tr></table>' +
        (imp.simulacion ? '<label class="sa2-nota"><input type="checkbox" data-sa-reemplazar> Reemplazar también las ' + r.cambiados.length + ' cambiadas (guarda la versión anterior)</label><div class="sa2-pie"><button type="button" class="sa2-btn rojo" data-sa-confirmar>Confirmar importación</button></div>' : '<div class="sa2-aviso ok">Importación lista: ' + imp.escritos + ' registro(s).</div>'); }
      if (imp && imp.errores) h += '<div class="sa2-aviso mal">' + imp.errores.map(esc).join('<br>') + '</div>';
      h += '</div>';
      if (st.rol === 'admin') h += '<div class="sa2-card"><h3>Interruptores</h3><p class="sa2-nota">Ante un problema, apague primero IA e inserción; el banco sigue en lectura.</p><div class="sa2-pie"><button type="button" class="sa2-btn ' + (st.cfg.ia ? 'rojo' : '') + '" data-sa-cfg="ia">Asesor IA: ' + (st.cfg.ia ? 'encendido' : 'apagado') + '</button><button type="button" class="sa2-btn ' + (st.cfg.insercion ? 'rojo' : '') + '" data-sa-cfg="insercion">Insertar en WhatsApp: ' + (st.cfg.insercion ? 'encendido' : 'apagado') + '</button></div></div>';
      return h;
    }

    // ---------- modal editor ----------
    function modal(html) { var m = document.createElement('div'); m.className = 'sa2-modal'; m.innerHTML = '<div role="dialog" aria-modal="true">' + html + '</div>'; m.addEventListener('click', function (e) { if (e.target === m || e.target.closest('[data-sa-cerrar]')) m.remove(); }); document.body.appendChild(m); return m; }
    function editor(p) {
      var tonos = st.banco.tonos, nueva = !p, puedeEquipo = st.rol !== 'vendedor';
      var m = modal('<h3 style="margin-top:0">' + (nueva ? 'Nueva plantilla (borrador privado)' : 'Editar /' + esc(p.cmd)) + '</h3><div class="sa2-form">' +
        '<label>Título<input data-f="title" maxlength="120" value="' + esc(p ? p.title : '') + '"></label><label>Comando sin barra<input data-f="cmd" maxlength="40" value="' + esc(p ? p.cmd : '') + '"></label>' +
        '<label>Categoría<select data-f="cat">' + cats().map(function (c, i) { return '<option value="' + i + '"' + (p && p.cat === i ? ' selected' : '') + '>' + esc(c) + '</option>'; }).join('') + '</select></label><label>Palabras clave<input data-f="keys" value="' + esc(p ? p.keys : '') + '"></label>' +
        tonos.map(function (t, i) { return '<label class="w2">' + esc(t) + '<textarea data-f="t' + i + '">' + esc(p ? p.texts[i] : '') + '</textarea></label>'; }).join('') +
        '<p class="sa2-nota w2">Variables: ' + C.VARIABLES.map(function (v) { return '{' + v + '}'; }).join(' ') + '</p>' + (p && p.alcance === 'equipo' ? '<label class="w2">Motivo del cambio (obligatorio)<input data-f="motivo" maxlength="200"></label>' : '') + '<div class="w2 sa2-aviso" data-f-err hidden></div></div>' +
        '<div class="sa2-pie" style="margin-top:12px"><button type="button" class="sa2-btn" data-sa-cerrar>Cancelar</button>' + (p ? '<button type="button" class="sa2-btn sm" data-f-hist>Versiones</button>' : '') +
        (p && p.alcance === 'privado' && p.estado === 'borrador' ? '<button type="button" class="sa2-btn ci" data-f-rev>Enviar a revisión</button>' : '') + (p && puedeEquipo ? '<button type="button" class="sa2-btn sm" data-f-arch>Archivar</button>' : '') +
        ((!p || p.alcance === 'privado' && p.autor === st.usuario || puedeEquipo) ? '<button type="button" class="sa2-btn rojo" data-f-ok>Guardar</button>' : '<span class="sa2-nota">Solo un supervisor cambia las plantillas del equipo.</span>') + '</div>');
      var val = function (k) { var e = m.querySelector('[data-f="' + k + '"]'); return e ? e.value : ''; };
      var falla = function (t) { var e = m.querySelector('[data-f-err]'); e.hidden = false; e.textContent = t; };
      var datos = function () { return { title: val('title'), cmd: val('cmd'), cat: Number(val('cat')), keys: val('keys'), texts: tonos.map(function (t, i) { return val('t' + i); }) }; };
      m.addEventListener('click', async function (e) {
        try {
          if (e.target.closest('[data-f-ok]')) {
            if (nueva) { await api('crear', { plantilla: datos(), idem: 'n-' + idEv() }); toast('Borrador guardado. Envíelo a revisión para el equipo.'); }
            else await api('editar', { id: p.id, ifMatch: p.revision, cambios: datos(), motivo: val('motivo') });
            m.remove(); await cargar(true); if (!nueva) toast('Plantilla actualizada.');
          }
          if (e.target.closest('[data-f-rev]')) { await api('enviar_revision', { id: p.id, ifMatch: p.revision }); m.remove(); toast('Enviada a revisión.'); await cargar(true); }
          if (e.target.closest('[data-f-arch]')) { var mo = prompt('Motivo para archivar:'); if (!mo) return; await api('archivar', { id: p.id, ifMatch: p.revision, motivo: mo }); m.remove(); toast('Archivada (queda en el historial).'); await cargar(true); }
          if (e.target.closest('[data-f-hist]')) {
            var h = await api('historial', { id: p.id });
            var lst = h.versiones.map(function (v) { return '<div class="sa2-card"><div class="sa2-fila"><b>Versión ' + v.revision + '</b><span class="sa2-nota">' + esc(v.autor) + ' · ' + esc((v.updatedAt || '').slice(0, 10)) + ' · ' + esc(v.motivo) + '</span><span style="flex:1"></span>' + (st.rol !== 'vendedor' ? '<button type="button" class="sa2-btn sm" data-f-rest="' + v.revision + '">Restaurar</button>' : '') + '</div><p class="sa2-txt">' + esc((v.texts || [])[1] || '') + '</p></div>'; }).join('') || '<p class="sa2-nota">Sin versiones anteriores.</p>';
            m.firstChild.insertAdjacentHTML('beforeend', '<h4>Versiones anteriores</h4>' + lst);
          }
          var rs = e.target.closest('[data-f-rest]'); if (rs) { await api('restaurar', { id: p.id, revision: Number(rs.dataset.fRest) }); m.remove(); toast('Versión restaurada.'); await cargar(true); }
        } catch (er) {
          if (er.status === 409 && er.datos && er.datos.actual) { falla('Alguien la cambió mientras usted editaba. Versión actual: «' + ((er.datos.actual.texts || [])[1] || '') + '». Cierre y vuelva a abrirla para comparar.'); return; }
          falla(er.message);
        }
      });
    }

    // ---------- acciones ----------
    async function copiar(texto, p, origen) {
      var c = C.puedeCopiar(texto); if (!c.ok) { toast('Complete: ' + c.faltan.join(', ')); return; }
      if (/\{precio\}/.test((p && p.texts && p.texts[st.tono]) || '') && !(datosCtx().precio || {}).verificado) { toast('El precio no está verificado.'); return; }
      try { await navigator.clipboard.writeText(texto); } catch (_) { var ta = document.createElement('textarea'); ta.value = texto; document.body.appendChild(ta); ta.select(); try { document.execCommand('copy'); } catch (__) {} ta.remove(); }
      toast('Copiado. Péguelo en el chat y revise antes de enviar.');
      if (p) { st.recientes[p.id] = Date.now(); guardarL('recientes', st.recientes); }
      evento('copiar', { plantillaId: p ? p.id : '', cmd: p ? p.cmd : '', ms: st.buscadoAt ? Date.now() - st.buscadoAt : 0, plataforma: st.ctx.plataforma || '', origen: origen || '' });
      st.buscadoAt = 0;
    }
    function porId(id) { return st.banco.plantillas.filter(function (p) { return p.id === id; })[0]; }
    function onClick(e) {
      var t;
      if ((t = e.target.closest('[data-sa-ir]'))) { st.vista = t.dataset.saIr; if (t.hasAttribute('data-sa-limpiarq')) st.q = ''; st.met = st.vista === '📊 Métricas' ? null : st.met; pintar(); return; }
      if ((t = e.target.closest('[data-sa-rapido]'))) { st.vista = 'Todas'; st.q = '/' + t.dataset.saRapido; st.buscadoAt = Date.now(); pintar(); return; }
      if ((t = e.target.closest('[data-sa-tono]'))) { st.tono = Number(t.dataset.saTono); pintar(); return; }
      if ((t = e.target.closest('[data-sa-fav]'))) { var id = t.dataset.saFav, on = st.favs.indexOf(id) < 0; st.favs = on ? st.favs.concat(id) : st.favs.filter(function (x) { return x !== id; }); guardarL('banco', { banco: st.banco, cursor: st.cursor, favs: st.favs }); pintar(); api('favorito', { id: id, marcar: on }).catch(function () { st.cola.push(['favorito', { id: id, marcar: on }]); guardarL('cola', st.cola); }); return; }
      if ((t = e.target.closest('[data-sa-copiar]'))) { var p = porId(t.dataset.saCopiar) || ((st.asesor && st.asesor.res && st.asesor.res.respaldo) || []).filter(function (x) { return x.id === t.dataset.saCopiar; }).map(function (x) { return { id: x.id, cmd: x.cmd, texts: [x.texto, x.texto, x.texto] }; })[0]; if (!p) return; copiar(C.personalizar(p.texts[st.tono] || p.texts[0], datosCtx()), p); return; }
      if ((t = e.target.closest('[data-sa-editar]'))) { editor(porId(t.dataset.saEditar)); return; }
      if (e.target.closest('[data-sa-nueva]')) { editor(null); return; }
      if (e.target.closest('[data-sa-limpiar]')) { limpiarCliente(); toast('Datos del cliente borrados.'); return; }
      if ((t = e.target.closest('[data-sa-modo]'))) { st.asesor = Object.assign(st.asesor || {}, { modo: t.dataset.saModo }); pintar(); return; }
      if ((t = e.target.closest('[data-sa-atono]'))) { st.asesor = Object.assign(st.asesor || {}, { tono: t.dataset.saAtono }); pintar(); return; }
      if (e.target.closest('[data-sa-preguntar]')) { preguntar(); return; }
      if (e.target.closest('[data-sa-copiarborrador]')) { var b = host.querySelector('[data-sa-borrador]'); if (b) copiar(b.value.trim(), null, 'asesor'); return; }
      if ((t = e.target.closest('[data-sa-op]'))) { var q = t.closest('[data-sa-quiz]'), i = Number(q.dataset.saQuiz); st.quiz[i] = { ops: q.dataset.ops.split(','), elegida: t.dataset.saOp }; pintar(); return; }
      if (e.target.closest('[data-sa-vincular]')) { api('vincular_crear').then(function (r) { st.vinculo = r.codigo; pintar(); }).catch(function (er) { toast(er.message); }); return; }
      if (e.target.closest('[data-sa-desvincular]')) { api('vincular_revocar').then(function (r) { toast('Listo: ' + r.revocados + ' extensión(es) desconectada(s).'); }).catch(function (er) { toast(er.message); }); return; }
      if ((t = e.target.closest('[data-sa-publicar]'))) { var pp = porId(t.dataset.saPublicar); api('publicar', { id: pp.id, ifMatch: pp.revision }).then(function () { toast('Publicada al equipo.'); return cargar(true); }).catch(function (er) { toast(er.message); }); return; }
      if (e.target.closest('[data-sa-simular]')) { api('importar', { modo: 'simular' }).then(function (r) { st.imp = r.valido ? r : { errores: r.errores }; pintar(); }).catch(function (er) { toast(er.message); }); return; }
      if (e.target.closest('[data-sa-confirmar]')) { var re = host.querySelector('[data-sa-reemplazar]'); api('importar', { modo: 'confirmar', banco: st.imp.banco, reemplazar: re && re.checked ? st.imp.resumen.cambiados.map(function (x) { return x.id; }) : [] }).then(function (r) { st.imp = r; toast('Importación lista.'); return cargar(true); }).catch(function (er) { toast(er.message); }); return; }
      if ((t = e.target.closest('[data-sa-cfg]'))) { var k = t.dataset.saCfg, cb = {}; cb[k] = !st.cfg[k]; api('config_guardar', cb).then(function (r) { st.cfg = r.config; pintar(); }).catch(function (er) { toast(er.message); }); return; }
    }
    var tq = null;
    function onInput(e) {
      var t = e.target;
      if (t.matches('[data-sa-q]')) { st.q = t.value; if (!st.buscadoAt) st.buscadoAt = Date.now(); clearTimeout(tq); tq = setTimeout(function () { var pos = t.selectionStart; pintar(); var n = host.querySelector('[data-sa-q]'); if (n) { n.focus(); try { n.setSelectionRange(pos, pos); } catch (_) {} } if (st.q.trim().length > 2 && !lista().length) evento('sin_resultado', {}); }, 160); return; }
      if (t.matches('[data-sa-var]')) { st.ctx[t.dataset.saVar] = t.value; clearTimeout(tq); tq = setTimeout(function () { var f = t.dataset.saVar, pos = t.selectionStart; pintar(); var n = host.querySelector('[data-sa-var="' + f + '"]'); if (n) { n.focus(); try { n.setSelectionRange(pos, pos); } catch (_) {} } }, 350); return; }
      if (t.matches('[data-sa-atexto]')) { st.asesor = Object.assign(st.asesor || {}, { texto: t.value }); return; }
    }
    function onChange(e) {
      if (e.target.matches('[data-sa-movil]')) { st.vista = e.target.value; pintar(); }
      if (e.target.matches('[data-sa-archivo]') && e.target.files[0]) { e.target.files[0].text().then(function (txt) { var j = JSON.parse(txt); return api('importar', { modo: 'simular', banco: j }).then(function (r) { st.imp = r.valido ? Object.assign(r, { banco: j }) : { errores: r.errores }; pintar(); }); }).catch(function (er) { toast(er.message || 'Archivo no válido.'); }); }
    }
    async function preguntar() {
      var a = st.asesor = Object.assign({ modo: 'recomendar', tono: 'amable' }, st.asesor || {});
      if (!String(a.texto || '').trim()) { toast('Pegue el chat o su borrador.'); return; }
      var pide = ++st.asesorPide, claveCtx = st.ctxClave; a.pensando = true; a.res = null; pintar();
      try {
        var r = await api('asesor', { modo: a.modo, tono: a.tono, texto: a.texto, clienteId: st.ctx.clienteId || undefined, servicioIdx: Number.isInteger(st.ctx.servicioIdx) ? st.ctx.servicioIdx : undefined });
        if (pide !== st.asesorPide || claveCtx !== st.ctxClave) return; // cambió el cliente: se descarta (guía p. 8)
        a.res = r;
      } catch (er) { if (pide === st.asesorPide) a.res = { ia: false, motivo: er.message, respaldo: C.buscar(st.banco.plantillas, a.texto).slice(0, 3).map(function (p) { return { id: p.id, cmd: p.cmd, title: p.title, texto: p.texts[1] }; }) }; }
      a.pensando = false; pintar();
    }
    function limpiarCliente() { st.ctx = {}; st.ctxClave++; st.asesorPide++; st.asesor = null; st.q = ''; pintar(); }
    function onKey(e) { if ((e.ctrlKey || e.metaKey) && (e.key === 'k' || e.key === 'K') && host && host.isConnected && host.offsetParent) { e.preventDefault(); st.vista = 'Todas'; pintar(); var n = host.querySelector('[data-sa-q]'); if (n) n.focus(); } }

    return {
      montar: function (el) {
        if (host === el) { pintar(); return; }
        host = el; host.addEventListener('click', onClick); host.addEventListener('input', onInput); host.addEventListener('change', onChange);
        document.addEventListener('keydown', onKey); window.addEventListener('online', function () { cargar(false); });
        cargar(false);
      },
      // Desde una ficha: cambiar de cliente invalida borrador, selección y sugerencia de IA en curso
      conCliente: function (c) { limpiarCliente(); st.ctx = Object.assign({}, c || {}); st.vista = 'Todas'; pintar(); },
      _st: st, _pintar: pintar
    };
  }

  window.SubliAsistente = { crear: crear };
  // Pegamento de Sublichat web: pantalla «Más → SubliAsistente»
  var inst = null;
  window.SublichatSubliAsistente = {
    open: function () { var h = document.getElementById('rbac-subliasistente'); if (!h) return; var sec = document.getElementById('screen-subliasistente'); if (sec) sec.classList.add('sa2-pantalla'); inst = inst || crear({}); inst.montar(h); },
    abrirConCliente: function (ctx) {
      inst = inst || crear({});
      if (typeof window.sublichatIrA === 'function') window.sublichatIrA('subliasistente'); else { var b = document.querySelector('[data-screen="subliasistente"]'); if (b) b.click(); }
      setTimeout(function () { window.SublichatSubliAsistente.open(); inst.conCliente(ctx); }, 30);
    }
  };
})();
