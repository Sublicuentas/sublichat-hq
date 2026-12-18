// R270 · Reemplazar una cuenta (correo/clave) en todas las fichas de clientes de Diana; también al editar una cuenta completa (datos ficticios).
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


const mk = async (nombre, op, servicios) => { const id = (await diana({ accion: "crear_cliente", nombre, operationId: op })).clienteId; db.store.set(`alianza_clientes/${id}`, { ...db.store.get(`alianza_clientes/${id}`), servicios }); return id; };
const A = await mk("Ana Ficticia", "op-r270-a", [{ plataforma: "disneyp", plataformaNombre: "Disney Premium", correo: "vieja@ejemplo.test", clave: "c1", perfil: "Ana", pinPerfil: "1111", fechaRenovacion: "20/12/2026" }]);
const B = await mk("Beto Ficticio", "op-r270-b", [{ plataforma: "disneyp", plataformaNombre: "Disney Premium", correo: "Vieja@ejemplo.test", clave: "c1", perfil: "Beto" }, { plataforma: "hbomax", plataformaNombre: "HBO Max", correo: "otra@ejemplo.test", clave: "z" }]);
const C2 = await mk("Caro Ficticia", "op-r270-c", [{ plataforma: "disneyp", plataformaNombre: "Disney Premium", correo: "vieja@ejemplo.test", clave: "c1", inventarioId: "inv9" }]);

test("reemplazar en fichas: cambia correo y clave en todos, conserva perfil/PIN/fecha, no toca las del Inventario", async () => {
  assert.equal((await diana({ accion: "reemplazar_cuenta_en_fichas", correoViejo: "vieja@ejemplo.test", correoNuevo: "nueva@ejemplo.test", clave: "N1" })).status, 403, "Diana no puede");
  assert.equal((await sub({ accion: "reemplazar_cuenta_en_fichas", correoViejo: "vieja@ejemplo.test", correoNuevo: "nueva@ejemplo.test" })).status, 400, "correo nuevo pide clave");
  const r = await sub({ accion: "reemplazar_cuenta_en_fichas", correoViejo: "vieja@ejemplo.test", correoNuevo: "nueva@ejemplo.test", clave: "N1", plataforma: "Disney Premium", motivo: "se cayó" });
  assert.equal(r.ok, true, JSON.stringify(r)); assert.equal(r.clientes, 2); assert.equal(r.lineas, 2); assert.equal(r.saltadas, 1);
  const a = db.store.get(`alianza_clientes/${A}`).servicios[0]; assert.equal(a.correo, "nueva@ejemplo.test"); assert.equal(a.clave, "N1"); assert.equal(a.perfil, "Ana"); assert.equal(a.pinPerfil, "1111"); assert.equal(a.fechaRenovacion, "20/12/2026"); assert.equal(a.reemplazos.at(-1).masivo, true);
  assert.equal(db.store.get(`alianza_clientes/${B}`).servicios[1].correo, "otra@ejemplo.test", "las demás cuentas no se tocan");
  assert.equal(db.store.get(`alianza_clientes/${C2}`).servicios[0].correo, "vieja@ejemplo.test", "la del Inventario va por «Reemplazar» del cliente");
  const solo = await sub({ accion: "reemplazar_cuenta_en_fichas", correoViejo: "nueva@ejemplo.test", clave: "N2" });
  assert.equal(solo.lineas, 2); assert.equal(db.store.get(`alianza_clientes/${B}`).servicios[0].clave, "N2");
  const avisos = [...db.store.entries()].filter(([k, x]) => k.startsWith("alianza_avisos/") && x.tipo === "cuenta_reemplazada");
  assert.ok(avisos.length >= 1); assert.doesNotMatch(JSON.stringify(avisos), /N1|N2/, "el aviso nunca lleva la clave");
});

test("editar una cuenta completa con correo/clave nuevos también cambia las fichas", async () => {
  const c = await sub({ accion: "guardar_cuenta_completa", plataforma: "Disney Premium", correo: "nueva@ejemplo.test", clave: "N2", capacidad: 7, precio: "300", vence: "2026-12-28" });
  assert.equal(c.ok, true, JSON.stringify(c));
  const e = await sub({ accion: "guardar_cuenta_completa", id: c.id, plataforma: "Disney Premium", correo: "cambio@ejemplo.test", clave: "K9", capacidad: 7, precio: "300", vence: "2026-12-28" });
  assert.equal(e.ok, true, JSON.stringify(e)); assert.equal(e.enFichas.lineas, 2);
  assert.equal(db.store.get(`alianza_clientes/${A}`).servicios[0].correo, "cambio@ejemplo.test"); assert.equal(db.store.get(`alianza_clientes/${A}`).servicios[0].clave, "K9");
  const fs = await import("node:fs"); const w = fs.readFileSync(new URL("../alianzas-web.js", import.meta.url), "utf8");
  assert.match(w, /data-rc-abrir/); assert.match(w, /reemplazar_cuenta_en_fichas/);
});
