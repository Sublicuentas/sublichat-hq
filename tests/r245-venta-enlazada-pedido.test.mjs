// R245 · Registrar venta enlazada al pedido / cuenta que entregó Sublicuentas; el corte toma el costo de ESA cuenta (datos ficticios).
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
      let docs = [...store.entries()].filter(([k]) => k.startsWith(`${col}/`) && !k.slice(col.length + 1).includes("/")).map(([k, d]) => ({ id: k.slice(col.length + 1), data: () => structuredClone(d), _d: d }));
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


db.store.set("inventario/vip9", { plataforma: "vipnetflix", correo: "vip9@ejemplo.test", clave: "ClaveVip9", capacidad: 1, ocupados: 0, disponibles: 1, clientes: [], estado: "activa" });
const cli = (await diana({ accion: "crear_cliente", nombre: "Ana Pérez (prueba)", operationId: "op-r245-cli1" })).clienteId;
const cob = (id) => db.store.get(`alianza_cobros/${id}`);

test("pedido entregado → aparece por vender → venta enlazada con costo de su cuenta → ya no aparece", async () => {
  await sub({ accion: "fijar_costo_cuenta", plataforma: "Netflix VIP", correo: "ped@ejemplo.test", costo: "72" });
  const ped = (await diana({ accion: "crear_pedido", clienteId: cli, plataforma: "Netflix VIP", tipo: "nueva", dispositivo: "TV", operationId: "op-r245-ped1" })).pedidoId;
  assert.equal((await sub({ accion: "entregar_servicio", pedidoId: ped, correo: "ped@ejemplo.test", clave: "X1", perfil: "Ana", pin: "1111", vence: "2027-01-03" })).ok, true);
  const pv = await diana({ accion: "por_vender" });
  const it = pv.items.find((x) => x.pedidoId === ped); assert.ok(it); assert.equal(it.dispositivo, "TV");
  const r = await diana({ accion: "registrar_cobro", clienteId: cli, plataforma: "Netflix VIP", tipo: "nueva", precio: "150", banco: "Tigo Money", vence: "2027-03-03", fechaCobro: new Date().toLocaleDateString("en-CA", { timeZone: "America/Tegucigalpa" }), pedidoId: ped, operationId: "op-r245-v1" });
  assert.equal(r.ok, true, JSON.stringify(r));
  const c = cob(r.cobroId); assert.equal(c.pedidoId, ped); assert.equal(c.costoCentavos, 7200); assert.equal(c.costoOrigen, "cuenta");
  assert.equal(db.store.get(`alianza_pedidos/${ped}`).cobroId, r.cobroId);
  assert.ok(!(await diana({ accion: "por_vender" })).items.some((x) => x.pedidoId === ped));
  const otra = await diana({ accion: "registrar_cobro", clienteId: cli, plataforma: "Netflix VIP", tipo: "nueva", precio: "150", pedidoId: ped, operationId: "op-r245-v2" });
  assert.equal(otra.status, 409, "no se vende dos veces el mismo pedido");
});

test("cuenta entregada a la ficha → venta enlazada; vence solo de ESA cuenta", async () => {
  await sub({ accion: "fijar_costo_cuenta", plataforma: "Netflix VIP", correo: "vip9@ejemplo.test", costo: "70" });
  const e = await sub({ accion: "entregar_cuenta", clienteId: cli, inventarioId: "vip9", perfil: "Ana 2", vence: "2027-01-03", operationId: "op-r245-ent1" });
  assert.equal(e.ok, true, JSON.stringify(e));
  const it = (await diana({ accion: "por_vender" })).items.find((x) => x.entregaCompraId);
  assert.ok(it);
  const r = await diana({ accion: "registrar_cobro", clienteId: cli, plataforma: "Netflix VIP", tipo: "nueva", precio: "140", banco: "BAC Credomatic", vence: "2027-06-03", fechaCobro: new Date().toLocaleDateString("en-CA", { timeZone: "America/Tegucigalpa" }), entregaCompraId: it.entregaCompraId, operationId: "op-r245-v3" });
  assert.equal(r.ok, true, JSON.stringify(r));
  const c = cob(r.cobroId); assert.equal(c.entregaCompraId, it.entregaCompraId); assert.equal(c.costoCentavos, 7000);
  const ficha = db.store.get(`alianza_clientes/${cli}`);
  const svE = ficha.servicios.find((x) => x.compraId === it.entregaCompraId), svP = ficha.servicios.find((x) => x.correo === "ped@ejemplo.test");
  assert.equal(svE.ventaId, r.cobroId); assert.equal(svE.fechaRenovacion, "03/06/2027"); assert.equal(svP.fechaRenovacion, "03/03/2027", "la otra cuenta no cambia");
  assert.ok(!(await diana({ accion: "por_vender" })).items.length);
});

test("portal: «Registrar venta» elige el pedido/cuenta entregada y manda el enlace; los meses cuentan desde hoy", async () => {
  const fs = await import("node:fs");
  const s = fs.readFileSync(new URL("../alianza-web.js", import.meta.url), "utf8");
  assert.match(s, /\$\('azNuevaVenta'\)\.addEventListener\('click', \(\) => formVenta\(\)\);/);
  assert.match(s, /pedidoId: enlace && enlace\.pedidoId \? enlace\.pedidoId : undefined, entregaCompraId: enlace && enlace\.entregaCompraId \? enlace\.entregaCompraId : undefined/);
  assert.match(s, /base = !enlace && x\.vence \? x\.vence : hoy;/); // R251 · renovación desde la fecha del cliente
  assert.match(s, /Por registrar la venta/);
});
