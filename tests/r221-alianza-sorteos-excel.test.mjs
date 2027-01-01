// R221 · ETAPA H (sorteos solo para clientes de Publinexthn) + ETAPA I (importar el Excel de Diana con vista previa y lote reversible). Datos ficticios.
import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
process.env.ALIANZA_INICIO_PUBLINEXTHN = process.env.ALIANZA_INICIO_PUBLINEXTHN || '2000-01-01'; // R228 · estas pruebas no dependen de la fecha real de inicio (01/12/2026)
const require = createRequire(import.meta.url);
const admin = require("firebase-admin");

function fakeDb() {
  const store = new Map(); let auto = 0;
  const cmp = (v) => (v && typeof v.toMillis === "function" ? v.toMillis() : v);
  const docRef = (col, id) => ({
    id,
    async get() { const d = store.get(`${col}/${id}`); return { id, exists: !!d, data: () => (d ? structuredClone(d) : undefined) }; },
    async set(data, opts) { const k = `${col}/${id}`; store.set(k, opts?.merge ? { ...(store.get(k) || {}), ...structuredClone(data) } : structuredClone(data)); },
    async delete() { store.delete(`${col}/${id}`); },
  });
  const query = (col, filters = [], lim = Infinity, order = null) => ({
    where(f, op, v) { return query(col, [...filters, [f, op, v]], lim, order); },
    limit(n) { return query(col, filters, n, order); },
    orderBy(f, dir) { return query(col, filters, lim, [f, dir]); },
    select() { return this; },
    async get() {
      let docs = [...store.entries()].filter(([k]) => k.startsWith(`${col}/`) && !k.slice(col.length + 1).includes("/")).map(([k, d]) => ({ id: k.slice(col.length + 1), ref: docRef(col, k.slice(col.length + 1)), data: () => structuredClone(d), _d: d }));
      for (const [f, op, v] of filters) docs = docs.filter((x) => (op === ">=" ? cmp(x._d[f]) >= cmp(v) : op === "<=" ? cmp(x._d[f]) <= cmp(v) : op === "==" ? x._d[f] === v : true));
      if (order) docs.sort((a, b) => String(a._d[order[0]]).localeCompare(String(b._d[order[0]])) * (order[1] === "desc" ? -1 : 1));
      docs = docs.slice(0, lim);
      return { docs, size: docs.length, empty: !docs.length, forEach: (fn) => docs.forEach(fn) };
    },
  });
  return {
    store,
    collection: (col) => ({ ...query(col), doc: (id) => docRef(col, id || `auto${++auto}`), add: async (d) => { const r = docRef(col, `auto${++auto}`); await r.set(d); return r; } }),
    async runTransaction(fn) { return fn({ get: (x) => x.get(), set: (ref, data, opts) => ref.set(data, opts), update: (ref, data) => ref.set(data, { merge: true }) }); },
  };
}

const db = fakeDb();
process.env.ALIANZA_SESSION_SECRET = "s".repeat(40);
const FB = { naara: { uid: "asesor-naara", usuario: "naara", role: "asesor" } };
Object.defineProperty(admin, "apps", { get: () => [1], configurable: true });
Object.defineProperty(admin, "app", { value: () => ({ firestore: () => db }), configurable: true, writable: true });
const fsReal = admin.firestore;
Object.defineProperty(admin, "firestore", { value: Object.assign(() => db, { Timestamp: fsReal.Timestamp, FieldValue: fsReal.FieldValue }), configurable: true, writable: true });
Object.defineProperty(admin, "auth", { value: () => ({ verifyIdToken: async (t) => { const u = String(t).startsWith("fb:") && FB[String(t).slice(3)]; if (!u) throw new Error("x"); return u; } }), configurable: true, writable: true });

const alianza = require("../api/alianza.js");
const ALZ = require("../api/_alianza-sesion.js");
const M = require("../api/_alianza-motor.js");
async function llamar(token, body) {
  let status = 200, out;
  const res = { setHeader() {}, status(s) { status = s; return this; }, json(x) { out = x; return this; }, end() { return this; } };
  await alianza({ method: "POST", headers: { authorization: "Bearer " + token }, body }, res);
  return { status, ...out };
}
const D = (await ALZ.crearSesion(db, { usuario: "diana", rol: "alianza_publinexthn" })).token;
const S = "fb:naara";
const diana = (b) => llamar(D, b), sub = (b) => llamar(S, { allianceId: "publinexthn", ...b });
const ventasAlianza = () => [...db.store.entries()].filter(([k, v]) => k.startsWith("finanzas_movimientos/") && v.subtipo === "alianza_corte");
const ingresos = () => [...db.store.entries()].filter(([k, v]) => k.startsWith("finanzas_movimientos/") && v.tipo === "ingreso");



const portal = require("../api/portal-cliente.js");
const { default: sorteos } = await import("../api/sorteos.js");
const hoy = M.hoyHN();
const dia = (n) => { const d = new Date(hoy + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
process.env.SORTEOS_ANIO_URL = dia(-10).slice(0, 4); // R292 · los sorteos de años anteriores no salen en la URL; estas fechas de prueba pueden cruzar de año
async function get(handler, query) { let status = 200, out; const res = { setHeader() {}, status(s) { status = s; return this; }, json(x) { out = x; return this; }, end() { return this; } }; await handler({ method: "GET", headers: {}, query, socket: {} }, res); return { status, ...out }; }
const COND = "Participan clientes de Publinexthn con cobros confirmados en las fechas. Un boleto por cobro. Se avisa al ganador por WhatsApp.";

let ana, beto, sid, tokAna;
test("sorteo: Diana lo arma, Sublicuentas revisa condiciones; sin aprobación no se publica", async () => {
  ana = (await diana({ accion: "crear_cliente", nombre: "Ana (prueba)", operationId: "op-h-ana01" })).clienteId;
  beto = (await diana({ accion: "crear_cliente", nombre: "Beto (prueba)", operationId: "op-h-bet01" })).clienteId;
  assert.equal((await diana({ accion: "guardar_sorteo", titulo: "Navidad", condiciones: "corto", premio: { nombre: "1 mes" }, fechaInicio: dia(-10), fechaFin: dia(-1) })).status, 400);
  const s = await diana({ accion: "guardar_sorteo", titulo: "Navidad (prueba)", condiciones: COND, premio: { nombre: "1 mes de Netflix" }, fechaInicio: dia(-10), fechaFin: dia(-1), reglas: { boletosPorCobro: 2, maxPorCliente: 3 } });
  sid = s.id; assert.equal(s.codigo, "S1");
  assert.equal((await diana({ accion: "publicar_sorteo", id: sid })).status, 409);
  assert.equal((await diana({ accion: "revisar_sorteo", id: sid, aprobar: true })).status, 403);
  assert.equal((await sub({ accion: "revisar_sorteo", id: sid, aprobar: false })).status, 400, "pedir cambios exige nota");
  assert.equal((await sub({ accion: "revisar_sorteo", id: sid, aprobar: true, nota: "Condiciones claras" })).estado, "aprobado");
  assert.equal((await diana({ accion: "publicar_sorteo", id: sid })).estado, "activo");
  assert.equal((await diana({ accion: "guardar_sorteo", id: sid, titulo: "x", condiciones: COND, premio: { nombre: "y" }, fechaInicio: dia(-10), fechaFin: dia(-1), reglas: { boletosPorCobro: 2, maxPorCliente: 3 } })).status, 409, "R229 · ya terminó: el fondo no se cambia");
  const forma = await diana({ accion: "guardar_sorteo", id: sid, titulo: "🎄 Navidad (prueba)", tema: "navidad", emoji: "🎄", condiciones: COND, premio: { nombre: "1 mes de Netflix" }, fechaInicio: dia(-10), fechaFin: dia(-1), reglas: { boletosPorCobro: 2, maxPorCliente: 3 } });
  assert.equal(forma.estado, "activo", "R229 · título, tema y emoji se cambian sin volver a revisión"); assert.equal(forma.soloForma, true);
});

test("boletos: salen de cobros confirmados, respetan reglas y tope; pendientes y anulados no cuentan", async () => {
  await diana({ accion: "registrar_cobro", clienteId: ana, plataforma: "Netflix", tipo: "nueva", precio: "150", fechaCobro: dia(-5), operationId: "op-h-c0001" });
  await diana({ accion: "registrar_cobro", clienteId: ana, plataforma: "Spotify", tipo: "renovacion", precio: "70", fechaCobro: dia(-4), operationId: "op-h-c0002" });
  await diana({ accion: "registrar_cobro", clienteId: beto, plataforma: "Netflix", tipo: "renovacion", precio: "150", fechaCobro: dia(-3), operationId: "op-h-c0003" });
  await diana({ accion: "registrar_cobro", clienteId: beto, plataforma: "Netflix", precio: "150", cobrado: false, operationId: "op-h-c0004" });
  await diana({ accion: "registrar_cobro", clienteId: beto, plataforma: "Disney+", precio: "120", fechaCobro: dia(-30), operationId: "op-h-c0005" }); // fuera de fechas
  const l = await diana({ accion: "listar_sorteos", id: sid });
  const s = l.sorteos[0]; assert.equal(s.totalBoletos, 5); assert.equal(s.participantes, 2); // Ana 2+2 → tope 3; Beto 2
  assert.equal(new Set(s.boletos.map((x) => x.codigo)).size, 5, "sin duplicados");
});

test("ficha pública: el cliente ve SUS boletos del sorteo de Publinexthn; Sublicuentas no aparece", async () => {
  await sub({ accion: "fijar_costo_plataforma", plataforma: "Netflix", costo: "75" });
  const ped = (await diana({ accion: "crear_pedido", clienteId: ana, plataforma: "Netflix", operationId: "op-h-ped01" })).pedidoId;
  tokAna = (await sub({ accion: "entregar_servicio", pedidoId: ped, correo: "c@prueba.test", clave: "ClaveFicticia9", dispositivo: "cel", vence: dia(30) })).token;
  const p = await get(portal, { token: tokAna }); assert.equal(p.secciones.sorteos, true);
  const r = await get(sorteos, { token: tokAna });
  assert.equal(r.habilitado, true); assert.equal(r.sorteos.length, 1);
  assert.equal(r.sorteos[0].categoria, "publinexthn"); assert.equal(r.sorteos[0].totalBoletos, 3); assert.match(r.sorteos[0].descripcion, /Condiciones:/);
});

test("realizar: una sola vez, después de la fecha, con huella; el ganador lo ve en su ficha", async () => {
  const r = await diana({ accion: "realizar_sorteo", id: sid });
  assert.equal(r.auditoria.totalBoletos, 5); assert.match(r.auditoria.huellaLista, /^[0-9a-f]{64}$/);
  assert.equal((await diana({ accion: "realizar_sorteo", id: sid })).status, 409);
  const pub = await get(sorteos, { token: tokAna });
  assert.equal(pub.sorteos[0].estado, "finalizado");
  assert.equal(pub.sorteos[0].ganadorActual, r.ganador.clienteId === ana);
  assert.equal((await diana({ accion: "anular_sorteo", id: sid, motivo: "x" })).status, 409, "realizado: solo Sublicuentas lo anula");
  const futuro = await diana({ accion: "guardar_sorteo", titulo: "Enero", condiciones: COND, premio: { nombre: "Spotify" }, fechaInicio: dia(1), fechaFin: dia(20) });
  await sub({ accion: "revisar_sorteo", id: futuro.id, aprobar: true }); await diana({ accion: "publicar_sorteo", id: futuro.id });
  assert.equal((await diana({ accion: "realizar_sorteo", id: futuro.id })).status, 409, "antes de la fecha final no");
});

const FILAS = [
  ["Codigo cliente", "Nombre cliente", "Servicio", "Precio venta HNL", "Correo cuenta administrada", "Perfil o cupo", "Fecha inicio AAAA-MM-DD", "Fecha vencimiento AAAA-MM-DD", "Teléfono", "Contraseña", "Observaciones"],
  ["PUB-0001 (EJEMPLO)", "Juan María", "Netflix", "150", "ej@correo.com", "Perfil 1", "2026-11-11", "2026-12-11", "+50499990000", "secreta", "Fila ilustrativa"],
  ["D-01", "Carla Ruiz (prueba)", "Netflix", "150", "cuenta1@prueba.test", "Perfil 2", "2026-11-20", dia(3), "+50488887777", "noimporta1", ""],
  ["D-01", "Carla Ruiz (prueba)", "Disney+", "120", "cuenta2@prueba.test", "Perfil 1", "2026-11-20", dia(20), "", "", ""],
  ["D-02", "Ana (prueba)", "Spotify", "70", "", "", "2026-11-01", dia(15), "", "", ""],
];
let lote;
test("importar: vista previa sin escribir; omite ejemplo, ignora teléfono, no muestra claves; una persona con 2 servicios", async () => {
  const antes = db.store.size;
  const p = await diana({ accion: "importar_previa", filas: FILAS });
  assert.equal(db.store.size, antes, "la vista previa no escribe nada");
  assert.equal(p.personas, 2); assert.equal(p.servicios, 3); assert.equal(p.omitidas, 1); assert.equal(p.listo, true);
  assert.ok(p.avisos.some((a) => /teléfono/.test(a.texto))); assert.doesNotMatch(JSON.stringify(p), /noimporta1|cuenta1@prueba\.test/, "R223 · la vista previa nunca trae claves ni correos");
  lote = p.loteId;
  assert.equal((await sub({ accion: "importar_previa", filas: FILAS })).servicios, 3, "R223 · Sublicuentas también puede subir el Excel de Diana (solo vista previa aquí)");
});

test("importar: confirma con el mismo cálculo del servidor, reutiliza clientes existentes, no duplica, sin teléfonos; la clave solo en la ficha", async () => {
  assert.equal((await diana({ accion: "importar_confirmar", filas: FILAS.slice(0, 4), loteId: lote })).status, 409, "archivo distinto al de la vista previa");
  const r = await diana({ accion: "importar_confirmar", filas: FILAS, loteId: lote });
  assert.equal(r.clientesNuevos, 1); assert.equal(r.clientesExistentes, 1); assert.equal(r.servicios, 3);
  assert.equal((await diana({ accion: "importar_confirmar", filas: FILAS, loteId: lote })).duplicado, true);
  const todo = JSON.stringify([...db.store.entries()].filter(([k]) => k.startsWith("alianza_clientes/")));
  assert.doesNotMatch(todo, /88887777/, "nunca teléfonos");
  const fuera = JSON.stringify([...db.store.entries()].filter(([k]) => /^(alianza_auditoria|alianza_lotes|alianza_avisos)\//.test(k)));
  assert.doesNotMatch(fuera, /noimporta1|cuenta1@prueba\.test/, "R223 · ni bitácora, ni lote, ni avisos llevan claves o correos");
  const carla = [...db.store.entries()].find(([k, v]) => k.startsWith("alianza_clientes/") && v.nombre === "Carla Ruiz (prueba)")[1];
  assert.equal(carla.servicios.length, 2); assert.equal(carla.codigoAnterior, "D-01");
  const nfx = carla.servicios.find((x) => x.plataformaNombre === "Netflix"); assert.equal(nfx.clave, "noimporta1", "R223 · la clave de la cuenta queda en su ficha"); assert.ok(carla.tokenAcceso, "con acceso, queda con ficha"); assert.match(carla.codigo, /^PUB-\d{4}$/);
  const t = await diana({ accion: "tablero" });
  assert.ok(t.vencenPronto.some((v) => v.nombre === "Carla Ruiz (prueba)" && v.plataforma === "Netflix"), "lo importado aparece en vencimientos");
  { const r = await diana({ accion: "importar_previa", filas: FILAS }); assert.equal(r.errores, 0, "R269 · volver a subir lo mismo: lo ya importado se omite (no bloquea)"); assert.equal(r.servicios, 0); assert.equal(r.listo, false); }
  assert.equal(t.periodos.hoy.cobrado, (await diana({ accion: "tablero" })).periodos.hoy.cobrado, "importar no crea cobros");
});

test("revertir: quita los servicios del lote y deja inactivos (nunca borra) a los clientes creados por él", async () => {
  assert.equal((await diana({ accion: "importar_revertir", loteId: lote })).status, 400, "exige motivo");
  const r = await diana({ accion: "importar_revertir", loteId: lote, motivo: "Archivo equivocado" });
  assert.equal(r.serviciosQuitados, 3); assert.equal(r.clientesInactivos, 1);
  const carla = [...db.store.entries()].find(([k, v]) => k.startsWith("alianza_clientes/") && v.nombre === "Carla Ruiz (prueba)")[1];
  assert.equal(carla.estado, "inactivo"); assert.equal(carla.servicios.length, 0);
  const anaDoc = db.store.get(`alianza_clientes/${ana}`); assert.equal(anaDoc.estado, "activo"); assert.ok(anaDoc.servicios.every((s) => s.loteId !== lote));
  assert.equal((await diana({ accion: "listar_lotes" })).lotes[0].estado, "revertido");
});
