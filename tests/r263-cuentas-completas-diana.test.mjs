// R263 · Cuentas completas de Diana: precio mensual y fecha (Sublicuentas), perfiles para sus clientes (Diana), corte y avance de fecha (datos ficticios).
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
const cli = (id) => db.store.get(`alianza_clientes/${id}`);
let ctaId;

test("Sublicuentas registra la cuenta completa; Diana no puede", async () => {
  assert.equal((await diana({ accion: "guardar_cuenta_completa", plataforma: "Netflix VIP", correo: "vipdiana@ejemplo.test", capacidad: 5, precio: "300", vence: "2026-11-05" })).status, 403);
  const r = await sub({ accion: "guardar_cuenta_completa", plataforma: "Netflix VIP", correo: "VipDiana@ejemplo.test", clave: "Clave55", capacidad: 5, precio: "300", vence: "2026-11-05" });
  assert.equal(r.ok, true, JSON.stringify(r)); ctaId = r.id;
  assert.equal((await sub({ accion: "guardar_cuenta_completa", plataforma: "Netflix VIP", correo: "vipdiana@ejemplo.test", capacidad: 5, precio: "300", vence: "2026-11-05" })).status, 409, "no se repite el correo");
  const v = await diana({ accion: "cuentas_completas" });
  const c = v.cuentas.find((x) => x.id === ctaId); assert.equal(c.libres, 5); assert.equal(c.precio, "L300.00"); assert.equal(c.clave, "Clave55"); assert.equal(v.totalMensual, "L300.00");
  assert.equal(v.detectadas, undefined, "Diana no ve los detectados");
});

test("Diana da un perfil a un cliente nuevo y registra su venta: es toda suya (no paga tabla)", async () => {
  const a = await diana({ accion: "asignar_perfil", cuentaId: ctaId, nuevoNombre: "Luis Turcios", perfil: "Luis", pin: "2468", dispositivo: "TV", operationId: "op-r263-as1" });
  assert.equal(a.ok, true, JSON.stringify(a)); assert.match(a.destino.codigo, /^PUB-\d{4}$/);
  const d = cli(a.destino.id); assert.ok(d.tokenAcceso); assert.equal(d.servicios[0].correo, "vipdiana@ejemplo.test"); assert.equal(d.servicios[0].origenEntrega, "cuenta_completa");
  const q = await diana({ accion: "cotizar_tabla", clienteId: a.destino.id, plataforma: "Netflix VIP", entregaCompraId: a.compraId, meses: 1, precio: "150" });
  assert.equal(q.paraSublicuentas, "L0.00"); assert.equal(q.miGanancia, "L150.00");
  const v = await diana({ accion: "registrar_cobro", clienteId: a.destino.id, plataforma: "Netflix VIP", precio: "150", banco: "Tigo Money", vence: "2026-11-20", meses: 1, cobrado: true, fechaCobro: "2026-11-10", entregaCompraId: a.compraId, operationId: "op-r263-v1" });
  assert.equal(v.ok, true, JSON.stringify(v));
  const cb = (await diana({ accion: "listar_cobros" })).cobros.find((x) => x.id === v.cobroId);
  assert.equal(cb.paraSublicuentas, "L0.00"); assert.equal(cb.miGanancia, "L150.00");
  assert.equal((await diana({ accion: "cuentas_completas" })).cuentas.find((x) => x.id === ctaId).libres, 4);
});

test("el corte cobra la cuenta completa cuando le toca renovar; al cerrar, la fecha avanza un mes", async () => {
  const k = (await diana({ accion: "ver_corte", periodoId: "2026-11-A" })).resumen;
  const cg = k.cargos.find((c) => c.tipo === "cuenta_completa"); assert.ok(cg, JSON.stringify(k.cargos)); assert.equal(cg.costo, "L300.00");
  assert.equal(k.aPagar, "L300.00");
  const c = await diana({ accion: "cerrar_corte", periodoId: "2026-11-A" }); assert.equal(c.ok, true, JSON.stringify(c));
  assert.equal(db.store.get(`alianza_cuentas/${ctaId}`).fechaRenovacion, "2026-12-05");
  const k2 = (await diana({ accion: "ver_corte", periodoId: "2026-11-B" })).resumen;
  assert.equal((k2.cargos || []).some((x) => x.tipo === "cuenta_completa"), false, "en la otra quincena no se cobra otra vez");
});

test("Sublicuentas ve los correos de las fichas para convertirlos y puede dar de baja", async () => {
  const v = await sub({ accion: "cuentas_completas" });
  assert.ok(Array.isArray(v.detectadas));
  assert.equal(v.detectadas.some((x) => x.correo.toLowerCase() === "vipdiana@ejemplo.test"), false);
  const b0 = await sub({ accion: "baja_cuenta_completa", id: ctaId }); assert.equal(b0.ok, true);
  assert.equal((await diana({ accion: "cuentas_completas" })).cuentas.length, 0);
  const fs = await import("node:fs");
  assert.match(fs.readFileSync(new URL("../alianza-web.js", import.meta.url), "utf8"), /async cuentas\(\)/);
  assert.match(fs.readFileSync(new URL("../alianzas-web.js", import.meta.url), "utf8"), /'completas', 'Cuentas completas'/);
});
