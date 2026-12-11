// R257 · Diana edita servicios de sus clientes (VIP: correo/clave/perfil/PIN), pasa cuentas a otro cliente y quita servicios; Sublicuentas ve los movimientos (datos ficticios).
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
const movs = async () => (await sub({ accion: "movimientos_diana" }));
const cli = (id) => db.store.get(`alianza_clientes/${id}`);

test("Diana ve los servicios: VIP con clave y editable; la de Sublicuentas (Disney) sin clave", async () => {
  const s = await svs(A); const vip = s.find((x) => x.esVip), dis = s.find((x) => !x.esVip);
  assert.equal(vip.editable, true); assert.equal(vip.clave, "ClaveVip1"); assert.equal(vip.pin, "1234"); assert.equal(vip.vence, "2026-12-30");
  assert.equal(dis.editable, false); assert.equal(dis.clave, ""); assert.equal(dis.correo, "disney1@ejemplo.test");
  assert.equal((await sub({ accion: "servicios_cliente", id: A })).status, 403);
});

test("editar VIP: correo, clave y PIN; la fecha no cambia; Sublicuentas ve correo pero no clave; el costo sigue al correo nuevo", async () => {
  const v = (await svs(A)).find((x) => x.esVip);
  const r = await diana({ accion: "editar_servicio", clienteId: A, idx: v.idx, huella: v.huella, correo: "vip9@ejemplo.test", clave: "Nueva999", pin: "4321", operationId: "op-r257-ed1" });
  assert.equal(r.ok, true, JSON.stringify(r)); assert.deepEqual(r.cambios.sort(), ["PIN", "clave", "correo"]);
  const sv = cli(A).servicios[v.idx]; assert.equal(sv.correo, "vip9@ejemplo.test"); assert.equal(sv.clave, "Nueva999"); assert.equal(sv.fechaRenovacion, "30/12/2026");
  const m = await movs(); const e = m.movimientos.find((x) => x.tipo === "edicion");
  assert.equal(e.correoNuevo, "vip9@ejemplo.test"); assert.doesNotMatch(JSON.stringify(m), /Nueva999|4321/);
  assert.equal(m.cuentas.find((c) => c.correo === "vip9@ejemplo.test").porMes, "L80.00", "VIP de L76 → L80 por mes");
});

test("cuenta de Sublicuentas: Diana no cambia correo/clave, sí el dispositivo", async () => {
  const d = (await svs(A)).find((x) => !x.esVip);
  assert.equal((await diana({ accion: "editar_servicio", clienteId: A, idx: d.idx, huella: d.huella, clave: "x", operationId: "op-r257-ed2" })).status, 409);
  const r = await diana({ accion: "editar_servicio", clienteId: A, idx: d.idx, huella: d.huella, dispositivo: "TV", operationId: "op-r257-ed3" }); assert.equal(r.ok, true);
});

test("R258 · Diana cambia la fecha con motivo; si la alarga sin venta, Sublicuentas lo ve marcado", async () => {
  const d = (await svs(A)).find((x) => !x.esVip);
  assert.equal((await diana({ accion: "editar_servicio", clienteId: A, idx: d.idx, huella: d.huella, vence: "2027-01-30", operationId: "op-r258-f0" })).status, 409, "sin motivo no");
  const r = await diana({ accion: "editar_servicio", clienteId: A, idx: d.idx, huella: d.huella, vence: "2027-01-30", motivoFecha: "le regalé un mes", operationId: "op-r258-f1" });
  assert.equal(r.ok, true, JSON.stringify(r)); assert.deepEqual(r.cambios, ["fecha"]);
  assert.equal(cli(A).servicios[d.idx].fechaRenovacion, "30/01/2027");
  const m = (await movs()).movimientos.find((x) => x.fechaNueva === "30/01/2027");
  assert.equal(m.fechaAntes, "30/12/2026"); assert.equal(m.alargoSinVenta, true); assert.equal(m.motivo, "le regalé un mes");
  const r2 = await diana({ accion: "editar_servicio", clienteId: A, idx: d.idx, huella: d.huella, vence: "2026-12-20", motivoFecha: "Excel mal", operationId: "op-r258-f2" });
  assert.equal(r2.ok, true);
  assert.equal((await movs()).movimientos.find((x) => x.fechaNueva === "20/12/2026").alargoSinVenta, false);
});

test("pasar la cuenta VIP a otro cliente y registrar su venta enlazada (tabla); el anterior la deja de ver pero queda en su historial", async () => {
  const v = (await svs(A)).find((x) => x.esVip);
  const r = await diana({ accion: "mover_servicio", clienteId: A, idx: v.idx, huella: v.huella, destinoId: B, motivo: "no renovó", operationId: "op-r257-mv1" });
  assert.equal(r.ok, true, JSON.stringify(r)); assert.equal(r.destino.id, B);
  assert.equal(cli(A).servicios.some((x) => x.correo === "vip9@ejemplo.test"), false);
  assert.equal(cli(A).serviciosAnteriores.at(-1).pasoA.id, B); assert.equal(cli(A).serviciosAnteriores.at(-1).clave, undefined);
  assert.ok(cli(B).tokenAcceso, "el cliente nuevo tiene su enlace");
  const venta = await diana({ accion: "registrar_cobro", clienteId: B, plataforma: "Netflix VIP", precio: "150", banco: "Tigo Money", vence: "2027-01-05", meses: 1, cobrado: true, fechaCobro: M.hoyHN(), entregaCompraId: r.compraId, operationId: "op-r257-v1" });
  assert.equal(venta.ok, true, JSON.stringify(venta));
  const m = await movs(); const vv = m.movimientos.find((x) => x.tipo === "venta");
  assert.equal(vv.paraSublicuentas, "L80.00"); assert.equal(vv.ganaDiana, "L70.00");
  assert.ok(m.movimientos.some((x) => x.tipo === "movido" && /Karla/.test(x.destino)));
  assert.deepEqual(m.cuentas.find((c) => c.correo === "vip9@ejemplo.test").antes.length, 1);
});

test("pasar a un cliente nuevo crea el cliente; quitar servicio lo hace Diana sola", async () => {
  const v = (await svs(B)).find((x) => x.esVip);
  const r = await diana({ accion: "mover_servicio", clienteId: B, idx: v.idx, huella: v.huella, nuevoNombre: "Luis Turcios", operationId: "op-r257-mv2" });
  assert.equal(r.ok, true); assert.match(r.destino.codigo, /^PUB-\d{4}$/);
  const d = (await svs(A)).find((x) => !x.esVip);
  const q = await diana({ accion: "quitar_servicio", clienteId: A, idx: d.idx, huella: d.huella, motivo: "No renovó", operationId: "op-r257-q1" });
  assert.equal(q.ok, true); assert.equal(cli(A).servicios.length, 0);
  assert.ok((await movs()).movimientos.some((x) => x.tipo === "quitado" && x.motivo === "No renovó"));
  assert.equal((await sub({ accion: "quitar_servicio", clienteId: A, idx: 0, operationId: "op-r257-q2" })).status, 403);
});

test("pantallas: Diana edita servicios en «Editar cliente»; Sublicuentas tiene «Movimientos de Diana»", async () => {
  const fs = await import("node:fs");
  const w = fs.readFileSync(new URL("../alianza-web.js", import.meta.url), "utf8");
  assert.match(w, /function serviciosEditables/); assert.match(w, /Pasar a otro cliente/); assert.match(w, /¿Por qué cambia la fecha\?/);
  const a = fs.readFileSync(new URL("../alianzas-web.js", import.meta.url), "utf8");
  assert.match(a, /'movimientos', 'Movimientos de Diana'/); assert.match(a, /movimientos_diana/);
});
