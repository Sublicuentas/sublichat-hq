/* R265 · Motivos navideños en el enlace de TODOS los clientes (Sublicuentas, vendedores y Publinexthn).
   Activo hasta el 31 de diciembre de 2026 (hora de Honduras). ?navidad=1 lo fuerza para probar; ?navidad=0 lo apaga. */
(function () {
  'use strict';
  var q = location.search;
  if (/[?&]navidad=0\b/.test(q)) return;
  var hoyHN = new Date(Date.now() - 6 * 3600 * 1000).toISOString().slice(0, 10); // Honduras: UTC-6, sin horario de verano
  if (!/[?&]navidad=1\b/.test(q) && !(hoyHN >= '2026-12-01' && hoyHN <= '2026-12-31')) return;
  var D = document, R = '#d71920', V = '#1a7f3c', O = '#e0a526', A = '#1f6fd1';
  D.documentElement.classList.add('ac-navidad');
  var quieto = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function luces() {
    var n = 22, w = 1000, cable = '', focos = '', C = [R, V, O, A];
    for (var k = 0; k <= 80; k++) { var x = k * w / 80, y = 4 + Math.abs(Math.sin(k / 80 * Math.PI * 7)) * 8; cable += (k ? 'L' : 'M') + x.toFixed(1) + ' ' + y.toFixed(1) + ' '; }
    for (var i = 0; i < n; i++) { var t = (i + .5) / n, fx = t * w, fy = 4 + Math.abs(Math.sin(t * Math.PI * 7)) * 8;
      focos += '<g class="acn-foco f' + (i % 4 + 1) + '"><rect x="' + (fx - 2.5) + '" y="' + (fy - 1) + '" width="5" height="4" rx="1" fill="#55606e"/><ellipse cx="' + fx + '" cy="' + (fy + 8) + '" rx="4.2" ry="6.4" fill="' + C[i % 4] + '"/></g>'; }
    return '<svg viewBox="0 0 1000 26" preserveAspectRatio="none" aria-hidden="true"><path d="' + cable + '" fill="none" stroke="#3a4654" stroke-width="1.3" vector-effect="non-scaling-stroke"/>' + focos + '</svg>';
  }
  var GORRO = '<svg viewBox="0 0 120 100" aria-hidden="true"><path d="M14 78 C 26 34, 62 6, 98 20 C 104 34, 100 50, 92 76 Z" fill="' + R + '"/><path d="M98 20 C 110 26, 114 40, 108 52" fill="none" stroke="' + R + '" stroke-width="12" stroke-linecap="round"/><circle cx="107" cy="58" r="11" fill="#fff" stroke="#e4e9ef" stroke-width="1.5"/><rect x="4" y="70" width="100" height="22" rx="11" fill="#fff" stroke="#e4e9ef" stroke-width="1.5"/></svg>';
  var COPO = '<svg viewBox="0 0 40 40" aria-hidden="true"><g stroke="#9fbde0" stroke-width="2" stroke-linecap="round" fill="none">' + [0, 60, 120].map(function (a) { return '<g transform="rotate(' + a + ' 20 20)"><line x1="20" y1="2" x2="20" y2="38"/><path d="M15 7 L20 11 L25 7 M15 33 L20 29 L25 33"/></g>'; }).join('') + '</g></svg>';
  var PINO = '<svg viewBox="0 0 14 14" aria-hidden="true"><path d="M7 1 L11 6 H9 L12 10 H2 L5 6 H3 Z" fill="' + V + '"/><rect x="6" y="10" width="2" height="3" fill="#7a4b23"/><circle cx="7" cy="1.6" r="1.3" fill="' + O + '"/></svg>';
  function nieve() { var p = 'M0 10 V4 '; for (var x = 0; x <= 200; x += 20) p += 'Q' + (x + 10) + ' ' + (x % 40 ? 10 : 6) + ' ' + (x + 20) + ' 4 '; return '<svg viewBox="0 0 200 10" preserveAspectRatio="none" aria-hidden="true"><path d="' + p + 'V10 Z" fill="#fff" stroke="#dfe6ee" stroke-width="1" vector-effect="non-scaling-stroke"/></svg>'; }

  function montar() {
    var b = D.body; if (!b) return;
    if (!D.querySelector('.acn-luces')) { var l = D.createElement('div'); l.className = 'acn-luces'; l.innerHTML = luces(); b.appendChild(l); }
    var st = D.getElementById('stage');
    // gorro y nieve van FUERA de la tarjeta (la tarjeta recorta lo que sobresale)
    if (st && !D.querySelector('.acn-cap')) {
      var cap = D.createElement('div'); cap.className = 'acn-cap'; cap.innerHTML = '<div class="acn-nieve">' + nieve() + '</div><div class="acn-gorrito">' + GORRO + '</div>';
      st.parentNode.insertBefore(cap, st);
    }
    if (st && !st.querySelector('.acn-copo')) ['c1', 'c2'].forEach(function (c) { var k = D.createElement('div'); k.className = 'acn-copo ' + c; k.innerHTML = COPO; st.appendChild(k); });
    saludo();
    if (!quieto && !D.querySelector('.acn-nevada')) nevada();
  }
  // El saludo va debajo de «¡Todo listo!» cada vez que la ficha se pinta
  function saludo() {
    var st = D.getElementById('stage'), h = st && st.querySelector('.h1');
    if (!h || st.querySelector('.acn-fiestas')) return;
    var c = D.createElement('div'); c.className = 'acn-fiestas'; c.innerHTML = PINO + '<span>¡Felices fiestas y próspero 2027!</span>';
    h.parentNode.insertBefore(c, h.nextSibling);
  }
  function nevada() {
    var cv = D.createElement('canvas'); cv.className = 'acn-nevada'; cv.setAttribute('aria-hidden', 'true'); D.body.appendChild(cv);
    var x = cv.getContext('2d'), W, H, cop = [], dpr = Math.min(window.devicePixelRatio || 1, 2);
    function tam() { W = cv.width = innerWidth * dpr; H = cv.height = innerHeight * dpr; cv.style.width = innerWidth + 'px'; cv.style.height = innerHeight + 'px'; }
    tam(); addEventListener('resize', tam);
    for (var i = 0; i < 36; i++) cop.push({ x: Math.random(), y: Math.random(), r: 1 + Math.random() * 2.2, v: .0006 + Math.random() * .0012, d: Math.random() * 6 });
    var ult = 0;
    (function paso(t) {
      if (D.hidden) { requestAnimationFrame(paso); return; }
      if (t - ult > 33) { ult = t; x.clearRect(0, 0, W, H); x.fillStyle = 'rgba(159,189,224,.75)';
        cop.forEach(function (c) { c.y += c.v; c.d += .02; if (c.y > 1.02) { c.y = -.02; c.x = Math.random(); } x.beginPath(); x.arc((c.x + Math.sin(c.d) * .01) * W, c.y * H, c.r * dpr, 0, 6.283); x.fill(); }); }
      requestAnimationFrame(paso);
    })(0);
  }
  function iniciar() {
    montar();
    var st = D.getElementById('stage');
    if (st && window.MutationObserver) new MutationObserver(function () { if (!st.querySelector('.acn-copo')) montar(); else saludo(); }).observe(st, { childList: true });
  }
  if (D.readyState === 'loading') D.addEventListener('DOMContentLoaded', iniciar); else iniciar();
})();
