// R286 · Entregar a Diana una cuenta escrita a mano (no está en el Inventario) con su costo; entra como cuenta Sublicuentas (datos ficticios).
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



import fs from "node:fs";
const hoy = new Date(Date.now() - 6 * 36e5).toISOString().slice(0, 10);
const en1mes = (() => { const d = new Date(hoy + "T12:00:00Z"); d.setUTCMonth(d.getUTCMonth() + 1); return d.toISOString().slice(0, 10); })();

test("cuenta a mano: queda en la ficha con correo/clave/PIN, guarda el costo y Diana la paga como cuenta Sublicuentas", async () => {
  const cli = (await diana({ accion: "crear_cliente", nombre: "Gloria Prueba", operationId: "op-r286-c" })).clienteId;
  const r = await sub({ accion: "entregar_cuenta", clienteId: cli, manual: { plataforma: "spotify", correo: "Spoti.Nueva@Ejemplo.test", clave: "clave-secreta", costo: "60" }, perfil: "Gloria", pin: "", vence: en1mes, operationId: "op-r286-entrega" });
  assert.equal(r.ok, true, JSON.stringify(r)); assert.equal(r.manual, true);
  const sv = db.store.get(`alianza_clientes/${cli}`).servicios[0];
  assert.equal(sv.correo, "spoti.nueva@ejemplo.test"); assert.equal(sv.clave, "clave-secreta"); assert.equal(sv.cuentaSubManual, true); assert.equal(sv.origenCuenta, "sublicuentas"); assert.ok(!sv.inventarioId);
  const alz = db.store.get("alianzas/publinexthn") || [...db.store.entries()].find(([k]) => k.startsWith("alianzas/"))[1];
  assert.ok(Object.values(alz.costosCuenta || {}).some((c) => c.costoCentavos === 6000 && c.plataforma === "Spotify"));
  const av = [...db.store.values()].filter((x) => x.tipo === "cuenta_entregada"); assert.ok(av.length); assert.doesNotMatch(JSON.stringify(av), /clave-secreta/);
  const mal = await sub({ accion: "entregar_cuenta", clienteId: cli, manual: { plataforma: "spotify", correo: "no-correo" }, vence: en1mes, operationId: "op-r286-mal" });
  assert.equal(mal.status, 400);
  assert.equal((await diana({ accion: "entregar_cuenta", clienteId: cli, manual: { plataforma: "spotify", correo: "x@ejemplo.test" }, vence: en1mes, operationId: "op-r286-d" })).status, 403);
});

test("pantalla: opción «Escribir la cuenta a mano» con correo, clave y costo", () => {
  const w = fs.readFileSync(new URL("../alianzas-web.js", import.meta.url), "utf8");
  assert.match(w, /value="__mano"/); assert.match(w, /data-en="mcosto"/); assert.match(w, /manual: \{ plataforma: ve\('plat'\)/);
});
