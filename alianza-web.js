// alianza-web.js · R215 — ETAPA D Publinexthn: portal de Diana. Solo pinta: todas las cuentas salen de /api/alianza.
// Sesión propia de alianza (token «alz1.…»); sin Firebase. Si la sesión vence o la cierran, vuelve al login.
(function () {
  'use strict';
  const KEY = 'publinexthn_sesion';
  const $ = (id) => document.getElementById(id);
  const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const opId = () => (crypto.randomUUID ? crypto.randomUUID() : (Date.now().toString(36) + Math.random().toString(36).slice(2, 12)));
  const leerSesion = () => { try { const s = JSON.parse(localStorage.getItem(KEY) || 'null'); return s && s.token && Date.parse(s.venceAt) > Date.now() ? s : null; } catch (_) { return null; } };
  const guardarSesion = (s) => { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch (_) {} };
  const borrarSesion = () => { try { localStorage.removeItem(KEY); } catch (_) {} };
  const hoyHN = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Tegucigalpa' });
  const fecha = (ymd) => { if (!ymd) return '—'; let t = String(ymd); if (t.includes('T')) t = new Date(t).toLocaleDateString('en-CA', { timeZone: 'America/Tegucigalpa' }); const [y, m, d] = t.slice(0, 10).split('-'); return `${d}/${m}/${y}`; };
  const corteNombre = (id) => { const m = /^(\d{4})-(\d{2})-([AB])$/.exec(id || ''); if (!m) return id || ''; const mes = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'][+m[2] - 1]; return `${m[3] === 'A' ? '1–15' : '16–fin'} de ${mes} ${m[1]}`; };

  function toast(msg) { const t = $('azToast'); t.textContent = msg; t.hidden = false; clearTimeout(toast._t); toast._t = setTimeout(() => { t.hidden = true; }, 3200); }

  async function api(accion, datos = {}) {
    const s = leerSesion();
    if (!s) { salir(true); throw new Error('Sesión vencida.'); }
    const r = await fetch('/api/alianza', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + s.token }, body: JSON.stringify({ accion, ...datos }) });
    const j = await r.json().catch(() => ({}));
    if (r.status === 401 || r.status === 403 && /baja/.test(j.error || '')) { salir(true); throw new Error(j.error || 'Sesión cerrada.'); }
    if (!r.ok || j.ok === false) { const e = new Error(j.error || 'No se pudo completar.'); e.datos = j; throw e; }
    return j;
  }

  // ------------------------------------------------------------------ iconos propios (trazo)
  const I = (p) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}</svg>`;
  const ICON = {
    inicio: I('<path d="M3 11.5 12 4l9 7.5"/><path d="M5 10v10h14V10"/>'),
    clientes: I('<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.8-3.6 3.4-5.5 6.5-5.5s5.7 1.9 6.5 5.5"/><path d="M16 4.6a3.5 3.5 0 0 1 0 6.8M18 14.8c1.9.8 3.1 2.5 3.5 5.2"/>'),
    renovaciones: I('<path d="M20 12a8 8 0 1 1-2.3-5.6"/><path d="M20 4v4.5h-4.5"/><path d="M12 8v4l2.5 2"/>'),
    mejores: I('<path d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8L3.5 9.7l5.9-.9z"/>'),
    ganancias: I('<path d="M4 19V5"/><path d="M4 19h16"/><path d="M8 15l3.5-4 3 2.5L19 8"/>'),
    cortes: I('<rect x="4" y="3.5" width="16" height="17" rx="2"/><path d="M8 8h8M8 12h8M8 16h5"/>'),
    negocio: I('<path d="M4 9.5 5.5 4h13L20 9.5"/><path d="M4 9.5a2.7 2.7 0 0 0 5.3 0 2.7 2.7 0 0 0 5.4 0 2.7 2.7 0 0 0 5.3 0"/><path d="M5 11.5V20h14v-8.5"/><path d="M10 20v-5h4v5"/>'),
  };
  const SECCIONES = [['inicio', 'Inicio'], ['clientes', 'Mis clientes'], ['renovaciones', 'Renovaciones'], ['mejores', 'Mejores clientes'], ['ganancias', 'Mis ganancias'], ['cortes', 'Cortes'], ['negocio', 'Mi negocio']];
  let actual = 'inicio';
  let cacheClientes = null;

  function pintarNav() {
    const html = SECCIONES.map(([k, t]) => `<button type="button" data-sec="${k}"${k === actual ? ' aria-current="page"' : ''}>${ICON[k]}<span>${t}</span></button>`).join('');
    $('azNav').innerHTML = html; $('azNavMovil').innerHTML = html;
  }
  function ir(sec) {
    actual = SECCIONES.some(([k]) => k === sec) ? sec : 'inicio';
    pintarNav();
    $('azTitulo').textContent = SECCIONES.find(([k]) => k === actual)[1];
    try { history.replaceState(null, '', '#' + actual); } catch (_) {}
    window.scrollTo(0, 0);
    VISTAS[actual]().catch((e) => { $('azVista').innerHTML = `<div class="az-card az-vacio">${esc(e.message)}</div>`; });
  }
  const cargando = () => { $('azVista').innerHTML = '<div class="az-card az-vacio">Cargando…</div>'; };

  // ------------------------------------------------------------------ modal
  function modal(html, alAbrir) {
    $('azModalBody').innerHTML = html; $('azModal').hidden = false;
    const cerrar = () => { $('azModal').hidden = true; $('azModalBody').innerHTML = ''; };
    $('azModalBody').querySelectorAll('[data-cerrar]').forEach((b) => b.addEventListener('click', cerrar));
    if (alAbrir) alAbrir($('azModalBody'), cerrar);
    const f = $('azModalBody').querySelector('input,select,textarea'); if (f) f.focus();
  }
  $('azModal').addEventListener('click', (e) => { if (e.target === $('azModal')) { $('azModal').hidden = true; } });
  async function enviar(btn, fn) { btn.disabled = true; try { await fn(); } catch (e) { toast(e.message); } finally { btn.disabled = false; } }

  // ------------------------------------------------------------------ vistas
  const kpi = (l, v, s, rojo) => `<div class="az-card${rojo ? ' az-kpi-rojo' : ''}"><div class="az-kpi-l">${esc(l)}</div><div class="az-kpi-v">${esc(v)}</div>${s ? `<div class="az-kpi-s">${esc(s)}</div>` : ''}</div>`;
  const PERIODOS = [['hoy', 'Hoy'], ['semana', 'Semana'], ['quincena', 'Quincena'], ['mes', 'Mes'], ['anio', 'Año']];
  let periodoInicio = 'quincena';
  const listaVence = (xs, vacio) => xs.length ? `<table class="az-tabla"><tbody>${xs.slice(0, 8).map((v) => `<tr><td><span class="az-cod">${esc(v.codigo)}</span> ${esc(v.nombre)}<div class="az-kpi-s">${esc(v.plataforma)}</div></td><td class="num">${fecha(v.vence)}</td></tr>`).join('')}</tbody></table>` : `<div class="az-vacio">${vacio}</div>`;

  const VISTAS = {
    async inicio() {
      cargando();
      const [t, c] = await Promise.all([api('tablero'), api('ver_corte')]);
      const p = t.periodos[periodoInicio];
      const r = c.resumen || {};
      $('azVista').innerHTML = `
        <div class="az-seg" role="group">${PERIODOS.map(([k, n]) => `<button type="button" data-per="${k}" aria-pressed="${k === periodoInicio}">${n}</button>`).join('')}</div>
        <div class="az-grid az-g4">
          ${kpi('Cobrado', p.cobrado, `${p.ventas + p.renovaciones} cobros · ticket ${p.ticket}`)}
          ${kpi('Mi ganancia', p.ganancia, '50 % de la ganancia', true)}
          ${kpi('Cuota de liquidación', p.cuota, 'Costo + 50 % de Sublicuentas')}
          ${kpi('Ventas / renovaciones', `${p.ventas} / ${p.renovaciones}`, `${t.clientes.activos} clientes activos · ${t.clientes.conServicioVigente} con servicio vigente`)}
        </div>
        ${p.sinCosto ? `<p class="az-aviso" style="margin-top:12px">${p.sinCosto} cobro(s) sin costo todavía: no entran en la ganancia hasta que Sublicuentas ponga el costo.</p>` : ''}
        <div class="az-grid az-g3" style="margin-top:12px">
          <div class="az-card"><h2>Corte actual <small>${esc(corteNombre((() => { const [yy, mm, dd] = hoyHN().split('-'); return `${yy}-${mm}-${+dd <= 15 ? 'A' : 'B'}`; })()))}</small></h2>
            ${c.estado === 'ABIERTO' ? `
              <div class="az-fila"><span>Cobrado</span><b>${esc(r.ingresos)}</b></div>
              <div class="az-fila"><span>Costo de cuentas</span><b>${esc(r.costos)}</b></div>
              <div class="az-fila"><span>Mi ganancia</span><b>${esc(r.parteDiana)}</b></div>
              <div class="az-fila az-total"><span>A pagar a Sublicuentas</span><b>${esc(r.aPagar)}</b></div>
              <button class="az-btn az-btn-chico" type="button" data-ir="cortes" style="margin-top:10px">Ver corte</button>` : `<div class="az-vacio">Corte ${esc(c.estado)}</div>`}
          </div>
          <div class="az-card"><h2>Vencen en 7 días <small>${t.vencenPronto.length}</small></h2>${listaVence(t.vencenPronto, 'Nada vence esta semana.')}</div>
          <div class="az-card"><h2>Cobros pendientes <small>${t.pendientesCobro.cantidad}</small></h2>
            <div class="az-kpi-v">${esc(t.pendientesCobro.monto)}</div><div class="az-kpi-s">Aún no cuentan en el corte.</div>
            <button class="az-btn az-btn-chico" type="button" data-ir="renovaciones" style="margin-top:12px">Confirmar cobros</button></div>
        </div>`;
      $('azVista').querySelectorAll('[data-per]').forEach((b) => b.addEventListener('click', () => { periodoInicio = b.dataset.per; VISTAS.inicio(); }));
      $('azVista').querySelectorAll('[data-ir]').forEach((b) => b.addEventListener('click', () => ir(b.dataset.ir)));
    },

    async clientes() {
      cargando();
      const r = await api('listar_clientes'); cacheClientes = r.clientes;
      const pintar = (q) => {
        const qq = q.trim().toLowerCase();
        const xs = r.clientes.filter((c) => !qq || `${c.codigo} ${c.nombre} ${c.telefono}`.toLowerCase().includes(qq));
        $('azTablaCli').innerHTML = xs.length ? xs.map((c) => `<tr class="az-click" data-id="${esc(c.id)}"><td><span class="az-cod">${esc(c.codigo)}</span></td><td>${esc(c.nombre)}</td><td class="az-ocultar-movil">${esc(c.telefono || '—')}</td><td><span class="az-chip ${c.estado === 'activo' ? 'az-chip-ok' : ''}">${c.estado === 'activo' ? 'Activo' : 'Inactivo'}</span></td></tr>`).join('') : `<tr><td colspan="4" class="az-vacio">${r.clientes.length ? 'Nadie coincide con la búsqueda.' : 'Aún no tiene clientes. Agregue el primero.'}</td></tr>`;
        $('azTablaCli').querySelectorAll('[data-id]').forEach((tr) => tr.addEventListener('click', () => fichaCliente(tr.dataset.id)));
      };
      $('azVista').innerHTML = `<div class="az-barra"><input class="az-buscar" id="azBuscarCli" placeholder="Buscar por código, nombre o teléfono" autocomplete="off"><button class="az-btn az-btn-main" id="azNuevoCli" type="button">Nuevo cliente</button></div>
        <div class="az-card az-scroll"><table class="az-tabla"><thead><tr><th>Código</th><th>Nombre</th><th class="az-ocultar-movil">WhatsApp</th><th>Estado</th></tr></thead><tbody id="azTablaCli"></tbody></table><p class="az-nota">${r.total} cliente(s).</p></div>`;
      pintar('');
      $('azBuscarCli').addEventListener('input', (e) => pintar(e.target.value));
      $('azNuevoCli').addEventListener('click', () => formCliente());
    },

    async renovaciones() {
      cargando();
      const [t, pend] = await Promise.all([api('tablero'), api('listar_cobros', { pendientes: true })]);
      $('azVista').innerHTML = `<div class="az-barra"><button class="az-btn az-btn-main" id="azNuevoCobro" type="button">Registrar cobro</button></div>
        <div class="az-card az-scroll"><h2>Cobros pendientes <small>${pend.cobros.length}</small></h2>
          ${pend.cobros.length ? `<table class="az-tabla"><thead><tr><th></th><th>Cliente</th><th>Servicio</th><th class="num">Precio</th></tr></thead><tbody>${pend.cobros.map((x) => `<tr><td><input type="checkbox" data-pend="${esc(x.id)}" aria-label="Elegir"></td><td><span class="az-cod">${esc(x.clienteCodigo)}</span> ${esc(x.clienteNombre)}</td><td>${esc(x.plataforma)} <span class="az-chip">${x.tipo === 'renovacion' ? 'Renovación' : 'Nueva'}</span></td><td class="num">${esc(x.precio)}</td></tr>`).join('')}</tbody></table>
          <div class="az-barra" style="margin:12px 0 0"><label class="az-field" style="flex-direction:row;align-items:center;gap:8px"><span>Cobrados el</span><input type="date" id="azFechaLote" value="${hoyHN()}" max="${hoyHN()}"></label><button class="az-btn az-btn-main" id="azConfirmar" type="button" disabled>Confirmar elegidos</button></div>` : '<div class="az-vacio">No hay cobros pendientes.</div>'}
        </div>
        <div class="az-grid az-g2" style="margin-top:12px">
          <div class="az-card"><h2>Vencen en 7 días <small>${t.vencenPronto.length}</small></h2>${listaVence(t.vencenPronto, 'Nada vence esta semana.')}</div>
          <div class="az-card"><h2>Vencidos sin renovar <small>últimos 30 días</small></h2>${listaVence(t.enRiesgo, 'Ningún cliente en riesgo.')}</div>
        </div>`;
      $('azNuevoCobro').addEventListener('click', () => formCobro());
      const btn = $('azConfirmar');
      if (btn) {
        const elegidos = () => [...$('azVista').querySelectorAll('[data-pend]:checked')].map((c) => c.dataset.pend);
        $('azVista').querySelectorAll('[data-pend]').forEach((c) => c.addEventListener('change', () => { btn.disabled = !elegidos().length; btn.textContent = elegidos().length ? `Confirmar ${elegidos().length}` : 'Confirmar elegidos'; }));
        btn.addEventListener('click', () => enviar(btn, async () => { const r = await api('confirmar_cobros', { ids: elegidos(), fechaCobro: $('azFechaLote').value }); toast(r.duplicado ? 'Ese lote ya estaba confirmado.' : `${r.confirmados} cobro(s) confirmados.`); VISTAS.renovaciones(); }));
      }
    },

    async mejores() {
      cargando();
      const t = await api('tablero');
      const TABS = [['porIngreso', 'Por ingreso'], ['porGanancia', 'Por ganancia'], ['porFrecuencia', 'Más compras'], ['masAntiguos', 'Más antiguos']];
      let tab = 'porIngreso';
      const pintar = () => {
        const xs = t.mejores[tab];
        $('azVista').innerHTML = `<div class="az-seg" role="group">${TABS.map(([k, n]) => `<button type="button" data-tab="${k}" aria-pressed="${k === tab}">${n}</button>`).join('')}</div>
          <div class="az-card az-scroll">${xs.length ? `<table class="az-tabla"><thead><tr><th>#</th><th>Cliente</th><th class="num">Ingreso</th><th class="num">Mi ganancia</th><th class="num">Compras</th><th class="az-ocultar-movil">Cliente desde</th><th class="az-ocultar-movil">Última</th></tr></thead><tbody>${xs.map((c, i) => `<tr class="az-click" data-id="${esc(c.clienteId)}"><td>${i + 1}</td><td><span class="az-cod">${esc(c.codigo)}</span> ${esc(c.nombre)}</td><td class="num">${esc(c.ingreso)}</td><td class="num">${esc(c.ganancia)}</td><td class="num">${c.compras}</td><td class="az-ocultar-movil">${fecha(c.primera)}</td><td class="az-ocultar-movil">${fecha(c.ultima)}</td></tr>`).join('')}</tbody></table>` : '<div class="az-vacio">Todavía no hay cobros confirmados.</div>'}</div>
          <div class="az-card" style="margin-top:12px"><h2>Clientes en riesgo <small>vencieron y no renovaron</small></h2>${listaVence(t.enRiesgo, 'Ningún cliente en riesgo.')}</div>`;
        $('azVista').querySelectorAll('[data-tab]').forEach((b) => b.addEventListener('click', () => { tab = b.dataset.tab; pintar(); }));
        $('azVista').querySelectorAll('tr[data-id]').forEach((tr) => tr.addEventListener('click', () => fichaCliente(tr.dataset.id)));
      };
      pintar();
    },

    async ganancias() {
      cargando();
      const t = await api('tablero'); const m = t.periodos.mes, a = t.periodos.anio;
      $('azVista').innerHTML = `<div class="az-grid az-g4">
          ${kpi('Mi ganancia del mes', m.ganancia, `Cobrado ${m.cobrado}`, true)}
          ${kpi('Cuota del mes', m.cuota, 'Costo + 50 % de Sublicuentas')}
          ${kpi('Mi ganancia del año', a.ganancia, `Cobrado ${a.cobrado}`)}
          ${kpi('Ticket medio del mes', m.ticket, `${m.ventas} nuevas · ${m.renovaciones} renovaciones`)}
        </div>
        <div class="az-card az-scroll" style="margin-top:12px"><h2>Por servicio <small>todo el historial</small></h2>
          ${t.porPlataforma.length ? `<table class="az-tabla"><thead><tr><th>Servicio</th><th class="num">Cobros</th><th class="num">Cobrado</th><th class="num">Costo</th><th class="num">Ganancia</th><th class="num">Mi 50 %</th><th class="num">Sublicuentas 50 %</th></tr></thead><tbody>${t.porPlataforma.map((q) => `<tr><td>${esc(q.plataforma)}${q.sinCosto ? ` <span class="az-chip az-chip-av">${q.sinCosto} sin costo</span>` : ''}</td><td class="num">${q.cobros}</td><td class="num">${esc(q.ingreso)}</td><td class="num">${esc(q.costo)}</td><td class="num">${esc(q.utilidad)}</td><td class="num"><b>${esc(q.diana)}</b></td><td class="num">${esc(q.sublicuentas)}</td></tr>`).join('')}</tbody></table>` : '<div class="az-vacio">Todavía no hay cobros confirmados.</div>'}
          <p class="az-nota">La ganancia de cada cobro es precio − costo de la cuenta, repartida 50/50. El costo lo pone Sublicuentas.</p></div>`;
    },

    async cortes() {
      cargando();
      const [c, l] = await Promise.all([api('ver_corte'), api('listar_cortes')]);
      // Cortes que ya terminaron y siguen sin cerrar (los últimos 2) — para que Diana los cierre a tiempo.
      const hoy = hoyHN(), ids = [];
      const [y, m, d] = hoy.split('-').map(Number);
      ids.push(d > 15 ? `${y}-${String(m).padStart(2, '0')}-A` : (m === 1 ? `${y - 1}-12-B` : `${y}-${String(m - 1).padStart(2, '0')}-B`));
      const cerrados = new Set(l.cortes.map((x) => x.periodoId));
      const porCerrar = [];
      for (const id of ids) if (!cerrados.has(id)) { const v = await api('ver_corte', { periodoId: id }); if (v.estado === 'ABIERTO' && v.resumen.incluidos + v.resumen.porVerificarCosto > 0) porCerrar.push([id, v]); }
      const bloque = (id, v, actualCorte) => { const r = v.resumen; return `<div class="az-card"><h2>${esc(corteNombre(id))} <small>${actualCorte ? 'en curso' : 'listo para cerrar'}</small></h2>
        <div class="az-fila"><span>Cobrado (${r.incluidos} cobros)</span><b>${esc(r.ingresos)}</b></div>
        <div class="az-fila"><span>Costo de cuentas</span><b>${esc(r.costos)}</b></div>
        <div class="az-fila"><span>Ganancia</span><b>${esc(r.utilidad)}</b></div>
        <div class="az-fila"><span>Mi 50 %</span><b>${esc(r.parteDiana)}</b></div>
        <div class="az-fila"><span>50 % Sublicuentas</span><b>${esc(r.parteSublicuentas)}</b></div>
        <div class="az-fila az-total"><span>A pagar a Sublicuentas</span><b>${esc(r.aPagar)}</b></div>
        ${r.porVerificarCosto ? `<p class="az-aviso" style="margin:10px 0 0">${r.porVerificarCosto} cobro(s) sin costo: Sublicuentas debe ponerlo antes del cierre.</p>` : ''}
        ${r.conPerdida ? '<p class="az-aviso" style="margin:10px 0 0">El corte sale con pérdida: Sublicuentas debe revisarlo antes del cierre.</p>' : ''}
        ${actualCorte ? `<p class="az-nota">Se cierra el ${id.endsWith('A') ? '15' : 'último día del mes'}.</p>` : `<button class="az-btn az-btn-rojo" type="button" data-cerrar-corte="${esc(id)}" style="margin-top:12px">Cerrar corte</button>`}
      </div>`; };
      const actualId = (() => { const dd = d <= 15 ? 'A' : 'B'; return `${y}-${String(m).padStart(2, '0')}-${dd}`; })();
      $('azVista').innerHTML = `<div class="az-grid az-g2">${porCerrar.map(([id, v]) => bloque(id, v, false)).join('')}${c.estado === 'ABIERTO' ? bloque(actualId, c, !c.sePuedeCerrar) : ''}</div>
        <div class="az-card az-scroll" style="margin-top:12px"><h2>Cortes cerrados</h2>
          ${l.cortes.length ? `<table class="az-tabla"><thead><tr><th>Corte</th><th>Cerrado</th><th class="num">A pagar</th><th class="num">Pagos avisados</th><th></th></tr></thead><tbody>${l.cortes.map((x) => `<tr><td>${esc(corteNombre(x.periodoId))}</td><td>${fecha(x.cerradoAt)}</td><td class="num"><b>${esc(x.aPagar)}</b></td><td class="num">${esc(x.reportado)}</td><td class="num"><button class="az-btn az-btn-chico" type="button" data-pagar="${esc(x.periodoId)}" data-monto="${esc(String(x.aPagar).replace(/[L,]/g, ''))}">Avisar pago</button></td></tr>`).join('')}</tbody></table>` : '<div class="az-vacio">Aún no ha cerrado cortes.</div>'}
          <p class="az-nota">Al cerrar, lo que debe pagar queda registrado en Sublicuentas. El pago se da por recibido cuando Sublicuentas lo confirma en su banco.</p></div>`;
      $('azVista').querySelectorAll('[data-cerrar-corte]').forEach((b) => b.addEventListener('click', () => confirmarCierre(b.dataset.cerrarCorte)));
      $('azVista').querySelectorAll('[data-pagar]').forEach((b) => b.addEventListener('click', () => formPago(b.dataset.pagar, b.dataset.monto)));
    },

    async negocio() {
      cargando();
      const n = await api('mi_negocio'); const p = n.perfil;
      $('azVista').innerHTML = `<div class="az-grid az-g2">
        <div class="az-card"><div class="az-negocio-head"><img src="/assets/alianza/publinexthn-personaje.jpg" alt=""><img src="/assets/alianza/publinexthn-logo.jpg" alt="Publinexthn" style="width:200px;border-radius:0"></div>
          <div class="az-form">
            <label class="az-field"><span>Lema</span><input id="azLema" maxlength="80" value="${esc(p.lema)}"></label>
            <label class="az-field"><span>WhatsApp de contacto</span><input id="azContacto" inputmode="tel" placeholder="+504 9999-9999" value="${esc(p.contacto)}"></label>
            <label class="az-field"><span>Correo</span><input id="azCorreo" type="email" value="${esc(p.correo)}"></label>
            <label class="az-field"><span>Horario de atención</span><input id="azHorario" maxlength="120" placeholder="Lunes a sábado, 8:00 a. m. – 8:00 p. m." value="${esc(p.horario)}"></label>
            <div class="az-acciones"><button class="az-btn az-btn-main" id="azGuardarNeg" type="button">Guardar</button></div>
          </div></div>
        <div class="az-card"><h2>Costo de las cuentas <small>lo pone Sublicuentas</small></h2>
          ${n.costos.length ? n.costos.map((c) => `<div class="az-fila"><span>${esc(c.plataforma)}</span><b>${esc(c.costo)}</b></div>`).join('') : '<div class="az-vacio">Sublicuentas aún no ha puesto costos.</div>'}
          <h2 style="margin-top:18px">Medios de cobro</h2><p class="az-nota" style="margin:0">Se activan cuando Diana autorice mostrar las cuentas. Por seguridad no se guardan números de identidad.</p></div>
      </div>`;
      $('azGuardarNeg').addEventListener('click', (e) => enviar(e.currentTarget, async () => { await api('guardar_negocio', { perfil: { lema: $('azLema').value, contacto: $('azContacto').value, correo: $('azCorreo').value, horario: $('azHorario').value } }); toast('Guardado.'); }));
    },
  };

  // ------------------------------------------------------------------ formularios
  function formCliente(c) {
    modal(`<h3>${c ? 'Editar cliente' : 'Nuevo cliente'}</h3><div class="az-form">
      <label class="az-field"><span>Nombre</span><input id="fNom" maxlength="80" value="${esc(c ? c.nombre : '')}"></label>
      <label class="az-field"><span>WhatsApp <small>(opcional, con código de país si no es de Honduras)</small></span><input id="fTel" inputmode="tel" value="${esc(c ? c.telefono : '')}"></label>
      <label class="az-field"><span>Notas</span><textarea id="fNot" rows="2" maxlength="500">${esc(c ? c.notas : '')}</textarea></label>
      ${c ? `<label class="az-check"><input type="checkbox" id="fAct"${c.estado === 'activo' ? ' checked' : ''}> Cliente activo</label>` : ''}
      <div class="az-acciones"><button class="az-btn" data-cerrar type="button">Cancelar</button><button class="az-btn az-btn-main" id="fOk" type="button">Guardar</button></div></div>`, (m, cerrar) => {
      const op = opId();
      m.querySelector('#fOk').addEventListener('click', (e) => enviar(e.currentTarget, async () => {
        if (c) await api('actualizar_cliente', { id: c.id, operationId: op, cambios: { nombre: m.querySelector('#fNom').value, telefono: m.querySelector('#fTel').value, notas: m.querySelector('#fNot').value, estado: m.querySelector('#fAct').checked ? 'activo' : 'inactivo' } });
        else { const r = await api('crear_cliente', { nombre: m.querySelector('#fNom').value, telefono: m.querySelector('#fTel').value, notas: m.querySelector('#fNot').value, operationId: op }); toast(`Cliente ${r.codigo} creado.`); }
        cerrar(); if (actual === 'clientes') VISTAS.clientes();
      }));
    });
  }

  async function fichaCliente(id) {
    const [c, h] = await Promise.all([api('ver_cliente', { id }), api('listar_cobros', { clienteId: id })]).catch((e) => { toast(e.message); return []; });
    if (!c) return;
    const x = c.cliente;
    modal(`<h3><span class="az-cod">${esc(x.codigo)}</span> ${esc(x.nombre)}</h3>
      <div class="az-fila"><span>WhatsApp</span><b>${esc(x.telefono || '—')}</b></div>
      <div class="az-fila"><span>Estado</span><b>${x.estado === 'activo' ? 'Activo' : 'Inactivo'}</b></div>
      ${x.notas ? `<p class="az-nota">${esc(x.notas)}</p>` : ''}
      <h3 style="margin-top:16px;font-size:15px">Servicios y cobros</h3>
      ${h.cobros.length ? `<table class="az-tabla"><tbody>${h.cobros.map((k) => `<tr><td>${esc(k.plataforma)}<div class="az-kpi-s">${k.cobrado ? 'Cobrado ' + fecha(k.fechaCobro) : 'Pendiente de cobro'}${k.vence ? ' · vence ' + fecha(k.vence) : ''}</div></td><td class="num">${esc(k.precio)}</td></tr>`).join('')}</tbody></table>` : '<div class="az-vacio">Sin cobros todavía.</div>'}
      <div class="az-acciones"><button class="az-btn" data-cerrar type="button">Cerrar</button><button class="az-btn" id="fEdit" type="button">Editar</button><button class="az-btn az-btn-main" id="fCobro" type="button">Registrar cobro</button></div>`, (m) => {
      m.querySelector('#fEdit').addEventListener('click', () => formCliente(x));
      m.querySelector('#fCobro').addEventListener('click', () => formCobro(x.id));
    });
  }

  async function formCobro(clienteId) {
    if (!cacheClientes) cacheClientes = (await api('listar_clientes')).clientes;
    const activos = cacheClientes.filter((c) => c.estado === 'activo');
    if (!activos.length) { toast('Primero agregue un cliente.'); return; }
    const hoy = hoyHN();
    modal(`<h3>Registrar cobro</h3><div class="az-form">
      <label class="az-field"><span>Cliente</span><select id="fCli">${activos.map((c) => `<option value="${esc(c.id)}"${c.id === clienteId ? ' selected' : ''}>${esc(c.codigo)} · ${esc(c.nombre)}</option>`).join('')}</select></label>
      <div class="az-form-2"><label class="az-field"><span>Servicio</span><input id="fPlat" maxlength="60" placeholder="Netflix" list="fPlats"></label>
        <label class="az-field"><span>Tipo</span><select id="fTipo"><option value="renovacion">Renovación</option><option value="nueva">Venta nueva</option></select></label></div>
      <datalist id="fPlats">${['Netflix', 'Disney+', 'Max', 'Prime Video', 'Spotify', 'YouTube Premium', 'Crunchyroll', 'Paramount+', 'Vix', 'IPTV', 'Canva'].map((p) => `<option value="${p}">`).join('')}</datalist>
      <div class="az-form-2"><label class="az-field"><span>Precio al cliente</span><input id="fPre" inputmode="decimal" placeholder="150"></label>
        <label class="az-field"><span>Vence</span><input id="fVen" type="date"></label></div>
      <label class="az-check"><input type="checkbox" id="fCob" checked> Ya me pagó</label>
      <label class="az-field" id="fFechaBox"><span>Fecha del cobro</span><input id="fFec" type="date" value="${hoy}" max="${hoy}"></label>
      <label class="az-field"><span>Cuenta de Sublicuentas que usa <small>(opcional)</small></span><input id="fCta" maxlength="120"></label>
      <p class="az-nota" style="margin:0">El costo de la cuenta lo pone Sublicuentas; con eso se calcula su ganancia.</p>
      <div class="az-acciones"><button class="az-btn" data-cerrar type="button">Cancelar</button><button class="az-btn az-btn-main" id="fOk" type="button">Guardar</button></div></div>`, (m, cerrar) => {
      const op = opId();
      m.querySelector('#fCob').addEventListener('change', (e) => { m.querySelector('#fFechaBox').hidden = !e.target.checked; });
      m.querySelector('#fOk').addEventListener('click', (e) => enviar(e.currentTarget, async () => {
        const pre = m.querySelector('#fPre').value.replace(/[L,\s]/gi, '');
        if (!/^\d+(\.\d{1,2})?$/.test(pre)) throw new Error('Escriba el precio en lempiras, por ejemplo 150 o 150.50');
        await api('registrar_cobro', { clienteId: m.querySelector('#fCli').value, plataforma: m.querySelector('#fPlat').value, tipo: m.querySelector('#fTipo').value, precio: pre, vence: m.querySelector('#fVen').value || null,
          cobrado: m.querySelector('#fCob').checked, fechaCobro: m.querySelector('#fFec').value, cuentaRef: m.querySelector('#fCta').value, operationId: op });
        toast('Cobro registrado.'); cerrar(); if (VISTAS[actual]) VISTAS[actual]();
      }));
    });
  }

  function confirmarCierre(periodoId) {
    modal(`<h3>Cerrar corte ${esc(corteNombre(periodoId))}</h3><p>Al cerrar, el corte queda fijo y lo que debe pagar queda registrado en Sublicuentas. Esto no se puede deshacer; cualquier corrección se hace con un ajuste.</p>
      <div class="az-acciones"><button class="az-btn" data-cerrar type="button">Cancelar</button><button class="az-btn az-btn-rojo" id="fOk" type="button">Cerrar corte</button></div>`, (m, cerrar) => {
      m.querySelector('#fOk').addEventListener('click', (e) => enviar(e.currentTarget, async () => { const r = await api('cerrar_corte', { periodoId }); toast(r.duplicado ? 'Ese corte ya estaba cerrado.' : `Corte cerrado. A pagar: ${r.aPagar}`); cerrar(); VISTAS.cortes(); }));
    });
  }

  function formPago(periodoId, monto) {
    const hoy = hoyHN();
    modal(`<h3>Avisar pago · ${esc(corteNombre(periodoId))}</h3><div class="az-form">
      <div class="az-form-2"><label class="az-field"><span>Monto</span><input id="fMon" inputmode="decimal" value="${esc(monto)}"></label><label class="az-field"><span>Fecha</span><input id="fFec" type="date" value="${hoy}" max="${hoy}"></label></div>
      <label class="az-field"><span>Referencia de la transferencia</span><input id="fRef" maxlength="80"></label>
      <p class="az-nota" style="margin:0">Es un aviso: Sublicuentas confirma el pago cuando lo ve en su banco.</p>
      <div class="az-acciones"><button class="az-btn" data-cerrar type="button">Cancelar</button><button class="az-btn az-btn-main" id="fOk" type="button">Avisar</button></div></div>`, (m, cerrar) => {
      m.querySelector('#fOk').addEventListener('click', (e) => enviar(e.currentTarget, async () => { await api('reportar_pago', { periodoId, monto: m.querySelector('#fMon').value.replace(/[L,\s]/gi, ''), fecha: m.querySelector('#fFec').value, referencia: m.querySelector('#fRef').value }); toast('Pago avisado.'); cerrar(); VISTAS.cortes(); }));
    });
  }

  // ------------------------------------------------------------------ sesión
  async function salir(silencioso) {
    const s = leerSesion();
    if (s && !silencioso) { try { await fetch('/api/alianza', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + s.token }, body: JSON.stringify({ accion: 'salir' }) }); } catch (_) {} }
    borrarSesion(); cacheClientes = null;
    $('azApp').hidden = true; $('azLogin').hidden = false; $('azPass').value = '';
    cargarTurnstile();
  }

  const TS = { activo: false, widget: null, token: '', listo: null };
  function cargarTurnstile() {
    if (TS.listo) return TS.listo;
    TS.listo = (async () => {
      try { const r = await fetch('/api/login', { method: 'GET', cache: 'no-store' }); const c = await r.json(); TS.activo = !!(c && c.activo && c.siteKey); TS.siteKey = TS.activo ? String(c.siteKey) : ''; } catch (_) { TS.activo = false; }
      if (!TS.activo) return;
      await new Promise((ok, mal) => { if (window.turnstile) return ok(); const sc = document.createElement('script'); sc.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'; sc.async = true; sc.onload = ok; sc.onerror = () => mal(new Error('turnstile')); document.head.appendChild(sc); });
      const box = $('azTs'); box.hidden = false;
      TS.widget = window.turnstile.render(box, { sitekey: TS.siteKey, action: 'login', theme: 'light', language: 'es', callback: (t) => { TS.token = t; }, 'expired-callback': () => { TS.token = ''; }, 'error-callback': () => { TS.token = ''; } });
    })().catch(() => { TS.listo = null; });
    return TS.listo;
  }

  async function entrar() {
    const usuario = $('azUser').value.trim().toLowerCase(), clave = $('azPass').value;
    if (!usuario || !clave) { $('azErr').textContent = 'Escriba usuario y clave.'; return; }
    if (TS.activo && !TS.token) { $('azErr').textContent = 'Confirme la verificación de seguridad.'; return; }
    const btn = $('azEntrar'); btn.disabled = true; btn.textContent = 'Validando…'; $('azErr').textContent = '';
    try {
      const r = await fetch('/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(TS.token ? { usuario, clave, turnstileToken: TS.token } : { usuario, clave }) });
      const j = await r.json().catch(() => ({}));
      if (j.token && !j.alianzaToken) { $('azErr').textContent = 'Este acceso es solo para la alianza. Entre por Sublichat.'; return; }
      if (!r.ok || !j.alianzaToken) { $('azErr').textContent = (r.status === 429 || r.status === 503 || r.status === 403) && j.error ? j.error : 'Usuario o clave incorrectos.'; return; }
      guardarSesion({ token: j.alianzaToken, venceAt: j.venceAt, usuario: j.usuario });
      iniciar();
    } catch (_) { $('azErr').textContent = 'Sin conexión. Intente de nuevo.'; }
    finally { btn.disabled = false; btn.textContent = 'Entrar'; $('azPass').value = ''; TS.token = ''; try { if (TS.widget != null && window.turnstile) window.turnstile.reset(TS.widget); } catch (_) {} }
  }

  function iniciar() {
    const s = leerSesion();
    if (!s) { $('azLogin').hidden = false; $('azApp').hidden = true; cargarTurnstile(); return; }
    $('azLogin').hidden = true; $('azApp').hidden = false;
    $('azQuien').textContent = 'Publinexthn';
    ir((location.hash || '').slice(1) || 'inicio');
  }

  document.addEventListener('click', (e) => { const b = e.target.closest('[data-sec]'); if (b) ir(b.dataset.sec); });
  $('azEntrar').addEventListener('click', entrar);
  $('azPass').addEventListener('keydown', (e) => { if (e.key === 'Enter') entrar(); });
  $('azUser').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('azPass').focus(); });
  $('azSalir').addEventListener('click', () => salir(false));
  iniciar();
})();
