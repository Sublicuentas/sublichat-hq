/* ui-eduna.js · R227 — Tema Eduna de Sublichat Web (solo piel visual; no toca datos, rutas ni permisos).
   · Portada de Inicio estilo Eduna: etiqueta roja, fondo pastel liso con ola blanca, formas decorativas y Sublirobot.
   · Tarjetas que aparecen al bajar (solo la primera vez que se ven o al cambiar de pantalla: no parpadean al refrescar).
   Si <html> no tiene la clase «tema-eduna» no hace nada. Respeta «reducir movimiento» del sistema. */
(function () {
  'use strict';
  if (window.SublichatEduna) return;
  var D = document, H = D.documentElement;
  var activo = function () { return H.classList.contains('tema-eduna'); };
  var quieto = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var NS = 'http://www.w3.org/2000/svg';

  function svg(html, cls, estilo) {
    var s = D.createElementNS(NS, 'svg'); s.setAttribute('class', 'edu-deco ' + cls); s.setAttribute('aria-hidden', 'true');
    s.setAttribute('viewBox', html[0]); s.innerHTML = html[1];
    // R235 · Tamaño propio: si el CSS del tema aún no cargó (celular), la figura no se estira a todo el ancho.
    var vb = html[0].split(' '); if (cls.indexOf('edu-ola') < 0) { s.setAttribute('width', vb[2]); s.setAttribute('height', vb[3]); } if (estilo) s.setAttribute('style', estilo); return s;
  }
  function div(cls, estilo) { var d = D.createElement('div'); d.className = 'edu-deco ' + cls; d.setAttribute('aria-hidden', 'true'); if (estilo) d.setAttribute('style', estilo); return d; }
  var CRUCES = ['0 0 70 80', ['M14 8v14M7 15h14', 'M46 2v14M39 9h14', 'M34 30v14M27 37h14', 'M58 34v14M51 41h14', 'M10 46v14M3 53h14', 'M40 62v14M33 69h14']
    .map(function (d) { return '<path d="' + d + '" stroke="#F7941D" stroke-width="4" stroke-linecap="round"/>'; }).join('')];
  var GARABATO = ['0 0 44 34', '<path d="M3 10c4-8 10-8 9 1s6 12 10 3 10-9 10 1 6 11 9 4" fill="none" stroke="#0E1B2B" stroke-width="2.6" stroke-linecap="round"/>'];
  var OLA = ['0 0 1440 70', '<path d="M0 44 C 240 6 520 8 760 40 S 1200 82 1440 22 V70 H0Z"/>'];

  // Formas de cualquier portada (Inicio y portal de la alianza las usan igual).
  function decorar(host, opciones) {
    if (!host || host.querySelector(':scope > .edu-ola')) return;
    var o = opciones || {};
    host.classList.add('edu-hero');
    var ola = svg(OLA, 'edu-ola'); ola.setAttribute('preserveAspectRatio', 'none'); host.appendChild(ola);
    host.appendChild(div('edu-puntos', 'left:46%;top:18px'));
    host.appendChild(div('edu-circulo', 'right:' + (o.robot ? '400px' : '160px') + ';bottom:54px'));
    host.appendChild(svg(CRUCES, 'edu-cruces', 'left:58%;bottom:26px'));
    host.appendChild(svg(GARABATO, 'edu-garabato', 'right:' + (o.robot ? '330px' : '90px') + ';top:24px'));
    host.appendChild(div('edu-aro', 'right:' + (o.robot ? '300px' : '40px') + ';top:56px'));
    if (o.robot) {
      host.appendChild(div('edu-robot-circ'));
      var img = D.createElement('img'); img.className = 'edu-robot'; img.alt = ''; img.setAttribute('aria-hidden', 'true'); img.decoding = 'async'; img.src = o.robot;
      img.onerror = function () { img.remove(); }; host.appendChild(img);
    }
    if (o.etiqueta) {
      var txt = host.querySelector(':scope > div:not(.edu-deco)') || host;
      if (!txt.querySelector('.edu-etiqueta')) { var e = D.createElement('span'); e.className = 'edu-etiqueta'; e.textContent = o.etiqueta; txt.insertBefore(e, txt.firstChild); }
      txt.classList.add('edu-hero-txt');
    }
  }

  // ---------- Aparecer al bajar ----------
  var vistos = typeof WeakSet === 'function' ? new WeakSet() : null, ultimaNav = Date.now();
  var TARJETAS = '.v2-card,.v2k,.rbac-card,.fz-card,.card,.focus-action-card,.home-mini-card,.priority-row,.chart-box,.docs-panel,.al-kpi';
  var io = !quieto && 'IntersectionObserver' in window ? new IntersectionObserver(function (es) {
    es.forEach(function (e) { if (e.isIntersecting) { e.target.classList.add('edu-in'); io.unobserve(e.target); } });
  }, { rootMargin: '0px 0px -6% 0px', threshold: 0.06 }) : null;
  function revelar(raiz) {
    if (!io || !vistos) return;
    var reciente = Date.now() - ultimaNav < 900, alto = window.innerHeight || 800, n = 0;
    (raiz.querySelectorAll ? raiz.querySelectorAll(TARJETAS) : []).forEach(function (el) {
      if (vistos.has(el)) return; vistos.add(el);
      if (el.closest('.edu-hero') || el.closest('[role="dialog"]')) return;
      var r = el.getBoundingClientRect(); if (!r.width && !r.height) return;
      var abajo = r.top > alto * 0.92;
      if (!reciente && !abajo) return; // ya estaba a la vista y la pantalla solo se refrescó: no parpadea
      el.classList.add('edu-rv'); if (!abajo) el.style.transitionDelay = Math.min(n++ * 70, 420) + 'ms';
      io.observe(el);
      setTimeout(function () { el.classList.add('edu-in'); }, 2600); // seguridad: nunca se queda escondida
    });
  }

  var pendiente = false;
  function revisar() {
    pendiente = false;
    if (!activo()) return;
    var cab = D.querySelector('#screen-inicio .v2-cab, .v2-inicio .v2-cab');
    if (!cab) { var hs = D.querySelectorAll('.v2-cab'); for (var i = 0; i < hs.length; i++) { var h2 = hs[i].querySelector('h2'); if (h2 && /Panel general/i.test(h2.textContent)) { cab = hs[i]; break; } } }
    if (cab) decorar(cab, { etiqueta: 'Bienvenido a Sublichat', robot: '/assets/sublirobot-actualizado-transparente.png?v=20260830-3' });
    // Entrada (login): formas alrededor del texto.
    var esc = D.querySelector('#login .lic-web-login-scene');
    if (esc && !esc.querySelector('.edu-deco')) {
      esc.appendChild(div('edu-puntos', 'left:46%;top:56px'));
      esc.appendChild(div('edu-aro', 'right:28%;bottom:34%'));
      esc.appendChild(svg(CRUCES, 'edu-cruces', 'left:9%;bottom:15%'));
      esc.appendChild(svg(GARABATO, 'edu-garabato', 'right:12%;top:20%'));
      esc.appendChild(div('edu-circulo', 'left:52%;bottom:24%'));
    }
    // Fondo de todas las pantallas internas: formas suaves en las esquinas, detrás de las tarjetas.
    if (D.body.classList.contains('ready') && !D.querySelector('body > .edu-fondo')) {
      var f = D.createElement('div'); f.className = 'edu-fondo'; f.setAttribute('aria-hidden', 'true');
      f.appendChild(div('edu-puntos', 'right:2%;top:190px'));
      f.appendChild(div('edu-aro', 'left:-22px;bottom:14%'));
      f.appendChild(svg(CRUCES, 'edu-cruces', 'right:1.5%;bottom:8%'));
      f.appendChild(div('edu-circulo', 'left:1.2%;top:42%'));
      D.body.insertBefore(f, D.body.firstChild);
    }
    revelar(D.body);
  }
  function pedir() { if (!pendiente) { pendiente = true; (window.requestAnimationFrame || setTimeout)(revisar); } }

  function iniciar() {
    if (!quieto) H.classList.add('edu-anim');
    D.addEventListener('click', function (e) { if (e.target.closest && e.target.closest('[data-s],.v2-tab,.fz-tab,[data-fz-tab],[data-al-sub],[data-rtab]')) ultimaNav = Date.now(); }, true);
    new MutationObserver(pedir).observe(D.body, { childList: true, subtree: true });
    new MutationObserver(pedir).observe(H, { attributes: true, attributeFilter: ['class'] });
    revisar();
  }
  // ---------- R232 · Efectos de mouse de la plantilla (igual que el portal de Publinexthn) ----------
  // Bola pequeña que sigue al mouse, tarjetas que se inclinan en 3D y portada en capas. Solo con tema Eduna y con mouse.
  function efectosMouse() {
    var fino = window.matchMedia && window.matchMedia('(hover: hover) and (pointer: fine)').matches;
    if (!fino || quieto) return;
    var bola = D.createElement('div'); bola.id = 'eduCursor'; bola.setAttribute('aria-hidden', 'true'); D.body.appendChild(bola);
    var obj = { x: -100, y: -100 }, pos = { x: -100, y: -100 }, vivo = false;
    D.addEventListener('mousemove', function (e) { obj.x = e.clientX; obj.y = e.clientY; if (!vivo) { vivo = true; pos.x = obj.x; pos.y = obj.y; } bola.classList.toggle('on', activo()); }, { passive: true });
    D.addEventListener('mouseleave', function () { bola.classList.remove('on'); vivo = false; });
    var SOBRE = 'a,button,[role="button"],select,summary,label,[data-s],.v2-tab,.fz-tab';
    D.addEventListener('mouseover', function (e) { bola.classList.toggle('sobre', !!(e.target.closest && e.target.closest(SOBRE))); }, { passive: true });
    D.addEventListener('mousedown', function () { bola.classList.add('clic'); }); D.addEventListener('mouseup', function () { bola.classList.remove('clic'); });
    (function mover() { pos.x += (obj.x - pos.x) * 0.2; pos.y += (obj.y - pos.y) * 0.2; bola.style.transform = 'translate3d(' + pos.x + 'px,' + pos.y + 'px,0)'; requestAnimationFrame(mover); })();
    var TILT = '.v2k,.al-kpi,.home-mini-card,.focus-action-card', activa = null;
    D.addEventListener('mousemove', function (e) {
      if (!activo()) return;
      var c = e.target.closest && e.target.closest(TILT);
      if (activa && activa !== c) { activa.style.transform = ''; activa = null; }
      if (!c) return; activa = c; c.classList.add('edu-tilt');
      var r = c.getBoundingClientRect(), dx = (e.clientX - r.left) / r.width - 0.5, dy = (e.clientY - r.top) / r.height - 0.5;
      c.style.transform = 'perspective(800px) rotateX(' + (-dy * 7).toFixed(2) + 'deg) rotateY(' + (dx * 7).toFixed(2) + 'deg) translateY(-3px)';
    }, { passive: true });
    D.addEventListener('mousemove', function (e) {
      if (!activo()) return;
      var h = e.target.closest && e.target.closest('.edu-hero, .lic-web-login-scene'); if (!h) return;
      var r = h.getBoundingClientRect(), x = e.clientX - r.left - r.width / 2, y = e.clientY - r.top - r.height / 2;
      h.querySelectorAll('.edu-deco').forEach(function (d, i) { var k = (i % 3 + 1) / 70; d.style.translate = (x * k).toFixed(1) + 'px ' + (y * k).toFixed(1) + 'px'; });
    }, { passive: true });
  }
  window.SublichatEduna = { decorar: decorar, revisar: pedir };
  if (D.readyState === 'loading') D.addEventListener('DOMContentLoaded', efectosMouse); else efectosMouse();
  if (D.readyState === 'loading') D.addEventListener('DOMContentLoaded', iniciar); else iniciar();
})();
