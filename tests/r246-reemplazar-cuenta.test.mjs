// R246 · Editar / reemplazar la cuenta de un cliente de Diana: correo, clave y PIN (opcional) o cuenta del Inventario; costo nuevo opcional (datos ficticios).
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
const cli = (await diana({ accion: "crear_cliente", nombre: "Karla (prueba)", operationId: "op-r246-cli1" })).clienteId;
await sub({ accion: "entregar_cuenta", clienteId: cli, inventarioId: "vip1", perfil: "Karla", pin: "1234", vence: "2027-03-03", operationId: "op-r246-ent1" });
await sub({ accion: "fijar_costo_cuenta", plataforma: "Netflix VIP", correo: "vip1@ejemplo.test", costo: "72" });
const ficha = () => db.store.get(`alianza_clientes/${cli}`);
const auditoria = () => JSON.stringify([...db.store.entries()].filter(([k]) => /auditoria|avisos|alianza_avisos/.test(k)).map(([, v]) => v));
const linea = async () => (await sub({ accion: "cuentas_entregadas" })).entregas.find((x) => x.clienteId === cli);

test("Diana no puede editar ni reemplazar", async () => {
  const x = await linea();
  assert.equal((await diana({ accion: "reemplazar_cuenta", clienteId: cli, idx: x.idx, modo: "manual", correo: "a@b.test", clave: "x", operationId: "op-r246-d1" })).status, 403);
});

test("editar solo clave y PIN (mismo correo): la cuenta sigue en Inventario, vence igual, sin claves en bitácora", async () => {
  const x = await linea();
  const r = await sub({ accion: "reemplazar_cuenta", clienteId: cli, idx: x.idx, huella: x.huella, modo: "manual", correo: "VIP1@ejemplo.test", clave: "ClaveNueva9", pin: "5678", operationId: "op-r246-e1" });
  assert.equal(r.ok, true, JSON.stringify(r)); assert.equal(r.edicion, true); assert.equal(r.costo, "L72.00");
  const sv = ficha().servicios[x.idx];
  assert.equal(sv.clave, "ClaveNueva9"); assert.equal(sv.pinPerfil, "5678"); assert.equal(sv.fechaRenovacion, "03/03/2027"); assert.equal(sv.inventarioId, "vip1");
  assert.equal(db.store.get("inventario/vip1").clientes.length, 1);
  assert.doesNotMatch(auditoria(), /ClaveNueva9|5678/);
  // sin cambios → se avisa
  const y = await linea();
  assert.equal((await sub({ accion: "reemplazar_cuenta", clienteId: cli, idx: y.idx, huella: y.huella, modo: "manual", correo: "vip1@ejemplo.test", operationId: "op-r246-e2" })).status, 409);
});

test("correo nuevo a mano exige clave; con costo nuevo", async () => {
  const x = await linea();
  assert.equal((await sub({ accion: "reemplazar_cuenta", clienteId: cli, idx: x.idx, huella: x.huella, modo: "manual", correo: "otra@ejemplo.test", operationId: "op-r246-m0" })).status, 409);
  const r = await sub({ accion: "reemplazar_cuenta", clienteId: cli, idx: x.idx, huella: x.huella, modo: "manual", correo: "otra@ejemplo.test", clave: "Otra123", costo: "80", motivo: "se cayó", operationId: "op-r246-m1" });
  assert.equal(r.ok, true, r.error); assert.equal(r.costo, "L80.00");
  const sv = ficha().servicios[x.idx];
  assert.equal(sv.correo, "otra@ejemplo.test"); assert.equal(sv.inventarioId, undefined); assert.equal(sv.fechaRenovacion, "03/03/2027");
  assert.equal(db.store.get("inventario/vip1").clientes.length, 0, "se libera el cupo viejo");
  assert.equal(db.store.get("inventario/vip1").estadoBodega, "revision");
  assert.equal(sv.reemplazos.length, 2); assert.doesNotMatch(JSON.stringify(sv.reemplazos), /Otra123/);
});

test("otra cuenta del Inventario: toma correo y clave de ahí; sin costo nuevo sigue el anterior; huella vieja se rechaza", async () => {
  const x = await linea();
  assert.equal((await sub({ accion: "reemplazar_cuenta", clienteId: cli, idx: x.idx, huella: "vieja", modo: "inventario", inventarioId: "vip2", operationId: "op-r246-i0" })).status, 409);
  const r = await sub({ accion: "reemplazar_cuenta", clienteId: cli, idx: x.idx, huella: x.huella, modo: "inventario", inventarioId: "vip2", pin: "1111", operationId: "op-r246-i1" });
  assert.equal(r.ok, true, r.error); assert.equal(r.costo, "L80.00");
  const sv = ficha().servicios[x.idx];
  assert.equal(sv.correo, "vip2@ejemplo.test"); assert.equal(sv.clave, "ClaveVip2"); assert.equal(sv.inventarioId, "vip2");
  assert.equal(db.store.get("inventario/vip2").clientes.length, 1);
  const again = await sub({ accion: "reemplazar_cuenta", clienteId: cli, idx: x.idx, huella: x.huella, modo: "inventario", inventarioId: "vip2", operationId: "op-r246-i1" });
  assert.equal(again.duplicado, true, "doble clic no repite");
});

test("pantalla de Sublicuentas tiene Editar / Reemplazar con PIN opcional", async () => {
  const fs = await import("node:fs");
  const w = fs.readFileSync(new URL("../alianzas-web.js", import.meta.url), "utf8");
  assert.match(w, /✏️ Editar/); assert.match(w, /reemplazar_cuenta/); assert.match(w, /PIN del perfil/);
});

test("R247 · buscar por correo: Diana ve el correo (nunca la clave) en su lista y el buscador lo usa", async () => {
  const r = await diana({ accion: "listar_clientes" });
  const k = r.clientes.find((c) => c.id === cli);
  assert.ok(k.servicios.some((s) => s.correo === "vip2@ejemplo.test"));
  assert.doesNotMatch(JSON.stringify(r), /ClaveVip2|Otra123|ClaveNueva9/);
  const fs = await import("node:fs");
  const w = fs.readFileSync(new URL("../alianza-web.js", import.meta.url), "utf8");
  assert.match(w, /Buscar por nombre, código, correo o teléfono/); assert.match(w, /s\.correo \+ ' ' \+ s\.plataforma/);
  const a = fs.readFileSync(new URL("../alianzas-web.js", import.meta.url), "utf8");
  assert.match(a, /Buscar cliente, código, servicio o correo/);
});

test("R249 · mensaje de entrega para Diana: solo Sublicuentas, con accesos y enlace; bitácora sin clave", async () => {
  const x = await linea();
  assert.equal((await diana({ accion: "acceso_para_diana", clienteId: cli, idx: x.idx })).status, 403);
  const r = await sub({ accion: "acceso_para_diana", clienteId: cli, idx: x.idx });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.correo, "vip2@ejemplo.test"); assert.equal(r.clave, "ClaveVip2"); assert.equal(r.pin, "1111");
  assert.equal(r.tipo, "reemplazo"); assert.equal(r.telefonoDiana, "50494919946"); assert.ok(r.token);
  assert.doesNotMatch(auditoria(), /ClaveVip2/);
  const fs = await import("node:fs");
  const w = fs.readFileSync(new URL("../alianzas-web.js", import.meta.url), "utf8");
  assert.match(w, /📲 Enviar a Diana/); assert.match(w, /WhatsApp a Diana/); assert.match(w, /no a grupos/);
});

test("R250 · mensaje para Diana: sin código del cliente, firma Publinexthn, sin «la cuenta anterior…», y elegir acceso / ficha / ambos", async () => {
  const fs = await import("node:fs");
  const w = fs.readFileSync(new URL("../alianzas-web.js", import.meta.url), "utf8");
  const f = w.slice(w.indexOf("function rzTexto("), w.indexOf("function rzMsgHtml("));
  assert.doesNotMatch(f, /cuenta anterior ya no sirve/); assert.doesNotMatch(f, /d\.codigo/); assert.doesNotMatch(f, /🚀 Sublicuentas/);
  assert.match(f, /'🚀 Publinexthn'/); assert.match(w, /Solo acceso/); assert.match(w, /Solo ficha \(enlace\)/); assert.match(w, /Acceso \+ ficha/);
});
