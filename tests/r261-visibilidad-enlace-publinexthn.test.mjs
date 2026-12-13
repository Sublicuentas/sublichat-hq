// R261 · Qué ve el cliente de Publinexthn en su enlace: Diana y Sublicuentas lo eligen por servicio (datos ficticios).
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
const A = (await diana({ accion: "crear_cliente", nombre: "Barinia Pineda", operationId: "op-r257-a" })).clienteId;
const B = (await diana({ accion: "crear_cliente", nombre: "Karla Mejía", operationId: "op-r257-b" })).clienteId;
await sub({ accion: "entregar_cuenta", clienteId: A, inventarioId: "vip1", perfil: "Barinia", pin: "1234", vence: "2026-12-30", operationId: "op-r257-e1" });
await sub({ accion: "entregar_cuenta", clienteId: A, inventarioId: "dis1", perfil: "Bari", vence: "2026-12-30", operationId: "op-r257-e2" });
await sub({ accion: "fijar_costo_cuenta", plataforma: "Netflix VIP", correo: "vip1@ejemplo.test", costo: "76" });
const svs = async (id) => (await diana({ accion: "servicios_cliente", id })).servicios;
const cli = (id) => db.store.get(`alianza_clientes/${id}`);

test("por defecto «según la plataforma»; Diana elige Correo y clave", async () => {
  const v = (await svs(A)).find((x) => x.esVip);
  assert.deepEqual(v.visibilidad, { modo: "plataforma" });
  const r = await diana({ accion: "editar_servicio", clienteId: A, idx: v.idx, huella: v.huella, visibilidad: { modo: "correo_clave" }, operationId: "op-r261-d1" });
  assert.equal(r.ok, true, JSON.stringify(r)); assert.deepEqual(r.cambios, ["lo que ve el cliente"]);
  assert.deepEqual(cli(A).servicios[v.idx].visibilidadUrl, { modo: "correo_clave" });
});

test("Sublicuentas elige personalizado (solo PIN y correo) en la de Disney; Diana no puede usar esa acción", async () => {
  const d = (await svs(A)).find((x) => !x.esVip);
  assert.equal((await diana({ accion: "visibilidad_servicio", clienteId: A, idx: d.idx, huella: d.huella, visibilidad: { modo: "todos" } })).status, 403);
  const r = await sub({ accion: "visibilidad_servicio", clienteId: A, idx: d.idx, huella: d.huella, visibilidad: { modo: "personalizado", correo: true, clave: false, pin: true } });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.deepEqual(cli(A).servicios[d.idx].visibilidadUrl, { modo: "personalizado", correo: true, clave: false, pin: true });
  const lista = (await sub({ accion: "cuentas_entregadas" })).entregas.find((x) => x.clienteId === A && x.idx === d.idx);
  assert.deepEqual(lista.visibilidad, { modo: "personalizado", correo: true, clave: false, pin: true });
  assert.equal((await sub({ accion: "visibilidad_servicio", clienteId: A, idx: d.idx, huella: d.huella, visibilidad: { modo: "raro" } })).status, 400);
});

test("el enlace del cliente usa esa elección (mismo código que las fichas de Sublicuentas) y el PIN VIP la respeta", async () => {
  const fs = await import("node:fs");
  const a = fs.readFileSync(new URL("../api/acceso.js", import.meta.url), "utf8");
  assert.match(a, /visibilidadUrl:p\.visibilidadUrl!=null\?p\.visibilidadUrl:\(servicio\.visibilidadUrl\|\|\{modo:"plataforma"\}\)/);
  assert.match(a, /&& campos\.modo !== "pendiente" && visP;/);
  const w = fs.readFileSync(new URL("../alianza-web.js", import.meta.url), "utf8"); assert.match(w, /Qué ve el cliente en su enlace/); assert.match(w, /visibilidad: visLeer\(card\)/);
  const s = fs.readFileSync(new URL("../alianzas-web.js", import.meta.url), "utf8"); assert.match(s, /visibilidad_servicio/); assert.match(s, /Guardar qué ve/);
});
