// R252 · Reparto de la ganancia por plataforma: Netflix VIP 100 % Diana (Sublicuentas solo el costo); lo demás 50/50 (datos ficticios).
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

db.store.set("inventario/vip1", { plataforma: "vipnetflix", correo: "vip1@ejemplo.test", clave: "ClaveVip1", capacidad: 1, ocupados: 0, disponibles: 1, clientes: [], estado: "activa" });
db.store.set("inventario/vip2", { plataforma: "vipnetflix", correo: "vip2@ejemplo.test", clave: "ClaveVip2", capacidad: 1, ocupados: 0, disponibles: 1, clientes: [], estado: "activa" });
db.store.set("inventario/dis1", { plataforma: "disneyp", correo: "disney1@ejemplo.test", clave: "ClaveDis1", capacidad: 5, ocupados: 2, disponibles: 3, clientes: [{ nombre: "A" }, { nombre: "B" }], estado: "activa" });
const cli = (await diana({ accion: "crear_cliente", nombre: "Karla (prueba)", operationId: "op-r252-cli1" })).clienteId;
await sub({ accion: "fijar_costo_plataforma", plataforma: "Netflix VIP", costo: "84" });
await sub({ accion: "fijar_costo_plataforma", plataforma: "Netflix", costo: "100" });
const hoy = M.hoyHN();
const vender = (plat, precio, op) => diana({ accion: "registrar_cobro", clienteId: cli, plataforma: plat, precio, banco: "Tigo Money", vence: "2027-06-01", cobrado: true, fechaCobro: hoy, operationId: op });

test("VIP: Diana se queda toda la ganancia (L66), Sublicuentas solo el costo (L84); Netflix normal 50/50", async () => {
  const a = await vender("Netflix VIP", "150", "op-r252-v1"); assert.equal(a.ok, true, JSON.stringify(a));
  const b = await vender("Netflix", "160", "op-r252-v2"); assert.equal(b.ok, true, JSON.stringify(b));
  const c = (await diana({ accion: "ver_corte" })).resumen;
  assert.ok(c, "hay resumen");
  // VIP: 150-84 = 66 todo Diana. Netflix: 160-100 = 60 → 30/30.
  assert.equal(c.parteDiana, "L96.00"); assert.equal(c.parteSublicuentas, "L30.00");
  assert.equal(c.costos, "L184.00"); assert.equal(c.aPagar, "L214.00");
});

test("Sublicuentas cambia el % de una plataforma (con bitácora); Diana no puede", async () => {
  assert.equal((await diana({ accion: "fijar_reparto", plataforma: "Netflix VIP", porcentajeDiana: "50" })).status, 403);
  assert.equal((await sub({ accion: "fijar_reparto", plataforma: "Netflix VIP", porcentajeDiana: "120" })).status, 400);
  const r = await sub({ accion: "fijar_reparto", plataforma: "Netflix VIP", porcentajeDiana: "80" });
  assert.equal(r.ok, true); assert.deepEqual(r.plataformas.find((x) => x.clave === "vipnetflix"), { clave: "vipnetflix", plataforma: "Netflix VIP", diana: 80, sublicuentas: 20 });
  const c = (await diana({ accion: "ver_corte" })).resumen;
  assert.equal(c.parteDiana, "L82.80"); assert.equal(c.parteSublicuentas, "L43.20");
  const t = await diana({ accion: "tablero" }); assert.equal(t.ok, true);
});
