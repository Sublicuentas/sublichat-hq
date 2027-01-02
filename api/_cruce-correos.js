// R300 · Auditoría › Cruce de correos.
// Sublicuentas sube una lista (Excel/CSV/texto) de correos —por ejemplo 500 extras de Netflix— y el sistema dice
// cuáles tienen clientes conectados y de quién son: fichas de Sublicuentas (todos los vendedores), clientes de las
// alianzas (Diana · Publinexthn), ventas del bot de Telegram (extras VIP) y cuentas de Bodega con clientes.
// Solo lectura. Nunca devuelve claves ni PIN.

const MAX_CORREOS = 3000;
const RE_CORREO = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;

export const normCorreo = (v) => String(v || '').replace(/\s+/g, '').toLowerCase().replace(/^mailto:/, '');
// «Naara» → Sublicuentas, «Libni» → Relojes (regla del negocio: nunca los nombres personales).
export const nombrePublico = (v) => { const s = String(v || '').trim(); return /naara|libni/i.test(s) ? (/libni/i.test(s) ? 'Relojes' : 'Sublicuentas') : s.slice(0, 60); };

// Saca los correos válidos de cualquier texto o lista, sin repetir y en el orden en que llegaron.
export function extraerCorreos(entrada) {
  const texto = Array.isArray(entrada) ? entrada.join('\n') : String(entrada || '');
  const vistos = new Set(), out = [];
  for (const m of texto.match(RE_CORREO) || []) { const c = normCorreo(m).replace(/[.]+$/, ''); if (!vistos.has(c)) { vistos.add(c); out.push(c); } }
  return out;
}

const ymd = (v) => {
  const s = String(v || '').trim(); let m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  m = s.match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? `${m[1]}-${m[2]}-${m[3]}` : '';
};
const correosDeServicio = (s) => {
  const out = new Set(); const add = (v) => { const c = normCorreo(v); if (c.includes('@')) out.add(c); };
  add(s?.correo); add(s?.email); add(s?.usuario);
  for (const p of Array.isArray(s?.perfiles) ? s.perfiles : []) { add(p?.correo); add(p?.email); }
  return out;
};

// Índice correo → conexiones, a partir de las filas ya leídas (separado de Firestore para poder probarlo).
export function indexar({ clientes = [], alianzaClientes = [], alianzas = {}, vipExtras = [], inventario = [] } = {}, buscados) {
  const idx = new Map();
  const agregar = (correo, fila) => {
    if (buscados && !buscados.has(correo)) return;
    const a = idx.get(correo) || []; const k = `${fila.origen}|${fila.cliente}|${fila.plataforma}`;
    if (!a.some((x) => `${x.origen}|${x.cliente}|${x.plataforma}` === k)) a.push(fila);
    idx.set(correo, a);
  };
  for (const c of clientes) {
    for (const s of Array.isArray(c?.servicios) ? c.servicios : []) {
      if (!s || s.eliminado === true || s.baja === true || /baja|no.?renov/i.test(String(s.estado || ''))) continue;
      const vendedor = nombrePublico(s.vendedor || c.vendedor || 'Sin vendedor');
      for (const correo of correosDeServicio(s)) agregar(correo, { origen: 'Sublicuentas', vendedor, cliente: String(c.nombre || 'Cliente').slice(0, 80), telefono: String(c.telefono || '').slice(0, 20), plataforma: String(s.plataformaNombre || s.plataforma || ''), vence: ymd(s.fechaRenovacion) });
    }
  }
  for (const c of alianzaClientes) {
    const marca = String(alianzas[c?.allianceId] || c?.allianceId || 'Alianza');
    for (const s of Array.isArray(c?.servicios) ? c.servicios : []) {
      if (!s || s.eliminado === true || s.baja === true) continue;
      for (const correo of correosDeServicio(s)) agregar(correo, { origen: marca, vendedor: marca, cliente: String(c.nombre || 'Cliente').slice(0, 80), telefono: String(c.telefono || '').slice(0, 20), plataforma: String(s.plataformaNombre || s.plataforma || ''), vence: ymd(s.fechaRenovacion) });
    }
  }
  for (const x of vipExtras) {
    if (['reemplazado', 'baja'].includes(String(x?.estadoSeguimiento || ''))) continue;
    const correo = normCorreo(x?.correo); if (!correo.includes('@')) continue;
    for (const t of Array.isArray(x.asignacionesTelegram) ? x.asignacionesTelegram : []) if (t && t.nombre) agregar(correo, { origen: 'Bot Telegram', vendedor: nombrePublico(t.vendedor || 'Bot'), cliente: String(t.nombre).slice(0, 80), telefono: '', plataforma: 'Netflix extra', vence: ymd(t.vence || t.fechaRenovacion) });
  }
  for (const u of inventario) {
    const correo = normCorreo(u?.correo); if (!correo.includes('@')) continue;
    for (const c of Array.isArray(u.clientes) ? u.clientes : []) if (c && c.nombre) agregar(correo, { origen: 'Bodega', vendedor: nombrePublico(c.vendedor || ''), cliente: String(c.nombre).slice(0, 80), telefono: '', plataforma: String(u.plataforma || ''), vence: ymd(c.fechaRenovacion || c.vence) });
  }
  return idx;
}

// Resultado por correo, en el orden de la lista subida.
export function cruzar(correos, idx) {
  const filas = correos.map((correo) => { const con = idx.get(correo) || []; return { correo, conectado: con.length > 0, conexiones: con }; });
  const conectados = filas.filter((f) => f.conectado).length;
  const porOrigen = {};
  for (const f of filas) for (const o of new Set(f.conexiones.map((c) => c.origen))) porOrigen[o] = (porOrigen[o] || 0) + 1;
  return { total: filas.length, conectados, libres: filas.length - conectados, porOrigen, filas };
}

export async function cruceCorreos(db, entrada) {
  const correos = extraerCorreos(entrada);
  if (!correos.length) return { ok: false, error: 'No encontré correos en la lista.' };
  if (correos.length > MAX_CORREOS) return { ok: false, error: `Suba hasta ${MAX_CORREOS} correos por vez (llegaron ${correos.length}).` };
  const buscados = new Set(correos);
  const leer = async (col, q) => { try { return (await (q || db.collection(col)).get()).docs.map((d) => ({ id: d.id, ...(d.data() || {}) })); } catch (_) { return []; } };
  const [clientes, alianzaClientes, alzDocs, vipExtras, inventario] = await Promise.all([
    leer('clientes'), leer('alianza_clientes'), leer('alianzas'), leer('fin_vip_extras'), leer('inventario'),
  ]);
  const alianzas = {}; for (const a of alzDocs) alianzas[a.id] = String(a.nombre || a.marca || a.id);
  const r = cruzar(correos, indexar({ clientes, alianzaClientes, alianzas, vipExtras, inventario }, buscados));
  return { ok: true, ...r, revisadoAt: new Date().toISOString() };
}

export default { extraerCorreos, indexar, cruzar, cruceCorreos, normCorreo, nombrePublico, MAX_CORREOS };
