/* R243 · Publinexthn con el estilo Valkivid: menú lateral por grupos que se despliegan, ☰ en celular (el menú
   entra de lado), interruptor DÍA / NOCHE que se recuerda, «PUBLINEXTHN» sobre el título, rayas rojas y
   transición al entrar a cada sección. No cambia datos ni llamadas: los botones usan el mismo data-sec del portal. */
(function () {
  'use strict';
  var D = document, H = D.documentElement;
  H.classList.add('az-valki');
  var LLAVE = 'publinexthn-tema';
  function leerTema() { try { return localStorage.getItem(LLAVE) || 'dia'; } catch (_) { return 'dia'; } }
  function ponerTema(t, suave) {
    if (suave) { H.classList.add('vk-cambiando'); clearTimeout(ponerTema._t); ponerTema._t = setTimeout(function () { H.classList.remove('vk-cambiando'); }, 600); }
    H.classList.toggle('az-noche', t === 'noche');
    try { localStorage.setItem(LLAVE, t); } catch (_) {}
    D.querySelectorAll('.vk-tema input').forEach(function (i) { i.checked = t === 'noche'; });
    var m = D.querySelector('meta[name="theme-color"]'); if (m) m.setAttribute('content', t === 'noche' ? '#101823' : '#ffffff');
  }
  ponerTema(leerTema(), false);

  var SOL = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>';
  var LUNA = '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg>';
  var FLECHA = '<svg class="vk-flecha" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="2"><path d="M2 4l4 4 4-4"/></svg>';
  function interruptor() {
    var l = D.createElement('label'); l.className = 'vk-tema';
    l.innerHTML = '<b>Día</b><input type="checkbox" aria-label="Modo noche"' + (H.classList.contains('az-noche') ? ' checked' : '') + '><span class="vk-sw" aria-hidden="true"><i class="vk-sol">' + SOL + '</i><i class="vk-luna">' + LUNA + '</i></span><b>Noche</b>';
    l.querySelector('input').addEventListener('change', function (e) { ponerTema(e.target.checked ? 'noche' : 'dia', true); });
    return l;
  }

  // Mismo orden de secciones que pidió Sublicuentas; agrupadas para que el menú no sea una lista larga.
  var GRUPOS = [
    { sec: 'inicio' },
    { titulo: 'Ventas', icono: 'pedidos', items: ['clientes', 'cuentas', 'pedidos', 'renovaciones', 'combos'] }, // R263 · Mis cuentas
    { titulo: 'Dinero', icono: 'finanzas', items: ['finanzas', 'ganancias', 'cortes', 'reportes'] },
    { sec: 'sorteos' },
    { sec: 'negocio' },
  ];
  var DENTRO = { mejores: 'finanzas', entregas: 'pedidos', analitica: 'finanzas' };
  var abiertos = {};

  function original(sec) { return D.querySelector('#azNav [data-sec="' + sec + '"]'); }
  function itemHtml(sec, enGrupo) {
    var b = original(sec); if (!b) return '';
    var svg = b.querySelector('svg, i'); var txt = (b.textContent || '').trim();
    return '<button type="button" class="vk-item" data-sec="' + sec + '"' + (b.getAttribute('aria-current') === 'page' ? ' aria-current="page"' : '') + '>' + (enGrupo ? '' : (svg ? svg.outerHTML : '')) + '<span>' + txt + '</span></button>';
  }
  function pintarNav() {
    var nav = D.getElementById('azNav'); if (!nav || !nav.querySelector('[data-sec]')) return;
    var vk = D.getElementById('vkNav');
    if (!vk) { vk = D.createElement('nav'); vk.id = 'vkNav'; vk.className = 'vk-nav'; vk.setAttribute('aria-label', 'Secciones'); nav.insertAdjacentElement('afterend', vk); }
    var actual = (nav.querySelector('[aria-current="page"]') || {}).dataset || {}; actual = actual.sec || '';
    var html = '';
    GRUPOS.forEach(function (g, gi) {
      if (g.sec) { html += itemHtml(g.sec, false); return; }
      var activo = g.items.indexOf(actual) >= 0 || g.items.indexOf(DENTRO[actual]) >= 0;
      if (abiertos[gi] == null) abiertos[gi] = true; // abiertos de entrada; se recuerda lo que cierre
      if (activo) abiertos[gi] = true;
      var ic = original(g.items[0]); var svg = ic ? ic.querySelector('svg, i') : null;
      html += '<div class="vk-grupo' + (abiertos[gi] ? ' abierto' : '') + (activo ? ' activo' : '') + '" data-g="' + gi + '"><button type="button" class="vk-grupo-btn" aria-expanded="' + !!abiertos[gi] + '">' + (svg ? svg.outerHTML : '') + '<span>' + g.titulo + '</span>' + FLECHA + '</button><div class="vk-sub">' + g.items.map(function (s) { return itemHtml(s, true); }).join('') + '</div></div>';
    });
    vk.innerHTML = html;
    vk.querySelectorAll('.vk-grupo-btn').forEach(function (b) {
      b.addEventListener('click', function () { var g = b.parentNode, i = g.dataset.g; abiertos[i] = !g.classList.contains('abierto'); g.classList.toggle('abierto', abiertos[i]); b.setAttribute('aria-expanded', String(abiertos[i])); });
    });
    vk.querySelectorAll('.vk-item').forEach(function (b) { b.addEventListener('click', cerrarMenu); });
  }

  // ☰ y menú lateral en celular
  function abrirMenu() { H.classList.add('vk-menu'); var b = D.querySelector('.vk-hamb'); if (b) b.setAttribute('aria-expanded', 'true'); }
  function cerrarMenu() { H.classList.remove('vk-menu'); var b = D.querySelector('.vk-hamb'); if (b) b.setAttribute('aria-expanded', 'false'); }
  D.addEventListener('keydown', function (e) { if (e.key === 'Escape') cerrarMenu(); });

  function montar() {
    var app = D.getElementById('azApp'), side = app && app.querySelector('.az-side'), main = app && app.querySelector('.az-main');
    if (side && !side.querySelector('.vk-tema')) { var sal = side.querySelector('.az-salir'); side.insertBefore(interruptor(), sal || null); }
    if (main && !D.querySelector('.vk-mhead')) {
      var cab = D.createElement('div'); cab.className = 'vk-mhead';
      var logo = (side && side.querySelector('.az-side-logo')) ? side.querySelector('.az-side-logo').getAttribute('src') : '/assets/alianza/publinexthn-logo.jpg';
      cab.innerHTML = '<img src="' + logo + '" alt="Publinexthn">';
      cab.appendChild(interruptor());
      var hb = D.createElement('button'); hb.type = 'button'; hb.className = 'vk-hamb'; hb.setAttribute('aria-label', 'Menú'); hb.setAttribute('aria-expanded', 'false'); hb.innerHTML = '<i></i><i></i><i></i>';
      hb.addEventListener('click', function () { H.classList.contains('vk-menu') ? cerrarMenu() : abrirMenu(); });
      cab.appendChild(hb); main.insertBefore(cab, main.firstChild);
      var velo = D.createElement('div'); velo.className = 'vk-velo'; velo.addEventListener('click', cerrarMenu); app.appendChild(velo);
    }
    // título: «PUBLINEXTHN» arriba, punto rojo y rayas
    var top = app && app.querySelector('.az-top'), h1 = D.getElementById('azTitulo');
    if (top && h1 && !top.querySelector('.vk-titulo')) {
      var w = D.createElement('div'); w.className = 'vk-titulo'; w.innerHTML = '<span class="vk-kicker">Publinexthn</span>';
      h1.parentNode.insertBefore(w, h1); w.appendChild(h1);
      var r = D.createElement('span'); r.className = 'vk-rayas'; r.setAttribute('aria-hidden', 'true'); top.appendChild(r);
    }
    var lg = D.getElementById('azLogin');
    if (lg && !lg.querySelector('.vk-tema')) lg.appendChild(interruptor());
  }

  // transiciones: cada vez que cambia la sección, lo de adentro entra escalonado
  var ultimo = '';
  function animarVista() {
    var v = D.getElementById('azVista'); if (!v) return;
    var t = (D.getElementById('azTitulo') || {}).textContent || '';
    var hijos = v.children; if (!hijos.length || v.querySelector('.az-esq')) return;
    if (t === ultimo && v.classList.contains('vk-entra')) return;
    ultimo = t;
    for (var i = 0; i < hijos.length && i < 14; i++) hijos[i].style.setProperty('--vk-i', i);
    v.classList.remove('vk-entra'); void v.offsetWidth; v.classList.add('vk-entra');
    var h1 = D.getElementById('azTitulo'); if (h1) { h1.classList.remove('vk-titulo-anim'); void h1.offsetWidth; h1.classList.add('vk-titulo-anim'); }
  }

  function iniciar() {
    montar(); pintarNav();
    var nav = D.getElementById('azNav'); if (nav) new MutationObserver(pintarNav).observe(nav, { childList: true, subtree: true, attributes: true, attributeFilter: ['aria-current'] });
    var v = D.getElementById('azVista'); if (v) new MutationObserver(function () { requestAnimationFrame(animarVista); }).observe(v, { childList: true });
    var ttl = D.getElementById('azTitulo'); if (ttl) new MutationObserver(function () { ultimo = ''; }).observe(ttl, { childList: true, characterData: true, subtree: true });
    window.addEventListener('resize', function () { if (window.innerWidth > 820) cerrarMenu(); });
  }
  if (D.readyState === 'loading') D.addEventListener('DOMContentLoaded', iniciar); else iniciar();
})();
