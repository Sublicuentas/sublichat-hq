// R267 · Clientes de Diana en cuentas de Sublicuentas: amarrar el puesto y cobrar la tabla sí o sí en el corte (datos ficticios).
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


db.store.set("inventario/par1", { plataforma: "paramount", correo: "paramount1@ejemplo.test", clave: "ClavePar1", capacidad: 4, ocupados: 1, disponibles: 3, clientes: [{ nombre: "Otro cliente" }], estado: "activa" });
db.store.set("inventario/hbo1", { plataforma: "hbomax", correo: "hbo1@ejemplo.test", clave: "ClaveHbo1", capacidad: 1, ocupados: 1, disponibles: 0, clientes: [{ nombre: "Lleno" }], estado: "activa" });
const hoy = M.hoyHN(); const ymd2dmy = (y) => y.split("-").reverse().join("/");
const E = (await diana({ accion: "crear_cliente", nombre: "Estrella Lanza", operationId: "op-r267-e" })).clienteId;
// la cuenta se puso A MANO en la ficha (no ocupa puesto en el inventario)
const ce = db.store.get(`alianza_clientes/${E}`);
db.store.set(`alianza_clientes/${E}`, { ...ce, servicios: [{ plataforma: "paramount", plataformaNombre: "Paramount+", correo: "Paramount1@ejemplo.test", clave: "x", perfil: "Estrella", fechaRenovacion: ymd2dmy(hoy) }, { plataforma: "hbomax", plataformaNombre: "HBO Max", correo: "hbo1@ejemplo.test", clave: "y", fechaRenovacion: ymd2dmy(hoy) }] });
let periodo;

test("sale en «Cuentas nuestras sin amarrar» y todavía no entra al corte", async () => {
  assert.equal((await diana({ accion: "cuentas_sin_amarrar" })).status, 403, "Diana no ve esta lista");
  const r = await sub({ accion: "cuentas_sin_amarrar" }); assert.equal(r.ok, true, JSON.stringify(r)); periodo = r.periodoId;
  const p = r.sinAmarrar.find((x) => x.inventarioId === "par1"); assert.ok(p, JSON.stringify(r.sinAmarrar));
  assert.equal(p.codigo.startsWith("PUB-"), true); assert.equal(p.libres, 3); assert.equal(p.dianaPaga, "L50.00");
  assert.equal(r.sinAmarrar.find((x) => x.inventarioId === "hbo1").libres, 0);
  assert.equal(r.amarradas.length, 0); assert.equal(r.totalCorte, "L0.00");
});

test("Amarrar rebaja el puesto y desde hoy Diana paga L50/mes en su corte (y en el libro al cerrar)", async () => {
  const p = (await sub({ accion: "cuentas_sin_amarrar" })).sinAmarrar.find((x) => x.inventarioId === "par1");
  const a = await sub({ accion: "amarrar_cuenta", clienteId: p.clienteId, idx: p.idx, huella: p.huella, inventarioId: "par1" });
  assert.equal(a.ok, true, JSON.stringify(a)); assert.equal(a.precioMes, "L50.00");
  const inv = db.store.get("inventario/par1"); assert.equal(inv.ocupados, 2); assert.equal(inv.disponibles, 2); assert.match(inv.clientes[1].nombre, /Estrella Lanza · Publinexthn/);
  const sv = db.store.get(`alianza_clientes/${E}`).servicios[0]; assert.equal(sv.inventarioId, "par1"); assert.equal(sv.tablaDesde, hoy);
  assert.equal((await sub({ accion: "amarrar_cuenta", clienteId: p.clienteId, idx: p.idx, inventarioId: "par1" })).status, 409, "no se amarra dos veces");
  const k = (await sub({ accion: "ver_corte", periodoId: periodo })).resumen;
  const cg = k.cargos.find((c) => c.tipo === "cuenta_sublicuentas"); assert.ok(cg, JSON.stringify(k.cargos)); assert.equal(cg.costo, "L50.00"); assert.match(cg.descripcion, /Paramount\+ · PUB-\d{4} Estrella Lanza/);
  assert.equal(k.aPagar, "L50.00", "va completo a lo que Diana paga");
  const l = await sub({ accion: "cuentas_sin_amarrar" }); assert.equal(l.totalCorte, "L50.00"); assert.equal(l.amarradas[0].debe, "L50.00");
});

test("cuenta llena: avisa y solo se amarra si usted lo confirma", async () => {
  const h = (await sub({ accion: "cuentas_sin_amarrar" })).sinAmarrar.find((x) => x.inventarioId === "hbo1");
  const r = await sub({ accion: "amarrar_cuenta", clienteId: h.clienteId, idx: h.idx, inventarioId: "hbo1" }); assert.equal(r.status, 409); assert.equal(r.llena, true);
  const f = await sub({ accion: "amarrar_cuenta", clienteId: h.clienteId, idx: h.idx, inventarioId: "hbo1", forzar: true }); assert.equal(f.ok, true, JSON.stringify(f));
  assert.equal(db.store.get("inventario/hbo1").ocupados, 2);
  const k = (await sub({ accion: "ver_corte", periodoId: periodo })).resumen; assert.equal(k.aPagar, "L80.00", "Paramount L50 + HBO L30");
});

test("si Diana ya registró la venta de ese cliente, esos meses no se cobran dos veces", async () => {
  const v = await diana({ accion: "registrar_cobro", clienteId: E, plataforma: "Paramount+", precio: "120", banco: "Tigo Money", vence: (() => { const [y, m, d] = hoy.split("-").map(Number); return new Date(Date.UTC(y, m, Math.min(d, 28))).toISOString().slice(0, 10); })(), meses: 1, cobrado: true, fechaCobro: hoy, operationId: "op-r267-c1" });
  assert.equal(v.ok, true, JSON.stringify(v));
  const k = (await sub({ accion: "ver_corte", periodoId: periodo })).resumen;
  const cobs = [...db.store.entries()].filter(([kk]) => kk.startsWith("alianza_cobros/")).map(([, d]) => ({ c: d.clienteId, p: d.plataforma, v: d.vence, f: d.fechaCobro, an: d.anulado, cb: d.comboId })); assert.equal(k.cargos.some((c) => c.tipo === "cuenta_sublicuentas" && /Paramount/.test(c.descripcion)), false, JSON.stringify([k.cargos, cobs, E]));
  assert.equal(k.aPagar, "L80.00", "L50 por la venta registrada (tabla) + L30 HBO: igual, sin doble cobro");
  const fs = await import("node:fs");
  assert.match(fs.readFileSync(new URL("../alianzas-web.js", import.meta.url), "utf8"), /\['nuestras', 'Cuentas Sublicuentas'\]/);
});

test("al cerrar el corte lo cobrado queda marcado y no se vuelve a cobrar en el siguiente", async (t) => {
  if (M.periodoPorId(periodo).fin > hoy) return t.skip("este corte todavía no se puede cerrar hoy");
  const c = await diana({ accion: "cerrar_corte", periodoId: periodo }); assert.equal(c.ok, true, JSON.stringify(c)); assert.equal(c.aPagar, "L80.00");
  const hb = db.store.get(`alianza_clientes/${E}`).servicios[1]; assert.ok(hb.tablaDesde > hoy, JSON.stringify(hb));
  const sig = M.periodoCorte(hb.tablaDesde > hoy ? (() => { const [y, m, d] = hoy.split("-").map(Number); return new Date(Date.UTC(y, m - 1, d + 3)).toISOString().slice(0, 10); })() : hoy).id;
  const k2 = (await sub({ accion: "ver_corte", periodoId: sig })).resumen;
  assert.equal((k2.cargos || []).some((x) => x.tipo === "cuenta_sublicuentas"), false, JSON.stringify(k2.cargos));
});
