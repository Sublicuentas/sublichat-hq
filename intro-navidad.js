/* R235 · Intro navideño de Sublichat (solo celular, del 1 al 31 de diciembre; R291: ya no sale en enero).
   Se monta dentro de #intro y dura lo mismo que el intro normal (sublichat-app.js lo oculta a los 3,8 s).
   Fuera de temporada, en escritorio o si el intro se salta, no hace nada. */
(function () {
  'use strict';
  function enTemporada(d) { var m = d.getMonth() + 1, dia = d.getDate(); return m === 12; /* R291: solo diciembre (el 1 de enero ya no sale) */ }
  function saltaIntro() {
    try {
      if (window.matchMedia('(min-width:760px)').matches) return true;
      if (document.documentElement.classList.contains('sublichat-no-intro')) return true;
      if (sessionStorage.getItem('sublichat_intro_seen') === '1' || sessionStorage.getItem('sublichat_skip_intro') === '1') return true;
      if (Number(localStorage.getItem('sublichat_skip_intro_until') || 0) > Date.now()) return true;
    } catch (_) {}
    return false;
  }
  var forzar = /[?&]navidad=1\b/.test(location.search);
  if (!forzar && (!enTemporada(new Date()) || saltaIntro())) return;
  var intro = document.getElementById('intro');
  if (!intro || intro.querySelector('.nv')) return;
  document.documentElement.classList.add('intro-navidad');

  var ROJO = '#d71920', VERDE = '#1a7f3c', ORO = '#e0a526', AZUL = '#1f6fd1';
  var COLORES = [ROJO, VERDE, ORO, AZUL];

  // Guirnalda: un cable en curva y focos alternados
  function guirnalda() {
    var w = 400, focos = '', n = 13;
    for (var i = 0; i < n; i++) {
      var x = 10 + i * ((w - 20) / (n - 1));
      var y = 14 + Math.sin((i / (n - 1)) * Math.PI * 3) * 9 + 9;
      var c = COLORES[i % 4];
      focos += '<g class="nv-bulb c' + ((i % 4) + 1) + '"><rect x="' + (x - 3) + '" y="' + (y - 2) + '" width="6" height="5" rx="1" fill="#55606e"/>' +
        '<ellipse cx="' + x + '" cy="' + (y + 10) + '" rx="5.5" ry="8" fill="' + c + '"/><ellipse cx="' + (x - 1.8) + '" cy="' + (y + 7) + '" rx="1.6" ry="2.6" fill="#fff" opacity=".6"/></g>';
    }
    var cable = 'M0 20 ';
    for (var k = 0; k <= 60; k++) { var xx = k * (w / 60), yy = 14 + Math.sin((k / 60) * Math.PI * 3) * 9 + 9; cable += 'L' + xx.toFixed(1) + ' ' + yy.toFixed(1) + ' '; }
    return '<div class="nv-garland"><svg viewBox="0 0 400 60" preserveAspectRatio="none" aria-hidden="true"><path d="' + cable + '" fill="none" stroke="#2f3b48" stroke-width="1.6"/>' + focos + '</svg></div>';
  }

  function esferas() {
    var defs = [{ l: '9%', h: 70, s: 26, c: ROJO, d: .7 }, { l: '22%', h: 120, s: 20, c: ORO, d: .85 }, { l: '74%', h: 100, s: 24, c: VERDE, d: .8 }, { l: '87%', h: 60, s: 18, c: AZUL, d: .95 }];
    return defs.map(function (o) {
      return '<div class="nv-orn" style="left:' + o.l + ';animation-delay:' + o.d + 's,' + (1.6 + o.d) + 's"><i style="height:' + o.h + 'px"></i><b style="width:' + o.s + 'px;height:' + o.s + 'px;background:' + o.c + '"></b></div>';
    }).join('');
  }

  var GORRO = '<svg viewBox="0 0 120 100" aria-hidden="true">' +
    '<path d="M14 78 C 26 34, 62 6, 98 20 C 104 34, 100 50, 92 76 Z" fill="' + ROJO + '"/>' +
    '<path d="M98 20 C 110 26, 114 40, 108 52" fill="none" stroke="' + ROJO + '" stroke-width="12" stroke-linecap="round"/>' +
    '<circle cx="107" cy="58" r="11" fill="#fff" stroke="#e4e9ef" stroke-width="1.5"/>' +
    '<rect x="4" y="70" width="100" height="22" rx="11" fill="#fff" stroke="#e4e9ef" stroke-width="1.5"/></svg>';

  var ESTRELLA = '<svg viewBox="0 0 100 100" aria-hidden="true">' +
    [0, 45, 90, 135].map(function (r) { return '<rect x="48.5" y="2" width="3" height="96" rx="1.5" fill="' + ORO + '" transform="rotate(' + r + ' 50 50)" opacity="' + (r % 90 ? .45 : .8) + '"/>'; }).join('') + '</svg>';

  function regalo(w, h, caja, cinta, delay) {
    return '<div class="nv-gift" style="animation-delay:' + delay + 's"><svg width="' + w + '" height="' + (h + 14) + '" viewBox="0 0 ' + w + ' ' + (h + 14) + '" aria-hidden="true">' +
      '<path d="M' + (w / 2) + ' 14 C ' + (w / 2 - 14) + ' -2, ' + (w / 2 - 20) + ' 14, ' + (w / 2) + ' 14 C ' + (w / 2 + 20) + ' 14, ' + (w / 2 + 14) + ' -2, ' + (w / 2) + ' 14" fill="none" stroke="' + cinta + '" stroke-width="4" stroke-linecap="round"/>' +
      '<rect x="0" y="14" width="' + w + '" height="' + h + '" rx="5" fill="' + caja + '"/>' +
      '<rect x="' + (w / 2 - 4) + '" y="14" width="8" height="' + h + '" fill="' + cinta + '"/>' +
      '<rect x="0" y="' + (14 + h * .34) + '" width="' + w + '" height="7" fill="' + cinta + '"/></svg></div>';
  }

  var texto = 'Feliz Navidad', letras = '';
  for (var i = 0; i < texto.length; i++) {
    var ch = texto[i];
    letras += ch === ' ' ? '<span class="sp">&nbsp;</span>' : '<span style="animation-delay:' + (1.45 + i * .05).toFixed(2) + 's">' + ch + '</span>';
  }

  var bot = (document.getElementById('introBot') || {}).src || '/assets/sublirobot-actualizado-transparente.png?v=20260830-3';
  var nv = document.createElement('div');
  nv.className = 'nv';
  nv.setAttribute('aria-hidden', 'true');
  nv.innerHTML =
    '<canvas class="nv-snow"></canvas>' + guirnalda() + esferas() +
    '<div class="nv-star">' + ESTRELLA + '</div>' +
    '<div class="nv-bot"><img src="' + bot + '" alt="" decoding="async"><div class="nv-hat">' + GORRO + '</div></div>' +
    '<div class="nv-txt"><div class="nv-feliz">' + letras + '</div><div class="nv-marca">Subli<em>cuentas</em></div><div class="nv-lema">Conectamos tu entretenimiento</div></div>' +
    '<div class="nv-gifts">' + regalo(46, 38, ROJO, ORO, 2.0) + regalo(58, 50, VERDE, ORO, 2.12) + regalo(40, 32, AZUL, ROJO, 2.24) + '</div>' +
    '<div class="nv-bar"><span></span></div>' +
    '<div class="nv-wipe a"></div><div class="nv-wipe b"></div><div class="nv-iris"></div>';
  intro.appendChild(nv);

  // Nieve: copos suaves que caen y se mecen; se detiene sola cuando el intro desaparece
  var cv = nv.querySelector('.nv-snow'), cx = cv.getContext && cv.getContext('2d');
  if (!cx || window.matchMedia('(prefers-reduced-motion:reduce)').matches) return;
  var dpr = Math.min(2, window.devicePixelRatio || 1), W = 0, H = 0, copos = [];
  function medir() { W = intro.clientWidth || innerWidth; H = intro.clientHeight || innerHeight; cv.width = W * dpr; cv.height = H * dpr; cv.style.width = W + 'px'; cv.style.height = H + 'px'; cx.setTransform(dpr, 0, 0, dpr, 0, 0); }
  medir();
  for (var c = 0; c < 70; c++) copos.push({ x: Math.random() * W, y: Math.random() * H - H, r: 1.2 + Math.random() * 3.2, v: .5 + Math.random() * 1.3, f: Math.random() * 6.28, a: .35 + Math.random() * .5 });
  var inicio = performance.now();
  function cuadro(t) {
    if (!intro.isConnected || intro.classList.contains('hide') || intro.style.display === 'none' || t - inicio > 6000) return;
    cx.clearRect(0, 0, W, H);
    for (var j = 0; j < copos.length; j++) {
      var p = copos[j]; p.y += p.v; p.f += .02; p.x += Math.sin(p.f) * .45;
      if (p.y > H + 6) { p.y = -6; p.x = Math.random() * W; }
      cx.beginPath(); cx.arc(p.x, p.y, p.r, 0, 6.2832); cx.fillStyle = 'rgba(120,160,200,' + p.a.toFixed(2) + ')'; cx.fill();
    }
    requestAnimationFrame(cuadro);
  }
  requestAnimationFrame(cuadro);
})();
