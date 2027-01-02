/* R300 · Auditoría › Cruce de correos (Sublichat HQ).
   Suba un Excel/CSV (o pegue la lista) con los correos —por ejemplo los extras de Netflix— y vea cuáles tienen
   clientes conectados y de quién son (Sublicuentas y sus vendedores, Publinexthn/Diana, bot de Telegram, Bodega)
   y cuáles están libres. Solo lectura. No muestra claves. Se descarga el resultado en Excel. */
(function () {
  'use strict';
  const RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
  const S = { res: null, filtro: 'todos', q: '', archivo: '', cargando: false };
  const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fecha = (ymd) => { const m = String(ymd || '').match(/^(\d{4})-(\d{2})-(\d{2})$/); return m ? `${m[3]}/${m[2]}/${m[1]}` : ''; };
  const vencido = (ymd) => { if (!ymd) return false; const h = new Date(); const hoy = `${h.getFullYear()}-${String(h.getMonth() + 1).padStart(2, '0')}-${String(h.getDate()).padStart(2, '0')}`; return ymd < hoy; };

  function extraer(texto) { const v = new Set(), out = []; for (const m of String(texto || '').match(RE) || []) { const c = m.toLowerCase().replace(/[.]+$/, ''); if (!v.has(c)) { v.add(c); out.push(c); } } return out; }

  async function leerArchivo(file) {
    const nombre = file.name.toLowerCase();
    if (/\.(xlsx|xls|ods)$/.test(nombre)) {
      if (!window.XLSX) throw new Error('No cargó la librería de Excel. Revise su internet.');
      const wb = window.XLSX.read(await file.arrayBuffer(), { type: 'array' });
      return wb.SheetNames.map((n) => window.XLSX.utils.sheet_to_csv(wb.Sheets[n])).join('\n');
    }
    return await file.text();
  }

  async function cruzar(texto, archivo) {
    const correos = extraer(texto);
    if (!correos.length) { aviso('No encontré correos en ' + (archivo ? 'el archivo' : 'la lista') + '.'); return; }
    S.cargando = true; S.archivo = archivo || 'Lista pegada'; pintar();
    try {
      const r = await fetch('/api/inventario', { method: 'POST', cache: 'no-store', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ accion: 'cruceCorreos', correos }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j.ok) throw new Error(j.error || 'No se pudo revisar la lista.');
      S.res = j; S.filtro = 'todos'; S.q = '';
    } catch (e) { aviso(e.message || String(e)); }
    finally { S.cargando = false; pintar(); }
  }

  function aviso(t) { const el = document.getElementById('cc-aviso'); if (el) { el.textContent = t; el.hidden = !t; } }

  function filas() {
    if (!S.res) return [];
    const q = S.q.trim().toLowerCase();
    return S.res.filas.filter((f) => (S.filtro === 'todos' || (S.filtro === 'si' ? f.conectado : S.filtro === 'no' ? !f.conectado : f.conexiones.some((c) => c.origen === S.filtro))) &&
      (!q || f.correo.includes(q) || f.conexiones.some((c) => `${c.cliente} ${c.vendedor} ${c.origen}`.toLowerCase().includes(q))));
  }

  function descargar() {
    if (!S.res || !window.XLSX) return;
    const datos = [['Correo', 'Estado', 'Origen', 'Vendedor', 'Cliente', 'Teléfono', 'Plataforma', 'Vence']];
    for (const f of S.res.filas) {
      if (!f.conectado) { datos.push([f.correo, 'Libre', '', '', '', '', '', '']); continue; }
      for (const c of f.conexiones) datos.push([f.correo, 'Conectado', c.origen, c.vendedor, c.cliente, c.telefono, c.plataforma, fecha(c.vence)]);
    }
    const wb = window.XLSX.utils.book_new(); const ws = window.XLSX.utils.aoa_to_sheet(datos);
    ws['!cols'] = [{ wch: 34 }, { wch: 11 }, { wch: 14 }, { wch: 14 }, { wch: 26 }, { wch: 14 }, { wch: 18 }, { wch: 11 }];
    window.XLSX.utils.book_append_sheet(wb, ws, 'Cruce de correos');
    const h = new Date(); window.XLSX.writeFile(wb, `cruce-correos-${h.getFullYear()}-${String(h.getMonth() + 1).padStart(2, '0')}-${String(h.getDate()).padStart(2, '0')}.xlsx`);
  }

  function pintar() {
    const box = document.getElementById('cruce-correos'); if (!box) return;
    const r = S.res;
    const chips = r ? [['todos', 'Todos', r.total], ['si', 'Conectados', r.conectados], ['no', 'Libres', r.libres], ...Object.entries(r.porOrigen).map(([o, n]) => [o, o, n])] : [];
    const lista = filas();
    box.innerHTML = `
      <div class="cc-head"><div><h3>🔎 Cruce de correos</h3><p>Suba el Excel (o pegue la lista) y vea qué correos tienen clientes conectados y de quién son: Sublicuentas y sus vendedores, Publinexthn, bot de Telegram y Bodega. Solo lectura.</p></div></div>
      <div class="cc-drop">
        <label class="cc-file"><input type="file" id="cc-file" accept=".xlsx,.xls,.ods,.csv,.txt"><span>📄 Subir Excel o CSV</span></label>
        <details class="cc-pegar"><summary>o pegar correos</summary><textarea id="cc-texto" rows="4" placeholder="un correo por línea (también sirve copiar la columna del Excel)"></textarea><button type="button" id="cc-revisar">Revisar lista</button></details>
      </div>
      <p class="cc-aviso" id="cc-aviso" hidden></p>
      ${S.cargando ? '<p class="cc-cargando">Revisando correos en fichas, alianzas, bot y Bodega…</p>' : ''}
      ${r && !S.cargando ? `
        <p class="cc-meta">${esc(S.archivo)} · revisado ${esc(new Date(r.revisadoAt).toLocaleString('es-HN'))}</p>
        <div class="cc-kpis"><div><b>${r.total}</b><span>Correos</span></div><div class="ok"><b>${r.conectados}</b><span>Con clientes</span></div><div class="no"><b>${r.libres}</b><span>Libres</span></div></div>
        <div class="cc-chips">${chips.map(([k, t, n]) => `<button type="button" data-cc-filtro="${esc(k)}" class="${S.filtro === k ? 'on' : ''}">${esc(t)} <b>${n}</b></button>`).join('')}</div>
        <div class="cc-tools"><input type="search" id="cc-q" placeholder="Buscar correo, cliente o vendedor" value="${esc(S.q)}"><button type="button" id="cc-excel">⬇️ Descargar Excel</button></div>
        <div class="cc-tabla"><table><thead><tr><th>Correo</th><th>Estado</th><th>Cliente(s)</th></tr></thead><tbody>
          ${lista.slice(0, 1500).map((f) => `<tr class="${f.conectado ? 'si' : 'no'}"><td class="cc-correo">${esc(f.correo)}</td><td><span class="cc-pill ${f.conectado ? 'si' : 'no'}">${f.conectado ? 'Conectado' : 'Libre'}</span></td><td>${f.conectado ? f.conexiones.map((c) => `<div class="cc-con"><b>${esc(c.cliente)}</b><small>${esc(c.origen)}${c.vendedor && c.vendedor !== c.origen ? ' · ' + esc(c.vendedor) : ''}${c.plataforma ? ' · ' + esc(c.plataforma) : ''}${c.vence ? ` · <span class="${vencido(c.vence) ? 'cc-venc' : ''}">vence ${esc(fecha(c.vence))}</span>` : ''}</small></div>`).join('') : '<small class="cc-libre">Sin clientes en Sublichat</small>'}</td></tr>`).join('') || '<tr><td colspan="3" class="cc-vacio">Nada con ese filtro.</td></tr>'}
        </tbody></table></div>` : ''}`;
    box.querySelector('#cc-file')?.addEventListener('change', async (e) => { const f = e.target.files && e.target.files[0]; if (!f) return; try { await cruzar(await leerArchivo(f), f.name); } catch (err) { aviso(err.message); } });
    box.querySelector('#cc-revisar')?.addEventListener('click', () => cruzar(box.querySelector('#cc-texto').value, ''));
    box.querySelectorAll('[data-cc-filtro]').forEach((b) => b.addEventListener('click', () => { S.filtro = b.dataset.ccFiltro; pintar(); }));
    box.querySelector('#cc-q')?.addEventListener('input', (e) => { S.q = e.target.value; const pos = e.target.selectionStart; pintar(); const n = document.getElementById('cc-q'); if (n) { n.focus(); try { n.setSelectionRange(pos, pos); } catch (_) {} } });
    box.querySelector('#cc-excel')?.addEventListener('click', descargar);
  }

  function montar() {
    const sec = document.getElementById('screen-auditoria'); if (!sec || document.getElementById('cruce-correos')) return;
    const card = document.createElement('div'); card.className = 'card cc-card'; card.id = 'cruce-correos';
    sec.appendChild(card); pintar(); // va en su propia tarjeta: el redibujo de «Cuadre y auditoría» no la borra
  }
  const obs = new MutationObserver(() => { montar(); if (document.getElementById('cruce-correos')) obs.disconnect(); });
  function iniciar() { montar(); obs.observe(document.body, { childList: true, subtree: true }); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', iniciar); else iniciar();
  window.SublichatCruceCorreos = { extraer, _estado: S, pintar };
})();
