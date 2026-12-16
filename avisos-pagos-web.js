/* avisos-pagos-web.js · R268 — Inicio (web): pagos a PROVEEDORES que vencen (Prime, extras VIP, cuentas madre, Spotify).
   Misma regla que la APK y el bot (api/_pagos-proveedor.js): 3 días antes, 1 día antes, hoy y lo vencido sin pagar.
   Solo lo ve quien tiene Finanzas (Sublicuentas o quien él autorice); a los demás el servidor les responde 403 y no sale nada. */
(function () {
  'use strict';
  if (window.SublichatAvisosPagos) return;
  function esc(v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  var st = { items: null, abierto: false, cerradoHasta: 0 };
  function css() {
    if (document.getElementById('apwCss')) return;
    var s = document.createElement('style'); s.id = 'apwCss';
    s.textContent = '.apw{background:#fff;border:1.5px solid #f2d7a6;border-radius:16px;padding:12px 14px;margin:0 0 14px;color:#0f172a;font:500 14px/1.4 Inter,system-ui,sans-serif}' +
      '.apw-h{display:flex;align-items:center;gap:10px}.apw-h b{font-size:15px}.apw-h small{color:#64748b;margin-left:auto}.apw-ic{font-size:20px}' +
      '.apw-x{border:0;background:#f1f5f9;border-radius:10px;width:30px;height:30px;cursor:pointer}.apw-ver{border:0;background:#0f172a;color:#fff;border-radius:10px;padding:7px 12px;font-weight:700;cursor:pointer}' +
      '.apw-l{margin:10px 0 0;padding:0;list-style:none}.apw-l li{display:flex;gap:10px;align-items:baseline;padding:7px 0;border-top:1px dashed #e7edf4}' +
      '.apw-tag{flex:0 0 auto;font-weight:800;font-size:12px;border-radius:999px;padding:2px 9px;background:#fff7ed;color:#9a3412}.apw-tag.v{background:#fee2e2;color:#b91c1c}.apw-tag.h{background:#ffedd5;color:#c2410c}.apw-tag.l{background:#f0fdf4;color:#15803d}' +
      '.apw-l span{flex:1}.apw-l small{display:block;color:#64748b}.apw-l em{font-style:normal;font-weight:700;white-space:nowrap}';
    document.head.appendChild(s);
  }
  function tag(i) { return '<span class="apw-tag ' + (i.dias < 0 ? 'v' : i.dias <= 1 ? 'h' : i.dias >= 3 ? 'l' : '') + '">' + esc(i.cuando) + '</span>'; }
  function pintar() {
    var scr = document.getElementById('screen-inicio'); if (!scr) return;
    var el = document.getElementById('avisosPagosProv');
    if (!st.items || !st.items.length || Date.now() < st.cerradoHasta) { if (el) el.remove(); return; }
    css();
    if (!el) { el = document.createElement('section'); el.id = 'avisosPagosProv'; el.className = 'apw'; var ref = document.getElementById('alertBanner'); if (ref && ref.parentNode === scr) ref.after(el); else scr.prepend(el); }
    var v = st.items.filter(function (i) { return i.dias < 0; }).length, h = st.items.filter(function (i) { return i.dias >= 0 && i.dias <= 1; }).length;
    el.innerHTML = '<div class="apw-h"><span class="apw-ic">⏰</span><div><b>Pagos a proveedores</b><div style="color:#475569;font-size:13px">' + (v ? v + ' vencido' + (v === 1 ? '' : 's') + ' · ' : '') + (h ? h + ' hoy o mañana · ' : '') + st.items.length + ' en total (3 días)</div></div><small></small>' +
      '<button type="button" class="apw-ver" data-apw="ver">' + (st.abierto ? 'Ocultar' : 'Ver') + '</button><button type="button" class="apw-x" data-apw="x" aria-label="Ocultar por hoy">✕</button></div>' +
      (st.abierto ? '<ul class="apw-l">' + st.items.map(function (i) { return '<li>' + tag(i) + '<span><b>' + esc(i.plataforma) + '</b><small>' + esc(i.correo || '') + (i.pagaCon ? ' · ' + esc(i.pagaCon) : '') + ' · ' + esc(i.fecha.split('-').reverse().join('/')) + '</small></span>' + (i.monto ? '<em>' + esc(i.monto) + '</em>' : '') + '</li>'; }).join('') + '</ul>' : '');
  }
  async function cargar() {
    try {
      var r = await fetch('/api/finanzas', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ accion: 'finp_avisos_pagos', origen: 'web' }) });
      if (!r.ok) return; var j = await r.json(); if (!j || j.ok === false) return;
      st.items = j.items || []; pintar();
    } catch (_) {}
  }
  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('[data-apw]'); if (!b) return;
    if (b.getAttribute('data-apw') === 'ver') { st.abierto = !st.abierto; pintar(); }
    else { var f = new Date(); f.setHours(23, 59, 59, 999); st.cerradoHasta = f.getTime(); pintar(); }
  });
  window.SublichatAvisosPagos = { cargar: cargar };
  setTimeout(cargar, 4000); setInterval(cargar, 30 * 60 * 1000);
})();
