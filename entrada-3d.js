/* R291 · Entrada 3D 2027 (Sublichat, Panel de Socios, portal Publinexthn y APK).
   Un solo motor para las tres escenas. No toca el login: solo acomoda la escena.
   · La imagen de fondo cubre la pantalla (como «cover»), con acercamiento opcional hacia un punto.
   · PC: la capa .e3-capa está dibujada a 1280×720; se escala y se mueve para que su «pantalla»
     (data-sx, data-sy, data-sw) caiga exacto sobre la pantalla/ventanilla/tele de la imagen.
   · Celular: .e3-marca se coloca sobre la pantalla de la imagen; los campos van en .e3-tarjeta, abajo.
   · Los mismos nodos (.e3-cab y .e3-campos) se mueven entre PC y celular: no hay campos duplicados,
     así que los ids del login (usuario, clave, botón) siguen siendo únicos. */
(function () {
  'use strict';
  function num(el, k, d) { var v = parseFloat(el.getAttribute(k)); return isNaN(v) ? d : v; }
  function frac(el, k) { return String(el.getAttribute(k) || '0 0 1 1').split(/[\s,]+/).map(Number); }

  function colocarFondo(img, W, H, iw, ih, zoom, cx, cy) {
    var s = Math.max(W / iw, H / ih) * zoom, w = iw * s, h = ih * s;
    var ox = W / 2 - cx * w, oy = H / 2 - cy * h;
    ox = Math.min(0, Math.max(W - w, ox)); oy = Math.min(0, Math.max(H - h, oy));
    img.style.width = w + 'px'; img.style.height = h + 'px'; img.style.left = ox + 'px'; img.style.top = oy + 'px';
    return { ox: ox, oy: oy, w: w, h: h };
  }

  function montar(root) {
    if (!root || root.__e3) return; root.__e3 = true;
    var pc = root.querySelector('.e3-pc'), cel = root.querySelector('.e3-cel');
    var cab = root.querySelector('.e3-cab'), campos = root.querySelector('.e3-campos');
    var capa = pc && pc.querySelector('.e3-capa'), pantPc = pc && pc.querySelector('.e3-pantalla');
    var marca = cel && cel.querySelector('.e3-marca'), tarjeta = cel && cel.querySelector('.e3-tarjeta-form');
    var modo = '';
    function layout() {
      var W = root.clientWidth || window.innerWidth, H = root.clientHeight || window.innerHeight;
      if (!W || !H) return;
      var movil = W < 760 || W / H < 0.9;
      var nuevo = movil ? 'cel' : 'pc';
      if (nuevo !== modo) {
        modo = nuevo; root.setAttribute('data-e3-modo', modo);
        if (movil) { if (marca && cab) marca.appendChild(cab); if (tarjeta && campos) tarjeta.appendChild(campos); }
        else { if (pantPc && cab) pantPc.appendChild(cab); if (pantPc && campos) pantPc.appendChild(campos); }
      }
      var caja = movil ? cel : pc; if (!caja) return;
      var img = caja.querySelector('.e3-fondo'); if (!img) return;
      var g = colocarFondo(img, W, H, num(caja, 'data-iw', 1920), num(caja, 'data-ih', 1080), num(caja, 'data-zoom', 1), num(caja, 'data-cx', 0.5), num(caja, 'data-cy', 0.5));
      var f = frac(caja, 'data-pantalla'); // x1 y1 x2 y2 (fracciones de la imagen)
      var r = { x: g.ox + f[0] * g.w, y: g.oy + f[1] * g.h, w: (f[2] - f[0]) * g.w, h: (f[3] - f[1]) * g.h };
      if (!movil && capa) {
        var k = r.w / num(capa, 'data-sw', 494);
        capa.style.transform = 'translate(' + (r.x - num(capa, 'data-sx', 392) * k) + 'px,' + (r.y - num(capa, 'data-sy', 197) * k) + 'px) scale(' + k + ')';
      }
      if (movil && marca) {
        marca.style.left = r.x + 'px'; marca.style.top = r.y + 'px'; marca.style.width = r.w + 'px'; marca.style.height = r.h + 'px';
        // Pantallas bajitas: si la tarjeta (con sus objetos) invade la pantalla, el título sube y los objetos se esconden.
        var tj = cel.querySelector('.e3-tarjeta'), sobre = cel.querySelector('.e3-sobre');
        if (tj) {
          var arriba = tj.getBoundingClientRect().top - root.getBoundingClientRect().top - (sobre ? sobre.offsetHeight * 0.85 : 0);
          var justo = arriba < r.y + r.h - 4;
          root.toggleAttribute('data-e3-justo', justo);
          if (justo) marca.style.height = Math.max(120, tj.getBoundingClientRect().top - root.getBoundingClientRect().top - r.y - 10) + 'px';
        }
      }
      caja.querySelectorAll('[data-e3-ancla]').forEach(function (el) {
        var a = frac(el, 'data-e3-ancla');
        el.style.left = (g.ox + a[0] * g.w) + 'px'; el.style.top = (g.oy + a[1] * g.h) + 'px';
        el.style.width = ((a[2] - a[0]) * g.w) + 'px'; el.style.height = ((a[3] - a[1]) * g.h) + 'px';
      });
    }
    var pend = 0; function pedir() { if (pend) return; pend = requestAnimationFrame(function () { pend = 0; layout(); }); }
    window.addEventListener('resize', pedir, { passive: true });
    window.addEventListener('orientationchange', pedir, { passive: true });
    if (window.ResizeObserver) new ResizeObserver(pedir).observe(root);
    if (window.MutationObserver) new MutationObserver(pedir).observe(root, { attributes: true, attributeFilter: ['class', 'style'] });
    // Profundidad con el mouse (solo PC y si la persona no pidió menos movimiento)
    var quieto = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!quieto) root.addEventListener('mousemove', function (e) {
      if (modo !== 'pc') return;
      var x = (e.clientX / (root.clientWidth || 1) - 0.5) * 2, y = (e.clientY / (root.clientHeight || 1) - 0.5) * 2;
      root.style.setProperty('--e3x', (x * -10).toFixed(1) + 'px'); root.style.setProperty('--e3y', (y * -5).toFixed(1) + 'px');
    }, { passive: true });
    layout();
    window.addEventListener('load', layout);
  }
  function iniciar() { document.querySelectorAll('.e3').forEach(montar); }
  window.Entrada3D = { montar: montar, iniciar: iniciar };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', iniciar, { once: true }); else iniciar();
})();
