// R217 · Sublicuentas crea ventas para Diana («pendiente de pago Diana»), como con socios (datos ficticios).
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
let cli, ped, venta;
test("Sublicuentas crea el cliente y la venta para Diana: queda pendiente de pago Diana y no entra al corte", async () => {
  await sub({ accion: "fijar_costo_plataforma", plataforma: "Netflix", costo: "75" });
  const c = await sub({ accion: "crear_cliente", nombre: "Cliente traído por Sublicuentas (prueba)", operationId: "op-s-cli01" });
  assert.equal(c.codigo, "PUB-0001"); cli = c.clienteId;
  venta = await sub({ accion: "registrar_cobro", clienteId: cli, plataforma: "Netflix", tipo: "nueva", precio: "150", vence: "2026-12-28", cuentaRef: "Netflix #12 perfil 3", operationId: "op-s-ven01" });
  assert.equal(venta.status, 200, JSON.stringify(venta));
  const l = await diana({ accion: "listar_cobros", pendientes: true });
  assert.equal(l.cobros.length, 1); assert.equal(l.cobros[0].origen, "sublicuentas"); assert.equal(l.cobros[0].cobrado, false); assert.equal(l.cobros[0].costo, "L75.00");
  const t = await diana({ accion: "tablero" });
  assert.equal(t.pendientesCobro.monto, "L150.00"); assert.equal(t.periodos.hoy.cobrado, "L0.00");
  assert.equal((await sub({ accion: "registrar_cobro", clienteId: cli, plataforma: "Netflix", precio: "150", operationId: "op-s-ven01" })).duplicado, true);
  assert.equal((await sub({ accion: "registrar_cobro", allianceId: "otra", clienteId: cli, plataforma: "Netflix", precio: "150", operationId: "op-s-ven02" })).status, 400, "alianza inexistente");
});

test("Sublicuentas marca el pago cuando Diana paga (o Diana lo confirma); entra al corte de esa fecha", async () => {
  const r = await sub({ accion: "confirmar_cobros", ids: [venta.cobroId], fechaCobro: hoy });
  assert.equal(r.confirmados, 1);
  const t = await diana({ accion: "tablero" });
  assert.equal(t.periodos.hoy.cobrado, "L150.00"); assert.equal(t.pendientesCobro.cantidad, 0);
  assert.equal((await diana({ accion: "ver_corte" })).resumen.aPagar, "L112.50");
});

test("entregar un pedido y registrar su venta a la vez; anular una venta pendiente con motivo (nunca se borra)", async () => {
  ped = (await diana({ accion: "crear_pedido", clienteId: cli, plataforma: "Disney+", operationId: "op-s-ped01" })).pedidoId;
  await sub({ accion: "actualizar_pedido", id: ped, estado: "ENTREGADO", cuentaRef: "Disney #3 perfil 1" });
  const v = await sub({ accion: "registrar_cobro", clienteId: cli, pedidoId: ped, plataforma: "Disney+", precio: "120", operationId: "op-s-ven03" });
  const x = (await diana({ accion: "listar_cobros", pendientes: true })).cobros.find((k) => k.id === v.cobroId);
  assert.equal(x.pedidoId, ped); assert.equal(x.costoVerificado, false, "Disney sin costo en la tabla");
  assert.equal((await diana({ accion: "anular_cobro", cobroId: v.cobroId })).status, 400, "sin motivo no");
  assert.equal((await diana({ accion: "anular_cobro", cobroId: v.cobroId, motivo: "El cliente desistió" })).anulado, true);
  assert.equal((await diana({ accion: "listar_cobros", pendientes: true })).cobros.length, 0);
  assert.equal((await diana({ accion: "listar_cobros", incluirAnulados: true })).cobros.length, 2);
  assert.equal((await sub({ accion: "confirmar_cobros", ids: [v.cobroId], fechaCobro: hoy })).confirmados, 0, "anulado no se confirma");
  const aud = [...db.store.values()].filter((a) => a.accion === "anular_cobro");
  assert.equal(aud.length, 1); assert.equal(aud[0].motivo, "El cliente desistió");
});
