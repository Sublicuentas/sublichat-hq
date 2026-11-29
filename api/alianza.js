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

function getApp() {
  if (admin.apps.length) return admin.app();
  const projectId = process.env.FIREBASE_PROJECT_ID, clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
  const privateKey = String(process.env.FIREBASE_PRIVATE_KEY || '').replace(/\\n/g, '\n');
  if (!projectId || !clientEmail || !privateKey) throw new Error('Faltan credenciales Firebase.');
  return admin.initializeApp({ credential: admin.credential.cert({ projectId, clientEmail, privateKey }) });
}

const C = { CLI: 'alianza_clientes', OPS: 'alianza_operaciones', AUD: 'alianza_auditoria', ALZ: 'alianzas', SES: ALZ.COL, COB: 'alianza_cobros', COR: 'alianza_cortes' };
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
  const vistaCobro = (id, d) => ({ id, clienteId: d.clienteId, clienteCodigo: d.clienteCodigo || '', clienteNombre: d.clienteNombre || '', plataforma: d.plataforma, tipo: d.tipo || 'nueva', vence: d.vence || null, cuentaRef: d.cuentaRef || '',
    precio: L(d.ingresoCentavos), costo: L(d.costoCentavos), costoVerificado: !!d.costoVerificado, cobrado: !!d.cobroConfirmado, fechaCobro: d.fechaCobro || null, periodoId: d.periodoId || null, corteId: d.corteId || null });
  const leerCobros = async (allianceId) => (await db.collection(C.COB).where('allianceId', '==', allianceId).get()).docs.map((d) => ({ id: d.id, ...(d.data() || {}) })).filter((x) => x.allianceId === allianceId);
  const calcular = async (allianceId, periodoId) => {
    const cobros = (await leerCobros(allianceId)).filter((x) => x.periodoId === periodoId && !x.anulado);
    const movimientos = cobros.map((x) => ({ id: x.id, clienteId: x.clienteId, ingresoCentavos: x.ingresoCentavos, costoCentavos: x.costoCentavos == null ? null : x.costoCentavos, cobroConfirmado: !!x.cobroConfirmado, costoVerificado: !!x.costoVerificado, fechaCobro: x.fechaCobro || '' }));
    const yaLiquidados = new Set(cobros.filter((x) => x.corteId).map((x) => x.id));
    return { cobros, corte: M.calcularCorte({ periodoId, movimientos, yaLiquidados }) };
  };
  const vistaCorte = (k, cobros) => ({ periodo: k.periodo, ingresos: L(k.ingresosCentavos), costos: L(k.costosCentavos), utilidad: L(k.utilidadCentavos), parteDiana: L(k.dianaCentavos), parteSublicuentas: L(k.sublicuentasCentavos), aPagar: L(k.saldoCentavos), conPerdida: k.conPerdida,
    incluidos: k.incluidos.length, porVerificarCosto: k.bloqueados.length,
    rechazados: k.rechazados.map((r) => ({ ...r, cobro: vistaCobro(r.id, cobros.find((x) => x.id === r.id) || {}) })) });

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

  if (accion === 'registrar_cobro') { // Diana: venta o renovación de su cliente
    const bloqueo = soloAlianza(); if (bloqueo) return bloqueo;
    const operationId = idSeguro(b.operationId);
    if (!operationId || operationId.length < 8) return no(400, 'Falta operationId.');
    const cli = await leerPropio(db, C.CLI, b.clienteId, actor);
    if (!cli) return no(404, 'Cliente no existe.');
    const plataforma = txt(b.plataforma, 60); if (!claveP(plataforma)) return no(400, 'Escriba la plataforma.');
    let precio; try { precio = centavos(b.precio, 'Precio'); } catch (e) { return no(400, e.publico); }
    if (!(precio > 0)) return no(400, 'Escriba el precio.');
    const cobrado = b.cobrado !== false;
    const tipo = b.tipo === 'renovacion' ? 'renovacion' : 'nueva';
    const vence = b.vence ? txt(b.vence, 10) : null;
    if (vence) { try { M.periodoCorte(vence); } catch (_) { return no(400, 'Fecha de vencimiento no válida.'); } }
    const fecha = cobrado ? fechaOk(b.fechaCobro) : null;
    if (cobrado && !fecha) return no(400, 'Fecha de cobro no válida (no puede ser futura).');
    const opRef = db.collection(C.OPS).doc(`${actor.allianceId}_${operationId}`);
    const alzRef = db.collection(C.ALZ).doc(actor.allianceId);
    const r = await db.runTransaction(async (tx) => {
      const op = await tx.get(opRef); if (op.exists) return { duplicado: true, ...(op.data() || {}) };
      const alz = await tx.get(alzRef); const cst = ((((alz.exists && alz.data()) || {}).costos) || {})[claveP(plataforma)];
      const ref = db.collection(C.COB).doc();
      const datos = { allianceId: actor.allianceId, clienteId: cli.id, clienteCodigo: cli.data.codigo, clienteNombre: cli.data.nombre, plataforma, tipo, vence, cuentaRef: txt(b.cuentaRef, 120), ingresoCentavos: precio,
        costoCentavos: cst ? cst.costoCentavos : null, costoVerificado: !!cst, costoOrigen: cst ? 'tabla' : 'pendiente', cobroConfirmado: cobrado, fechaCobro: fecha, periodoId: fecha ? M.periodoCorte(fecha).id : null,
        corteId: null, creadoAt: ahora, creadoPor: actor.usuario };
      tx.set(ref, datos); tx.set(opRef, { cobroId: ref.id, accion: 'registrar_cobro', at: ahora });
      auditar(tx, db, actor, { accion: 'registrar_cobro', objetivo: `${C.COB}/${ref.id}`, antes: null, despues: datos, operationId }, ahora);
      return { duplicado: false, cobroId: ref.id };
    });
    return ok(r);
  }

  if (accion === 'confirmar_cobros') { // Diana: lote de cobros pendientes que ya entraron (doble clic no duplica)
    const bloqueo = soloAlianza(); if (bloqueo) return bloqueo;
    const ids = [...new Set((Array.isArray(b.ids) ? b.ids : []).map(idSeguro).filter(Boolean))].slice(0, 200);
    if (!ids.length) return no(400, 'Elija los cobros.');
    const fecha = fechaOk(b.fechaCobro); if (!fecha) return no(400, 'Fecha de cobro no válida (no puede ser futura).');
    const opRef = db.collection(C.OPS).doc(`${actor.allianceId}_lote_${M.claveLote('confirmar_cobros', ids, actor.allianceId)}`);
    const r = await db.runTransaction(async (tx) => {
      const op = await tx.get(opRef); if (op.exists) return { duplicado: true, confirmados: 0 };
      const snaps = await Promise.all(ids.map((id) => tx.get(db.collection(C.COB).doc(id))));
      const nuevos = [];
      snaps.forEach((sn, i) => { const d = sn.exists ? sn.data() : null; if (d && d.allianceId === actor.allianceId && !d.cobroConfirmado && !d.corteId) nuevos.push(ids[i]); });
      for (const id of nuevos) tx.set(db.collection(C.COB).doc(id), { cobroConfirmado: true, fechaCobro: fecha, periodoId: M.periodoCorte(fecha).id, confirmadoAt: ahora, confirmadoPor: actor.usuario }, { merge: true });
      tx.set(opRef, { accion: 'confirmar_cobros', ids: nuevos, at: ahora });
      auditar(tx, db, actor, { accion: 'confirmar_cobros', objetivo: C.COB, despues: { ids: nuevos, fechaCobro: fecha } }, ahora);
      return { duplicado: false, confirmados: nuevos.length, ignorados: ids.length - nuevos.length };
    });
    return ok(r);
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
    let cobros = await leerCobros(allianceId);
    if (b.periodoId) cobros = cobros.filter((x) => x.periodoId === txt(b.periodoId, 12));
    if (b.pendientes === true) cobros = cobros.filter((x) => !x.cobroConfirmado);
    if (b.clienteId) cobros = cobros.filter((x) => x.clienteId === idSeguro(b.clienteId));
    return ok({ cobros: cobros.map((x) => vistaCobro(x.id, x)).sort((a, c) => String(c.fechaCobro || '9').localeCompare(String(a.fechaCobro || '9'))) });
  }

  if (accion === 'ver_corte') { // vista en vivo del corte (o la instantánea si ya se cerró)
    const allianceId = alianzaDe(); if (!allianceId) return no(400, 'Falta alianza.');
    let per; try { per = b.periodoId ? M.periodoPorId(b.periodoId) : M.periodoCorte(hoy); } catch (_) { return no(400, 'Corte no válido.'); }
    const cerrado = await db.collection(C.COR).doc(`${allianceId}_${per.id}`).get();
    if (cerrado.exists) { const d = cerrado.data(); return ok({ estado: d.estado, cerradoAt: d.cerradoAt, resumen: d.resumen, instantanea: d.instantanea, integra: M.verificarInstantanea(d.instantanea), libro: d.libro || null }); }
    const { cobros, corte } = await calcular(allianceId, per.id);
    return ok({ estado: 'ABIERTO', sePuedeCerrar: hoy >= per.fin, resumen: vistaCorte(corte, cobros) });
  }

  if (accion === 'revisar_perdida') { // Sublicuentas autoriza cerrar un corte con utilidad negativa
    const bloqueo = soloSub(); if (bloqueo) return bloqueo;
    const allianceId = alianzaDe(); let per; try { per = M.periodoPorId(b.periodoId); } catch (_) { return no(400, 'Corte no válido.'); }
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
    let per; try { per = M.periodoPorId(b.periodoId); } catch (_) { return no(400, 'Corte no válido.'); }
    if (hoy < per.fin) return no(409, `Este corte se cierra el ${per.fin}.`);
    const allianceId = actor.allianceId, corteRef = db.collection(C.COR).doc(`${allianceId}_${per.id}`);
    const previo = await corteRef.get();
    if (previo.exists) { const p0 = previo.data() || {}; return ok({ duplicado: true, corteId: corteRef.id, aPagar: L(p0.aPagarCentavos), libro: p0.libro || null }); }
    const { cobros, corte } = await calcular(allianceId, per.id);
    if (corte.bloqueados.length) return res.status(409).json({ ok: false, error: `Hay ${corte.bloqueados.length} cobro(s) sin costo. Sublicuentas debe ponerles costo antes del cierre.`, resumen: vistaCorte(corte, cobros) });
    if (!corte.incluidos.length) return no(409, 'No hay cobros confirmados en este corte.');
    const alz = await db.collection(C.ALZ).doc(allianceId).get();
    const revision = ((((alz.exists && alz.data()) || {}).perdidasRevisadas) || {})[per.id];
    if (corte.conPerdida && !revision) return res.status(409).json({ ok: false, error: 'El corte sale con pérdida. Sublicuentas debe revisarlo antes del cierre.', resumen: vistaCorte(corte, cobros) });
    const inst = M.instantanea({ ...corte, perdidaRevisada: !!revision }, { aprobadoPor: actor.usuario, aprobadoAt: ahora });
    const r = await db.runTransaction(async (tx) => {
      const ya = await tx.get(corteRef); if (ya.exists) return { duplicado: true };
      const snaps = await Promise.all(corte.incluidos.map((id) => tx.get(db.collection(C.COB).doc(id))));
      if (snaps.some((sn) => !sn.exists || sn.data().corteId)) return { error: 'Algún cobro cambió mientras cerraba. Intente de nuevo.' };
      for (const id of corte.incluidos) tx.set(db.collection(C.COB).doc(id), { corteId: corteRef.id }, { merge: true });
      tx.set(corteRef, { allianceId, periodoId: per.id, estado: 'CERRADO', cerradoAt: ahora, cerradoPor: actor.usuario, resumen: vistaCorte(corte, cobros), instantanea: inst, aPagarCentavos: corte.saldoCentavos, libro: { estado: 'pendiente' } });
      auditar(tx, db, actor, { accion: 'cerrar_corte', objetivo: `${C.COR}/${corteRef.id}`, despues: { periodoId: per.id, aPagarCentavos: corte.saldoCentavos, huella: inst.huella } }, ahora);
      return { duplicado: false };
    });
    if (r.error) return no(409, r.error);
    const libro = await asentarEnLibro(db, corteRef, ahora);
    return ok({ ...r, corteId: corteRef.id, aPagar: L(corte.saldoCentavos), libro });
  }

  if (accion === 'reintentar_libro') { // Sublicuentas: si el libro falló al cerrar, se reintenta (no duplica)
    const bloqueo = soloSub(); if (bloqueo) return bloqueo;
    const allianceId = alianzaDe(); let per; try { per = M.periodoPorId(b.periodoId); } catch (_) { return no(400, 'Corte no válido.'); }
    const ref = db.collection(C.COR).doc(`${allianceId}_${per.id}`);
    if (!(await ref.get()).exists) return no(404, 'No existe.');
    return ok({ libro: await asentarEnLibro(db, ref, ahora) });
  }

  if (accion === 'reportar_pago') { // Diana avisa que pagó; el dinero lo registra Sublicuentas en Pendientes con el banco real
    const bloqueo = soloAlianza(); if (bloqueo) return bloqueo;
    let per; try { per = M.periodoPorId(b.periodoId); } catch (_) { return no(400, 'Corte no válido.'); }
    const ref = db.collection(C.COR).doc(`${actor.allianceId}_${per.id}`); const sn = await ref.get();
    if (!sn.exists) return no(404, 'Ese corte no está cerrado.');
    let monto; try { monto = centavos(b.monto, 'Monto'); } catch (e) { return no(400, e.publico); }
    const fecha = fechaOk(b.fecha); if (!fecha) return no(400, 'Fecha no válida.');
    const aviso = { montoCentavos: monto, fecha, referencia: txt(b.referencia, 80), por: actor.usuario, at: ahora };
    await db.runTransaction(async (tx) => {
      tx.set(ref, { pagosReportados: [...((sn.data() || {}).pagosReportados || []), aviso] }, { merge: true });
      auditar(tx, db, actor, { accion: 'reportar_pago', objetivo: `${C.COR}/${ref.id}`, despues: aviso }, ahora);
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
    const sumarDias = (ymd, n) => { const d = new Date(ymd + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
    const diaSemana = new Date(hoy + 'T12:00:00Z').getUTCDay(); // lunes = inicio de semana
    const quincena = M.periodoCorte(hoy);
    const rangos = { hoy: [hoy, hoy], semana: [sumarDias(hoy, -((diaSemana + 6) % 7)), hoy], quincena: [quincena.inicio, quincena.fin], mes: [hoy.slice(0, 7) + '-01', hoy], anio: [hoy.slice(0, 4) + '-01-01', hoy] };
    const partes = (x) => { if (x.costoCentavos == null || !x.costoVerificado) return null; const u = x.ingresoCentavos - x.costoCentavos; const r = M.repartir(u); return { u, d: r.dianaCentavos, s: r.sublicuentasCentavos, c: x.costoCentavos }; };
    const kpi = ([a, z]) => {
      const xs = cobrados.filter((x) => x.fechaCobro >= a && x.fechaCobro <= z);
      let cobrado = 0, ganancia = 0, cuota = 0, sinCosto = 0;
      for (const x of xs) { cobrado += x.ingresoCentavos; const p = partes(x); if (!p) { sinCosto++; continue; } ganancia += p.d; cuota += p.c + p.s; }
      return { ventas: xs.filter((x) => x.tipo !== 'renovacion').length, renovaciones: xs.filter((x) => x.tipo === 'renovacion').length, cobrado: L(cobrado), ganancia: L(ganancia), cuota: L(cuota), sinCosto, ticket: xs.length ? L(Math.round(cobrado / xs.length)) : L(0) };
    };
    const periodos = {}; for (const k of Object.keys(rangos)) periodos[k] = { desde: rangos[k][0], hasta: rangos[k][1], ...kpi(rangos[k]) };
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
    const limite = sumarDias(hoy, 7);
    // Último servicio por cliente+plataforma: vence pronto, o venció y no se renovó (en riesgo).
    const ultimo = new Map();
    for (const x of todos) { if (!x.vence) continue; const k = `${x.clienteId}|${claveP(x.plataforma)}`; const u = ultimo.get(k); if (!u || x.vence > u.vence) ultimo.set(k, x); }
    const venc = [...ultimo.values()].map((x) => ({ cobroId: x.id, clienteId: x.clienteId, codigo: x.clienteCodigo, nombre: x.clienteNombre, plataforma: x.plataforma, vence: x.vence, precio: L(x.ingresoCentavos) }));
    const ranking = [...porCli.values()].map((c) => ({ ...c, ingreso: L(c.ingreso), ganancia: L(c.ganancia), _i: c.ingreso, _g: c.ganancia }));
    const top = (k) => ranking.slice().sort((a, b2) => (b2[k] - a[k]) || String(a.codigo).localeCompare(String(b2.codigo))).slice(0, 10).map(({ _i, _g, ...r }) => r);
    const pend = todos.filter((x) => !x.cobroConfirmado);
    return ok({
      hoy, periodos,
      clientes: { total: cli.length, activos: cli.filter((c) => (c.estado || 'activo') === 'activo').length, conServicioVigente: vigente.size },
      pendientesCobro: { cantidad: pend.length, monto: L(pend.reduce((a, x) => a + x.ingresoCentavos, 0)) },
      vencenPronto: venc.filter((v) => v.vence >= hoy && v.vence <= limite).sort((a, b2) => a.vence.localeCompare(b2.vence)),
      enRiesgo: venc.filter((v) => v.vence < hoy && v.vence >= sumarDias(hoy, -30)).sort((a, b2) => b2.vence.localeCompare(a.vence)),
      mejores: { porIngreso: top('_i'), porGanancia: top('_g'), porFrecuencia: top('compras'), masAntiguos: ranking.slice().sort((a, b2) => String(a.primera).localeCompare(String(b2.primera))).slice(0, 10).map(({ _i, _g, ...r }) => r) },
      porPlataforma: [...porPlat.values()].sort((a, b2) => b2.ingreso - a.ingreso).map((q) => ({ ...q, ingreso: L(q.ingreso), costo: L(q.costo), utilidad: L(q.utilidad), diana: L(q.diana), sublicuentas: L(q.sublicuentas) })),
    });
  }

  if (accion === 'mi_negocio') {
    const allianceId = alianzaDe(); if (!ALZ.MARCAS[allianceId]) return no(400, 'Falta alianza.');
    const sn = await db.collection(C.ALZ).doc(allianceId).get(); const d = (sn.exists && sn.data()) || {};
    const costos = Object.values(d.costos || {}).map((c) => ({ plataforma: c.plataforma, costo: L(c.costoCentavos) })).sort((a, b2) => String(a.plataforma).localeCompare(String(b2.plataforma)));
    return ok({ marca: ALZ.MARCAS[allianceId].nombre, perfil: { lema: 'Tu pantalla, tu mundo', contacto: '', horario: '', correo: '', ...(d.perfil || {}) }, costos });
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
