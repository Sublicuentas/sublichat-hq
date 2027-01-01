// alianza-web.js · R215/R216 — ETAPA D Publinexthn (12 módulos): portal de Diana. Solo pinta: todas las cuentas salen de /api/alianza.
// Sesión propia de alianza (token «alz1.…»); sin Firebase. Si la sesión vence o la cierran, vuelve al login.
(function () {
  'use strict';
  const KEY = 'publinexthn_sesion';
  // R219 · La APK carga ESTE MISMO archivo (copia fiel en su public/) y pasa AlianzaConfig: base de la API, abrir enlaces,
  // guardar archivos con Android y volver a su propio login. En la Web no existe y todo queda igual.
  const CFG = window.AlianzaConfig || {};
  const BASE = String(CFG.apiBase || '').replace(/\/$/, '');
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

  // R231 · Lo leído queda en memoria 90 s (y se precarga): ir de una sección a otra o de Hoy a Semana es inmediato,
  // sin volver a pedirlo. Cualquier acción que cambie algo borra la memoria para que todo salga al día.
  const LECTURA = /^(listar_|ver_|tablero$|mi_negocio$|telegram_estado$|analitica$|reporte$|ficha_cliente$)/;
  const memoria = new Map();
  const copiar = (x) => (typeof structuredClone === 'function' ? structuredClone(x) : JSON.parse(JSON.stringify(x)));
  async function api(accion, datos = {}) {
    if (!LECTURA.test(accion)) { const r = await apiRed(accion, datos); memoria.clear(); return r; }
    const k = accion + '|' + JSON.stringify(datos), m = memoria.get(k);
    if (m && Date.now() - m.t < 90000) return copiar(await m.p);
    const p = apiRed(accion, datos); memoria.set(k, { t: Date.now(), p }); p.catch(() => memoria.delete(k));
    return copiar(await p);
  }
  function precargar() { // en segundo plano, una a la vez, para que cada sección abra al instante
    const lista = [['tablero'], ['ver_corte'], ['listar_clientes'], ['listar_pedidos'], ['listar_cobros', { pendientes: true }], ['listar_combos'], ['analitica'], ['listar_cobros'], ['listar_cortes'], ['listar_sorteos'], ['mi_negocio']];
    let i = 0; const sig = () => { if (i >= lista.length || !leerSesion()) return; const [a, d] = lista[i++]; api(a, d).catch(() => {}).then(() => setTimeout(sig, 120)); };
    setTimeout(sig, 600);
  }
  async function apiRed(accion, datos = {}) {
    const s = leerSesion();
    if (!s) { salir(true); throw new Error('Sesión vencida.'); }
    const r = await fetch(BASE + '/api/alianza', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + s.token }, body: JSON.stringify({ accion, ...datos }) });
    const j = await r.json().catch(() => ({}));
    if (r.status === 401 || r.status === 403 && /baja/.test(j.error || '')) { salir(true); throw new Error(j.error || 'Sesión cerrada.'); }
    if (!r.ok || j.ok === false) { const e = new Error(j.error || 'No se pudo completar.'); e.datos = j; throw e; }
    return j;
  }

  // ------------------------------------------------------------------ R231 · íconos de la plantilla Eduna (UIcons; sólidos en la sección activa)
  const ICONO = { inicio: 'home', clientes: 'users', cuentas: 'box-open', pedidos: 'shopping-bag', renovaciones: 'refresh', combos: 'gift', analitica: 'chart-histogram', finanzas: 'chart-histogram', mejores: 'crown', ganancias: 'chart-line-up', cortes: 'receipt', reportes: 'file-excel', entregas: 'box-open', sorteos: 'ticket', negocio: 'shop' };
  const ico = (n, solido) => `<i class="azi azi-${n}${solido ? ' azi-s' : ''}" aria-hidden="true"></i>`;
  const SECCIONES = [['inicio', 'Inicio'], ['clientes', 'Mis clientes'], ['cuentas', 'Mis cuentas'], ['pedidos', 'Ventas y pedidos'], ['renovaciones', 'Renovaciones'], ['combos', 'Combos'], ['finanzas', 'Finanzas'], ['ganancias', 'Ganancias'], ['cortes', 'Cortes'], ['reportes', 'Excel y reportes'], ['sorteos', 'Sorteos'], ['negocio', 'Mi negocio']];
  // R242 · «Mejores clientes» vive dentro de Finanzas y «Entregas» dentro de Ventas y pedidos (botón en cada pantalla)
  const DENTRO = [['mejores', 'Mejores clientes', 'finanzas'], ['entregas', 'Entregas', 'pedidos'], ['analitica', 'Finanzas', 'finanzas']];
  let actual = 'inicio';
  let cacheClientes = null;

  function pintarNav() {
    const html = SECCIONES.map(([k, t]) => `<button type="button" data-sec="${k}"${k === actual ? ' aria-current="page"' : ''}>${ico(ICONO[k])}<span>${t}</span></button>`).join('');
    $('azNav').innerHTML = html; $('azNavMovil').innerHTML = html;
  }
  let navSeq = 0;
  function ir(sec) {
    navSeq++;
    const dentro = DENTRO.find(([k]) => k === sec);
    if (dentro && dentro[0] === 'analitica') sec = 'finanzas';
    actual = SECCIONES.some(([k]) => k === sec) || (dentro && dentro[0] !== 'analitica') ? sec : 'inicio';
    const padre = (DENTRO.find(([k]) => k === actual) || [])[2] || actual;
    const html0 = actual; pintarNav(); if (padre !== html0) { document.querySelectorAll(`#azNav [data-sec="${padre}"], #azNavMovil [data-sec="${padre}"]`).forEach((b) => b.setAttribute('aria-current', 'page')); }
    $('azTitulo').textContent = (SECCIONES.find(([k]) => k === actual) || DENTRO.find(([k]) => k === actual))[1];
    try { history.replaceState(null, '', '#' + actual); } catch (_) {}
    window.scrollTo(0, 0);
    VISTAS[actual]().catch((e) => { $('azVista').innerHTML = `<div class="az-card az-vacio">${esc(e.message)}</div>`; });
  }
  const cargando = () => { const v = $('azVista'), antes = v.firstElementChild; clearTimeout(cargando._t);
    cargando._t = setTimeout(() => { if (v.firstElementChild === antes) v.innerHTML = '<div class="az-esq"><i></i><i></i><i></i><i></i></div><div class="az-esq az-esq-2"><i></i><i></i></div>'; }, 140); };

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
  const ICONO_KPI = [[/cobrad|ingres|vend[ií]/i, 'money-bill-wave', 1], [/ganancia|utilidad/i, 'hand-holding-usd', 3], [/cuota|pagar|liquid|costo/i, 'wallet', 2], [/renov|ventas/i, 'refresh', 4], [/client/i, 'users', 4], [/pendient|venc/i, 'time-past', 2], [/ticket|promedio/i, 'receipt', 1], [/combo/i, 'gift', 3]];
  const kpiIco = (l) => { const x = ICONO_KPI.find(([re]) => re.test(l)) || [0, 'sparkles', 1]; return `<span class="az-kpi-ico az-bg-${x[2]}">${ico(x[1], true)}</span>`; };
  // R275 · lo que le da a Sublicuentas en el corte: una sola cifra y de dónde sale
  const desgloseCorte = (r, titulo) => { const d = r && r.desglose; if (!d) return '';
    // R279 · simple para Diana: 3 cifras grandes y el detalle doblado (cuentas agrupadas por día de pago, nunca una lista de 100 correos)
    const n = (t) => Number(String(t || '0').replace(/[L,\s]/g, '')) || 0, Lx = (v) => (v < 0 ? '−' : '') + 'L' + Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const pc = r.porCuenta || { cuentas: [], ventas: [], yaPagadas: [], sublicuentas: [] };
    const cobre = n(r.ingresos), doy = n(r.aPagar), queda = cobre - doy;
    const caja = (ico, tit, val, color, sub) => `<div style="border:1px solid #e5e7eb;border-radius:14px;padding:12px 14px;background:#fff"><div style="font-size:13px;color:#6b7280">${ico} ${tit}</div><div style="font-size:26px;font-weight:800;color:${color};line-height:1.2">${val}</div>${sub ? `<div style="font-size:12px;color:#6b7280">${sub}</div>` : ''}</div>`;
    const fd = (y) => (y ? y.split('-').reverse().slice(0, 2).join('/') : '');
    const porDia = {}; pc.cuentas.forEach((c) => { (porDia[c.fecha] = porDia[c.fecha] || []).push(c); });
    const dias = Object.keys(porDia).sort().map((f) => { const xs = porDia[f], tot = xs.reduce((a, c) => a + n(c.paga), 0);
      return `<details class="vk-desp"><summary>📅 Paga el ${fd(f)} <small>${xs.length} cuenta${xs.length === 1 ? '' : 's'}</small><b>${Lx(tot)}</b></summary><div>${xs.map((c) => `<div style="padding:8px 0;border-bottom:1px dashed #e5e7eb">
          <div style="font-size:13px"><b>${esc(c.plataforma)}</b> <span style="color:#6b7280;word-break:break-all">${esc(c.correo)}</span>${c.meses > 1 ? ` <small>(${c.meses} meses)</small>` : ''}</div>
          <div style="display:flex;gap:10px;flex-wrap:wrap;font-size:13px;margin-top:2px"><span>Le pago <b>${esc(c.paga)}</b></span><span>Cobré <b>${esc(c.cobrado)}</b></span><span>Me queda <b style="color:${n(c.queda) < 0 ? '#b91c1c' : '#15803d'}">${esc(c.queda)}</b></span></div>
          ${c.clientes.length ? `<div style="font-size:12px;color:#6b7280">${c.clientes.map(esc).join(', ')}</div>` : '<div style="font-size:12px;color:#b45309">Todavía no registro el cobro de este cliente</div>'}</div>`).join('')}</div></details>`; }).join('');
    const filas = (xs) => xs.map((x) => `<div class="az-fila"><span>${esc(x.cliente)} <small>${esc(x.plataforma)} · cobré ${esc(x.cobrado)}</small></span><b>${esc(x.paga)}</b></div>`).join('');
    const sumar = (xs, k) => Lx(xs.reduce((a, x) => a + n(x[k]), 0));
    return `<div style="display:grid;gap:8px;margin:4px 0 10px">
        ${caja('💵', 'Cobré a mis clientes', esc(r.ingresos), '#111827', `${r.incluidos} cobro${r.incluidos === 1 ? '' : 's'} registrado${r.incluidos === 1 ? '' : 's'}`)}
        ${caja('➡️', esc(titulo || 'Le doy a Sublicuentas'), esc(r.aPagar), '#b91c1c', pc.cuentas.length ? `${pc.cuentas.length} cuenta${pc.cuentas.length === 1 ? '' : 's'} que pago en este corte${pc.ventas.length ? ` + ${pc.ventas.length} venta(s) con mi tabla` : ''}` : '')}
        ${caja('✅', 'Me queda', Lx(queda), queda < 0 ? '#b91c1c' : '#15803d', queda < 0 ? 'Todavía me faltan clientes por cobrar en este corte' : 'Mi ganancia de este corte')}
      </div>
      <p class="az-nota" style="margin:0 0 4px">Toque para ver el detalle:</p>
      ${pc.cuentas.length ? `<details class="vk-desp"><summary>🗂️ Mis cuentas de este corte <small>${pc.cuentas.length}</small><b>${esc(d.completas.total)}</b></summary><div>${dias}</div></details>` : ''}
      ${pc.ventas.length ? `<details class="vk-desp"><summary>🧾 Ventas con mi tabla <small>${pc.ventas.length}</small><b>${sumar(pc.ventas, 'paga')}</b></summary><div>${filas(pc.ventas)}</div></details>` : ''}
      ${pc.sublicuentas.length ? `<details class="vk-desp"><summary>🏷️ Mis clientes en cuentas de Sublicuentas <small>${pc.sublicuentas.length}</small><b>${esc(d.sublicuentas.total)}</b></summary><div>${pc.sublicuentas.map((c) => `<div class="az-fila"><span>${esc(c.descripcion)}</span><b>${esc(c.paga)}</b></div>`).join('')}</div></details>` : ''}
      ${pc.yaPagadas.length ? `<details class="vk-desp"><summary>✔️ Cobros de cuentas que ya pagué <small>${pc.yaPagadas.length}</small><b>${sumar(pc.yaPagadas, 'cobrado')}</b></summary><div><p class="az-nota" style="margin:4px 0">Esas cuentas las pagué en otro corte: lo que cobré aquí es todo mío.</p>${pc.yaPagadas.map((x) => `<div class="az-fila"><span>${esc(x.cliente)} <small>${esc(x.plataforma)}</small></span><b>${esc(x.cobrado)}</b></div>`).join('')}</div></details>` : ''}
      ${d.ajustes && d.ajustes.n ? d.ajustes.lista.map((a) => `<div class="az-fila" style="color:#15803d"><span>✅ ${esc(a.descripcion)}</span><b>${esc(a.monto)}</b></div>`).join('') : ''}
      ${d.otros && d.otros.total !== 'L0.00' ? `<div class="az-fila"><span>Otros</span><b>${esc(d.otros.total)}</b></div>` : ''}`; };
  const kpi = (l, v, s, rojo) => `<div class="az-card az-kpi az-tilt${rojo ? ' az-kpi-rojo' : ''}">${kpiIco(l)}<div class="az-kpi-l">${esc(l)}</div><div class="az-kpi-v">${esc(v)}</div>${s ? `<div class="az-kpi-s">${esc(s)}</div>` : ''}</div>`;
  // R227 · Portada estilo Eduna (fondo pastel liso, ola blanca, formas y el personaje de Publinexthn). Solo piel visual.
  // R232 · logo y personaje EDITABLES (Mi negocio). Se recuerdan en el teléfono para que hasta la entrada salga con los suyos.
  const LOGO0 = '/assets/alianza/publinexthn-logo.jpg', PJ0 = '/assets/alianza/publinexthn-personaje.jpg';
  let MARCA = (() => { try { return JSON.parse(localStorage.getItem('publinexthn_marca') || '{}') || {}; } catch (_) { return {}; } })();
  const urlMarca = (u) => (u && u.startsWith('/api/') ? BASE + u : u);
  const LOGO = () => urlMarca(MARCA.logo) || LOGO0, PJF = () => urlMarca(MARCA.personaje) || PJ0;
  function aplicarMarca() {
    document.querySelectorAll('.az-side-logo, .az-login-logo, [data-marca="logo"]').forEach((i) => { if (i.getAttribute('src') !== LOGO()) i.src = LOGO(); });
    document.querySelectorAll('.az-hero-pj, .az-login-pj, [data-marca="personaje"]').forEach((i) => { if (i.getAttribute('src') !== PJF()) i.src = PJF(); });
    // R291 · Entrada 3D: usa los recortes propios (webp) salvo que el negocio haya subido su logo o personaje.
    if (MARCA.logo) document.querySelectorAll('.az-login-logo3d').forEach((i) => { if (i.getAttribute('src') !== LOGO()) i.src = LOGO(); });
    if (MARCA.personaje) document.querySelectorAll('.az-login-pj3d').forEach((i) => { if (i.getAttribute('src') !== PJF()) i.src = PJF(); });
    const fav = document.querySelector('link[rel="icon"]'); if (fav) fav.href = PJF();
  }
  async function refrescarMarca() { try { const m = await api('ver_marca'); MARCA = { logo: m.logo || '', personaje: m.personaje || '' }; localStorage.setItem('publinexthn_marca', JSON.stringify(MARCA)); } catch (_) {} aplicarMarca(); }
  aplicarMarca();
  const heroHtml = (etq, titulo, texto) => `<section class="az-hero" aria-label="${esc(titulo)}"><div class="az-hero-txt"><span class="az-etq">${esc(etq)}</span><h2>${esc(titulo)}</h2><p>${esc(texto)}</p></div>
    <div class="az-dec az-puntos" style="left:46%;top:18px"></div><div class="az-dec az-circulo" style="right:380px;bottom:54px"></div>
    <svg class="az-dec az-cruces" style="left:57%;bottom:22px" viewBox="0 0 70 80" aria-hidden="true"><g stroke="#F7941D" stroke-width="4" stroke-linecap="round"><path d="M14 8v14M7 15h14"/><path d="M46 2v14M39 9h14"/><path d="M34 30v14M27 37h14"/><path d="M58 34v14M51 41h14"/><path d="M10 46v14M3 53h14"/><path d="M40 62v14M33 69h14"/></g></svg>
    <svg class="az-dec az-garabato" style="right:320px;top:22px" viewBox="0 0 44 34" aria-hidden="true"><path d="M3 10c4-8 10-8 9 1s6 12 10 3 10-9 10 1 6 11 9 4" fill="none" stroke="#0E1116" stroke-width="2.6" stroke-linecap="round"/></svg>
    <div class="az-dec az-aro" style="right:296px;top:52px"></div><div class="az-hero-circ"></div><img class="az-hero-pj" src="${PJF()}" alt="" aria-hidden="true">
    <svg class="az-hero-ola" viewBox="0 0 1440 70" preserveAspectRatio="none" aria-hidden="true"><path d="M0 44 C 240 6 520 8 760 40 S 1200 82 1440 22 V70 H0Z"/></svg></section>`;
  // R227 · las tarjetas aparecen suave al entrar a cada sección (una vez por pintado; respeta «reducir movimiento»).
  const quieto = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!quieto) document.documentElement.classList.add('az-anim');
  let secAnimada = '';
  const verObs = 'IntersectionObserver' in window ? new IntersectionObserver((xs) => xs.forEach((x) => { if (x.isIntersecting) { x.target.classList.add('az-in'); verObs.unobserve(x.target); } }), { rootMargin: '0px 0px -40px 0px' }) : null;
  function animar() {
    if (quieto || !$('azVista').firstElementChild || $('azVista').querySelector('.az-esq')) return;
    const entrada = secAnimada !== actual; secAnimada = actual;
    if (!entrada) return; // mismo lugar (Hoy → Semana, pestañas): cambia al instante, sin repetir la entrada
    const cards = [...$('azVista').querySelectorAll('.az-card, .az-hero, .sst-card, .az-seg')].slice(0, 40);
    cards.forEach((c, i) => { c.classList.add('az-rv'); c.style.transitionDelay = Math.min((i % 8) * 70, 490) + 'ms'; if (verObs) verObs.observe(c); else c.classList.add('az-in'); });
    partirTitulo($('azVista').querySelector('.az-hero h2')); contarNumeros($('azVista'));
  }
  // Título letra por letra (como el texto dividido de la plantilla)
  function partirTitulo(h) {
    if (!h || h.dataset.partido) return; h.dataset.partido = '1'; let n = 0;
    h.innerHTML = h.textContent.split(/(\s+)/).map((w) => /^\s+$/.test(w) ? w : `<span class="az-pal">${[...w].map((ch) => `<span class="az-letra" style="animation-delay:${(n++) * 28}ms">${esc(ch)}</span>`).join('')}</span>`).join('');
  }
  // Números que suben desde cero al entrar (L1,250.00 · 12 · 3 / 5)
  function contarNumeros(raiz) {
    raiz.querySelectorAll('.az-kpi-v').forEach((el) => {
      const txt = el.textContent, partes = txt.match(/\d[\d,]*(\.\d+)?/g); if (!partes) return;
      const metas = partes.map((p) => ({ p, v: Number(p.replace(/,/g, '')), dec: (p.split('.')[1] || '').length, mil: p.includes(',') || Number(p.replace(/,/g, '')) >= 1000 }));
      const fmt = (m, x) => m.mil ? x.toLocaleString('en-US', { minimumFractionDigits: m.dec, maximumFractionDigits: m.dec }) : x.toFixed(m.dec);
      const t0 = performance.now(), dur = 1100;
      const paso = (t) => { const k = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - k, 3); let i = 0; el.textContent = txt.replace(/\d[\d,]*(\.\d+)?/g, () => { const m = metas[i++]; return fmt(m, m.v * e); }); if (k < 1 && el.isConnected) requestAnimationFrame(paso); else el.textContent = txt; };
      requestAnimationFrame(paso);
    });
  }
  const PERIODOS = [['hoy', 'Hoy'], ['semana', 'Semana'], ['quincena', 'Quincena'], ['mes', 'Mes'], ['anio', 'Año']];
  let periodoInicio = 'quincena';
  const listaVence = (xs, vacio) => xs.length ? `<table class="az-tabla"><tbody>${xs.slice(0, 8).map((v) => `<tr><td><span class="az-cod">${esc(v.codigo)}</span> ${esc(v.nombre)}<div class="az-kpi-s">${esc(v.plataforma)}</div></td><td class="num">${fecha(v.vence)}</td></tr>`).join('')}</tbody></table>` : `<div class="az-vacio">${vacio}</div>`;

  const VISTAS = {
    async inicio() {
      cargando(); const yo = navSeq; // R232 · si ya se fue a otra sección, esta respuesta no pinta encima
      const [t, c] = await Promise.all([api('tablero'), api('ver_corte')]); if (yo !== navSeq) return;
      const p = t.periodos[periodoInicio];
      const rango = p.desde === p.hasta ? fecha(p.desde) : `${fecha(p.desde)} – ${fecha(p.hasta)}`; // R232 · se ve qué periodo es
      const r = c.resumen || {};
      $('azVista').innerHTML = `
        ${heroHtml('Bienvenida a Publinexthn', 'Tu pantalla, tu mundo', `Así va tu negocio: ${t.clientes.activos} clientes activos y ${p.ventas + p.renovaciones} cobros ${({ hoy: 'hoy', semana: 'esta semana', quincena: 'esta quincena', mes: 'este mes', anio: 'este año' })[periodoInicio] || 'en este periodo'}.`)}
        <div class="az-per-fila"><div class="az-seg" role="group">${PERIODOS.map(([k, n]) => `<button type="button" data-per="${k}" aria-pressed="${k === periodoInicio}">${n}</button>`).join('')}</div><span class="az-per-rango" id="azRango">🗓️ ${esc(rango)}</span></div>
        <div class="az-grid az-g4">
          ${kpi('Cobrado', p.cobrado, `${p.ventas + p.renovaciones} cobros · ticket ${p.ticket}`)}
          ${kpi('Mi ganancia', p.ganancia, p.cuentas ? 'lo que cobré − lo que le doy a Sublicuentas' : 'lo que cobré − mi tabla', true)}
          ${kpi('Le doy a Sublicuentas', p.cuota, p.cuentas ? `ventas ${p.cuotaTabla} · cuentas ${p.cuentas}` : 'según mi tabla (las cuentas completas van por corte)')}
          ${kpi('Ventas / renovaciones', `${p.ventas} / ${p.renovaciones}`, `${t.clientes.activos} clientes activos · ${t.clientes.conServicioVigente} con servicio vigente`)}
        </div>
        ${p.sinCosto ? `<p class="az-aviso" style="margin-top:12px">${p.sinCosto} cobro(s) sin costo todavía: no entran en la ganancia hasta que Sublicuentas ponga el costo.</p>` : ''}
        <div class="az-grid az-g3" style="margin-top:12px">
          <div class="az-card"><h2>Corte actual <small>${esc(corteNombre(c.periodoId || (() => { const [yy, mm, dd] = hoyHN().split('-'); return `${yy}-${mm}-${+dd <= 15 ? 'A' : 'B'}`; })()))}${c.inicioAlianza && hoyHN() < c.inicioAlianza ? ' · empieza el ' + esc(fecha(c.inicioAlianza)) : ''}</small></h2>
            ${c.estado === 'ABIERTO' ? `
              ${r.desglose ? (() => { const nn = (t) => Number(String(t || '0').replace(/[L,\s]/g, '')) || 0, q = nn(r.ingresos) - nn(r.aPagar);
                return `<div class="az-fila"><span>💵 Cobré a mis clientes</span><b>${esc(r.ingresos)}</b></div><div class="az-fila az-total"><span>➡️ Le doy a Sublicuentas</span><b>${esc(r.aPagar)}</b></div><div class="az-fila"><span>✅ Me queda</span><b style="color:${q < 0 ? '#b91c1c' : '#15803d'}">${q < 0 ? '−' : ''}L${Math.abs(q).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</b></div>`; })() : `
              <div class="az-fila"><span>Cobrado</span><b>${esc(r.ingresos)}</b></div>
              <div class="az-fila"><span>Le doy a Sublicuentas</span><b>${esc(r.costos)}</b></div>
              <div class="az-fila"><span>Mi ganancia</span><b>${esc(r.parteDiana)}</b></div>
              <div class="az-fila az-total"><span>A pagar a Sublicuentas</span><b>${esc(r.aPagar)}</b></div>`}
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
      cargando(); const yo = navSeq; // R232 · si ya se fue a otra sección, esta respuesta no pinta encima
      const r = await api('listar_clientes'); cacheClientes = r.clientes; if (yo !== navSeq) return;
      const pintar = (q) => {
        const qq = q.trim().toLowerCase();
        // R247 · también busca por correo de la cuenta y por servicio; si coincide un correo, se muestra debajo del nombre
        const svs = (c) => c.servicios || [];
        const xs = r.clientes.filter((c) => !qq || `${c.codigo} ${c.nombre} ${c.telefono} ${svs(c).map((s) => s.correo + ' ' + s.plataforma).join(' ')}`.toLowerCase().includes(qq));
        const enCorreo = (c) => qq ? svs(c).filter((s) => s.correo && s.correo.toLowerCase().includes(qq)) : [];
        $('azTablaCli').innerHTML = xs.length ? xs.map((c) => `<tr class="az-click" data-id="${esc(c.id)}"><td><span class="az-cod">${esc(c.codigo)}</span></td><td>${esc(c.nombre)}${enCorreo(c).map((s) => `<div class="az-kpi-s">📧 ${esc(s.correo)} · ${esc(s.plataforma)}</div>`).join('')}</td><td class="az-ocultar-movil">${esc(c.telefono || '—')}</td><td><span class="az-chip ${c.estado === 'activo' ? 'az-chip-ok' : ''}">${c.estado === 'activo' ? 'Activo' : 'Inactivo'}</span></td></tr>`).join('') : `<tr><td colspan="4" class="az-vacio">${r.clientes.length ? 'Nadie coincide con la búsqueda.' : 'Aún no tiene clientes. Agregue el primero.'}</td></tr>`;
        $('azTablaCli').querySelectorAll('[data-id]').forEach((tr) => tr.addEventListener('click', () => fichaCliente(tr.dataset.id)));
      };
      $('azVista').innerHTML = `<div class="az-barra"><input class="az-buscar" id="azBuscarCli" placeholder="Buscar por nombre, código, correo o teléfono" autocomplete="off"><button class="az-btn az-btn-main" id="azNuevoCli" type="button">Nuevo cliente</button></div>
        <div class="az-card az-scroll"><table class="az-tabla"><thead><tr><th>Código</th><th>Nombre</th><th class="az-ocultar-movil">WhatsApp</th><th>Estado</th></tr></thead><tbody id="azTablaCli"></tbody></table><p class="az-nota">${r.total} cliente(s).</p></div>`;
      pintar('');
      $('azBuscarCli').addEventListener('input', (e) => pintar(e.target.value));
      $('azNuevoCli').addEventListener('click', () => formCliente());
    },

    async renovaciones() {
      cargando(); const yo = navSeq; // R232 · si ya se fue a otra sección, esta respuesta no pinta encima
      const [t, pend] = await Promise.all([api('tablero'), api('listar_cobros', { pendientes: true })]); if (yo !== navSeq) return;
      // R240 · sin botón «Registrar cobro»: las renovaciones se registran con «Renovar» en cada vencimiento
      $('azVista').innerHTML = `
        <div class="az-card az-scroll"><h2>Cobros pendientes <small>${pend.cobros.length} · incluye ventas que Sublicuentas registró por usted</small></h2>
          ${pend.cobros.length ? `<table class="az-tabla"><thead><tr><th></th><th>Cliente</th><th>Servicio</th><th class="num">Precio</th><th></th></tr></thead><tbody>${pend.cobros.map((x) => `<tr><td><input type="checkbox" data-pend="${esc(x.id)}" aria-label="Elegir"></td><td><span class="az-cod">${esc(x.clienteCodigo)}</span> ${esc(x.clienteNombre)}</td><td>${esc(x.plataforma)} <span class="az-chip">${x.tipo === 'renovacion' ? 'Renovación' : 'Nueva'}</span>${x.origen === 'sublicuentas' ? ' <span class="az-chip az-chip-rojo">Registrada por Sublicuentas</span>' : ''}${x.cuentaRef ? `<div class="az-kpi-s">${esc(x.cuentaRef)}</div>` : ''}</td><td class="num">${esc(x.precio)}</td><td class="num"><button class="az-btn az-btn-chico" type="button" data-anular="${esc(x.id)}">Anular</button></td></tr>`).join('')}</tbody></table>
          <div class="az-barra" style="margin:12px 0 0"><label class="az-field" style="flex-direction:row;align-items:center;gap:8px"><span>Cobrados el</span><input type="date" id="azFechaLote" value="${hoyHN()}" max="${hoyHN()}"></label><button class="az-btn az-btn-main" id="azConfirmar" type="button" disabled>Confirmar elegidos</button></div>` : '<div class="az-vacio">No hay cobros pendientes.</div>'}
        </div>
        <div class="az-card" id="azVenc" style="margin-top:12px"></div>`;
      pintarVencimientos($('azVenc'), t, (v) => formCobro(v.clienteId, 'renovacion', undefined, { plataforma: v.plataforma, vence: v.vence, precio: v.precio }));
      $('azVista').querySelectorAll('[data-anular]').forEach((b) => b.addEventListener('click', () => modal(`<h3>Anular cobro pendiente</h3><div class="az-form"><label class="az-field"><span>Motivo</span><input id="fMot" maxlength="200" placeholder="Ej.: el cliente desistió"></label><p class="az-nota" style="margin:0">No se borra: queda anulado y registrado en la bitácora.</p><div class="az-acciones"><button class="az-btn" data-cerrar type="button">Cancelar</button><button class="az-btn az-btn-rojo" id="fOk" type="button">Anular</button></div></div>`, (m, cerrar) => {
        m.querySelector('#fOk').addEventListener('click', (e) => enviar(e.currentTarget, async () => { await api('anular_cobro', { cobroId: b.dataset.anular, motivo: m.querySelector('#fMot').value }); toast('Cobro anulado.'); cerrar(); VISTAS.renovaciones(); }));
      })));
      const btn = $('azConfirmar');
      if (btn) {
        const elegidos = () => [...$('azVista').querySelectorAll('[data-pend]:checked')].map((c) => c.dataset.pend);
        $('azVista').querySelectorAll('[data-pend]').forEach((c) => c.addEventListener('change', () => { btn.disabled = !elegidos().length; btn.textContent = elegidos().length ? `Confirmar ${elegidos().length}` : 'Confirmar elegidos'; }));
        btn.addEventListener('click', () => enviar(btn, async () => { const r = await api('confirmar_cobros', { ids: elegidos(), fechaCobro: $('azFechaLote').value }); toast(r.duplicado ? 'Ese lote ya estaba confirmado.' : `${r.confirmados} cobro(s) confirmados.`); VISTAS.renovaciones(); }));
      }
    },

    async mejores() {
      cargando(); const yo = navSeq; // R232 · si ya se fue a otra sección, esta respuesta no pinta encima
      const t = await api('tablero'); if (yo !== navSeq) return;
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
      cargando(); const yo = navSeq; // R232 · si ya se fue a otra sección, esta respuesta no pinta encima
      const t = await api('tablero'); const m = t.periodos.mes, a = t.periodos.anio; if (yo !== navSeq) return;
      $('azVista').innerHTML = `<div class="az-grid az-g4">
          ${kpi('Mi ganancia del mes', m.ganancia, `Cobrado ${m.cobrado}`, true)}
          ${kpi('Le doy a Sublicuentas (mes)', m.cuota, m.cuentas ? `ventas ${m.cuotaTabla} · cuentas ${m.cuentas}` : 'según mi tabla de precios')}
          ${kpi('Mi ganancia del año', a.ganancia, `Cobrado ${a.cobrado}`)}
          ${kpi('Ticket medio del mes', m.ticket, `${m.ventas} nuevas · ${m.renovaciones} renovaciones`)}
        </div>
        <div class="az-card az-scroll" style="margin-top:12px"><h2>Por servicio <small>todo el historial</small></h2>
          ${t.porPlataforma.length ? `<table class="az-tabla"><thead><tr><th>Servicio</th><th class="num">Cobros</th><th class="num">Cobrado</th><th class="num">Le doy a Sublicuentas</th><th class="num">Ganancia</th><th class="num">Mi parte</th><th class="num">Sublicuentas</th></tr></thead><tbody>${t.porPlataforma.map((q) => `<tr><td>${esc(q.plataforma)}${q.sinCosto ? ` <span class="az-chip az-chip-av">${q.sinCosto} sin costo</span>` : ''}</td><td class="num">${q.cobros}</td><td class="num">${esc(q.ingreso)}</td><td class="num">${esc(q.costo)}</td><td class="num">${esc(q.utilidad)}</td><td class="num"><b>${esc(q.diana)}</b></td><td class="num">${esc(q.sublicuentas)}</td></tr>`).join('')}</tbody></table>` : '<div class="az-vacio">Todavía no hay cobros confirmados.</div>'}
          <p class="az-nota">Mi ganancia = lo que cobré − lo que le doy a Sublicuentas (mi tabla por cada venta + mis cuentas completas + mis clientes en cuentas de Sublicuentas). Esta tabla por servicio muestra solo las ventas; las cuentas completas salen en Cortes.</p></div>`;
    },

    async cortes() {
      cargando(); const yo = navSeq; // R232 · si ya se fue a otra sección, esta respuesta no pinta encima
      const [c, l] = await Promise.all([api('ver_corte'), api('listar_cortes')]); if (yo !== navSeq) return;
      // Cortes que ya terminaron y siguen sin cerrar (los últimos 2) — para que Diana los cierre a tiempo.
      const hoy = hoyHN(), ids = [];
      const [y, m, d] = hoy.split('-').map(Number);
      ids.push(d > 15 ? `${y}-${String(m).padStart(2, '0')}-A` : (m === 1 ? `${y - 1}-12-B` : `${y}-${String(m - 1).padStart(2, '0')}-B`));
      const cerrados = new Set(l.cortes.map((x) => x.periodoId));
      const porCerrar = [];
      for (const id of ids) if (!cerrados.has(id)) { const v = await api('ver_corte', { periodoId: id }); if (v.estado === 'ABIERTO' && v.resumen.incluidos + v.resumen.porVerificarCosto > 0) porCerrar.push([id, v]); }
      if (yo !== navSeq) return;
      const bloque = (id, v, actualCorte) => { const r = v.resumen; return `<div class="az-card"><h2>${esc(corteNombre(id))} <small>${actualCorte ? 'en curso' : 'listo para cerrar'}</small></h2>
        ${r.desglose ? desgloseCorte(r, actualCorte ? 'Le doy a Sublicuentas (va sumando)' : 'Le doy a Sublicuentas') : `
        <div class="az-fila"><span>Cobrado (${r.incluidos} cobros)</span><b>${esc(r.ingresos)}</b></div>
        <div class="az-fila"><span>Le doy a Sublicuentas (mi tabla)</span><b>${esc(r.costos)}</b></div>
        ${(r.cargos || []).filter((c) => c.reparto === 'diana').map((c) => `<div class="az-fila"><span>${esc(c.descripcion)}</span><b>${esc(c.costo)}</b></div>`).join('')}
        <div class="az-fila az-total"><span>A pagar a Sublicuentas</span><b>${esc(r.aPagar)}</b></div>`}
        ${r.porVerificarCosto ? `<p class="az-aviso" style="margin:10px 0 0">${r.porVerificarCosto} cobro(s) sin costo: Sublicuentas debe ponerlo antes del cierre.</p>` : ''}
        ${r.conPerdida ? '<p class="az-aviso" style="margin:10px 0 0">El corte sale con pérdida: Sublicuentas debe revisarlo antes del cierre.</p>' : ''}
        ${actualCorte ? `<p class="az-nota">Se cierra el ${id.endsWith('A') ? '15' : 'último día del mes'}.</p>` : `<button class="az-btn az-btn-rojo" type="button" data-cerrar-corte="${esc(id)}" style="margin-top:12px">Cerrar corte</button>`}
      </div>`; };
      const actualId = c.periodoId || (() => { const dd = d <= 15 ? 'A' : 'B'; return `${y}-${String(m).padStart(2, '0')}-${dd}`; })(); // R228 · antes del inicio, el primer corte (1–15 dic)
      $('azVista').innerHTML = `<div class="az-grid az-g2">${porCerrar.map(([id, v]) => bloque(id, v, false)).join('')}${c.estado === 'ABIERTO' ? bloque(actualId, c, !c.sePuedeCerrar) : ''}</div>
        <div class="az-card az-scroll" style="margin-top:12px"><h2>Cortes cerrados</h2>
          ${l.cortes.length ? `<table class="az-tabla"><thead><tr><th>Corte</th><th>Cerrado</th><th class="num">A pagar</th><th class="num">Pagos avisados</th><th></th></tr></thead><tbody>${l.cortes.map((x) => `<tr><td>${esc(corteNombre(x.periodoId))}</td><td>${fecha(x.cerradoAt)}</td><td class="num"><b>${esc(x.aPagar)}</b></td><td class="num">${esc(x.reportado)}</td><td class="num"><button class="az-btn az-btn-chico" type="button" data-pagar="${esc(x.periodoId)}" data-monto="${esc(String(x.aPagar).replace(/[L,]/g, ''))}">Avisar pago</button></td></tr>`).join('')}</tbody></table>` : '<div class="az-vacio">Aún no ha cerrado cortes.</div>'}
          <p class="az-nota">Al cerrar, lo que debe pagar queda registrado en Sublicuentas. El pago se da por recibido cuando Sublicuentas lo confirma en su banco.</p></div>`;
      $('azVista').querySelectorAll('[data-cerrar-corte]').forEach((b) => b.addEventListener('click', () => confirmarCierre(b.dataset.cerrarCorte)));
      $('azVista').querySelectorAll('[data-pagar]').forEach((b) => b.addEventListener('click', () => formPago(b.dataset.pagar, b.dataset.monto)));
    },


    async pedidos() {
      cargando(); const yo = navSeq; // R232 · si ya se fue a otra sección, esta respuesta no pinta encima
      const [t, l, cb, pv] = await Promise.all([api('tablero'), api('listar_pedidos'), api('listar_cobros'), api('por_vender').catch(() => ({ items: [] }))]); if (yo !== navSeq) return;
      const nuevas = cb.cobros.filter((x) => x.tipo === 'nueva' && x.cobrado).slice(0, 8);
      const m = t.periodos.mes;
      $('azVista').innerHTML = `<div class="az-barra"><button class="az-btn az-btn-main" id="azNuevoPed" type="button">Pedir a Sublicuentas</button><button class="az-btn" id="azNuevaVenta" type="button">Registrar venta</button><button class="az-btn" type="button" id="azVerEntregas"><i class="azi azi-box-open" aria-hidden="true"></i> Entregas</button></div>
        <div class="az-grid az-g4">${kpi('Ventas nuevas del mes', String(m.ventas), `Cobrado ${m.cobrado}`)}${kpi('Pedidos por atender', String((l.conteo.SOLICITADO || 0) + (l.conteo.EN_PROCESO || 0)), 'Sublicuentas los entrega')}${kpi('Entregados', String((l.conteo.ENTREGADO || 0) + (l.conteo.RESUELTO || 0)), '')}${kpi('Incidencias abiertas', String(l.conteo.INCIDENCIA || 0), '', !!l.conteo.INCIDENCIA)}</div>
        ${pv.items.length ? `<div class="az-card" style="margin-top:12px"><h2>Por registrar la venta <small>${pv.items.length} · Sublicuentas ya los entregó</small></h2><div class="vk-porvender">${pv.items.map((x, i) => `<button type="button" class="vk-pv" data-pvv="${i}"><b>${x.pedidoCodigo ? esc(x.pedidoCodigo) : 'Cuenta entregada'}</b><span>${esc(x.codigo)} ${esc(x.nombre)}</span><span>${esc(x.plataforma)}${x.dispositivo ? ' · ' + esc(x.dispositivo) : ''}</span><small>Registrar venta →</small></button>`).join('')}</div></div>` : ''}
        <div class="az-grid az-g2" style="margin-top:12px">
          <div class="az-card az-scroll"><h2>Pedidos recientes</h2>${tablaPedidos(l.pedidos.slice(0, 10), false)}</div>
          <div class="az-card az-scroll"><h2>Ventas nuevas recientes</h2>${nuevas.length ? `<table class="az-tabla"><tbody>${nuevas.map((x) => `<tr><td><span class="az-cod">${esc(x.clienteCodigo)}</span> ${esc(x.clienteNombre)}<div class="az-kpi-s">${esc(x.plataforma)} · ${fecha(x.fechaCobro)}</div></td><td class="num">${esc(x.precio)}</td></tr>`).join('')}</tbody></table>` : '<div class="az-vacio">Sin ventas nuevas todavía.</div>'}</div>
        </div>`;
      $('azNuevoPed').addEventListener('click', () => formPedido());
      $('azVerEntregas').addEventListener('click', () => ir('entregas'));
      $('azVista').querySelectorAll('[data-pvv]').forEach((b) => b.addEventListener('click', () => { const x = pv.items[Number(b.dataset.pvv)]; formCobro(x.clienteId, 'nueva', undefined, { plataforma: x.plataforma, vence: null }, x); }));
      $('azNuevaVenta').addEventListener('click', () => formVenta());
    },

    // R263 · Mis cuentas: sus cuentas completas (precio y fecha los pone Sublicuentas), con sus perfiles y a quién se los dio
    async cuentas() {
      cargando(); const yo = navSeq;
      const r = await api('cuentas_completas'); if (yo !== navSeq) return;
      const v = $('azVista'); const abierto = {};
      const pintar = () => {
        v.innerHTML = `<div class="az-card vk-ctas-res"><h2>Mis cuentas completas <small>${r.cuentas.filter((c) => c.estado === 'activa').length} cuenta(s)</small></h2>
          <div class="az-fila"><span>Le doy a Sublicuentas por mes</span><b>${esc(r.totalMensual)}</b></div>
          <p class="az-nota" style="margin:6px 0 0">Cada cuenta se paga completa en el corte (15 o último) en que le toca renovar, aunque tenga perfiles libres. Lo que cobre de los perfiles es todo suyo.</p></div>
          ${r.cuentas.length ? r.cuentas.map((c, i) => `<div class="az-card vk-cta${c.estado !== 'activa' ? ' vk-cta-baja' : ''}">
            <div class="vk-cta-cab"><div><b>${esc(c.plataforma)}</b><div class="vk-sv-cor">📧 ${esc(c.correo)} ${c.clave ? `· 🔑 <span data-clave="${i}">••••••</span> <button type="button" class="az-btn az-btn-chico" data-ver="${i}">Ver</button>` : ''}</div></div>
              <div class="vk-cta-pago"><span class="${c.vencida ? 'az-neg' : ''}">Renueva ${c.vence ? fecha(c.vence) : '—'}</span><b>${esc(c.precio)}</b><small>al mes</small></div></div>
            <div class="vk-cta-perf">${c.perfiles.map((p) => `<div class="az-fila"><span>👤 ${esc(p.perfil || 'Perfil')} · ${esc(p.codigo)} ${esc(p.nombre)}</span><b>${p.vence ? fecha(p.vence) : 'sin fecha'}</b></div>`).join('')}
              ${Array.from({ length: c.libres }, () => '<div class="az-fila vk-libre"><span>— Perfil libre</span></div>').join('')}</div>
            ${c.estado === 'activa' && c.libres > 0 ? `<div class="az-acciones" style="justify-content:flex-start"><button type="button" class="az-btn az-btn-main az-btn-chico" data-asig="${i}">+ Dar un perfil a un cliente</button></div>` : ''}
            ${abierto[i] ? `<div class="vk-sv-form">
              <label class="az-field"><span>Cliente</span><select data-a="cli"><option value="">— Elegir cliente —</option><option value="__nuevo">+ Cliente nuevo</option>${(cacheClientes || []).filter((k) => k.estado === 'activo').map((k) => `<option value="${esc(k.id)}">${esc(k.codigo)} · ${esc(k.nombre)}</option>`).join('')}</select></label>
              <label class="az-field" data-anuevo hidden><span>Nombre y apellido</span><input data-a="nom" maxlength="80"></label>
              <label class="az-field"><span>Nombre del perfil</span><input data-a="perf" maxlength="60" placeholder="Ej.: Karla"></label>
              <label class="az-field"><span>PIN <small>(opcional)</small></span><input data-a="pin" inputmode="numeric" maxlength="8"></label>
              <div class="az-field"><span>Dónde la usa</span><div class="vz-chips">${['TV', 'Celular', 'PC', 'Tablet'].map((d) => `<button type="button" class="vz-chip" data-adisp="${d}" aria-pressed="false">${d}</button>`).join('')}</div></div>
              <div class="az-acciones"><button type="button" class="az-btn az-btn-main az-btn-chico" data-asigok="${i}">Dar perfil</button></div></div>` : ''}
          </div>`).join('') : '<div class="az-card"><div class="az-vacio">Todavía no tiene cuentas completas. Sublicuentas las registra con su precio y fecha.</div></div>'}`;
      };
      pintar();
      v.onchange = (e) => { if (e.target.matches('[data-a="cli"]')) { const n = e.target.closest('.vk-cta').querySelector('[data-anuevo]'); if (n) n.hidden = e.target.value !== '__nuevo'; } };
      v.onclick = async (e) => {
        const b = e.target.closest('button'); if (!b) return;
        if (b.dataset.ver) { const sp = v.querySelector(`[data-clave="${b.dataset.ver}"]`); const c = r.cuentas[Number(b.dataset.ver)]; if (sp) { const ocul = sp.textContent === '••••••'; sp.textContent = ocul ? c.clave : '••••••'; b.textContent = ocul ? 'Ocultar' : 'Ver'; } return; }
        if (b.dataset.asig) { if (!cacheClientes) { try { cacheClientes = (await api('listar_clientes')).clientes; } catch (er) { toast(er.message); return; } } abierto[b.dataset.asig] = !abierto[b.dataset.asig]; pintar(); return; }
        if (b.dataset.adisp) { b.parentNode.querySelectorAll('[data-adisp]').forEach((x) => x.setAttribute('aria-pressed', String(x === b))); return; }
        if (b.dataset.asigok) {
          const c = r.cuentas[Number(b.dataset.asigok)], card = b.closest('.vk-cta'), val = (k) => (card.querySelector(`[data-a="${k}"]`) || {}).value || '';
          const cli = val('cli'); if (!cli) { toast('Elija el cliente.'); return; }
          if (cli === '__nuevo' && val('nom').trim().split(/\s+/).length < 2) { toast('Escriba nombre y apellido.'); return; }
          const disp = card.querySelector('[data-adisp][aria-pressed="true"]');
          enviar(b, async () => {
            const x = await api('asignar_perfil', { cuentaId: c.id, clienteId: cli === '__nuevo' ? undefined : cli, nuevoNombre: cli === '__nuevo' ? val('nom').trim() : undefined, perfil: val('perf').trim(), pin: val('pin').trim(), dispositivo: disp ? disp.dataset.adisp : undefined, operationId: opId() });
            cacheClientes = null;
            if (confirm(`Listo: ${x.destino.codigo} ${x.destino.nombre} ya tiene un perfil de ${c.plataforma}.\n\n¿Le pagó? Toque «Aceptar» para registrar la venta (es toda suya: esta cuenta ya la paga completa).`)) {
              formCobro(x.destino.id, 'nueva', undefined, { plataforma: c.plataforma, vence: null }, { clienteId: x.destino.id, codigo: x.destino.codigo, nombre: x.destino.nombre, plataforma: c.plataforma, perfil: val('perf').trim(), dispositivo: disp ? disp.dataset.adisp : '', entregaCompraId: x.compraId, etiqueta: 'Perfil de su cuenta', nota: c.correo });
            } else { toast('Perfil asignado.'); }
            VISTAS.cuentas();
          });
        }
      };
    },

    async combos() {
      cargando(); const yo = navSeq; // R232 · si ya se fue a otra sección, esta respuesta no pinta encima
      const r = await api('listar_combos'); if (yo !== navSeq) return;
      $('azVista').innerHTML = `<div class="az-barra"><button class="az-btn az-btn-main" id="azNuevoCombo" type="button">Nuevo combo</button></div>
        ${r.combos.length ? `<div class="az-grid az-g3">${r.combos.map((c) => `<div class="az-card"><h2>${esc(c.nombre)} ${c.campana ? `<span class="az-chip az-chip-rojo">${esc(c.campana)}</span>` : ''}</h2>
          <div class="az-kpi-s" style="margin-bottom:8px">${c.items.map((i) => esc(i.plataforma)).join(' + ')}${c.hasta ? ` · hasta ${fecha(c.hasta)}` : ''}</div>
          <div class="az-fila"><span>Precio de venta</span><b>${esc(c.precio)}</b></div>
          <div class="az-fila"><span>Costo agregado</span><b>${c.costoValidado ? esc(c.costo) : '<span class="az-chip az-chip-av">Falta costo</span>'}</b></div>
          <div class="az-fila"><span>Ganancia</span><b>${c.costoValidado ? esc(c.ganancia) : '—'}</b></div>
          <div class="az-fila az-total"><span>Mi 50 %</span><b>${c.costoValidado ? esc(c.parteDiana) : '—'}</b></div>
          <div class="az-acciones"><button class="az-btn az-btn-chico" type="button" data-borrar="${esc(c.id)}">🗑️ Borrar</button><button class="az-btn az-btn-chico" type="button" data-edit="${esc(c.id)}">Editar</button><button class="az-btn az-btn-chico az-btn-main" type="button" data-vender="${esc(c.id)}">Vender</button></div></div>`).join('')}</div>` : '<div class="az-card az-vacio">Aún no tiene combos. Arme uno con 2 o más servicios.</div>'}
        <p class="az-nota">El costo agregado es la suma del costo de cada servicio que pone Sublicuentas. Si falta alguno, el combo se puede vender pero su ganancia espera a ese costo.</p>`;
      $('azNuevoCombo').addEventListener('click', () => formCombo());
      $('azVista').querySelectorAll('[data-edit]').forEach((b) => b.addEventListener('click', () => formCombo(r.combos.find((c) => c.id === b.dataset.edit))));
      $('azVista').querySelectorAll('[data-vender]').forEach((b) => b.addEventListener('click', () => formCobro(null, 'nueva', b.dataset.vender)));
      // R251 · Borrar combo (si ya tiene ventas, esas ventas no cambian)
      $('azVista').querySelectorAll('[data-borrar]').forEach((b) => b.addEventListener('click', () => { const c = r.combos.find((y) => y.id === b.dataset.borrar) || {}; if (!confirm(`¿Borrar el combo «${c.nombre || ''}»? Las ventas que ya hizo con él no cambian.`)) return; enviar(b, async () => { await api('borrar_combo', { id: b.dataset.borrar }); toast('Combo borrado.'); VISTAS.combos(); }); }));
    },

    async finanzas() { // R242 · Analítica + costo de las cuentas + acceso a Mejores clientes
      const yo0 = navSeq; await VISTAS.analitica(); if (yo0 !== navSeq) return;
      // R253 · plan con tabla de precios: por cada venta Diana le da a Sublicuentas el precio de su tabla; lo demás es su ganancia
      const [tb, k] = await Promise.all([api('ver_tabla_diana').catch(() => null), api('ver_corte').catch(() => null)]); if (yo0 !== navSeq) return;
      const v = $('azVista');
      const cen = (t) => Math.round(Number(String(t || '0').replace(/[L,\s]/gi, '')) * 100) || 0;
      const Lf = (c) => (c < 0 ? '-' : '') + 'L' + (Math.abs(c) / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
      v.insertAdjacentHTML('afterbegin', `<div class="az-barra"><button class="az-btn" type="button" data-ir="mejores"><i class="azi azi-crown" aria-hidden="true"></i> Mejores clientes</button></div>`);
      const r = k && k.resumen;
      const cabMiCorte = r ? `<div class="az-card vk-pagar" style="margin-top:12px"><h2>Mi corte <small>${r.periodo && r.periodo.inicio ? `${fecha(r.periodo.inicio)} – ${fecha(r.periodo.fin)}` : esc(k.periodoId || '')} · se actualiza con cada venta</small></h2>` : '';
      const pagar = r && r.desglose ? cabMiCorte + desgloseCorte(r, `Le doy a Sublicuentas el ${r.periodo && r.periodo.fin ? fecha(r.periodo.fin) : 'cierre'}`) + (r.porVerificarCosto ? `<p class="az-nota">${r.porVerificarCosto} venta(s) esperan que Sublicuentas ponga su costo.</p>` : '') + '</div>' // R275
        : r ? `<div class="az-card vk-pagar" style="margin-top:12px"><h2>Mi corte <small>${r.periodo && r.periodo.inicio ? `${fecha(r.periodo.inicio)} – ${fecha(r.periodo.fin)}` : esc(k.periodoId || '')} · se actualiza con cada venta</small></h2>
        ${(r.costosPorPlataforma || []).map((x) => `<details class="vk-desp"><summary>${esc(x.plataforma)} <small>${x.ventas} venta${x.ventas === 1 ? '' : 's'}</small><b>${esc(x.costo)}</b></summary><div><div class="az-fila"><span>Lo que cobré</span><b>${esc(x.vendido)}</b></div><div class="az-fila"><span>Le doy a Sublicuentas</span><b>${esc(x.costo)}</b></div><div class="az-fila"><span>Mi ganancia</span><b>${Lf(cen(x.vendido) - cen(x.costo))}</b></div></div></details>`).join('') || ((r.cargos || []).length ? '' : '<div class="az-vacio">Todavía no hay ventas en este corte.</div>')}
        ${(r.cargos || []).filter((c) => c.tipo === 'cuenta_completa').map((c) => `<div class="az-fila"><span>🗂️ ${esc(c.descripcion)}</span><b>${esc(c.costo)}</b></div>`).join('')}
        <div class="az-fila"><span>Lo que cobré a mis clientes</span><b>${esc(r.ingresos)}</b></div>
        <div class="az-fila"><span>Mi ganancia</span><b>${esc(r.parteDiana)}</b></div>
        ${cen(r.parteSublicuentas) ? `<div class="az-fila"><span>Parte de ganancia para Sublicuentas <small>(servicios fuera de la tabla)</small></span><b>${esc(r.parteSublicuentas)}</b></div>` : ''}
        <div class="vk-total"><span>Le doy a Sublicuentas el ${r.periodo && r.periodo.fin ? fecha(r.periodo.fin) : 'cierre'}</span><b>${esc(r.aPagar)}</b></div>
        ${r.porVerificarCosto ? `<p class="az-nota">${r.porVerificarCosto} venta(s) de servicios que no están en la tabla esperan que Sublicuentas ponga su costo.</p>` : ''}</div>` : '';
      const lista = tb && tb.productos ? `<div class="az-card" style="margin-top:12px"><h2>Mi tabla de precios Sublicuentas <small>esto le doy a Sublicuentas por cada venta · usted vende al precio que quiera</small></h2>
        <table class="az-tabla vk-tabla-precios"><thead><tr><th>Servicio</th><th class="num">Le doy</th><th>Cómo</th></tr></thead><tbody>${tb.productos.map((p) => `<tr><td>${esc(p.nombre)}</td><td class="num"><b>${esc(p.precio)}</b></td><td>${esc(p.unidad)}</td></tr>`).join('')}</tbody></table>
        <p class="az-nota" style="margin:8px 0 0">Ejemplo: si vende un Canva Edu de un mes a L70, le da L30 a Sublicuentas y le quedan L40. Lo mensual se paga por cada mes: HBO o Canva por 3 meses = L30 × 3. Lo que va por activación (Open English, Office, Microsoft 365, McAfee) se paga una vez.</p></div>` : '';
      v.insertAdjacentHTML('beforeend', pagar + lista);
      v.querySelectorAll('[data-ir]').forEach((b) => { if (!b._ir) { b._ir = 1; b.addEventListener('click', () => ir(b.dataset.ir)); } });
    },

    async analitica() {
      cargando(); const yo = navSeq; // R232 · si ya se fue a otra sección, esta respuesta no pinta encima
      const a = await api('analitica'); const c = a.comparacion; if (yo !== navSeq) return;
      const vr = (v) => (v == null ? 'sin base anterior' : `${v > 0 ? '+' : ''}${v} % contra el mes pasado`);
      const max = Math.max(1, ...a.porMes.map((m) => m.cobradoNum));
      const MES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
      const W = 640, H = 220, bw = 34, paso = W / a.porMes.length;
      const barras = a.porMes.map((m, i) => { const x = i * paso + paso / 2; const h1 = (m.cobradoNum / max) * (H - 40), h2 = (m.gananciaNum / max) * (H - 40);
        return `<rect x="${x - bw - 2}" y="${H - 20 - h1}" width="${bw}" height="${h1}" rx="4" fill="#111"><title>Cobrado ${m.cobrado}</title></rect><rect x="${x + 2}" y="${H - 20 - h2}" width="${bw}" height="${h2}" rx="4" fill="#d10000"><title>Mi ganancia ${m.ganancia}</title></rect><text x="${x}" y="${H - 4}" text-anchor="middle" font-size="12" fill="#5c5f66">${MES[+m.mes.slice(5) - 1]}</text>`; }).join('');
      $('azVista').innerHTML = `<div class="az-grid az-g4">${kpi(`Cobrado del mes (al día ${c.hastaDia})`, c.actual.cobrado, vr(c.variacionCobrado))}${kpi('Mi ganancia del mes', c.actual.ganancia, vr(c.variacionGanancia), true)}${kpi('Ticket medio', c.actual.ticket, `mes pasado ${c.anterior.ticket}`)}${kpi('Nuevas / renovaciones', `${c.actual.nuevas} / ${c.actual.renovaciones}`, `mes pasado ${c.anterior.nuevas} / ${c.anterior.renovaciones}`)}</div>
        <div class="az-grid az-g2" style="margin-top:12px">
          <div class="az-card"><h2>Últimos 6 meses <small><span style="color:#111">■</span> cobrado · <span style="color:#d10000">■</span> mi ganancia</small></h2><svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="Cobrado y ganancia por mes">${barras}<line x1="0" x2="${W}" y1="${H - 20}" y2="${H - 20}" stroke="#e8e8ec"/></svg></div>
          <div class="az-card az-scroll"><h2>Por mes</h2><table class="az-tabla"><thead><tr><th>Mes</th><th class="num">Cobrado</th><th class="num">Ganancia</th><th class="num">Nuevas</th><th class="num">Renov.</th><th class="num">Ticket</th></tr></thead><tbody>${a.porMes.slice().reverse().map((m) => `<tr><td>${MES[+m.mes.slice(5) - 1]} ${m.mes.slice(0, 4)}</td><td class="num">${esc(m.cobrado)}</td><td class="num">${esc(m.ganancia)}</td><td class="num">${m.nuevas}</td><td class="num">${m.renovaciones}</td><td class="num">${esc(m.ticket)}</td></tr>`).join('')}</tbody></table></div>
        </div>
        <div class="az-card az-scroll" style="margin-top:12px"><h2>Canales del mes</h2>${a.canales.length ? `<table class="az-tabla"><thead><tr><th>Canal</th><th class="num">Cobros</th><th class="num">Cobrado</th><th class="num">Mi ganancia</th><th class="num">Ticket</th></tr></thead><tbody>${a.canales.map((k) => `<tr><td>${esc(CANAL_TXT[k.canal] || k.canal)}</td><td class="num">${k.cobros}</td><td class="num">${esc(k.cobrado)}</td><td class="num">${esc(k.ganancia)}</td><td class="num">${esc(k.ticket)}</td></tr>`).join('')}</tbody></table>` : '<div class="az-vacio">Sin cobros este mes.</div>'}<p class="az-nota">El canal se elige al registrar cada cobro.</p></div>`;
    },

    async reportes() {
      const hoy = hoyHN(), yo = navSeq;
      const cl = cacheClientes || (cacheClientes = (await api('listar_clientes')).clientes); if (yo !== navSeq) return;
      $('azVista').innerHTML = `<div class="az-card az-no-print"><div class="az-form-2" style="grid-template-columns:repeat(5,minmax(0,1fr))">
          <label class="az-field"><span>Reporte</span><select id="rTipo"><option value="cobros">Facturación (cobros)</option><option value="costos">Costos y reparto</option><option value="cortes">Cortes</option><option value="clientes">Clientes</option></select></label>
          <label class="az-field"><span>Desde</span><input id="rDesde" type="date" value="${hoy.slice(0, 8)}01"></label>
          <label class="az-field"><span>Hasta</span><input id="rHasta" type="date" value="${hoy}"></label>
          <label class="az-field"><span>Servicio</span><input id="rPlat" placeholder="Todos"></label>
          <label class="az-field"><span>Cliente</span><select id="rCli"><option value="">Todos</option>${cl.map((c) => `<option value="${esc(c.id)}">${esc(c.codigo)} · ${esc(c.nombre)}</option>`).join('')}</select></label></div>
        <div class="az-acciones">${CFG.apk ? '' : '<button class="az-btn" id="rPdf" type="button">PDF</button>'}<button class="az-btn" id="rXlsx" type="button">Descargar Excel</button><button class="az-btn az-btn-main" id="rVer" type="button">Ver reporte</button></div></div>
        <div id="rOut" style="margin-top:12px"></div><div id="rImp" class="az-no-print" style="margin-top:12px"></div>`;
      bloqueImportar($('rImp')).catch((e) => { $('rImp').innerHTML = `<div class="az-card az-vacio">${esc(e.message)}</div>`; });
      let ult = null;
      const COLS = {
        cobros: [['fecha', 'Fecha', 'f'], ['cliente', 'Cliente'], ['servicio', 'Servicio'], ['tipo', 'Tipo'], ['canal', 'Canal', 'c'], ['precio', 'Precio', 'L'], ['corte', 'Corte', 'k'], ['cerrado', 'Cerrado']],
        costos: [['fecha', 'Fecha', 'f'], ['cliente', 'Cliente'], ['servicio', 'Servicio'], ['precio', 'Precio', 'L'], ['costo', 'Le doy a Sublicuentas', 'L'], ['ganancia', 'Ganancia', 'L'], ['diana', 'Mi parte', 'L'], ['sublicuentas', 'Parte Sublicuentas', 'L']],
        cortes: [['corte', 'Corte', 'k'], ['cerrado', 'Cerrado', 'f'], ['cobrado', 'Cobrado', 'L'], ['costo', 'Le doy a Sublicuentas', 'L'], ['ganancia', 'Ganancia', 'L'], ['diana', 'Mi parte', 'L'], ['sublicuentas', 'Parte Sublicuentas', 'L'], ['aPagar', 'A pagar', 'L'], ['avisado', 'Pago avisado', 'L'], ['huella', 'Huella']],
        clientes: [['codigo', 'Código'], ['nombre', 'Nombre'], ['estado', 'Estado'], ['compras', 'Compras'], ['total', 'Total comprado', 'L'], ['ultimoCobro', 'Último cobro', 'f'], ['proximoVence', 'Próximo vencimiento', 'f']],
      };
      const Lf = (n) => (n == null ? 'Sin costo' : 'L' + Number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
      const texto = (f, c) => (c[2] === 'c' ? (CANAL_TXT[f[c[0]]] || '') : c[2] === 'k' ? corteNombre(f[c[0]]) : f[c[0]] ?? '');
      const celda = (f, c) => (c[2] === 'L' ? Lf(f[c[0]]) : c[2] === 'f' ? (f[c[0]] ? fecha(f[c[0]]) : '—') : esc(texto(f, c)));
      const cargar = async () => {
        const tipo = $('rTipo').value;
        const r = await api('reporte', { tipo: tipo === 'costos' ? 'costos' : tipo, desde: $('rDesde').value, hasta: $('rHasta').value, plataforma: $('rPlat').value, clienteId: $('rCli').value }); if (yo !== navSeq) return;
        ult = { tipo, r, cols: COLS[tipo] };
        const tot = r.totales ? `<div class="az-fila az-total"><span>Totales · ${r.filas.length} filas${r.totales.sinCosto ? ` · ${r.totales.sinCosto} sin costo` : ''}</span><b>${tipo === 'cobros' ? Lf(r.totales.precio) : `${Lf(r.totales.precio)} · costo ${Lf(r.totales.costo)} · mi 50 % ${Lf(r.totales.diana)}`}</b></div>` : `<p class="az-nota">${r.filas.length} filas.</p>`;
        $('rOut').innerHTML = `<div class="az-card az-scroll az-print"><div class="az-print-head"><img src="${LOGO()}" alt="Publinexthn"><span>${esc($('rTipo').selectedOptions[0].text)} · ${fecha($('rDesde').value)} – ${fecha($('rHasta').value)}</span></div>
          ${r.filas.length ? `<table class="az-tabla"><thead><tr>${ult.cols.map((c) => `<th${c[2] === 'L' ? ' class="num"' : ''}>${c[1]}</th>`).join('')}</tr></thead><tbody>${r.filas.map((f) => `<tr>${ult.cols.map((c) => `<td${c[2] === 'L' ? ' class="num"' : ''}>${celda(f, c)}</td>`).join('')}</tr>`).join('')}</tbody></table>${tot}` : '<div class="az-vacio">No hay datos con esos filtros.</div>'}</div>`;
      };
      $('rVer').addEventListener('click', (e) => enviar(e.currentTarget, cargar));
      if ($('rPdf')) $('rPdf').addEventListener('click', (e) => enviar(e.currentTarget, async () => { if (!ult) await cargar(); window.print(); }));
      $('rXlsx').addEventListener('click', (e) => enviar(e.currentTarget, async () => {
        if (!ult) await cargar();
        await cargarXlsx();
        const filas = ult.r.filas.map((f) => Object.fromEntries(ult.cols.map((c) => [c[1], c[2] === 'L' ? (f[c[0]] == null ? 'Sin costo' : f[c[0]]) : c[2] === 'f' ? (f[c[0]] ? fecha(f[c[0]]) : '') : texto(f, c)])));
        const ws = window.XLSX.utils.json_to_sheet(filas); ws['!cols'] = ult.cols.map((c) => ({ wch: Math.max(12, c[1].length + 4) }));
        const wb = window.XLSX.utils.book_new(); window.XLSX.utils.book_append_sheet(wb, ws, ult.tipo.slice(0, 28));
        const nombre = `Publinexthn_${ult.tipo}_${$('rDesde').value}_${$('rHasta').value}.xlsx`;
        if (CFG.guardarArchivo) { await CFG.guardarArchivo(nombre, new Uint8Array(window.XLSX.write(wb, { bookType: 'xlsx', type: 'array' })), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'); toast('Excel listo.'); }
        else window.XLSX.writeFile(wb, nombre);
      }));
      await cargar();
    },

    async entregas() {
      cargando(); const yo = navSeq; // R232 · si ya se fue a otra sección, esta respuesta no pinta encima
      const l = await api('listar_pedidos'); if (yo !== navSeq) return;
      const GR = [['abiertos', 'Por atender', ['SOLICITADO', 'EN_PROCESO']], ['entregados', 'Entregados', ['ENTREGADO', 'RESUELTO']], ['incidencias', 'Incidencias', ['INCIDENCIA']], ['rechazados', 'Rechazados', ['RECHAZADO']]];
      let g = entregasTab;
      const pintar = () => {
        const est = GR.find((x) => x[0] === g)[2];
        $('azVista').innerHTML = `<div class="az-seg" role="group">${GR.map(([k, n, e]) => `<button type="button" data-g="${k}" aria-pressed="${k === g}">${n} (${e.reduce((a, s) => a + (l.conteo[s] || 0), 0)})</button>`).join('')}</div>
          <div class="az-card az-scroll">${tablaPedidos(l.pedidos.filter((p) => est.includes(p.estado)), true)}</div>
          <p class="az-nota">Las claves nunca van en el pedido: la ficha con la marca Publinexthn las entrega de forma segura.</p>`;
        $('azVista').querySelectorAll('[data-g]').forEach((b) => b.addEventListener('click', () => { g = entregasTab = b.dataset.g; pintar(); }));
        $('azVista').querySelectorAll('[data-inc]').forEach((b) => b.addEventListener('click', () => formIncidencia(b.dataset.inc)));
        $('azVista').querySelectorAll('[data-ped]').forEach((tr) => tr.addEventListener('click', (e) => { if (!e.target.closest('button')) verPedido(l.pedidos.find((p) => p.id === tr.dataset.ped)); }));
      };
      pintar();
    },

    async sorteos() {
      cargando(); const yo = navSeq; // R232 · si ya se fue a otra sección, esta respuesta no pinta encima
      const [r, T] = await Promise.all([api('listar_sorteos'), cargarTemas()]); if (yo !== navSeq) return;
      const EST = { borrador: ['En revisión de Sublicuentas', 'az-chip-av'], rechazado: ['Necesita cambios', 'az-chip-rojo'], aprobado: ['Aprobado: listo para publicar', 'az-chip-ok'], activo: ['Publicado', 'az-chip-ok'], sorteado: ['Realizado', ''], anulado: ['Anulado', ''] };
      const hoy = hoyHN();
      const reglasTxt = (s) => `${[s.reglas.compra && 'compras', s.reglas.renovacion && 'renovaciones', s.reglas.combo && 'combos'].filter(Boolean).join(', ')} · ${s.reglas.boletosPorCobro} por cobro · máx. ${s.reglas.maxPorCliente} por cliente${s.reglas.montoMinimoCentavos ? ` · desde ${esc(s.reglas.montoMinimo)}` : ''}`;
      // R229 · cada sorteo se ve como lo verá el cliente (tema, emoji y premio) y SIEMPRE se puede editar mientras no se realice.
      $('azVista').innerHTML = `<div class="az-barra"><button class="az-btn az-btn-main" id="azNuevoSorteo" type="button">🎟️ Nuevo sorteo</button></div>
        ${r.sorteos.length ? `<div class="az-grid az-g2">${r.sorteos.map((s) => T.tarjetaHtml(s, { fecha, etiqueta: EST[s.estado][0], pie: `
          <div class="az-fila" style="margin-top:10px"><span>Boletos</span><b>${s.totalBoletos}</b></div><div class="az-fila"><span>Participantes</span><b>${s.participantes}</b></div>
          <div class="az-fila"><span>Reglas</span><b>${reglasTxt(s)}</b></div>
          ${s.aprobacion && s.aprobacion.nota ? `<p class="az-nota">Sublicuentas: ${esc(s.aprobacion.nota)}</p>` : ''}
          ${s.ganador ? `<div class="az-fila az-total"><span>🏆 Ganador</span><b>${esc(s.ganador.clienteCodigo)} ${esc(s.ganador.clienteNombre)} · ${esc(s.ganador.codigo)}</b></div><p class="az-nota">Huella de la lista: ${esc(String(s.auditoria && s.auditoria.huellaLista || '').slice(0, 16))}… · ${s.auditoria ? s.auditoria.totalBoletos : 0} boletos</p>` : ''}
          <div class="az-acciones" style="flex-wrap:wrap">
            ${!['sorteado', 'anulado'].includes(s.estado) ? `<button class="az-btn az-btn-chico" type="button" data-sedit="${esc(s.id)}">✏️ Editar</button>` : ''}
            ${s.estado === 'aprobado' ? `<button class="az-btn az-btn-main az-btn-chico" type="button" data-spub="${esc(s.id)}">Publicar</button>` : ''}
            ${s.estado === 'activo' && hoy > s.fechaFin ? `<button class="az-btn az-btn-rojo az-btn-chico" type="button" data-ssort="${esc(s.id)}">🎲 Realizar sorteo</button>` : ''}
            ${!['sorteado', 'anulado'].includes(s.estado) ? `<button class="az-btn az-btn-chico" type="button" data-sanu="${esc(s.id)}">Anular</button>` : ''}
          </div>` })).join('')}</div>` : '<div class="az-card az-vacio">Aún no tiene sorteos. Arme uno con su tema y emoji: Sublicuentas revisa las condiciones antes de publicarlo.</div>'}
        <p class="az-nota">Premios de todo tipo: cuentas o perfiles de cualquier plataforma, descuentos, días extra o combos. Los boletos salen solos de los cobros confirmados que cumplen las reglas; un cobro nunca da boletos dos veces. Sus clientes ven sus boletos en su ficha.</p>`;
      $('azNuevoSorteo').addEventListener('click', () => formSorteo());
      $('azVista').querySelectorAll('[data-sedit]').forEach((b) => b.addEventListener('click', () => formSorteo(r.sorteos.find((s) => s.id === b.dataset.sedit))));
      $('azVista').querySelectorAll('[data-spub]').forEach((b) => b.addEventListener('click', () => enviar(b, async () => { await api('publicar_sorteo', { id: b.dataset.spub }); toast('Sorteo publicado: ya aparece en las fichas de sus clientes.'); VISTAS.sorteos(); })));
      $('azVista').querySelectorAll('[data-ssort]').forEach((b) => b.addEventListener('click', () => enviar(b, async () => { if (!confirm('¿Realizar el sorteo ahora? Se elige un boleto al azar y no se puede repetir.')) return; const x = await api('realizar_sorteo', { id: b.dataset.ssort }); toast(`Ganó el boleto ${x.ganador.codigo} (${x.ganador.clienteCodigo}).`); VISTAS.sorteos(); })));
      $('azVista').querySelectorAll('[data-sanu]').forEach((b) => b.addEventListener('click', () => enviar(b, async () => { const m = prompt('Motivo para anular el sorteo:'); if (!m) return; await api('anular_sorteo', { id: b.dataset.sanu, motivo: m }); toast('Sorteo anulado.'); VISTAS.sorteos(); })));
    },

    async negocio() {
      cargando(); const yo = navSeq; // R232 · si ya se fue a otra sección, esta respuesta no pinta encima
      const n = await api('mi_negocio'); const p = n.perfil; if (yo !== navSeq) return;
      $('azVista').innerHTML = `<div class="az-grid az-g2">
        <div class="az-card"><div class="az-negocio-head"><img src="${PJF()}" alt="" data-marca="personaje"><img src="${LOGO()}" alt="Publinexthn" data-marca="logo" style="width:200px;border-radius:0"></div>
          <div class="az-marca-btns"><label class="az-btn az-btn-chico"><i class="azi azi-upload" aria-hidden="true"></i> Cambiar logo<input type="file" accept="image/png,image/jpeg,image/webp" data-subir="logo" hidden></label><label class="az-btn az-btn-chico"><i class="azi azi-upload" aria-hidden="true"></i> Cambiar personaje<input type="file" accept="image/png,image/jpeg,image/webp" data-subir="personaje" hidden></label>${MARCA.logo || MARCA.personaje ? '<button class="az-btn az-btn-chico" type="button" id="azMarcaOrig">Volver al original</button>' : ''}</div>
          <p class="az-nota" style="margin-top:6px">Su logo y su personaje salen en el menú, la portada, los reportes y en la ficha de cada cliente.</p>
          <div class="az-form">
            <label class="az-field"><span>Lema</span><input id="azLema" maxlength="80" value="${esc(p.lema)}"></label>
            <label class="az-field"><span>WhatsApp de contacto</span><input id="azContacto" inputmode="tel" placeholder="+504 9999-9999" value="${esc(p.contacto)}"></label>
            <label class="az-field"><span>Correo</span><input id="azCorreo" type="email" value="${esc(p.correo)}"></label>
            <label class="az-field"><span>Horario de atención</span><input id="azHorario" maxlength="120" placeholder="Lunes a sábado, 8:00 a. m. – 8:00 p. m." value="${esc(p.horario)}"></label>
            <div class="az-acciones"><button class="az-btn az-btn-main" id="azGuardarNeg" type="button">Guardar</button></div>
          </div></div>
        <div class="az-card"><h2>Telegram</h2><div id="azTg" class="az-nota" style="margin:0">Cargando…</div>
          <h2 style="margin-top:18px">Métodos de pago en sus fichas</h2><div id="azMedios"></div></div>
      </div>`;
      const medios = (n.mediosPago && n.mediosPago.lista) || [];
      // R229 · mismos logos de bancos y billeteras que Sublicuentas; el cliente los ve en su ficha con el logo de Publinexthn.
      const BANCOS = [['tigo', 'Tigo Money'], ['atlantida', 'Banco Atlántida'], ['bac', 'BAC Credomatic'], ['ficohsa', 'Ficohsa'], ['davivienda', 'Davivienda'], ['banpais', 'Banpaís'], ['tengo', 'Tengo'], ['occidente', 'Banco de Occidente'], ['custom', 'Otro']];
      const filaMedio = (m = {}) => { const k = BANCOS.some((x) => x[0] === m.logoKey) ? m.logoKey : (m.nombre ? 'custom' : 'tigo'); return `<div class="az-medio"><span class="az-logo-banco logo-${k}" data-m="vista">${k === 'custom' ? esc(String(m.nombre || '$').slice(0, 2).toUpperCase()) : ''}</span><div class="az-form-2" style="grid-template-columns:1fr 1fr;margin:0">
        <select class="az-buscar" data-m="logo">${BANCOS.map(([v, n]) => `<option value="${v}"${v === k ? ' selected' : ''}>${esc(n)}</option>`).join('')}</select><input class="az-buscar" data-m="nombre" placeholder="Nombre que ve el cliente" value="${esc(m.nombre || (k !== 'custom' ? BANCOS.find((x) => x[0] === k)[1] : ''))}">
        <input class="az-buscar" data-m="cuenta" inputmode="numeric" placeholder="Número de cuenta" value="${esc(m.cuenta || '')}"><input class="az-buscar" data-m="titular" placeholder="A nombre de" value="${esc(m.titular || '')}">
        <label class="az-check" style="grid-column:1/-1"><input type="checkbox" data-m="terceros"${m.terceros ? ' checked' : ''}> A nombre de otra persona</label></div></div>`; };
      $('azMedios').innerHTML = `<div id="azMediosLista">${(medios.length ? medios : [{}]).map(filaMedio).join('')}</div>
        <button class="az-btn az-btn-chico" type="button" id="azMedioMas">+ Agregar otro</button>
        <label class="az-check" style="margin-top:10px"><input type="checkbox" id="azAutorizo"${n.mediosPago && n.mediosPago.autorizado ? ' checked' : ''}> Autorizo mostrar estas cuentas a mis clientes en sus fichas, incluidas las que están a nombre de otra persona.</label>
        <p class="az-nota">No escriba números de identidad: no se guardan.</p>
        <div class="az-acciones"><button class="az-btn az-btn-main az-btn-chico" type="button" id="azMediosOk">Guardar métodos de pago</button></div>`;
      // R232 · subir logo / personaje: se achica en el teléfono (máx. 640 px) antes de enviarse
      $('azVista').querySelectorAll('[data-subir]').forEach((inp) => inp.addEventListener('change', () => { const f = inp.files && inp.files[0]; if (!f) return;
        enviar(inp.closest('label'), async () => { const dato = await achicarImagen(f, 640); await api('guardar_marca', { [inp.dataset.subir]: dato }); await refrescarMarca(); toast(inp.dataset.subir === 'logo' ? 'Logo actualizado.' : 'Personaje actualizado.'); VISTAS.negocio(); }); }));
      if ($('azMarcaOrig')) $('azMarcaOrig').addEventListener('click', (e) => enviar(e.currentTarget, async () => { if (!confirm('¿Volver al logo y personaje originales?')) return; await api('guardar_marca', { logo: null, personaje: null }); await refrescarMarca(); toast('Listo: imágenes originales.'); VISTAS.negocio(); }));
      $('azMedioMas').addEventListener('click', () => $('azMediosLista').insertAdjacentHTML('beforeend', filaMedio()));
      $('azMediosLista').addEventListener('change', (e) => { const sel = e.target.closest('[data-m="logo"]'); if (!sel) return; const f = sel.closest('.az-medio'), vis = f.querySelector('[data-m="vista"]'), nom = f.querySelector('[data-m="nombre"]');
        vis.className = `az-logo-banco logo-${sel.value}`; vis.textContent = sel.value === 'custom' ? '$' : ''; if (sel.value !== 'custom' && (!nom.value || BANCOS.some((x) => x[1] === nom.value))) nom.value = BANCOS.find((x) => x[0] === sel.value)[1]; });
      $('azMediosOk').addEventListener('click', (e) => enviar(e.currentTarget, async () => {
        const lista = [...document.querySelectorAll('.az-medio')].map((f) => ({ logoKey: f.querySelector('[data-m="logo"]').value, nombre: f.querySelector('[data-m="nombre"]').value, cuenta: f.querySelector('[data-m="cuenta"]').value, titular: f.querySelector('[data-m="titular"]').value, terceros: f.querySelector('[data-m="terceros"]').checked })).filter((x) => String(x.cuenta).trim() || String(x.titular).trim()); // R230 · una fila nueva sin número no cuenta
        const r = await api('guardar_medios_pago', { medios: lista, autorizo: $('azAutorizo').checked });
        toast(r.autorizado ? 'Guardado. Sus clientes ya ven estos métodos en su ficha.' : 'Guardado. Sin métodos publicados.');
      }));
      const pintarTg = async () => {
        const t = await api('telegram_estado').catch(() => null); const box = $('azTg'); if (!box || !t) return;
        box.innerHTML = t.vinculos.length ? `${t.vinculos.map((v) => `<div class="az-fila"><span>✅ Conectado${v.nombre ? ' · ' + esc(v.nombre) : ''} desde ${fecha(v.desde)}</span><button class="az-btn az-btn-chico" type="button" data-desv="${esc(v.id)}">Desconectar</button></div>`).join('')}<p class="az-nota">Le llegan avisos de pedidos, vencimientos y del día de cierre.</p>`
          : `<p class="az-nota" style="margin:0 0 8px">Reciba avisos de pedidos, vencimientos y del cierre de su corte, y haga pedidos desde Telegram.</p><button class="az-btn az-btn-main az-btn-chico" type="button" id="azTgCon">Conectar Telegram</button>`;
        const con = $('azTgCon');
        if (con) con.addEventListener('click', (e) => enviar(e.currentTarget, async () => {
          const r = await api('telegram_token');
          box.innerHTML = r.enlace ? `<p class="az-nota" style="margin:0 0 8px">Abra este enlace en el celular donde usa Telegram y toque <b>Iniciar</b>. Vence en ${r.venceEnMin} minutos y sirve una sola vez.</p>${CFG.abrir ? `<button class="az-btn az-btn-main az-btn-chico" type="button" id="azTgAbrir">Abrir Telegram</button>` : `<a class="az-btn az-btn-main az-btn-chico" href="${esc(r.enlace)}" target="_blank" rel="noopener">Abrir Telegram</a>`} <button class="az-btn az-btn-chico" type="button" id="azTgListo">Ya lo conecté</button>`
            : `<p class="az-nota" style="margin:0">En Telegram, abra el bot de Sublicuentas y envíe:<br><b style="user-select:all">/start ${esc(r.start)}</b><br>Vence en ${r.venceEnMin} minutos.</p><button class="az-btn az-btn-chico" type="button" id="azTgListo">Ya lo conecté</button>`;
          $('azTgListo').addEventListener('click', pintarTg);
          if ($('azTgAbrir')) $('azTgAbrir').addEventListener('click', () => CFG.abrir(r.enlace));
        }));
        box.querySelectorAll('[data-desv]').forEach((b) => b.addEventListener('click', () => enviar(b, async () => { await api('desvincular_telegram', { id: b.dataset.desv }); toast('Telegram desconectado.'); pintarTg(); })));
      };
      pintarTg();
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
      <div class="az-acciones"><button class="az-btn" data-cerrar type="button">Cancelar</button><button class="az-btn az-btn-main" id="fOk" type="button">Guardar</button></div>
      ${c ? '<h3 class="vk-sv-tit">Sus servicios</h3><div id="fSvs" class="vk-svs"><p class="az-nota">Cargando…</p></div>' : ''}</div>`, (m, cerrar) => {
      const op = opId();
      if (c) serviciosEditables(m, c, cerrar); // R257
      m.querySelector('#fOk').addEventListener('click', (e) => enviar(e.currentTarget, async () => {
        if (c) await api('actualizar_cliente', { id: c.id, operationId: op, cambios: { nombre: m.querySelector('#fNom').value, telefono: m.querySelector('#fTel').value, notas: m.querySelector('#fNot').value, estado: m.querySelector('#fAct').checked ? 'activo' : 'inactivo' } });
        else { const r = await api('crear_cliente', { nombre: m.querySelector('#fNom').value, telefono: m.querySelector('#fTel').value, notas: m.querySelector('#fNot').value, operationId: op }); toast(`Cliente ${r.codigo} creado.`); }
        cerrar(); if (actual === 'clientes') VISTAS.clientes();
      }));
    });
  }

  // R261 · «Qué ve el cliente en su enlace» (como en las fichas de Sublicuentas)
  const VIS_OPC = [['plataforma', 'Según la plataforma (normal)'], ['todos', 'Todos los datos'], ['correo_clave', 'Correo y clave'], ['solo_correo', 'Solo correo'], ['solo_pin', 'Solo PIN'], ['personalizado', 'Personalizado…']];
  const visHtml = (v) => { v = v || { modo: 'plataforma' };
    return `<div class="az-field vk-vis"><span>👁️ Qué ve el cliente en su enlace</span><select data-f="vis">${VIS_OPC.map((o) => `<option value="${o[0]}"${v.modo === o[0] ? ' selected' : ''}>${o[1]}</option>`).join('')}</select>
      <div class="vk-vis-c" data-vis-c${v.modo === 'personalizado' ? '' : ' hidden'}>${[['correo', 'Correo'], ['clave', 'Clave'], ['pin', 'PIN']].map((k) => `<label class="az-check"><input type="checkbox" data-vis="${k[0]}"${v.modo !== 'personalizado' || v[k[0]] ? ' checked' : ''}> ${k[1]}</label>`).join('')}</div></div>`; };
  const visLeer = (card) => { const sel = card.querySelector('[data-f="vis"]'); if (!sel) return undefined; const m = sel.value; if (m !== 'personalizado') return { modo: m };
    const c = (k) => !!(card.querySelector(`[data-vis="${k}"]`) || {}).checked; return { modo: m, correo: c('correo'), clave: c('clave'), pin: c('pin') }; };

  // R257 · Servicios del cliente: editar (sus Netflix VIP: correo, clave, perfil, PIN), pasar la cuenta a otro cliente o quitarla.
  // La fecha de vencimiento solo cambia con una venta. Sublicuentas ve cada movimiento (correo sí, clave nunca).
  async function serviciosEditables(m, c, cerrarCliente) {
    const host = m.querySelector('#fSvs'); let datos;
    const cargar = async () => { datos = await api('servicios_cliente', { id: c.id }); pintar(); };
    const abiertos = {};
    const pintar = () => {
      const xs = datos.servicios;
      host.innerHTML = (xs.length ? xs.map((v, i) => `<div class="vk-sv" data-i="${i}">
        <div class="vk-sv-cab"><b>${esc(v.plataforma)}</b>${v.perfil ? ` <small>· perfil ${esc(v.perfil)}</small>` : ''}<span class="vk-sv-vence">vence ${v.vence ? fecha(v.vence) : '—'}</span></div>
        <div class="vk-sv-cor">📧 ${esc(v.correo || '—')}${v.deSublicuentas ? ' <span class="az-chip">de Sublicuentas</span>' : ''}</div>
        <div class="vk-sv-btns"><button type="button" class="az-btn az-btn-chico" data-sv-ed="${i}">✏️ Editar</button><button type="button" class="az-btn az-btn-chico" data-sv-mv="${i}">🔁 Pasar a otro cliente</button><button type="button" class="az-btn az-btn-chico" data-sv-q="${i}">🗑️ Quitar</button></div>
        ${abiertos[i] === 'ed' ? `<div class="vk-sv-form">${v.editable ? `
          <label class="az-field"><span>Correo</span><input data-f="correo" value="${esc(v.correo)}" autocomplete="off"></label>
          <label class="az-field"><span>Clave</span><input data-f="clave" value="${esc(v.clave)}" autocomplete="off"></label>
          <label class="az-field"><span>Perfil</span><input data-f="perfil" maxlength="60" value="${esc(v.perfil)}"></label>
          <label class="az-field"><span>PIN <small>(opcional)</small></span><input data-f="pin" inputmode="numeric" maxlength="8" value="${esc(v.pin)}"></label>`
          : '<p class="az-nota" style="margin:0 0 6px">El correo, la clave y el PIN de esta cuenta los cambia Sublicuentas. Usted puede cambiar dónde la usa.</p>'}
          ${visHtml(v.visibilidad)}
          <div class="az-field"><span>Dónde la usa</span><div class="vz-chips">${datos.dispositivos.map((d) => `<button type="button" class="vz-chip" data-disp="${esc(d)}" aria-pressed="${v.dispositivo === d}">${esc(d)}</button>`).join('')}</div></div>
          <label class="az-field"><span>Vence</span><input type="date" data-f="vence" value="${esc(v.vence || '')}"></label>
          <label class="az-field" data-motfecha hidden><span>¿Por qué cambia la fecha?</span><input data-f="motf" maxlength="200" placeholder="Ej.: la fecha del Excel estaba mal"></label>
          <p class="az-nota" style="margin:4px 0">Si el cliente le pagó, mejor registre la venta: ahí la fecha se pone sola. Si cambia la fecha aquí, Sublicuentas recibe un aviso.</p>
          <div class="az-acciones"><button type="button" class="az-btn az-btn-main az-btn-chico" data-sv-ok="${i}">Guardar cambios</button></div></div>` : ''}
        ${abiertos[i] === 'mv' ? `<div class="vk-sv-form">
          <label class="az-field"><span>¿A quién le pasa esta cuenta?</span><select data-f="dest"><option value="">— Elegir cliente —</option><option value="__nuevo">+ Cliente nuevo</option>${(cacheClientes || []).filter((k) => k.id !== c.id && k.estado === 'activo').map((k) => `<option value="${esc(k.id)}">${esc(k.codigo)} · ${esc(k.nombre)}</option>`).join('')}</select></label>
          <label class="az-field" data-nuevo hidden><span>Nombre y apellido del cliente nuevo</span><input data-f="nom" maxlength="80"></label>
          <label class="az-field"><span>Motivo <small>(opcional)</small></span><input data-f="mot" maxlength="200" placeholder="Ej.: no renovó"></label>
          <p class="az-nota" style="margin:4px 0">${esc(c.nombre)} deja de ver esta cuenta en su enlace. No se borra nada: queda en su historial.</p>
          <div class="az-acciones"><button type="button" class="az-btn az-btn-main az-btn-chico" data-sv-mvok="${i}">Pasar cuenta</button></div></div>` : ''}
      </div>`).join('') : '<p class="az-nota">Este cliente no tiene servicios con cuenta.</p>') +
      // R274 · Diana agrega una cuenta suya a la ficha (así Sublicuentas la ve, le pone costo y el corte se puede cerrar)
      (abiertos.nueva ? `<div class="vk-sv vk-sv-form" data-nueva>
          <b>➕ Agregar cuenta suya</b>
          <label class="az-field"><span>Plataforma</span><input data-n="plataforma" list="fPlatsN" maxlength="60" placeholder="Netflix VIP"></label><datalist id="fPlatsN">${PLATS.map((p) => `<option value="${esc(p)}">`).join('')}</datalist>
          <label class="az-field"><span>Correo de la cuenta</span><input data-n="correo" type="email" autocomplete="off"></label>
          <label class="az-field"><span>Clave</span><input data-n="clave" autocomplete="off"></label>
          <div class="az-form-2"><label class="az-field"><span>Perfil</span><input data-n="perfil" maxlength="60"></label><label class="az-field"><span>PIN <small>(opcional)</small></span><input data-n="pin" inputmode="numeric" maxlength="8"></label></div>
          <label class="az-field"><span>Vence <small>(opcional)</small></span><input data-n="vence" type="date"></label>
          <p class="az-nota" style="margin:4px 0">Si ya le registró la venta, queda ligada a esta cuenta. Sublicuentas ve el correo (la clave no) para ponerle costo.</p>
          <div class="az-acciones"><button type="button" class="az-btn az-btn-chico" data-sv-ncancel>Cancelar</button><button type="button" class="az-btn az-btn-main az-btn-chico" data-sv-nok>Agregar cuenta</button></div></div>`
        : '<div class="az-acciones" style="justify-content:flex-start;margin-top:8px"><button type="button" class="az-btn az-btn-chico" data-sv-nueva>➕ Agregar cuenta suya (correo y clave)</button></div>') +
      (datos.anteriores.length ? `<details class="vk-desp" style="margin-top:8px"><summary>Cuentas que tuvo antes <small>${datos.anteriores.length}</small></summary><div>${datos.anteriores.map((a) => `<div class="az-fila"><span>${esc(a.plataforma)} · ${esc(a.correo || '—')}${a.pasoA ? ` <small>→ ${esc(a.pasoA.codigo)} ${esc(a.pasoA.nombre)}</small>` : a.motivo ? ` <small>· ${esc(a.motivo)}</small>` : ''}</span><b>${fecha(String(a.quitadoAt || '').slice(0, 10))}</b></div>`).join('')}</div></details>` : '');
    };
    host.addEventListener('input', (e) => { if (e.target.matches('[data-f="vence"]')) { const card = e.target.closest('.vk-sv'), v0 = datos.servicios[Number(card.dataset.i)]; const mf = card.querySelector('[data-motfecha]'); if (mf) mf.hidden = !e.target.value || e.target.value === (v0.vence || ''); } }); // R258
    host.addEventListener('change', (e) => { if (e.target.matches('[data-f="vis"]')) { const c = e.target.closest('.vk-vis').querySelector('[data-vis-c]'); if (c) c.hidden = e.target.value !== 'personalizado'; } }); // R261
    host.addEventListener('change', (e) => { if (e.target.matches('[data-f="dest"]')) { const n = e.target.closest('.vk-sv').querySelector('[data-nuevo]'); if (n) n.hidden = e.target.value !== '__nuevo'; } });
    host.addEventListener('click', (e) => {
      const b = e.target.closest('button'); if (!b) return;
      const tog = (i, k) => { abiertos[i] = abiertos[i] === k ? null : k; pintar(); };
      if (b.dataset.svEd) return tog(b.dataset.svEd, 'ed');
      if (b.hasAttribute('data-sv-nueva')) { abiertos.nueva = true; pintar(); const f = host.querySelector('[data-n="plataforma"]'); if (f) f.focus(); return; } // R274
      if (b.hasAttribute('data-sv-ncancel')) { abiertos.nueva = false; pintar(); return; }
      if (b.hasAttribute('data-sv-nok')) { const nv = (k) => (host.querySelector(`[data-n="${k}"]`) || {}).value || '';
        if (!nv('plataforma').trim()) { toast('Escriba la plataforma.'); return; }
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(nv('correo').trim())) { toast('Escriba el correo de la cuenta.'); return; }
        enviar(b, async () => { const r = await api('agregar_servicio', { clienteId: c.id, plataforma: nv('plataforma').trim(), correo: nv('correo').trim(), clave: nv('clave'), perfil: nv('perfil').trim(), pin: nv('pin').trim(), vence: nv('vence') || undefined, operationId: opId() });
          cacheClientes = null; abiertos.nueva = false; toast(r.ligados ? `Cuenta agregada. ${r.ligados} venta(s) quedaron ligadas a esta cuenta.` : 'Cuenta agregada. Sublicuentas ya la ve.'); await cargar(); });
        return; }
      if (b.dataset.svMv) { if (!cacheClientes) api('listar_clientes').then((r) => { cacheClientes = r.clientes; tog(b.dataset.svMv, 'mv'); }).catch((er) => toast(er.message)); else tog(b.dataset.svMv, 'mv'); return; }
      if (b.dataset.disp) { b.parentNode.querySelectorAll('[data-disp]').forEach((x) => x.setAttribute('aria-pressed', String(x === b))); return; }
      const card = b.closest('.vk-sv'); const v = card ? datos.servicios[Number(card.dataset.i)] : null; if (!v) return;
      const val = (k) => { const el = card.querySelector(`[data-f="${k}"]`); return el ? el.value.trim() : undefined; };
      if (b.dataset.svOk) enviar(b, async () => {
        const disp = card.querySelector('[data-disp][aria-pressed="true"]');
        const venceN = val('vence'), cambiaFecha = !!venceN && venceN !== (v.vence || ''); if (cambiaFecha && !val('motf')) { toast('Escriba por qué cambia la fecha.'); return; }
        await api('editar_servicio', { clienteId: c.id, idx: v.idx, huella: v.huella, operationId: opId(), dispositivo: disp ? disp.dataset.disp : undefined, vence: cambiaFecha ? venceN : undefined, motivoFecha: cambiaFecha ? val('motf') : undefined, visibilidad: visLeer(card), ...(v.editable ? { correo: val('correo'), clave: card.querySelector('[data-f="clave"]').value, perfil: val('perfil'), pin: val('pin') } : {}) });
        toast('Cambios guardados. Sublicuentas ya lo ve.'); abiertos[v.idx] = null; await cargar(); });
      if (b.dataset.svQ) { if (!confirm(`¿Quitar ${v.plataforma} (${v.correo || 'sin correo'}) a ${c.nombre}? Deja de verlo en su enlace. Queda en su historial.`)) return;
        const mot = prompt('Motivo (opcional):', 'No renovó'); if (mot === null) return;
        enviar(b, async () => { await api('quitar_servicio', { clienteId: c.id, idx: v.idx, huella: v.huella, motivo: mot, operationId: opId() }); toast('Servicio quitado.'); await cargar(); }); }
      if (b.dataset.svMvok) {
        const dest = val('dest'); if (!dest) { toast('Elija a quién le pasa la cuenta.'); return; }
        const nom = val('nom'); if (dest === '__nuevo' && (!nom || nom.split(/\s+/).length < 2)) { toast('Escriba nombre y apellido del cliente nuevo.'); return; }
        enviar(b, async () => {
          const r = await api('mover_servicio', { clienteId: c.id, idx: v.idx, huella: v.huella, destinoId: dest === '__nuevo' ? undefined : dest, nuevoNombre: dest === '__nuevo' ? nom : undefined, motivo: val('mot'), operationId: opId() });
          cacheClientes = null;
          if (confirm(`Listo: ${v.plataforma} ya es de ${r.destino.codigo} ${r.destino.nombre}.\n\n¿${r.destino.nombre} le pagó? Toque «Aceptar» para registrar la venta.`)) {
            cerrarCliente(); formCobro(r.destino.id, 'nueva', undefined, { plataforma: v.plataforma, vence: null }, { clienteId: r.destino.id, codigo: r.destino.codigo, nombre: r.destino.nombre, plataforma: v.plataforma, perfil: v.perfil, dispositivo: v.dispositivo, entregaCompraId: r.compraId, etiqueta: 'Cuenta pasada', nota: `Venía de ${c.codigo} ${c.nombre}` });
          } else { toast('Cuenta pasada (sin venta: reemplazo).'); await cargar(); }
        });
      }
    });
    try { await cargar(); } catch (e) { host.innerHTML = `<p class="az-nota">${esc(e.message)}</p>`; }
  }

  // R229 · Las 6 plantillas de entrega de Publinexthn: iguales a las de Sublicuentas (cortas, garantía pequeña dentro),
  // con la firma de Publinexthn. Nunca llevan claves: el enlace abre la ficha con su logo y sus métodos de pago.
  const MENSAJES_FICHA = [
    '🚀 Hola, *{nombre}*. Su acceso a *{servicio}* ya está listo.\n\n👉 Vea su acceso aquí:\n{link}',
    '🎬 ¡Listo, *{nombre}*! Ya puede disfrutar *{servicio}*.\n\n🔑 Sus datos de acceso:\n{link}',
    '✅ Acceso confirmado, *{nombre}*.\n\n📲 *{servicio}*:\n{link}',
    '🍿 *{nombre}*, *{servicio}* ya está activo.\n\n👉 Toque su enlace personal:\n{link}',
    '🌟 Bienvenido(a), *{nombre}*.\n\n🔐 Su acceso a *{servicio}*:\n{link}',
    '🎉 ¡Todo listo, *{nombre}*!\n\n👉 *{servicio}*:\n{link}'
  ];
  const FIRMA_FICHA = '*Publinexthn · Tu pantalla, tu mundo*';
  // R297 · Varias plataformas: «Su acceso a sus plataformas premium…» con la lista (mismas 6 variantes que Sublicuentas).
  const MENSAJES_FICHA_VARIAS = ["🚀 Hola, *{nombre}*. Su acceso a sus *plataformas premium* ya está listo.\n\n📺 {lista}\n\n👉 Vea todos sus accesos aquí:\n{link}", "🎬 ¡Listo, *{nombre}*! Ya puede disfrutar sus *plataformas premium*.\n\n📺 {lista}\n\n🔑 Sus datos de acceso:\n{link}", "✅ Accesos confirmados, *{nombre}*.\n\n📲 Sus *plataformas premium*:\n{lista}\n\n👉 Todo en un solo enlace:\n{link}", "🍿 *{nombre}*, sus *plataformas premium* ya están activas.\n\n📺 {lista}\n\n👉 Toque su enlace personal:\n{link}", "🌟 Bienvenido(a), *{nombre}*.\n\n🔐 Su acceso a sus *plataformas premium*:\n📺 {lista}\n\n{link}", "🎉 ¡Todo listo, *{nombre}*!\n\n👉 Sus *plataformas premium* en un solo enlace:\n📺 {lista}\n\n{link}"];
  function mensajeFicha(variante, nombre, servicio, link, plataformas = []) {
    const i = Math.max(0, Math.min(MENSAJES_FICHA.length - 1, Number(variante) || 0));
    const lista = [...new Set((plataformas || []).map((p) => String(p || '').trim()).filter(Boolean))];
    if (lista.length > 1) return (MENSAJES_FICHA_VARIAS[i] + '\n\n_⚠️ Garantía válida al cumplir las reglas._\n' + FIRMA_FICHA).replace(/\{nombre\}/g, nombre || 'Cliente').replace(/\{lista\}/g, lista.map((n) => '*' + n + '*').join(' · ')).replace(/\{link\}/g, link || '');
    const t = MENSAJES_FICHA[i];
    return (t + '\n\n_⚠️ Garantía válida al cumplir las reglas._\n' + FIRMA_FICHA).replace(/\{nombre\}/g, nombre || 'Cliente').replace(/\{servicio\}/g, servicio || 'su servicio').replace(/\{link\}/g, link || '');
  }
  const urlFicha = (token) => `${BASE || location.origin}/c/${token}`;
  const abrirUrl = (u) => (CFG.abrir ? CFG.abrir(u) : window.open(u, '_blank', 'noopener'));
  async function fichaCliente(id) {
    const [c, h, f] = await Promise.all([api('ver_cliente', { id }), api('listar_cobros', { clienteId: id }), api('ficha_cliente', { id })]).catch((e) => { toast(e.message); return []; });
    if (!c) return;
    const x = c.cliente;
    const fichaHtml = f && f.token ? `<h3 style="margin-top:16px;font-size:15px">Ficha con su marca</h3>
      ${f.servicios.map((s) => `<div class="az-fila"><span>${esc(s.plataforma)}${s.conAcceso ? '' : ' <span class="az-chip">sin acceso</span>'}</span><b>vence ${esc(s.vence || '—')}</b></div>`).join('')}
      <div class="az-field" style="margin-top:10px"><span>Mensaje para el cliente <small>(6 plantillas cortas, como las de Sublicuentas)</small></span><div class="az-seg az-variantes" role="group">${MENSAJES_FICHA.map((_, i) => `<button type="button" data-var="${i}" aria-pressed="${i === 0}">${i + 1}</button>`).join('')}</div><pre class="az-msg-prev" id="fMsg"></pre></div>
      <div class="az-acciones" style="justify-content:flex-start;flex-wrap:wrap"><button class="az-btn az-btn-main az-btn-chico" type="button" id="fWa">Enviar por WhatsApp</button><button class="az-btn az-btn-chico" type="button" id="fCopMsg">Copiar mensaje</button><button class="az-btn az-btn-chico" type="button" id="fCopiar">Copiar enlace</button><button class="az-btn az-btn-chico" type="button" id="fRevocar">Cambiar enlace</button></div>
      <p class="az-nota">El cliente ve sus accesos con el logo de Publinexthn. Las claves solo se ven en la ficha, nunca en mensajes.</p>`
      : '<p class="az-nota" style="margin-top:14px">La ficha con su marca aparece cuando Sublicuentas entregue el primer pedido de este cliente con su acceso.</p>';
    modal(`<h3><span class="az-cod">${esc(x.codigo)}</span> ${esc(x.nombre)}</h3>
      <div class="az-fila"><span>WhatsApp</span><b>${esc(x.telefono || '—')}</b></div>
      <div class="az-fila"><span>Estado</span><b>${x.estado === 'activo' ? 'Activo' : 'Inactivo'}</b></div>
      ${x.notas ? `<p class="az-nota">${esc(x.notas)}</p>` : ''}
      <h3 style="margin-top:16px;font-size:15px">Servicios y cobros</h3>
      ${h.cobros.length ? `<table class="az-tabla"><tbody>${h.cobros.map((k) => `<tr><td>${esc(k.plataforma)}<div class="az-kpi-s">${k.cobrado ? 'Cobrado ' + fecha(k.fechaCobro) : 'Pendiente de cobro'}${k.vence ? ' · vence ' + fecha(k.vence) : ''}</div></td><td class="num">${esc(k.precio)}</td></tr>`).join('')}</tbody></table>` : '<div class="az-vacio">Sin cobros todavía.</div>'}
      ${fichaHtml}
      <div class="az-acciones"><button class="az-btn" data-cerrar type="button">Cerrar</button><button class="az-btn" id="fEdit" type="button">Editar</button><button class="az-btn az-btn-main" id="fCobro" type="button">Registrar cobro</button></div>`, (m) => {
      m.querySelector('#fEdit').addEventListener('click', () => formCliente(x));
      if (f && f.token) {
        const tel = String(x.telefono || '').replace(/\D/g, '');
        const servicio = [...new Set(f.servicios.map((sv) => sv.plataforma))].join(' + ') || 'su servicio';
        let variante = 0; const texto = () => mensajeFicha(variante, x.nombre, servicio, urlFicha(f.token), f.servicios.map((sv) => sv.plataforma));
        const verMsg = () => { m.querySelector('#fMsg').textContent = texto(); m.querySelectorAll('[data-var]').forEach((b) => b.setAttribute('aria-pressed', String(Number(b.dataset.var) === variante))); };
        m.querySelectorAll('[data-var]').forEach((b) => b.addEventListener('click', () => { variante = Number(b.dataset.var); verMsg(); })); verMsg();
        m.querySelector('#fWa').addEventListener('click', () => abrirUrl(`https://wa.me/${tel}?text=${encodeURIComponent(texto())}`));
        m.querySelector('#fCopMsg').addEventListener('click', async () => { try { await navigator.clipboard.writeText(texto()); toast('Mensaje copiado.'); } catch (_) { toast('No se pudo copiar.'); } });
        m.querySelector('#fCopiar').addEventListener('click', async () => { try { await navigator.clipboard.writeText(urlFicha(f.token)); toast('Enlace copiado.'); } catch (_) { toast(urlFicha(f.token)); } });
        m.querySelector('#fRevocar').addEventListener('click', (e) => enviar(e.currentTarget, async () => { if (!confirm('¿Cambiar el enlace? El anterior deja de abrir.')) return; await api('revocar_ficha', { id: x.id }); toast('Enlace cambiado. Envíe el nuevo al cliente.'); fichaCliente(x.id); }));
      }
      m.querySelector('#fCobro').addEventListener('click', () => formCobro(x.id));
    });
  }

  // R238 · Registrar cobro sencillo: cliente → su servicio (se llena solo) → lo que pagó → banco → vence (+31 días, 1, 2, 3, 6 o 12 meses).
  const BANCOS_COBRO = ['Tigo Money', 'Banco Atlántida', 'BAC Credomatic', 'Ficohsa', 'Davivienda', 'Banpaís', 'Tengo', 'Banco de Occidente', 'Efectivo'];
  const sumarDiasF = (ymd, n) => { const d = new Date(ymd + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
  const sumarMeses = (ymd, n) => { const [y, m, d] = ymd.split('-').map(Number); const t = new Date(Date.UTC(y, m - 1 + n, 1, 12)); const ult = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0, 12)).getUTCDate(); t.setUTCDate(Math.min(d, ult)); return t.toISOString().slice(0, 10); };
  const PLAZOS = [['d31', '+31 días'], ['m1', '1 mes'], ['m2', '2 meses'], ['m3', '3 meses'], ['m6', '6 meses'], ['m12', '12 meses']];
  // R239 · Vencimientos con filtros (estado, nombre, servicio, fechas) y colores, como en Sublicuentas
  const ESTADOS_V = [['urg', 'Urgentes'], ['vencido', 'Vencidos'], ['hoy', 'Vence hoy'], ['manana', 'Mañana'], ['semana', 'Próximos 7 días'], ['mes', 'Próximos 30 días'], ['todos', 'Todos']];
  const estadoV = (dias) => dias < 0 ? ['vencido', `Venció hace ${-dias} d`] : dias === 0 ? ['hoy', 'Vence hoy'] : dias === 1 ? ['manana', 'Mañana'] : dias <= 7 ? ['semana', `En ${dias} días`] : dias <= 30 ? ['mes', `En ${dias} días`] : ['ok', `En ${dias} días`];
  function pintarVencimientos(host, t, renovar) {
    const hoy = t.hoy, dif = (ymd) => Math.round((new Date(ymd + 'T12:00:00Z') - new Date(hoy + 'T12:00:00Z')) / 864e5);
    const todos = (t.vencimientos || [...(t.enRiesgo || []), ...(t.vencenPronto || [])]).map((v) => { const d = dif(v.vence); const [k, txt] = estadoV(d); return { ...v, dias: d, est: k, estTxt: txt }; });
    const f = { est: 'urg', q: '', sv: '', desde: '', hasta: '' };
    const pasa = (v, est) => est === 'todos' || (est === 'urg' ? v.dias <= 7 : est === 'semana' ? v.dias >= 0 && v.dias <= 7 : est === 'mes' ? v.dias >= 0 && v.dias <= 30 : v.est === est);
    const servicios = [...new Set(todos.map((v) => v.plataforma))].sort();
    host.innerHTML = `<h2>Vencimientos <small>${todos.length} servicios</small></h2>
      <div class="vz-chips" role="group">${ESTADOS_V.map(([k, n]) => `<button type="button" class="vz-chip vz-${k}" data-vz="${k}" aria-pressed="${k === f.est}">${n} <b>${todos.filter((v) => pasa(v, k)).length}</b></button>`).join('')}</div>
      <div class="vz-filtros"><input type="search" data-vf="q" placeholder="Buscar nombre, código o servicio"><select data-vf="sv"><option value="">Todos los servicios</option>${servicios.map((x) => `<option>${esc(x)}</option>`).join('')}</select>
        <label>Desde <input type="date" data-vf="desde"></label><label>Hasta <input type="date" data-vf="hasta"></label></div>
      <div class="vz-lista"></div>`;
    const lista = host.querySelector('.vz-lista');
    const pintar = () => {
      const q = f.q.toLowerCase();
      const xs = todos.filter((v) => pasa(v, f.est) && (!q || `${v.codigo} ${v.nombre} ${v.plataforma}`.toLowerCase().includes(q)) && (!f.sv || v.plataforma === f.sv) && (!f.desde || v.vence >= f.desde) && (!f.hasta || v.vence <= f.hasta));
      lista.innerHTML = xs.length ? `<table class="az-tabla vz-t"><thead><tr><th>Cliente</th><th>Servicio</th><th>Vence</th><th>Estado</th><th class="num">Precio</th>${renovar ? '<th></th>' : ''}</tr></thead><tbody>${xs.map((v, i) => `<tr class="vz-f vz-${v.est}"><td><span class="az-cod">${esc(v.codigo)}</span> ${esc(v.nombre)}</td><td>${esc(v.plataforma)}</td><td>${fecha(v.vence)}</td><td><span class="vz-pill vz-${v.est}">${v.estTxt}</span></td><td class="num">${v.precio && v.precio !== 'L0.00' ? esc(v.precio) : '—'}</td>${renovar ? `<td><button class="az-btn az-btn-chico" type="button" data-vren="${i}">Renovar</button></td>` : ''}</tr>`).join('')}</tbody></table>` : '<div class="az-vacio">No hay vencimientos con ese filtro.</div>';
      lista.querySelectorAll('[data-vren]').forEach((b) => b.addEventListener('click', () => renovar(xs[Number(b.dataset.vren)])));
    };
    host.querySelectorAll('[data-vz]').forEach((b) => b.addEventListener('click', () => { f.est = b.dataset.vz; host.querySelectorAll('[data-vz]').forEach((x) => x.setAttribute('aria-pressed', String(x === b))); pintar(); }));
    host.querySelectorAll('[data-vf]').forEach((el) => el.addEventListener('input', () => { f[el.dataset.vf] = el.value; pintar(); }));
    pintar();
  }
  // R245 · Registrar venta: se elige lo que Sublicuentas entregó (pedido o cuenta a la ficha); así la venta queda enlazada
  // al pedido, al cliente y a la cuenta, y el corte toma el costo de ESA cuenta cuando Diana pone el precio.
  async function formVenta() {
    const r = await api('por_vender');
    const xs = r.items || [];
    modal(`<h3>Registrar venta</h3><p class="az-nota" style="margin-top:0">Elija lo que Sublicuentas le entregó. Después pone lo que le pagó, el banco y por cuántos meses.</p>
      <div class="vk-porvender">${xs.length ? xs.map((x, i) => `<button type="button" class="vk-pv" data-pv="${i}"><b>${x.pedidoCodigo ? esc(x.pedidoCodigo) : 'Cuenta entregada'}</b><span>${esc(x.codigo)} ${esc(x.nombre)}</span><span>${esc(x.plataforma)}${x.dispositivo ? ' · ' + esc(x.dispositivo) : ''}${x.perfil ? ' · perfil ' + esc(x.perfil) : ''}</span><small>${x.entregadoAt ? 'Entregado el ' + fecha(x.entregadoAt) : ''}</small></button>`).join('') : '<div class="az-vacio">No hay pedidos entregados pendientes de venta.</div>'}</div>
      <div class="az-acciones"><button class="az-btn" data-cerrar type="button">Cancelar</button><button class="az-btn" id="fSinPed" type="button">Venta sin pedido</button></div>`, (m, cerrar) => {
      m.querySelectorAll('[data-pv]').forEach((b) => b.addEventListener('click', () => { const x = xs[Number(b.dataset.pv)]; cerrar(); formCobro(x.clienteId, 'nueva', undefined, { plataforma: x.plataforma, vence: null }, x); }));
      m.querySelector('#fSinPed').addEventListener('click', () => { cerrar(); formCobro(null, 'nueva'); });
    });
  }

  async function formCobro(clienteId, tipoDef, comboDef, plataformaDef, enlace) {
    if (!cacheClientes) cacheClientes = (await api('listar_clientes')).clientes;
    const [combos, neg] = await Promise.all([api('listar_combos').then((r) => r.combos).catch(() => []), api('mi_negocio').catch(() => null)]);
    const activos = cacheClientes.filter((c) => c.estado === 'activo');
    if (!activos.length) { toast('Primero agregue un cliente.'); return; }
    const hoy = hoyHN();
    const misBancos = ((neg && neg.mediosPago && neg.mediosPago.lista) || []).map((x) => x.nombre).filter(Boolean);
    const bancos = [...new Set([...misBancos, ...BANCOS_COBRO])];
    modal(`<h3>${enlace ? 'Registrar venta' : 'Registrar cobro'}</h3><div class="az-form">
      ${enlace ? `<div class="vk-enlace"><b>${enlace.pedidoCodigo ? 'Pedido ' + esc(enlace.pedidoCodigo) : esc(enlace.etiqueta || 'Cuenta entregada')}</b> · ${esc(enlace.codigo)} ${esc(enlace.nombre)} · ${esc(enlace.plataforma)}${enlace.dispositivo ? ' · ' + esc(enlace.dispositivo) : ''}${enlace.perfil ? ' · perfil ' + esc(enlace.perfil) : ''}<small>${enlace.nota ? esc(enlace.nota) : 'Entregado por Sublicuentas'}${enlace.entregadoAt ? ' el ' + fecha(enlace.entregadoAt) : ''}. Ponga lo que le pagó y por cuántos meses.</small></div>` : ''}
      <label class="az-field"${enlace ? ' hidden' : ''}><span>Cliente</span><select id="fCli">${activos.map((c) => `<option value="${esc(c.id)}"${c.id === clienteId ? ' selected' : ''}>${esc(c.codigo)} · ${esc(c.nombre)}</option>`).join('')}</select></label>
      <label class="az-field"${enlace ? ' hidden' : ''}><span>Servicio</span><select id="fSv"></select></label>
      <label class="az-field" id="fOtroBox" hidden><span>¿Qué servicio?</span><input id="fPlat" maxlength="60" placeholder="Netflix" list="fPlats"></label>${datalistPlats()}
      <details class="vk-desp" id="fCtaBox" hidden><summary>📧 ¿Es una cuenta suya? Ponga el correo y la clave</summary><div class="az-form" style="margin-top:6px">
        <label class="az-field"><span>Correo de la cuenta</span><input id="fCtaCo" type="email" autocomplete="off"></label>
        <label class="az-field"><span>Clave</span><input id="fCtaCl" autocomplete="off"></label>
        <div class="az-form-2"><label class="az-field"><span>Perfil</span><input id="fCtaPe" maxlength="60"></label><label class="az-field"><span>PIN <small>(opcional)</small></span><input id="fCtaPi" inputmode="numeric" maxlength="8"></label></div>
        <p class="az-nota" style="margin:0">Queda en la ficha del cliente y Sublicuentas le pone costo para su corte. Si la cuenta se la dio Sublicuentas, déjelo vacío.</p></div></details>
      <div class="az-form-2"><label class="az-field"><span>Lo que pagó</span><input id="fPre" inputmode="decimal" placeholder="L150"></label>
        <label class="az-field"><span>Banco donde pagó</span><select id="fBanco"><option value="">— Elegir —</option>${bancos.map((x) => `<option>${esc(x)}</option>`).join('')}<option value="__pend">Todavía no me paga</option></select></label></div>
      <label class="az-check"><input type="checkbox" id="fDos"> Pagó en dos bancos</label>
      <div id="fDosBox" hidden><div class="az-form-2" style="grid-template-columns:minmax(0,1fr) minmax(0,1fr)"><label class="az-field"><span>1.er banco</span><select id="fB1"><option value="">— Elegir —</option>${bancos.map((x) => `<option>${esc(x)}</option>`).join('')}</select></label><label class="az-field"><span>Monto</span><input id="fM1" inputmode="decimal" placeholder="L100"></label></div>
        <div class="az-form-2" style="grid-template-columns:minmax(0,1fr) minmax(0,1fr)"><label class="az-field"><span>2.º banco</span><select id="fB2"><option value="">— Elegir —</option>${bancos.map((x) => `<option>${esc(x)}</option>`).join('')}</select></label><label class="az-field"><span>Monto</span><input id="fM2" inputmode="decimal" placeholder="L50"></label></div></div>
      <div class="az-field"><span>¿Hasta cuándo le queda? <small id="fBase"></small></span>
        <div class="az-seg az-plazos" role="group" style="margin:0">${PLAZOS.map(([k, n]) => `<button type="button" data-plazo="${k}" aria-pressed="${k === 'm1'}">${n}</button>`).join('')}</div></div>
      <label class="az-field"><span>Vence</span><input id="fVen" type="date"></label>
      <p class="az-nota" id="fResumen" style="margin:0"></p>
      <div class="az-tabla-venta" id="fTabla" hidden></div>
      <div class="az-acciones"><button class="az-btn" data-cerrar type="button">Cancelar</button><button class="az-btn az-btn-main" id="fOk" type="button">Guardar</button></div></div>`, (m, cerrar) => {
      const op = opId();
      const $m = (q) => m.querySelector(q);
      let plazo = 'm1', base = hoy, tipo = 'renovacion';
      const cli = () => activos.find((c) => c.id === $m('#fCli').value) || {};
      let svActual = [];
      const servicios = () => svActual;
      const pintarServicios = () => {
        svActual = (cli().servicios || []).slice();
        // R239 · «Renovar» desde Vencimientos: si ese servicio no está en la ficha, se agrega a la lista con su fecha
        if (plataformaDef && plataformaDef.plataforma && cli().id === clienteId && !svActual.some((x) => x.plataforma === plataformaDef.plataforma)) svActual.push({ plataforma: plataformaDef.plataforma, vence: plataformaDef.vence || null, precio: String(plataformaDef.precio || '').replace(/[L,]/g, '') });
        const sv = svActual;
        $m('#fSv').innerHTML = sv.map((x, i) => `<option value="s${i}">${esc(x.plataforma)}${x.vence ? ` · vence ${fecha(x.vence)}` : ''}</option>`).join('') +
          combos.map((c) => `<option value="c:${esc(c.id)}"${c.id === comboDef ? ' selected' : ''}>Combo ${esc(c.nombre)} · ${esc(c.precio)}</option>`).join('') +
          '<option value="otro">Otro servicio (venta nueva)</option>';
        if (!sv.length && !comboDef) $m('#fSv').value = 'otro';
        if (plataformaDef && cli().id === clienteId) { const i = sv.findIndex((x) => x.plataforma === (plataformaDef.plataforma || plataformaDef)); if (i >= 0) $m('#fSv').value = 's' + i; }
        elegirServicio();
      };
      const elegirServicio = () => {
        const v = $m('#fSv').value, sv = servicios();
        $m('#fOtroBox').hidden = v !== 'otro'; $m('#fCtaBox').hidden = v !== 'otro' || !!enlace; // R274
        if (v.startsWith('s')) {
          const x = sv[Number(v.slice(1))] || {};
          tipo = tipoDef === 'nueva' ? 'nueva' : 'renovacion';
          // R251 · la renovación cuenta desde la fecha de renovación DEL CLIENTE (aunque ya haya pasado), no desde el día que se registra
          base = !enlace && x.vence ? x.vence : hoy;
          $m('#fBase').textContent = enlace || !x.vence ? '· desde hoy' : `· desde su fecha de renovación (${fecha(x.vence)})`;
          if (x.precio) $m('#fPre').value = x.precio.replace(/\.00$/, '');
        } else if (v.startsWith('c:')) {
          const c = combos.find((y) => y.id === v.slice(2)) || {}; tipo = tipoDef === 'renovacion' ? 'renovacion' : 'nueva'; base = hoy; $m('#fBase').textContent = '· desde hoy';
          $m('#fPre').value = String(c.precio || '').replace(/[L,]/g, '').replace(/\.00$/, '');
        } else { tipo = 'nueva'; base = hoy; $m('#fBase').textContent = '· desde hoy'; }
        ponerVence();
      };
      const ponerVence = () => { if (!plazo) { resumen(); return; } $m('#fVen').value = plazo === 'd31' ? sumarDiasF(base, 31) : sumarMeses(base, Number(plazo.slice(1))); resumen(); };
      // R253 · lo que le da a Sublicuentas por esta venta (tabla) y lo que le queda a ella
      const mesesSel = () => (!plazo ? undefined : plazo === 'd31' ? 1 : Number(plazo.slice(1)));
      let tCot = null, nCot = 0;
      const cotizar = () => { clearTimeout(tCot); tCot = setTimeout(async () => {
        const v = $m('#fSv').value, sv = servicios(), n = ++nCot;
        const plataforma = v.startsWith('s') ? (sv[Number(v.slice(1))] || {}).plataforma : v === 'otro' ? $m('#fPlat').value.trim() : '';
        if (!v.startsWith('c:') && !plataforma) { $m('#fTabla').hidden = true; return; }
        try { const r = await api('cotizar_tabla', { clienteId: $m('#fCli').value, plataforma, comboId: v.startsWith('c:') ? v.slice(2) : undefined, meses: mesesSel() || 1, precio: $m('#fPre').value.replace(/[L,\s]/gi, ''), pedidoId: enlace && enlace.pedidoId || undefined, entregaCompraId: enlace && enlace.entregaCompraId || undefined });
          if (n !== nCot) return; const box = $m('#fTabla'); if (!r.enTabla) { box.hidden = true; return; }
          box.hidden = false; box.innerHTML = `<div><span>Le da a Sublicuentas</span><b>${esc(r.paraSublicuentas)}</b></div><div><span>Su ganancia</span><b class="${r.gananciaNegativa ? 'az-neg' : ''}">${r.miGanancia ? esc(r.miGanancia) : '—'}</b></div><small>${esc(r.producto)} · ${r.meses} ${r.meses === 1 ? 'mes' : 'meses'}</small>`;
        } catch (_) { $m('#fTabla').hidden = true; } }, 250); };
      const resumen = () => { const bn = $m('#fDos') && $m('#fDos').checked ? [$m('#fB1').value, $m('#fB2').value].filter(Boolean).join(' y ') : $m('#fBanco').value; $m('#fResumen').textContent = `${tipo === 'renovacion' ? 'Renovación' : 'Venta nueva'} · ${$m('#fVen').value ? 'vence ' + fecha($m('#fVen').value) : 'sin fecha'}${bn === '__pend' ? ' · queda como pago pendiente' : bn ? ' · pagó en ' + bn : ''}.`; };
      m.querySelectorAll('[data-plazo]').forEach((bt) => bt.addEventListener('click', () => { plazo = bt.dataset.plazo; m.querySelectorAll('[data-plazo]').forEach((x) => x.setAttribute('aria-pressed', String(x === bt))); ponerVence(); cotizar(); }));
      $m('#fCli').addEventListener('change', pintarServicios);
      $m('#fSv').addEventListener('change', elegirServicio);
      $m('#fBanco').addEventListener('change', resumen);
      ['#fPre', '#fPlat'].forEach((q) => { const el = $m(q); if (el) el.addEventListener('input', cotizar); }); $m('#fSv').addEventListener('change', cotizar); $m('#fCli').addEventListener('change', cotizar);
      $m('#fDos').addEventListener('change', (e) => { const dos = e.target.checked; $m('#fDosBox').hidden = !dos; $m('#fBanco').closest('.az-field').hidden = dos; if (dos && !$m('#fM1').value) $m('#fM1').value = $m('#fPre').value; resumen(); });
      const restar = () => { const t = Number($m('#fPre').value.replace(/[L,\s]/gi, '')) || 0, a1 = Number($m('#fM1').value.replace(/[L,\s]/gi, '')) || 0; if (t > a1) $m('#fM2').value = String(Math.round((t - a1) * 100) / 100); };
      $m('#fM1').addEventListener('input', restar);
      $m('#fVen').addEventListener('change', () => { plazo = ''; m.querySelectorAll('[data-plazo]').forEach((x) => x.setAttribute('aria-pressed', 'false')); resumen(); cotizar(); });
      pintarServicios(); cotizar();
      $m('#fOk').addEventListener('click', (e) => enviar(e.currentTarget, async () => {
        const pre = $m('#fPre').value.replace(/[L,\s]/gi, '');
        if (!/^\d+(\.\d{1,2})?$/.test(pre)) throw new Error('Escriba lo que pagó en lempiras, por ejemplo 150');
        const dos = $m('#fDos').checked;
        const num = (q) => $m(q).value.replace(/[L,\s]/gi, '');
        let pagos;
        if (dos) {
          pagos = [[num('#fM1'), $m('#fB1').value], [num('#fM2'), $m('#fB2').value]].map(([monto, banco]) => ({ monto, banco }));
          if (pagos.some((x) => !x.banco || !/^\d+(\.\d{1,2})?$/.test(x.monto))) throw new Error('Ponga el banco y el monto de cada pago.');
          if (Math.round(pagos.reduce((a, x) => a + Number(x.monto) * 100, 0)) !== Math.round(Number(pre) * 100)) throw new Error('Los dos montos tienen que sumar lo que pagó.');
        }
        const bn = dos ? pagos.map((x) => x.banco).join(' + ') : $m('#fBanco').value; if (!bn) throw new Error('Elija el banco donde le pagó (o «Todavía no me paga»).');
        const v = $m('#fSv').value, sv = servicios();
        const plataforma = v.startsWith('s') ? (sv[Number(v.slice(1))] || {}).plataforma : v === 'otro' ? $m('#fPlat').value.trim() : '';
        if (v === 'otro' && !plataforma) throw new Error('Escriba qué servicio es.');
        const ctaCo = v === 'otro' && !enlace ? $m('#fCtaCo').value.trim() : ''; // R274
        if (ctaCo && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(ctaCo)) throw new Error('El correo de la cuenta no está bien escrito.');
        const cuenta = ctaCo ? { correo: ctaCo, clave: $m('#fCtaCl').value, perfil: $m('#fCtaPe').value.trim(), pin: $m('#fCtaPi').value.trim() } : undefined;
        await api('registrar_cobro', { clienteId: $m('#fCli').value, comboId: v.startsWith('c:') ? v.slice(2) : undefined, plataforma, tipo, precio: pre, vence: $m('#fVen').value || null,
          cobrado: bn !== '__pend', banco: bn === '__pend' || dos ? undefined : bn, pagos: dos ? pagos : undefined, fechaCobro: hoy, operationId: op, meses: mesesSel(),
          pedidoId: enlace && enlace.pedidoId ? enlace.pedidoId : undefined, entregaCompraId: enlace && enlace.entregaCompraId ? enlace.entregaCompraId : undefined, cuenta });
        cacheClientes = null; toast('Cobro registrado.'); cerrar(); if (VISTAS[actual]) VISTAS[actual]();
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


  // ------------------------------------------------------------------ R216 · pedidos, combos, Excel
  const ESTADO_TXT = { SOLICITADO: ['Solicitado', ''], EN_PROCESO: ['En proceso', 'az-chip-av'], ENTREGADO: ['Entregado', 'az-chip-ok'], INCIDENCIA: ['Incidencia', 'az-chip-rojo'], RESUELTO: ['Resuelto', 'az-chip-ok'], RECHAZADO: ['Rechazado', ''] };
  const CANAL_TXT = { whatsapp: 'WhatsApp', facebook: 'Facebook', instagram: 'Instagram', tiktok: 'TikTok', referido: 'Referido', otro: 'Otro', 'sin dato': 'Sin dato' };
  let entregasTab = 'abiertos';
  const chipEstado = (e) => { const x = ESTADO_TXT[e] || [e, '']; return `<span class="az-chip ${x[1]}">${x[0]}</span>`; };
  const tablaPedidos = (xs, acciones) => xs.length ? `<table class="az-tabla"><thead><tr><th>Pedido</th><th>Cliente</th><th>Servicio</th><th>Estado</th>${acciones ? '<th class="az-ocultar-movil">Entrega</th><th></th>' : ''}</tr></thead><tbody>${xs.map((p) => `<tr class="az-click" data-ped="${esc(p.id)}"><td><b>${esc(p.codigo)}</b><div class="az-kpi-s">${fecha(p.creadoAt)}</div></td><td><span class="az-cod">${esc(p.clienteCodigo)}</span> ${esc(p.clienteNombre)}</td><td>${esc(p.plataforma)}<div class="az-kpi-s">${p.tipo === 'renovacion' ? 'Renovación' : 'Nueva'}</div></td><td>${chipEstado(p.estado)}</td>${acciones ? `<td class="az-ocultar-movil">${esc(p.cuentaRef || p.respuesta || '—')}</td><td class="num">${['ENTREGADO', 'RESUELTO'].includes(p.estado) ? `<button class="az-btn az-btn-chico" type="button" data-inc="${esc(p.id)}">Reportar problema</button>` : ''}</td>` : ''}</tr>`).join('')}</tbody></table>` : '<div class="az-vacio">No hay pedidos aquí.</div>';

  function verPedido(p) {
    if (!p) return;
    modal(`<h3>${esc(p.codigo)} · ${esc(p.plataforma)}</h3>
      <div class="az-fila"><span>Cliente</span><b>${esc(p.clienteCodigo)} ${esc(p.clienteNombre)}</b></div>
      <div class="az-fila"><span>Estado</span><b>${chipEstado(p.estado)}</b></div>
      ${p.cuentaRef ? `<div class="az-fila"><span>Cuenta entregada</span><b>${esc(p.cuentaRef)}</b></div>` : ''}
      ${p.dispositivo ? `<p class="az-nota">Dónde la tendrá: <b>${esc(p.dispositivo)}</b></p>` : ''}${p.nota ? `<p class="az-nota">Nota: ${esc(p.nota)}</p>` : ''}${p.incidencia ? `<p class="az-nota">Problema reportado: ${esc(p.incidencia)}</p>` : ''}${p.respuesta ? `<p class="az-nota">Sublicuentas: ${esc(p.respuesta)}</p>` : ''}
      <h3 style="margin-top:14px;font-size:15px">Historial</h3>${p.historial.map((h) => `<div class="az-fila"><span>${chipEstado(h.estado)}</span><b>${fecha(h.at)}</b></div>`).join('')}
      <div class="az-acciones"><button class="az-btn" data-cerrar type="button">Cerrar</button></div>`);
  }

  // R242 · Pedido exacto: cliente (nombre y apellido), servicio y dónde tendrá la cuenta. Sin tipo ni notas.
  async function formPedido() {
    if (!cacheClientes) cacheClientes = (await api('listar_clientes')).clientes;
    const activos = cacheClientes.filter((c) => c.estado === 'activo');
    modal(`<h3>Pedir a Sublicuentas</h3><div class="az-form">
      <label class="az-field"><span>Cliente</span><select id="fCli">${activos.map((c) => `<option value="${esc(c.id)}">${esc(c.codigo)} · ${esc(c.nombre)}</option>`).join('')}<option value="__nuevo"${activos.length ? '' : ' selected'}>+ Cliente nuevo</option><option value="__yo" hidden>🗂️ Para mí · vender perfiles</option></select></label>
      <label class="az-field" id="fNuevoBox"${activos.length ? ' hidden' : ''}><span>Nombre y apellido</span><input id="fNom" maxlength="80" placeholder="Ej.: María López" autocomplete="off"></label>
      <div class="az-field"><span>¿Qué servicio pide? <b class="vk-cat-elegido" id="fPlatTxt"></b></span>${catalogoHtml()}<input type="hidden" id="fPlat"></div>
      <p class="az-nota" id="fCcNota" hidden style="margin:0">🗂️ Cuenta completa: Sublicuentas le pone el precio al mes y la fecha de pago. Si es para usted, queda en «Mis cuentas» para que reparta los perfiles.</p>
      <div class="az-field" id="fDispBox"><span>¿Dónde tendrá la cuenta?</span><div class="az-seg az-disp" role="group" style="margin:0">${['TV', 'Celular', 'PC', 'Tablet'].map((d) => `<button type="button" data-disp="${d}" aria-pressed="false">${d}</button>`).join('')}</div></div>
      <div class="az-acciones"><button class="az-btn" data-cerrar type="button">Cancelar</button><button class="az-btn az-btn-main" id="fOk" type="button">Enviar pedido</button></div></div>`, (m, cerrar) => {
      const op = opId(); let disp = '';
      m.querySelector('#fCli').addEventListener('change', (e) => { m.querySelector('#fNuevoBox').hidden = e.target.value !== '__nuevo'; });
      m.querySelectorAll('[data-prod]').forEach((b) => b.addEventListener('click', () => { m.querySelector('#fPlat').value = b.dataset.prod; m.querySelector('#fPlatTxt').textContent = '· ' + b.dataset.prod; m.querySelectorAll('[data-prod]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
        const cc = esCompleta(b.dataset.prod), sel = m.querySelector('#fCli'), yo = sel.querySelector('[value="__yo"]'); // R272
        yo.hidden = !cc; m.querySelector('#fCcNota').hidden = !cc; m.querySelector('#fDispBox').hidden = cc;
        if (cc) sel.value = '__yo'; else if (sel.value === '__yo') sel.value = activos.length ? activos[0].id : '__nuevo';
        m.querySelector('#fNuevoBox').hidden = sel.value !== '__nuevo'; }));
      m.querySelectorAll('[data-disp]').forEach((b) => b.addEventListener('click', () => { disp = b.dataset.disp; m.querySelectorAll('[data-disp]').forEach((x) => x.setAttribute('aria-pressed', String(x === b))); }));
      m.querySelector('#fOk').addEventListener('click', (e) => enviar(e.currentTarget, async () => {
        let cli = m.querySelector('#fCli').value; const plat = m.querySelector('#fPlat').value, cc = esCompleta(plat);
        if (cli === '__yo' && !cc) throw new Error('«Para mí» es solo para cuentas completas. Elija el cliente.');
        if (cli === '__nuevo') { const nom = m.querySelector('#fNom').value.trim(); if (nom.split(/\s+/).length < 2) throw new Error('Escriba nombre y apellido del cliente.'); cli = (await api('crear_cliente', { nombre: nom, operationId: op + '-c' })).clienteId; cacheClientes = null; }
        if (!plat) throw new Error('Elija el servicio del catálogo.');
        if (!disp && !cc) throw new Error('Elija dónde tendrá la cuenta: TV, Celular, PC o Tablet.');
        const r = await api('crear_pedido', { clienteId: cli === '__yo' ? '' : cli, plataforma: plat, tipo: 'nueva', dispositivo: cc ? '' : disp, cuentaCompleta: cc, operationId: op });
        toast(`Pedido ${r.codigo} enviado.`); cerrar(); if (VISTAS[actual]) VISTAS[actual]();
      }));
    });
  }

  function formIncidencia(id) {
    modal(`<h3>Reportar problema</h3><div class="az-form"><label class="az-field"><span>¿Qué pasó?</span><textarea id="fDet" rows="3" maxlength="300"></textarea></label>
      <div class="az-acciones"><button class="az-btn" data-cerrar type="button">Cancelar</button><button class="az-btn az-btn-rojo" id="fOk" type="button">Reportar</button></div></div>`, (m, cerrar) => {
      m.querySelector('#fOk').addEventListener('click', (e) => enviar(e.currentTarget, async () => { await api('reportar_incidencia', { id, detalle: m.querySelector('#fDet').value }); toast('Problema reportado a Sublicuentas.'); cerrar(); VISTAS.entregas(); }));
    });
  }

  // R244 · Catálogo de Sublicuentas (mismas categorías y nombres que Finanzas) con sus logos
  const LG = (f) => `/assets/platformas/${f}.jpg`;
  const CATALOGO = [
    ['Perfiles de streaming', [['Netflix VIP', 'netflix'], ['Netflix Premium', 'netflix'], ['Disney Premium', 'disney'], ['Disney Premium sin ESPN', 'disney'], ['HBO Max', 'hbo'], ['Prime Video', 'prime'], ['Paramount+', 'paramount'], ['Crunchyroll', 'crunchyroll'], ['ViX', 'vix'], ['Apple TV', 'appletv'], ['Universal+', 'universal']]],
    ['TV Digital', [['Stella TV', 'stella-tv'], ['Oleada TV', 'oleada'], ['LatinTV', 'latin-tv'], ['ICOMPLAY', 'icomplay'], ['IPTV', 'iptv'], ['LionTV', '']]],
    ['Música', [['Spotify', 'spotify'], ['YouTube Premium', 'youtube'], ['Deezer', 'deezer'], ['Eleven Reader', 'elevenreader']]],
    ['Software', [['Canva', 'canva'], ['Gemini Pro', 'gemini'], ['ChatGPT', 'chatgpt'], ['Duolingo', 'duolingo'], ['Office 365', 'office365'], ['Adobe Express', 'adobeexpress'], ['Windows 10', 'windows10'], ['Windows 11', 'windows11'], ['ESET NOD32', 'eset'], ['Autodesk AutoCAD', 'autocad']]],
    // R272 · Cuentas completas: Diana compra la cuenta entera (para ella o para un cliente). El valor lleva «(cuenta completa)».
    ['Cuentas completas', [['Netflix', 'netflix'], ['Disney Premium', 'disney'], ['HBO Max', 'hbo'], ['Prime Video', 'prime'], ['Paramount+', 'paramount'], ['Crunchyroll', 'crunchyroll'], ['ViX', 'vix'], ['Universal+', 'universal'], ['Viki Rakuten', 'viki']].map(([n, f]) => [n + ' (cuenta completa)', f, n])],
  ];
  const esCompleta = (p) => /\(cuenta completa\)\s*$/i.test(String(p || ''));
  const catalogoHtml = () => `<div class="vk-cat" role="group" aria-label="Catálogo de Sublicuentas">${CATALOGO.map(([cat, xs]) => `<h4>${esc(cat)}</h4><div class="vk-cat-g">${xs.map(([n, f, et]) => `<button type="button" data-prod="${esc(n)}" aria-pressed="false">${f ? `<img src="${LG(f)}" alt="" loading="lazy">` : `<span class="vk-ini">${esc(n.slice(0, 2))}</span>`}<span>${esc(et || n)}</span></button>`).join('')}</div>`).join('')}</div>`;
  const PLATS = ['Netflix VIP', 'Netflix', 'Disney+', 'Max', 'Prime Video', 'Spotify', 'YouTube Premium', 'Crunchyroll', 'Paramount+', 'Vix', 'IPTV', 'Canva', 'Deezer', 'Viki Rakuten'];
  const datalistPlats = () => `<datalist id="fPlats">${PLATS.map((p) => `<option value="${p}">`).join('')}</datalist>`;

  function formCombo(c) {
    const sel = new Set(c ? c.items.map((i) => i.plataforma) : []);
    modal(`<h3>${c ? 'Editar combo' : 'Nuevo combo'}</h3><div class="az-form">
      <label class="az-field"><span>Nombre</span><input id="fNom" maxlength="60" value="${esc(c ? c.nombre : '')}" placeholder="Combo Familia"></label>
      <div class="az-field"><span>Servicios (2 o más)</span><div class="az-form-2" style="gap:6px">${PLATS.map((p) => `<label class="az-check"><input type="checkbox" value="${p}"${sel.has(p) ? ' checked' : ''}> ${p}</label>`).join('')}</div></div>
      <div class="az-form-2"><label class="az-field"><span>Precio de venta</span><input id="fPre" inputmode="decimal" value="${esc(c ? String(c.precio).replace(/[L,]/g, '') : '')}"></label><label class="az-field"><span>Campaña <small>(opcional)</small></span><input id="fCam" maxlength="60" value="${esc(c ? c.campana : '')}" placeholder="Diciembre"></label></div>
      <label class="az-field"><span>Válido hasta <small>(opcional)</small></span><input id="fHas" type="date" value="${esc(c && c.hasta ? c.hasta : '')}"></label>
      <div class="az-acciones"><button class="az-btn" data-cerrar type="button">Cancelar</button><button class="az-btn az-btn-main" id="fOk" type="button">Guardar</button></div></div>`, (m, cerrar) => {
      m.querySelector('#fOk').addEventListener('click', (e) => enviar(e.currentTarget, async () => {
        const items = [...m.querySelectorAll('input[type=checkbox]:checked')].map((x) => x.value);
        const r = await api('guardar_combo', { id: c ? c.id : undefined, nombre: m.querySelector('#fNom').value, items, precio: m.querySelector('#fPre').value.replace(/[L,\s]/gi, ''), campana: m.querySelector('#fCam').value, hasta: m.querySelector('#fHas').value || null });
        toast(r.costoValidado ? `Guardado. Su ganancia por venta: ${r.parteDiana}` : 'Guardado. Falta el costo de algún servicio.'); cerrar(); VISTAS.combos();
      }));
    });
  }

  let xlsxListo = null;
  function achicarImagen(archivo, max) {
    return new Promise((ok, mal) => {
      if (!/^image\/(png|jpeg|webp)$/.test(archivo.type)) return mal(new Error('Use una imagen PNG, JPG o WEBP.'));
      const img = new Image(), u = URL.createObjectURL(archivo);
      img.onload = () => { const k = Math.min(1, max / Math.max(img.width, img.height)), c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(u);
        let d = c.toDataURL('image/webp', 0.86); if (!d.startsWith('data:image/webp')) d = c.toDataURL('image/png');
        if (d.length > 420000) d = c.toDataURL('image/jpeg', 0.8);
        if (d.length > 420000) return mal(new Error('La imagen es muy pesada. Pruebe con una más pequeña.')); ok(d); };
      img.onerror = () => { URL.revokeObjectURL(u); mal(new Error('No se pudo leer la imagen.')); }; img.src = u;
    });
  }
  function cargarXlsx() {
    if (window.XLSX) return Promise.resolve();
    return xlsxListo || (xlsxListo = new Promise((ok, mal) => { const s = document.createElement('script'); s.src = 'https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js'; s.onload = ok; s.onerror = () => { xlsxListo = null; mal(new Error('No se pudo cargar Excel. Revise la conexión.')); }; document.head.appendChild(s); }));
  }

  // R229 · temas, emojis y premios de todo tipo (archivo compartido con Sublichat HQ y la ficha del cliente)
  let temasListo = null;
  function cargarTemas() {
    if (window.SubliSorteoTemas) { window.SubliSorteoTemas.ponerCss(); return Promise.resolve(window.SubliSorteoTemas); }
    return temasListo || (temasListo = new Promise((ok, mal) => { const sc = document.createElement('script'); sc.src = '/sorteo-temas.js?v=r229'; sc.onload = () => { window.SubliSorteoTemas.ponerCss(); ok(window.SubliSorteoTemas); }; sc.onerror = () => { temasListo = null; mal(new Error('No se pudieron cargar los temas. Revise la conexión.')); }; document.head.appendChild(sc); }));
  }

  async function formSorteo(s) {
    const T = await cargarTemas().catch((e) => { toast(e.message); return null; }); if (!T) return;
    const hoy = hoyHN(), r = (s && s.reglas) || { compra: true, renovacion: true, combo: true, boletosPorCobro: 1, maxPorCliente: 10 };
    const conBoletos = !!(s && s.estado === 'activo' && s.totalBoletos);
    const aviso = !s ? 'Sublicuentas revisa las condiciones antes de publicarlo.'
      : ['aprobado', 'activo'].includes(s.estado) ? 'Título, emoji, tema y descripción se cambian al instante. Si cambia premio, fechas, reglas o condiciones, vuelve a revisión de Sublicuentas' + (s.estado === 'activo' ? ' y se oculta hasta que lo aprueben.' : '.') : '';
    modal(`<h3>${s ? '✏️ Editar sorteo' : '🎟️ Nuevo sorteo'}</h3><div class="az-sorteo-form"><div class="az-form">
      <label class="az-field"><span>Título</span><input id="sTit" maxlength="100" value="${esc(s ? s.titulo : '')}" placeholder="🎄 Gran sorteo navideño"></label>
      ${T.controlesHtml(s || {}, 'sx')}
      <div class="az-form-2"><label class="az-field"><span>Nombre del premio <small>(se arma solo si lo deja vacío)</small></span><input id="sPre" maxlength="100" value="${esc(s ? s.premio.nombre : '')}" placeholder="1 mes de Netflix VIP"></label><label class="az-field"><span>Detalle del premio</span><input id="sPreD" maxlength="300" value="${esc(s ? s.premio.descripcion || '' : '')}" placeholder="Perfil en TV o celular"></label></div>
      <div class="az-form-2"><label class="az-field"><span>Desde</span><input id="sIni" type="date" value="${esc(s ? s.fechaInicio : hoy)}"${conBoletos ? ' disabled' : ''}></label><label class="az-field"><span>Hasta</span><input id="sFin" type="date" value="${esc(s ? s.fechaFin : '')}"></label></div>
      <div class="az-field"><span>Dan boletos</span><div style="display:flex;gap:14px;flex-wrap:wrap"><label class="az-check"><input type="checkbox" id="sCom"${r.compra ? ' checked' : ''}${conBoletos ? ' disabled' : ''}> 🛍️ Compras nuevas</label><label class="az-check"><input type="checkbox" id="sRen"${r.renovacion ? ' checked' : ''}${conBoletos ? ' disabled' : ''}> 🔄 Renovaciones</label><label class="az-check"><input type="checkbox" id="sCmb"${r.combo ? ' checked' : ''}${conBoletos ? ' disabled' : ''}> 🎁 Combos</label></div></div>
      <div class="az-form-2" style="grid-template-columns:1fr 1fr 1fr"><label class="az-field"><span>Boletos por cobro</span><input id="sBpc" type="number" min="1" max="5" value="${r.boletosPorCobro}"${conBoletos ? ' disabled' : ''}></label><label class="az-field"><span>Máx. por cliente</span><input id="sMax" type="number" min="1" max="50" value="${r.maxPorCliente}"${conBoletos ? ' disabled' : ''}></label><label class="az-field"><span>Compra mínima</span><input id="sMin" inputmode="decimal" placeholder="0" value="${esc(r.montoMinimoCentavos ? String(r.montoMinimoCentavos / 100) : '')}"${conBoletos ? ' disabled' : ''}></label></div>
      ${conBoletos ? '<p class="az-nota" style="margin:0">Ya hay boletos: las reglas y la fecha de inicio quedan fijas para ser justos.</p>' : ''}
      <label class="az-field"><span>Descripción para sus clientes <small>(puede usar emojis 🎉)</small></span><textarea id="sDes" rows="2" maxlength="600">${esc(s ? s.descripcion : '')}</textarea></label>
      <label class="az-field"><span>Condiciones (las revisa Sublicuentas antes de publicar)</span><textarea id="sCon" rows="5" maxlength="2000" placeholder="Quién participa, cómo se ganan boletos, fechas, cómo se elige y entrega el premio, y qué pasa si el ganador no responde.">${esc(s ? s.condiciones : '')}</textarea></label>
      ${aviso ? `<p class="az-nota" style="margin:0">${esc(aviso)}</p>` : ''}
      <div class="az-acciones"><button class="az-btn" data-cerrar type="button">Cancelar</button><button class="az-btn az-btn-main" id="sOk" type="button">${s && ['aprobado', 'activo'].includes(s.estado) ? 'Guardar cambios' : 'Enviar a revisión'}</button></div></div>
      <aside class="az-sorteo-prev"><span class="az-kpi-l">Así lo ve su cliente</span><div id="sPrev"></div></aside></div>`, (m, cerrar) => {
      const v = (id) => m.querySelector('#' + id).value;
      let ctl = null;
      const datos = () => { const c = ctl.valores(); return { titulo: v('sTit'), descripcion: v('sDes'), tema: c.tema, emoji: c.emoji, premio: { ...c.premio, nombre: v('sPre'), descripcion: v('sPreD') }, fechaInicio: v('sIni'), fechaFin: v('sFin') }; };
      const prev = () => { if (ctl) m.querySelector('#sPrev').innerHTML = T.tarjetaHtml(datos(), { fecha }); };
      ctl = T.conectar(m.querySelector('.sst-ctl'), 'sx', prev);
      ['sTit', 'sDes', 'sPre', 'sPreD', 'sIni', 'sFin'].forEach((id) => m.querySelector('#' + id).addEventListener('input', prev));
      prev();
      m.querySelector('#sOk').addEventListener('click', (e) => enviar(e.currentTarget, async () => {
        const d = datos();
        const x = await api('guardar_sorteo', { id: s ? s.id : undefined, ...d,
          reglas: { compra: m.querySelector('#sCom').checked, renovacion: m.querySelector('#sRen').checked, combo: m.querySelector('#sCmb').checked, boletosPorCobro: v('sBpc'), maxPorCliente: v('sMax') }, montoMinimo: v('sMin').replace(/[L,\s]/gi, '') || undefined,
          condiciones: v('sCon') });
        toast(x.soloForma ? 'Cambios guardados.' : 'Enviado: Sublicuentas revisa las condiciones.'); cerrar(); VISTAS.sorteos();
      }));
    });
  }

  // Importar el Excel de Diana: el navegador solo lee las celdas; la vista previa y la importación las calcula el servidor.
  // R223 · Plantilla de Publinexthn (una hoja «Clientes»: Nombre cliente, Servicio de la lista, Precio, Correo, Clave cuenta, Fecha renovación,
  // Dispositivo). La clave va directo a la ficha del cliente. También acepta un libro con una hoja por plataforma.
  async function leerExcel(archivo) {
    await cargarXlsx();
    const wb = window.XLSX.read(await archivo.arrayBuffer(), { type: 'array', cellDates: true });
    const hojas = wb.SheetNames.slice(0, 40).map((n) => ({ nombre: String(n).slice(0, 60), filas: window.XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, raw: false, dateNF: 'yyyy-mm-dd', defval: '' }).map((f) => f.slice(0, 40).map((c) => String(c == null ? '' : c).slice(0, 300))).filter((f) => f.some((c) => String(c).trim())) })).filter((h) => h.filas.length);
    const plana = hojas.find((h) => { const k = (h.filas[0] || []).map((x) => String(x).toLowerCase().trim()); return k.includes('nombre cliente') && k.includes('servicio'); });
    return plana ? { filas: plana.filas.slice(0, 2001) } : { hojas: hojas.filter((h) => !/^instrucciones/i.test(h.nombre)) };
  }
  async function bloqueImportar(host) {
    const l = await api('listar_lotes');
    host.innerHTML = `<div class="az-card"><h2>Subir mis clientes desde Excel <small>vista previa antes de guardar</small></h2>
      <p class="az-nota" style="margin:0 0 10px">Descargue la plantilla, llene una fila por servicio (elija la plataforma de la lista) y súbala. Correo y clave van directo a la ficha de cada cliente. El mismo nombre en varias filas queda como un solo cliente con sus combos. No se importan teléfonos. Lo importado no crea cobros ni entra a cortes.</p>
      <div class="az-barra"><input type="file" id="iArch" accept=".xlsx,.xls,.csv"><button class="az-btn az-btn-chico" type="button" id="iPlant">Descargar plantilla</button></div>
      <div id="iPrev"></div>
      ${l.lotes.length ? `<h2 style="margin-top:14px">Importaciones</h2>${l.lotes.map((x) => `<div class="az-fila"><span>${fecha(x.creadoAt)} · ${x.resumen.clientesNuevos} nuevos, ${x.resumen.clientesExistentes} existentes, ${x.resumen.servicios} servicios${x.estado === 'revertido' ? ' · <span class="az-chip">Revertida</span>' : ''}</span>${x.estado === 'aplicado' ? `<button class="az-btn az-btn-chico" type="button" data-irev="${esc(x.loteId)}">Revertir</button>` : ''}</div>`).join('')}` : ''}</div>`;
    let filas = null, previa = null;
    host.querySelector('#iPlant').addEventListener('click', (e) => enviar(e.currentTarget, async () => {
      const r = await fetch(BASE + '/assets/alianza/Plantilla_Publinexthn.xlsx'); if (!r.ok) throw new Error('No se pudo descargar la plantilla.'); const bytes = new Uint8Array(await r.arrayBuffer());
      const tipo = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
      if (CFG.guardarArchivo) await CFG.guardarArchivo('Plantilla_Publinexthn.xlsx', bytes, tipo);
      else { const u = URL.createObjectURL(new Blob([bytes], { type: tipo })), a = document.createElement('a'); a.href = u; a.download = 'Plantilla_Publinexthn.xlsx'; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 4000); }
    }));
    host.querySelector('#iArch').addEventListener('change', async (e) => {
      const f = e.target.files && e.target.files[0]; if (!f) return;
      const box = host.querySelector('#iPrev'); box.innerHTML = '<p class="az-nota">Leyendo el archivo…</p>';
      try {
        filas = await leerExcel(f); previa = await api('importar_previa', filas);
        const errores = previa.avisos.filter((a) => a.nivel === 'error'), avisos = previa.avisos.filter((a) => a.nivel !== 'error');
        const donde = (a) => `${a.hoja ? esc(a.hoja) + ' · ' : ''}fila ${a.fila}`;
        box.innerHTML = `<div class="az-grid az-g3" style="margin:10px 0">${kpi('Clientes', String(previa.personas), previa.cruzados.length ? `${previa.cruzados.length} con 2 o más plataformas` : '')}${kpi('Servicios', String(previa.servicios), `${previa.conAcceso} con acceso para la ficha${previa.libres ? ` · ${previa.libres} cupos libres` : ''}`)}${kpi('Errores', String(previa.errores), previa.errores ? 'Corríjalos en el Excel y vuelva a subirlo' : 'Listo para importar', !!previa.errores)}</div>
          ${errores.length ? `<div class="az-aviso">${errores.slice(0, 20).map((a) => `${donde(a)}: ${esc(a.texto)}`).join('<br>')}</div>` : ''}
          ${avisos.length ? `<p class="az-nota">${avisos.slice(0, 12).map((a) => `${donde(a)}: ${esc(a.texto)}`).join('<br>')}${avisos.length > 12 ? `<br>… y ${avisos.length - 12} avisos más.` : ''}</p>` : ''}
          ${previa.cruzados.length ? `<p class="az-nota"><b>Clientes en varias plataformas:</b> ${previa.cruzados.slice(0, 15).map((x) => `${esc(x.nombre)} (${x.plataformas.map(esc).join(' + ')})`).join(' · ')}</p>` : ''}
          ${previa.muestra.length ? `<div class="az-scroll"><table class="az-tabla"><thead><tr><th>Cliente</th><th>Servicio</th><th class="num">Precio</th><th>Renovación</th><th>Acceso</th></tr></thead><tbody>${previa.muestra.map((x) => `<tr><td>${esc(x.cliente)}</td><td>${esc(x.servicio)}</td><td class="num">${esc(x.precio || '—')}</td><td>${x.vence ? fecha(x.vence) : '—'}</td><td>${x.conClave ? 'Correo y clave' : x.cuenta ? 'Solo correo' : '—'}</td></tr>`).join('')}</tbody></table></div>${previa.servicios > previa.muestra.length ? `<p class="az-nota">Se muestran ${previa.muestra.length} de ${previa.servicios}.</p>` : ''}` : ''}
          <div class="az-acciones"><button class="az-btn az-btn-main" type="button" id="iOk"${previa.listo ? '' : ' disabled'}>Importar ${previa.servicios} servicio(s)</button></div>`;
        const ok = box.querySelector('#iOk');
        ok.addEventListener('click', () => enviar(ok, async () => { const r = await api('importar_confirmar', { ...filas, loteId: previa.loteId }); toast(r.duplicado ? 'Ese archivo ya estaba importado.' : `Listo: ${r.clientesNuevos} clientes nuevos, ${r.servicios} servicios y ${r.fichas || 0} fichas.`); cacheClientes = null; bloqueImportar(host); }));
      } catch (err) { box.innerHTML = `<div class="az-aviso">${esc(err.message)}</div>`; }
    });
    host.querySelectorAll('[data-irev]').forEach((b) => b.addEventListener('click', () => enviar(b, async () => { const m = prompt('Motivo para revertir la importación:'); if (!m) return; const r = await api('importar_revertir', { loteId: b.dataset.irev, motivo: m }); toast(`Revertida: ${r.serviciosQuitados} servicios quitados.`); cacheClientes = null; bloqueImportar(host); })));
  }

  // ------------------------------------------------------------------ sesión
  async function salir(silencioso) {
    const s = leerSesion();
    if (s && !silencioso) { try { await fetch(BASE + '/api/alianza', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + s.token }, body: JSON.stringify({ accion: 'salir' }) }); } catch (_) {} }
    borrarSesion(); cacheClientes = null; memoria.clear(); // R231
    if (CFG.salir) { CFG.salir(); return; } // APK: vuelve a su propio login
    $('azApp').hidden = true; $('azLogin').hidden = false; $('azPass').value = '';
    cargarTurnstile();
  }

  const TS = { activo: false, widget: null, token: '', listo: null };
  function cargarTurnstile() {
    if (TS.listo) return TS.listo;
    TS.listo = (async () => {
      try { const r = await fetch(BASE + '/api/login', { method: 'GET', cache: 'no-store' }); const c = await r.json(); TS.activo = !!(c && c.activo && c.siteKey); TS.siteKey = TS.activo ? String(c.siteKey) : ''; } catch (_) { TS.activo = false; }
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
      const r = await fetch(BASE + '/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(TS.token ? { usuario, clave, turnstileToken: TS.token } : { usuario, clave }) });
      const j = await r.json().catch(() => ({}));
      if (j.token && !j.alianzaToken) { $('azErr').textContent = 'Este acceso es solo para la alianza. Entre por Sublichat.'; return; }
      if (!r.ok || !j.alianzaToken) { $('azErr').textContent = (r.status === 429 || r.status === 503 || r.status === 403 || r.status === 400) && j.error ? j.error : 'Usuario o clave incorrectos.'; return; }
      guardarSesion({ token: j.alianzaToken, venceAt: j.venceAt, usuario: j.usuario });
      iniciar();
    } catch (_) { $('azErr').textContent = 'Sin conexión. Intente de nuevo.'; }
    finally { btn.disabled = false; btn.textContent = 'Entrar'; $('azPass').value = ''; TS.token = ''; try { if (TS.widget != null && window.turnstile) window.turnstile.reset(TS.widget); } catch (_) {} }
  }

  function iniciar() {
    const s = leerSesion();
    if (!s && CFG.salir) { CFG.salir(); return; }
    if (!s) { $('azLogin').hidden = false; $('azApp').hidden = true; cargarTurnstile(); return; }
    $('azLogin').hidden = true; $('azApp').hidden = false;
    $('azQuien').textContent = 'Publinexthn';
    ir((location.hash || '').slice(1) || 'inicio');
    precargar(); // R231
    refrescarMarca(); // R232
  }

  // ------------------------------------------------------------------ R231 · efectos de mouse de la plantilla Eduna
  // Bola que sigue al mouse (crece sobre botones), tarjetas que se inclinan en 3D, portada con capas que se mueven con el
  // mouse y botones con flecha. Solo con mouse (PC); en el celular y la APK no se activan. Respeta «reducir movimiento».
  (function efectosMouse() {
    const fino = window.matchMedia && window.matchMedia('(hover: hover) and (pointer: fine)').matches;
    if (!fino || quieto) return;
    document.documentElement.classList.add('az-mouse');
    const bola = document.createElement('div'); bola.id = 'azCursor'; bola.setAttribute('aria-hidden', 'true'); document.body.appendChild(bola);
    const obj = { x: -100, y: -100 }, pos = { x: -100, y: -100 }; let vivo = false;
    document.addEventListener('mousemove', (e) => { obj.x = e.clientX; obj.y = e.clientY; if (!vivo) { vivo = true; pos.x = obj.x; pos.y = obj.y; bola.classList.add('on'); } }, { passive: true });
    document.addEventListener('mouseleave', () => { bola.classList.remove('on'); vivo = false; });
    const SOBRE = 'a, button, [data-sec], tr[data-id], tr[data-ped], select, label.az-check, .sst-pick button';
    document.addEventListener('mouseover', (e) => bola.classList.toggle('sobre', !!e.target.closest(SOBRE)), { passive: true });
    document.addEventListener('mousedown', () => bola.classList.add('clic')); document.addEventListener('mouseup', () => bola.classList.remove('clic'));
    (function mover() { pos.x += (obj.x - pos.x) * 0.2; pos.y += (obj.y - pos.y) * 0.2; bola.style.transform = `translate3d(${pos.x}px,${pos.y}px,0)`; requestAnimationFrame(mover); })();
    // Inclinación 3D (como .ed-hobble): ±8° según dónde esté el mouse
    let activa = null;
    document.addEventListener('mousemove', (e) => {
      const c = e.target.closest && e.target.closest('.az-tilt, .sst-card');
      if (activa && activa !== c) { activa.style.transform = ''; activa = null; }
      if (!c) return; activa = c;
      const r = c.getBoundingClientRect(), dx = (e.clientX - r.left) / r.width - 0.5, dy = (e.clientY - r.top) / r.height - 0.5;
      c.style.transform = `perspective(800px) rotateX(${(-dy * 8).toFixed(2)}deg) rotateY(${(dx * 8).toFixed(2)}deg) translateY(-4px)`;
    }, { passive: true });
    // Portada: las formas y el personaje se mueven con el mouse en capas (paralaje)
    document.addEventListener('mousemove', (e) => {
      const h = e.target.closest && e.target.closest('.az-hero, .az-login-hero'); if (!h) return;
      const r = h.getBoundingClientRect(), x = e.clientX - r.left - r.width / 2, y = e.clientY - r.top - r.height / 2;
      h.querySelectorAll('.az-dec').forEach((d, i) => { const k = (i % 3 + 1) / 70; d.style.translate = `${(x * k).toFixed(1)}px ${(y * k).toFixed(1)}px`; });
      const pj = h.querySelector('.az-hero-pj'); if (pj) pj.style.translate = `${(-x / 90).toFixed(1)}px ${(-y / 90).toFixed(1)}px`;
      const ci = h.querySelector('.az-hero-circ'); if (ci) ci.style.translate = `${(x / 120).toFixed(1)}px ${(y / 120).toFixed(1)}px`;
    }, { passive: true });
  })();

  document.addEventListener('click', (e) => { const b = e.target.closest('[data-sec]'); if (b) ir(b.dataset.sec); });
  $('azEntrar').addEventListener('click', entrar);
  $('azPass').addEventListener('keydown', (e) => { if (e.key === 'Enter') entrar(); });
  // R235 · Ver la clave antes de entrar (en el celular el teclado o el autocompletado a veces cambian lo escrito)
  if ($('azVerClave')) $('azVerClave').addEventListener('click', () => { const v = $('azPass').type === 'password'; $('azPass').type = v ? 'text' : 'password'; $('azVerClave').setAttribute('aria-pressed', String(v)); if (!$('azVerClave').querySelector('svg')) $('azVerClave').textContent = v ? '🙈' : '👁'; $('azVerClave').setAttribute('aria-label', v ? 'Ocultar clave' : 'Ver clave'); });
  $('azUser').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('azPass').focus(); });
  $('azSalir').addEventListener('click', () => salir(false));
  if ($('azSalirMovil')) $('azSalirMovil').addEventListener('click', () => salir(false)); // en el celular no hay barra lateral
  iniciar();
})();
