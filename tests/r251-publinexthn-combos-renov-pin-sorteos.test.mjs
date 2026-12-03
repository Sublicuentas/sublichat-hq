// R251 · Publinexthn: borrar combos, renovación desde la fecha del cliente, PIN en Disney/HBO/Prime/Crunchyroll y Sorteos siempre en la ficha (datos ficticios).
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
const fs = await import("node:fs");
const leer = (f) => fs.readFileSync(new URL("../" + f, import.meta.url), "utf8");
const cli = (await diana({ accion: "crear_cliente", nombre: "Karla (prueba)", operationId: "op-r251-cli1" })).clienteId;

test("borrar combo: sin ventas se borra; con ventas queda oculto y la venta no cambia; solo Diana", async () => {
  const a = await diana({ accion: "guardar_combo", nombre: "Combo A", items: ["Disney+", "HBO Max"], precio: "250" });
  const b = await diana({ accion: "guardar_combo", nombre: "Combo B", items: ["Disney+", "Prime Video"], precio: "240" });
  assert.equal(a.ok, true, JSON.stringify(a));
  const v = await diana({ accion: "registrar_cobro", clienteId: cli, comboId: b.id, precio: "240", banco: "Tigo Money", vence: "2027-01-03", cobrado: true, fechaCobro: "2026-12-03", operationId: "op-r251-v1" });
  assert.equal(v.ok, true, JSON.stringify(v));
  assert.equal((await sub({ accion: "borrar_combo", id: a.id })).status, 403);
  const ra = await diana({ accion: "borrar_combo", id: a.id }); assert.equal(ra.ok, true); assert.equal(ra.conVentas, false);
  assert.equal(db.store.has(`alianza_combos/${a.id}`), false);
  const rb = await diana({ accion: "borrar_combo", id: b.id }); assert.equal(rb.ok, true); assert.equal(rb.conVentas, true);
  assert.equal(db.store.get(`alianza_combos/${b.id}`).borrado, true);
  const l = await diana({ accion: "listar_combos", todos: true }); assert.equal(l.combos.length, 0);
  assert.equal([...db.store.entries()].filter(([k, x]) => k.startsWith("alianza_cobros/") && x.comboId === b.id).length, 1, "la venta sigue");
  const w = leer("alianza-web.js"); assert.match(w, /🗑️ Borrar/); assert.match(w, /borrar_combo/); assert.doesNotMatch(w, /data-arch=/);
});

test("renovación: cuenta desde la fecha de renovación del cliente, no desde hoy", () => {
  const w = leer("alianza-web.js");
  assert.match(w, /base = !enlace && x\.vence \? x\.vence : hoy;/);
  assert.match(w, /desde su fecha de renovación/);
  assert.doesNotMatch(w, /cuenta desde hoy`/);
});

test("PIN de perfil: Disney, HBO, Prime y Crunchyroll lo llevan; VIP opcional", () => {
  const a = leer("alianzas-web.js");
  assert.match(a, /function pinTexto\(plat\)/); assert.match(a, /disney\|hbo\|max\|prime\|crunchy/);
  assert.match(a, /Este servicio lleva PIN de perfil/);
});

test("la ficha del cliente de Publinexthn siempre trae la sección Sorteos", () => {
  const p = leer("api/portal-cliente.js");
  assert.match(p, /const hayS = true;/);
});
