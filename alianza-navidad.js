/* R236 · Modo navideño del portal de Publinexthn (web y celular, del 1 de diciembre al 6 de enero).
   Luces, gorro a la muchacha de Publinexthn, saludo de temporada, copos, nieve sobre tarjetas, nevada suave
   y el trineo de Santa con sus renos que cruza volando una sola vez. Fuera de temporada no hace nada. */
(function () {
  'use strict';
  var hoy = new Date(), m = hoy.getMonth() + 1, d = hoy.getDate();
  var forzar = /[?&]navidad=1\b/.test(location.search);
  if (!forzar && !(m === 12 || (m === 1 && d <= 6))) return;
  var D = document;
  D.documentElement.classList.add('az-navidad');
  var quieto = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var ROJO = '#d71920', VERDE = '#1a7f3c', ORO = '#e0a526', AZUL = '#1f6fd1', CAFE = '#a0652f', CAFE2 = '#7a4b23', COL = [ROJO, VERDE, ORO, AZUL];

  function luces() {
    var n = 24, w = 1000, cable = '', focos = '';
    for (var k = 0; k <= 80; k++) { var x = k * w / 80, y = 4 + Math.abs(Math.sin(k / 80 * Math.PI * 7)) * 8; cable += (k ? 'L' : 'M') + x.toFixed(1) + ' ' + y.toFixed(1) + ' '; }
    for (var i = 0; i < n; i++) {
      var t = (i + .5) / n, fx = t * w, fy = 4 + Math.abs(Math.sin(t * Math.PI * 7)) * 8;
      focos += '<g class="nvz-foco f' + (i % 4 + 1) + '"><rect x="' + (fx - 2.5) + '" y="' + (fy - 1) + '" width="5" height="4" rx="1" fill="#55606e"/><ellipse cx="' + fx + '" cy="' + (fy + 8) + '" rx="4" ry="6" fill="' + COL[i % 4] + '"/></g>';
    }
    return '<svg viewBox="0 0 1000 26" preserveAspectRatio="none" aria-hidden="true"><path d="' + cable + '" fill="none" stroke="#3a4654" stroke-width="1.3" vector-effect="non-scaling-stroke"/>' + focos + '</svg>';
  }
  var GORRO = '<svg viewBox="0 0 120 100" aria-hidden="true"><path d="M14 78 C 26 34, 62 6, 98 20 C 104 34, 100 50, 92 76 Z" fill="' + ROJO + '"/>' +
    '<path d="M98 20 C 110 26, 114 40, 108 52" fill="none" stroke="' + ROJO + '" stroke-width="12" stroke-linecap="round"/>' +
    '<circle cx="107" cy="58" r="11" fill="#fff" stroke="#e4e9ef" stroke-width="1.5"/><rect x="4" y="70" width="100" height="22" rx="11" fill="#fff" stroke="#e4e9ef" stroke-width="1.5"/></svg>';
  var PINO = '<svg viewBox="0 0 14 14" aria-hidden="true"><path d="M7 1 L11 6 H9 L12 10 H2 L5 6 H3 Z" fill="' + VERDE + '"/><rect x="6" y="10" width="2" height="3" fill="#8a5a2b"/><circle cx="7" cy="1.4" r="1.2" fill="' + ORO + '"/></svg>';
  var COPO = '<svg viewBox="0 0 40 40" aria-hidden="true"><g stroke="#9fbde0" stroke-width="2" stroke-linecap="round" fill="none">' +
    [0, 60, 120].map(function (a) { return '<g transform="rotate(' + a + ' 20 20)"><line x1="20" y1="2" x2="20" y2="38"/><path d="M15 7 L20 11 L25 7 M15 33 L20 29 L25 33"/></g>'; }).join('') + '</g></svg>';
  function nieve() {
    var p = 'M0 10 V4 ';
    for (var x = 0; x <= 200; x += 20) p += 'Q' + (x + 10) + ' ' + (x % 40 ? 10 : 6) + ' ' + (x + 20) + ' 4 ';
    return '<svg viewBox="0 0 200 10" preserveAspectRatio="none" aria-hidden="true"><path d="' + p + 'V10 Z" fill="#fff" stroke="#dfe6ee" stroke-width="1" vector-effect="non-scaling-stroke"/></svg>';
  }
  // Un reno mirando a la derecha, con patas que se mueven; x,y = esquina, nariz roja si rojo
  function reno(x, y, rojo) {
    return '<g transform="translate(' + x + ' ' + y + ')">' +
      '<path d="M40 8 L34 -2 M37 3 L31 2 M40 8 L45 -3 M43 2 L50 0" stroke="' + CAFE2 + '" stroke-width="2.6" stroke-linecap="round" fill="none"/>' +
      '<ellipse cx="22" cy="30" rx="18" ry="10" fill="' + CAFE + '"/><ellipse cx="20" cy="33" rx="9" ry="5" fill="#d9b48a"/>' +
      '<path d="M34 26 Q38 18 41 14" stroke="' + CAFE + '" stroke-width="8" stroke-linecap="round" fill="none"/>' +
      '<ellipse cx="45" cy="12" rx="8.5" ry="7" fill="' + CAFE + '"/><ellipse cx="52" cy="14" rx="4.5" ry="3.5" fill="#d9b48a"/>' +
      '<circle cx="56" cy="13.5" r="' + (rojo ? 3.4 : 2.2) + '" fill="' + (rojo ? ROJO : '#3a2a1c') + '"/><circle cx="46" cy="10" r="1.5" fill="#13243a"/>' +
      '<path d="M36 22 Q44 25 39 29" stroke="' + ROJO + '" stroke-width="3" fill="none" stroke-linecap="round"/><circle cx="39" cy="30" r="2" fill="' + ORO + '"/>' +
      '<path class="nvz-pata" d="M10 37 L4 50" stroke="' + CAFE2 + '" stroke-width="3.4" stroke-linecap="round"/>' +
      '<path class="nvz-pata" style="animation-delay:.16s" d="M16 38 L14 51" stroke="' + CAFE2 + '" stroke-width="3.4" stroke-linecap="round"/>' +
      '<path class="nvz-pata" style="animation-delay:.08s" d="M30 37 L36 49" stroke="' + CAFE2 + '" stroke-width="3.4" stroke-linecap="round"/>' +
      '<path class="nvz-pata" style="animation-delay:.24s" d="M35 35 L44 45" stroke="' + CAFE2 + '" stroke-width="3.4" stroke-linecap="round"/>' +
      '<path d="M4 24 Q-2 20 0 28" stroke="' + CAFE + '" stroke-width="4" stroke-linecap="round" fill="none"/></g>';
  }
  var TRINEO = '<svg viewBox="-30 0 330 110" aria-hidden="true">' +
    // chispitas que deja atrás
    '<g fill="' + ORO + '"><circle class="nvz-chispa" cx="-6" cy="70" r="2.2"/><circle class="nvz-chispa" style="animation-delay:.3s" cx="-18" cy="62" r="1.6"/><circle class="nvz-chispa" style="animation-delay:.6s" cx="-24" cy="76" r="1.8"/></g>' +
    // riendas
    '<path d="M94 58 Q150 50 196 50 M94 60 Q160 62 250 46" stroke="' + CAFE2 + '" stroke-width="1.6" fill="none"/>' +
    reno(186, 30, false) + reno(238, 18, true) +
    // Santa: cuerpo, cinturón, cara, barba y gorro
    '<rect x="46" y="38" width="34" height="24" rx="9" fill="' + ROJO + '"/><rect x="46" y="49" width="34" height="5" fill="#2a2a2a"/><rect x="59" y="48" width="7" height="7" rx="1.5" fill="none" stroke="' + ORO + '" stroke-width="2"/>' +
    '<path d="M76 44 Q86 46 92 58" stroke="' + ROJO + '" stroke-width="7" stroke-linecap="round" fill="none"/><circle cx="92" cy="59" r="4" fill="#2a2a2a"/>' +
    '<circle cx="63" cy="28" r="11" fill="#f2c6a0"/><path d="M51 31 Q53 46 63 48 Q73 46 75 31 Q69 37 63 37 Q57 37 51 31 Z" fill="#fff" stroke="#e4e9ef" stroke-width="1"/>' +
    '<circle cx="67" cy="27" r="1.5" fill="#13243a"/><circle cx="70" cy="31" r="2" fill="#e8a08a"/>' +
    '<path d="M51 25 Q60 4 78 20 Q72 12 66 11 Q57 11 51 25 Z" fill="' + ROJO + '"/><path d="M51 24 H75" stroke="#fff" stroke-width="5" stroke-linecap="round"/><circle cx="80" cy="19" r="4" fill="#fff"/>' +
    // saco de regalos
    '<ellipse cx="34" cy="44" rx="14" ry="15" fill="#8a5a2b"/><path d="M27 31 Q34 26 41 31" stroke="' + CAFE2 + '" stroke-width="3" fill="none"/><rect x="28" y="22" width="12" height="10" rx="2" fill="' + VERDE + '"/><rect x="33" y="22" width="2.5" height="10" fill="' + ORO + '"/>' +
    // trineo
    '<path d="M20 52 H96 Q104 52 104 60 Q104 72 90 72 H32 Q20 72 20 60 Z" fill="' + ROJO + '"/><path d="M24 58 H98" stroke="' + ORO + '" stroke-width="3"/>' +
    '<path d="M14 84 H104 Q116 84 116 74" stroke="' + ORO + '" stroke-width="4" fill="none" stroke-linecap="round"/><path d="M34 72 V84 M84 72 V84" stroke="' + ORO + '" stroke-width="3.5"/></svg>';

  function crear(tag, cls, html) { var e = D.createElement(tag); e.className = cls; e.setAttribute('aria-hidden', 'true'); if (html) e.innerHTML = html; return e; }
  function gorro(cont, img) {
    if (!cont || !img) return;
    var g = cont.querySelector(':scope > .nvz-gorro');
    if (!g) { g = crear('span', 'nvz-gorro flota', '<span>' + GORRO + '</span>'); cont.appendChild(g); }
    var r = img.getBoundingClientRect(), c = cont.getBoundingClientRect();
    if (!r.width) { if (!img.complete) img.addEventListener('load', pedir, { once: true }); return; }
    // cabeza: ancho 40 % de la imagen, a 28 % del borde; el ala del gorro cae donde empieza el pelo
    g.style.left = (r.left - c.left + r.width * .28).toFixed(1) + 'px';
    g.style.top = (r.top - c.top - r.height * .06).toFixed(1) + 'px';
    g.style.width = (r.width * .40).toFixed(1) + 'px';
  }
  function saludo(etq, texto) {
    if (!etq || (etq.nextElementSibling && etq.nextElementSibling.classList.contains('nvz-fiestas'))) return;
    var f = crear('span', 'nvz-fiestas', '<i>' + PINO + '</i>' + texto); f.removeAttribute('aria-hidden'); etq.insertAdjacentElement('afterend', f);
  }
  function copos(cont, lugares) {
    if (!cont || cont.querySelector(':scope > .nvz-copo')) return;
    lugares.forEach(function (l, i) { var e = crear('span', 'nvz-copo', COPO); e.style.cssText = l + ';animation-delay:' + (-i * 5) + 's'; cont.appendChild(e); });
  }
  function nieveEn(el) { if (el && !el.querySelector(':scope > .nvz-nieve')) el.appendChild(crear('span', 'nvz-nieve', nieve())); }

  var trineoListo = false;
  try { trineoListo = sessionStorage.getItem('az_trineo') === '1'; } catch (_) {}
  function trineo() {
    if (trineoListo || quieto) return;
    trineoListo = true; try { sessionStorage.setItem('az_trineo', '1'); } catch (_) {}
    setTimeout(function () { var t = crear('div', 'nvz-trineo', '<i>' + TRINEO + '</i>'); D.body.appendChild(t); setTimeout(function () { t.remove(); }, 6300); }, 1200);
  }

  function adornar() {
    var lg = D.getElementById('azLogin');
    if (lg && !lg.hidden) {
      if (!lg.querySelector(':scope > .nvz-luces')) lg.appendChild(crear('div', 'nvz-luces', luces()));
      var hero = lg.querySelector('.az-login-hero');
      gorro(hero, hero && hero.querySelector('.az-hero-pj'));
      saludo(hero && hero.querySelector('.az-etq'), '¡Feliz Navidad!');
      copos(hero, ['left:6%;top:30%;width:40px', 'right:8%;top:8%;width:30px', 'left:46%;bottom:14%;width:26px']);
      nieveEn(lg.querySelector('.az-login-card'));
      trineo();
    }
    var app = D.getElementById('azApp');
    if (app && !app.hidden) {
      var top = app.querySelector('.az-top');
      if (top && !top.querySelector(':scope > .nvz-luces')) top.appendChild(crear('div', 'nvz-luces', luces()));
      var h = app.querySelector('.az-hero');
      if (h) {
        gorro(h, h.querySelector('.az-hero-pj'));
        saludo(h.querySelector('.az-etq'), '¡Felices fiestas! Gracias por vender con nosotros');
      }
      var kp = app.querySelectorAll('.az-kpi');
      for (var i = 0; i < kp.length; i++) nieveEn(kp[i]);
      nieveEn(D.getElementById('azNavMovil'));
      trineo();
    }
  }
  var pend = false;
  function pedir() { if (pend) return; pend = true; requestAnimationFrame(function () { pend = false; adornar(); }); }

  function nevada() {
    var cv = crear('canvas', 'nvz-nevada'); D.body.appendChild(cv);
    var cx = cv.getContext && cv.getContext('2d'); if (!cx) return;
    var dpr = Math.min(2, window.devicePixelRatio || 1), W = 0, H = 0, lista = [];
    function medir() { W = innerWidth; H = innerHeight; cv.width = W * dpr; cv.height = H * dpr; cx.setTransform(dpr, 0, 0, dpr, 0, 0); }
    medir(); addEventListener('resize', medir);
    var cant = W < 700 ? 18 : 30;
    for (var i = 0; i < cant; i++) lista.push({ x: Math.random() * W, y: Math.random() * H, r: 1 + Math.random() * 2.4, v: .25 + Math.random() * .6, f: Math.random() * 6.28, a: .25 + Math.random() * .35 });
    var corriendo = false;
    function cuadro() {
      if (D.hidden) { corriendo = false; return; }
      cx.clearRect(0, 0, W, H);
      for (var j = 0; j < lista.length; j++) {
        var p = lista[j]; p.y += p.v; p.f += .015; p.x += Math.sin(p.f) * .3;
        if (p.y > H + 4) { p.y = -4; p.x = Math.random() * W; }
        cx.beginPath(); cx.arc(p.x, p.y, p.r, 0, 6.2832); cx.fillStyle = 'rgba(120,160,205,' + p.a.toFixed(2) + ')'; cx.fill();
      }
      requestAnimationFrame(cuadro);
    }
    function arrancar() { if (!corriendo && !D.hidden) { corriendo = true; requestAnimationFrame(cuadro); } }
    D.addEventListener('visibilitychange', arrancar); arrancar();
  }

  function iniciar() {
    adornar();
    new MutationObserver(pedir).observe(D.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden'] });
    addEventListener('resize', pedir);
    if (!quieto) nevada();
  }
  if (D.readyState === 'loading') D.addEventListener('DOMContentLoaded', iniciar); else iniciar();
})();
