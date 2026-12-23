// api/alianza.js · R213 — ETAPA B (Publinexthn): ÚNICA puerta de datos de una alianza. POST { accion, ... }.
// --------------------------------------------------------------------------------------------------------------
// · Diana (rol alianza_publinexthn) entra con el token «alz1.…» de api/_alianza-sesion.js. Ve y escribe SOLO lo de
//   su alianza: el allianceId sale de la sesión, nunca del cuerpo de la petición. Un documento de otra alianza o de
//   Sublicuentas responde «No existe» (404), igual que uno que no existe, para no revelar nada.
// · Sublicuentas (supervisor, token de Firebase) ve TODO de todas las alianzas, en consulta, y puede cerrar sesiones.
//   Ningún otro usuario de Sublichat entra aquí.
// · Colecciones propias: alianza_clientes, alianza_operaciones (idempotencia), alianza_auditoria, alianzas/{id}.
//   No lee ni escribe clientes, finanzas, bancos ni Control Maestro de Sublicuentas.
'use strict';
const admin = require('firebase-admin');
const ALZ = require('./_alianza-sesion.js');
const PERMISOS = require('./_permisos.js');
const M = require('./_alianza-motor.js'); // R212 · motor del 50/50 (centavos)
const SST = require('./_sorteo-estilo.js'); // R229 · temas, emojis y premios de todo tipo en los sorteos

function getApp() {
  if (admin.apps.length) return admin.app();
  const projectId = process.env.FIREBASE_PROJECT_ID, clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
  const privateKey = String(process.env.FIREBASE_PRIVATE_KEY || '').replace(/\\n/g, '\n');
  if (!projectId || !clientEmail || !privateKey) throw new Error('Faltan credenciales Firebase.');
  return admin.initializeApp({ credential: admin.credential.cert({ projectId, clientEmail, privateKey }) });
}

const C = { AJU: 'alianza_ajustes', CLI: 'alianza_clientes', OPS: 'alianza_operaciones', AUD: 'alianza_auditoria', ALZ: 'alianzas', SES: ALZ.COL, COB: 'alianza_cobros', COR: 'alianza_cortes', PED: 'alianza_pedidos', COM: 'alianza_combos', CAR: 'alianza_cargos', SOR: 'alianza_sorteos', LOT: 'alianza_lotes', AVI: 'alianza_avisos', TG: 'alianza_telegram', TGT: 'alianza_tg_tokens', MOV: 'alianza_movimientos', CTA: 'alianza_cuentas' };
const txt = (v, n = 200) => String(v == null ? '' : v).replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, n);
const idSeguro = (v) => /^[A-Za-z0-9_-]{1,80}$/.test(String(v || '')) ? String(v) : '';
// Teléfono con código de país (Honduras y otros). Solo dígitos y un «+» inicial; vacío si no parece teléfono.
function telefono(v) {
  const s = txt(v, 30).replace(/[\s().-]/g, '');
  if (!s) return '';
  return /^\+?\d{7,15}$/.test(s) ? (s.startsWith('+') ? s : (s.length === 8 ? '+504' + s : '+' + s)) : null;
}
const CAMPOS_CLIENTE = ['nombre', 'telefono', 'notas', 'estado'];
const ESTADOS_CLIENTE = ['activo', 'inactivo'];
const aYmdF = (f) => { const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(String(f || '')); return m ? `${m[3]}-${m[2]}-${m[1]}` : ''; };
// R238 · resumen de los servicios de la ficha para «Registrar cobro» (solo plataforma, vence y precio; nunca correo ni clave)
const resumenServicios = (d) => (Array.isArray(d.servicios) ? d.servicios : []).map((sv) => ({ plataforma: sv.plataformaNombre || sv.plataforma || '', vence: aYmdF(sv.fechaRenovacion) || null, precio: sv.precioReferenciaCentavos ? (sv.precioReferenciaCentavos / 100).toFixed(2) : '', correo: String(sv.correo || '').slice(0, 120) })).filter((x) => x.plataforma); // R247 · solo el correo, para buscar en qué cuenta está el cliente
const vista = (id, d) => ({ id, codigo: d.codigo, allianceId: d.allianceId, nombre: d.nombre, telefono: d.telefono || '', notas: d.notas || '', estado: d.estado || 'activo', creadoAt: d.creadoAt, actualizadoAt: d.actualizadoAt || null, servicios: resumenServicios(d) });

// ------------------------------------------------------------------ quién llama
async function resolverActor(db, req, { verifyIdToken, env } = {}) {
  const auth = String((req.headers || {}).authorization || '');
  const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
  if (!token) return { ok: false, status: 401, error: 'Sesión requerida.' };
  if (ALZ.esTokenAlianza(token)) return ALZ.verificarSesion(db, token, { env });
  let user;
  try { user = await verifyIdToken(token); } catch (_) { return { ok: false, status: 401, error: 'Sesión inválida o vencida.' }; }
  // Un token de Firebase con rol de alianza no debería existir (login no los emite); si aparece, se rechaza.
  if (ALZ.esRolAlianza(user.role)) return { ok: false, status: 403, error: 'Use el acceso de la alianza.' };
  if (!PERMISOS.esSupervisor(user)) return { ok: false, status: 403, error: 'Solo Sublicuentas consulta las alianzas.' };
  return { ok: true, actor: { tipo: 'sublicuentas', usuario: PERMISOS.claveUsuario(user), allianceId: null } };
}

// ------------------------------------------------------------------ R229 · Diana ES Publinexthn
// Todo lo que en Sublicuentas está a nombre de la socia (vendedor «Diana») pasa a la cartera de Publinexthn: lo actual
// y lo que entre después. Se COPIA (Sublicuentas no pierde ni borra nada), es idempotente (huella por cliente + compra) y
// no crea cobros: igual que el Excel, son servicios vigentes que solo cuentan en cortes cuando se cobren desde el inicio.
// Teléfonos no se pasan (misma regla del Excel). Correo y clave van SOLO a la ficha del cliente, nunca a avisos ni lotes.
const SOCIAS_ALIANZA = Object.freeze({ publinexthn: ['diana'] });
const normVend = (v) => String(v || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
const huellaSocia = (k) => require('crypto').createHash('sha256').update(String(k)).digest('hex').slice(0, 32);
const ymdDeDmy = (f) => { const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(String(f || '').trim()); return m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : (/^\d{4}-\d{2}-\d{2}/.test(String(f || '')) ? String(f).slice(0, 10) : ''); };
function esDeSocia(aid, s = {}, c = {}) {
  const socias = SOCIAS_ALIANZA[aid] || [];
  const v = normVend(s.vendedor_norm || s.vendedor || c.vendedor_norm || c.vendedor || (Array.isArray(c.vendedores) ? c.vendedores[0] : ''));
  return socias.some((x) => v === x || v.startsWith(x + ' '));
}
async function planSocia(db, aid) {
  const [subli, propios] = await Promise.all([db.collection('clientes').get(), db.collection(C.CLI).where('allianceId', '==', aid).get()]);
  const cl = propios.docs.map((d) => ({ id: d.id, ref: d.ref || db.collection(C.CLI).doc(d.id), ...(d.data() || {}) })).filter((c) => c.allianceId === aid);
  const ya = new Set(cl.flatMap((c) => (c.servicios || []).map((x) => x.claveImport).filter(Boolean)));
  const dondeEsta = new Map(); cl.forEach((c) => (c.servicios || []).forEach((x, i) => { if (x.claveImport && x.origen === 'sublicuentas') dondeEsta.set(x.claveImport, { c, i }); }));
  const personas = [], cambios = new Map(); // cambios: renovaciones, cuenta o clave nuevas en Sublicuentas → se actualizan en la copia
  for (const d of subli.docs) {
    const c = d.data() || {}; if (c.archivado === true || c.eliminado === true) continue;
    const svs = (Array.isArray(c.servicios) ? c.servicios : []).map((s, i) => ({ s: s || {}, i })).filter(({ s }) => s.archivado !== true && esDeSocia(aid, s, c));
    if (!svs.length) continue;
    const nuevos = svs.map(({ s, i }) => {
      const id = String(s.compraId || i), clave = huellaSocia(`subli:${d.id}:${id}`);
      const p0 = (Array.isArray(s.perfiles) && s.perfiles[0]) || {};
      const vence = ymdDeDmy(s.fechaRenovacion);
      const precio = Number(String(s.precio == null ? '' : s.precio).replace(/[^0-9.]/g, ''));
      return { clave, servicio: { plataforma: String(s.plataforma || '').slice(0, 60), plataformaNombre: String(s.plataformaNombre || s.plataforma || '').slice(0, 60), fechaRenovacion: vence ? `${vence.slice(8, 10)}/${vence.slice(5, 7)}/${vence.slice(0, 4)}` : '', diaPago: vence ? Number(vence.slice(8, 10)) : null,
        correo: String(s.correo || p0.correo || '').slice(0, 120), clave: String(s.clave || s.password || s.contrasena || p0.clave || '').slice(0, 120), perfil: String(p0.nombre || s.perfil || '').slice(0, 60), nombrePerfil: String(p0.nombre || s.perfil || c.nombre || '').slice(0, 60), pinPerfil: String(s.pinPerfil || p0.pin || '').slice(0, 12), dispositivo: String(p0.dispositivo || s.dispositivo || '').slice(0, 10),
        precioReferenciaCentavos: Number.isFinite(precio) && precio > 0 ? Math.round(precio * 100) : null, origen: 'sublicuentas', clienteSubliId: d.id, compraIdSubli: id, claveImport: clave } };
    });
    for (const x of nuevos) {
      const e = dondeEsta.get(x.clave); if (!e) continue;
      const act = e.c.servicios[e.i], campos = ['fechaRenovacion', 'diaPago', 'correo', 'clave', 'perfil', 'pinPerfil', 'dispositivo', 'plataforma', 'plataformaNombre'].filter((k) => String(act[k] == null ? '' : act[k]) !== String(x.servicio[k] == null ? '' : x.servicio[k]) && !(k === 'clave' && !x.servicio.clave));
      if (campos.length) { const lst = cambios.get(e.c.id) || { c: e.c, cambios: [] }; lst.cambios.push({ i: e.i, datos: Object.fromEntries(campos.map((k) => [k, x.servicio[k]])) }); cambios.set(e.c.id, lst); }
    }
    nuevos.splice(0, nuevos.length, ...nuevos.filter((x) => !ya.has(x.clave)));
    if (nuevos.length) personas.push({ clienteSubliId: d.id, nombre: String(c.nombre || 'Cliente').slice(0, 80), codigoSubli: String(c.codigo || c.codigoCliente || '').slice(0, 30), nuevos });
  }
  const loteId = 'subli-' + huellaSocia(personas.flatMap((p) => p.nuevos.map((x) => x.clave)).sort().join('|')).slice(0, 16);
  return { personas, cl, loteId, servicios: personas.reduce((a, p) => a + p.nuevos.length, 0), cambios: [...cambios.values()], actualizados: [...cambios.values()].reduce((a, x) => a + x.cambios.length, 0) };
}
// Vista previa SIN correos ni claves.
const resumenSocia = (p) => ({ loteId: p.loteId, clientes: p.personas.length, servicios: p.servicios, actualizados: p.actualizados || 0, lista: p.personas.slice(0, 300).map((x) => ({ nombre: x.nombre, codigoSubli: x.codigoSubli, servicios: x.nuevos.map((n) => ({ plataforma: n.servicio.plataformaNombre || n.servicio.plataforma, vence: n.servicio.fechaRenovacion, conAcceso: !!(n.servicio.correo || n.servicio.clave) })) })) });
async function aplicarSocia(db, aid, actor, ahora, p) {
  let actualizados = 0;
  for (let i = 0; i < (p.cambios || []).length; i += 150) { // renovaciones y cambios de cuenta hechos en Sublicuentas
    await db.runTransaction(async (tx) => {
      for (const x of p.cambios.slice(i, i + 150)) {
        const svs = (x.c.servicios || []).slice(); x.cambios.forEach((k) => { svs[k.i] = { ...svs[k.i], ...k.datos, sincronizadoAt: ahora }; actualizados++; });
        x.c.servicios = svs; tx.set(x.c.ref, { servicios: svs, actualizadoAt: ahora }, { merge: true });
      }
    });
  }
  if (!p.servicios) return { clientesNuevos: 0, clientesExistentes: 0, servicios: 0, fichas: 0, actualizados };
  const norm = (x) => normVend(x);
  const porSubli = new Map(p.cl.filter((c) => c.clienteSubliId).map((c) => [c.clienteSubliId, c]));
  const porNombre = new Map(p.cl.map((c) => [norm(c.nombre), c]));
  const alzRef = db.collection(C.ALZ).doc(aid);
  let creados = 0, reutilizados = 0, fichas = 0;
  for (let i = 0; i < p.personas.length; i += 150) {
    const tanda = p.personas.slice(i, i + 150);
    await db.runTransaction(async (tx) => {
      const a = await tx.get(alzRef); let n = Number(((a.exists && a.data()) || {}).contadorClientes || 0);
      const prefijo = (ALZ.MARCAS[aid] || {}).prefijo || 'ALZ';
      for (const x of tanda) {
        const ex = porSubli.get(x.clienteSubliId) || porNombre.get(norm(x.nombre)) || null;
        const svs = x.nuevos.map((v) => ({ ...v.servicio, compraId: `subli-${x.clienteSubliId}-${v.servicio.compraIdSubli}`.slice(0, 120), loteId: p.loteId, importadoAt: ahora }));
        const ref = ex ? ex.ref : db.collection(C.CLI).doc();
        let token = ex ? ex.tokenAcceso || '' : '';
        if (svs.some((v) => v.correo || v.clave) && !token) { token = require('crypto').randomBytes(16).toString('base64url'); tx.set(db.collection('enlaces').doc(token), { tipo: 'beneficiario', beneficiarioKey: 'titular', coleccion: C.CLI, allianceId: aid, clienteId: ref.id, activo: true, creadoAt: ahora, creadoPorLote: p.loteId }); fichas++; }
        if (ex) { const todos = [...(ex.servicios || []), ...svs]; ex.servicios = todos; tx.set(ref, { servicios: todos, clienteSubliId: ex.clienteSubliId || x.clienteSubliId, ...(token ? { tokenAcceso: token } : {}), estado: 'activo', actualizadoAt: ahora }, { merge: true }); reutilizados++; }
        else { n += 1; const nuevo = { codigo: `${prefijo}-${String(n).padStart(4, '0')}`, codigoAnterior: x.codigoSubli || '', allianceId: aid, nombre: x.nombre, telefono: '', notas: 'Pasado desde Sublicuentas (vendedor Diana).', estado: 'activo', servicios: svs, clienteSubliId: x.clienteSubliId, ...(token ? { tokenAcceso: token } : {}), creadoAt: ahora, creadoPor: actor.usuario, creadoPorLote: p.loteId };
          tx.set(ref, nuevo); creados++; const reg = { id: ref.id, ref, ...nuevo }; porSubli.set(x.clienteSubliId, reg); porNombre.set(norm(x.nombre), reg); }
      }
      tx.set(alzRef, { contadorClientes: n }, { merge: true });
    });
  }
  const resumen = { clientesNuevos: creados, clientesExistentes: reutilizados, servicios: p.servicios, fichas, actualizados, origen: 'sublicuentas' };
  const loteRef = db.collection(C.LOT).doc(`${aid}_${p.loteId}`);
  await db.runTransaction(async (tx) => {
    tx.set(loteRef, { allianceId: aid, loteId: p.loteId, tipo: 'socia', estado: 'aplicado', resumen, creadoAt: ahora, creadoPor: actor.usuario });
    tx.set(db.collection(C.ALZ).doc(aid), { sociaSync: { at: ahora, por: actor.usuario, auto: true } }, { merge: true });
    auditar(tx, db, actor, { allianceId: aid, accion: 'traer_socia', objetivo: `${C.LOT}/${loteRef.id}`, despues: resumen }, ahora);
  });
  return resumen;
}
// Lo que entre después: al abrir «Mis clientes» (Diana o Sublicuentas) se pasa solo lo nuevo, como máximo cada 10 minutos,
// y solo después de que Sublicuentas confirmó la primera vez (sociaSync.auto).
async function sincronizarSociaAuto(db, aid, actor, ahora) {
  try {
    if (!SOCIAS_ALIANZA[aid]) return null;
    const a = await db.collection(C.ALZ).doc(aid).get(); const st = ((a.exists && a.data()) || {}).sociaSync || {};
    if (!st.auto || (st.revisadoAt && Date.parse(ahora) - Date.parse(st.revisadoAt) < 10 * 60000)) return null;
    await db.collection(C.ALZ).doc(aid).set({ sociaSync: { ...st, revisadoAt: ahora } }, { merge: true });
    const p = await planSocia(db, aid); if (!p.servicios && !p.actualizados) return null;
    return aplicarSocia(db, aid, { ...actor, usuario: `${actor.usuario || 'auto'} (automático)` }, ahora, p);
  } catch (_) { return null; } // nunca bloquea la lista
}

// Documento visible para el actor, o null (no existe / de otra alianza: misma respuesta).
async function leerPropio(db, col, id, actor) {
  const sid = idSeguro(id);
  if (!sid) return null;
  const snap = await db.collection(col).doc(sid).get();
  if (!snap.exists) return null;
  const d = snap.data() || {};
  if (actor.allianceId && d.allianceId !== actor.allianceId) return null; // alianza, o Sublicuentas trabajando en nombre de una alianza
  return { id: sid, ref: db.collection(col).doc(sid), data: d };
}

// R218 · Avisos para Telegram: se guardan en la MISMA transacción; el bot los envía (sublicuentas-tg-bot · index_41).
// Nunca llevan claves ni datos de pago. para: 'sublicuentas' | 'alianza'.
function avisar(tx, db, { para, allianceId, tipo, texto, ref = '' }, ahora) {
  tx.set(db.collection(C.AVI).doc(), { para, allianceId, tipo, texto: String(texto || '').slice(0, 900), ref: String(ref || '').slice(0, 120), estado: 'pendiente', creadoAt: ahora });
}
const L$ = (c) => M.aLempiras(c);

function auditar(tx, db, actor, ev, ahora) {
  tx.set(db.collection(C.AUD).doc(), { allianceId: ev.allianceId || actor.allianceId, actorTipo: actor.tipo, actorUsuario: actor.usuario, sid: actor.sid || null, at: ahora, ...ev });
}

// R214 · Asienta un corte CERRADO en el libro de Sublicuentas (cuenta por cobrar a la alianza). Idempotente y reintentable.
async function asentarEnLibro(db, corteRef, ahora) {
  const d = ((await corteRef.get()).data()) || {};
  if (d.libro && d.libro.estado === 'asentado') return d.libro;
  let l;
  if (!(d.aPagarCentavos > 0)) l = { estado: 'sin_monto', at: ahora };
  else {
    try {
      const { registrarCorteAlianzaEnLibro } = await import('./finanzas.js');
      const out = await registrarCorteAlianzaEnLibro(db, { corteId: corteRef.id, allianceId: d.allianceId, nombre: (ALZ.MARCAS[d.allianceId] || {}).nombre || d.allianceId,
        montoLempiras: Number((d.aPagarCentavos / 100).toFixed(2)), fecha: M.hoyHN(new Date(d.cerradoAt || ahora)) });
      l = out && out.ok ? { estado: 'asentado', operacionId: out.operacionId, cuentaPorCobrarId: out.cuentaId || '', at: ahora } : { estado: 'error', error: txt(out && out.error, 200), at: ahora };
    } catch (e) { l = { estado: 'error', error: txt(e && e.message, 200), at: ahora }; }
  }
  await corteRef.set({ libro: l }, { merge: true });
  return l;
}

// ------------------------------------------------------------------ núcleo (sin red; las pruebas lo llaman directo)
async function handleAlianza(db, actor, b, res, { ahora = new Date().toISOString() } = {}) {
  const accion = txt(b.accion, 40);
  // R217 · Sublicuentas también puede crear clientes y ventas PARA Diana (quedan «pendiente de pago Diana»),
  // confirmar sus pagos y anular ventas pendientes. Trabaja «en nombre» de la alianza indicada; todo queda en bitácora.
  const COMPARTIDAS = ['crear_cliente', 'entregar_cuenta', 'reemplazar_cuenta', 'registrar_cobro', 'confirmar_cobros', 'anular_cobro', 'guardar_sorteo', 'publicar_sorteo', 'realizar_sorteo']; // R222 · sorteos también
  if (actor.tipo === 'sublicuentas' && COMPARTIDAS.includes(accion)) {
    const aid = idSeguro(b.allianceId);
    if (!ALZ.MARCAS[aid]) return res.status(400).json({ ok: false, error: 'Falta alianza.' });
    actor = { ...actor, allianceId: aid };
  }
  const ok = (d) => res.status(200).json({ ok: true, ...d });
  const no = (status, error) => res.status(status).json({ ok: false, error });
  const esAlianza = actor.tipo === 'alianza';
  const soloAlianza = () => (esAlianza ? null : no(403, 'Solo la alianza modifica sus datos.'));
  const soloSub = () => (!esAlianza ? null : no(403, 'Acción solo para Sublicuentas.'));

  if (accion === 'sesion') {
    const marca = esAlianza ? (ALZ.MARCAS[actor.allianceId] || { nombre: actor.allianceId }) : null;
    return ok({ tipo: actor.tipo, usuario: actor.usuario, allianceId: actor.allianceId, marca: marca && marca.nombre });
  }

  if (accion === 'salir') {
    if (!esAlianza) return ok({ cerrada: false });
    await ALZ.revocarSesion(db, actor.sid, actor.usuario);
    return ok({ cerrada: true });
  }

  if (accion === 'listar_clientes') {
    // Alianza: SIEMPRE su allianceId (b.allianceId se ignora). Sublicuentas: todas, o una si la pide.
    const filtro = esAlianza ? actor.allianceId : (b.allianceId ? idSeguro(b.allianceId) : null);
    if (filtro && ALZ.MARCAS[filtro]) await sincronizarSociaAuto(db, filtro, actor, ahora); // R229 · lo nuevo de Diana en Sublicuentas
    const q = filtro ? db.collection(C.CLI).where('allianceId', '==', filtro) : db.collection(C.CLI);
    const snap = await q.get();
    const clientes = snap.docs.map((d) => vista(d.id, d.data() || {}))
      .filter((c) => !esAlianza || c.allianceId === actor.allianceId) // doble candado
      .sort((a, b2) => String(a.codigo).localeCompare(String(b2.codigo)));
    return ok({ clientes, total: clientes.length });
  }

  if (accion === 'ver_cliente') {
    const doc = await leerPropio(db, C.CLI, b.id, actor);
    if (!doc) return no(404, 'No existe.');
    return ok({ cliente: vista(doc.id, doc.data) });
  }

  if (accion === 'crear_cliente') {
    const operationId = idSeguro(b.operationId);
    if (!operationId || operationId.length < 8) return no(400, 'Falta operationId.');
    const nombre = txt(b.nombre, 80);
    if (!nombre) return no(400, 'Escriba el nombre del cliente.');
    const tel = telefono(b.telefono);
    if (tel === null) return no(400, 'Teléfono no válido. Use solo números, con código de país si no es de Honduras.');
    const opRef = db.collection(C.OPS).doc(`${actor.allianceId}_${operationId}`);
    const alzRef = db.collection(C.ALZ).doc(actor.allianceId);
    const r = await db.runTransaction(async (tx) => {
      const op = await tx.get(opRef);
      if (op.exists) return { duplicado: true, ...(op.data() || {}) };
      const alz = await tx.get(alzRef);
      const n = Number(((alz.exists && alz.data()) || {}).contadorClientes || 0) + 1;
      const prefijo = (ALZ.MARCAS[actor.allianceId] || {}).prefijo || 'ALZ';
      const codigo = `${prefijo}-${String(n).padStart(4, '0')}`;
      const ref = db.collection(C.CLI).doc();
      const datos = { codigo, allianceId: actor.allianceId, nombre, telefono: tel, notas: txt(b.notas, 500), estado: 'activo', creadoAt: ahora, creadoPor: actor.usuario };
      tx.set(ref, datos);
      tx.set(alzRef, { contadorClientes: n, actualizadoAt: ahora }, { merge: true });
      tx.set(opRef, { clienteId: ref.id, codigo, accion: 'crear_cliente', at: ahora });
      auditar(tx, db, actor, { accion: 'crear_cliente', objetivo: `${C.CLI}/${ref.id}`, antes: null, despues: datos, operationId }, ahora);
      return { duplicado: false, clienteId: ref.id, codigo };
    });
    return ok(r);
  }

  if (accion === 'actualizar_cliente') {
    const bloqueo = soloAlianza(); if (bloqueo) return bloqueo;
    const operationId = idSeguro(b.operationId);
    if (!operationId || operationId.length < 8) return no(400, 'Falta operationId.');
    const doc = await leerPropio(db, C.CLI, b.id, actor);
    if (!doc) return no(404, 'No existe.');
    const cambios = {};
    for (const k of CAMPOS_CLIENTE) {
      if (!(k in (b.cambios || {}))) continue;
      const v = b.cambios[k];
      if (k === 'nombre') { const n = txt(v, 80); if (!n) return no(400, 'El nombre no puede quedar vacío.'); cambios.nombre = n; }
      if (k === 'telefono') { const t = telefono(v); if (t === null) return no(400, 'Teléfono no válido.'); cambios.telefono = t; }
      if (k === 'notas') cambios.notas = txt(v, 500);
      if (k === 'estado') { if (!ESTADOS_CLIENTE.includes(v)) return no(400, 'Estado no válido.'); cambios.estado = v; } // nunca se borra un cliente
    }
    if (!Object.keys(cambios).length) return no(400, 'Nada que cambiar.');
    const opRef = db.collection(C.OPS).doc(`${actor.allianceId}_${operationId}`);
    const r = await db.runTransaction(async (tx) => {
      const op = await tx.get(opRef);
      if (op.exists) return { duplicado: true };
      const antes = {}; for (const k of Object.keys(cambios)) antes[k] = doc.data[k] ?? null;
      tx.set(doc.ref, { ...cambios, actualizadoAt: ahora, actualizadoPor: actor.usuario }, { merge: true });
      tx.set(opRef, { clienteId: doc.id, accion: 'actualizar_cliente', at: ahora });
      auditar(tx, db, actor, { accion: 'actualizar_cliente', objetivo: `${C.CLI}/${doc.id}`, antes, despues: cambios, operationId }, ahora);
      return { duplicado: false };
    });
    return ok({ ...r, clienteId: doc.id });
  }

  if (accion === 'listar_sesiones') {
    const bloqueo = soloSub(); if (bloqueo) return bloqueo;
    const snap = await db.collection(C.SES).get();
    const sesiones = snap.docs.map((d) => { const s = d.data() || {}; return { sid: d.id, usuario: s.usuario, allianceId: s.allianceId, creadaAt: s.creadaAt, venceAt: s.venceAt, revocada: !!s.revocada }; })
      .filter((s) => !s.revocada && s.venceAt > ahora);
    return ok({ sesiones });
  }

  if (accion === 'revocar_sesion') {
    const bloqueo = soloSub(); if (bloqueo) return bloqueo;
    const sid = idSeguro(b.sid);
    if (!sid) return no(400, 'Falta la sesión.');
    const hecho = await ALZ.revocarSesion(db, sid, actor.usuario);
    if (!hecho) return no(404, 'No existe.');
    await db.runTransaction(async (tx) => auditar(tx, db, actor, { allianceId: null, accion: 'revocar_sesion', objetivo: `${C.SES}/${sid}` }, ahora));
    return ok({ revocada: true });
  }


  // ================================================================ R214 · ETAPA C — cobros, costos y cortes
  // Montos en centavos enteros (motor). Diana registra y confirma sus cobros; el costo de cada cuenta lo pone y
  // corrige Sublicuentas (tabla por plataforma, editable); Diana cierra su corte el 15 y el último día del mes y en
  // ese momento, y no antes, el monto a pagar entra al libro de Sublicuentas como cuenta por cobrar a la alianza.
  const hoy = M.hoyHN(new Date(ahora));
  const alianzaDe = () => (esAlianza ? actor.allianceId : idSeguro(b.allianceId));
  const L = (c) => (c == null ? null : M.aLempiras(c));
  const claveP = (p) => txt(p, 60).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const centavos = (v, campo) => { try { const c = M.aCentavos(v); if (c < 0) throw new Error(); return c; } catch (_) { const e = new Error(`${campo} no válido.`); e.publico = e.message; throw e; } };
  const fechaOk = (f) => { const s = txt(f, 10) || hoy; try { M.periodoCorte(s); } catch (_) { return null; } return s > hoy ? null : s; };
  // R228 · la alianza empieza en MARCAS[id].inicio (Publinexthn: 01/12/2026). Antes no hay corte, y un cobro de antes no entra:
  // ese dinero ya era de Diana. El corte «actual» antes del inicio es el primero (01–15 de diciembre).
  const inicioDe = (aid) => ALZ.inicioAlianza(aid);
  const perActual = (aid) => M.periodoCorte(hoy < inicioDe(aid) ? inicioDe(aid) : hoy);
  const antesDelInicio = (aid, per) => per.fin < inicioDe(aid);
  const fmtIni = (aid) => inicioDe(aid).split('-').reverse().join('/');
  const vistaCobro = (id, d) => ({ id, clienteId: d.clienteId, clienteCodigo: d.clienteCodigo || '', clienteNombre: d.clienteNombre || '', plataforma: d.plataforma, tipo: d.tipo || 'nueva', vence: d.vence || null, canal: d.canal || '', comboId: d.comboId || null, origen: d.origen || 'alianza', banco: d.banco || '', pagos: Array.isArray(d.pagos) ? d.pagos.map((x) => ({ banco: x.banco, monto: L(x.centavos) })) : null, pedidoId: d.pedidoId || null, entregaCompraId: d.entregaCompraId || null, anulado: !!d.anulado, cuentaRef: d.cuentaRef || '',
    precio: L(d.ingresoCentavos), costo: L(d.costoCentavos), costoVerificado: !!d.costoVerificado, cobrado: !!d.cobroConfirmado, fechaCobro: d.fechaCobro || null, periodoId: d.periodoId || null, corteId: d.corteId || null,
    // R253 · plan de tabla: lo que Diana le da a Sublicuentas por esta venta y lo que le queda a ella (nunca el costo real de Sublicuentas)
    cuenta: d.cuentaCorreo || '', deTabla: d.costoOrigen === 'tabla_diana', tablaProducto: d.tablaProducto || null, meses: d.meses || null, paraSublicuentas: d.costoCentavos != null && d.costoVerificado ? L(d.costoCentavos) : null, miGanancia: d.costoCentavos != null && d.costoVerificado ? L(d.ingresoCentavos - d.costoCentavos) : null });
  // ================================================================ R253 · TABLA DE PRECIOS DE DIANA (plan nuevo)
  // Diana vende al precio que quiera; por cada venta le paga a Sublicuentas el precio de esta tabla: perfiles, IPTV y Spotify
  // × meses (también Canva, Duolingo, Gemini, ChatGPT y Eleven Reader); por activación/serial una vez por venta: Open English, Office, 365
  // y McAfee; ViX por plan de 3 meses.
  // Ese precio es el «costo» de la venta para ella, y TODA la ganancia (venta − tabla) es de ella. Se aplica a los cobros que no
  // están en un corte cerrado; al cerrar, el precio usado queda guardado en el cobro y en la instantánea. Sublicuentas puede
  // cambiar cada precio (bitácora). Lo que no está en la tabla sigue como antes (costo + reparto).
  const PLAN_TABLA = true;
  const TABLA_DIANA = [
    { k: 'vip75', n: 'Netflix VIP (cuenta de L70)', c: 7500, u: 'mes' }, { k: 'vip80', n: 'Netflix VIP (cuenta de L76)', c: 8000, u: 'mes' },
    { k: 'disney', n: 'Disney+', c: 3000, u: 'mes', re: /disney/ }, { k: 'hbo', n: 'HBO Max', c: 3000, u: 'mes', re: /hbo|^max\b/ },
    { k: 'prime', n: 'Prime Video', c: 5000, u: 'mes', re: /prime|amazon/ }, { k: 'paramount', n: 'Paramount+', c: 5000, u: 'mes', re: /paramount/ },
    { k: 'crunchyroll', n: 'Crunchyroll', c: 3000, u: 'mes', re: /crunchy/ }, { k: 'vix', n: 'ViX (plan 3 meses)', c: 5000, u: 'plan', m: 3, re: /\bvix\b/ },
    { k: 'viki', n: 'Viki Rakuten', c: 6000, u: 'mes', re: /viki/ },
    { k: 'oleada3', n: 'Oleada TV · 3 pantallas', c: 12000, u: 'mes', re: /oleada.*(3|tres)/ }, { k: 'oleada1', n: 'Oleada TV · 1 pantalla', c: 6500, u: 'mes', re: /oleada/ },
    { k: 'icomplay', n: 'IPTV Icomplay · 5 pantallas', c: 10000, u: 'mes', re: /icomplay|icom/ }, { k: 'lion', n: 'IPTV Lion · 3 pantallas', c: 15000, u: 'mes', re: /lion/ },
    { k: 'stella', n: 'Stella TV · 3 dispositivos', c: 13000, u: 'mes', re: /stella/ }, { k: 'spotify', n: 'Spotify', c: 8000, u: 'mes', re: /spotify/ },
    { k: 'canva', n: 'Canva Edu', c: 3000, u: 'mes', re: /canva/ },
    { k: 'office2021', n: 'Office 2021', c: 20000, u: 'plan', re: /office.*2021|2021/ }, { k: 'm365', n: 'Microsoft 365', c: 25000, u: 'plan', re: /microsoft|365|office/ },
    { k: 'mcafee3', n: 'Antivirus McAfee · 3 dispositivos', c: 30000, u: 'plan', re: /mcafee.*(3|tres)/ }, { k: 'mcafee1', n: 'Antivirus McAfee · 1 dispositivo', c: 15000, u: 'plan', re: /mcafee|antivirus/ },
    { k: 'duolingo', n: 'Duolingo', c: 5000, u: 'mes', re: /duolingo/ }, { k: 'openenglish', n: 'Open English', c: 11000, u: 'plan', re: /open\s*english/ },
    { k: 'gemini', n: 'Gemini Plus', c: 6900, u: 'mes', re: /gemini/ }, { k: 'chatgpt', n: 'ChatGPT', c: 6900, u: 'mes', re: /chat\s*gpt|openai/ },
    { k: 'elevenreader', n: 'Eleven Reader', c: 2000, u: 'mes', re: /eleven/ },
  ];
  const tablaDianaDe = (alzData) => { const o = (alzData || {}).preciosDiana || {}; return TABLA_DIANA.map((t) => ({ ...t, c: Number.isInteger(o[t.k] && o[t.k].c) ? o[t.k].c : t.c })); };
  const normP = (p) => String(p || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\+/g, ' ');
  const esVip = (p) => platKey(p) === 'vipnetflix' || /netflix.*vip|vip.*netflix/.test(normP(p));
  // Producto de la tabla para una plataforma; Netflix VIP depende del costo de SU cuenta (L76 o más → L80; menos → L75).
  const productoTabla = (tabla, plat, costoCuenta) => {
    if (esVip(plat)) { if (costoCuenta == null) return null; return tabla.find((t) => t.k === (costoCuenta >= 7600 ? 'vip80' : 'vip75')); }
    if (/netflix/.test(normP(plat))) return null; // Netflix normal no es parte del plan
    const n = normP(plat); return tabla.find((t) => t.re && t.re.test(n)) || null;
  };
  const mesesDe = (x) => { if (Number.isInteger(x.meses) && x.meses > 0) return Math.min(x.meses, 24);
    const desde = x.fechaCobro || String(x.creadoAt || '').slice(0, 10); if (!x.vence || !desde) return 1;
    const d = Math.round((Date.parse(x.vence + 'T12:00:00Z') - Date.parse(desde + 'T12:00:00Z')) / 864e5); return Math.max(1, Math.min(24, Math.round(d / 30.4))); };
  const precioTabla = (tabla, plat, costoCuenta, meses) => { const t = productoTabla(tabla, plat, costoCuenta); if (!t) return null;
    const veces = t.u === 'mes' ? meses : Math.max(1, Math.round(meses / (t.m || meses || 1))); return { k: t.k, n: t.n, unidad: t.u, veces, centavos: t.c * veces }; };
  const aplicarTabla = (x, tabla, combos) => {
    if (x.corteId || x.costoOrigen === 'editado') return x; // cerrado, o Sublicuentas lo corrigió a mano
    if (x.deCuentaCompleta) return { ...x, costoRealCentavos: x.costoRealCentavos ?? x.costoCentavos ?? null, costoCentavos: 0, costoVerificado: true, costoOrigen: 'cuenta_completa', tablaProducto: 'Cuenta completa de ella', bpDiana: 10000 }; // R263 · perfil de una cuenta suya: ya la paga completa
    const meses = mesesDe(x);
    let pt = null;
    if (x.comboId) { const cb = combos.get(x.comboId); if (cb && Array.isArray(cb.items) && cb.items.length) { const ps = cb.items.map((it) => precioTabla(tabla, it, null, meses)); if (ps.every(Boolean)) pt = { k: 'combo', n: cb.nombre, veces: meses, centavos: ps.reduce((a2, q) => a2 + q.centavos, 0) }; } }
    else pt = precioTabla(tabla, x.plataforma, esVip(x.plataforma) ? (x.costoRealCentavos ?? x.costoCentavos ?? null) : null, meses);
    if (!pt) return x;
    return { ...x, costoRealCentavos: x.costoRealCentavos ?? x.costoCentavos ?? null, costoCentavos: pt.centavos, costoVerificado: true, costoOrigen: 'tabla_diana', tablaProducto: pt.n, tablaVeces: pt.veces, meses, bpDiana: 10000 };
  };
  const leerCobrosCrudos = async (allianceId) => (await db.collection(C.COB).where('allianceId', '==', allianceId).get()).docs.map((d) => ({ id: d.id, ...(d.data() || {}) })).filter((x) => x.allianceId === allianceId);
  const leerCobros = async (allianceId) => {
    const [xs, alz, cbs] = await Promise.all([leerCobrosCrudos(allianceId), db.collection(C.ALZ).doc(allianceId).get(), db.collection(C.COM).where('allianceId', '==', allianceId).get()]);
    const tabla = tablaDianaDe(alz.exists ? alz.data() : null), combos = new Map(cbs.docs.map((d) => [d.id, d.data() || {}]));
    // R278 · venta de un perfil en una cuenta completa de Diana: NO lleva tabla (la cuenta ya la paga completa en «Cuentas completas»).
    // Antes solo se marcaba si la cuenta ya era «completa» el día de la venta; las que se hicieron completas después se cobraban dos veces.
    const abiertos = xs.filter((x) => !x.corteId && !x.anulado && !x.deCuentaCompleta && x.costoOrigen !== 'editado');
    if (abiertos.length) {
      const ctas = (await db.collection(C.CTA).where('allianceId', '==', allianceId).get()).docs.map((d) => d.data() || {}).filter((c) => c.allianceId === allianceId && c.estado === 'activa');
      if (ctas.length) {
        const nk = (p) => String(p || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]/g, '');
        const fam = (p) => { const k = nk(p); return ['netflix', 'disney', 'hbo', 'max', 'prime', 'paramount', 'crunchyroll', 'vix', 'spotify', 'youtube', 'universal', 'viki', 'apple', 'canva', 'deezer'].find((f) => k.includes(f)) || k; };
        const comp = new Set(ctas.map((c) => `${fam(c.plataforma)}|${String(c.correo || '').toLowerCase()}`));
        const sinCorreo = abiertos.filter((x) => !x.cuentaCorreo && x.clienteId);
        const clis = new Map();
        if (sinCorreo.length) (await db.collection(C.CLI).where('allianceId', '==', allianceId).get()).docs.forEach((d) => clis.set(d.id, d.data() || {}));
        for (const x of abiertos) {
          let correo = String(x.cuentaCorreo || '').toLowerCase();
          if (!correo && clis.has(x.clienteId)) { const svs = (clis.get(x.clienteId).servicios || []).filter((sv) => sv.correo && fam(sv.plataformaNombre || sv.plataforma) === fam(x.plataforma)); if (svs.length === 1) correo = String(svs[0].correo).toLowerCase(); }
          if (correo && comp.has(`${fam(x.plataforma)}|${correo}`)) { x.deCuentaCompleta = true; x.cuentaCorreo = x.cuentaCorreo || correo; }
        }
      }
    }
    return xs.map((x) => aplicarTabla(x, tabla, combos));
  };
  // R220 · Cargos del corte: costos fijos (Diana los paga completos, venda o no venda; p. ej. Netflix VIP) vigentes en el
  // período + cupos vacíos de cuentas compartidas que Sublicuentas registra en ese corte (se reparten 50/50).
  // ================================================================ R263 · CUENTAS COMPLETAS DE DIANA
  // Cuentas que son de ella (p. ej. sus Netflix VIP): Sublicuentas les pone el precio mensual y la fecha de renovación.
  // En el corte en que les toca renovar, Diana paga ese precio completo (tenga o no perfiles vendidos: «paga lo que tiene»).
  // Lo que vende de los perfiles de adentro es todo suyo (no paga tabla). Al cerrar el corte, la fecha avanza sola un mes por cada mes cobrado.
  const sumarMes = (ymd, n = 1) => { const [y, m, d] = ymd.split('-').map(Number); const t = new Date(Date.UTC(y, m - 1 + n, 1)); const fin = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate(); return `${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, '0')}-${String(Math.min(d, fin)).padStart(2, '0')}`; };
  // R275 · lo atrasado entra SOLO al corte abierto más viejo: mientras el corte anterior no se cierre, el actual no lo vuelve a sumar
  // (antes salía en los dos y se veían dos cifras). Al cerrarse el anterior las fechas avanzan solas.
  const perPrevio = (per) => { const d = new Date(`${per.inicio}T12:00:00Z`); d.setUTCDate(d.getUTCDate() - 1); return M.periodoCorte(d.toISOString().slice(0, 10)); };
  const tomaAtrasadas = async (allianceId, per) => { const pv = perPrevio(per); if (antesDelInicio(allianceId, pv)) return true; return (await db.collection(C.COR).doc(`${allianceId}_${pv.id}`).get()).exists; };
  const leerCuentas = async (allianceId) => (await db.collection(C.CTA).where('allianceId', '==', allianceId).get()).docs.map((d) => ({ id: d.id, ...(d.data() || {}) })).filter((x) => x.allianceId === allianceId);
  const cargosCuentasCompletas = async (allianceId, periodoId) => {
    const per = M.periodoPorId(periodoId), actual = await tomaAtrasadas(allianceId, per); // R275
    const out = [];
    for (const c of await leerCuentas(allianceId)) {
      if (c.estado !== 'activa' || !/^\d{4}-\d{2}-\d{2}$/.test(c.fechaRenovacion || '') || !Number.isInteger(c.precioCentavos) || c.precioCentavos <= 0) continue;
      if (c.fechaRenovacion > per.fin || (c.fechaRenovacion < per.inicio && !actual)) continue; // las atrasadas entran al corte actual
      let f = c.fechaRenovacion, meses = 0; while (f <= per.fin && meses < 24) { meses++; f = sumarMes(f); }
      out.push({ id: `cta:${c.id}:${meses}:${f}`, tipo: 'cuenta_completa', reparto: 'diana', descripcion: `${c.plataforma} · ${c.correo} (cuenta completa${meses > 1 ? ` × ${meses} meses` : ''}, renueva ${c.fechaRenovacion.split('-').reverse().join('/')})`, costoCentavos: c.precioCentavos * meses, plataforma: c.plataforma, correo: String(c.correo || '').toLowerCase(), fecha: c.fechaRenovacion, meses });
    }
    return out;
  };
  const correosCompletas = async (allianceId) => new Set((await leerCuentas(allianceId)).filter((c) => c.estado === 'activa').map((c) => String(c.correo || '').toLowerCase()));

  // ================================================================ R267 · CLIENTES DE DIANA EN CUENTAS DE SUBLICUENTAS
  // Un servicio de un cliente de Diana que está en una cuenta del Inventario de Sublicuentas (entregada o amarrada) se cobra
  // SÍ O SÍ: cada mes que el puesto está ocupado, Diana paga el precio de su tabla (Paramount L50, HBO L30…), registre o no la venta.
  // · Lo que Diana ya registró como venta/renovación de ese cliente y plataforma cubre esos meses (no se cobra dos veces).
  // · Lo que falta entra al corte como cargo «cuenta Sublicuentas» (reparto «diana»): va completo a lo que paga y, al cerrar,
  //   al libro de Sublicuentas como cuenta por cobrar. Al cerrar, «tablaDesde» del servicio avanza los meses cobrados.
  // · El conteo empieza el día que se entregó o amarró la cuenta (nunca antes del inicio de la alianza).
  const svKey = (x, i) => String(x.compraId || `i${i}`);
  const ymdDeIso = (v) => (/^\d{4}-\d{2}-\d{2}/.test(String(v || '')) ? String(v).slice(0, 10) : '');
  const finCobro = (x) => { const v = /^\d{4}-\d{2}-\d{2}$/.test(x.vence || '') ? x.vence : ''; if (v) return v; const f = x.fechaCobro || ymdDeIso(x.creadoAt); return f ? sumarMes(f, mesesDe(x)) : ''; };
  const desdeSv = (aid, x) => { const d = x.tablaDesde || ymdDeIso(x.amarradaAt) || ymdDeIso(x.entregadoAt) || ymdDeIso(x.reemplazadaAt) || M.hoyHN(); return d < inicioDe(aid) ? inicioDe(aid) : d; };
  const leerClientesSub = async (allianceId) => {
    const [cs, completas] = await Promise.all([db.collection(C.CLI).where('allianceId', '==', allianceId).get(), correosCompletas(allianceId)]);
    const out = [];
    cs.docs.forEach((d) => { const c = d.data() || {}; if (c.allianceId !== allianceId || c.estado === 'inactivo') return;
      (c.servicios || []).forEach((x, i) => { if (!x || !(x.inventarioId || x.cuentaSubManual) || completas.has(String(x.correo || '').toLowerCase())) return; out.push({ clienteId: d.id, codigo: c.codigo || '', nombre: c.nombre || '', idx: i, key: svKey(x, i), sv: x }); }); });
    return out;
  };
  // Cuánto debe Diana por cada servicio en cuenta Sublicuentas en ese período (con lo que ya cubren sus ventas registradas).
  const deudaCuentasSub = async (allianceId, periodoId, cobrosPre) => {
    const per = M.periodoPorId(periodoId), actual = await tomaAtrasadas(allianceId, per); // R275
    const [svs, alz, cobros] = await Promise.all([leerClientesSub(allianceId), db.collection(C.ALZ).doc(allianceId).get(), cobrosPre ? Promise.resolve(cobrosPre) : leerCobrosCrudos(allianceId)]);
    const ad = (alz.exists && alz.data()) || {}, tabla = tablaDianaDe(ad), porCuenta = ad.costosCuenta || {};
    const out = [];
    for (const s0 of svs) {
      const x = s0.sv, plat = x.plataformaNombre || x.plataforma || '';
      const cCta = porCuenta[huellaCuenta(plat, x.correo || '')];
      const costoVip = esVip(plat) ? (cCta ? cCta.costoCentavos : 7500) : null; // VIP sin costo de su cuenta: la de L75
      const t = productoTabla(tabla, plat, costoVip);
      let inicio = desdeSv(allianceId, x);
      // lo que Diana ya registró (no anulado) de ese cliente y plataforma, y que llega a este período, cubre hasta su vencimiento
      cobros.filter((c) => !c.anulado && c.clienteId === s0.clienteId && !c.comboId && platKey(c.plataforma) === platKey(plat) && (c.fechaCobro || ymdDeIso(c.creadoAt)) <= per.fin)
        .forEach((c) => { const f = finCobro(c); if (f && f > inicio) inicio = f; });
      const fila = { ...s0, plataforma: plat, correo: x.correo || '', inicio, producto: t ? t.n : null, precioMesCentavos: t ? t.c : null, unidad: t ? t.u : null };
      if (!t) { out.push({ ...fila, meses: 0, costoCentavos: 0, sinTabla: true }); continue; }
      if (inicio > per.fin || (inicio < per.inicio && !actual)) { out.push({ ...fila, meses: 0, costoCentavos: 0, cubierto: inicio > per.fin }); continue; } // atrasadas: al corte actual
      let f = inicio, meses = 0; while (f <= per.fin && meses < 24) { meses++; f = sumarMes(f); }
      const veces = t.u === 'mes' ? meses : Math.max(1, Math.ceil(meses / (t.m || 1)));
      if (t.u !== 'mes') f = sumarMes(inicio, veces * (t.m || 1));
      out.push({ ...fila, meses, veces, hasta: f, costoCentavos: t.c * veces });
    }
    return out;
  };
  const cargosCuentasSub = async (allianceId, periodoId, cobrosPre) => (await deudaCuentasSub(allianceId, periodoId, cobrosPre)).filter((d) => d.costoCentavos > 0).map((d) => ({
    id: `sub:${d.clienteId}:${d.key.replace(/:/g, '_')}:${d.meses}:${d.hasta}`, tipo: 'cuenta_sublicuentas', reparto: 'diana',
    descripcion: `${d.plataforma} · ${d.codigo} ${d.nombre} (cuenta Sublicuentas, desde ${d.inicio.split('-').reverse().join('/')}${d.meses > 1 ? ` × ${d.meses} meses` : ''})`.slice(0, 200), costoCentavos: d.costoCentavos }));

  const cargosDelCorte = async (allianceId, periodoId) => {
    if (PLAN_TABLA) return (await cargosCuentasCompletas(allianceId, periodoId)).concat(await cargosCuentasSub(allianceId, periodoId)); // R253 · sin costos fijos ni cupos vacíos; R263 · sus cuentas completas; R267 · clientes en cuentas Sublicuentas
    const per = M.periodoPorId(periodoId);
    const sn = await db.collection(C.ALZ).doc(allianceId).get(); const fijos = (((sn.exists && sn.data()) || {}).fijos) || [];
    const out = fijos.filter((f) => f.desde <= per.fin && (!f.hasta || f.hasta >= per.inicio)).map((f) => ({ id: `fijo:${f.id}:${periodoId}`, tipo: 'fijo', reparto: 'diana', descripcion: `${f.plataforma}${f.cuentaRef ? ' · ' + f.cuentaRef : ''} (costo fijo)`, costoCentavos: f.costoCentavos }));
    const cs = (await db.collection(C.CAR).where('allianceId', '==', allianceId).get()).docs.map((d) => ({ id: d.id, ...(d.data() || {}) })).filter((c) => c.allianceId === allianceId && c.periodoId === periodoId && !c.anulado);
    return out.concat(cs.map((c) => ({ id: `cargo:${c.id}`, tipo: c.tipo, reparto: c.reparto, descripcion: c.descripcion, costoCentavos: c.costoCentavos })));
  };
  // R252 · Reparto de la ganancia POR PLATAFORMA (% de Diana). Netflix VIP: 100 % Diana (las cuentas VIP son de ella);
  // Sublicuentas recibe solo el costo. Lo demás 50/50. Sublicuentas puede cambiarlo en Costos; los cortes cerrados no cambian (instantánea).
  const REPARTO_DEFECTO = { vipnetflix: 10000 };
  const leerReparto = async (allianceId) => { const sn = await db.collection(C.ALZ).doc(allianceId).get(); const r = ((sn.exists && sn.data()) || {}).repartoPlataforma || {}; const out = { ...REPARTO_DEFECTO }; Object.keys(r).forEach((k) => { if (r[k] && Number.isInteger(r[k].bp)) out[k] = r[k].bp; }); return out; };
  const bpDe = (rep, x) => { if (x.comboId) return M.PORCENTAJE_DIANA_BP; const k = platKey(x.plataforma); return rep[k] != null ? rep[k] : M.PORCENTAJE_DIANA_BP; };
  const calcular = async (allianceId, periodoId) => {
    const cobros = (await leerCobros(allianceId)).filter((x) => x.periodoId === periodoId && !x.anulado).map((x) => x); 
    // R267 · una venta registrada DESPUÉS de que esos meses ya se cobraron como «cuenta Sublicuentas» no se cobra otra vez
    const subs = PLAN_TABLA ? await leerClientesSub(allianceId) : [];
    for (let k = 0; k < cobros.length; k++) { const x = cobros[k]; if (x.corteId || x.costoOrigen !== 'tabla_diana' || x.comboId) continue;
      const s0 = subs.find((q) => q.clienteId === x.clienteId && q.sv.tablaDesde && platKey(q.sv.plataformaNombre || q.sv.plataforma) === platKey(x.plataforma)); if (!s0) continue;
      const desde = x.fechaCobro || ymdDeIso(x.creadoAt); if (!desde || s0.sv.tablaDesde <= desde) continue;
      let f = desde, ya = 0; while (f < s0.sv.tablaDesde && ya < 24) { ya++; f = sumarMes(f); }
      const total = x.tablaVeces || x.meses || 1, quedan = Math.max(0, total - ya);
      cobros[k] = { ...x, costoCentavos: Math.round((x.costoCentavos || 0) * quedan / total), tablaProducto: `${x.tablaProducto || ''} · ${quedan ? `${ya} mes(es) ya cobrados como cuenta Sublicuentas` : 'ya cobrado como cuenta Sublicuentas'}`.slice(0, 120) }; }
    const rep = await leerReparto(allianceId);
    const movimientos = cobros.map((x) => ({ id: x.id, clienteId: x.clienteId, ingresoCentavos: x.ingresoCentavos, costoCentavos: x.costoCentavos == null ? null : x.costoCentavos, cobroConfirmado: !!x.cobroConfirmado, costoVerificado: !!x.costoVerificado, fechaCobro: x.fechaCobro || '', bpDiana: x.bpDiana != null ? x.bpDiana : bpDe(rep, x) }));
    const yaLiquidados = new Set(cobros.filter((x) => x.corteId).map((x) => x.id));
    const cargos = await cargosDelCorte(allianceId, periodoId);
    // R280 · ajustes a favor de Diana (p. ej. doble cobro de un corte ya cerrado): se rebajan en el corte donde se aplicaron
    const ajustes = (await db.collection(C.AJU).where('allianceId', '==', allianceId).get()).docs.map((d) => ({ id: d.id, ...(d.data() || {}) })).filter((a) => a.allianceId === allianceId && a.periodoAplica === periodoId && !a.anulado && Number.isSafeInteger(a.centavos) && a.centavos > 0);
    const anticiposCentavos = ajustes.reduce((t, a) => t + a.centavos, 0);
    const corte = M.calcularCorte({ periodoId, movimientos, yaLiquidados, cargos, anticiposCentavos });
    corte.ajustes = ajustes.map((a) => ({ id: a.id, descripcion: a.descripcion, centavos: a.centavos }));
    return { cobros, corte };
  };
  const vistaCorte = (k, cobros) => ({ periodo: k.periodo, ingresos: L(k.ingresosCentavos), costos: L(k.costosCentavos), utilidad: L(k.utilidadCentavos), parteDiana: L(k.dianaCentavos), parteSublicuentas: L(k.sublicuentasCentavos), aPagar: L(k.saldoCentavos), conPerdida: k.conPerdida,
    incluidos: k.incluidos.length, porVerificarCosto: k.bloqueados.length,
    // R275 · de dónde sale lo que paga Diana (una sola cifra): ventas registradas + cuentas completas + clientes en cuentas Sublicuentas
    desglose: (() => { const cg = k.cargos || [], de = (t) => cg.filter((c) => c.reparto === 'diana' && c.tipo === t), sum = (xs) => xs.reduce((a, c) => a + Number(c.costoCentavos || 0), 0);
      const cc = de('cuenta_completa'), cs = de('cuenta_sublicuentas'), otros = cg.filter((c) => !cc.includes(c) && !cs.includes(c));
      const ventas = Number(k.costosCentavos || 0) + Number(k.sublicuentasCentavos || 0);
      const aj = (k.ajustes || []).reduce((t, a) => t + a.centavos, 0); // R280
      return { ventas: { n: k.incluidos.length, total: L(ventas) }, completas: { n: cc.length, total: L(sum(cc)) }, sublicuentas: { n: cs.length, total: L(sum(cs)) }, ajustes: { n: (k.ajustes || []).length, total: L(-aj), lista: (k.ajustes || []).map((a) => ({ descripcion: a.descripcion, monto: L(-a.centavos) })) }, otros: { n: otros.length, total: L(k.saldoCentavos - ventas - sum(cc) - sum(cs) + aj) } }; })(),
    cargos: (k.cargos || []).map((c) => ({ id: c.id, tipo: c.tipo, descripcion: c.descripcion, reparto: c.reparto, costo: L(c.costoCentavos) })), costosFijosDiana: L(k.cargosDianaCentavos || 0), cuposVacios: L(k.cargosCompartidosCentavos || 0),
    rechazados: k.rechazados.map((r) => ({ ...r, cobro: vistaCobro(r.id, cobros.find((x) => x.id === r.id) || {}) })),
    // R244 · costo de lo vendido en este corte, por plataforma (lo que se le paga a Sublicuentas por las cuentas)
    // R279 · para Diana, en simple: cada cuenta que paga en este corte (agrupadas por día de pago), lo que cobró a los clientes de esa cuenta
    // y lo que le queda; aparte las ventas con tabla y lo cobrado de cuentas que ya pagó en otro corte. Nunca claves.
    porCuenta: (() => { const inc = new Set(k.incluidos), mios = cobros.filter((x) => inc.has(x.id)), usados = new Set();
      const cuentas = (k.cargos || []).filter((c) => c.reparto === 'diana' && c.tipo === 'cuenta_completa').map((c0) => { // el motor guarda solo id/descripción/costo: lo demás sale de la descripción
        const m = /^(.*) · (\S+) \(cuenta completa(?: × (\d+) meses)?, renueva (\d{2})\/(\d{2})\/(\d{4})\)$/.exec(String(c0.descripcion || ''));
        const c = { ...c0, plataforma: c0.plataforma || (m ? m[1] : ''), correo: String(c0.correo || (m ? m[2] : '')).toLowerCase(), meses: c0.meses || (m && m[3] ? Number(m[3]) : 1), fecha: c0.fecha || (m ? `${m[6]}-${m[5]}-${m[4]}` : '') };
        const cx = mios.filter((x) => c.correo && String(x.cuentaCorreo || '').toLowerCase() === c.correo); cx.forEach((x) => usados.add(x.id));
        const cobrado = cx.reduce((a, x) => a + Number(x.ingresoCentavos || 0), 0);
        return { plataforma: c.plataforma || '', correo: c.correo || '', fecha: c.fecha || '', meses: c.meses || 1, paga: L(c.costoCentavos), cobrado: L(cobrado), queda: L(cobrado - c.costoCentavos), clientes: cx.map((x) => x.clienteNombre || x.clienteCodigo || '').filter(Boolean) }; });
      const conTabla = mios.filter((x) => !usados.has(x.id) && Number(x.costoCentavos || 0) > 0), yaPagadas = mios.filter((x) => !usados.has(x.id) && !(Number(x.costoCentavos || 0) > 0));
      const fila = (x) => ({ cliente: x.clienteNombre || x.clienteCodigo || '', plataforma: x.plataforma || '', cobrado: L(x.ingresoCentavos), paga: L(x.costoCentavos || 0), queda: L(Number(x.ingresoCentavos || 0) - Number(x.costoCentavos || 0)) });
      const sub = (k.cargos || []).filter((c) => c.reparto === 'diana' && c.tipo === 'cuenta_sublicuentas').map((c) => ({ descripcion: c.descripcion, paga: L(c.costoCentavos) }));
      return { cuentas, ventas: conTabla.map(fila), yaPagadas: yaPagadas.map(fila), sublicuentas: sub }; })(),
    costosPorPlataforma: (() => { const inc = new Set(k.incluidos); const g = {};
      cobros.filter((x) => inc.has(x.id)).forEach((x) => { const pl = x.plataforma || 'Otro'; const r = g[pl] || (g[pl] = { plataforma: pl, ventas: 0, costoCentavos: 0, ingresoCentavos: 0 }); r.ventas++; r.costoCentavos += Number(x.costoCentavos || 0); r.ingresoCentavos += Number(x.ingresoCentavos || 0); });
      return Object.values(g).sort((a, b2) => b2.costoCentavos - a.costoCentavos).map((r) => ({ plataforma: r.plataforma, ventas: r.ventas, costo: L(r.costoCentavos), vendido: L(r.ingresoCentavos) })); })() });

  // R223 · Costo POR CUENTA (Sublicuentas lo registra para cada cuenta que sube Diana). Llave = huella de plataforma + correo:
  // el correo no se guarda en la tabla de costos ni en la bitácora. Una venta/renovación toma primero el costo de SU cuenta y, si no hay, el de la plataforma.
  const platKey = (x) => M.plataformaDeHoja(x || '').clave;
  const huellaCuenta = (plat, correo) => require('crypto').createHash('sha256').update(`${claveP(plat)}|${String(correo || '').trim().toLowerCase()}`).digest('hex').slice(0, 24);
  const enmascarar = (c) => { const [u, d] = String(c || '').split('@'); return d ? `${u.slice(0, 2)}•••@${d}` : (c ? '••' + String(c).slice(-4) : ''); };
  const cuentaDelCliente = (cliData, plataforma) => { const sv = (cliData.servicios || []).filter((x) => x.correo); const k = claveP(plataforma);
    return sv.find((x) => claveP(x.plataformaNombre || x.plataforma) === k) || (sv.filter((x) => platKey(x.plataformaNombre || x.plataforma) === platKey(plataforma)).length === 1 ? sv.find((x) => platKey(x.plataformaNombre || x.plataforma) === platKey(plataforma)) : null)
      || (/netflix/.test(normP(plataforma)) && !esVip(plataforma) && sv.filter((x) => esVip(x.plataformaNombre || x.plataforma)).length === 1 ? sv.find((x) => esVip(x.plataformaNombre || x.plataforma)) : null); }; // R274 · «Netflix» de un cliente con una sola VIP

  // R274 · Cuentas que pone Diana misma (de ella): las agrega a la ficha y las ventas abiertas de ese servicio quedan ligadas a esa cuenta
  const esNetflix = (p) => /netflix/.test(normP(p));
  const mismaPlat = (cobroPlat, svPlat) => claveP(cobroPlat) === claveP(svPlat) || platKey(cobroPlat) === platKey(svPlat) || (esNetflix(cobroPlat) && !esVip(cobroPlat) && esVip(svPlat));
  const EMAIL_OK = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  const nuevoSvDiana = (cd, d) => { const plat = txt(d && d.plataforma, 60), correo = txt(d && d.correo, 120).toLowerCase();
    if (!claveP(plat)) return { error: 'Elija la plataforma.' }; if (!EMAIL_OK.test(correo)) return { error: 'Escriba el correo de la cuenta.' };
    const pin = txt(d.pin, 12); if (pin && !/^\d{4,8}$/.test(pin)) return { error: 'El PIN lleva solo números (4 a 8).' };
    if ((cd.servicios || []).some((x) => String(x.correo || '').toLowerCase() === correo && mismaPlat(plat, x.plataformaNombre || x.plataforma))) return { error: 'Ese cliente ya tiene esa cuenta en su ficha.' };
    let fr = ''; if (d.vence) { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(d.vence)); if (!m) return { error: 'Fecha no válida.' }; fr = `${m[3]}/${m[2]}/${m[1]}`; }
    const perfil = txt(d.perfil, 60);
    return { sv: { plataforma: plat, plataformaNombre: plat, correo, clave: String(d.clave || '').slice(0, 120), perfil, nombrePerfil: perfil || cd.nombre || '', pinPerfil: pin, fechaRenovacion: fr, origenEntrega: 'diana', agregadoAt: ahora, agregadoPor: actor.usuario,
      cuentaRef: `${plat} · ${correo.slice(0, 60)}${perfil ? ' · perfil ' + perfil : ''}`.slice(0, 120) } }; };
  const movR274 = (tx, datos) => tx.set(db.collection(C.MOV).doc(), { allianceId: actor.allianceId, por: actor.usuario, actorTipo: actor.tipo, at: ahora, ...datos });
  const cobrosAbiertosDe = async (allianceId, filtro) => (await db.collection(C.COB).where('allianceId', '==', allianceId).get()).docs
    .map((d) => ({ ...(d.data() || {}), ref: db.collection(C.COB).doc(d.id), id: d.id })).filter((x) => x.allianceId === allianceId && !x.corteId && !x.anulado && !x.comboId && filtro(x));
  // pone en los cobros abiertos la cuenta (y su costo si ya lo tiene); Netflix normal → Netflix VIP cuando la cuenta es VIP
  const ligarCobros = (tx, cobros, sv, cCta, completas) => cobros.map((x) => { const plat = sv.plataformaNombre || sv.plataforma, correo = String(sv.correo).toLowerCase();
    const upd = { cuentaCorreo: correo, deCuentaCompleta: completas.has(correo), cuentaLigadaAt: ahora };
    if (esVip(plat) && !esVip(x.plataforma)) { upd.plataforma = plat; upd.plataformaAntes = x.plataforma; }
    if (cCta && (!x.costoVerificado || x.costoOrigen === 'pendiente' || x.costoOrigen === 'cuenta')) Object.assign(upd, { costoCentavos: cCta.costoCentavos, costoVerificado: true, costoOrigen: 'cuenta' });
    tx.set(x.ref, upd, { merge: true }); return x.id; });

  if (accion === 'agregar_servicio') { // R274 · Diana agrega a la ficha una cuenta suya (correo, clave, perfil, PIN)
    const bloqueo = soloAlianza(); if (bloqueo) return bloqueo;
    const operationId = idSeguro(b.operationId); if (!operationId || operationId.length < 8) return no(400, 'Falta operationId.');
    const cli = await leerPropio(db, C.CLI, b.clienteId, actor); if (!cli) return no(404, 'Cliente no existe.');
    const q = nuevoSvDiana(cli.data, b); if (q.error) return no(400, q.error);
    const sv = q.sv, plat = sv.plataforma;
    const abiertos = await cobrosAbiertosDe(actor.allianceId, (x) => x.clienteId === cli.id && !x.cuentaCorreo && mismaPlat(x.plataforma, plat));
    const completas = await correosCompletas(actor.allianceId);
    const opRef = db.collection(C.OPS).doc(`${actor.allianceId}_${operationId}`), alzRef = db.collection(C.ALZ).doc(actor.allianceId);
    const r = await db.runTransaction(async (tx) => {
      const op = await tx.get(opRef); if (op.exists) return { duplicado: true, ...(op.data() || {}) };
      const cs = await tx.get(cli.ref); const cd = cs.data() || {}; const q2 = nuevoSvDiana(cd, b); if (q2.error) return { error: q2.error };
      const alz = await tx.get(alzRef); const cCta = ((((alz.exists && alz.data()) || {}).costosCuenta) || {})[huellaCuenta(plat, sv.correo)] || null;
      const servicios = [...(Array.isArray(cd.servicios) ? cd.servicios : []), q2.sv];
      tx.set(cli.ref, { servicios, actualizadoAt: ahora }, { merge: true });
      const ligados = ligarCobros(tx, abiertos, q2.sv, cCta, completas);
      movR274(tx, { tipo: 'cuenta_agregada', clienteId: cli.id, clienteCodigo: cd.codigo, clienteNombre: cd.nombre, plataforma: plat, correo: sv.correo, perfil: sv.perfil || '' });
      auditar(tx, db, actor, { accion: 'agregar_servicio', objetivo: `${C.CLI}/${cli.id}`, despues: { plataforma: plat, correo: enmascarar(sv.correo), cobrosLigados: ligados.length }, operationId }, ahora);
      avisar(tx, db, { para: 'sublicuentas', allianceId: actor.allianceId, tipo: 'cuenta_agregada', ref: cli.id, texto: `📧 ${(ALZ.MARCAS[actor.allianceId] || {}).nombre || actor.allianceId} agregó una cuenta suya\n${cd.codigo} ${cd.nombre} · ${plat}\n${sv.correo}${ligados.length ? `\n${ligados.length} venta(s) abierta(s) quedaron ligadas a esa cuenta` : ''}${cCta ? '' : '\nPóngale costo en Alianzas → Costos → Costo de cada cuenta'}` }, ahora);
      tx.set(opRef, { accion: 'agregar_servicio', at: ahora, ligados: ligados.length });
      return { duplicado: false, ligados: ligados.length, conCosto: !!cCta };
    });
    if (r.error) return no(409, r.error);
    return ok(r);
  }

  if (accion === 'listar_cuentas') { // Sublicuentas: las cuentas que tiene Diana (de lo que subió o se le entregó), con su costo
    const bloqueo = soloSub(); if (bloqueo) return bloqueo;
    const allianceId = alianzaDe(); if (!ALZ.MARCAS[allianceId]) return no(400, 'Falta alianza.');
    const [cs, as] = await Promise.all([db.collection(C.CLI).where('allianceId', '==', allianceId).get(), db.collection(C.ALZ).doc(allianceId).get()]);
    const tabla = ((as.exists && as.data()) || {}).costos || {}, porCuenta = ((as.exists && as.data()) || {}).costosCuenta || {};
    const mapa = new Map();
    for (const d of cs.docs) { const c = d.data() || {}; if (c.allianceId !== allianceId || c.estado === 'inactivo') continue;
      for (const x of c.servicios || []) { if (!x.correo) continue; const plat = x.plataformaNombre || x.plataforma, id = huellaCuenta(plat, x.correo);
        if (!mapa.has(id)) mapa.set(id, { id, plataforma: plat, correo: x.correo, clientes: [] });
        mapa.get(id).clientes.push({ codigo: c.codigo, nombre: c.nombre, vence: x.fechaRenovacion || '' }); } }
    const cuentas = [...mapa.values()].map((x) => { const pc = porCuenta[x.id], pt = tabla[claveP(x.plataforma)];
      return { ...x, costo: pc ? L(pc.costoCentavos) : null, costoValor: pc ? pc.costoCentavos / 100 : null, costoPlataforma: pt ? L(pt.costoCentavos) : null }; })
      .sort((a, c) => String(a.plataforma).localeCompare(String(c.plataforma)) || String(a.correo).localeCompare(String(c.correo)));
    return ok({ cuentas, sinCosto: cuentas.filter((x) => !x.costo).length });
  }

  if (accion === 'fijar_costo_cuenta') {
    const bloqueo = soloSub(); if (bloqueo) return bloqueo;
    const allianceId = alianzaDe(); const plat = txt(b.plataforma, 60), correo = txt(b.correo, 120);
    if (!ALZ.MARCAS[allianceId] || !claveP(plat) || !correo) return no(400, 'Falta alianza, plataforma o cuenta.');
    let c; try { c = centavos(b.costo, 'Costo'); } catch (e) { return no(400, e.publico); }
    const id = huellaCuenta(plat, correo), ref = db.collection(C.ALZ).doc(allianceId);
    const pend = await cobrosAbiertosDe(allianceId, (x) => String(x.cuentaCorreo || '').toLowerCase() === correo.toLowerCase() && mismaPlat(x.plataforma, plat) && (!x.costoVerificado || x.costoOrigen === 'pendiente' || x.costoOrigen === 'cuenta')); // R274
    await db.runTransaction(async (tx) => {
      const snap = await tx.get(ref); const actual = ((snap.exists && snap.data()) || {}).costosCuenta || {}; // R286 · leer antes de escribir (Firestore lo exige)
      pend.forEach((x) => tx.set(x.ref, { costoCentavos: c, costoVerificado: true, costoOrigen: 'cuenta' }, { merge: true }));
      tx.set(ref, { costosCuenta: { ...actual, [id]: { costoCentavos: c, plataforma: plat, cuenta: enmascarar(correo), por: actor.usuario, at: ahora } } }, { merge: true });
      auditar(tx, db, actor, { allianceId, accion: 'fijar_costo_cuenta', objetivo: `${C.ALZ}/${allianceId}`, antes: actual[id] ? { costoCentavos: actual[id].costoCentavos } : null, despues: { plataforma: plat, cuenta: enmascarar(correo), costoCentavos: c } }, ahora);
    });
    return ok({ id, costo: L(c), cobrosConCosto: pend.length });
  }

  // R253 · Tabla de precios de Diana: la ven los dos; solo Sublicuentas la cambia
  // R253 · Mientras Diana llena «Registrar venta»: cuánto le da a Sublicuentas por esa venta (tabla × meses) y cuánto le queda.
  if (accion === 'cotizar_tabla') {
    const allianceId = alianzaDe(); if (!ALZ.MARCAS[allianceId]) return no(400, 'Falta alianza.');
    const cli = b.clienteId ? await leerPropio(db, C.CLI, b.clienteId, actor) : null;
    const alz = await db.collection(C.ALZ).doc(allianceId).get(); const ad = (alz.exists && alz.data()) || {};
    const tabla = tablaDianaDe(ad), meses = Number.isInteger(Number(b.meses)) && Number(b.meses) > 0 ? Math.min(Number(b.meses), 24) : 1;
    if (!b.comboId && cli) { // R263 · perfil de una cuenta completa suya: no le paga nada aparte
      const plat0 = txt(b.plataforma, 60); const sv0 = (b.entregaCompraId && (cli.data.servicios || []).find((x) => x.compraId === b.entregaCompraId)) || (plat0 ? cuentaDelCliente(cli.data, plat0) : null);
      if (sv0 && sv0.correo && (await correosCompletas(allianceId)).has(String(sv0.correo).toLowerCase())) {
        let venta0 = null; try { venta0 = b.precio != null && String(b.precio).trim() !== '' ? centavos(b.precio, 'Precio') : null; } catch (_) { venta0 = null; }
        return ok({ enTabla: true, producto: 'Perfil de su cuenta completa', meses: Number(b.meses) || 1, paraSublicuentas: L(0), miGanancia: venta0 != null ? L(venta0) : null, gananciaNegativa: false });
      }
    }
    let pt = null;
    if (b.comboId) { const cd = await leerPropio(db, C.COM, b.comboId, actor); if (cd) { const ps = (cd.data.items || []).map((it) => precioTabla(tabla, it, null, meses)); if (ps.length && ps.every(Boolean)) pt = { n: cd.data.nombre, centavos: ps.reduce((a2, q) => a2 + q.centavos, 0) }; } }
    else { const plat = txt(b.plataforma, 60); let cc = null;
      if (esVip(plat) && cli) { const sv = (b.entregaCompraId && (cli.data.servicios || []).find((x) => x.compraId === b.entregaCompraId)) || (b.pedidoId && (cli.data.servicios || []).find((x) => x.compraId === b.pedidoId)) || cuentaDelCliente(cli.data, plat);
        const k = sv && sv.correo ? huellaCuenta(sv.plataformaNombre || sv.plataforma, sv.correo) : null; cc = k && ad.costosCuenta && ad.costosCuenta[k] ? ad.costosCuenta[k].costoCentavos : (ad.costos && ad.costos[claveP(plat)] ? ad.costos[claveP(plat)].costoCentavos : null); }
      pt = precioTabla(tabla, plat, cc, meses); }
    if (!pt) return ok({ enTabla: false });
    let venta = null; try { venta = b.precio != null && String(b.precio).trim() !== '' ? centavos(b.precio, 'Precio') : null; } catch (_) { venta = null; }
    return ok({ enTabla: true, producto: pt.n, meses, paraSublicuentas: L(pt.centavos), miGanancia: venta != null ? L(venta - pt.centavos) : null, gananciaNegativa: venta != null && venta < pt.centavos });
  }

  if (accion === 'ver_tabla_diana' || accion === 'fijar_precio_diana') {
    const allianceId = alianzaDe(); if (!ALZ.MARCAS[allianceId]) return no(400, 'Falta alianza.');
    const ref = db.collection(C.ALZ).doc(allianceId);
    if (accion === 'fijar_precio_diana') {
      const bloqueo = soloSub(); if (bloqueo) return bloqueo;
      const t = TABLA_DIANA.find((q) => q.k === String(b.producto || '')); if (!t) return no(400, 'Ese producto no está en la tabla.');
      let c; try { c = centavos(b.precio, 'Precio'); } catch (e) { return no(400, e.publico); } if (!(c > 0)) return no(400, 'Escriba el precio.');
      await db.runTransaction(async (tx) => { const sn = await tx.get(ref); const act = ((sn.exists && sn.data()) || {}).preciosDiana || {};
        tx.set(ref, { preciosDiana: { ...act, [t.k]: { c, por: actor.usuario, at: ahora } } }, { merge: true });
        auditar(tx, db, actor, { allianceId, accion, objetivo: `${C.ALZ}/${allianceId}`, antes: { producto: t.k, centavos: act[t.k] ? act[t.k].c : t.c }, despues: { producto: t.k, centavos: c } }, ahora); });
    }
    const sn = await ref.get();
    return ok({ productos: tablaDianaDe(sn.exists ? sn.data() : null).map((t) => ({ producto: t.k, nombre: t.n, precio: L(t.c), valor: t.c / 100, unidad: t.u === 'mes' ? 'por mes' : t.m ? `por plan de ${t.m} meses` : 'por activación' })) });
  }

  if (accion === 'ver_reparto' || accion === 'fijar_reparto') { // R252 · % de la ganancia que es de Diana, por plataforma
    const bloqueo = soloSub(); if (bloqueo) return bloqueo;
    const allianceId = alianzaDe(); if (!ALZ.MARCAS[allianceId]) return no(400, 'Falta alianza.');
    const ref = db.collection(C.ALZ).doc(allianceId);
    if (accion === 'fijar_reparto') {
      const k = platKey(txt(b.plataforma, 60)); if (!k) return no(400, 'Elija la plataforma.');
      const pct = Number(String(b.porcentajeDiana ?? '').replace(/[%\s]/g, '')); if (!Number.isFinite(pct) || pct < 0 || pct > 100) return no(400, 'El porcentaje de Diana va de 0 a 100.');
      const bp = Math.round(pct * 100);
      await db.runTransaction(async (tx) => { const sn = await tx.get(ref); const act = ((sn.exists && sn.data()) || {}).repartoPlataforma || {};
        tx.set(ref, { repartoPlataforma: { ...act, [k]: { bp, etiqueta: M.plataformaDeHoja(b.plataforma).etiqueta, por: actor.usuario, at: ahora } } }, { merge: true });
        auditar(tx, db, actor, { allianceId, accion, objetivo: `${C.ALZ}/${allianceId}`, antes: act[k] ? { bp: act[k].bp } : { bp: REPARTO_DEFECTO[k] ?? M.PORCENTAJE_DIANA_BP }, despues: { plataforma: k, bp } }, ahora); });
    }
    const rep = await leerReparto(allianceId);
    return ok({ general: M.PORCENTAJE_DIANA_BP / 100, plataformas: Object.keys(rep).map((k) => ({ clave: k, plataforma: M.plataformaDeHoja(k).etiqueta, diana: rep[k] / 100, sublicuentas: (10000 - rep[k]) / 100 })).sort((a, c) => a.plataforma.localeCompare(c.plataforma)) });
  }

  if (accion === 'fijar_costo_plataforma') { // Sublicuentas: costo por cupo/mes de cada plataforma (editable, con historial en bitácora)
    const bloqueo = soloSub(); if (bloqueo) return bloqueo;
    const allianceId = alianzaDe(); const k = claveP(b.plataforma);
    if (!ALZ.MARCAS[allianceId] || !k) return no(400, 'Falta alianza o plataforma.');
    let c; try { c = centavos(b.costo, 'Costo'); } catch (e) { return no(400, e.publico); }
    const ref = db.collection(C.ALZ).doc(allianceId);
    await db.runTransaction(async (tx) => {
      const snap = await tx.get(ref); const costos = ((snap.exists && snap.data()) || {}).costos || {};
      tx.set(ref, { costos: { ...costos, [k]: { costoCentavos: c, plataforma: txt(b.plataforma, 60), por: actor.usuario, at: ahora } } }, { merge: true });
      auditar(tx, db, actor, { allianceId, accion: 'fijar_costo_plataforma', objetivo: `${C.ALZ}/${allianceId}`, antes: costos[k] || null, despues: { plataforma: k, costoCentavos: c } }, ahora);
    });
    return ok({ plataforma: k, costo: L(c) });
  }

  if (accion === 'guardar_fijo' || accion === 'quitar_fijo') { // Sublicuentas: costos fijos de la alianza (Diana los paga completos)
    const bloqueo = soloSub(); if (bloqueo) return bloqueo;
    const allianceId = alianzaDe(); if (!ALZ.MARCAS[allianceId]) return no(400, 'Falta alianza.');
    const ref = db.collection(C.ALZ).doc(allianceId);
    const r = await db.runTransaction(async (tx) => {
      const sn = await tx.get(ref); const fijos = (((sn.exists && sn.data()) || {}).fijos) || [];
      if (accion === 'quitar_fijo') {
        const i = fijos.findIndex((f) => f.id === idSeguro(b.id) && !f.hasta); if (i < 0) return { error: 'No existe.' };
        const antes = fijos[i]; fijos[i] = { ...antes, hasta: hoy }; // deja de cobrarse desde hoy; los cortes pasados no cambian
        tx.set(ref, { fijos }, { merge: true }); auditar(tx, db, actor, { allianceId, accion, objetivo: `${C.ALZ}/${allianceId}`, antes, despues: fijos[i] }, ahora);
        return { id: antes.id };
      }
      const plataforma = txt(b.plataforma, 60); if (!claveP(plataforma)) return { error: 'Escriba la plataforma.' };
      let c; try { c = centavos(b.costo, 'Costo'); } catch (e) { return { error: e.publico }; }
      if (!(c > 0)) return { error: 'Escriba el costo por corte.' };
      const nuevo = { id: require('crypto').randomBytes(6).toString('hex'), plataforma, cuentaRef: txt(b.cuentaRef, 120), costoCentavos: c, desde: fechaOk(b.desde) || hoy, hasta: null, por: actor.usuario, at: ahora };
      tx.set(ref, { fijos: [...fijos, nuevo] }, { merge: true }); auditar(tx, db, actor, { allianceId, accion, objetivo: `${C.ALZ}/${allianceId}`, despues: nuevo }, ahora);
      return { id: nuevo.id };
    });
    if (r.error) return no(400, r.error);
    return ok(r);
  }

  if (accion === 'agregar_cupos_vacios' || accion === 'quitar_cargo') { // Sublicuentas: cupos vacíos de cuentas compartidas → 50/50
    const bloqueo = soloSub(); if (bloqueo) return bloqueo;
    const allianceId = alianzaDe(); if (!ALZ.MARCAS[allianceId]) return no(400, 'Falta alianza.');
    let per; try { per = M.periodoPorId(b.periodoId); } catch (_) { return no(400, 'Corte no válido.'); } if (antesDelInicio(alianzaDe(), per)) return no(400, `La alianza empieza el ${fmtIni(alianzaDe())}: no hay corte antes.`);
    if ((await db.collection(C.COR).doc(`${allianceId}_${per.id}`).get()).exists) return no(409, 'Ese corte ya está cerrado. Corrija con un ajuste.');
    if (accion === 'quitar_cargo') {
      const sn = await db.collection(C.CAR).doc(idSeguro(b.id)).get(); const d = sn.exists ? sn.data() || {} : null;
      if (!d || d.allianceId !== allianceId || d.periodoId !== per.id || d.anulado) return no(404, 'No existe.');
      await db.runTransaction(async (tx) => { tx.set(sn.ref || db.collection(C.CAR).doc(idSeguro(b.id)), { anulado: true, anuladoAt: ahora }, { merge: true }); auditar(tx, db, actor, { allianceId, accion, objetivo: `${C.CAR}/${idSeguro(b.id)}`, antes: d }, ahora); });
      return ok({ id: idSeguro(b.id) });
    }
    const cupos = Math.trunc(Number(b.cupos)); if (!(cupos > 0 && cupos <= 50)) return no(400, 'Cupos no válidos.');
    let cc; try { cc = centavos(b.costoCupo, 'Costo del cupo'); } catch (e) { return no(400, e.publico); }
    if (!(cc > 0)) return no(400, 'Escriba el costo del cupo.');
    const plataforma = txt(b.plataforma, 60); if (!claveP(plataforma)) return no(400, 'Escriba la plataforma.');
    const ref = db.collection(C.CAR).doc();
    const datos = { allianceId, periodoId: per.id, tipo: 'cupos_vacios', reparto: '50/50', costoCentavos: cupos * cc, cupos, costoCupoCentavos: cc, descripcion: `${plataforma}${b.cuentaRef ? ' · ' + txt(b.cuentaRef, 80) : ''}: ${cupos} cupo(s) vacío(s)`, creadoAt: ahora, creadoPor: actor.usuario };
    await db.runTransaction(async (tx) => { tx.set(ref, datos); auditar(tx, db, actor, { allianceId, accion, objetivo: `${C.CAR}/${ref.id}`, despues: datos }, ahora); });
    return ok({ id: ref.id, costo: L(datos.costoCentavos), parteDiana: L(datos.costoCentavos - Math.trunc(datos.costoCentavos / 2)) });
  }

  if (accion === 'listar_cargos') {
    const allianceId = alianzaDe(); if (!ALZ.MARCAS[allianceId]) return no(400, 'Falta alianza.');
    const sn = await db.collection(C.ALZ).doc(allianceId).get(); const fijos = (((sn.exists && sn.data()) || {}).fijos) || [];
    let per = null; try { per = M.periodoPorId(b.periodoId || perActual(allianceId).id); } catch (_) { return no(400, 'Corte no válido.'); }
    if (antesDelInicio(allianceId, per)) return no(400, `La alianza empieza el ${fmtIni(allianceId)}: no hay corte antes.`);
    const cs = (await db.collection(C.CAR).where('allianceId', '==', allianceId).get()).docs.map((d) => ({ id: d.id, ...(d.data() || {}) })).filter((c) => c.allianceId === allianceId && c.periodoId === per.id && !c.anulado);
    return ok({ periodoId: per.id, fijos: fijos.filter((f) => !f.hasta).map((f) => ({ id: f.id, plataforma: f.plataforma, cuentaRef: f.cuentaRef, costo: L(f.costoCentavos), desde: f.desde })),
      cuposVacios: cs.map((c) => ({ id: c.id, descripcion: c.descripcion, costo: L(c.costoCentavos) })) });
  }

  if (accion === 'registrar_cobro') { // Diana, o Sublicuentas en su nombre (queda pendiente de pago Diana)
    const operationId = idSeguro(b.operationId);
    if (!operationId || operationId.length < 8) return no(400, 'Falta operationId.');
    const cli = await leerPropio(db, C.CLI, b.clienteId, actor);
    if (!cli) return no(404, 'Cliente no existe.');
    let combo = null;
    if (b.comboId) { const cd = await leerPropio(db, C.COM, b.comboId, actor); if (!cd || cd.data.archivado) return no(404, 'Combo no existe.'); combo = { id: cd.id, ...cd.data }; }
    const plataforma = combo ? combo.nombre : txt(b.plataforma, 60); if (!claveP(plataforma)) return no(400, 'Escriba la plataforma.');
    const CANALES = ['whatsapp', 'facebook', 'instagram', 'tiktok', 'referido', 'otro'];
    const canal = CANALES.includes(b.canal) ? b.canal : null;
    // R238/R239 · banco o billetera donde le pagó el cliente; si pagó en dos o tres partes, cada banco con su monto
    let pagos = null;
    if (Array.isArray(b.pagos) && b.pagos.length) {
      pagos = [];
      for (const pg of b.pagos.slice(0, 3)) { const bn = txt(pg && pg.banco, 60); if (!bn) return no(400, 'Falta el banco de uno de los pagos.'); let c; try { c = centavos(pg.monto, 'Monto'); } catch (e) { return no(400, e.publico); } if (!(c > 0)) return no(400, 'Cada pago lleva su monto.'); pagos.push({ banco: bn, centavos: c }); }
    }
    const banco = pagos ? pagos.map((x) => x.banco).join(' + ') : (txt(b.banco, 60) || null);
    let precio; try { precio = centavos(b.precio, 'Precio'); } catch (e) { return no(400, e.publico); }
    if (!(precio > 0)) return no(400, 'Escriba el precio.');
    if (pagos && pagos.reduce((a2, x) => a2 + x.centavos, 0) !== precio) return no(400, 'La suma de los pagos no da lo que pagó el cliente.');
    const cobrado = esAlianza ? b.cobrado !== false : b.cobrado === true; // Sublicuentas: por defecto «pendiente de pago Diana»
    let pedido = null;
    if (b.pedidoId) { pedido = await leerPropio(db, C.PED, b.pedidoId, actor); if (!pedido) return no(404, 'Pedido no existe.');
      if (pedido.data.clienteId !== cli.id) return no(400, 'Ese pedido es de otro cliente.'); // R245 · venta enlazada al pedido que entregó Sublicuentas
      if (pedido.data.cobroId) return no(409, `El pedido ${pedido.data.codigo} ya tiene su venta registrada.`); }
    // R245 · venta de una cuenta que Sublicuentas entregó directo a la ficha (Entregar cuenta)
    const entregaId = txt(b.entregaCompraId, 120);
    const svEntrega = entregaId ? (cli.data.servicios || []).find((x) => x.compraId === entregaId) : null;
    if (entregaId && !svEntrega) return no(404, 'Esa cuenta entregada ya no está en la ficha del cliente.');
    if (svEntrega && svEntrega.ventaId) return no(409, 'Esa cuenta entregada ya tiene su venta registrada.');
    const tipo = b.tipo === 'renovacion' ? 'renovacion' : 'nueva';
    const vence = b.vence ? txt(b.vence, 10) : null;
    if (vence) { try { M.periodoCorte(vence); } catch (_) { return no(400, 'Fecha de vencimiento no válida.'); } }
    const fecha = cobrado ? fechaOk(b.fechaCobro) : null;
    if (cobrado && !fecha) return no(400, 'Fecha de cobro no válida (no puede ser futura).');
    if (cobrado && fecha < inicioDe(actor.allianceId)) return no(400, `La alianza cuenta desde el ${fmtIni(actor.allianceId)}: un cobro de antes no entra al corte (ese dinero ya era de Diana). Déjelo pendiente o use la fecha en que se cobró desde el inicio.`); // R228
    const opRef = db.collection(C.OPS).doc(`${actor.allianceId}_${operationId}`);
    const alzRef = db.collection(C.ALZ).doc(actor.allianceId);
    const completas = await correosCompletas(actor.allianceId); // R263
    // R274 · venta nueva de una cuenta de Diana: la cuenta (correo, clave, perfil, PIN) queda en la ficha del cliente
    let svNuevo = null;
    if (esAlianza && !combo && !svEntrega && !pedido && b.cuenta && b.cuenta.correo) { const q = nuevoSvDiana(cli.data, { ...b.cuenta, plataforma, vence }); if (q.error) return no(400, q.error); svNuevo = q.sv; cli.data.servicios = [...(cli.data.servicios || []), svNuevo]; }
    const r = await db.runTransaction(async (tx) => {
      const op = await tx.get(opRef); if (op.exists) return { duplicado: true, ...(op.data() || {}) };
      const alz = await tx.get(alzRef); const tabla = (((alz.exists && alz.data()) || {}).costos) || {};
      // Combo: costo = suma de los costos de sus servicios; solo «verificado» si todos tienen costo.
      const porCuenta = (((alz.exists && alz.data()) || {}).costosCuenta) || {};
      const svLigado = svEntrega || (pedido ? (cli.data.servicios || []).find((x) => x.compraId === pedido.id && x.correo) : null); // R245 · el costo sale de LA cuenta de ese pedido
      const cuentaCli = combo ? null : svNuevo || (svLigado && svLigado.correo ? svLigado : cuentaDelCliente(cli.data, plataforma)), cCta = cuentaCli ? porCuenta[huellaCuenta(cuentaCli.plataformaNombre || cuentaCli.plataforma, cuentaCli.correo)] : null; // R223
      const cst = combo ? (combo.items.every((p) => tabla[claveP(p)]) ? { costoCentavos: combo.items.reduce((a2, p) => a2 + tabla[claveP(p)].costoCentavos, 0) } : null) : (cCta || tabla[claveP(plataforma)]);
      const ref = db.collection(C.COB).doc();
      const cuentaCorreo = cuentaCli && cuentaCli.correo ? String(cuentaCli.correo).toLowerCase() : null; // R263
      const datos = { cuentaCorreo, deCuentaCompleta: !!(cuentaCorreo && completas.has(cuentaCorreo)), allianceId: actor.allianceId, clienteId: cli.id, clienteCodigo: cli.data.codigo, clienteNombre: cli.data.nombre, plataforma, tipo, vence, canal, banco, pagos, comboId: combo ? combo.id : null, pedidoId: pedido ? pedido.id : null, entregaCompraId: svEntrega ? entregaId : null, origen: esAlianza ? 'alianza' : 'sublicuentas', cuentaRef: txt(b.cuentaRef, 120), ingresoCentavos: precio,
        meses: Number.isInteger(Number(b.meses)) && Number(b.meses) > 0 ? Math.min(Number(b.meses), 24) : null, costoCentavos: cst ? cst.costoCentavos : null, costoVerificado: !!cst, costoOrigen: cst ? (combo ? 'combo' : cCta ? 'cuenta' : 'tabla') : 'pendiente', cobroConfirmado: cobrado, fechaCobro: fecha, periodoId: fecha ? M.periodoCorte(fecha).id : null,
        corteId: null, creadoAt: ahora, creadoPor: actor.usuario };
      tx.set(ref, datos); tx.set(opRef, { cobroId: ref.id, accion: 'registrar_cobro', at: ahora });
      if (pedido) tx.set(pedido.ref, { cobroId: ref.id, vendidoAt: ahora, actualizadoAt: ahora }, { merge: true }); // R245 · el pedido queda «vendido»
      if (svEntrega) { cli.data.servicios = cli.data.servicios.map((x) => (x.compraId === entregaId ? { ...x, ventaId: ref.id } : x)); tx.set(cli.ref, { servicios: cli.data.servicios }, { merge: true }); }
      if (vence && Array.isArray(cli.data.servicios)) { // la ficha del cliente muestra la nueva fecha (misma URL)
        const k = claveP(plataforma).replace(/-/g, ''); const sv = cli.data.servicios.map((x) => ((svLigado ? x.compraId === svLigado.compraId : claveP(x.plataformaNombre || x.plataforma).replace(/-/g, '') === k) ? { ...x, fechaRenovacion: vence.split('-').reverse().join('/') } : x)); // R245 · con pedido/entrega, solo ESA cuenta
        if (JSON.stringify(sv) !== JSON.stringify(cli.data.servicios)) { tx.set(cli.ref, { servicios: sv }, { merge: true }); cli.data.servicios = sv; }
      }
      if (svNuevo) { tx.set(cli.ref, { servicios: cli.data.servicios, actualizadoAt: ahora }, { merge: true });
        movR274(tx, { tipo: 'cuenta_agregada', clienteId: cli.id, clienteCodigo: cli.data.codigo, clienteNombre: cli.data.nombre, plataforma, correo: svNuevo.correo, perfil: svNuevo.perfil || '' }); }
      auditar(tx, db, actor, { accion: 'registrar_cobro', objetivo: `${C.COB}/${ref.id}`, antes: null, despues: datos, operationId }, ahora);
      if (!esAlianza) avisar(tx, db, { para: 'alianza', allianceId: actor.allianceId, tipo: 'venta_sublicuentas', ref: ref.id, texto: `🧾 Sublicuentas registró una venta para usted\n${datos.clienteCodigo} ${datos.clienteNombre} · ${plataforma}\nPrecio al cliente: ${L$(precio)}\n${cobrado ? 'Ya está marcada como pagada.' : 'Queda pendiente de pago.'}` }, ahora);
      return { duplicado: false, cobroId: ref.id };
    });
    return ok(r);
  }

  // R245 · Lo que Sublicuentas ya le entregó a Diana y todavía no tiene venta: pedidos entregados y cuentas entregadas a la ficha
  if (accion === 'por_vender') {
    const allianceId = alianzaDe(); if (!ALZ.MARCAS[allianceId]) return no(400, 'Falta alianza.');
    const [ps, cs] = await Promise.all([db.collection(C.PED).where('allianceId', '==', allianceId).get(), db.collection(C.CLI).where('allianceId', '==', allianceId).get()]);
    const clientes = new Map(cs.docs.map((d) => [d.id, d.data() || {}]));
    const yaPedido = new Set(); const items = [];
    ps.docs.forEach((d) => { const x = d.data() || {}; if (x.allianceId !== allianceId) return; yaPedido.add(d.id);
      if (!['ENTREGADO', 'RESUELTO'].includes(x.estado) || x.cobroId) return;
      const c = clientes.get(x.clienteId) || {}; const sv = (c.servicios || []).find((s2) => s2.compraId === d.id) || {};
      items.push({ clave: `p:${d.id}`, pedidoId: d.id, pedidoCodigo: x.codigo, clienteId: x.clienteId, codigo: x.clienteCodigo, nombre: x.clienteNombre, plataforma: x.plataforma, dispositivo: x.dispositivo || sv.dispositivo || '', perfil: sv.perfil || '', entregadoAt: x.actualizadoAt || x.creadoAt || null, vence: aYmdF(sv.fechaRenovacion) || null }); });
    cs.docs.forEach((d) => { const c = d.data() || {}; if (c.allianceId !== allianceId) return;
      (c.servicios || []).forEach((sv) => { if (sv.origenEntrega !== 'sublicuentas' || sv.ventaId || yaPedido.has(sv.compraId)) return;
        items.push({ clave: `e:${d.id}:${sv.compraId}`, entregaCompraId: sv.compraId, clienteId: d.id, codigo: c.codigo, nombre: c.nombre, plataforma: sv.plataformaNombre || sv.plataforma, dispositivo: sv.dispositivo || '', perfil: sv.perfil || '', entregadoAt: sv.entregadoAt || null, vence: aYmdF(sv.fechaRenovacion) || null }); }); });
    items.sort((a, b2) => String(b2.entregadoAt || '').localeCompare(String(a.entregadoAt || '')));
    return ok({ items });
  }

  if (accion === 'confirmar_cobros') { // lote de cobros pendientes que ya entraron (doble clic no duplica)
    const ids = [...new Set((Array.isArray(b.ids) ? b.ids : []).map(idSeguro).filter(Boolean))].slice(0, 200);
    if (!ids.length) return no(400, 'Elija los cobros.');
    const fecha = fechaOk(b.fechaCobro); if (!fecha) return no(400, 'Fecha de cobro no válida (no puede ser futura).');
    if (fecha < inicioDe(actor.allianceId)) return no(400, `La alianza cuenta desde el ${fmtIni(actor.allianceId)}: un cobro de antes no entra al corte (ese dinero ya era de Diana). Déjelo pendiente o use la fecha en que se cobró desde el inicio.`); // R228
    const opRef = db.collection(C.OPS).doc(`${actor.allianceId}_lote_${M.claveLote('confirmar_cobros', ids, actor.allianceId)}`);
    const r = await db.runTransaction(async (tx) => {
      const op = await tx.get(opRef); if (op.exists) return { duplicado: true, confirmados: 0 };
      const snaps = await Promise.all(ids.map((id) => tx.get(db.collection(C.COB).doc(id))));
      const nuevos = [];
      snaps.forEach((sn, i) => { const d = sn.exists ? sn.data() : null; if (d && d.allianceId === actor.allianceId && !d.cobroConfirmado && !d.corteId && !d.anulado) nuevos.push(ids[i]); });
      for (const id of nuevos) tx.set(db.collection(C.COB).doc(id), { cobroConfirmado: true, fechaCobro: fecha, periodoId: M.periodoCorte(fecha).id, confirmadoAt: ahora, confirmadoPor: actor.usuario }, { merge: true });
      tx.set(opRef, { accion: 'confirmar_cobros', ids: nuevos, at: ahora });
      auditar(tx, db, actor, { accion: 'confirmar_cobros', objetivo: C.COB, despues: { ids: nuevos, fechaCobro: fecha } }, ahora);
      return { duplicado: false, confirmados: nuevos.length, ignorados: ids.length - nuevos.length };
    });
    return ok(r);
  }

  if (accion === 'anular_cobro') { // venta/cobro registrado por error: se anula con motivo, nunca se borra
    const doc = await leerPropio(db, C.COB, b.cobroId, actor); if (!doc) return no(404, 'No existe.');
    if (doc.data.corteId) return no(409, 'Ese cobro ya está en un corte cerrado. Corrija con un ajuste.');
    if (doc.data.anulado) return ok({ cobroId: doc.id, duplicado: true });
    const motivo = txt(b.motivo, 200); if (!motivo) return no(400, 'Escriba el motivo.');
    await db.runTransaction(async (tx) => {
      tx.set(doc.ref, { anulado: true, anuladoPor: actor.usuario, anuladoPorTipo: actor.tipo, anuladoAt: ahora, motivoAnulacion: motivo }, { merge: true });
      auditar(tx, db, actor, { allianceId: doc.data.allianceId, accion: 'anular_cobro', objetivo: `${C.COB}/${doc.id}`, antes: { cobroConfirmado: !!doc.data.cobroConfirmado }, despues: { anulado: true }, motivo }, ahora);
    });
    return ok({ cobroId: doc.id, anulado: true });
  }

  if (accion === 'editar_costo') { // Sublicuentas corrige el costo de un cobro (antes del cierre), con motivo
    const bloqueo = soloSub(); if (bloqueo) return bloqueo;
    const doc = await leerPropio(db, C.COB, b.cobroId, actor); if (!doc) return no(404, 'No existe.');
    if (doc.data.corteId) return no(409, 'Ese cobro ya está en un corte cerrado. Corrija con un ajuste.');
    const motivo = txt(b.motivo, 200); if (!motivo) return no(400, 'Escriba el motivo.');
    let c; try { c = centavos(b.costo, 'Costo'); } catch (e) { return no(400, e.publico); }
    await db.runTransaction(async (tx) => {
      tx.set(doc.ref, { costoCentavos: c, costoVerificado: true, costoOrigen: 'editado', costoEditadoPor: actor.usuario, costoEditadoAt: ahora }, { merge: true });
      auditar(tx, db, actor, { allianceId: doc.data.allianceId, accion: 'editar_costo', objetivo: `${C.COB}/${doc.id}`, antes: { costoCentavos: doc.data.costoCentavos ?? null }, despues: { costoCentavos: c }, motivo }, ahora);
    });
    return ok({ cobroId: doc.id, costo: L(c) });
  }

  if (accion === 'listar_cobros') {
    const allianceId = alianzaDe(); if (!allianceId) return no(400, 'Falta alianza.');
    let cobros = (await leerCobros(allianceId)).filter((x) => b.incluirAnulados === true || !x.anulado);
    if (b.periodoId) cobros = cobros.filter((x) => x.periodoId === txt(b.periodoId, 12));
    if (b.pendientes === true) cobros = cobros.filter((x) => !x.cobroConfirmado);
    if (b.clienteId) cobros = cobros.filter((x) => x.clienteId === idSeguro(b.clienteId));
    return ok({ cobros: cobros.map((x) => vistaCobro(x.id, x)).sort((a, c) => String(c.fechaCobro || '9').localeCompare(String(a.fechaCobro || '9'))) });
  }

  // R280 · Revisar un corte ya cerrado: ventas que llevaron precio de tabla estando en una cuenta completa de Diana (se cobraron dos veces)
  const doblesDeCorte = async (allianceId, periodoId) => {
    const corteId = `${allianceId}_${periodoId}`;
    const xs = (await leerCobrosCrudos(allianceId)).filter((x) => x.corteId === corteId && !x.anulado && Number(x.costoCentavos || 0) > 0 && x.costoOrigen === 'tabla_diana');
    const ctas = (await leerCuentas(allianceId)).filter((c) => c.estado === 'activa');
    const nk = (p) => String(p || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]/g, '');
    const fam = (p) => { const k = nk(p); return ['netflix', 'disney', 'hbo', 'max', 'prime', 'paramount', 'crunchyroll', 'vix', 'spotify', 'youtube', 'universal', 'viki', 'apple', 'canva', 'deezer'].find((f) => k.includes(f)) || k; };
    const comp = new Map(ctas.map((c) => [`${fam(c.plataforma)}|${String(c.correo || '').toLowerCase()}`, c]));
    const clis = new Map(); (await db.collection(C.CLI).where('allianceId', '==', allianceId).get()).docs.forEach((d) => clis.set(d.id, d.data() || {}));
    const out = [];
    for (const x of xs) { let correo = String(x.cuentaCorreo || '').toLowerCase();
      if (!correo && clis.has(x.clienteId)) { const svs = (clis.get(x.clienteId).servicios || []).filter((sv) => sv.correo && fam(sv.plataformaNombre || sv.plataforma) === fam(x.plataforma)); if (svs.length === 1) correo = String(svs[0].correo).toLowerCase(); }
      const c = correo && comp.get(`${fam(x.plataforma)}|${correo}`); if (!c) continue;
      out.push({ cobroId: x.id, cliente: `${x.clienteCodigo || ''} ${x.clienteNombre || ''}`.trim(), plataforma: x.plataforma, correo, fechaCobro: x.fechaCobro || '', cobrado: L(x.ingresoCentavos), deMasCentavos: Number(x.costoCentavos), deMas: L(x.costoCentavos), cuentaPrecio: L(c.precioCentavos || 0) }); }
    return out.sort((a, b2) => a.cliente.localeCompare(b2.cliente));
  };
  if (accion === 'revisar_corte_cerrado') {
    const bloqueo = soloSub(); if (bloqueo) return bloqueo;
    const allianceId = alianzaDe(); if (!allianceId) return no(400, 'Falta alianza.');
    const periodoId = String(b.periodoId || ''); if (!M.periodoPorId(periodoId)) return no(400, 'Corte no válido.');
    const cr = await db.collection(C.COR).doc(`${allianceId}_${periodoId}`).get(); if (!cr.exists) return no(404, 'Ese corte no está cerrado.');
    const dobles = await doblesDeCorte(allianceId, periodoId), total = dobles.reduce((t, x) => t + x.deMasCentavos, 0);
    const aj = await db.collection(C.AJU).doc(`${allianceId}_doble_${periodoId}`).get();
    return ok({ periodoId, aPagar: L((cr.data() || {}).aPagarCentavos || 0), dobles: dobles.map(({ deMasCentavos, ...r }) => r), total: L(total), quedaba: L(((cr.data() || {}).aPagarCentavos || 0) - total), ajusteAplicado: aj.exists ? { monto: L((aj.data() || {}).centavos || 0), periodoAplica: (aj.data() || {}).periodoAplica } : null });
  }
  if (accion === 'aplicar_ajuste_corte') {
    const bloqueo = soloSub(); if (bloqueo) return bloqueo;
    const allianceId = alianzaDe(); if (!allianceId) return no(400, 'Falta alianza.');
    const periodoId = String(b.periodoId || ''); if (!M.periodoPorId(periodoId)) return no(400, 'Corte no válido.');
    const cr = await db.collection(C.COR).doc(`${allianceId}_${periodoId}`).get(); if (!cr.exists) return no(404, 'Ese corte no está cerrado.');
    const dobles = await doblesDeCorte(allianceId, periodoId), total = dobles.reduce((t, x) => t + x.deMasCentavos, 0);
    if (!total) return no(409, 'Ese corte no tiene doble cobro.');
    const aplica = perActual(allianceId).id; if (aplica === periodoId) return no(409, 'El ajuste va al corte siguiente.');
    const yaCerrado = (await db.collection(C.COR).doc(`${allianceId}_${aplica}`).get()).exists; if (yaCerrado) return no(409, 'El corte actual ya está cerrado.');
    const ref = db.collection(C.AJU).doc(`${allianceId}_doble_${periodoId}`), per0 = M.periodoPorId(periodoId);
    const fd = (y) => y.split('-').reverse().slice(0, 2).join('/');
    const r = await db.runTransaction(async (tx) => {
      const ya = await tx.get(ref); if (ya.exists) return { duplicado: true };
      const descripcion = `Ajuste corte ${fd(per0.inicio)}–${fd(per0.fin)}: ${dobles.length} venta(s) en cuentas completas cobradas dos veces`;
      tx.set(ref, { allianceId, tipo: 'doble_cobro', corteOrigen: periodoId, periodoAplica: aplica, centavos: total, descripcion, cobros: dobles.map((x) => x.cobroId), creadoAt: ahora, creadoPor: actor.usuario });
      auditar(tx, db, actor, { allianceId, accion: 'aplicar_ajuste_corte', objetivo: `${C.AJU}/${ref.id}`, despues: { centavos: total, periodoAplica: aplica, ventas: dobles.length } }, ahora);
      avisar(tx, db, { para: 'alianza', allianceId, tipo: 'ajuste_corte', ref: ref.id, texto: `✅ Sublicuentas le rebajó ${L$(total)}\n${descripcion}.\nSe le descuenta en el corte que está corriendo.` }, ahora);
      return { duplicado: false };
    });
    if (r.duplicado) return no(409, 'Ese ajuste ya se aplicó.');
    return ok({ total: L(total), ventas: dobles.length, periodoAplica: aplica });
  }

  if (accion === 'ver_corte') { // vista en vivo del corte (o la instantánea si ya se cerró)
    const allianceId = alianzaDe(); if (!allianceId) return no(400, 'Falta alianza.');
    let per; try { per = b.periodoId ? M.periodoPorId(b.periodoId) : perActual(allianceId); } catch (_) { return no(400, 'Corte no válido.'); }
    if (antesDelInicio(allianceId, per)) return ok({ estado: 'ANTES_DEL_INICIO', periodoId: per.id, inicioAlianza: inicioDe(allianceId), resumen: null, mensaje: `La alianza empieza el ${fmtIni(allianceId)}: no hay corte antes.` }); // R228 · las pantallas lo saltan
    const cerrado = await db.collection(C.COR).doc(`${allianceId}_${per.id}`).get();
    if (cerrado.exists) { const d = cerrado.data(); return ok({ estado: d.estado, cerradoAt: d.cerradoAt, resumen: d.resumen, instantanea: d.instantanea, integra: M.verificarInstantanea(d.instantanea), libro: d.libro || null }); }
    const { cobros, corte } = await calcular(allianceId, per.id);
    return ok({ estado: 'ABIERTO', periodoId: per.id, inicioAlianza: inicioDe(allianceId), sePuedeCerrar: hoy >= per.fin, resumen: vistaCorte(corte, cobros) });
  }

  if (accion === 'revisar_perdida') { // Sublicuentas autoriza cerrar un corte con utilidad negativa
    const bloqueo = soloSub(); if (bloqueo) return bloqueo;
    const allianceId = alianzaDe(); let per; try { per = M.periodoPorId(b.periodoId); } catch (_) { return no(400, 'Corte no válido.'); } if (antesDelInicio(alianzaDe(), per)) return no(400, `La alianza empieza el ${fmtIni(alianzaDe())}: no hay corte antes.`);
    if (!ALZ.MARCAS[allianceId]) return no(400, 'Falta alianza.');
    const nota = txt(b.nota, 300); if (!nota) return no(400, 'Escriba la nota de revisión.');
    await db.runTransaction(async (tx) => {
      tx.set(db.collection(C.ALZ).doc(allianceId), { perdidasRevisadas: { [per.id]: { por: actor.usuario, at: ahora, nota } } }, { merge: true });
      auditar(tx, db, actor, { allianceId, accion: 'revisar_perdida', objetivo: per.id, motivo: nota }, ahora);
    });
    return ok({ periodoId: per.id });
  }

  if (accion === 'cerrar_corte') { // Diana cierra el 15 o el último día; desde aquí cuenta como ingreso de Sublicuentas
    const bloqueo = soloAlianza(); if (bloqueo) return bloqueo;
    let per; try { per = M.periodoPorId(b.periodoId); } catch (_) { return no(400, 'Corte no válido.'); } if (antesDelInicio(alianzaDe(), per)) return no(400, `La alianza empieza el ${fmtIni(alianzaDe())}: no hay corte antes.`);
    if (hoy < per.fin) return no(409, `Este corte se cierra el ${per.fin}.`);
    const allianceId = actor.allianceId, corteRef = db.collection(C.COR).doc(`${allianceId}_${per.id}`);
    const previo = await corteRef.get();
    if (previo.exists) { const p0 = previo.data() || {}; return ok({ duplicado: true, corteId: corteRef.id, aPagar: L(p0.aPagarCentavos), libro: p0.libro || null }); }
    const { cobros, corte } = await calcular(allianceId, per.id);
    if (corte.bloqueados.length) return res.status(409).json({ ok: false, error: `Hay ${corte.bloqueados.length} cobro(s) sin costo. Sublicuentas debe ponerles costo antes del cierre.`, resumen: vistaCorte(corte, cobros) });
    if (!corte.incluidos.length && !(corte.cargos || []).length) return no(409, 'No hay cobros confirmados en este corte.');
    const alz = await db.collection(C.ALZ).doc(allianceId).get();
    const revision = ((((alz.exists && alz.data()) || {}).perdidasRevisadas) || {})[per.id];
    if (corte.conPerdida && !revision) return res.status(409).json({ ok: false, error: 'El corte sale con pérdida. Sublicuentas debe revisarlo antes del cierre.', resumen: vistaCorte(corte, cobros) });
    const inst = M.instantanea({ ...corte, perdidaRevisada: !!revision }, { aprobadoPor: actor.usuario, aprobadoAt: ahora });
    const r = await db.runTransaction(async (tx) => {
      const ya = await tx.get(corteRef); if (ya.exists) return { duplicado: true };
      const snaps = await Promise.all(corte.incluidos.map((id) => tx.get(db.collection(C.COB).doc(id))));
      if (snaps.some((sn) => !sn.exists || sn.data().corteId)) return { error: 'Algún cobro cambió mientras cerraba. Intente de nuevo.' };
      const porId = new Map(cobros.map((x) => [x.id, x]));
      const subPorCli = new Map(); (corte.cargos || []).forEach((cg) => { const mm = /^sub:([^:]+):([^:]+):(\d+):(\d{4}-\d{2}-\d{2})$/.exec(cg.id || ''); if (mm) { if (!subPorCli.has(mm[1])) subPorCli.set(mm[1], []); subPorCli.get(mm[1]).push({ key: mm[2], hasta: mm[4] }); } });
      const subCli = new Map(); for (const cid of subPorCli.keys()) { const sn = await tx.get(db.collection(C.CLI).doc(cid)); subCli.set(cid, { data: sn.exists ? sn.data() : null }); }
      for (const id of corte.incluidos) { const x = porId.get(id) || {}; // R253 · el precio de tabla usado queda guardado en el cobro
        tx.set(db.collection(C.COB).doc(id), { corteId: corteRef.id, ...(x.costoOrigen === 'tabla_diana' ? { costoCentavos: x.costoCentavos, costoVerificado: true, costoOrigen: 'tabla_diana', costoRealCentavos: x.costoRealCentavos ?? null, tablaProducto: x.tablaProducto, tablaVeces: x.tablaVeces, meses: x.meses, bpDiana: 10000 } : {}) }, { merge: true }); }
      for (const cg of corte.cargos || []) { const mm = /^cta:([^:]+):(\d+):(\d{4}-\d{2}-\d{2})$/.exec(cg.id || ''); if (mm) tx.set(db.collection(C.CTA).doc(mm[1]), { fechaRenovacion: mm[3], ultimoCorte: per.id, actualizadoAt: ahora }, { merge: true }); } // R263 · la fecha avanza sola
      // R267 · clientes en cuentas Sublicuentas: lo cobrado queda marcado en el servicio (tablaDesde) para no cobrarlo otra vez
      for (const [cid, xs] of subPorCli) { const cd = (subCli.get(cid) || {}).data || {}; const servicios = Array.isArray(cd.servicios) ? cd.servicios.slice() : [];
        xs.forEach(({ key, hasta }) => { const i = servicios.findIndex((x, j) => x && svKey(x, j).replace(/:/g, '_') === key); if (i >= 0 && (!servicios[i].tablaDesde || servicios[i].tablaDesde < hasta)) servicios[i] = { ...servicios[i], tablaDesde: hasta, tablaUltimoCorte: per.id }; });
        tx.set(db.collection(C.CLI).doc(cid), { servicios, actualizadoAt: ahora }, { merge: true }); }
      tx.set(corteRef, { allianceId, periodoId: per.id, estado: 'CERRADO', cerradoAt: ahora, cerradoPor: actor.usuario, resumen: vistaCorte(corte, cobros), instantanea: inst, aPagarCentavos: corte.saldoCentavos, libro: { estado: 'pendiente' } });
      avisar(tx, db, { para: 'sublicuentas', allianceId, tipo: 'corte_cerrado', ref: corteRef.id, texto: (() => { const cg = corte.cargos || [], su = (t) => cg.filter((c) => c.reparto === 'diana' && c.tipo === t).reduce((x, c) => x + Number(c.costoCentavos || 0), 0); // R276 · una sola cifra, igual que en pantalla
        const fd = (y) => y.split('-').reverse().slice(0, 2).join('/'), ventas = Number(corte.costosCentavos || 0) + Number(corte.sublicuentasCentavos || 0), cc = su('cuenta_completa'), cs = su('cuenta_sublicuentas');
        return `🧾 ${(ALZ.MARCAS[allianceId] || {}).nombre || allianceId} cerró su corte del ${fd(per.inicio)} al ${fd(per.fin)}\n💰 Diana paga: ${L$(corte.saldoCentavos)}\n· Ventas y renovaciones (tabla): ${L$(ventas)}${cc ? `\n· Cuentas completas: ${L$(cc)}` : ''}${cs ? `\n· Clientes en cuentas Sublicuentas: ${L$(cs)}` : ''}${corte.saldoCentavos - ventas - cc - cs ? `\n· Otros: ${L$(corte.saldoCentavos - ventas - cc - cs)}` : ''}\nYa está en Finanzas › Pendientes.`; })() }, ahora);
      auditar(tx, db, actor, { accion: 'cerrar_corte', objetivo: `${C.COR}/${corteRef.id}`, despues: { periodoId: per.id, aPagarCentavos: corte.saldoCentavos, huella: inst.huella } }, ahora);
      return { duplicado: false };
    });
    if (r.error) return no(409, r.error);
    const libro = await asentarEnLibro(db, corteRef, ahora);
    return ok({ ...r, corteId: corteRef.id, aPagar: L(corte.saldoCentavos), libro });
  }

  if (accion === 'reintentar_libro') { // Sublicuentas: si el libro falló al cerrar, se reintenta (no duplica)
    const bloqueo = soloSub(); if (bloqueo) return bloqueo;
    const allianceId = alianzaDe(); let per; try { per = M.periodoPorId(b.periodoId); } catch (_) { return no(400, 'Corte no válido.'); } if (antesDelInicio(alianzaDe(), per)) return no(400, `La alianza empieza el ${fmtIni(alianzaDe())}: no hay corte antes.`);
    const ref = db.collection(C.COR).doc(`${allianceId}_${per.id}`);
    if (!(await ref.get()).exists) return no(404, 'No existe.');
    return ok({ libro: await asentarEnLibro(db, ref, ahora) });
  }

  if (accion === 'reportar_pago') { // Diana avisa que pagó; el dinero lo registra Sublicuentas en Pendientes con el banco real
    const bloqueo = soloAlianza(); if (bloqueo) return bloqueo;
    let per; try { per = M.periodoPorId(b.periodoId); } catch (_) { return no(400, 'Corte no válido.'); } if (antesDelInicio(alianzaDe(), per)) return no(400, `La alianza empieza el ${fmtIni(alianzaDe())}: no hay corte antes.`);
    const ref = db.collection(C.COR).doc(`${actor.allianceId}_${per.id}`); const sn = await ref.get();
    if (!sn.exists) return no(404, 'Ese corte no está cerrado.');
    let monto; try { monto = centavos(b.monto, 'Monto'); } catch (e) { return no(400, e.publico); }
    const fecha = fechaOk(b.fecha); if (!fecha) return no(400, 'Fecha no válida.');
    const aviso = { montoCentavos: monto, fecha, referencia: txt(b.referencia, 80), por: actor.usuario, at: ahora };
    await db.runTransaction(async (tx) => {
      tx.set(ref, { pagosReportados: [...((sn.data() || {}).pagosReportados || []), aviso] }, { merge: true });
      auditar(tx, db, actor, { accion: 'reportar_pago', objetivo: `${C.COR}/${ref.id}`, despues: aviso }, ahora);
      avisar(tx, db, { para: 'sublicuentas', allianceId: actor.allianceId, tipo: 'pago_avisado', ref: ref.id, texto: `💸 Publinexthn avisa pago del corte ${per.id}: ${L$(monto)} (${fecha})${aviso.referencia ? '\nReferencia: ' + aviso.referencia : ''}\nConfírmelo en Pendientes cuando lo vea en el banco.` }, ahora);
    });
    return ok({ reportado: L(monto) });
  }

  if (accion === 'listar_cortes') {
    const allianceId = alianzaDe(); if (!allianceId) return no(400, 'Falta alianza.');
    const snap = await db.collection(C.COR).where('allianceId', '==', allianceId).get();
    const cortes = snap.docs.map((d) => { const x = d.data() || {}; return { id: d.id, periodoId: x.periodoId, estado: x.estado, cerradoAt: x.cerradoAt, aPagar: L(x.aPagarCentavos), reportado: L((x.pagosReportados || []).reduce((a, p) => a + p.montoCentavos, 0)), libro: (x.libro || {}).estado || null }; })
      .filter((x) => x.id.startsWith(allianceId + '_')).sort((a, c) => String(c.periodoId).localeCompare(String(a.periodoId)));
    return ok({ cortes });
  }


  // ================================================================ R215 · ETAPA D — tablero y Mi negocio
  // Todas las cuentas salen del servidor (la Web y la APK solo pintan). Ganancia de Diana = 50 % de (precio − costo)
  // de cada cobro confirmado con costo; «Cuota de liquidación» = costo + parte de Sublicuentas (lo que paga en el corte).
  if (accion === 'tablero') {
    const allianceId = alianzaDe(); if (!allianceId) return no(400, 'Falta alianza.');
    const todos = (await leerCobros(allianceId)).filter((x) => !x.anulado);
    const cli = (await db.collection(C.CLI).where('allianceId', '==', allianceId).get()).docs.map((d) => ({ id: d.id, ...(d.data() || {}) })).filter((c) => c.allianceId === allianceId);
    const cobrados = todos.filter((x) => x.cobroConfirmado && x.fechaCobro);
    const rep = await leerReparto(allianceId); // R252
    const sumarDias = (ymd, n) => { const d = new Date(ymd + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
    const diaSemana = new Date(hoy + 'T12:00:00Z').getUTCDay(); // lunes = inicio de semana
    const quincena = M.periodoCorte(hoy);
    const rangos = { hoy: [hoy, hoy], semana: [sumarDias(hoy, -((diaSemana + 6) % 7)), hoy], quincena: [quincena.inicio, quincena.fin], mes: [hoy.slice(0, 7) + '-01', hoy], anio: [hoy.slice(0, 4) + '-01-01', hoy] };
    const partes = (x) => { if (x.costoCentavos == null || !x.costoVerificado) return null; const u = x.ingresoCentavos - x.costoCentavos; const r = M.repartir(u, x.bpDiana != null ? x.bpDiana : bpDe(rep, x)); return { u, d: r.dianaCentavos, s: r.sublicuentasCentavos, c: x.costoCentavos }; };
    const kpi = ([a, z]) => {
      const xs = cobrados.filter((x) => x.fechaCobro >= a && x.fechaCobro <= z);
      let cobrado = 0, ganancia = 0, cuota = 0, sinCosto = 0;
      for (const x of xs) { cobrado += x.ingresoCentavos; const p = partes(x); if (!p) { sinCosto++; continue; } ganancia += p.d; cuota += p.c + p.s; }
      return { ventas: xs.filter((x) => x.tipo !== 'renovacion').length, renovaciones: xs.filter((x) => x.tipo === 'renovacion').length, cobrado: L(cobrado), ganancia: L(ganancia), cuota: L(cuota), sinCosto, ticket: xs.length ? L(Math.round(cobrado / xs.length)) : L(0) };
    };
    const periodos = {}; for (const k of Object.keys(rangos)) periodos[k] = { desde: rangos[k][0], hasta: rangos[k][1], ...kpi(rangos[k]) };
    // R277 · lo que Diana le da a Sublicuentas también lleva sus cuentas completas y sus clientes en cuentas Sublicuentas (los cargos de cada corte),
    // no solo la tabla de lo vendido; y su ganancia es lo cobrado menos todo eso. Cortes cerrados: lo que quedó al cerrar; abiertos: en vivo.
    const cen = (t) => Math.round(Number(String(t || '0').replace(/[L,\s]/gi, '')) * 100) || 0;
    const cargosCache = new Map();
    const cargosDe = async (per) => { if (cargosCache.has(per.id)) return cargosCache.get(per.id);
      const cr = await db.collection(C.COR).doc(`${allianceId}_${per.id}`).get(); let v;
      if (cr.exists) { const r = (cr.data() || {}).resumen || {}; v = cen(r.costosFijosDiana); }
      else v = (await cargosDelCorte(allianceId, per.id)).filter((c) => c.reparto === 'diana').reduce((a, c) => a + Number(c.costoCentavos || 0), 0);
      cargosCache.set(per.id, v); return v; };
    for (const k of ['quincena', 'mes', 'anio']) {
      const [a, z] = rangos[k]; let per = M.periodoCorte(a < inicioDe(allianceId) ? inicioDe(allianceId) : a), cuentas = 0, n = 0;
      while (per.inicio <= z && per.inicio <= hoy && n < 30) { if (!antesDelInicio(allianceId, per)) cuentas += await cargosDe(per); const d = new Date(per.fin + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + 1); per = M.periodoCorte(d.toISOString().slice(0, 10)); n++; }
      const P = periodos[k]; Object.assign(P, { cuotaTabla: P.cuota, cuentas: L(cuentas), cuota: L(cen(P.cuota) + cuentas), ganancia: L(cen(P.ganancia) - cuentas) });
    }
    // Por cliente (ranking y riesgo) y por plataforma (Mis ganancias)
    const porCli = new Map(), porPlat = new Map();
    for (const x of cobrados) {
      const p = partes(x);
      const c = porCli.get(x.clienteId) || { clienteId: x.clienteId, codigo: x.clienteCodigo, nombre: x.clienteNombre, ingreso: 0, ganancia: 0, compras: 0, primera: x.fechaCobro, ultima: x.fechaCobro };
      c.ingreso += x.ingresoCentavos; c.ganancia += p ? p.d : 0; c.compras++; if (x.fechaCobro < c.primera) c.primera = x.fechaCobro; if (x.fechaCobro > c.ultima) c.ultima = x.fechaCobro; porCli.set(x.clienteId, c);
      const k = claveP(x.plataforma);
      const q = porPlat.get(k) || { plataforma: x.plataforma, cobros: 0, ingreso: 0, costo: 0, utilidad: 0, diana: 0, sublicuentas: 0, sinCosto: 0 };
      q.cobros++; q.ingreso += x.ingresoCentavos; if (p) { q.costo += p.c; q.utilidad += p.u; q.diana += p.d; q.sublicuentas += p.s; } else q.sinCosto++; porPlat.set(k, q);
    }
    const vigente = new Set(todos.filter((x) => x.vence && x.vence >= hoy).map((x) => x.clienteId));
    // R221 · servicios de la ficha (entregados o importados del Excel) también cuentan para vencimientos
    const aYmd = (f) => { const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(String(f || '')); return m ? `${m[3]}-${m[2]}-${m[1]}` : ''; };
    const deFicha = cli.flatMap((c) => (c.estado === 'inactivo' ? [] : (c.servicios || []).map((sv) => ({ id: sv.compraId || '', clienteId: c.id, clienteCodigo: c.codigo, clienteNombre: c.nombre, plataforma: sv.plataformaNombre || sv.plataforma, vence: aYmd(sv.fechaRenovacion), ingresoCentavos: sv.precioReferenciaCentavos || 0 })))).filter((x) => x.vence);
    for (const x of deFicha) if (x.vence >= hoy) vigente.add(x.clienteId);
    const limite = sumarDias(hoy, 7);
    // Último servicio por cliente+plataforma: vence pronto, o venció y no se renovó (en riesgo).
    const ultimo = new Map();
    for (const x of [...todos.filter((y) => !y.anulado), ...deFicha]) { if (!x.vence) continue; const k = `${x.clienteId}|${claveP(x.plataforma)}`; const u = ultimo.get(k); if (!u || x.vence > u.vence) ultimo.set(k, x); }
    const venc = [...ultimo.values()].map((x) => ({ cobroId: x.id, clienteId: x.clienteId, codigo: x.clienteCodigo, nombre: x.clienteNombre, plataforma: x.plataforma, vence: x.vence, precio: L(x.ingresoCentavos) }));
    const ranking = [...porCli.values()].map((c) => ({ ...c, ingreso: L(c.ingreso), ganancia: L(c.ganancia), _i: c.ingreso, _g: c.ganancia }));
    const top = (k) => ranking.slice().sort((a, b2) => (b2[k] - a[k]) || String(a.codigo).localeCompare(String(b2.codigo))).slice(0, 10).map(({ _i, _g, ...r }) => r);
    const pend = todos.filter((x) => !x.cobroConfirmado);
    return ok({
      hoy, periodos,
      clientes: { total: cli.length, activos: cli.filter((c) => (c.estado || 'activo') === 'activo').length, conServicioVigente: vigente.size },
      pendientesCobro: { cantidad: pend.length, monto: L(pend.reduce((a, x) => a + x.ingresoCentavos, 0)) },
      vencenPronto: venc.filter((v) => v.vence >= hoy && v.vence <= limite).sort((a, b2) => a.vence.localeCompare(b2.vence)),
      vencimientos: venc.filter((v) => v.vence >= sumarDias(hoy, -90)).sort((a, b2) => a.vence.localeCompare(b2.vence)), // R239 · lista completa para filtros (vencidos 90 días hacia atrás y todo lo que viene)
      vencen30: venc.filter((v) => v.vence >= hoy && v.vence <= sumarDias(hoy, 30)).sort((a, b2) => a.vence.localeCompare(b2.vence)), // R237 · vista de Sublicuentas: quiénes renuevan en el mes
      enRiesgo: venc.filter((v) => v.vence < hoy && v.vence >= sumarDias(hoy, -30)).sort((a, b2) => b2.vence.localeCompare(a.vence)),
      mejores: { porIngreso: top('_i'), porGanancia: top('_g'), porFrecuencia: top('compras'), masAntiguos: ranking.slice().sort((a, b2) => String(a.primera).localeCompare(String(b2.primera))).slice(0, 10).map(({ _i, _g, ...r }) => r) },
      porPlataforma: [...porPlat.values()].sort((a, b2) => b2.ingreso - a.ingreso).map((q) => ({ ...q, ingreso: L(q.ingreso), costo: L(q.costo), utilidad: L(q.utilidad), diana: L(q.diana), sublicuentas: L(q.sublicuentas) })),
    });
  }

  if (accion === 'mi_negocio') {
    const allianceId = alianzaDe(); if (!ALZ.MARCAS[allianceId]) return no(400, 'Falta alianza.');
    const sn = await db.collection(C.ALZ).doc(allianceId).get(); const d = (sn.exists && sn.data()) || {};
    const costos = Object.values(d.costos || {}).map((c) => ({ plataforma: c.plataforma, costo: L(c.costoCentavos) })).sort((a, b2) => String(a.plataforma).localeCompare(String(b2.plataforma)));
    // R242 · también el costo por cuenta (p. ej. cada Netflix VIP) y los costos fijos vigentes; la cuenta va enmascarada
    const costosCuenta = Object.values(d.costosCuenta || {}).map((c) => ({ plataforma: c.plataforma, cuenta: c.cuenta || '', costo: L(c.costoCentavos), centavos: c.costoCentavos })).sort((a, b2) => String(a.plataforma).localeCompare(String(b2.plataforma)) || String(a.cuenta).localeCompare(String(b2.cuenta)));
    const fijos = (d.fijos || []).filter((f) => !f.hasta).map((f) => ({ plataforma: f.plataforma, cuentaRef: f.cuentaRef || '', costo: L(f.costoCentavos), desde: f.desde }));
    return ok({ costosCuenta, fijos, marca: ALZ.MARCAS[allianceId].nombre, perfil: { lema: 'Tu pantalla, tu mundo', contacto: ALZ.MARCAS[allianceId].telefono || '', horario: '', correo: '', ...(d.perfil || {}) }, costos, mediosPago: d.mediosPago || { lista: [], autorizado: false } });
  }

  // R232 · Logo y personaje propios de la alianza: Diana (o Sublicuentas por ella) los cambia en «Mi negocio».
  // Se guardan aparte (alianza_marcas/{id}), se sirven por URL con versión y salen en el portal, la APK y las fichas.
  if (accion === 'ver_marca') {
    const aid = alianzaDe(); if (!ALZ.MARCAS[aid]) return no(400, 'Falta alianza.');
    const sn = await db.collection('alianza_marcas').doc(aid).get(); const d = (sn.exists && sn.data()) || {};
    const v = encodeURIComponent(String(d.actualizadoAt || ''));
    return ok({ logo: d.logo ? `/api/alianza?marca=${aid}&img=logo&v=${v}` : '', personaje: d.personaje ? `/api/alianza?marca=${aid}&img=personaje&v=${v}` : '' });
  }
  if (accion === 'guardar_marca') {
    const aid = alianzaDe(); if (!ALZ.MARCAS[aid]) return no(400, 'Falta alianza.');
    const cambios = {};
    for (const k of ['logo', 'personaje']) {
      if (b[k] === undefined) continue;
      if (b[k] === null || b[k] === '') { cambios[k] = null; continue; } // volver a la imagen original
      const t = String(b[k]);
      if (!/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(t)) return no(400, 'La imagen debe ser PNG, JPG o WEBP.');
      if (t.length > 420000) return no(400, 'La imagen es muy pesada (máximo ≈300 KB).');
      cambios[k] = t;
    }
    if (!Object.keys(cambios).length) return no(400, 'Elija una imagen.');
    const ref = db.collection('alianza_marcas').doc(aid);
    await db.runTransaction(async (tx) => {
      tx.set(ref, { ...cambios, allianceId: aid, actualizadoAt: ahora, por: actor.usuario }, { merge: true });
      auditar(tx, db, actor, { allianceId: aid, accion: 'guardar_marca', objetivo: `alianza_marcas/${aid}`, despues: Object.fromEntries(Object.entries(cambios).map(([k, v]) => [k, v ? 'imagen nueva' : 'original'])) }, ahora);
    });
    return ok({ guardado: Object.keys(cambios) });
  }

  if (accion === 'guardar_negocio') { // Diana: contacto, horario, correo y lema de su marca (los medios de cobro esperan autorización)
    const bloqueo = soloAlianza(); if (bloqueo) return bloqueo;
    const p = b.perfil || {};
    const tel = telefono(p.contacto); if (tel === null) return no(400, 'WhatsApp no válido.');
    const correo = txt(p.correo, 120); if (correo && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(correo)) return no(400, 'Correo no válido.');
    const perfil = { lema: txt(p.lema, 80) || 'Tu pantalla, tu mundo', contacto: tel, horario: txt(p.horario, 120), correo };
    const ref = db.collection(C.ALZ).doc(actor.allianceId);
    await db.runTransaction(async (tx) => {
      const sn = await tx.get(ref); const antes = ((sn.exists && sn.data()) || {}).perfil || null;
      tx.set(ref, { perfil, actualizadoAt: ahora }, { merge: true });
      auditar(tx, db, actor, { accion: 'guardar_negocio', objetivo: `${C.ALZ}/${actor.allianceId}`, antes, despues: perfil }, ahora);
    });
    return ok({ perfil });
  }


  // ================================================================ R216 · ETAPA D completa — pedidos/entregas, combos, analítica, reportes
  const ESTADOS_PEDIDO = ['SOLICITADO', 'EN_PROCESO', 'ENTREGADO', 'INCIDENCIA', 'RESUELTO', 'RECHAZADO'];
  const vistaPedido = (id, d) => ({ id, codigo: d.codigo, clienteId: d.clienteId, clienteCodigo: d.clienteCodigo, clienteNombre: d.clienteNombre, plataforma: d.plataforma, tipo: d.tipo, dispositivo: d.dispositivo || '', cobroId: d.cobroId || null, vendidoAt: d.vendidoAt || null, nota: d.nota || '', cuentaCompleta: !!d.cuentaCompleta, cuentaCompletaId: d.cuentaCompletaId || null,
    estado: d.estado, cuentaRef: d.cuentaRef || '', respuesta: d.respuesta || '', incidencia: d.incidencia || '', creadoAt: d.creadoAt, actualizadoAt: d.actualizadoAt || d.creadoAt, historial: d.historial || [] });

  const DISPOSITIVOS = ['TV', 'Celular', 'PC', 'Tablet'];
  // ================================================================ R257 · Diana edita los servicios de su cliente y mueve cuentas
  // · Sus cuentas Netflix VIP: puede cambiar correo, clave, perfil, PIN y dispositivo. Las que entregó Sublicuentas: solo dispositivo.
  // · La fecha de vencimiento NO se cambia aquí: solo con una venta.
  // · Quitar servicio y pasar la cuenta a otro cliente: lo hace sola. Nada se borra: la línea queda en «serviciosAnteriores».
  // · Cada movimiento queda en alianza_movimientos (correo sí, clave NUNCA) y Sublicuentas recibe un aviso.
  // R261 · «Qué ve el cliente en su enlace» (igual que las fichas de Sublicuentas): plataforma, todos, correo_clave, solo_correo, solo_pin o personalizado
  const VIS_MODOS = ['plataforma', 'todos', 'correo_clave', 'solo_correo', 'solo_pin', 'personalizado'];
  const visNorm = (v) => { if (!v || typeof v !== 'object') return null; const modo = VIS_MODOS.includes(String(v.modo)) ? String(v.modo) : null; if (!modo) return null;
    return modo === 'personalizado' ? { modo, correo: v.correo === true, clave: v.clave === true, pin: v.pin === true } : { modo }; };
  const visTxt = (v) => ({ plataforma: 'según la plataforma', todos: 'todo', correo_clave: 'correo y clave', solo_correo: 'solo correo', solo_pin: 'solo PIN' })[(v || {}).modo] || ['correo', 'clave', 'PIN'].filter((k, i) => v && v[['correo', 'clave', 'pin'][i]]).join(', ') || 'nada';
  const svVista = (sv, idx, conClave) => { const plat = sv.plataformaNombre || sv.plataforma || ''; const vip = esVip(plat);
    return { idx, huella: huellaCuenta(plat, sv.correo || ''), plataforma: plat, correo: sv.correo || '', perfil: sv.perfil || '', pin: vip && conClave ? (sv.pinPerfil || '') : '', clave: vip && conClave ? (sv.clave || '') : '', dispositivo: sv.dispositivo || '',
      vence: (/^(\d{2})\/(\d{2})\/(\d{4})$/.exec(sv.fechaRenovacion || '') || []).slice(1).reverse().join('-') || null, esVip: vip, editable: vip || sv.origenEntrega === 'diana', visibilidad: visNorm(sv.visibilidadUrl) || { modo: 'plataforma' }, deSublicuentas: sv.origenEntrega === 'sublicuentas', compraId: sv.compraId || null, conVenta: !!sv.ventaId }; };
  const movimiento = (tx, datos) => tx.set(db.collection(C.MOV).doc(), { allianceId: actor.allianceId, por: actor.usuario, actorTipo: actor.tipo, at: ahora, ...datos });
  const svDe = (cd, b) => { const servicios = Array.isArray(cd.servicios) ? cd.servicios.slice() : []; const idx = Number(b.idx); const sv = Number.isInteger(idx) ? servicios[idx] : null;
    if (!sv) return { error: 'Esa cuenta ya no está en la ficha. Actualice.' };
    if (b.huella && b.huella !== huellaCuenta(sv.plataformaNombre || sv.plataforma, sv.correo || '')) return { error: 'La ficha cambió mientras tanto. Actualice.' };
    return { servicios, idx, sv }; };

  if (accion === 'servicios_cliente') {
    const bloqueo = soloAlianza(); if (bloqueo) return bloqueo;
    const doc = await leerPropio(db, C.CLI, b.id, actor); if (!doc) return no(404, 'No existe.');
    return ok({ servicios: (doc.data.servicios || []).map((sv, i) => svVista(sv, i, true)), anteriores: (doc.data.serviciosAnteriores || []).slice(-20).reverse().map((x) => ({ plataforma: x.plataforma, correo: x.correo || '', quitadoAt: x.quitadoAt, motivo: x.motivo || '', pasoA: x.pasoA || null })), dispositivos: DISPOSITIVOS });
  }

  if (accion === 'editar_servicio' || accion === 'quitar_servicio' || accion === 'mover_servicio') {
    const bloqueo = soloAlianza(); if (bloqueo) return bloqueo;
    const operationId = idSeguro(b.operationId); if (!operationId || operationId.length < 8) return no(400, 'Falta operationId.');
    const cliRef = db.collection(C.CLI).doc(String(b.clienteId || '').replace(/[\/]/g, '').slice(0, 200) || '-');
    const destId = accion === 'mover_servicio' && b.destinoId ? String(b.destinoId).replace(/[\/]/g, '').slice(0, 200) : null;
    const nuevoNombre = accion === 'mover_servicio' && !destId ? txt(b.nuevoNombre, 80) : null;
    if (accion === 'mover_servicio' && !destId && !nuevoNombre) return no(400, 'Elija el cliente que recibe la cuenta o escriba el nombre del cliente nuevo.');
    if (destId && destId === cliRef.id) return no(400, 'Elija otro cliente.');
    const opRef = db.collection(C.OPS).doc(`${actor.allianceId}_${operationId}`);
    const alzRef = db.collection(C.ALZ).doc(actor.allianceId);
    const r = await db.runTransaction(async (tx) => {
      const op = await tx.get(opRef); if (op.exists) return { duplicado: true, ...(op.data() || {}) };
      const cs = await tx.get(cliRef); if (!cs.exists || (cs.data() || {}).allianceId !== actor.allianceId) return { error: 'Ese cliente no es suyo.' };
      const cd = cs.data() || {}; const q = svDe(cd, b); if (q.error) return q;
      const { servicios, idx, sv } = q; const plat = sv.plataformaNombre || sv.plataforma || ''; const vip = esVip(plat);
      const base = { clienteId: cs.id, clienteCodigo: cd.codigo, clienteNombre: cd.nombre, plataforma: plat, correo: sv.correo || '', perfil: sv.perfil || '' };
      if (accion === 'editar_servicio') {
        const nuevo = { ...sv }, cambios = [];
        if (b.dispositivo != null && b.dispositivo !== '' && b.dispositivo !== sv.dispositivo) { if (!DISPOSITIVOS.includes(b.dispositivo)) return { error: 'Dispositivo no válido.' }; nuevo.dispositivo = b.dispositivo; cambios.push('dispositivo'); }
        if (vip || sv.origenEntrega === 'diana') { // R274 · también las cuentas que agregó ella
          if (b.correo != null) { const c = txt(b.correo, 120); if (!c) return { error: 'El correo no puede quedar vacío.' }; if (c !== sv.correo) { nuevo.correo = c; cambios.push('correo'); } }
          if (b.clave != null && String(b.clave) !== '' && String(b.clave) !== String(sv.clave || '')) { nuevo.clave = String(b.clave).slice(0, 120); cambios.push('clave'); }
          if (b.perfil != null) { const p2 = txt(b.perfil, 60); if (p2 !== (sv.perfil || '')) { nuevo.perfil = p2; nuevo.nombrePerfil = p2 || cd.nombre; cambios.push('perfil'); } }
          if (b.pin != null) { const pn = txt(b.pin, 12); if (pn && !/^\d{4,8}$/.test(pn)) return { error: 'El PIN lleva solo números (4 a 8).' }; if (pn !== (sv.pinPerfil || '')) { nuevo.pinPerfil = pn; cambios.push('PIN'); } }
        } else if (b.correo != null || b.clave != null || b.pin != null) {
          if ((b.correo != null && txt(b.correo, 120) !== (sv.correo || '')) || (b.clave != null && String(b.clave) !== '') || (b.pin != null && txt(b.pin, 12) !== '')) return { error: 'Esta cuenta es de Sublicuentas: el correo, la clave y el PIN los cambia Sublicuentas.' };
        }
        if (b.visibilidad != null) { const vn = visNorm(b.visibilidad); if (!vn) return { error: 'Elija qué ve el cliente.' };
          if (JSON.stringify(vn) !== JSON.stringify(visNorm(sv.visibilidadUrl) || { modo: 'plataforma' })) { nuevo.visibilidadUrl = vn; cambios.push('lo que ve el cliente'); } } // R261
        // R258 · Diana puede cambiar la fecha de vencimiento, con motivo; Sublicuentas recibe aviso y si la alarga sin venta queda marcado
        let fechaAntes = null, fechaNueva = null, alargoSinVenta = false;
        if (b.vence != null && b.vence !== '') {
          const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(b.vence)); if (!m) return { error: 'Fecha no válida.' };
          const nueva = `${m[3]}/${m[2]}/${m[1]}`;
          if (nueva !== (sv.fechaRenovacion || '')) {
            const mot = txt(b.motivoFecha, 200); if (!mot) return { error: 'Escriba por qué cambia la fecha.' };
            const isoV = (/^(\d{2})\/(\d{2})\/(\d{4})$/.exec(sv.fechaRenovacion || '') || []).slice(1).reverse().join('-');
            fechaAntes = sv.fechaRenovacion || null; fechaNueva = nueva; alargoSinVenta = !!isoV && String(b.vence) > isoV;
            nuevo.fechaRenovacion = nueva; nuevo.fechaEditadaAt = ahora; nuevo.motivoFecha = mot; cambios.push('fecha');
          }
        }
        if (!cambios.length) return { error: 'No cambió nada.' };
        nuevo.cuentaRef = `${plat} · ${String(nuevo.correo || '').slice(0, 60)}${nuevo.perfil ? ' · perfil ' + nuevo.perfil : ''}`.slice(0, 120); nuevo.editadoAt = ahora;
        servicios[idx] = nuevo;
        // el costo de la cuenta sigue al correo nuevo (la tabla de VIP depende del costo de SU cuenta)
        if (cambios.includes('correo')) { const alz = await tx.get(alzRef); const pc = ((alz.exists && alz.data()) || {}).costosCuenta || {}; const hv = huellaCuenta(plat, sv.correo || ''), hn = huellaCuenta(plat, nuevo.correo);
          if (pc[hv] && !pc[hn]) tx.set(alzRef, { costosCuenta: { ...pc, [hn]: { ...pc[hv], cuenta: enmascarar(nuevo.correo), at: ahora } } }, { merge: true }); }
        tx.set(cliRef, { servicios, actualizadoAt: ahora }, { merge: true });
        movimiento(tx, { ...base, tipo: 'edicion', cambios, correoNuevo: nuevo.correo !== sv.correo ? nuevo.correo : null, ...(fechaNueva ? { fechaAntes, fechaNueva, alargoSinVenta, motivo: txt(b.motivoFecha, 200) } : {}) });
        auditar(tx, db, actor, { accion, objetivo: `${C.CLI}/${cs.id}`, antes: { plataforma: plat, cuenta: enmascarar(sv.correo || '') }, despues: { cambios, cuenta: enmascarar(nuevo.correo || '') }, operationId }, ahora);
        avisar(tx, db, { para: 'sublicuentas', allianceId: actor.allianceId, tipo: 'servicio_editado', ref: cs.id, texto: `✏️ Diana cambió ${cambios.join(', ')} de ${plat}\n${cd.codigo} ${cd.nombre}${nuevo.correo !== sv.correo ? `\nCorreo: ${sv.correo} → ${nuevo.correo}` : ''}${fechaNueva ? `\n📅 ${fechaAntes || '—'} → ${fechaNueva}${alargoSinVenta ? ' · ⚠️ la alargó sin venta' : ''}\nMotivo: ${txt(b.motivoFecha, 200)}` : ''}` }, ahora);
        tx.set(opRef, { accion, clienteId: cs.id, at: ahora });
        return { duplicado: false, cambios };
      }
      // quitar o mover: la línea sale de la ficha y queda guardada (sin clave) en serviciosAnteriores
      let destRef = null, dd = null, nuevoCod = null;
      if (accion === 'mover_servicio') {
        if (destId) { destRef = db.collection(C.CLI).doc(destId); const ds = await tx.get(destRef); if (!ds.exists || (ds.data() || {}).allianceId !== actor.allianceId) return { error: 'El cliente que recibe no es suyo.' }; dd = ds.data() || {}; }
        else { const alz = await tx.get(alzRef); const n = Number(((alz.exists && alz.data()) || {}).contadorClientes || 0) + 1; const prefijo = (ALZ.MARCAS[actor.allianceId] || {}).prefijo || 'ALZ';
          nuevoCod = `${prefijo}-${String(n).padStart(4, '0')}`; destRef = db.collection(C.CLI).doc(); dd = { codigo: nuevoCod, allianceId: actor.allianceId, nombre: nuevoNombre, telefono: '', notas: '', estado: 'activo', creadoAt: ahora, creadoPor: actor.usuario };
          dd.__n = n; }
      }
      const destino = destRef ? { id: destRef.id, codigo: dd.codigo, nombre: dd.nombre } : null;
      if (nuevoCod) { tx.set(alzRef, { contadorClientes: dd.__n, actualizadoAt: ahora }, { merge: true }); delete dd.__n; }
      const motivo = txt(b.motivo, 200);
      const ant = [...(Array.isArray(cd.serviciosAnteriores) ? cd.serviciosAnteriores : []), { plataforma: plat, correo: sv.correo || '', perfil: sv.perfil || '', fechaRenovacion: sv.fechaRenovacion || '', compraId: sv.compraId || null, quitadoAt: ahora, por: actor.usuario, motivo: motivo || null, pasoA: destino }].slice(-50);
      servicios.splice(idx, 1);
      tx.set(cliRef, { servicios, serviciosAnteriores: ant, actualizadoAt: ahora }, { merge: true });
      let compraNueva = null;
      if (destRef) {
        compraNueva = `mov-${operationId}`.slice(0, 120);
        const lleva = { ...sv, compraId: compraNueva, nombrePerfil: sv.perfil || dd.nombre, movidoDe: { clienteId: cs.id, codigo: cd.codigo, nombre: cd.nombre }, movidoAt: ahora }; delete lleva.ventaId; delete lleva.reemplazos;
        // el cliente que recibe necesita su enlace (ficha con marca) para ver la cuenta
        let token = dd.tokenAcceso;
        if (!token) { token = require('crypto').randomBytes(16).toString('base64url'); tx.set(db.collection('enlaces').doc(token), { tipo: 'beneficiario', beneficiarioKey: 'titular', coleccion: C.CLI, allianceId: actor.allianceId, clienteId: destRef.id, activo: true, creadoAt: ahora }); }
        tx.set(destRef, { ...(nuevoCod ? dd : {}), servicios: [...(Array.isArray(dd.servicios) ? dd.servicios : []), lleva], tokenAcceso: token, actualizadoAt: ahora }, { merge: true });
      }
      movimiento(tx, { ...base, tipo: accion === 'quitar_servicio' ? 'quitado' : 'movido', motivo: motivo || null, destino });
      auditar(tx, db, actor, { accion, objetivo: `${C.CLI}/${cs.id}`, antes: { plataforma: plat, cuenta: enmascarar(sv.correo || '') }, despues: { destino, motivo: motivo || null }, operationId }, ahora);
      avisar(tx, db, { para: 'sublicuentas', allianceId: actor.allianceId, tipo: accion === 'quitar_servicio' ? 'servicio_quitado' : 'cuenta_movida', ref: cs.id, texto: accion === 'quitar_servicio' ? `🗑️ Diana quitó ${plat} (${sv.correo || '—'}) a ${cd.codigo} ${cd.nombre}${motivo ? `\nMotivo: ${motivo}` : ''}` : `🔁 Diana pasó ${plat} (${sv.correo || '—'})\nDe: ${cd.codigo} ${cd.nombre}\nA: ${destino.codigo} ${destino.nombre}` }, ahora);
      const res = { duplicado: false, destino, compraId: compraNueva, plataforma: plat };
      tx.set(opRef, { accion, clienteId: cs.id, at: ahora, ...res });
      return res;
    });
    if (r.error) return no(409, r.error);
    return ok(r);
  }

  // R263 · Cuentas completas de Diana: Sublicuentas las registra (precio mensual + fecha); Diana ve sus perfiles y los asigna a sus clientes
  if (accion === 'cuentas_completas') {
    const aid = actor.tipo === 'sublicuentas' ? alianzaDe() : actor.allianceId; if (!ALZ.MARCAS[aid]) return no(400, 'Falta alianza.');
    const cuentas = await leerCuentas(aid);
    const snap = await db.collection(C.CLI).where('allianceId', '==', aid).get();
    const usos = new Map(), vistos = new Map();
    snap.docs.forEach((d) => { const cd = d.data() || {}; if (cd.estado === 'inactivo') return; (cd.servicios || []).forEach((sv, idx) => { const co = String(sv.correo || '').toLowerCase(); if (!co) return;
      const u = { clienteId: d.id, codigo: cd.codigo, nombre: cd.nombre, perfil: sv.perfil || '', idx, huella: huellaCuenta(sv.plataformaNombre || sv.plataforma, sv.correo), vence: (/^(\d{2})\/(\d{2})\/(\d{4})$/.exec(sv.fechaRenovacion || '') || []).slice(1).reverse().join('-') || null };
      (usos.get(co) || usos.set(co, []).get(co)).push(u);
      if (sv.origenEntrega !== 'sublicuentas' && !vistos.has(co)) vistos.set(co, { plataforma: sv.plataformaNombre || sv.plataforma || '', correo: sv.correo, clave: sv.clave || '' }); }); });
    const hoy = M.hoyHN();
    const lista = cuentas.filter((c) => c.estado !== 'baja' || actor.tipo === 'sublicuentas').map((c) => { const ps = (usos.get(String(c.correo).toLowerCase()) || []).sort((a, b2) => a.nombre.localeCompare(b2.nombre));
      return { id: c.id, plataforma: c.plataforma, correo: c.correo, clave: c.clave || '', capacidad: c.capacidad, precio: L(c.precioCentavos || 0), precioValor: (c.precioCentavos || 0) / 100, vence: c.fechaRenovacion || null, estado: c.estado, vencida: !!c.fechaRenovacion && c.fechaRenovacion < hoy, perfiles: ps, libres: Math.max(0, (c.capacidad || 0) - ps.length) }; })
      .sort((a, b2) => String(a.vence || '').localeCompare(String(b2.vence || '')) || a.correo.localeCompare(b2.correo));
    const yaCompletas = new Set(cuentas.filter((c) => c.estado === 'activa').map((c) => String(c.correo).toLowerCase()));
    const detectadas = actor.tipo === 'sublicuentas' ? [...vistos.entries()].filter(([co]) => !yaCompletas.has(co)).map(([co, v]) => ({ ...v, perfiles: (usos.get(co) || []).length, clientes: (usos.get(co) || []).map((u) => ({ codigo: u.codigo || '', nombre: u.nombre || '' })) })).sort((a, b2) => a.plataforma.localeCompare(b2.plataforma) || a.correo.localeCompare(b2.correo)) : undefined;
    const debe = lista.filter((c) => c.estado === 'activa').reduce((t, c) => t + Math.round(c.precioValor * 100), 0);
    return ok({ cuentas: lista, detectadas, totalMensual: L(debe) });
  }
  // R270 · Reemplazar una cuenta (correo y/o clave) en TODAS las fichas de clientes de Diana que la usan, de un solo.
  // · Solo cambia correo/clave: perfil, PIN, fecha, precio y enlace del cliente quedan igual (cada línea guarda su historial).
  // · Las líneas amarradas a una cuenta del Inventario de Sublicuentas no se tocan si cambia el correo (eso va por «Reemplazar» del cliente).
  // · Si esa cuenta es una cuenta completa activa, también se actualiza ahí. A Diana le llega el aviso (sin la clave).
  const propagarCuenta = async (aid, { viejo, nuevo, clave, plataforma = '', motivo = '' }) => {
    const v = String(viejo || '').trim().toLowerCase(), n = String(nuevo || '').trim(), nl = n.toLowerCase(), cambiaCorreo = nl !== v;
    const snap = await db.collection(C.CLI).where('allianceId', '==', aid).get();
    const ids = snap.docs.filter((d) => { const cd = d.data() || {}; return cd.allianceId === aid && (cd.servicios || []).some((x) => String(x.correo || '').trim().toLowerCase() === v); }).map((d) => d.id);
    const ctas = (await leerCuentas(aid)).filter((c) => c.estado === 'activa' && String(c.correo).toLowerCase() === v);
    return db.runTransaction(async (tx) => {
      const docs = []; for (const id of ids) docs.push(await tx.get(db.collection(C.CLI).doc(id)));
      let lineas = 0, saltadas = 0, clientes = 0;
      for (const ds of docs) { if (!ds.exists) continue; const cd = ds.data() || {}; const servicios = (cd.servicios || []).slice(); let toco = false;
        servicios.forEach((x, i) => { if (!x || String(x.correo || '').trim().toLowerCase() !== v) return;
          if (plataforma && platKey(x.plataformaNombre || x.plataforma) !== platKey(plataforma)) return;
          if (cambiaCorreo && x.inventarioId) { saltadas++; return; }
          const nuevaClave = clave !== '' && clave != null ? String(clave).slice(0, 120) : String(x.clave || '');
          if (!cambiaCorreo && nuevaClave === String(x.clave || '')) return;
          servicios[i] = { ...x, correo: cambiaCorreo ? n : x.correo, clave: nuevaClave, reemplazos: [...(Array.isArray(x.reemplazos) ? x.reemplazos : []), { at: ahora, por: actor.usuario, tipo: cambiaCorreo ? 'reemplazo' : 'edicion', antes: enmascarar(x.correo || ''), despues: enmascarar(cambiaCorreo ? n : x.correo), cambioClave: nuevaClave !== String(x.clave || ''), motivo: String(motivo || '').slice(0, 200), masivo: true }].slice(-20), actualizadoAt: ahora };
          lineas++; toco = true; });
        if (toco) { clientes++; tx.set(ds.ref || db.collection(C.CLI).doc(ds.id), { servicios, actualizadoAt: ahora, updatedAt: ahora }, { merge: true }); } }
      for (const c of ctas) tx.set(db.collection(C.CTA).doc(c.id), { correo: cambiaCorreo ? nl : c.correo, ...(clave ? { clave: String(clave).slice(0, 120) } : {}), actualizadoAt: ahora }, { merge: true });
      if (lineas) {
        auditar(tx, db, actor, { allianceId: aid, accion: 'reemplazar_cuenta_en_fichas', objetivo: `${C.CLI}/*`, antes: { cuenta: enmascarar(viejo) }, despues: { cuenta: enmascarar(n), clientes, lineas, cambioClave: !!clave, motivo: String(motivo || '').slice(0, 200) } }, ahora);
        avisar(tx, db, { para: 'alianza', allianceId: aid, tipo: 'cuenta_reemplazada', ref: v.slice(0, 60), texto: `🔁 Sublicuentas ${cambiaCorreo ? `cambió la cuenta ${enmascarar(viejo)} por ${n}` : `cambió la clave de ${n}`}\nSe actualizó en ${clientes} cliente(s) (${lineas} perfil(es)). Sus enlaces ya muestran el acceso nuevo.${motivo ? `\nMotivo: ${String(motivo).slice(0, 120)}` : ''}` }, ahora);
      }
      return { clientes, lineas, saltadas, cuentasCompletas: ctas.length };
    });
  };
  if (accion === 'reemplazar_cuenta_en_fichas') {
    const bloqueo = soloSub(); if (bloqueo) return bloqueo;
    const aid = alianzaDe(); if (!ALZ.MARCAS[aid]) return no(400, 'Falta alianza.');
    const viejo = txt(b.correoViejo, 120), nuevo = txt(b.correoNuevo, 120) || viejo, clave = String(b.clave == null ? '' : b.clave).trim().slice(0, 120);
    if (!viejo) return no(400, 'Falta la cuenta a cambiar.');
    if (nuevo.toLowerCase() === viejo.toLowerCase() && !clave) return no(400, 'Escriba el correo nuevo o la clave nueva.');
    if (nuevo.toLowerCase() !== viejo.toLowerCase() && !clave) return no(400, 'Escriba la clave de la cuenta nueva.');
    const r = await propagarCuenta(aid, { viejo, nuevo, clave, plataforma: txt(b.plataforma, 60), motivo: txt(b.motivo, 200) });
    if (!r.lineas) return no(409, r.saltadas ? 'Esos perfiles están en cuentas del Inventario de Sublicuentas: cámbielos con «Reemplazar» en cada cliente.' : 'No encontré clientes con esa cuenta (o no cambió nada).');
    return ok(r);
  }
  if (accion === 'guardar_cuenta_completa' || accion === 'baja_cuenta_completa') {
    const bloqueo = soloSub(); if (bloqueo) return bloqueo;
    const aid = alianzaDe(); if (!ALZ.MARCAS[aid]) return no(400, 'Falta alianza.');
    const id = b.id ? String(b.id).replace(/[\/]/g, '').slice(0, 200) : null;
    const ref = id ? db.collection(C.CTA).doc(id) : db.collection(C.CTA).doc();
    if (accion === 'baja_cuenta_completa') {
      const sn = await ref.get(); if (!sn.exists || (sn.data() || {}).allianceId !== aid) return no(404, 'No existe.');
      await db.runTransaction(async (tx) => { tx.set(ref, { estado: 'baja', bajaAt: ahora, bajaPor: actor.usuario, actualizadoAt: ahora }, { merge: true });
        auditar(tx, db, actor, { allianceId: aid, accion, objetivo: `${C.CTA}/${ref.id}`, antes: { estado: (sn.data() || {}).estado }, despues: { estado: 'baja' } }, ahora); });
      return ok({ id: ref.id, estado: 'baja' });
    }
    const plataforma = txt(b.plataforma, 60), correo = txt(b.correo, 120).toLowerCase(), capacidad = Number(b.capacidad);
    if (!plataforma) return no(400, 'Escriba la plataforma.'); if (!correo) return no(400, 'Escriba el correo de la cuenta.');
    if (!Number.isInteger(capacidad) || capacidad < 1 || capacidad > 20) return no(400, 'Perfiles: de 1 a 20.');
    let precio; try { precio = centavos(b.precio, 'Precio'); } catch (e) { return no(400, e.publico); } if (!(precio > 0)) return no(400, 'Escriba lo que Diana le paga al mes por esta cuenta.');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(b.vence || ''))) return no(400, 'Elija la fecha de renovación.');
    const otras = (await leerCuentas(aid)).filter((c) => c.estado === 'activa' && String(c.correo).toLowerCase() === correo && c.id !== ref.id);
    if (otras.length) return no(409, 'Ese correo ya está registrado como cuenta completa.');
    const antes = id ? await ref.get() : null; if (id && (!antes.exists || (antes.data() || {}).allianceId !== aid)) return no(404, 'No existe.');
    // R272 · entregar un pedido de cuenta completa: la cuenta queda registrada y el pedido pasa a Entregado en la misma operación
    const ped = !id && b.pedidoId ? await leerPropio(db, C.PED, b.pedidoId, { allianceId: aid }) : null;
    if (b.pedidoId && !id) { if (!ped) return no(404, 'Pedido no existe.'); if (!ped.data.cuentaCompleta) return no(409, 'Ese pedido no es de cuenta completa.'); if (!['SOLICITADO', 'EN_PROCESO'].includes(ped.data.estado)) return no(409, 'Ese pedido ya fue atendido.'); }
    const datos = { allianceId: aid, plataforma, correo, capacidad, precioCentavos: precio, fechaRenovacion: String(b.vence), estado: 'activa', actualizadoAt: ahora, ...(b.clave != null && String(b.clave) !== '' ? { clave: String(b.clave).slice(0, 120) } : {}), ...(id ? {} : { creadoAt: ahora, creadoPor: actor.usuario }) };
    await db.runTransaction(async (tx) => { tx.set(ref, datos, { merge: true });
      auditar(tx, db, actor, { allianceId: aid, accion, objetivo: `${C.CTA}/${ref.id}`, antes: antes && antes.exists ? { precioCentavos: (antes.data() || {}).precioCentavos, fechaRenovacion: (antes.data() || {}).fechaRenovacion, capacidad: (antes.data() || {}).capacidad } : null, despues: { plataforma, cuenta: enmascarar(correo), capacidad, precioCentavos: precio, fechaRenovacion: datos.fechaRenovacion } }, ahora);
      if (ped) { const cuentaRef = `${plataforma} · ${correo}`.slice(0, 120);
        tx.set(ped.ref, { estado: 'ENTREGADO', cuentaRef, cuentaCompletaId: ref.id, actualizadoAt: ahora, historial: [...(ped.data.historial || []), { estado: 'ENTREGADO', at: ahora, por: actor.usuario }] }, { merge: true });
        auditar(tx, db, actor, { allianceId: aid, accion: 'entregar_cuenta_completa', objetivo: `${C.PED}/${ped.id}`, antes: { estado: ped.data.estado }, despues: { estado: 'ENTREGADO', cuentaCompletaId: ref.id } }, ahora); }
      if (!id) avisar(tx, db, { para: 'alianza', allianceId: aid, tipo: 'cuenta_completa', ref: ref.id, texto: `${ped ? `✅ Pedido ${ped.data.codigo} entregado\n` : ''}🗂️ Sublicuentas registró su cuenta completa\n${plataforma} · ${correo}\n${capacidad} perfiles · L${(precio / 100).toFixed(2)} al mes · renueva ${String(b.vence).split('-').reverse().join('/')}` }, ahora); });
    // R270 · si al editar cambió el correo o la clave, se cambia también en las fichas de los clientes que usan esa cuenta
    let enFichas = null;
    if (id && antes && antes.exists) { const ad = antes.data() || {}, viejo = String(ad.correo || '').toLowerCase(), nuevaClave = b.clave != null && String(b.clave) !== '' && String(b.clave) !== String(ad.clave || '') ? String(b.clave) : '';
      if (viejo && (viejo !== correo || nuevaClave)) enFichas = await propagarCuenta(aid, { viejo, nuevo: correo, clave: nuevaClave || (viejo !== correo ? String(b.clave || ad.clave || '') : ''), motivo: 'Edición de cuenta completa' }); }
    return ok({ id: ref.id, enFichas });
  }
  if (accion === 'asignar_perfil') {
    const bloqueo = soloAlianza(); if (bloqueo) return bloqueo;
    const operationId = idSeguro(b.operationId); if (!operationId || operationId.length < 8) return no(400, 'Falta operationId.');
    const ctaRef = db.collection(C.CTA).doc(String(b.cuentaId || '').replace(/[\/]/g, '').slice(0, 200) || '-');
    const destId = b.clienteId ? String(b.clienteId).replace(/[\/]/g, '').slice(0, 200) : null, nuevoNombre = destId ? null : txt(b.nuevoNombre, 80);
    if (!destId && !nuevoNombre) return no(400, 'Elija el cliente o escriba el nombre del cliente nuevo.');
    const perfil = txt(b.perfil, 60), pin = txt(b.pin, 12); if (pin && !/^\d{4,8}$/.test(pin)) return no(400, 'El PIN lleva solo números (4 a 8).');
    const dispositivo = DISPOSITIVOS.includes(b.dispositivo) ? b.dispositivo : '';
    const opRef = db.collection(C.OPS).doc(`${actor.allianceId}_${operationId}`), alzRef = db.collection(C.ALZ).doc(actor.allianceId);
    const snapCli = await db.collection(C.CLI).where('allianceId', '==', actor.allianceId).get();
    const r = await db.runTransaction(async (tx) => {
      const op = await tx.get(opRef); if (op.exists) return { duplicado: true, ...(op.data() || {}) };
      const cs = await tx.get(ctaRef); const c = cs.exists ? cs.data() || {} : null;
      if (!c || c.allianceId !== actor.allianceId || c.estado !== 'activa') return { error: 'Esa cuenta no está activa.' };
      const usados = snapCli.docs.reduce((t, d) => t + ((d.data() || {}).estado === 'inactivo' ? 0 : ((d.data() || {}).servicios || []).filter((x) => String(x.correo || '').toLowerCase() === String(c.correo).toLowerCase()).length), 0);
      if (usados >= (c.capacidad || 0)) return { error: 'Esa cuenta ya no tiene perfiles libres.' };
      let destRef, dd, nuevo = false;
      if (destId) { destRef = db.collection(C.CLI).doc(destId); const ds = await tx.get(destRef); if (!ds.exists || (ds.data() || {}).allianceId !== actor.allianceId) return { error: 'Ese cliente no es suyo.' }; dd = ds.data() || {}; }
      else { const alz = await tx.get(alzRef); const n = Number(((alz.exists && alz.data()) || {}).contadorClientes || 0) + 1; const prefijo = (ALZ.MARCAS[actor.allianceId] || {}).prefijo || 'ALZ';
        destRef = db.collection(C.CLI).doc(); dd = { codigo: `${prefijo}-${String(n).padStart(4, '0')}`, allianceId: actor.allianceId, nombre: nuevoNombre, telefono: '', notas: '', estado: 'activo', creadoAt: ahora, creadoPor: actor.usuario }; nuevo = n; }
      const compraId = `cta-${operationId}`.slice(0, 120);
      const sv = { compraId, plataforma: c.plataforma, plataformaNombre: c.plataforma, correo: c.correo, clave: c.clave || '', perfil, nombrePerfil: perfil || dd.nombre, pinPerfil: pin, dispositivo, fechaRenovacion: '', cuentaRef: `${c.plataforma} · ${String(c.correo).slice(0, 60)}${perfil ? ' · perfil ' + perfil : ''}`.slice(0, 120), origenEntrega: 'cuenta_completa', cuentaCompletaId: ctaRef.id, asignadoAt: ahora };
      let token = dd.tokenAcceso;
      if (!token) { token = require('crypto').randomBytes(16).toString('base64url'); tx.set(db.collection('enlaces').doc(token), { tipo: 'beneficiario', beneficiarioKey: 'titular', coleccion: C.CLI, allianceId: actor.allianceId, clienteId: destRef.id, activo: true, creadoAt: ahora }); }
      if (nuevo) tx.set(alzRef, { contadorClientes: nuevo, actualizadoAt: ahora }, { merge: true });
      tx.set(destRef, { ...(nuevo ? dd : {}), servicios: [...(Array.isArray(dd.servicios) ? dd.servicios : []), sv], tokenAcceso: token, actualizadoAt: ahora }, { merge: true });
      tx.set(db.collection(C.MOV).doc(), { allianceId: actor.allianceId, por: actor.usuario, actorTipo: actor.tipo, at: ahora, tipo: 'asignado', clienteId: destRef.id, clienteCodigo: dd.codigo, clienteNombre: dd.nombre, plataforma: c.plataforma, correo: c.correo, perfil });
      auditar(tx, db, actor, { accion, objetivo: `${C.CLI}/${destRef.id}`, despues: { cuenta: enmascarar(c.correo), perfil, cuentaCompleta: ctaRef.id }, operationId }, ahora);
      const res = { duplicado: false, destino: { id: destRef.id, codigo: dd.codigo, nombre: dd.nombre }, compraId, plataforma: c.plataforma };
      tx.set(opRef, { accion, at: ahora, ...res });
      return res;
    });
    if (r.error) return no(409, r.error);
    return ok(r);
  }

  // R262 · Sublicuentas cambia la fecha de vencimiento de un servicio de un cliente de Diana (con motivo; Diana recibe aviso)
  if (accion === 'fecha_servicio') {
    const bloqueo = soloSub(); if (bloqueo) return bloqueo;
    const aid = alianzaDe(); if (!ALZ.MARCAS[aid]) return no(400, 'Falta alianza.');
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(b.vence || '')); if (!m) return no(400, 'Elija la fecha.');
    const motivo = txt(b.motivo, 200); if (!motivo) return no(400, 'Escriba por qué cambia la fecha.');
    const nueva = `${m[3]}/${m[2]}/${m[1]}`;
    const cliRef = db.collection(C.CLI).doc(String(b.clienteId || '').replace(/[\/]/g, '').slice(0, 200) || '-');
    const r = await db.runTransaction(async (tx) => {
      const cs = await tx.get(cliRef); if (!cs.exists || (cs.data() || {}).allianceId !== aid) return { error: 'Ese cliente no es de Publinexthn.' };
      const cd = cs.data() || {}; const q = svDe(cd, b); if (q.error) return q;
      const { servicios, idx, sv } = q; const plat = sv.plataformaNombre || sv.plataforma || '';
      if (nueva === (sv.fechaRenovacion || '')) return { error: 'Es la misma fecha.' };
      const antes = sv.fechaRenovacion || null;
      servicios[idx] = { ...sv, fechaRenovacion: nueva, fechaEditadaAt: ahora, motivoFecha: motivo };
      tx.set(cliRef, { servicios, actualizadoAt: ahora }, { merge: true });
      tx.set(db.collection(C.MOV).doc(), { allianceId: aid, por: actor.usuario, actorTipo: actor.tipo, at: ahora, tipo: 'edicion', clienteId: cs.id, clienteCodigo: cd.codigo, clienteNombre: cd.nombre, plataforma: plat, correo: sv.correo || '', cambios: ['fecha'], fechaAntes: antes, fechaNueva: nueva, alargoSinVenta: false, motivo });
      auditar(tx, db, actor, { allianceId: aid, accion, objetivo: `${C.CLI}/${cs.id}`, antes: { fecha: antes }, despues: { plataforma: plat, fecha: nueva, motivo } }, ahora);
      avisar(tx, db, { para: 'alianza', allianceId: aid, tipo: 'fecha_cambiada', ref: cs.id, texto: `📅 Sublicuentas cambió la fecha de ${plat}\n${cd.codigo} ${cd.nombre}\n${antes || '—'} → ${nueva}\nMotivo: ${motivo}` }, ahora);
      return { codigo: cd.codigo, plataforma: plat, antes, nueva };
    });
    if (r.error) return no(409, r.error);
    return ok(r);
  }

  // R261 · Sublicuentas elige qué ve el cliente de Diana en su enlace (por servicio)
  if (accion === 'visibilidad_servicio') {
    const bloqueo = soloSub(); if (bloqueo) return bloqueo;
    const aid = alianzaDe(); if (!ALZ.MARCAS[aid]) return no(400, 'Falta alianza.');
    const vn = visNorm(b.visibilidad); if (!vn) return no(400, 'Elija qué ve el cliente.');
    const cliRef = db.collection(C.CLI).doc(String(b.clienteId || '').replace(/[\/]/g, '').slice(0, 200) || '-');
    const r = await db.runTransaction(async (tx) => {
      const cs = await tx.get(cliRef); if (!cs.exists || (cs.data() || {}).allianceId !== aid) return { error: 'Ese cliente no es de Publinexthn.' };
      const cd = cs.data() || {}; const q = svDe(cd, b); if (q.error) return q;
      const { servicios, idx, sv } = q; const plat = sv.plataformaNombre || sv.plataforma || '';
      servicios[idx] = { ...sv, visibilidadUrl: vn };
      tx.set(cliRef, { servicios, actualizadoAt: ahora }, { merge: true });
      tx.set(db.collection(C.MOV).doc(), { allianceId: aid, por: actor.usuario, actorTipo: actor.tipo, at: ahora, tipo: 'edicion', clienteId: cs.id, clienteCodigo: cd.codigo, clienteNombre: cd.nombre, plataforma: plat, correo: sv.correo || '', cambios: [`lo que ve el cliente: ${visTxt(vn)}`] });
      auditar(tx, db, actor, { allianceId: aid, accion, objetivo: `${C.CLI}/${cs.id}`, antes: { visibilidad: visNorm(sv.visibilidadUrl) || { modo: 'plataforma' } }, despues: { plataforma: plat, visibilidad: vn } }, ahora);
      return { ok2: true, codigo: cd.codigo, plataforma: plat, visibilidad: vn };
    });
    if (r.error) return no(409, r.error);
    return ok(r);
  }

  // R257 · Sublicuentas ve lo que hace Diana con las cuentas (correo sí, clave nunca) y las ventas con lo que le toca por tabla
  if (accion === 'movimientos_diana') {
    const bloqueo = soloSub(); if (bloqueo) return bloqueo;
    const allianceId = alianzaDe(); if (!ALZ.MARCAS[allianceId]) return no(400, 'Falta alianza.');
    const movs = (await db.collection(C.MOV).where('allianceId', '==', allianceId).get()).docs.map((d) => ({ id: d.id, ...(d.data() || {}) }));
    const cobros = (await leerCobros(allianceId)).filter((x) => !x.anulado);
    const lista = [
      ...movs.map((m) => ({ id: m.id, at: m.at, tipo: m.tipo, cliente: `${m.clienteCodigo || ''} ${m.clienteNombre || ''}`.trim(), destino: m.destino ? `${m.destino.codigo} ${m.destino.nombre}` : null, plataforma: m.plataforma, correo: m.correo || '', correoNuevo: m.correoNuevo || null, cambios: m.cambios || [], motivo: m.motivo || null, fechaAntes: m.fechaAntes || null, fechaNueva: m.fechaNueva || null, alargoSinVenta: !!m.alargoSinVenta, por: m.actorTipo === 'sublicuentas' ? 'Sublicuentas' : 'Diana' })),
      ...cobros.map((x) => ({ id: x.id, at: x.creadoAt || (x.fechaCobro ? x.fechaCobro + 'T12:00:00Z' : null), tipo: x.tipo === 'renovacion' ? 'renovacion' : 'venta', cliente: `${x.clienteCodigo || ''} ${x.clienteNombre || ''}`.trim(), plataforma: x.plataforma, precio: L(x.ingresoCentavos || 0), paraSublicuentas: x.costoCentavos != null && x.costoVerificado ? L(x.costoCentavos) : null, ganaDiana: x.costoCentavos != null && x.costoVerificado ? L((x.ingresoCentavos || 0) - x.costoCentavos) : null, meses: x.meses || null, cobrado: !!x.cobroConfirmado, vence: x.vence || null, por: x.creadoPor === 'sublicuentas' ? 'Sublicuentas' : 'Diana' })),
    ].sort((a, c) => String(c.at || '').localeCompare(String(a.at || ''))).slice(0, 400);
    // Cuentas de Diana: cada correo, quién lo tiene ahora y cuánto le deja a Sublicuentas por mes (tabla)
    const snap = await db.collection(C.CLI).where('allianceId', '==', allianceId).get();
    const alz = await db.collection(C.ALZ).doc(allianceId).get(); const ad = (alz.exists && alz.data()) || {}; const tabla = tablaDianaDe(ad);
    const cuentas = [];
    snap.docs.forEach((d) => { const cd = d.data() || {}; (cd.servicios || []).forEach((sv) => { if (!sv.correo) return; const plat = sv.plataformaNombre || sv.plataforma || ''; const k = huellaCuenta(plat, sv.correo);
      const cc = ad.costosCuenta && ad.costosCuenta[k] ? ad.costosCuenta[k].costoCentavos : (ad.costos && ad.costos[claveP(plat)] ? ad.costos[claveP(plat)].costoCentavos : null);
      const pt = precioTabla(tabla, plat, cc, 1);
      cuentas.push({ correo: sv.correo, plataforma: plat, perfil: sv.perfil || '', cliente: `${cd.codigo} ${cd.nombre}`, desde: sv.movidoAt || sv.reemplazadaAt || sv.entregadoAt || cd.creadoAt || null, vence: (/^(\d{2})\/(\d{2})\/(\d{4})$/.exec(sv.fechaRenovacion || '') || []).slice(1).reverse().join('-') || null, porMes: pt ? L(pt.centavos) : null, antes: movs.filter((m) => (m.correo || '').toLowerCase() === sv.correo.toLowerCase() && m.tipo === 'movido').map((m) => `${m.clienteCodigo} ${m.clienteNombre}`) }); }); });
    cuentas.sort((a, c) => a.correo.localeCompare(c.correo) || a.perfil.localeCompare(c.perfil));
    return ok({ movimientos: lista, cuentas });
  }

  if (accion === 'crear_pedido') { // Diana pide a Sublicuentas una cuenta/perfil para su cliente
    const bloqueo = soloAlianza(); if (bloqueo) return bloqueo;
    const operationId = idSeguro(b.operationId); if (!operationId || operationId.length < 8) return no(400, 'Falta operationId.');
    const plataforma = txt(b.plataforma, 60); if (!claveP(plataforma)) return no(400, 'Escriba el servicio.');
    const completa = b.cuentaCompleta === true || /\(cuenta completa\)\s*$/i.test(plataforma); // R272 · Diana compra una cuenta completa
    const paraMi = completa && !b.clienteId; // sin cliente = es para ella (vende los perfiles desde «Mis cuentas»)
    const cli = paraMi ? { id: '', data: { codigo: '', nombre: 'Para Diana (vender perfiles)' } } : await leerPropio(db, C.CLI, b.clienteId, actor); if (!cli) return no(404, 'Cliente no existe.');
    if (b.dispositivo != null && b.dispositivo !== '' && !DISPOSITIVOS.includes(b.dispositivo)) return no(400, 'Elija dónde tendrá la cuenta: TV, Celular, PC o Tablet.');
    const opRef = db.collection(C.OPS).doc(`${actor.allianceId}_${operationId}`), alzRef = db.collection(C.ALZ).doc(actor.allianceId);
    const r = await db.runTransaction(async (tx) => {
      const op = await tx.get(opRef); if (op.exists) return { duplicado: true, ...(op.data() || {}) };
      const alz = await tx.get(alzRef); const n = Number(((alz.exists && alz.data()) || {}).contadorPedidos || 0) + 1;
      const ref = db.collection(C.PED).doc(); const codigo = `PED-${String(n).padStart(4, '0')}`;
      const datos = { allianceId: actor.allianceId, codigo, clienteId: cli.id, clienteCodigo: cli.data.codigo, clienteNombre: cli.data.nombre, plataforma, tipo: b.tipo === 'renovacion' ? 'renovacion' : 'nueva',
        dispositivo: DISPOSITIVOS.includes(b.dispositivo) ? b.dispositivo : '', // R242 · dónde tendrá instalada la cuenta
        ...(completa ? { cuentaCompleta: true } : {}),
        nota: txt(b.nota, 300), estado: 'SOLICITADO', creadoAt: ahora, creadoPor: actor.usuario, historial: [{ estado: 'SOLICITADO', at: ahora, por: actor.usuario }] };
      tx.set(ref, datos); tx.set(alzRef, { contadorPedidos: n }, { merge: true }); tx.set(opRef, { pedidoId: ref.id, codigo, accion: 'crear_pedido', at: ahora });
      auditar(tx, db, actor, { accion: 'crear_pedido', objetivo: `${C.PED}/${ref.id}`, despues: datos, operationId }, ahora);
      avisar(tx, db, { para: 'sublicuentas', allianceId: actor.allianceId, tipo: 'pedido_nuevo', ref: ref.id, texto: `🛒 Pedido ${codigo} de Publinexthn\n${datos.clienteCodigo} ${datos.clienteNombre}\n${plataforma}${datos.dispositivo ? ' · ' + datos.dispositivo : ''} · ${datos.tipo === 'renovacion' ? 'renovación' : 'nueva'}${datos.nota ? '\nNota: ' + datos.nota : ''}` }, ahora);
      return { duplicado: false, pedidoId: ref.id, codigo };
    });
    return ok(r);
  }

  if (accion === 'listar_pedidos') {
    const allianceId = alianzaDe(); if (!allianceId) return no(400, 'Falta alianza.');
    let xs = (await db.collection(C.PED).where('allianceId', '==', allianceId).get()).docs.map((d) => vistaPedido(d.id, d.data() || {}));
    if (b.estado) xs = xs.filter((x) => x.estado === txt(b.estado, 20));
    xs.sort((a, c) => String(c.actualizadoAt).localeCompare(String(a.actualizadoAt)));
    const conteo = {}; for (const e of ESTADOS_PEDIDO) conteo[e] = 0; for (const x of xs) conteo[x.estado] = (conteo[x.estado] || 0) + 1;
    return ok({ pedidos: xs, conteo });
  }

  if (accion === 'actualizar_pedido' || accion === 'reportar_incidencia') {
    const doc = await leerPropio(db, C.PED, b.id, actor); if (!doc) return no(404, 'No existe.');
    const d = doc.data; let cambio;
    if (accion === 'reportar_incidencia') { // Diana: algo falló con lo entregado
      const bloqueo = soloAlianza(); if (bloqueo) return bloqueo;
      if (!['ENTREGADO', 'RESUELTO'].includes(d.estado)) return no(409, 'Solo se reporta una incidencia de un pedido entregado.');
      const detalle = txt(b.detalle, 300); if (!detalle) return no(400, 'Explique qué pasó.');
      cambio = { estado: 'INCIDENCIA', incidencia: detalle };
    } else { // Sublicuentas atiende el pedido (sin claves: la cuenta va como referencia; la ficha sale por el motor de fichas)
      const bloqueo = soloSub(); if (bloqueo) return bloqueo;
      const estado = txt(b.estado, 20);
      const PASOS = { SOLICITADO: ['EN_PROCESO', 'ENTREGADO', 'RECHAZADO'], EN_PROCESO: ['ENTREGADO', 'RECHAZADO'], INCIDENCIA: ['EN_PROCESO', 'RESUELTO'], ENTREGADO: [], RESUELTO: [], RECHAZADO: [] };
      if (!(PASOS[d.estado] || []).includes(estado)) return no(409, `No se puede pasar de ${d.estado} a ${estado || '—'}.`);
      const cuentaRef = txt(b.cuentaRef, 120), respuesta = txt(b.respuesta, 300);
      if (estado === 'ENTREGADO' && !cuentaRef) return no(400, 'Indique la cuenta entregada (referencia, sin claves).');
      if (estado === 'RECHAZADO' && !respuesta) return no(400, 'Explique por qué se rechaza.');
      if (/contrase|clave|password|pin\b/i.test(cuentaRef)) return no(400, 'No escriba claves aquí: la ficha las entrega de forma segura.');
      cambio = { estado, ...(cuentaRef ? { cuentaRef } : {}), ...(respuesta ? { respuesta } : {}) };
    }
    await db.runTransaction(async (tx) => {
      tx.set(doc.ref, { ...cambio, actualizadoAt: ahora, historial: [...(d.historial || []), { estado: cambio.estado, at: ahora, por: actor.usuario }] }, { merge: true });
      auditar(tx, db, actor, { allianceId: d.allianceId, accion, objetivo: `${C.PED}/${doc.id}`, antes: { estado: d.estado }, despues: cambio }, ahora);
      const ET = { EN_PROCESO: '⏳ en proceso', ENTREGADO: '✅ entregado', RESUELTO: '✅ resuelto', RECHAZADO: '❌ rechazado', INCIDENCIA: '⚠️ con problema' };
      if (accion === 'reportar_incidencia') avisar(tx, db, { para: 'sublicuentas', allianceId: d.allianceId, tipo: 'incidencia', ref: doc.id, texto: `⚠️ Problema en el pedido ${d.codigo} (Publinexthn)\n${d.clienteCodigo} ${d.clienteNombre} · ${d.plataforma}\n${cambio.incidencia}` }, ahora);
      else avisar(tx, db, { para: 'alianza', allianceId: d.allianceId, tipo: 'pedido_estado', ref: doc.id, texto: `Pedido ${d.codigo} ${ET[cambio.estado] || cambio.estado}\n${d.clienteCodigo} ${d.clienteNombre} · ${d.plataforma}${cambio.cuentaRef ? '\nCuenta: ' + cambio.cuentaRef : ''}${cambio.respuesta ? '\nSublicuentas: ' + cambio.respuesta : ''}` }, ahora);
    });
    return ok({ id: doc.id, estado: cambio.estado });
  }

  const costosTabla = async (allianceId) => { const sn = await db.collection(C.ALZ).doc(allianceId).get(); return ((sn.exists && sn.data()) || {}).costos || {}; };
  const evaluarCombo = (d, tabla) => {
    const items = (d.items || []).map((p) => { const c = tabla[claveP(p)]; return { plataforma: p, costoCentavos: c ? c.costoCentavos : null }; });
    const completo = items.length > 0 && items.every((i) => i.costoCentavos != null);
    const costo = completo ? items.reduce((a, i) => a + i.costoCentavos, 0) : null;
    const r = completo ? M.repartir(d.precioCentavos - costo) : null;
    return { items: items.map((i) => ({ plataforma: i.plataforma, costo: L(i.costoCentavos) })), costoValidado: completo, costoCentavos: costo, costo: L(costo), ganancia: completo ? L(d.precioCentavos - costo) : null, parteDiana: r ? L(r.dianaCentavos) : null, parteSublicuentas: r ? L(r.sublicuentasCentavos) : null };
  };

  if (accion === 'listar_combos') {
    const allianceId = alianzaDe(); if (!allianceId) return no(400, 'Falta alianza.');
    const tabla = await costosTabla(allianceId);
    const combos = (await db.collection(C.COM).where('allianceId', '==', allianceId).get()).docs.map((x) => ({ id: x.id, ...(x.data() || {}) }))
      .filter((c) => !c.borrado && (!c.archivado || b.todos === true)).map((c) => ({ id: c.id, nombre: c.nombre, precio: L(c.precioCentavos), campana: c.campana || '', hasta: c.hasta || null, archivado: !!c.archivado, ...evaluarCombo(c, tabla) }))
      .sort((a, c) => String(a.nombre).localeCompare(String(c.nombre)));
    return ok({ combos });
  }

  if (accion === 'borrar_combo') { // R251 · Diana borra un combo. Si ya tiene ventas, no se pierde la historia: queda oculto (borrado) y las ventas siguen igual.
    const bloqueo = soloAlianza(); if (bloqueo) return bloqueo;
    const doc = await leerPropio(db, C.COM, b.id, actor); if (!doc) return no(404, 'No existe.');
    const usado = (await db.collection(C.COB).where('allianceId', '==', actor.allianceId).get()).docs.some((x) => ((x.data() || {}).comboId || null) === doc.id);
    if (usado) {
      await db.runTransaction(async (tx) => { tx.set(doc.ref, { archivado: true, borrado: true, borradoAt: ahora, actualizadoAt: ahora }, { merge: true }); auditar(tx, db, actor, { accion, objetivo: `${C.COM}/${doc.id}`, antes: { nombre: doc.data.nombre }, despues: { borrado: true, conVentas: true } }, ahora); });
    } else {
      await db.collection(C.AUD).add({ allianceId: actor.allianceId, actorTipo: actor.tipo, actorUsuario: actor.usuario, sid: actor.sid || null, at: ahora, accion, objetivo: `${C.COM}/${doc.id}`, antes: { nombre: doc.data.nombre, items: doc.data.items || [], precioCentavos: doc.data.precioCentavos || 0 }, despues: null });
      await doc.ref.delete();
    }
    return ok({ id: doc.id, borrado: true, conVentas: usado });
  }

  if (accion === 'guardar_combo' || accion === 'archivar_combo') {
    const bloqueo = soloAlianza(); if (bloqueo) return bloqueo;
    if (accion === 'archivar_combo') {
      const doc = await leerPropio(db, C.COM, b.id, actor); if (!doc) return no(404, 'No existe.');
      await db.runTransaction(async (tx) => { tx.set(doc.ref, { archivado: true, actualizadoAt: ahora }, { merge: true }); auditar(tx, db, actor, { accion, objetivo: `${C.COM}/${doc.id}` }, ahora); });
      return ok({ id: doc.id });
    }
    const nombre = txt(b.nombre, 60); if (!nombre) return no(400, 'Escriba el nombre del combo.');
    const items = [...new Set((Array.isArray(b.items) ? b.items : []).map((p) => txt(p, 60)).filter((p) => claveP(p)))].slice(0, 8);
    if (items.length < 2) return no(400, 'Un combo lleva al menos 2 servicios.');
    let precio; try { precio = centavos(b.precio, 'Precio'); } catch (e) { return no(400, e.publico); }
    if (!(precio > 0)) return no(400, 'Escriba el precio.');
    const hasta = b.hasta ? txt(b.hasta, 10) : null; if (hasta) { try { M.periodoCorte(hasta); } catch (_) { return no(400, 'Fecha no válida.'); } }
    const datos = { allianceId: actor.allianceId, nombre, items, precioCentavos: precio, campana: txt(b.campana, 60), hasta, archivado: false, actualizadoAt: ahora };
    let ref, antes = null;
    if (b.id) { const doc = await leerPropio(db, C.COM, b.id, actor); if (!doc) return no(404, 'No existe.'); ref = doc.ref; antes = doc.data; } else ref = db.collection(C.COM).doc();
    await db.runTransaction(async (tx) => { tx.set(ref, antes ? datos : { ...datos, creadoAt: ahora }, { merge: true }); auditar(tx, db, actor, { accion, objetivo: `${C.COM}/${ref.id}`, antes, despues: datos }, ahora); });
    return ok({ id: ref.id, ...evaluarCombo(datos, await costosTabla(actor.allianceId)) });
  }

  if (accion === 'analitica') { // tendencias por mes, canales, ticket, nuevas vs renovaciones y comparación de períodos
    const allianceId = alianzaDe(); if (!allianceId) return no(400, 'Falta alianza.');
    const cob = (await leerCobros(allianceId)).filter((x) => !x.anulado && x.cobroConfirmado && x.fechaCobro);
    const rep = await leerReparto(allianceId); // R252
    const meses = []; { const [y, m] = hoy.split('-').map(Number); for (let i = 5; i >= 0; i--) { const d = new Date(Date.UTC(y, m - 1 - i, 1)); meses.push(d.toISOString().slice(0, 7)); } }
    const agregar = (xs) => { let c = 0, g = 0, n = 0, r = 0; for (const x of xs) { c += x.ingresoCentavos; if (x.costoCentavos != null && x.costoVerificado) g += M.repartir(x.ingresoCentavos - x.costoCentavos, x.bpDiana != null ? x.bpDiana : bpDe(rep, x)).dianaCentavos; if (x.tipo === 'renovacion') r++; else n++; } return { cobradoC: c, gananciaC: g, nuevas: n, renovaciones: r, cobros: xs.length, ticketC: xs.length ? Math.round(c / xs.length) : 0 }; };
    const fmt = (a) => ({ cobrado: L(a.cobradoC), ganancia: L(a.gananciaC), nuevas: a.nuevas, renovaciones: a.renovaciones, cobros: a.cobros, ticket: L(a.ticketC), cobradoNum: a.cobradoC / 100, gananciaNum: a.gananciaC / 100 });
    const porMes = meses.map((mm) => ({ mes: mm, ...fmt(agregar(cob.filter((x) => x.fechaCobro.startsWith(mm)))) }));
    const mesAct = hoy.slice(0, 7), diaHoy = +hoy.slice(8, 10), mesAnt = meses[4];
    // Comparación justa: mes actual hasta hoy contra el mismo tramo del mes anterior.
    const act = agregar(cob.filter((x) => x.fechaCobro.startsWith(mesAct))), ant = agregar(cob.filter((x) => x.fechaCobro.startsWith(mesAnt) && +x.fechaCobro.slice(8, 10) <= diaHoy));
    const varPct = (a, z) => (z ? Math.round(((a - z) / z) * 1000) / 10 : null);
    const canales = {}; for (const x of cob.filter((y) => y.fechaCobro.startsWith(mesAct))) { const k = x.canal || 'sin dato'; canales[k] = canales[k] || []; canales[k].push(x); }
    return ok({ porMes, comparacion: { actual: fmt(act), anterior: fmt(ant), hastaDia: diaHoy, variacionCobrado: varPct(act.cobradoC, ant.cobradoC), variacionGanancia: varPct(act.gananciaC, ant.gananciaC) },
      canales: Object.entries(canales).map(([k, xs]) => ({ canal: k, ...fmt(agregar(xs)) })).sort((a, c) => c.cobradoNum - a.cobradoNum) });
  }

  if (accion === 'reporte') { // filas listas para Excel/PDF; el navegador solo las da formato
    const allianceId = alianzaDe(); if (!allianceId) return no(400, 'Falta alianza.');
    const tipo = txt(b.tipo, 20), desde = txt(b.desde, 10) || '0000-00-00', hasta = txt(b.hasta, 10) || '9999-99-99';
    const plat = b.plataforma ? claveP(b.plataforma) : '', cliId = b.clienteId ? idSeguro(b.clienteId) : '';
    if (tipo === 'cobros' || tipo === 'costos') {
      const xs = (await leerCobros(allianceId)).filter((x) => !x.anulado && x.cobroConfirmado && x.fechaCobro >= desde && x.fechaCobro <= hasta && (!plat || claveP(x.plataforma) === plat) && (!cliId || x.clienteId === cliId))
        .sort((a, c) => a.fechaCobro.localeCompare(c.fechaCobro));
      const rep = await leerReparto(allianceId); // R252
      const filas = xs.map((x) => { const ok2 = x.costoCentavos != null && x.costoVerificado; const r = ok2 ? M.repartir(x.ingresoCentavos - x.costoCentavos, x.bpDiana != null ? x.bpDiana : bpDe(rep, x)) : null;
        return { fecha: x.fechaCobro, cliente: `${x.clienteCodigo} ${x.clienteNombre}`, servicio: x.plataforma, tipo: x.tipo === 'renovacion' ? 'Renovación' : 'Nueva', canal: x.canal || '', vence: x.vence || '', precio: x.ingresoCentavos / 100,
          costo: ok2 ? x.costoCentavos / 100 : null, ganancia: ok2 ? (x.ingresoCentavos - x.costoCentavos) / 100 : null, diana: r ? r.dianaCentavos / 100 : null, sublicuentas: r ? r.sublicuentasCentavos / 100 : null, corte: x.periodoId || '', cerrado: x.corteId ? 'Sí' : 'No' }; });
      const sum = (k) => Math.round(filas.reduce((a, f) => a + (f[k] || 0) * 100, 0)) / 100;
      return ok({ tipo, filas, totales: { precio: sum('precio'), costo: sum('costo'), ganancia: sum('ganancia'), diana: sum('diana'), sublicuentas: sum('sublicuentas'), sinCosto: filas.filter((f) => f.costo == null).length } });
    }
    if (tipo === 'cortes') {
      const xs = (await db.collection(C.COR).where('allianceId', '==', allianceId).get()).docs.map((d) => d.data() || {}).filter((x) => x.allianceId === allianceId && x.periodoId >= desde.slice(0, 7) && x.periodoId.slice(0, 7) <= hasta.slice(0, 7));
      return ok({ tipo, filas: xs.sort((a, c) => a.periodoId.localeCompare(c.periodoId)).map((x) => { const t = (x.instantanea || {}).totales || {}; return { corte: x.periodoId, cerrado: M.hoyHN(new Date(x.cerradoAt)), cobrado: (t.ingresosCentavos || 0) / 100, costo: (t.costosCentavos || 0) / 100, ganancia: (t.utilidadCentavos || 0) / 100, diana: (t.dianaCentavos || 0) / 100, sublicuentas: (t.sublicuentasCentavos || 0) / 100, aPagar: (x.aPagarCentavos || 0) / 100, avisado: (x.pagosReportados || []).reduce((a, p) => a + p.montoCentavos, 0) / 100, huella: String((x.instantanea || {}).huella || '').slice(0, 12) }; }) });
    }
    if (tipo === 'clientes') {
      const cl = (await db.collection(C.CLI).where('allianceId', '==', allianceId).get()).docs.map((d) => ({ id: d.id, ...(d.data() || {}) })).filter((c) => c.allianceId === allianceId);
      const cob = (await leerCobros(allianceId)).filter((x) => !x.anulado && x.cobroConfirmado);
      return ok({ tipo, filas: cl.sort((a, c) => String(a.codigo).localeCompare(String(c.codigo))).map((c) => { const xs = cob.filter((x) => x.clienteId === c.id); const venc = xs.map((x) => x.vence).filter(Boolean).sort();
        return { codigo: c.codigo, nombre: c.nombre, estado: c.estado === 'inactivo' ? 'Inactivo' : 'Activo', compras: xs.length, total: xs.reduce((a, x) => a + x.ingresoCentavos, 0) / 100, ultimoCobro: xs.map((x) => x.fechaCobro).sort().pop() || '', proximoVence: venc.filter((v) => v >= hoy)[0] || '' }; }) });
    }
    return no(400, 'Reporte desconocido.');
  }

  // ================================================================ R220 · ETAPA G — medios de pago y fichas con la marca
  const canonPlat = (p) => claveP(p).replace(/-/g, '').replace(/^max$/, 'hbomax').replace(/^disney$/, 'disneyp').replace(/^prime$/, 'primevideo').replace(/^youtubepremium$/, 'youtube').replace(/^paramount$/, 'paramount');
  const dmy = (ymd) => { const [y, m, d] = String(ymd).split('-'); return `${d}/${m}/${y}`; };
  const RE_IDENTIDAD = /\b\d{4}[-\s]?\d{4}[-\s]?\d{5}\b/; // número de identidad hondureño: nunca se guarda

  // R229 · los mismos logos de bancos y billeteras que usa Sublicuentas (biblioteca /assets/metodos-pago-sprite.jpg)
  function logoBanco(k, nombre) {
    const LOGOS = ['tigo', 'atlantida', 'bac', 'ficohsa', 'davivienda', 'banpais', 'tengo', 'occidente'];
    if (LOGOS.includes(String(k || ''))) return String(k);
    const n = String(nombre || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    return (n.includes('tigo') && 'tigo') || (n.includes('atlantida') && 'atlantida') || ((/\bbac\b|credomatic/.test(n)) && 'bac') || (n.includes('ficohsa') && 'ficohsa') || (n.includes('davivienda') && 'davivienda') || (n.includes('banpais') && 'banpais') || (/\btengo\b/.test(n) && 'tengo') || (n.includes('occidente') && 'occidente') || 'custom';
  }
  if (accion === 'guardar_medios_pago') { // Diana: SUS cuentas para que sus clientes le paguen; se muestran solo con su autorización
    const bloqueo = soloAlianza(); if (bloqueo) return bloqueo;
    const lista = [];
    for (const m of (Array.isArray(b.medios) ? b.medios : []).slice(0, 8)) {
      const nombre = txt(m.nombre, 60), titular = txt(m.titular, 80), cuenta = txt(m.cuenta, 40);
      if (!nombre && !cuenta) continue;
      if (!nombre || !cuenta) return no(400, 'Cada medio lleva banco o billetera y número.');
      if (!/^[0-9 -]{4,40}$/.test(cuenta)) return no(400, 'El número de cuenta solo lleva números y guiones.');
      if (RE_IDENTIDAD.test(`${cuenta} ${titular} ${m.nota || ''}`)) return no(400, 'No escriba números de identidad: no se guardan.');
      lista.push({ nombre, titular: titular || 'Publinexthn', cuenta, terceros: m.terceros === true, nota: txt(m.nota, 120), logoKey: logoBanco(m.logoKey, nombre) });
    }
    if (lista.length && b.autorizo !== true) return no(400, 'Marque la autorización para mostrar estas cuentas en sus fichas.');
    const ref = db.collection(C.ALZ).doc(actor.allianceId);
    const datos = { lista, autorizado: lista.length > 0, autorizadoAt: lista.length ? ahora : null, autorizadoPor: lista.length ? actor.usuario : null };
    await db.runTransaction(async (tx) => {
      tx.set(ref, { mediosPago: datos }, { merge: true });
      // En la bitácora no van números completos.
      auditar(tx, db, actor, { accion: 'guardar_medios_pago', objetivo: `${C.ALZ}/${actor.allianceId}`, despues: { medios: lista.map((x) => `${x.nombre} ••••${x.cuenta.replace(/\D/g, '').slice(-4)}${x.terceros ? ' (tercero)' : ''}`), autorizado: datos.autorizado } }, ahora);
    });
    return ok({ medios: lista.length, autorizado: datos.autorizado });
  }

  if (accion === 'entregar_servicio') { // Sublicuentas entrega el pedido CON el acceso: va a la ficha del cliente, nunca al pedido ni a avisos
    const bloqueo = soloSub(); if (bloqueo) return bloqueo;
    const ped = await leerPropio(db, C.PED, b.pedidoId, actor); if (!ped) return no(404, 'Pedido no existe.');
    if (!['SOLICITADO', 'EN_PROCESO'].includes(ped.data.estado)) return no(409, 'Ese pedido ya no está por entregar.');
    const correo = txt(b.correo, 120), clave = String(b.clave == null ? '' : b.clave).slice(0, 120), perfil = txt(b.perfil, 60), pin = txt(b.pin, 12);
    const venceYmd = txt(b.vence, 10); try { M.periodoCorte(venceYmd); } catch (_) { return no(400, 'Fecha de vencimiento no válida.'); }
    if (!correo && !perfil) return no(400, 'Escriba al menos el correo o el perfil.');
    const cuentaRef = txt(b.cuentaRef, 120) || `${ped.data.plataforma}${perfil ? ' · perfil ' + perfil : ''}`;
    if (/contrase|clave|password|\bpin\b/i.test(cuentaRef)) return no(400, 'La referencia no lleva claves.');
    const cliRef = db.collection(C.CLI).doc(ped.data.clienteId);
    const r = await db.runTransaction(async (tx) => {
      const cs = await tx.get(cliRef); const pd = await tx.get(ped.ref);
      if (!cs.exists || (cs.data() || {}).allianceId !== ped.data.allianceId) return { error: 'Cliente no existe.' };
      if (!['SOLICITADO', 'EN_PROCESO'].includes((pd.data() || {}).estado)) return { error: 'Ese pedido ya fue atendido.' };
      const cd = cs.data() || {};
      const servicios = Array.isArray(cd.servicios) ? cd.servicios.slice() : [];
      const nuevo = { compraId: ped.id, plataforma: canonPlat(ped.data.plataforma) || ped.data.plataforma, plataformaNombre: ped.data.plataforma, fechaRenovacion: dmy(venceYmd), correo, clave, perfil, nombrePerfil: perfil || cd.nombre, pinPerfil: pin, dispositivo: txt(b.dispositivo, 10), entregadoAt: ahora };
      // Renovación del mismo servicio: se actualiza la misma ficha (no se duplica).
      const i = servicios.findIndex((s) => s.plataforma === nuevo.plataforma && (ped.data.tipo === 'renovacion' || s.compraId === ped.id));
      if (i >= 0) servicios[i] = { ...servicios[i], ...nuevo, compraId: servicios[i].compraId }; else servicios.push(nuevo);
      let token = cd.tokenAcceso;
      if (!token) { token = require('crypto').randomBytes(16).toString('base64url'); tx.set(db.collection('enlaces').doc(token), { tipo: 'beneficiario', beneficiarioKey: 'titular', coleccion: C.CLI, allianceId: ped.data.allianceId, clienteId: cliRef.id, activo: true, creadoAt: ahora }); }
      tx.set(cliRef, { servicios, tokenAcceso: token, actualizadoAt: ahora }, { merge: true });
      tx.set(ped.ref, { estado: 'ENTREGADO', cuentaRef, actualizadoAt: ahora, historial: [...((pd.data() || {}).historial || []), { estado: 'ENTREGADO', at: ahora, por: actor.usuario }] }, { merge: true });
      // Bitácora y aviso SIN correo ni clave.
      auditar(tx, db, actor, { allianceId: ped.data.allianceId, accion: 'entregar_servicio', objetivo: `${C.PED}/${ped.id}`, antes: { estado: (pd.data() || {}).estado }, despues: { estado: 'ENTREGADO', cuentaRef, vence: venceYmd, conCorreo: !!correo, conClave: !!clave } }, ahora);
      avisar(tx, db, { para: 'alianza', allianceId: ped.data.allianceId, tipo: 'pedido_estado', ref: ped.id, texto: `Pedido ${ped.data.codigo} ✅ entregado\n${ped.data.clienteCodigo} ${ped.data.clienteNombre} · ${ped.data.plataforma}\nVence: ${dmy(venceYmd)}\nLa ficha con su marca ya está lista: envíela desde Mis clientes.` }, ahora);
      return { token };
    });
    if (r.error) return no(409, r.error);
    return ok({ entregado: true, token: r.token });
  }

  // R241 · Sublicuentas le entrega a Diana una cuenta DE SU INVENTARIO, directo a la ficha del cliente, SIN precio
  // (Diana sabe a cuánto vende). No crea cobro ni entra a corte; el costo de la cuenta sale de Costos de la alianza.
  // En Bodega queda una fila manual «PUB-xxxx Nombre · Publinexthn» (las filas manuales nunca se purgan solas).
  const PLATS_ENTREGA = { vipnetflix: 'Netflix VIP', netflix: 'Netflix Premium', disneyp: 'Disney Premium', disneys: 'Disney Standard', hbomax: 'HBO Max', primevideo: 'Prime Video', paramount: 'Paramount+', crunchyroll: 'Crunchyroll', vix: 'ViX', spotify: 'Spotify', youtube: 'YouTube', canva: 'Canva', deezer: 'Deezer', viki: 'Viki Rakuten', appletv: 'Apple TV', universal: 'Universal+', gemini: 'Gemini Pro', chatgpt: 'ChatGPT', oleada: 'Oleada TV', iptv: 'IPTV' };
  const VIP = require('./_bodega-vip.js');
  const libresDe = (d) => {
    const ocup = Array.isArray(d.clientes) ? d.clientes.length : Number(d.ocupados || 0);
    const est = String(d.estadoBodega || '').toLowerCase();
    if (est === 'suspendido' || est === 'revision' || String(d.estado || 'activa') !== 'activa') return 0;
    if (d.plataforma === VIP.PLAT) return VIP.estadoUnidad(d) === 'disponible' ? 1 : 0;
    return Math.max(0, Math.max(1, Number(d.capacidad) || 1) - ocup);
  };

  // R246 · clave de Inventario de una línea de la ficha (netflix, vipnetflix…), para buscar el reemplazo en la misma plataforma
  const platEntrega = (x) => { if (PLATS_ENTREGA[x.plataforma]) return x.plataforma; const k = claveP(x.plataformaNombre || x.plataforma || '');
    return Object.keys(PLATS_ENTREGA).find((p) => claveP(PLATS_ENTREGA[p]) === k) || Object.keys(PLATS_ENTREGA).find((p) => platKey(PLATS_ENTREGA[p]) === platKey(x.plataformaNombre || x.plataforma || '')) || ''; };

  if (accion === 'inventario_libre') { // cuentas con espacio, de una plataforma (sin claves)
    const bloqueo = soloSub(); if (bloqueo) return bloqueo;
    const plat = String(b.plataforma || '').toLowerCase().replace(/[^a-z0-9_]/g, '');
    if (!plat) return ok({ plataformas: Object.entries(PLATS_ENTREGA).map(([k, n]) => ({ k, n })) });
    if (!PLATS_ENTREGA[plat]) return no(400, 'Plataforma no válida.');
    const snap = await db.collection('inventario').where('plataforma', '==', plat).limit(1500).get();
    const cuentas = snap.docs.map((d) => ({ id: d.id, d: d.data() || {} })).map(({ id, d }) => ({ id, correo: String(d.correo || ''), capacidad: Math.max(1, Number(d.capacidad) || 1), ocupados: Array.isArray(d.clientes) ? d.clientes.length : Number(d.ocupados || 0), libres: libresDe(d), proveedor: String(d.proveedor || '') }))
      .filter((x) => x.libres > 0 && x.correo).sort((a, b2) => b2.libres - a.libres || a.correo.localeCompare(b2.correo)).slice(0, 300);
    return ok({ plataforma: plat, nombre: PLATS_ENTREGA[plat], cuentas });
  }

  // R286 · Entregar una cuenta escrita a mano (la que se está creando en ese momento, p. ej. Spotify que no está en el Inventario):
  // correo, clave, perfil, PIN y el costo de la cuenta. Queda en la ficha como «cuenta Sublicuentas» (Diana la paga con su tabla).
  if (accion === 'entregar_cuenta' && !b.inventarioId && b.manual && typeof b.manual === 'object') {
    const bloqueo = soloSub(); if (bloqueo) return bloqueo;
    const aid = actor.allianceId;
    const operationId = idSeguro(b.operationId); if (!operationId || operationId.length < 8) return no(400, 'Falta operationId.');
    const venceYmd = txt(b.vence, 10); try { M.periodoCorte(venceYmd); } catch (_) { return no(400, 'Elija hasta cuándo es la cuenta.'); }
    const perfil = txt(b.perfil, 60), pin = txt(b.pin, 12); if (pin && !/^\d{4,8}$/.test(pin)) return no(400, 'El PIN lleva solo números (4 a 8).');
    const plat = String(b.manual.plataforma || ''), nombreP = PLATS_ENTREGA[plat]; if (!nombreP) return no(400, 'Elija el servicio.');
    const correo = txt(b.manual.correo, 120).toLowerCase(); if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(correo)) return no(400, 'Escriba el correo de la cuenta.');
    const clave = String(b.manual.clave || '').slice(0, 120);
    let costoC = null; if (b.manual.costo != null && String(b.manual.costo).trim() !== '') { try { costoC = centavos(b.manual.costo, 'Costo de la cuenta'); } catch (e) { return no(400, e.publico); } }
    const cliRef = db.collection(C.CLI).doc(String(b.clienteId || '').replace(/[\/]/g, '').slice(0, 200) || '-');
    const opRef = db.collection(C.OPS).doc(`${aid}_${operationId}`), alzRef = db.collection(C.ALZ).doc(aid);
    const r = await db.runTransaction(async (tx) => {
      const op = await tx.get(opRef); if (op.exists) return { duplicado: true, ...(op.data() || {}) };
      const cs = await tx.get(cliRef); const alz = costoC != null ? await tx.get(alzRef) : null;
      if (!cs.exists || (cs.data() || {}).allianceId !== aid) return { error: 'Ese cliente no es de Publinexthn.' };
      const cd = cs.data() || {}, compraId = `entrega-${operationId}`.slice(0, 120);
      const nuevo = { compraId, plataforma: plat, plataformaNombre: nombreP, fechaRenovacion: dmy(venceYmd), correo, clave, perfil, nombrePerfil: perfil || cd.nombre, pinPerfil: pin, cuentaSubManual: true, tablaDesde: M.hoyHN(new Date(ahora)), origenCuenta: 'sublicuentas', cuentaRef: `${nombreP} · ${correo.slice(0, 60)}${perfil ? ' · perfil ' + perfil : ''}`.slice(0, 120), entregadoAt: ahora, entregadoPor: actor.usuario, origenEntrega: 'sublicuentas' };
      const servicios = Array.isArray(cd.servicios) ? cd.servicios.slice() : [];
      const i = servicios.findIndex((x) => (x.plataforma === plat || claveP(x.plataformaNombre || '') === claveP(nombreP)) && !x.correo && !x.inventarioId);
      if (i >= 0) servicios[i] = { ...servicios[i], ...nuevo, compraId: servicios[i].compraId || compraId, precioReferenciaCentavos: servicios[i].precioReferenciaCentavos }; else servicios.push(nuevo);
      let token = cd.tokenAcceso;
      if (!token) { token = require('crypto').randomBytes(16).toString('base64url'); tx.set(db.collection('enlaces').doc(token), { tipo: 'beneficiario', beneficiarioKey: 'titular', coleccion: C.CLI, allianceId: aid, clienteId: cs.id, activo: true, creadoAt: ahora }); }
      tx.set(cliRef, { servicios, tokenAcceso: token, actualizadoAt: ahora }, { merge: true });
      if (costoC != null) { const actual = ((alz.exists && alz.data()) || {}).costosCuenta || {}, hid = huellaCuenta(nombreP, correo);
        tx.set(alzRef, { costosCuenta: { ...actual, [hid]: { costoCentavos: costoC, plataforma: nombreP, cuenta: enmascarar(correo), por: actor.usuario, at: ahora } } }, { merge: true }); }
      tx.set(opRef, { clienteId: cs.id, manual: true, accion: 'entregar_cuenta', at: ahora });
      auditar(tx, db, actor, { allianceId: aid, accion: 'entregar_cuenta', objetivo: `${C.CLI}/${cs.id}`, despues: { plataforma: nombreP, manual: true, cuenta: enmascarar(correo), perfil: perfil || null, vence: venceYmd, conClave: !!clave, costoCentavos: costoC }, operationId }, ahora);
      avisar(tx, db, { para: 'alianza', allianceId: aid, tipo: 'cuenta_entregada', ref: cs.id, texto: `🎁 Sublicuentas le entregó una cuenta\n${cd.codigo} ${cd.nombre} · ${nombreP}${perfil ? ' · perfil ' + perfil : ''}\nVence: ${dmy(venceYmd)}\nLos accesos ya están en la ficha del cliente. Usted pone el precio cuando le cobre.` }, ahora);
      return { duplicado: false, clienteId: cs.id, codigo: cd.codigo, plataforma: nombreP, token, manual: true };
    });
    if (r.error) return no(409, r.error);
    return ok(r);
  }

  if (accion === 'entregar_cuenta') {
    const bloqueo = soloSub(); if (bloqueo) return bloqueo;
    const aid = actor.allianceId;
    const operationId = idSeguro(b.operationId); if (!operationId || operationId.length < 8) return no(400, 'Falta operationId.');
    const venceYmd = txt(b.vence, 10); try { M.periodoCorte(venceYmd); } catch (_) { return no(400, 'Elija hasta cuándo es la cuenta.'); }
    const perfil = txt(b.perfil, 60), pin = txt(b.pin, 12);
    if (pin && !/^\d{4,8}$/.test(pin)) return no(400, 'El PIN lleva solo números (4 a 8).');
    const invRef = db.collection('inventario').doc(String(b.inventarioId || '').replace(/[\/]/g, '').slice(0, 200) || '-');
    const cliRef = db.collection(C.CLI).doc(String(b.clienteId || '').replace(/[\/]/g, '').slice(0, 200) || '-');
    const opRef = db.collection(C.OPS).doc(`${aid}_${operationId}`);
    const r = await db.runTransaction(async (tx) => {
      const op = await tx.get(opRef); if (op.exists) return { duplicado: true, ...(op.data() || {}) };
      const [inv, cs] = [await tx.get(invRef), await tx.get(cliRef)];
      if (!cs.exists || (cs.data() || {}).allianceId !== aid) return { error: 'Ese cliente no es de Publinexthn.' };
      if (!inv.exists) return { error: 'Esa cuenta ya no está en el inventario.' };
      const d = inv.data() || {}, cd = cs.data() || {};
      const plat = String(d.plataforma || '');
      if (!PLATS_ENTREGA[plat]) return { error: 'Esa cuenta no es de una plataforma que se entrega a la alianza.' };
      if (libresDe(d) < 1) return { error: 'Esa cuenta ya no tiene espacio libre: elija otra.' };
      const iso = new Date().toISOString(), compraId = `entrega-${operationId}`.slice(0, 120);
      const fila = { nombre: `${cd.codigo} ${cd.nombre} · ${(ALZ.MARCAS[aid] || {}).nombre || aid}`.slice(0, 100), slot: perfil || '', pin: pin || '', clienteId: `alz_${aid}_${cs.id}`, compraId, alianza: aid, asignadoAt: iso, asignadoPor: actor.usuario };
      const clientesInv = [...(Array.isArray(d.clientes) ? d.clientes : []), fila];
      const cap = Math.max(1, Number(d.capacidad) || 1);
      const hist = plat === VIP.PLAT ? { estadoBodega: 'asignado', historialBodega: [...(Array.isArray(d.historialBodega) ? d.historialBodega : []), { tipo: 'asignada', at: iso, por: actor.usuario, origen: 'alianza', clienteId: fila.clienteId, compraId }].slice(-50) } : {};
      tx.update(invRef, { clientes: clientesInv, ocupados: clientesInv.length, disponibles: Math.max(0, cap - clientesInv.length), ...hist, updatedAt: iso });
      const servicios = Array.isArray(cd.servicios) ? cd.servicios.slice() : [];
      const nombreP = PLATS_ENTREGA[plat];
      const nuevo = { compraId, plataforma: plat, plataformaNombre: nombreP, fechaRenovacion: dmy(venceYmd), correo: String(d.correo || ''), clave: String(d.clave || ''), perfil, nombrePerfil: perfil || cd.nombre, pinPerfil: pin, inventarioId: invRef.id, tablaDesde: M.hoyHN(new Date(ahora)), origenCuenta: 'sublicuentas', cuentaRef: `${nombreP} · ${String(d.correo || '').slice(0, 60)}${perfil ? ' · perfil ' + perfil : ''}`.slice(0, 120), entregadoAt: ahora, entregadoPor: actor.usuario, origenEntrega: 'sublicuentas' };
      // Si ya tenía ese servicio sin cuenta (p. ej. subido por Excel), se completa esa misma línea; si no, se agrega.
      const i = servicios.findIndex((x) => (x.plataforma === plat || claveP(x.plataformaNombre || '') === claveP(nombreP)) && !x.correo && !x.inventarioId);
      if (i >= 0) servicios[i] = { ...servicios[i], ...nuevo, compraId: servicios[i].compraId || compraId, precioReferenciaCentavos: servicios[i].precioReferenciaCentavos }; else servicios.push(nuevo);
      let token = cd.tokenAcceso;
      if (!token) { token = require('crypto').randomBytes(16).toString('base64url'); tx.set(db.collection('enlaces').doc(token), { tipo: 'beneficiario', beneficiarioKey: 'titular', coleccion: C.CLI, allianceId: aid, clienteId: cs.id, activo: true, creadoAt: ahora }); }
      tx.set(cliRef, { servicios, tokenAcceso: token, actualizadoAt: ahora }, { merge: true });
      tx.set(opRef, { clienteId: cs.id, inventarioId: invRef.id, accion: 'entregar_cuenta', at: ahora });
      // Bitácora y aviso SIN clave ni PIN.
      auditar(tx, db, actor, { allianceId: aid, accion: 'entregar_cuenta', objetivo: `${C.CLI}/${cs.id}`, despues: { plataforma: nombreP, inventarioId: invRef.id, perfil: perfil || null, vence: venceYmd, conClave: !!d.clave }, operationId }, ahora);
      avisar(tx, db, { para: 'alianza', allianceId: aid, tipo: 'cuenta_entregada', ref: cs.id, texto: `🎁 Sublicuentas le entregó una cuenta\n${cd.codigo} ${cd.nombre} · ${nombreP}${perfil ? ' · perfil ' + perfil : ''}\nVence: ${dmy(venceYmd)}\nLos accesos ya están en la ficha del cliente. Usted pone el precio cuando le cobre.` }, ahora);
      return { duplicado: false, clienteId: cs.id, codigo: cd.codigo, plataforma: nombreP, token };
    });
    if (r.error) return no(409, r.error);
    return ok(r);
  }

  if (accion === 'cuentas_entregadas') { // lo que Sublicuentas le ha entregado (sin claves)
    const bloqueo = soloSub(); if (bloqueo) return bloqueo;
    const aid = idSeguro(b.allianceId); if (!ALZ.MARCAS[aid]) return no(400, 'Falta alianza.');
    const snap = await db.collection(C.CLI).where('allianceId', '==', aid).get();
    const lista = [];
    // R246 · también las cuentas que Diana ya tenía (subidas por Excel) para poder reemplazarlas; `origen` dice de dónde vino.
    snap.docs.forEach((doc) => { const cd = doc.data() || {}; if (cd.estado === 'inactivo') return; (cd.servicios || []).forEach((x, idx) => { if (x.origenEntrega !== 'sublicuentas' && !x.correo) return;
      const plat = x.plataformaNombre || x.plataforma;
      lista.push({ clienteId: doc.id, idx, huella: huellaCuenta(plat, x.correo || ''), codigo: cd.codigo, nombre: cd.nombre, plataforma: plat, platKey: platEntrega(x), correo: x.correo || '', perfil: x.perfil || '', vence: (/^(\d{2})\/(\d{2})\/(\d{4})$/.exec(x.fechaRenovacion || '') || []).slice(1).reverse().join('-') || null, entregadoAt: x.entregadoAt || null, origen: x.origenEntrega === 'sublicuentas' ? 'entregada' : 'de Diana', reemplazadaAt: x.reemplazadaAt || null, visibilidad: visNorm(x.visibilidadUrl) || { modo: 'plataforma' }, reemplazos: Array.isArray(x.reemplazos) ? x.reemplazos.length : 0 }); }); });
    lista.sort((a, b2) => String(b2.reemplazadaAt || b2.entregadoAt || '').localeCompare(String(a.reemplazadaAt || a.entregadoAt || '')) || String(a.codigo).localeCompare(String(b2.codigo)));
    return ok({ entregas: lista.slice(0, 500) });
  }

  // R267 · Cuentas nuestras sin amarrar: correos de los clientes de Diana que SON de nuestro Inventario pero no ocupan su puesto
  // (se pusieron a mano o vinieron del Excel). «Amarrar» ocupa el puesto y desde ese día se le cobra a Diana la tabla cada mes.
  const buscarInvPorCorreos = async (correos) => {
    const vs = [...new Set(correos.flatMap((c) => [String(c || '').trim(), String(c || '').trim().toLowerCase()]).filter(Boolean))], out = new Map();
    for (let i = 0; i < vs.length; i += 30) { const sn = await db.collection('inventario').where('correo', 'in', vs.slice(i, i + 30)).get();
      sn.docs.forEach((d) => { const x = d.data() || {}, k = String(x.correo || '').trim().toLowerCase(); if (!out.has(k)) out.set(k, []); if (!out.get(k).some((y) => y.id === d.id)) out.get(k).push({ id: d.id, d: x }); }); }
    return out;
  };
  const invDeServicio = (lista, x) => { const pk = platEntrega(x); const xs = (lista || []).filter((q) => !pk || q.d.plataforma === pk || platKey(PLATS_ENTREGA[q.d.plataforma] || q.d.plataforma) === platKey(x.plataformaNombre || x.plataforma)); return xs.length === 1 ? xs[0] : (xs.find((q) => q.d.plataforma === pk) || null); };

  if (accion === 'cuentas_sin_amarrar') {
    const bloqueo = soloSub(); if (bloqueo) return bloqueo;
    const aid = alianzaDe(); if (!ALZ.MARCAS[aid]) return no(400, 'Falta alianza.');
    const [cs, completas, alz] = await Promise.all([db.collection(C.CLI).where('allianceId', '==', aid).get(), correosCompletas(aid), db.collection(C.ALZ).doc(aid).get()]);
    const tabla = tablaDianaDe((alz.exists && alz.data()) || {});
    const pend = [];
    cs.docs.forEach((d) => { const c = d.data() || {}; if (c.allianceId !== aid || c.estado === 'inactivo') return;
      (c.servicios || []).forEach((x, i) => { if (x && x.correo && !x.inventarioId && !completas.has(String(x.correo).toLowerCase())) pend.push({ clienteId: d.id, codigo: c.codigo || '', nombre: c.nombre || '', idx: i, x }); }); });
    const inv = await buscarInvPorCorreos(pend.map((p0) => p0.x.correo));
    const lista = [];
    pend.forEach((p0) => { const q = invDeServicio(inv.get(String(p0.x.correo).trim().toLowerCase()), p0.x); if (!q) return;
      const plat = p0.x.plataformaNombre || p0.x.plataforma || '', t = productoTabla(tabla, plat, esVip(plat) ? 7500 : null);
      const ocup = Array.isArray(q.d.clientes) ? q.d.clientes : [], ya = ocup.some((f) => f && f.clienteId === `alz_${aid}_${p0.clienteId}`);
      lista.push({ clienteId: p0.clienteId, codigo: p0.codigo, nombre: p0.nombre, idx: p0.idx, huella: huellaCuenta(plat, p0.x.correo), plataforma: plat, correo: p0.x.correo, perfil: p0.x.perfil || '', vence: ymdDeDmy(p0.x.fechaRenovacion) || null,
        inventarioId: q.id, capacidad: Math.max(1, Number(q.d.capacidad) || 1), ocupados: ocup.length, libres: libresDe(q.d), yaEnInventario: ya, ocupantes: ocup.slice(0, 8).map((f) => String((f && (f.nombre || f.slot)) || '').slice(0, 60)),
        dianaPaga: t ? L(t.c) : null, unidad: t ? t.u : null }); });
    lista.sort((a, b2) => String(a.plataforma).localeCompare(String(b2.plataforma)) || String(a.correo).localeCompare(String(b2.correo)));
    const deuda = await deudaCuentasSub(aid, perActual(aid).id);
    return ok({ sinAmarrar: lista, amarradas: deuda.map((d) => ({ clienteId: d.clienteId, codigo: d.codigo, nombre: d.nombre, plataforma: d.plataforma, correo: d.correo, desde: d.inicio, producto: d.producto, precioMes: L(d.precioMesCentavos), meses: d.meses, debe: L(d.costoCentavos), cubierto: !!d.cubierto, sinTabla: !!d.sinTabla })),
      totalCorte: L(deuda.reduce((a, d) => a + d.costoCentavos, 0)), periodoId: perActual(aid).id });
  }

  if (accion === 'amarrar_cuenta') {
    const bloqueo = soloSub(); if (bloqueo) return bloqueo;
    const aid = alianzaDe(); if (!ALZ.MARCAS[aid]) return no(400, 'Falta alianza.');
    const idx = Number(b.idx), forzar = b.forzar === true;
    const cliRef = db.collection(C.CLI).doc(String(b.clienteId || '').replace(/[\/]/g, '').slice(0, 200) || '-');
    const invRef = db.collection('inventario').doc(String(b.inventarioId || '').replace(/[\/]/g, '').slice(0, 200) || '-');
    const r = await db.runTransaction(async (tx) => {
      const [cs, inv, alz] = [await tx.get(cliRef), await tx.get(invRef), await tx.get(db.collection(C.ALZ).doc(aid))];
      if (!cs.exists || (cs.data() || {}).allianceId !== aid) return { error: 'Ese cliente no es de Publinexthn.' };
      if (!inv.exists) return { error: 'Esa cuenta ya no está en el inventario.' };
      const cd = cs.data() || {}, d = inv.data() || {}, servicios = Array.isArray(cd.servicios) ? cd.servicios.slice() : [], sv = servicios[idx];
      if (!Number.isInteger(idx) || !sv || !sv.correo) return { error: 'Ese servicio ya no está en la ficha. Recargue.' };
      const plat = sv.plataformaNombre || sv.plataforma || '';
      if (b.huella && b.huella !== huellaCuenta(plat, sv.correo)) return { error: 'La cuenta de ese cliente cambió. Recargue.' };
      if (sv.inventarioId) return { error: 'Ese servicio ya está amarrado.' };
      if (String(d.correo || '').trim().toLowerCase() !== String(sv.correo).trim().toLowerCase()) return { error: 'El correo no coincide con esa cuenta del inventario.' };
      const fid = `alz_${aid}_${cs.id}`, ocup = Array.isArray(d.clientes) ? d.clientes.slice() : [], ya = ocup.some((f) => f && f.clienteId === fid);
      if (!ya && libresDe(d) < 1 && !forzar) return { error: 'llena', llena: true, ocupados: ocup.length, capacidad: Math.max(1, Number(d.capacidad) || 1) };
      const iso = new Date().toISOString(), hoyA = M.hoyHN(new Date(ahora)), compraId = sv.compraId || `amarre-${cs.id}-${idx}-${Date.parse(ahora) || 0}`.slice(0, 120);
      if (!ya) { ocup.push({ nombre: `${cd.codigo} ${cd.nombre} · ${(ALZ.MARCAS[aid] || {}).nombre || aid}`.slice(0, 100), slot: sv.perfil || '', pin: sv.pinPerfil || '', clienteId: fid, compraId, alianza: aid, asignadoAt: iso, asignadoPor: actor.usuario, amarre: true });
        const cap = Math.max(1, Number(d.capacidad) || 1);
        tx.update(invRef, { clientes: ocup, ocupados: ocup.length, disponibles: Math.max(0, cap - ocup.length), updatedAt: iso }); }
      servicios[idx] = { ...sv, compraId, inventarioId: invRef.id, amarradaAt: ahora, amarradaPor: actor.usuario, tablaDesde: sv.tablaDesde || hoyA, origenCuenta: 'sublicuentas' };
      tx.set(cliRef, { servicios, actualizadoAt: ahora }, { merge: true });
      const t = productoTabla(tablaDianaDe((alz.exists && alz.data()) || {}), plat, esVip(plat) ? 7500 : null);
      auditar(tx, db, actor, { allianceId: aid, accion: 'amarrar_cuenta', objetivo: `${C.CLI}/${cs.id}`, despues: { plataforma: plat, cuenta: enmascarar(sv.correo), inventarioId: invRef.id, desde: hoyA, forzada: forzar && !ya && libresDe(d) < 1, precioMesCentavos: t ? t.c : null } }, ahora);
      avisar(tx, db, { para: 'alianza', allianceId: aid, tipo: 'cuenta_amarrada', ref: cs.id, texto: `📌 ${cd.codigo} ${cd.nombre} · ${plat} está en una cuenta de Sublicuentas.\nDesde el ${hoyA.split('-').reverse().join('/')} entra a su corte${t ? `: ${L$(t.c)} ${t.u === 'mes' ? 'por mes' : 'por plan'}` : ''}, mientras el cliente siga en esa cuenta.\nSi ya registró la venta de ese cliente, esos meses no se cobran dos veces.` }, ahora);
      return { codigo: cd.codigo, plataforma: plat, desde: hoyA, precioMes: t ? L(t.c) : null };
    });
    if (r.llena) return res.status(409).json({ ok: false, llena: true, error: `Esa cuenta ya está llena (${r.ocupados}/${r.capacidad}). Revise en Inventario quién sobra, o amárrela igual.` });
    if (r.error) return no(409, r.error);
    return ok(r);
  }

  // R246 · Reemplazo de cuenta: cuando una cuenta de un cliente de Diana falla, Sublicuentas le pone OTRA (del Inventario
  // o escrita a mano) en la MISMA línea de la ficha: misma fecha de vencimiento, mismo enlace, misma venta. Opcional: costo
  // nuevo de la cuenta (lo que Diana le paga a Sublicuentas desde la próxima venta/renovación). Nada se borra: la línea guarda
  // el historial (correo enmascarado, sin claves) y la bitácora el antes/después. El cupo de la cuenta vieja se libera en Inventario.
  if (accion === 'reemplazar_cuenta') {
    const bloqueo = soloSub(); if (bloqueo) return bloqueo;
    const aid = actor.allianceId;
    const operationId = idSeguro(b.operationId); if (!operationId || operationId.length < 8) return no(400, 'Falta operationId.');
    const idx = Number(b.idx); if (!Number.isInteger(idx) || idx < 0) return no(400, 'Falta la cuenta a reemplazar.');
    const manual = b.modo === 'manual';
    const correoM = txt(b.correo, 120), claveM = String(b.clave == null ? '' : b.clave).slice(0, 120);
    if (manual && !correoM) return no(400, 'Escriba el correo de la cuenta nueva.');
    const perfil = txt(b.perfil, 60), pin = txt(b.pin, 12), motivo = txt(b.motivo, 200);
    if (pin && !/^\d{4,8}$/.test(pin)) return no(400, 'El PIN lleva solo números (4 a 8).');
    let costoC = null; if (b.costo != null && String(b.costo).trim() !== '') { try { costoC = centavos(b.costo, 'Costo'); } catch (e) { return no(400, e.publico); } }
    const cliRef = db.collection(C.CLI).doc(String(b.clienteId || '').replace(/[\/]/g, '').slice(0, 200) || '-');
    const invRef = manual ? null : db.collection('inventario').doc(String(b.inventarioId || '').replace(/[\/]/g, '').slice(0, 200) || '-');
    const opRef = db.collection(C.OPS).doc(`${aid}_${operationId}`), alzRef = db.collection(C.ALZ).doc(aid);
    const r = await db.runTransaction(async (tx) => {
      const op = await tx.get(opRef); if (op.exists) return { duplicado: true, ...(op.data() || {}) };
      const cs = await tx.get(cliRef);
      if (!cs.exists || (cs.data() || {}).allianceId !== aid) return { error: 'Ese cliente no es de Publinexthn.' };
      const cd = cs.data() || {}, servicios = Array.isArray(cd.servicios) ? cd.servicios.slice() : [];
      const sv = servicios[idx]; if (!sv) return { error: 'Esa cuenta ya no está en la ficha. Actualice la lista.' };
      const platV = sv.plataformaNombre || sv.plataforma;
      if (b.huella && b.huella !== huellaCuenta(platV, sv.correo || '')) return { error: 'La ficha cambió mientras tanto. Actualice la lista.' };
      const viejoInvRef = sv.inventarioId ? db.collection('inventario').doc(String(sv.inventarioId)) : null;
      const viejoInv = viejoInvRef ? await tx.get(viejoInvRef) : null;
      const inv = invRef ? await tx.get(invRef) : null;
      const alz = await tx.get(alzRef);
      // A mano con el MISMO correo = solo se corrige clave/PIN/perfil: la cuenta sigue igual en Inventario.
      const mismo = manual && correoM.toLowerCase() === String(sv.correo || '').trim().toLowerCase();
      if (manual && !mismo && !claveM) return { error: 'Escriba la clave de la cuenta nueva.' };
      let correo = correoM, clave = mismo ? (claveM || String(sv.clave || '')) : claveM, nuevoInvId = mismo ? (sv.inventarioId || null) : null, d = null;
      if (mismo && !claveM && !pin && (!perfil || perfil === String(sv.perfil || '')) && costoC == null) return { error: 'No cambió nada.' };
      if (!manual) {
        if (!inv || !inv.exists) return { error: 'Esa cuenta ya no está en el inventario.' };
        if (viejoInvRef && invRef.id === viejoInvRef.id) return { error: 'Es la misma cuenta que ya tiene: elija otra.' };
        d = inv.data() || {};
        if (!PLATS_ENTREGA[String(d.plataforma || '')]) return { error: 'Esa cuenta no es de una plataforma que se entrega a la alianza.' };
        if (libresDe(d) < 1) return { error: 'Esa cuenta ya no tiene espacio libre: elija otra.' };
        correo = String(d.correo || ''); clave = String(d.clave || ''); nuevoInvId = invRef.id;
      }
      if (!correo) return { error: 'La cuenta nueva no tiene correo.' };
      const iso = new Date().toISOString(), compraId = sv.compraId || `reemplazo-${operationId}`.slice(0, 120), cliInv = `alz_${aid}_${cs.id}`;
      // 1) Inventario: se libera el cupo de la cuenta vieja (las VIP pasan a revisión) y se ocupa el de la nueva.
      if (!mismo && viejoInv && viejoInv.exists) {
        const vd = viejoInv.data() || {}, quedan = (Array.isArray(vd.clientes) ? vd.clientes : []).filter((f) => !(f && f.clienteId === cliInv && (!sv.compraId || f.compraId === sv.compraId)));
        const cap = Math.max(1, Number(vd.capacidad) || 1);
        const histV = vd.plataforma === VIP.PLAT ? { estadoBodega: 'revision', historialBodega: [...(Array.isArray(vd.historialBodega) ? vd.historialBodega : []), { tipo: 'reemplazada', at: iso, por: actor.usuario, origen: 'alianza', clienteId: cliInv, motivo: motivo || null }].slice(-50) } : {};
        tx.update(viejoInvRef, { clientes: quedan, ocupados: quedan.length, disponibles: Math.max(0, cap - quedan.length), ...histV, updatedAt: iso });
      }
      if (!manual) {
        const fila = { nombre: `${cd.codigo} ${cd.nombre} · ${(ALZ.MARCAS[aid] || {}).nombre || aid}`.slice(0, 100), slot: perfil || '', pin: pin || '', clienteId: cliInv, compraId, alianza: aid, asignadoAt: iso, asignadoPor: actor.usuario, reemplazo: true };
        const clientesInv = [...(Array.isArray(d.clientes) ? d.clientes : []), fila], cap = Math.max(1, Number(d.capacidad) || 1);
        const hist = d.plataforma === VIP.PLAT ? { estadoBodega: 'asignado', historialBodega: [...(Array.isArray(d.historialBodega) ? d.historialBodega : []), { tipo: 'asignada', at: iso, por: actor.usuario, origen: 'alianza', clienteId: cliInv, compraId }].slice(-50) } : {};
        tx.update(invRef, { clientes: clientesInv, ocupados: clientesInv.length, disponibles: Math.max(0, cap - clientesInv.length), ...hist, updatedAt: iso });
      }
      // 2) Ficha: la MISMA línea con los accesos nuevos; vence, venta y enlace no cambian.
      const nombreP = platV;
      const reemplazos = [...(Array.isArray(sv.reemplazos) ? sv.reemplazos : []), { at: ahora, por: actor.usuario, tipo: mismo ? 'edicion' : 'reemplazo', antes: enmascarar(sv.correo || ''), despues: enmascarar(correo), cambioClave: clave !== String(sv.clave || ''), cambioPin: !!pin, motivo: motivo || null }].slice(-20);
      servicios[idx] = { ...sv, correo, clave, perfil: perfil || (manual ? sv.perfil || '' : ''), nombrePerfil: perfil || sv.nombrePerfil || cd.nombre, pinPerfil: pin || (manual ? sv.pinPerfil || '' : ''), inventarioId: nuevoInvId, cuentaRef: `${nombreP} · ${correo.slice(0, 60)}${perfil ? ' · perfil ' + perfil : ''}`.slice(0, 120), compraId, reemplazadaAt: ahora, reemplazadaPor: actor.usuario, reemplazos };
      if (!nuevoInvId) delete servicios[idx].inventarioId;
      tx.set(cliRef, { servicios, actualizadoAt: ahora }, { merge: true });
      // 3) Costo de la cuenta nueva: el que escribió; si no escribió, sigue el de la cuenta vieja (si tenía).
      const porCuenta = ((alz.exists && alz.data()) || {}).costosCuenta || {};
      const hViejo = huellaCuenta(platV, sv.correo || ''), hNuevo = huellaCuenta(platV, correo);
      const costoFinal = costoC != null ? costoC : (porCuenta[hNuevo] ? null : (porCuenta[hViejo] ? porCuenta[hViejo].costoCentavos : null));
      if (costoFinal != null) tx.set(alzRef, { costosCuenta: { ...porCuenta, [hNuevo]: { costoCentavos: costoFinal, plataforma: platV, cuenta: enmascarar(correo), por: actor.usuario, at: ahora } } }, { merge: true });
      tx.set(opRef, { clienteId: cs.id, accion: 'reemplazar_cuenta', at: ahora });
      const queCambio = mismo ? [clave !== String(sv.clave || '') ? 'clave' : '', pin ? 'PIN' : '', perfil && perfil !== String(sv.perfil || '') ? 'perfil' : ''].filter(Boolean).join(', ') || 'datos' : 'cuenta';
      // Bitácora y aviso SIN clave ni PIN.
      auditar(tx, db, actor, { allianceId: aid, accion: 'reemplazar_cuenta', objetivo: `${C.CLI}/${cs.id}`, antes: { plataforma: platV, cuenta: enmascarar(sv.correo || ''), inventarioId: sv.inventarioId || null, costoCentavos: porCuenta[hViejo] ? porCuenta[hViejo].costoCentavos : null }, despues: { cuenta: enmascarar(correo), inventarioId: nuevoInvId, modo: mismo ? 'edicion' : manual ? 'manual' : 'inventario', cambioClave: clave !== String(sv.clave || ''), cambioPin: !!pin, costoCentavos: costoFinal != null ? costoFinal : (porCuenta[hNuevo] || {}).costoCentavos ?? null, motivo: motivo || null }, operationId }, ahora);
      avisar(tx, db, { para: 'alianza', allianceId: aid, tipo: 'cuenta_reemplazada', ref: cs.id, texto: `${mismo ? `✏️ Sublicuentas actualizó ${queCambio} de una cuenta` : '🔁 Sublicuentas le reemplazó una cuenta'}\n${cd.codigo} ${cd.nombre} · ${nombreP}${perfil ? ' · perfil ' + perfil : ''}\nVence igual: ${sv.fechaRenovacion || '—'}\nLos accesos nuevos ya están en la ficha del cliente (el enlace es el mismo).` }, ahora);
      return { duplicado: false, edicion: mismo, clienteId: cs.id, codigo: cd.codigo, plataforma: nombreP, costo: costoFinal != null ? L(costoFinal) : (porCuenta[hNuevo] ? L(porCuenta[hNuevo].costoCentavos) : null) };
    });
    if (r.error) return no(409, r.error);
    return ok(r);
  }

  // R249 · Sublicuentas arma el mensaje de entrega para DIANA (al WhatsApp de ella, nunca a grupos): accesos de esa línea +
  // enlace de la ficha. La clave solo viaja en esta respuesta; la bitácora anota que se armó, sin clave ni PIN.
  if (accion === 'acceso_para_diana') {
    const bloqueo = soloSub(); if (bloqueo) return bloqueo;
    const aid = idSeguro(b.allianceId); if (!ALZ.MARCAS[aid]) return no(400, 'Falta alianza.');
    const cliRef = db.collection(C.CLI).doc(String(b.clienteId || '').replace(/[\/]/g, '').slice(0, 200) || '-');
    const cs = await cliRef.get(); if (!cs.exists || (cs.data() || {}).allianceId !== aid) return no(404, 'Ese cliente no es de Publinexthn.');
    const cd = cs.data() || {}, sv = (cd.servicios || [])[Number(b.idx)];
    if (!sv) return no(404, 'Esa cuenta ya no está en la ficha.');
    let token = null;
    if (cd.tokenAcceso) { const enl = await db.collection('enlaces').doc(cd.tokenAcceso).get(); if (enl.exists && (enl.data() || {}).activo !== false) token = cd.tokenAcceso; }
    const ult = Array.isArray(sv.reemplazos) && sv.reemplazos.length ? sv.reemplazos[sv.reemplazos.length - 1] : null;
    await db.collection(C.AUD).add({ allianceId: aid, actorTipo: actor.tipo, actorUsuario: actor.usuario, sid: actor.sid || null, at: ahora, accion: 'acceso_para_diana', objetivo: `${C.CLI}/${cs.id}`, antes: null, despues: { plataforma: sv.plataformaNombre || sv.plataforma, cuenta: enmascarar(sv.correo || '') } });
    return ok({ codigo: cd.codigo, nombre: cd.nombre, plataforma: sv.plataformaNombre || sv.plataforma, correo: sv.correo || '', clave: sv.clave || '', perfil: sv.perfil || '', pin: sv.pinPerfil || '', dispositivo: sv.dispositivo || '', vence: sv.fechaRenovacion || '', token,
      tipo: ult ? (ult.tipo === 'edicion' ? 'actualizacion' : 'reemplazo') : 'entrega', telefonoDiana: String((ALZ.MARCAS[aid] || {}).telefono || '').replace(/\D/g, '') });
  }

  if (accion === 'ficha_cliente') { // enlace de la ficha + servicios SIN claves (Diana la comparte por WhatsApp)
    const doc = await leerPropio(db, C.CLI, b.id, actor); if (!doc) return no(404, 'No existe.');
    const d = doc.data;
    const enl = d.tokenAcceso ? await db.collection('enlaces').doc(d.tokenAcceso).get() : null;
    const activo = !!(enl && enl.exists && (enl.data() || {}).activo !== false);
    return ok({ token: activo ? d.tokenAcceso : null, servicios: (d.servicios || []).map((s) => ({ plataforma: s.plataformaNombre || s.plataforma, vence: s.fechaRenovacion, conAcceso: !!(s.correo || s.clave) })) });
  }

  if (accion === 'revocar_ficha') { // cambia el enlace: el anterior deja de abrir
    const doc = await leerPropio(db, C.CLI, b.id, actor); if (!doc) return no(404, 'No existe.');
    if (!doc.data.tokenAcceso) return no(404, 'Ese cliente no tiene ficha.');
    const nuevo = require('crypto').randomBytes(16).toString('base64url');
    await db.runTransaction(async (tx) => {
      tx.set(db.collection('enlaces').doc(doc.data.tokenAcceso), { activo: false, revocadoAt: ahora }, { merge: true });
      tx.set(db.collection('enlaces').doc(nuevo), { tipo: 'beneficiario', beneficiarioKey: 'titular', coleccion: C.CLI, allianceId: doc.data.allianceId, clienteId: doc.id, activo: true, creadoAt: ahora });
      tx.set(doc.ref, { tokenAcceso: nuevo }, { merge: true });
      auditar(tx, db, actor, { allianceId: doc.data.allianceId, accion: 'revocar_ficha', objetivo: `${C.CLI}/${doc.id}` }, ahora);
    });
    return ok({ token: nuevo });
  }


  // ================================================================ R221 · ETAPA H — sorteos de Publinexthn (solo sus clientes)
  // Boletos calculados desde los cobros CONFIRMADOS de la alianza (no se guardan aparte): un cobro = N boletos, sin duplicar.
  // Antes de publicar un sorteo ligado a compras, Sublicuentas revisa y aprueba las condiciones. El sorteo usa azar
  // criptográfico y deja huella (lista de boletos + número elegido) para auditarlo; no se repite.
  const reglasSorteo = M.reglasSorteo, boletosDe = M.boletosSorteo; // R221 · misma regla en la ficha pública (api/sorteos.js)
  const vistaSorteo = (id, s, bol, completo) => ({ id, codigo: s.codigo, titulo: s.titulo, descripcion: s.descripcion || '', condiciones: s.condiciones || '', premio: SST.premio(s.premio || {}), ...SST.estilo(s), fechaInicio: s.fechaInicio, fechaFin: s.fechaFin, editado: s.editado || null,
    reglas: { ...reglasSorteo(s.reglas), montoMinimo: L(reglasSorteo(s.reglas).montoMinimoCentavos) }, estado: s.estado, aprobacion: s.aprobacion || null, totalBoletos: bol.length, participantes: new Set(bol.map((x) => x.clienteId)).size,
    ganador: s.ganador ? (completo ? s.ganador : { nombre: String(s.ganador.clienteNombre || '').split(' ')[0], codigo: s.ganador.codigo }) : null, auditoria: completo && s.auditoria ? s.auditoria : null, anulado: s.anulado || null });

  if (accion === 'guardar_sorteo') { // Diana arma su sorteo (borrador hasta que Sublicuentas lo apruebe). R222 · Sublicuentas
    // también lo crea o lo edita: lo suyo queda aprobado de una vez y puede editar aun publicado (no después de sortear).
    const titulo = txt(b.titulo, 100); if (!titulo) return no(400, 'Escriba el título.');
    const condiciones = txt(b.condiciones, 2000); if (condiciones.length < 30) return no(400, 'Escriba las condiciones completas (quién participa, cómo se gana boletos, fechas, premio y cómo se entrega).');
    // R229 · premio de cualquier tipo (cuenta o perfil de cualquier plataforma, descuento %, descuento fijo, días extra, combo, personalizado)
    const premio = SST.premio(b.premio || {}); if (!premio.nombre) return no(400, 'Escriba el premio.');
    const tp = SST.TIPOS_PREMIO[premio.tipo]; if (tp.valor && !premio.valor) return no(400, `Escriba ${tp.valor.toLowerCase()} del premio.`);
    if (tp.usaPlataforma && premio.tipo !== 'dias_extra' && !premio.plataforma) return no(400, 'Escriba la plataforma o cuenta del premio.');
    let look = SST.estilo(b); // tema + emoji (si no vienen, se conservan los de antes)
    const fi = txt(b.fechaInicio, 10), ff = txt(b.fechaFin, 10);
    try { M.periodoCorte(fi); M.periodoCorte(ff); } catch (_) { return no(400, 'Fechas no válidas.'); }
    if (ff < fi) return no(400, 'La fecha final es anterior a la inicial.');
    let minimo = 0; try { minimo = b.montoMinimo ? centavos(b.montoMinimo, 'Monto mínimo') : 0; } catch (e) { return no(400, e.publico); }
    const datos = { allianceId: actor.allianceId, titulo, descripcion: txt(b.descripcion, 600), condiciones, premio, ...look, fechaInicio: fi, fechaFin: ff, reglas: reglasSorteo({ ...(b.reglas || {}), montoMinimoCentavos: minimo }), actualizadoAt: ahora };
    let ref, antes = null, deFondo = false;
    if (b.id) {
      const doc = await leerPropio(db, C.SOR, b.id, actor); if (!doc) return no(404, 'No existe.');
      if (['sorteado', 'anulado'].includes(doc.data.estado)) return no(409, 'Un sorteo realizado o anulado ya no se cambia.');
      ref = doc.ref; antes = doc.data;
      look = SST.estilo({ tema: b.tema != null ? b.tema : antes.tema, emoji: b.emoji != null ? b.emoji : antes.emoji }); Object.assign(datos, look);
      // R229 · Siempre editable. Título, descripción, tema y emoji se cambian sin más. Si cambian premio, condiciones,
      // reglas o fechas, lo de Diana vuelve a revisión de Sublicuentas. Con boletos ya emitidos no se cambian reglas ni el inicio.
      const pA = SST.premio(antes.premio || {});
      deFondo = condiciones !== String(antes.condiciones || '') || fi !== antes.fechaInicio || ff !== antes.fechaFin
        || JSON.stringify(datos.reglas) !== JSON.stringify(reglasSorteo(antes.reglas)) || ['tipo', 'valor', 'plataforma', 'nombre', 'descripcion'].some((k) => String(premio[k]) !== String(pA[k]));
      if (antes.estado === 'activo' && deFondo && antes.fechaFin < hoy) return no(409, 'Ese sorteo ya terminó: solo se cambian título, emoji, tema o descripción. Realícelo o anúlelo.');
      if (antes.estado === 'activo' && ff !== antes.fechaFin && ff < hoy) return no(400, 'La fecha final no puede quedar antes de hoy en un sorteo publicado.');
      if (antes.estado === 'activo' && (fi !== antes.fechaInicio || JSON.stringify(datos.reglas) !== JSON.stringify(reglasSorteo(antes.reglas)))) {
        const hay = boletosDe(antes, await leerCobros(actor.allianceId)).length;
        if (hay) return no(409, `Ya hay ${hay} boleto${hay === 1 ? '' : 's'}: para ser justos no se cambian las reglas ni la fecha de inicio. Puede cambiar lo demás.`);
      }
    } else ref = db.collection(C.SOR).doc();
    const alzRef = db.collection(C.ALZ).doc(actor.allianceId);
    const r = await db.runTransaction(async (tx) => {
      let codigo = antes && antes.codigo;
      if (!codigo) { const a = await tx.get(alzRef); const n = Number(((a.exists && a.data()) || {}).contadorSorteos || 0) + 1; codigo = `S${n}`; tx.set(alzRef, { contadorSorteos: n }, { merge: true }); }
      // Diana: lo nuevo o un cambio de fondo va a revisión; un cambio de forma (título, tema, emoji, descripción) deja el estado igual.
      // Sublicuentas: lo nuevo queda aprobado; si edita uno publicado, sigue publicado.
      const soloForma = !!antes && !deFondo;
      const estado = esAlianza ? (soloForma ? antes.estado : 'borrador') : (antes && antes.estado === 'activo' ? 'activo' : (antes && soloForma && antes.estado === 'borrador' ? 'borrador' : 'aprobado'));
      const aprobacion = esAlianza ? (soloForma ? antes.aprobacion || null : null) : (soloForma && antes.estado === 'borrador' ? null : { aprobado: true, nota: antes ? 'Editado por Sublicuentas' : 'Creado por Sublicuentas', por: actor.usuario, at: ahora });
      const d = { ...datos, codigo, estado, aprobacion, ...(antes ? { editado: { por: actor.tipo === 'alianza' ? 'Publinexthn' : 'Sublicuentas', at: ahora, deFondo } } : { creadoAt: ahora, creadoPorTipo: actor.tipo }) };
      tx.set(ref, d, { merge: true });
      auditar(tx, db, actor, { accion: 'guardar_sorteo', objetivo: `${C.SOR}/${ref.id}`, antes: antes ? { titulo: antes.titulo, estado: antes.estado, reglas: antes.reglas, fechaInicio: antes.fechaInicio, fechaFin: antes.fechaFin } : null, despues: { titulo, estado, reglas: datos.reglas, fechaInicio: fi, fechaFin: ff } }, ahora);
      if (esAlianza && soloForma) return { id: ref.id, codigo, estado, soloForma: true };
      if (!esAlianza) { avisar(tx, db, { para: 'alianza', allianceId: actor.allianceId, tipo: 'sorteo_revision', ref: ref.id, texto: `🎟️ Sublicuentas ${antes ? 'editó' : 'creó'} el sorteo «${titulo}» para Publinexthn (${dmy(fi)} – ${dmy(ff)}).${estado === 'activo' ? ' Ya está publicado.' : ' Está listo para publicar.'}` }, ahora); return { id: ref.id, codigo, estado }; }
      avisar(tx, db, { para: 'sublicuentas', allianceId: actor.allianceId, tipo: 'sorteo_revision', ref: ref.id, texto: `${look.emoji} Publinexthn pide revisar ${antes ? 'el cambio del' : 'el'} sorteo «${titulo}» (${dmy(fi)} – ${dmy(ff)})\nPremio: ${premio.nombre}${antes && antes.estado === 'activo' ? '\nEstaba publicado: queda oculto hasta que lo apruebe.' : ''}\nRevíselo en Finanzas › Alianzas › Sorteos antes de publicarlo.` }, ahora);
      return { id: ref.id, codigo, estado };
    });
    return ok(r);
  }

  if (accion === 'revisar_sorteo') { // Sublicuentas aprueba o rechaza las condiciones (revisión legal antes de sorteos ligados a compras)
    const bloqueo = soloSub(); if (bloqueo) return bloqueo;
    const doc = await leerPropio(db, C.SOR, b.id, actor); if (!doc) return no(404, 'No existe.');
    if (doc.data.estado !== 'borrador') return no(409, 'Ese sorteo no está esperando revisión.');
    const aprobar = b.aprobar === true, nota = txt(b.nota, 300); if (!aprobar && !nota) return no(400, 'Explique qué hay que corregir.');
    const estado = aprobar ? 'aprobado' : 'rechazado';
    await db.runTransaction(async (tx) => {
      tx.set(doc.ref, { estado, aprobacion: { aprobado: aprobar, nota, por: actor.usuario, at: ahora } }, { merge: true });
      auditar(tx, db, actor, { allianceId: doc.data.allianceId, accion: 'revisar_sorteo', objetivo: `${C.SOR}/${doc.id}`, antes: { estado: 'borrador' }, despues: { estado }, motivo: nota }, ahora);
      avisar(tx, db, { para: 'alianza', allianceId: doc.data.allianceId, tipo: 'sorteo_revision', ref: doc.id, texto: aprobar ? `✅ Sublicuentas aprobó su sorteo «${doc.data.titulo}». Ya puede publicarlo.` : `✏️ Su sorteo «${doc.data.titulo}» necesita cambios:\n${nota}` }, ahora);
    });
    return ok({ estado });
  }

  if (accion === 'publicar_sorteo') { // Diana o Sublicuentas: solo si está aprobado; desde aquí los clientes lo ven en su ficha
    const doc = await leerPropio(db, C.SOR, b.id, actor); if (!doc) return no(404, 'No existe.');
    if (doc.data.estado !== 'aprobado') return no(409, 'Primero Sublicuentas debe aprobar las condiciones.');
    await db.runTransaction(async (tx) => { tx.set(doc.ref, { estado: 'activo', publicadoAt: ahora }, { merge: true }); auditar(tx, db, actor, { accion: 'publicar_sorteo', objetivo: `${C.SOR}/${doc.id}` }, ahora); });
    return ok({ estado: 'activo' });
  }

  if (accion === 'listar_sorteos') {
    const allianceId = alianzaDe(); if (!ALZ.MARCAS[allianceId]) return no(400, 'Falta alianza.');
    const cobros = await leerCobros(allianceId);
    const xs = (await db.collection(C.SOR).where('allianceId', '==', allianceId).get()).docs.map((d) => ({ id: d.id, ...(d.data() || {}) })).filter((s) => s.allianceId === allianceId)
      .map((s) => ({ ...vistaSorteo(s.id, s, boletosDe(s, cobros), true), boletos: b.id === s.id ? boletosDe(s, cobros) : undefined }))
      .sort((a, c) => String(c.fechaInicio).localeCompare(String(a.fechaInicio)));
    return ok({ sorteos: xs });
  }

  if (accion === 'realizar_sorteo') { // Diana o Sublicuentas, después de la fecha final; azar criptográfico, una sola vez, con huella
    const doc = await leerPropio(db, C.SOR, b.id, actor); if (!doc) return no(404, 'No existe.');
    if (doc.data.estado !== 'activo') return no(409, doc.data.estado === 'sorteado' ? 'Ese sorteo ya se realizó.' : 'El sorteo no está publicado.');
    if (hoy <= doc.data.fechaFin) return no(409, `Se sortea después del ${dmy(doc.data.fechaFin)}.`);
    const bol = boletosDe(doc.data, await leerCobros(actor.allianceId));
    if (!bol.length) return no(409, 'No hay boletos: nadie cumplió las condiciones.');
    const crypto = require('crypto');
    const lista = bol.map((x) => x.codigo).sort();
    const huellaLista = crypto.createHash('sha256').update(lista.join('\n')).digest('hex');
    const azar = crypto.randomInt(0, lista.length);
    const elegido = bol.find((x) => x.codigo === lista[azar]);
    const r = await db.runTransaction(async (tx) => {
      const s = await tx.get(doc.ref); if (((s.data && s.data()) || {}).estado !== 'activo') return { error: 'Ese sorteo ya se realizó.' };
      const ganador = { clienteId: elegido.clienteId, clienteCodigo: elegido.clienteCodigo, clienteNombre: elegido.clienteNombre, codigo: elegido.codigo, cobroId: elegido.cobroId };
      const auditoria = { totalBoletos: lista.length, huellaLista, posicion: azar, metodo: 'crypto.randomInt sobre la lista ordenada', at: ahora, por: actor.usuario };
      tx.set(doc.ref, { estado: 'sorteado', ganador, auditoria }, { merge: true });
      auditar(tx, db, actor, { accion: 'realizar_sorteo', objetivo: `${C.SOR}/${doc.id}`, despues: { ganador: elegido.codigo, ...auditoria } }, ahora);
      avisar(tx, db, { para: esAlianza ? 'sublicuentas' : 'alianza', allianceId: actor.allianceId, tipo: 'sorteo_ganador', ref: doc.id, texto: `🏆 ${esAlianza ? 'Publinexthn' : 'Sublicuentas'} realizó el sorteo «${doc.data.titulo}»: ganó el boleto ${elegido.codigo} (${elegido.clienteCodigo}).` }, ahora);
      return { ganador, auditoria };
    });
    if (r.error) return no(409, r.error);
    return ok(r);
  }

  if (accion === 'anular_sorteo') { // nunca se borra: queda anulado con motivo
    const doc = await leerPropio(db, C.SOR, b.id, actor); if (!doc) return no(404, 'No existe.');
    if (esAlianza && doc.data.estado === 'sorteado') return no(409, 'Un sorteo realizado solo lo anula Sublicuentas.');
    if (doc.data.estado === 'anulado') return ok({ estado: 'anulado' });
    const motivo = txt(b.motivo, 300); if (!motivo) return no(400, 'Escriba el motivo.');
    await db.runTransaction(async (tx) => { tx.set(doc.ref, { estado: 'anulado', anulado: { motivo, por: actor.usuario, at: ahora } }, { merge: true }); auditar(tx, db, actor, { allianceId: doc.data.allianceId, accion: 'anular_sorteo', objetivo: `${C.SOR}/${doc.id}`, antes: { estado: doc.data.estado }, motivo }, ahora); });
    return ok({ estado: 'anulado' });
  }

  // ================================================================ R221 · ETAPA I — importar el Excel de Diana
  // Vista previa (no escribe) → confirmar (mismo cálculo en el servidor, idempotente por lote) → revertir (nunca borra:
  // los servicios del lote salen de la ficha y los clientes creados por el lote quedan inactivos, con motivo).
  // No se importan teléfonos, claves ni filas de ejemplo. Lo importado NO crea cobros ni entra a cortes: son servicios vigentes.
  const huellaImport = (k) => require('crypto').createHash('sha256').update(String(k)).digest('hex').slice(0, 32);
  const refCuenta = (c) => (!c ? '' : String(c).includes('@') ? 'correo registrado' : '••' + String(c).slice(-4)); // nunca el correo completo
  const filasOk = (f) => Array.isArray(f) && f.length <= 2001 && f.every((r) => Array.isArray(r) && r.length <= 40);
  const existentesImport = async (allianceId) => {
    const cl = (await db.collection(C.CLI).where('allianceId', '==', allianceId).get()).docs.map((d) => ({ id: d.id, ref: d.ref || db.collection(C.CLI).doc(d.id), ...(d.data() || {}) })).filter((c) => c.allianceId === allianceId);
    const h = new Set(cl.flatMap((c) => (c.servicios || []).map((s) => s.claveImport).filter(Boolean)));
    return { cl, claves: { has: (k) => h.has(huellaImport(k)) } }; // se guarda solo la huella (la clave lleva el correo de la cuenta)
  };
  // R223 · formato por plataforma (una hoja por cuenta). La vista previa NUNCA devuelve claves ni correos completos.
  const hojasOk = (h) => Array.isArray(h) && h.length >= 1 && h.length <= 40 && h.reduce((n, x) => n + ((x && Array.isArray(x.filas)) ? x.filas.length : 1e9), 0) <= 3000
    && h.every((x) => x && typeof x.nombre === 'string' && x.nombre.length <= 60 && x.filas.every((r) => Array.isArray(r) && r.length <= 40));
  const calcularPrevia = (aid, ex) => (b.hojas ? M.previaPlataformas(b.hojas, { allianceId: aid, existentes: ex.claves, hoy: M.hoyHN() }) : M.previaImportacion(b.filas, { allianceId: aid, existentes: ex.claves }));
  const entradaOk = () => (b.hojas ? hojasOk(b.hojas) : filasOk(b.filas));
  const resumenPrevia = (p) => ({ personas: p.personas.length, servicios: p.servicios.length, omitidas: p.omitidas || 0, errores: p.errores || 0, listo: !!p.listo, loteId: p.loteId || null,
    libres: (p.libres || []).length, conAcceso: p.servicios.filter((x) => x.correo || x.claveAcceso).length,
    cruzados: (p.cruzados || []).slice(0, 100).map((x) => ({ nombre: x.nombre, plataformas: x.plataformas })),
    avisos: (p.avisos || []).filter((x) => !/^Sin costo real/.test(x.texto)).slice(0, 300), /* el costo lo pone Sublicuentas: lo importado no se liquida */
    muestra: p.servicios.slice(0, 30).map((s) => ({ hoja: s.hoja || '', fila: s.fila, cliente: (p.personas.find((x) => x.clave === s.persona) || {}).nombre, servicio: s.servicio, precio: s.precioCentavos == null ? null : L(s.precioCentavos), vence: s.vence, dia: s.diaPago || null, cuenta: refCuenta(s.cuenta || s.correo), conClave: !!s.claveAcceso })) });
  const servicioImportado = (s, p, nombreCliente, ahora) => (s.claveAcceso !== undefined || s.correo !== undefined
    ? { compraId: `imp-${p.loteId}-${(s.hoja || '').replace(/[^A-Za-z0-9]/g, '').slice(0, 12)}-${s.fila}`, plataforma: s.plataforma || canonPlat(s.servicio) || s.servicio, plataformaNombre: s.servicio, fechaRenovacion: s.vence ? dmy(s.vence) : '', fechaInicio: s.inicio || '', diaPago: s.diaPago != null ? s.diaPago : (s.vence ? Number(String(s.vence).slice(8, 10)) : null), correo: s.correo || '', clave: s.claveAcceso || '', perfil: s.perfil || '', nombrePerfil: s.perfil || nombreCliente, pinPerfil: s.pin || '', dispositivo: s.dispositivo || '', cuentaRef: refCuenta(s.correo), diaPagoProveedor: s.diaPagoProveedor != null ? s.diaPagoProveedor : null, notas: s.notas || '', precioReferenciaCentavos: s.precioCentavos == null ? null : s.precioCentavos, loteId: p.loteId, claveImport: huellaImport(s.clave), importadoAt: ahora }
    : { compraId: `imp-${p.loteId}-${s.fila}`, plataforma: canonPlat(s.servicio) || s.servicio, plataformaNombre: s.servicio, fechaRenovacion: s.vence ? dmy(s.vence) : '', cuentaRef: refCuenta(s.cuenta), perfil: s.perfil || '', precioReferenciaCentavos: s.precioCentavos, loteId: p.loteId, claveImport: huellaImport(s.clave), importadoAt: ahora });

  if (accion === 'importar_previa') {
    const aid = alianzaDe(); if (!ALZ.MARCAS[aid]) return no(400, 'Falta alianza.'); // R223 · Diana o Sublicuentas (por ella)
    if (!entradaOk()) return no(400, 'Archivo no válido o muy grande (máximo 40 hojas y 3,000 filas).');
    const ex = await existentesImport(aid);
    return ok(resumenPrevia(calcularPrevia(aid, ex)));
  }

  if (accion === 'importar_confirmar') {
    const aid = alianzaDe(); if (!ALZ.MARCAS[aid]) return no(400, 'Falta alianza.'); // R223 · Diana o Sublicuentas (por ella)
    if (!entradaOk()) return no(400, 'Archivo no válido.');
    const ex = await existentesImport(aid);
    const p = calcularPrevia(aid, ex);
    const loteRef = db.collection(C.LOT).doc(`${aid}_${idSeguro(b.loteId) || 'x'}`);
    const previo = await loteRef.get();
    if (previo.exists) return ok({ duplicado: true, ...(previo.data() || {}).resumen });
    if (!p.listo) return no(409, `Corrija los errores antes de importar (${p.errores}).`);
    if (p.loteId !== b.loteId) return no(409, 'El archivo cambió desde la vista previa. Vuelva a revisarlo.');
    const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
    const porNombre = new Map(ex.cl.map((c) => [norm(c.nombre), c]));
    const alzRef = db.collection(C.ALZ).doc(aid);
    let creados = 0, reutilizados = 0, fichas = 0;
    const plan = p.personas.map((per) => ({ per, existente: porNombre.get(norm(per.nombre)) || null, servicios: p.servicios.filter((s) => s.persona === per.clave) }));
    for (let i = 0; i < plan.length; i += 150) { // por tandas (límite de escrituras por transacción)
      const tanda = plan.slice(i, i + 150);
      await db.runTransaction(async (tx) => {
        const a = await tx.get(alzRef); let n = Number(((a.exists && a.data()) || {}).contadorClientes || 0);
        const prefijo = (ALZ.MARCAS[aid] || {}).prefijo || 'ALZ';
        for (const x of tanda) {
          const svs = x.servicios.map((s) => servicioImportado(s, p, x.existente ? x.existente.nombre : x.per.nombre, ahora));
          // R223 · si trae acceso, el cliente queda con su ficha lista (mismo enlace que usa «Entregar servicio»).
          const conAcceso = svs.some((v) => v.correo || v.clave);
          const ref = x.existente ? x.existente.ref : db.collection(C.CLI).doc();
          let token = x.existente ? x.existente.tokenAcceso || '' : '';
          if (conAcceso && !token) { token = require('crypto').randomBytes(16).toString('base64url'); tx.set(db.collection('enlaces').doc(token), { tipo: 'beneficiario', beneficiarioKey: 'titular', coleccion: C.CLI, allianceId: aid, clienteId: ref.id, activo: true, creadoAt: ahora, creadoPorLote: p.loteId }); fichas++; }
          if (x.existente) { tx.set(ref, { servicios: [...(x.existente.servicios || []), ...svs], ...(token ? { tokenAcceso: token } : {}), estado: 'activo', actualizadoAt: ahora }, { merge: true }); reutilizados++; }
          else { n += 1; tx.set(ref, { codigo: `${prefijo}-${String(n).padStart(4, '0')}`, codigoAnterior: x.per.codigo || '', allianceId: aid, nombre: x.per.nombre, telefono: '', notas: '', estado: 'activo', servicios: svs, ...(token ? { tokenAcceso: token } : {}), creadoAt: ahora, creadoPor: actor.usuario, creadoPorLote: p.loteId }); creados++; }
        }
        tx.set(alzRef, { contadorClientes: n }, { merge: true });
      });
    }
    const resumen = { clientesNuevos: creados, clientesExistentes: reutilizados, servicios: p.servicios.length, omitidas: p.omitidas || 0, fichas, libres: (p.libres || []).length, cruzados: (p.cruzados || []).length }; // sin correos ni claves
    await db.runTransaction(async (tx) => { tx.set(loteRef, { allianceId: aid, loteId: p.loteId, estado: 'aplicado', resumen, creadoAt: ahora, creadoPor: actor.usuario }); auditar(tx, db, actor, { allianceId: aid, accion: 'importar_confirmar', objetivo: loteRef.path || `${C.LOT}/${loteRef.id}`, despues: resumen }, ahora); });
    return ok({ duplicado: false, loteId: p.loteId, ...resumen });
  }

  if (accion === 'listar_lotes') {
    const allianceId = alianzaDe(); if (!ALZ.MARCAS[allianceId]) return no(400, 'Falta alianza.');
    const xs = (await db.collection(C.LOT).where('allianceId', '==', allianceId).get()).docs.map((d) => d.data() || {}).filter((x) => x.allianceId === allianceId)
      .map((x) => ({ loteId: x.loteId, estado: x.estado, resumen: x.resumen, creadoAt: x.creadoAt, revertido: x.revertido || null })).sort((a, c) => String(c.creadoAt).localeCompare(String(a.creadoAt)));
    return ok({ lotes: xs });
  }

  if (accion === 'importar_revertir') {
    const aid = alianzaDe(); if (!ALZ.MARCAS[aid]) return no(400, 'Falta alianza.'); // R223 · Diana o Sublicuentas (por ella)
    const loteRef = db.collection(C.LOT).doc(`${aid}_${idSeguro(b.loteId) || 'x'}`); const ls = await loteRef.get();
    if (!ls.exists) return no(404, 'No existe.');
    if ((ls.data() || {}).estado === 'revertido') return ok({ duplicado: true });
    const motivo = txt(b.motivo, 200); if (!motivo) return no(400, 'Escriba el motivo.');
    const lote = (ls.data() || {}).loteId;
    const ex = await existentesImport(aid);
    const cobros = await leerCobros(aid);
    let quitados = 0, inactivos = 0;
    const tocar = ex.cl.filter((c) => (c.servicios || []).some((s) => s.loteId === lote));
    for (let i = 0; i < tocar.length; i += 150) {
      await db.runTransaction(async (tx) => {
        for (const c of tocar.slice(i, i + 150)) {
          const quedan = (c.servicios || []).filter((s) => s.loteId !== lote); quitados += (c.servicios || []).length - quedan.length;
          const sinUso = c.creadoPorLote === lote && !quedan.length && !cobros.some((x) => x.clienteId === c.id);
          tx.set(c.ref, { servicios: quedan, ...(sinUso ? { estado: 'inactivo', notas: `Importación revertida: ${motivo}`.slice(0, 500) } : {}), actualizadoAt: ahora }, { merge: true });
          if (sinUso) { inactivos++; if (c.tokenAcceso) tx.set(db.collection('enlaces').doc(c.tokenAcceso), { activo: false, desactivadoAt: ahora, motivo: 'importacion_revertida' }, { merge: true }); }
        }
      });
    }
    await db.runTransaction(async (tx) => { tx.set(loteRef, { estado: 'revertido', revertido: { motivo, por: actor.usuario, at: ahora, serviciosQuitados: quitados, clientesInactivos: inactivos } }, { merge: true });
      if ((ls.data() || {}).tipo === 'socia') tx.set(db.collection(C.ALZ).doc(aid), { sociaSync: { auto: false, pausadoAt: ahora, por: actor.usuario } }, { merge: true }); /* R229 · no se vuelve a pasar solo */ auditar(tx, db, actor, { allianceId: aid, accion: 'importar_revertir', objetivo: `${C.LOT}/${loteRef.id}`, motivo, despues: { serviciosQuitados: quitados, clientesInactivos: inactivos } }, ahora); });
    return ok({ serviciosQuitados: quitados, clientesInactivos: inactivos });
  }

  // ================================================================ R229 · traer a Publinexthn lo de Diana en Sublicuentas
  if (accion === 'traer_socia_previa' || accion === 'traer_socia_confirmar') {
    const bloqueo = soloSub(); if (bloqueo) return bloqueo;
    const aid = alianzaDe(); if (!SOCIAS_ALIANZA[aid]) return no(400, 'Falta alianza.');
    const p = await planSocia(db, aid);
    if (accion === 'traer_socia_previa') return ok(resumenSocia(p));
    if (!p.servicios && !p.actualizados) { await db.collection(C.ALZ).doc(aid).set({ sociaSync: { at: ahora, por: actor.usuario, auto: true } }, { merge: true }); return ok({ duplicado: true, clientesNuevos: 0, clientesExistentes: 0, servicios: 0, fichas: 0, actualizados: 0 }); }
    if (b.loteId !== p.loteId) return no(409, 'Hubo cambios desde la vista previa. Vuelva a revisarla.');
    return ok({ duplicado: false, loteId: p.loteId, ...(await aplicarSocia(db, aid, actor, ahora, p)) });
  }

  // ================================================================ R230 · ¿el usuario de la alianza puede entrar? (sin mostrar secretos)
  // Revisa ALIANZA_USERS_JSON: que se lea, que el rol sea de alianza, que la huella tenga el formato correcto y que el
  // nombre NO choque con un usuario de AUTH_USERS_JSON (si choca, el login usa ese otro usuario y la clave «no sirve»).
  if (accion === 'estado_usuario_alianza') {
    const bloqueo = soloSub(); if (bloqueo) return bloqueo;
    const aid = alianzaDe(); if (!ALZ.MARCAS[aid]) return no(400, 'Falta alianza.');
    let az = null, auth = {}; const crudo = String(process.env.ALIANZA_USERS_JSON || '').trim();
    try { auth = JSON.parse(process.env.AUTH_USERS_JSON || '{}') || {}; } catch (_) { auth = {}; }
    let variable = 'ok';
    if (!crudo) { variable = 'falta'; az = {}; } else { try { az = JSON.parse(crudo); } catch (_) { variable = 'mal_formada'; az = {}; } }
    const authMin = new Set(Object.keys(auth).map((k) => k.trim().toLowerCase()));
    const usuarios = Object.entries(az || {}).map(([u, r]) => {
      const rol = String((r || {}).role || ''), h = String((r || {}).passwordHash || '');
      const huellaOk = /^pbkdf2\$\d{4,7}\$[^$]+\$[0-9a-f]{64}$/.test(h);
      const choca = authMin.has(u.trim().toLowerCase());
      const alianzaDeRol = ALZ.esRolAlianza(rol) ? rol.replace(/^alianza_/, '') : '';
      return { usuario: u, origen: 'Vercel (ALIANZA_USERS_JSON)', minusculas: u === u.trim().toLowerCase(), rolOk: ALZ.esRolAlianza(rol), alianza: alianzaDeRol, huellaOk, chocaConAuth: choca,
        listo: ALZ.esRolAlianza(rol) && huellaOk && !choca && u === u.trim().toLowerCase() && alianzaDeRol === aid };
    });
    try { // R230 · los creados desde Sublichat (alianza_usuarios)
      const fs = await db.collection('alianza_usuarios').where('allianceId', '==', aid).get();
      for (const d of fs.docs) { const r = d.data() || {}; if (r.allianceId !== aid) continue; const huellaOk = /^pbkdf2\$\d{4,7}\$[^$]+\$[0-9a-f]{64}$/.test(String(r.passwordHash || '')), choca = authMin.has(d.id);
        usuarios.push({ usuario: d.id, origen: 'Sublichat', minusculas: true, rolOk: ALZ.esRolAlianza(r.role), alianza: aid, huellaOk, chocaConAuth: choca, activo: r.activo !== false, actualizadoAt: r.actualizadoAt || '', listo: ALZ.esRolAlianza(r.role) && huellaOk && !choca && r.activo !== false }); }
    } catch (_) {}
    const st = await db.collection(C.ALZ).doc(aid).get(); const pausada = !!((st.exists && st.data()) || {}).pausada;
    const listo = usuarios.find((x) => x.listo);
    return ok({ variable, usuarios, pausada, consejo: listo ? (pausada ? `El usuario «${listo.usuario}» está bien, pero la alianza está EN PAUSA: reanúdela para que pueda entrar.` : `Listo: Diana entra con el usuario «${listo.usuario}» y su clave.`) : (usuarios.length ? 'Ningún usuario está listo: revise la fila marcada o cree la clave aquí abajo.' : 'Aún no hay usuario para la alianza: créelo aquí abajo con el usuario «publinexthn».') });
  }

  // ================================================================ R230 · crear o cambiar el usuario de la alianza desde Sublichat
  // Sublicuentas escribe la clave en su propio panel; se guarda SOLO la huella (pbkdf2) en alianza_usuarios/{usuario}.
  // La clave nunca se guarda, nunca se devuelve y nunca va a la bitácora. Al cambiarla se cierran las sesiones abiertas
  // y se limpia el bloqueo por intentos fallidos de ese usuario.
  if (accion === 'fijar_clave_alianza') {
    const bloqueo = soloSub(); if (bloqueo) return bloqueo;
    const aid = alianzaDe(); if (!ALZ.MARCAS[aid]) return no(400, 'Falta alianza.');
    const usuario = String(b.usuario || aid).trim().toLowerCase();
    if (!/^[a-z0-9._-]{3,30}$/.test(usuario)) return no(400, 'Usuario no válido (minúsculas, sin espacios).');
    let auth = {}; try { auth = JSON.parse(process.env.AUTH_USERS_JSON || '{}') || {}; } catch (_) {}
    if (Object.keys(auth).some((k) => k.trim().toLowerCase() === usuario)) return no(409, `«${usuario}» ya es un usuario de Sublicuentas: use otro nombre (por ejemplo «${aid}»).`);
    const clave = String(b.clave == null ? '' : b.clave);
    if (clave.length < 10 || !/[A-Za-z]/.test(clave) || !/\d/.test(clave)) return no(400, 'La clave debe tener al menos 10 caracteres, con letras y números.');
    const crypto = require('crypto'), salt = crypto.randomBytes(16).toString('hex'), iter = 120000;
    const passwordHash = `pbkdf2$${iter}$${salt}$${crypto.pbkdf2Sync(clave, salt, iter, 32, 'sha256').toString('hex')}`;
    const ref = db.collection('alianza_usuarios').doc(usuario);
    const antes = await ref.get();
    if (antes.exists && ((antes.data() || {}).allianceId || aid) !== aid) return no(409, 'Ese usuario es de otra alianza.');
    await db.runTransaction(async (tx) => {
      tx.set(ref, { role: `alianza_${aid}`, allianceId: aid, passwordHash, activo: true, actualizadoAt: ahora, por: actor.usuario, ...(antes.exists ? {} : { creadoAt: ahora }) }, { merge: true });
      tx.set(db.collection('login_attempts').doc('sublichat_' + usuario), { fallos: 0, bloqueadoHasta: 0, limpiadoAt: ahora }, { merge: true });
      auditar(tx, db, actor, { allianceId: aid, accion: 'fijar_clave_alianza', objetivo: `alianza_usuarios/${usuario}`, despues: { usuario, nuevo: !antes.exists } }, ahora);
    });
    // Sesiones abiertas de ese usuario: se cierran (debe entrar con la clave nueva)
    let cerradas = 0;
    try { const ses = await db.collection(C.SES).where('allianceId', '==', aid).get(); for (const d of ses.docs) { const x = d.data() || {}; if (x.usuario === usuario && !x.revocada) { await db.collection(C.SES).doc(d.id).set({ revocada: true, revocadaAt: ahora, motivo: 'clave_cambiada' }, { merge: true }); cerradas++; } } } catch (_) {}
    return ok({ usuario, nuevo: !antes.exists, sesionesCerradas: cerradas });
  }

  // ================================================================ R222 · ETAPA J — interruptor de la alianza
  // Pausada: Diana no entra (ni Web, ni APK, ni bot); sus datos quedan intactos. Sirve para activar por pasos y como reversa rápida.
  if (accion === 'estado_alianza' || accion === 'pausar_alianza' || accion === 'reanudar_alianza') {
    const bloqueo = soloSub(); if (bloqueo) return bloqueo;
    const allianceId = alianzaDe(); if (!ALZ.MARCAS[allianceId]) return no(400, 'Falta alianza.');
    const ref = db.collection(C.ALZ).doc(allianceId);
    if (accion !== 'estado_alianza') {
      const pausada = accion === 'pausar_alianza', motivo = txt(b.motivo, 200);
      if (pausada && !motivo) return no(400, 'Escriba el motivo.');
      await db.runTransaction(async (tx) => { tx.set(ref, { pausada, pausa: pausada ? { motivo, por: actor.usuario, at: ahora } : null }, { merge: true }); auditar(tx, db, actor, { allianceId, accion, objetivo: `${C.ALZ}/${allianceId}`, motivo }, ahora); });
    }
    const sn = await ref.get(); const d = (sn.exists && sn.data()) || {};
    return ok({ pausada: !!d.pausada, pausa: d.pausa || null });
  }

  // ================================================================ R218 · Telegram de la alianza
  if (accion === 'telegram_estado') {
    const allianceId = alianzaDe(); if (!ALZ.MARCAS[allianceId]) return no(400, 'Falta alianza.');
    const xs = (await db.collection(C.TG).where('allianceId', '==', allianceId).get()).docs.map((d) => ({ id: d.id, ...(d.data() || {}) })).filter((x) => x.activo && x.allianceId === allianceId && (!esAlianza || x.usuario === actor.usuario));
    const cfg = await db.collection('sala_config').doc('telegram').get().catch(() => null);
    return ok({ vinculos: xs.map((x) => ({ id: x.id, usuario: x.usuario, nombre: x.nombreTelegram || '', desde: x.desde })), botUsername: (cfg && cfg.exists && (cfg.data() || {}).botUsername) || '' });
  }
  if (accion === 'telegram_token') { // Diana: enlace de un uso, 10 min, solo se guarda su huella
    const bloqueo = soloAlianza(); if (bloqueo) return bloqueo;
    const crypto = require('crypto');
    const token = crypto.randomBytes(18).toString('base64url');
    const hash = crypto.createHash('sha256').update(token).digest('hex');
    await db.collection(C.TGT).doc(hash).set({ allianceId: actor.allianceId, usuario: actor.usuario, venceAt: new Date(Date.parse(ahora) + 10 * 60 * 1000).toISOString(), usadoAt: null, creadoAt: ahora });
    const cfg = await db.collection('sala_config').doc('telegram').get().catch(() => null);
    const bot = (cfg && cfg.exists && (cfg.data() || {}).botUsername) || '';
    return ok({ start: `alz_${token}`, enlace: bot ? `https://t.me/${bot}?start=alz_${token}` : '', venceEnMin: 10 });
  }
  if (accion === 'desvincular_telegram') {
    const id = String(b.id || '').replace(/[^0-9]/g, '').slice(0, 20); if (!id) return no(400, 'Falta el vínculo.');
    const ref = db.collection(C.TG).doc(id); const sn = await ref.get();
    const v = sn.exists ? sn.data() || {} : null;
    if (!v || !v.activo || (esAlianza && (v.allianceId !== actor.allianceId || v.usuario !== actor.usuario))) return no(404, 'No existe.');
    await db.runTransaction(async (tx) => { tx.set(ref, { activo: false, desvinculadoAt: ahora, desvinculadoPor: actor.usuario }, { merge: true }); auditar(tx, db, actor, { allianceId: v.allianceId, accion: 'desvincular_telegram', objetivo: `${C.TG}/${id}` }, ahora); });
    return ok({ desvinculado: true });
  }

  return no(400, 'Acción desconocida.');
}

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'private, no-store, max-age=0');
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method === 'GET' && req.query && req.query.marca) return servirMarca(req, res); // R232 · logo y personaje propios (públicos: salen en la ficha)
  if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'Use POST.' });
  let db;
  try { db = getApp().firestore(); } catch (_) { return res.status(500).json({ ok: false, error: 'Servidor sin configurar.' }); }
  try {
    const quien = await resolverActor(db, req, { verifyIdToken: (t) => admin.auth().verifyIdToken(t) });
    if (!quien.ok) return res.status(quien.status).json({ ok: false, error: quien.error });
    return await handleAlianza(db, quien.actor, req.body || {}, res);
  } catch (e) {
    console.error('ALIANZA_ERROR', e && e.message || e);
    return res.status(500).json({ ok: false, error: 'No se pudo completar. Intente de nuevo.' });
  }
};
// R232 · Imagen de la marca de la alianza (logo o personaje) que Diana subió en «Mi negocio». Sin datos privados.
async function servirMarca(req, res) {
  const aid = idSeguro(req.query.marca), img = String(req.query.img || '');
  if (!ALZ.MARCAS[aid] || !['logo', 'personaje'].includes(img)) return res.status(404).end();
  let db; try { db = getApp().firestore(); } catch (_) { return res.status(500).end(); }
  const sn = await db.collection('alianza_marcas').doc(aid).get(); const d = (sn.exists && sn.data()) || {};
  const m = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/.exec(String(d[img] || ''));
  if (!m) return res.status(404).end();
  res.setHeader('Content-Type', m[1]); res.setHeader('Cache-Control', 'public, max-age=31536000, immutable'); res.setHeader('X-Content-Type-Options', 'nosniff');
  return res.status(200).end(Buffer.from(m[2], 'base64'));
}
module.exports.servirMarca = servirMarca;
module.exports.handleAlianza = handleAlianza;
module.exports.resolverActor = resolverActor;
module.exports._telefono = telefono;
