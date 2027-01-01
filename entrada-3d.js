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
  // R291c · Variantes por tema (p. ej. día / noche): data-dia-pantalla gana sobre data-pantalla si la entrada tiene data-e3-tema="dia".
  function tomar(el, k) { var r = el.closest && el.closest('.e3'), t = r && r.getAttribute('data-e3-tema'); var v = t ? el.getAttribute(k.replace(/^data-/, 'data-' + t + '-')) : null; return v != null ? v : el.getAttribute(k); }
  function num(el, k, d) { var v = parseFloat(tomar(el, k)); return isNaN(v) ? d : v; }
  function frac(el, k) { return String(tomar(el, k) || '0 0 1 1').split(/[\s,]+/).map(Number); }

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
    var tjCel = cel && cel.querySelector('.e3-tarjeta'), sobreCel = cel && cel.querySelector('.e3-sobre');
    var atras = null;
    // R291b · Celular: la escena se achica lo necesario para que la pantalla/ventanilla (y lo que va arriba,
    // data-cima) quede completa ARRIBA de la tarjeta del formulario. Nada queda tapado.
    function fondoCel(img, W, H, f) {
      var iw = num(cel, 'data-iw', 900), ih = num(cel, 'data-ih', 1600);
      var cima = num(cel, 'data-cima', Math.max(0, f[1] - 0.05));
      var tope = tjCel ? tjCel.offsetTop : H;
      var sob = sobreCel ? sobreCel.offsetHeight * 0.9 : 0, sup = 8, justo = false;
      var sCover = Math.max(W / iw, H / ih), sMin = sCover * 0.5;
      var ajuste = function (sb) { return (tope - sb - 10 - sup) / ((f[3] - cima) * ih); };
      var s = sCover, w = iw * s, h = ih * s, libre = tope - sob - 10;
      var oy = Math.min(0, Math.max(H - h, Math.min(H / 2 - h / 2, libre - f[3] * h)));
      if (oy + f[3] * h > libre + 1) { // con la escena a pantalla completa no cabe: se achica y se alinea arriba
        s = Math.min(sCover, ajuste(sob));
        if (s < sMin * 1.15) { justo = true; sob = 0; s = Math.max(sMin, Math.min(sCover, ajuste(0))); }
        w = iw * s; h = ih * s; oy = sup - cima * h;
      }
      var ox = W / 2 - (f[0] + f[2]) / 2 * w; if (w >= W) ox = Math.min(0, Math.max(W - w, ox));
      img.style.width = w + 'px'; img.style.height = h + 'px'; img.style.left = ox + 'px'; img.style.top = oy + 'px';
      // Detrás, la misma escena a pantalla completa y oscurecida, para que no queden bordes vacíos al achicar.
      if (!atras) { atras = img.cloneNode(false); atras.className = 'e3-fondo e3-fondo-atras'; atras.removeAttribute('fetchpriority'); img.parentNode.insertBefore(atras, img); }
      if (atras.getAttribute('src') !== img.getAttribute('src')) atras.setAttribute('src', img.getAttribute('src'));
      var ac = colocarFondo(atras, W, H, iw, ih, 1, (f[0] + f[2]) / 2, 0.5); void ac;
      atras.style.display = s < sCover - 1e-6 ? '' : 'none';
      return { g: { ox: ox, oy: oy, w: w, h: h }, justo: justo };
    }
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
      var img = caja.querySelector('.e3-fondo:not(.e3-fondo-atras)'); if (!img) return;
      var src = tomar(caja, 'data-src'); if (src && img.getAttribute('src') !== src) img.setAttribute('src', src);
      var f = frac(caja, 'data-pantalla'); // x1 y1 x2 y2 (fracciones de la imagen)
      var g, justo = false;
      if (movil) { var rc = fondoCel(img, W, H, f); g = rc.g; justo = rc.justo; }
      else g = colocarFondo(img, W, H, num(caja, 'data-iw', 1920), num(caja, 'data-ih', 1080), num(caja, 'data-zoom', 1), num(caja, 'data-cx', 0.5), num(caja, 'data-cy', 0.5));
      var r = { x: g.ox + f[0] * g.w, y: g.oy + f[1] * g.h, w: (f[2] - f[0]) * g.w, h: (f[3] - f[1]) * g.h };
      if (!movil && capa) {
        var k = r.w / num(capa, 'data-sw', 494);
        capa.style.transform = 'translate(' + (r.x - num(capa, 'data-sx', 392) * k) + 'px,' + (r.y - num(capa, 'data-sy', 197) * k) + 'px) scale(' + k + ')';
      }
      if (movil && marca) {
        marca.style.left = r.x + 'px'; marca.style.top = r.y + 'px'; marca.style.width = r.w + 'px'; marca.style.height = r.h + 'px';
        marca.style.setProperty('--e3-mk', Math.max(0.5, Math.min(1.08, r.w / 250)).toFixed(3)); // el título crece o se achica con la pantalla
        root.toggleAttribute('data-e3-justo', justo);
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
    if (window.ResizeObserver) { var ro = new ResizeObserver(pedir); ro.observe(root); if (tjCel) ro.observe(tjCel); } // la tarjeta crece si aparece la verificación
    if (window.MutationObserver) new MutationObserver(pedir).observe(root, { attributes: true, attributeFilter: ['class', 'style', 'data-e3-tema'] });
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
