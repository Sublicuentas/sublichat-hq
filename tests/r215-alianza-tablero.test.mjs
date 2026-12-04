// R215 · ETAPA D Publinexthn — tablero de Diana, vencimientos, ranking y Mi negocio (datos ficticios).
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
const ventasAlianza = () => [...db.store.entries()].filter(([k, v]) => k.startsWith("finanzas_movimientos/") && v.subtipo === "alianza_corte");
const ingresos = () => [...db.store.entries()].filter(([k, v]) => k.startsWith("finanzas_movimientos/") && v.tipo === "ingreso");


const hoy = M.hoyHN();
const dia = (n) => { const d = new Date(hoy + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
let ana, beto;
test("tablero: KPIs del período, ganancia 50 %, cuota, sin costo y pendientes salen del servidor", async () => {
  await sub({ accion: "fijar_costo_plataforma", plataforma: "Netflix", costo: "75" });
  ana = (await diana({ accion: "crear_cliente", nombre: "Ana (prueba)", operationId: "op-d-ana01" })).clienteId;
  beto = (await diana({ accion: "crear_cliente", nombre: "Beto (prueba)", operationId: "op-d-beto1" })).clienteId;
  await diana({ accion: "registrar_cobro", clienteId: ana, plataforma: "Netflix", tipo: "nueva", precio: "150", fechaCobro: hoy, vence: dia(3), operationId: "op-d-c0001" });
  await diana({ accion: "registrar_cobro", clienteId: ana, plataforma: "Netflix", tipo: "renovacion", precio: "150", fechaCobro: hoy, vence: dia(30), operationId: "op-d-c0002" });
  await diana({ accion: "registrar_cobro", clienteId: beto, plataforma: "Deezer", tipo: "renovacion", precio: "100", fechaCobro: hoy, vence: dia(-5), operationId: "op-d-c0003" });
  await diana({ accion: "registrar_cobro", clienteId: beto, plataforma: "Netflix", tipo: "renovacion", precio: "150", cobrado: false, operationId: "op-d-c0004" });
  const t = await diana({ accion: "tablero" });
  assert.equal(t.status, 200, JSON.stringify(t));
  const h = t.periodos.hoy;
  assert.equal(h.cobrado, "L400.00"); assert.equal(h.ventas, 1); assert.equal(h.renovaciones, 2);
  assert.equal(h.ganancia, "L75.00", "37.50 × 2; Max sin costo no suma"); assert.equal(h.cuota, "L225.00"); assert.equal(h.sinCosto, 1);
  assert.equal(t.periodos.mes.cobrado, "L400.00"); assert.equal(t.pendientesCobro.cantidad, 1); assert.equal(t.pendientesCobro.monto, "L150.00");
  assert.equal(t.clientes.total, 2); assert.equal(t.clientes.conServicioVigente, 1);
});

test("vencimientos: vence pronto usa el último servicio; vencido sin renovar = en riesgo", async () => {
  const t = await diana({ accion: "tablero" });
  assert.deepEqual(t.vencenPronto.map((v) => v.nombre), [], "Ana renovó Netflix hasta +30: no aparece por el +3 viejo");
  assert.deepEqual(t.enRiesgo.map((v) => [v.nombre, v.plataforma]), [["Beto (prueba)", "Deezer"]]);
});

test("mejores clientes y ganancias por servicio", async () => {
  const t = await diana({ accion: "tablero" });
  assert.equal(t.mejores.porIngreso[0].nombre, "Ana (prueba)"); assert.equal(t.mejores.porIngreso[0].ingreso, "L300.00"); assert.equal(t.mejores.porIngreso[0].compras, 2);
  assert.equal(t.mejores.porGanancia[0].ganancia, "L75.00");
  const nf = t.porPlataforma.find((q) => q.plataforma === "Netflix");
  assert.deepEqual([nf.cobros, nf.ingreso, nf.costo, nf.utilidad, nf.diana, nf.sublicuentas], [2, "L300.00", "L150.00", "L150.00", "L75.00", "L75.00"]);
  assert.equal(t.porPlataforma.find((q) => q.plataforma === "Deezer").sinCosto, 1);
});

test("Sublicuentas ve el mismo tablero; otra alianza no existe para Diana", async () => {
  const s = await sub({ accion: "tablero" });
  assert.equal(s.periodos.hoy.cobrado, "L400.00");
  const d = await diana({ accion: "tablero", allianceId: "otra" });
  assert.equal(d.periodos.hoy.cobrado, "L400.00", "el allianceId del cuerpo se ignora");
});

test("Mi negocio: Diana guarda contacto y horario; Sublicuentas solo consulta; costos visibles", async () => {
  const g = await diana({ accion: "guardar_negocio", perfil: { contacto: "9999-0000", horario: "Lunes a sábado", correo: "prueba@ejemplo.com" } });
  assert.equal(g.perfil.contacto, "+50499990000"); assert.equal(g.perfil.lema, "Tu pantalla, tu mundo");
  assert.equal((await diana({ accion: "guardar_negocio", perfil: { correo: "malo" } })).status, 400);
  assert.equal((await sub({ accion: "guardar_negocio", perfil: { contacto: "1" } })).status, 403);
  const n = await sub({ accion: "mi_negocio" });
  assert.equal(n.perfil.horario, "Lunes a sábado"); assert.deepEqual(n.costos, [{ plataforma: "Netflix", costo: "L75.00" }]);
  const h = await diana({ accion: "listar_cobros", clienteId: ana });
  assert.equal(h.cobros.length, 2); assert.ok(h.cobros.every((x) => x.tipo && x.vence));
  assert.equal((await diana({ accion: "registrar_cobro", clienteId: ana, plataforma: "Netflix", precio: "1", vence: "2026-02-30", operationId: "op-d-mal01" })).status, 400);
});
