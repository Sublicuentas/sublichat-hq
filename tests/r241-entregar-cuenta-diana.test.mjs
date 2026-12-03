// R241 · Sublicuentas entrega a Diana una cuenta de su inventario, directo a la ficha, SIN precio (datos ficticios).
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
db.store.set("inventario/dis1", { plataforma: "disneyp", correo: "disney1@ejemplo.test", clave: "ClaveDis1", capacidad: 5, ocupados: 2, disponibles: 3, clientes: [{ nombre: "A" }, { nombre: "B" }], estado: "activa" });
const cli = (await diana({ accion: "crear_cliente", nombre: "Karla (prueba)", operationId: "op-r241-cli1" })).clienteId;
const cobros = () => [...db.store.entries()].filter(([k]) => k.startsWith("alianza_cobros/"));

test("solo Sublicuentas ve el inventario y entrega cuentas", async () => {
  assert.equal((await diana({ accion: "inventario_libre", plataforma: "vipnetflix" })).status, 403);
  assert.equal((await diana({ accion: "entregar_cuenta", clienteId: cli, inventarioId: "vip1", vence: "2027-01-03", operationId: "op-r241-x1" })).status, 403);
});

test("lista cuentas con espacio, sin claves", async () => {
  const r = await sub({ accion: "inventario_libre", plataforma: "disneyp" });
  assert.equal(r.ok, true); assert.equal(r.cuentas.length, 1); assert.equal(r.cuentas[0].libres, 3);
  assert.doesNotMatch(JSON.stringify(r), /ClaveDis1/);
});

test("entrega: accesos a la ficha, fila en Bodega, sin precio ni cobro; no se repite", async () => {
  const antes = cobros().length;
  const r = await sub({ accion: "entregar_cuenta", clienteId: cli, inventarioId: "vip1", perfil: "Karla", pin: "1234", vence: "2027-03-03", operationId: "op-r241-ent1" });
  assert.equal(r.ok, true); assert.equal(r.plataforma, "Netflix VIP");
  const c = db.store.get(`alianza_clientes/${cli}`) || [...db.store.entries()].find(([k, v]) => v.nombre === "Karla (prueba)")[1];
  const sv = c.servicios.find((x) => x.inventarioId === "vip1");
  assert.equal(sv.correo, "vip1@ejemplo.test"); assert.equal(sv.clave, "ClaveVip1"); assert.equal(sv.pinPerfil, "1234");
  assert.equal(sv.fechaRenovacion, "03/03/2027"); assert.equal(sv.precioReferenciaCentavos, undefined);
  const inv = db.store.get("inventario/vip1");
  assert.equal(inv.clientes.length, 1); assert.equal(inv.ocupados, 1); assert.equal(inv.disponibles, 0); assert.equal(inv.estadoBodega, "asignado");
  assert.match(inv.clientes[0].nombre, /Karla \(prueba\) · Publinexthn/);
  assert.equal(cobros().length, antes, "no crea cobro ni venta");
  const otra = await sub({ accion: "entregar_cuenta", clienteId: cli, inventarioId: "vip1", vence: "2027-03-03", operationId: "op-r241-ent2" });
  assert.equal(otra.status, 409, "la cuenta VIP ya no tiene espacio");
  const rep = await sub({ accion: "entregar_cuenta", clienteId: cli, inventarioId: "vip1", vence: "2027-03-03", operationId: "op-r241-ent1" });
  assert.equal(rep.duplicado, true);
  const aud = JSON.stringify([...db.store.entries()].filter(([k]) => /audit|bitacora|avisos/.test(k)));
  assert.doesNotMatch(aud, /ClaveVip1|"1234"/);
});

test("lista de entregadas sin claves", async () => {
  const r = await sub({ accion: "cuentas_entregadas" });
  assert.equal(r.entregas.length, 1); assert.equal(r.entregas[0].vence, "2027-03-03");
  assert.doesNotMatch(JSON.stringify(r), /ClaveVip1|naara/);
});
