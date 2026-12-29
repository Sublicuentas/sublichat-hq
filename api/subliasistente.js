// api/subliasistente.js · R288 — SubliAsistente 2.0 (banco de respuestas, favoritos, eventos, asesor IA y vínculo de la extensión).
// Una sola API para la web, la APK y la extensión de WhatsApp Web (guía p. 6). Todo se valida aquí: organización, usuario y rol.
// Nunca envía mensajes, no crea cobros ni renueva servicios. El asesor IA solo propone borradores (Asesor.md + contrato.json).
// Variables (Vercel): FIREBASE_PROJECT_ID, FIREBASE_CLIENT_EMAIL, FIREBASE_PRIVATE_KEY, GEMINI_API_KEY; opcional SA_GEMINI_MODEL.
'use strict';
const admin = require('firebase-admin');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const C = require('../subliasistente-core.js');

const TENANT = 'sublicuentas';
const COL = { PL: 'sa_plantillas', HIST: 'sa_plantillas_hist', FAV: 'sa_favoritos', EV: 'sa_eventos', IDEM: 'sa_idem', CFG: 'sa_config', USO: 'sa_uso', VIN: 'sa_vinculos', TOK: 'sa_tokens' };
const CFG_DEF = { ia: true, insercion: true, iaDiario: 300, iaUsuario: 60, timeoutMs: 8000, modelo: '' };
const SUPERVISORES = ['sublicuentas', 'naara', 'admin', 'relojes', 'libni', 'magdiel'];

let semillaCache = null;
const semilla = () => semillaCache || (semillaCache = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'lib', 'subliasistente', 'respuestas-v2.json'), 'utf8')));
let asesorMd = null;
const instruccion = () => asesorMd || (asesorMd = fs.readFileSync(path.join(__dirname, '..', 'lib', 'subliasistente', 'Asesor.md'), 'utf8').split('## Pruebas de aceptación')[0].trim());

function getApp() {
  if (admin.apps.length) return admin.app();
  const projectId = process.env.FIREBASE_PROJECT_ID, clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
  const privateKey = String(process.env.FIREBASE_PRIVATE_KEY || '').replace(/\\n/g, '\n');
  if (!projectId || !clientEmail || !privateKey) throw new Error('Faltan variables de Firebase.');
  return admin.initializeApp({ credential: admin.credential.cert({ projectId, clientEmail, privateKey }) });
}
const sha = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');
const txt = (v, n) => String(v == null ? '' : v).replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, n);
const hoyHN = (d = new Date()) => new Date(d.getTime() - 6 * 3600e3).toISOString().slice(0, 10);
const err = (status, error, extra) => Object.assign(new Error(error), { status, publico: error, extra });

function rolDe(user) {
  const u = String(user.usuario || '').toLowerCase(), r = String(user.role || '').toLowerCase();
  if (/alianza|socio|revendedor|cliente/.test(r)) return null; // socios y clientes no entran (separación guía p. 3)
  const sup = SUPERVISORES.includes(u) || ['admin', 'administrador', 'sublicuentas', 'owner', 'supervisor', 'finanzas', 'relojes', 'auditor'].includes(r);
  const adm = ['sublicuentas', 'naara', 'admin'].includes(u) || ['admin', 'administrador', 'sublicuentas', 'owner'].includes(r);
  return { usuario: u, rol: adm ? 'admin' : sup ? 'supervisor' : 'vendedor', esSup: sup || adm, esAdmin: adm };
}

async function identificar(db, req) {
  const a = String(req.headers.authorization || '');
  if (a.startsWith('Bearer ')) {
    const user = await admin.auth().verifyIdToken(a.slice(7).trim()).catch(() => null);
    if (!user || !user.usuario) throw err(401, 'Sesión inválida o vencida.');
    const r = rolDe(user); if (!r) throw err(403, 'SubliAsistente es solo para el equipo de Sublicuentas.');
    return { ...r, canal: 'web' };
  }
  const t = String(req.headers['x-sa-token'] || '');
  if (t && t.length >= 32) { // extensión de WhatsApp Web (token vinculado, revocable)
    const s = await db.collection(COL.TOK).doc(sha(t)).get();
    const d = s.exists ? s.data() || {} : null;
    if (!d || d.revocado || String(d.expira || '') < new Date().toISOString()) throw err(401, 'Vínculo vencido. Vuelva a vincular la extensión desde Sublichat.');
    return { usuario: d.usuario, rol: d.rol, esSup: d.rol !== 'vendedor', esAdmin: d.rol === 'admin', canal: 'extension' };
  }
  throw err(401, 'Sesión requerida.');
}

const cfgDe = async (db) => { const s = await db.collection(COL.CFG).doc('general').get(); return { ...CFG_DEF, ...((s.exists && s.data()) || {}) }; };
const vista = (d) => ({ id: d.id, cat: d.cat, cmd: d.cmd, title: d.title, keys: d.keys || '', texts: d.texts, alcance: d.alcance, estado: d.estado, revision: d.revision, autor: d.autor || '', updatedAt: d.updatedAt || '', motivo: d.motivo || '' });
function limpiarPlantilla(p, cats, nTonos) {
  const cat = Number(p && p.cat), cmd = C.norm(p && p.cmd).replace(/^\//, '').replace(/[^a-z0-9-]/g, '').slice(0, 40);
  const title = txt(p && p.title, 120), keys = txt(p && p.keys, 300);
  const texts = Array.from({ length: nTonos }, (_, i) => txt(p && p.texts && p.texts[i], 600));
  if (!Number.isInteger(cat) || !cats[cat]) throw err(400, 'Elija la categoría.');
  if (!cmd) throw err(400, 'Escriba el comando (letras y números).');
  if (!title) throw err(400, 'Escriba el título.');
  if (!texts.some(Boolean)) throw err(400, 'Escriba al menos un mensaje.');
  const base = texts.find(Boolean); for (let i = 0; i < texts.length; i++) if (!texts[i]) texts[i] = base;
  for (const t of texts) for (const k of C.pendientes(t)) if (!C.VARIABLES.includes(k)) throw err(400, `Variable desconocida {${k}}. Use: ${C.VARIABLES.map((v) => '{' + v + '}').join(' ')}`);
  return { cat, cmd, title, keys, texts };
}
async function leerTodas(db) { return (await db.collection(COL.PL).where('tenant', '==', TENANT).get()).docs.map((d) => ({ id: d.id, ...(d.data() || {}) })); }

// v1 → v2: categorías por nombre y tonos por etiqueta; lo que no corresponde queda para revisión (guía p. 5)
function aV2(j, base) {
  if (j && j.version === 2) return { banco: j, sinCorrespondencia: [] };
  const sin = [], cats = base.categorias, tonos = base.tonos;
  const rs = ((j && (j.respuestas || j.plantillas)) || []).map((r, i) => {
    const cat = typeof r.cat === 'number' ? r.cat : cats.findIndex((c) => C.norm(c) === C.norm(r.categoria || r.cat));
    const texts = tonos.map((t) => (r.tonos && (r.tonos[t] || r.tonos[C.norm(t)])) || (Array.isArray(r.texts) ? r.texts[tonos.indexOf(t)] : '') || '');
    if (cat < 0 || !texts.some(Boolean)) { sin.push(r.cmd || r.id || 'fila ' + (i + 1)); return null; }
    const b0 = texts.find(Boolean);
    return { id: r.id || 'sc-' + C.norm(r.cmd).replace(/[^a-z0-9-]/g, ''), cat, title: r.title || r.titulo || r.cmd, cmd: C.norm(r.cmd).replace(/^\//, ''), keys: r.keys || r.palabras || '', texts: texts.map((t) => t || b0) };
  }).filter(Boolean);
  return { banco: { version: 2, categorias: cats, tonos, respuestas: rs }, sinCorrespondencia: sin };
}

// ---------- Asesor IA ----------
async function llamarGemini({ modelo, sistema, usuario, timeoutMs }) {
  const key = String(process.env.GEMINI_API_KEY || '').trim(); if (!key) throw err(503, 'IA sin configurar.');
  const model = modelo || process.env.SA_GEMINI_MODEL || process.env.GEMINI_REWRITE_MODEL || 'gemini-3.1-flash-lite';
  const ctl = new AbortController(); const to = setTimeout(() => ctl.abort(), timeoutMs);
  const t0 = Date.now();
  try {
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
      method: 'POST', signal: ctl.signal, headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({ systemInstruction: { parts: [{ text: sistema }] }, contents: [{ role: 'user', parts: [{ text: usuario }] }],
        generationConfig: { temperature: 0.4, maxOutputTokens: 700, responseMimeType: 'application/json', thinkingConfig: /^gemini-3/.test(model) ? { thinkingLevel: 'low' } : { thinkingBudget: 0 } } })
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw err(502, 'El proveedor de IA no respondió bien.');
    const salida = (((j.candidates || [])[0] || {}).content || {}).parts || [];
    const texto = salida.map((p) => p.text || '').join('');
    return { texto, ms: Date.now() - t0, model, tokens: (j.usageMetadata || {}).totalTokenCount || 0 };
  } finally { clearTimeout(to); }
}

module.exports = async (req, res) => {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'private, no-store, max-age=0');
  const origen = String(req.headers.origin || '');
  if (origen.startsWith('chrome-extension://')) { res.setHeader('Access-Control-Allow-Origin', origen); res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-SA-Token'); res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS'); }
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'Método no permitido.' });
  try {
    getApp();
    const db = admin.firestore();
    const out = await manejar(db, req, req.body || {});
    return res.status(200).json({ ok: true, ...out });
  } catch (e) {
    if (!e.status) console.error('[subliasistente]', e && e.message);
    return res.status(e.status || 500).json({ ok: false, error: e.publico || 'No se pudo completar. Intente de nuevo.', ...(e.extra || {}) });
  }
};

async function manejar(db, req, b, reloj = () => new Date(), deps = {}) {
  const accion = String(b.accion || '');
  const ahora = reloj().toISOString();

  // Canje del código de vínculo de la extensión (no lleva sesión: el código de un solo uso es la prueba)
  if (accion === 'vincular_canjear') {
    const codigo = String(b.codigo || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (codigo.length !== 8) throw err(400, 'Escriba el código de 8 letras que le dio Sublichat.');
    const ref = db.collection(COL.VIN).doc(sha(codigo));
    const token = crypto.randomBytes(32).toString('base64url');
    const r = await db.runTransaction(async (tx) => {
      const s = await tx.get(ref); const d = s.exists ? s.data() || {} : null;
      if (!d || d.usado || String(d.expira) < ahora) return null;
      const exp = new Date(reloj().getTime() + 30 * 86400e3).toISOString();
      tx.set(ref, { usado: true, usadoAt: ahora }, { merge: true });
      tx.set(db.collection(COL.TOK).doc(sha(token)), { usuario: d.usuario, rol: d.rol, creado: ahora, expira: exp, revocado: false, canal: 'extension' });
      return { usuario: d.usuario, expira: exp };
    });
    if (!r) throw err(400, 'Código vencido o ya usado. Genere otro en Sublichat → SubliAsistente → Vincular extensión.');
    return { token, usuario: r.usuario, expira: r.expira };
  }

  const yo = deps.yo || await identificar(db, req);
  const cfg = await cfgDe(db);

  if (accion === 'estado') return { usuario: yo.usuario, rol: yo.rol, canal: yo.canal, config: { ia: !!cfg.ia, insercion: !!cfg.insercion, timeoutMs: cfg.timeoutMs } };

  if (accion === 'plantillas') {
    const desde = txt(b.desde, 40);
    const todas = await leerTodas(db);
    const favs = (await db.collection(COL.FAV).where('usuario', '==', yo.usuario).get()).docs.map((d) => (d.data() || {}).plantillaId).filter(Boolean);
    const base = semilla();
    if (!todas.length) { // aún sin importar: se usa la semilla v2 en solo lectura
      return { semilla: true, categorias: base.categorias, tonos: base.tonos, plantillas: base.respuestas.map((r) => ({ ...r, alcance: 'equipo', estado: 'publicado', revision: 0 })), retiradas: [], favoritos: favs, cursor: '' };
    }
    const visibles = todas.filter((d) => (d.estado === 'publicado' && d.alcance === 'equipo') || d.autor === yo.usuario || (yo.esSup && d.estado === 'revision'));
    const cambios = visibles.filter((d) => !desde || String(d.updatedAt) > desde && d.estado !== 'archivado');
    const retiradas = todas.filter((d) => d.estado === 'archivado' && (!desde || String(d.updatedAt) > desde)).map((d) => d.id);
    const cursor = todas.reduce((m, d) => (String(d.updatedAt) > m ? String(d.updatedAt) : m), '');
    return { semilla: false, categorias: base.categorias, tonos: base.tonos, plantillas: cambios.filter((d) => d.estado !== 'archivado').map(vista), retiradas, favoritos: favs, cursor, completo: !desde };
  }

  if (accion === 'importar') {
    if (!yo.esSup) throw err(403, 'Solo un supervisor importa el banco.');
    const base = semilla();
    const { banco, sinCorrespondencia } = aV2(b.banco || base, base);
    const v = C.validarBanco(banco); if (!v.ok) return { valido: false, errores: v.errores };
    const todas = await leerTodas(db), porId = new Map(todas.map((d) => [d.id, d])), cmdDe = new Map(todas.filter((d) => d.estado !== 'archivado').map((d) => [d.cmd, d.id]));
    const nuevos = [], iguales = [], cambiados = [], choques = [];
    for (const r of banco.respuestas) {
      const ya = porId.get(r.id);
      if (!ya) { if (cmdDe.has(r.cmd)) choques.push({ id: r.id, cmd: r.cmd, con: cmdDe.get(r.cmd) }); else nuevos.push(r); continue; }
      const igual = ya.title === r.title && ya.cmd === r.cmd && ya.cat === r.cat && JSON.stringify(ya.texts) === JSON.stringify(r.texts) && (ya.keys || '') === (r.keys || '');
      (igual ? iguales : cambiados).push(r);
    }
    const resumen = { total: banco.respuestas.length, textos: v.textos, nuevos: nuevos.length, iguales: iguales.length, cambiados: cambiados.map((r) => ({ id: r.id, cmd: r.cmd })), choques, sinCorrespondencia };
    if (b.modo !== 'confirmar') return { valido: true, simulacion: true, resumen };
    const reemplazar = new Set(Array.isArray(b.reemplazar) ? b.reemplazar.map(String) : []); // nunca se reemplaza en silencio
    let escritos = 0, lote = db.batch(), enLote = 0;
    const poner = async (ref, data) => { lote.set(ref, data, { merge: true }); if (++enLote >= 400) { await lote.commit(); lote = db.batch(); enLote = 0; } escritos++; };
    for (const r of nuevos) await poner(db.collection(COL.PL).doc(r.id), { id: r.id, tenant: TENANT, cat: r.cat, cmd: r.cmd, title: r.title, keys: r.keys || '', texts: r.texts, alcance: 'equipo', estado: 'publicado', revision: 1, autor: 'semilla-v2', motivo: 'Importación banco v2', creadoAt: ahora, updatedAt: ahora });
    for (const r of cambiados.filter((x) => reemplazar.has(x.id))) {
      const ya = porId.get(r.id);
      await poner(db.collection(COL.HIST).doc(`${r.id}_${ya.revision}`), { ...ya, guardadoAt: ahora });
      await poner(db.collection(COL.PL).doc(r.id), { cat: r.cat, cmd: r.cmd, title: r.title, keys: r.keys || '', texts: r.texts, revision: (ya.revision || 0) + 1, autor: yo.usuario, motivo: 'Importación (reemplazo aprobado)', updatedAt: ahora });
    }
    if (enLote) await lote.commit();
    await db.collection(COL.EV).add({ tenant: TENANT, usuario: yo.usuario, accion: 'importar', escritos, at: ahora, dia: hoyHN(reloj()) });
    return { valido: true, simulacion: false, resumen, escritos };
  }

  if (accion === 'crear') {
    const base = semilla(); const p = limpiarPlantilla(b.plantilla, base.categorias, base.tonos.length);
    const key = txt(b.idem, 80); if (key.length < 8) throw err(400, 'Falta clave de idempotencia.');
    const idemRef = db.collection(COL.IDEM).doc(`${yo.usuario}_${sha(key).slice(0, 24)}`);
    const id = 'u-' + sha(yo.usuario + key).slice(0, 16);
    const r = await db.runTransaction(async (tx) => {
      const ya = await tx.get(idemRef); if (ya.exists) return { duplicado: true, id: (ya.data() || {}).id };
      const choque = (await tx.get(db.collection(COL.PL).where('tenant', '==', TENANT).where('cmd', '==', p.cmd))).docs.some((d) => (d.data() || {}).estado !== 'archivado');
      if (choque) return { error: `Ya existe /${p.cmd}. Use otro comando.` };
      tx.set(db.collection(COL.PL).doc(id), { id, tenant: TENANT, ...p, alcance: 'privado', estado: 'borrador', revision: 1, autor: yo.usuario, motivo: txt(b.motivo, 200) || 'Nueva plantilla', creadoAt: ahora, updatedAt: ahora });
      tx.set(idemRef, { id, at: ahora });
      return { duplicado: false, id };
    });
    if (r.error) throw err(409, r.error);
    return r;
  }

  if (['editar', 'enviar_revision', 'publicar', 'archivar'].includes(accion)) {
    const id = txt(b.id, 80), ref = db.collection(COL.PL).doc(id), base = semilla();
    const cambios = accion === 'editar' ? limpiarPlantilla(b.cambios, base.categorias, base.tonos.length) : null;
    const r = await db.runTransaction(async (tx) => {
      const s = await tx.get(ref); if (!s.exists) return { status: 404, error: 'Esa plantilla no existe (importe primero el banco).' };
      const d = { id, ...(s.data() || {}) };
      if (Number(b.ifMatch) !== Number(d.revision)) return { status: 409, error: 'Alguien la cambió mientras usted editaba. Compare y vuelva a intentar.', actual: vista(d) };
      const propia = d.autor === yo.usuario && d.alcance === 'privado';
      if (accion === 'editar' && !propia && !yo.esSup) return { status: 403, error: 'Solo puede editar sus borradores. Proponga el cambio a un supervisor.' };
      if (accion === 'enviar_revision' && !propia) return { status: 403, error: 'Solo puede enviar sus borradores.' };
      if (accion === 'publicar' && !yo.esSup) return { status: 403, error: 'Solo un supervisor publica al equipo.' };
      if (accion === 'archivar' && !yo.esSup && !propia) return { status: 403, error: 'Solo un supervisor archiva plantillas del equipo.' };
      const motivo = txt(b.motivo, 200);
      if ((accion === 'editar' || accion === 'archivar') && d.alcance === 'equipo' && !motivo) return { status: 400, error: 'Escriba el motivo del cambio.' };
      tx.set(db.collection(COL.HIST).doc(`${id}_${d.revision}`), { ...d, guardadoAt: ahora });
      const upd = { revision: d.revision + 1, updatedAt: ahora, autorCambio: yo.usuario, motivo: motivo || d.motivo || '' };
      if (accion === 'editar') Object.assign(upd, cambios, d.alcance === 'equipo' ? {} : {});
      if (accion === 'enviar_revision') upd.estado = 'revision';
      if (accion === 'publicar') Object.assign(upd, { estado: 'publicado', alcance: 'equipo', publicadoPor: yo.usuario, publicadoAt: ahora });
      if (accion === 'archivar') Object.assign(upd, { estado: 'archivado', archivadoPor: yo.usuario });
      tx.set(ref, upd, { merge: true });
      return { plantilla: vista({ ...d, ...upd }) };
    });
    if (r.error) throw err(r.status, r.error, r.actual ? { actual: r.actual } : undefined);
    return r;
  }

  if (accion === 'historial') {
    const id = txt(b.id, 80);
    const hs = (await db.collection(COL.HIST).where('id', '==', id).get()).docs.map((d) => d.data() || {}).sort((a, c) => c.revision - a.revision).slice(0, 20);
    return { versiones: hs.map((h) => ({ revision: h.revision, title: h.title, texts: h.texts, motivo: h.motivo || '', autor: h.autorCambio || h.autor || '', updatedAt: h.updatedAt || '' })) };
  }

  if (accion === 'restaurar') {
    if (!yo.esSup) throw err(403, 'Solo un supervisor restaura versiones.');
    const id = txt(b.id, 80), rev = Number(b.revision), ref = db.collection(COL.PL).doc(id);
    const r = await db.runTransaction(async (tx) => {
      const [s, h] = await Promise.all([tx.get(ref), tx.get(db.collection(COL.HIST).doc(`${id}_${rev}`))]);
      if (!s.exists || !h.exists) return { status: 404, error: 'No existe esa versión.' };
      const d = { id, ...(s.data() || {}) }, v = h.data() || {};
      tx.set(db.collection(COL.HIST).doc(`${id}_${d.revision}`), { ...d, guardadoAt: ahora });
      const upd = { cat: v.cat, cmd: v.cmd, title: v.title, keys: v.keys || '', texts: v.texts, estado: v.estado === 'archivado' ? 'publicado' : v.estado, revision: d.revision + 1, updatedAt: ahora, autorCambio: yo.usuario, motivo: `Restaurada la versión ${rev}` };
      tx.set(ref, upd, { merge: true });
      return { plantilla: vista({ ...d, ...upd }) };
    });
    if (r.error) throw err(r.status, r.error);
    return r;
  }

  if (accion === 'favorito') { // PUT/DELETE repetibles
    const id = txt(b.id, 80); if (!id) throw err(400, 'Falta la plantilla.');
    const ref = db.collection(COL.FAV).doc(`${yo.usuario}__${id}`);
    if (b.marcar) await ref.set({ usuario: yo.usuario, plantillaId: id, at: ahora }); else await ref.delete().catch(() => {});
    return { id, marcado: !!b.marcar };
  }

  if (accion === 'evento') { // sin contenido de chats (guía p. 6)
    const tipos = ['copiar', 'insertar', 'sin_resultado', 'buscar', 'asesor', 'asesor_fallback', 'envio_confirmado'];
    const tipo = String(b.tipo || ''); if (!tipos.includes(tipo)) throw err(400, 'Evento no válido.');
    const eid = txt(b.eventoId, 80); if (eid.length < 8) throw err(400, 'Falta el ID del evento.');
    await db.collection(COL.EV).doc(`${yo.usuario}_${sha(eid).slice(0, 24)}`).set({ tenant: TENANT, usuario: yo.usuario, canal: yo.canal, tipo, plantillaId: txt(b.plantillaId, 80), cmd: txt(b.cmd, 40), ms: Math.max(0, Math.min(600000, Number(b.ms) || 0)), plataforma: txt(b.plataforma, 40), at: ahora, dia: hoyHN(reloj()) });
    return { registrado: true };
  }

  if (accion === 'metricas') {
    if (!yo.esSup) throw err(403, 'Solo supervisores ven las métricas del equipo.');
    const desde = txt(b.desde, 10) || hoyHN(new Date(reloj().getTime() - 30 * 86400e3)), hasta = txt(b.hasta, 10) || hoyHN(reloj());
    const evs = (await db.collection(COL.EV).where('tenant', '==', TENANT).get()).docs.map((d) => d.data() || {}).filter((e) => e.dia >= desde && e.dia <= hasta);
    const porCmd = {}, porVend = {}, ms = [];
    let sinResultado = 0, copias = 0, inserciones = 0, envios = 0, ia = 0, iaFallo = 0;
    for (const e of evs) {
      if (e.tipo === 'copiar') { copias++; if (e.ms) ms.push(e.ms); }
      if (e.tipo === 'insertar') inserciones++; if (e.tipo === 'envio_confirmado') envios++;
      if (e.tipo === 'sin_resultado') sinResultado++; if (e.tipo === 'asesor') ia++; if (e.tipo === 'asesor_fallback') iaFallo++;
      if (e.cmd && ['copiar', 'insertar'].includes(e.tipo)) porCmd[e.cmd] = (porCmd[e.cmd] || 0) + 1;
      if (['copiar', 'insertar'].includes(e.tipo)) porVend[e.usuario] = (porVend[e.usuario] || 0) + 1;
    }
    ms.sort((a, c) => a - c);
    return { desde, hasta, copias, inserciones, enviosConfirmados: envios, sinResultado, asesor: ia, asesorFallos: iaFallo, medianaBusquedaCopiaMs: ms.length ? ms[Math.floor(ms.length / 2)] : 0,
      topComandos: Object.entries(porCmd).sort((a, c) => c[1] - a[1]).slice(0, 15).map(([cmd, n]) => ({ cmd, n })), porVendedor: Object.entries(porVend).map(([usuario, n]) => ({ usuario, n })).sort((a, c) => c.n - a.n) };
  }

  if (accion === 'config_guardar') {
    if (!yo.esAdmin) throw err(403, 'Solo Sublicuentas cambia la configuración.');
    const c = {};
    if (typeof b.ia === 'boolean') c.ia = b.ia; if (typeof b.insercion === 'boolean') c.insercion = b.insercion;
    if (Number(b.iaDiario) >= 0) c.iaDiario = Math.min(5000, Math.floor(Number(b.iaDiario)));
    if (Number(b.iaUsuario) >= 0) c.iaUsuario = Math.min(1000, Math.floor(Number(b.iaUsuario)));
    if (Number(b.timeoutMs) >= 2000) c.timeoutMs = Math.min(20000, Math.floor(Number(b.timeoutMs)));
    await db.collection(COL.CFG).doc('general').set({ ...c, actualizadoPor: yo.usuario, actualizadoAt: ahora }, { merge: true });
    return { config: { ...cfg, ...c } };
  }

  if (accion === 'vincular_crear') {
    const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; let codigo = '';
    for (const x of crypto.randomBytes(8)) codigo += abc[x % abc.length];
    await db.collection(COL.VIN).doc(sha(codigo)).set({ usuario: yo.usuario, rol: yo.rol, expira: new Date(reloj().getTime() + 10 * 60e3).toISOString(), usado: false, creado: ahora });
    return { codigo, minutos: 10 };
  }
  if (accion === 'vincular_revocar') {
    const ts = (await db.collection(COL.TOK).where('usuario', '==', yo.usuario).get()).docs;
    await Promise.all(ts.map((d) => d.ref.set({ revocado: true, revocadoAt: ahora }, { merge: true })));
    return { revocados: ts.length };
  }

  if (accion === 'asesor') return asesor(db, yo, cfg, b, ahora, reloj, deps);

  throw err(400, 'Acción no válida.');
}

async function asesor(db, yo, cfg, b, ahora, reloj, deps = {}) {
  const modo = C.MODOS_ASESOR.includes(b.modo) ? b.modo : 'recomendar';
  const tono = C.TONOS_ASESOR.includes(b.tono) ? b.tono : 'amable';
  const dep = C.depurar(b.texto);
  if (!dep.texto.trim()) throw err(400, 'Pegue el texto del chat o su borrador.');
  // Plantillas de respaldo: las 3 más parecidas (si la IA falla, igual hay respuesta)
  const todas = await leerTodas(db);
  const lista = todas.length ? todas.filter((d) => d.estado === 'publicado' && d.alcance === 'equipo') : semilla().respuestas;
  const respaldo = C.buscar(lista, dep.texto).slice(0, 3).map((r) => ({ id: r.id, cmd: r.cmd, title: r.title, texto: r.texts[1] || r.texts[0] }));
  const fallback = (motivo) => ({ ia: false, motivo, respaldo, depurados: dep.quitados });
  if (!cfg.ia) return fallback('El asesor IA está apagado. Use estas plantillas.');
  // Hechos autorizados: solo de una ficha que el vendedor puede ver
  const hechos = [];
  if (b.clienteId) {
    const s = await db.collection('clientes').doc(String(b.clienteId).replace(/[/]/g, '')).get();
    const c = s.exists ? s.data() || {} : null;
    if (!c) throw err(404, 'No encontré ese cliente.');
    const vend = C.norm(c.vendedor || c.vendedorNombre || '');
    if (!yo.esSup && vend && vend !== yo.usuario) throw err(403, 'Ese cliente no es de su cartera.');
    hechos.push({ id: 'h-nombre', dato: 'Nombre del cliente: ' + String(c.nombre || '').split(' ')[0] });
    const svs = Array.isArray(c.servicios) ? c.servicios : [];
    const sv = Number.isInteger(b.servicioIdx) ? svs[b.servicioIdx] : svs[0];
    if (sv) {
      hechos.push({ id: 'h-plataforma', dato: 'Servicio: ' + (sv.plataformaNombre || sv.plataforma || '') });
      if (sv.fechaRenovacion) hechos.push({ id: 'h-vence', dato: 'Vence: ' + sv.fechaRenovacion });
    }
  }
  // Presupuesto diario (equipo y usuario)
  const dia = hoyHN(reloj()), usoRef = db.collection(COL.USO).doc(dia);
  const permiso = await db.runTransaction(async (tx) => {
    const s = await tx.get(usoRef); const u = (s.exists && s.data()) || {}; const pu = (u.porUsuario || {})[yo.usuario] || 0;
    if ((u.total || 0) >= cfg.iaDiario) return 'Se llegó al límite diario del equipo.';
    if (pu >= cfg.iaUsuario) return 'Llegó a su límite diario del asesor.';
    tx.set(usoRef, { total: (u.total || 0) + 1, porUsuario: { ...(u.porUsuario || {}), [yo.usuario]: pu + 1 } }, { merge: true });
    return '';
  });
  if (permiso) return fallback(permiso + ' Use estas plantillas.');
  const usuario = JSON.stringify({ modo, tono, hechos, texto_del_chat_o_borrador: dep.texto, plantillas_sugeridas: respaldo.map((r) => ({ id: r.id, texto: r.texto })) });
  let r;
  try { r = await (deps.ia || llamarGemini)({ modelo: cfg.modelo, sistema: instruccion() + '\n\nEsquema JSON obligatorio: ' + JSON.stringify(require('../lib/subliasistente/contrato.json')), usuario, timeoutMs: cfg.timeoutMs }); }
  catch (e) {
    await db.collection(COL.EV).add({ tenant: TENANT, usuario: yo.usuario, tipo: 'asesor_fallback', motivo: e.name === 'AbortError' ? 'tiempo' : 'proveedor', at: ahora, dia });
    return fallback(e.name === 'AbortError' ? 'La IA tardó demasiado. Use estas plantillas.' : 'La IA no está disponible. Use estas plantillas.');
  }
  let o = null; try { o = JSON.parse(String(r.texto).replace(/^```(?:json)?|```$/g, '').trim()); } catch (_) {}
  const malo = C.validarContrato(o);
  if (malo || !C.respuestaSegura(o.respuesta)) {
    await db.collection(COL.EV).add({ tenant: TENANT, usuario: yo.usuario, tipo: 'asesor_fallback', motivo: malo ? 'contrato' : 'insegura', ms: r.ms, at: ahora, dia });
    return fallback('La IA dio una respuesta que no se puede usar. Use estas plantillas.');
  }
  o.fuentes = o.fuentes.filter((f) => hechos.some((h) => h.id === f) || respaldo.some((p) => p.id === f));
  await db.collection(COL.EV).add({ tenant: TENANT, usuario: yo.usuario, tipo: 'asesor', modo, ms: r.ms, tokens: r.tokens, modelo: r.model, at: ahora, dia }); // latencia y consumo, sin contenido
  return { ia: true, resultado: o, respaldo, depurados: dep.quitados, ms: r.ms };
}

module.exports._interno = { manejar, identificar, rolDe, aV2, limpiarPlantilla, COL, set semilla(v) { semillaCache = v; } };
