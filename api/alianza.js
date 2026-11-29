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

function getApp() {
  if (admin.apps.length) return admin.app();
  const projectId = process.env.FIREBASE_PROJECT_ID, clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
  const privateKey = String(process.env.FIREBASE_PRIVATE_KEY || '').replace(/\\n/g, '\n');
  if (!projectId || !clientEmail || !privateKey) throw new Error('Faltan credenciales Firebase.');
  return admin.initializeApp({ credential: admin.credential.cert({ projectId, clientEmail, privateKey }) });
}

const C = { CLI: 'alianza_clientes', OPS: 'alianza_operaciones', AUD: 'alianza_auditoria', ALZ: 'alianzas', SES: ALZ.COL };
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
const vista = (id, d) => ({ id, codigo: d.codigo, allianceId: d.allianceId, nombre: d.nombre, telefono: d.telefono || '', notas: d.notas || '', estado: d.estado || 'activo', creadoAt: d.creadoAt, actualizadoAt: d.actualizadoAt || null });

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

// Documento visible para el actor, o null (no existe / de otra alianza: misma respuesta).
async function leerPropio(db, col, id, actor) {
  const sid = idSeguro(id);
  if (!sid) return null;
  const snap = await db.collection(col).doc(sid).get();
  if (!snap.exists) return null;
  const d = snap.data() || {};
  if (actor.tipo === 'alianza' && d.allianceId !== actor.allianceId) return null;
  return { id: sid, ref: db.collection(col).doc(sid), data: d };
}

function auditar(tx, db, actor, ev, ahora) {
  tx.set(db.collection(C.AUD).doc(), { allianceId: ev.allianceId || actor.allianceId, actorTipo: actor.tipo, actorUsuario: actor.usuario, sid: actor.sid || null, at: ahora, ...ev });
}

// ------------------------------------------------------------------ núcleo (sin red; las pruebas lo llaman directo)
async function handleAlianza(db, actor, b, res, { ahora = new Date().toISOString() } = {}) {
  const accion = txt(b.accion, 40);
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
    const bloqueo = soloAlianza(); if (bloqueo) return bloqueo;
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

  return no(400, 'Acción desconocida.');
}

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'private, no-store, max-age=0');
  if (req.method === 'OPTIONS') return res.status(200).end();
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
module.exports.handleAlianza = handleAlianza;
module.exports.resolverActor = resolverActor;
module.exports._telefono = telefono;
