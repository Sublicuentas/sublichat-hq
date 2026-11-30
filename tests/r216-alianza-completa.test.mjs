// R216 · ETAPA D completa — pedidos y entregas, combos, analítica y reportes (datos ficticios).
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
let ana, ped;
test("pedidos: Diana pide, Sublicuentas atiende sin claves, incidencia y resolución; doble clic no duplica", async () => {
  ana = (await diana({ accion: "crear_cliente", nombre: "Ana (prueba)", operationId: "op-p-ana01" })).clienteId;
  const p = await diana({ accion: "crear_pedido", clienteId: ana, plataforma: "Netflix", tipo: "nueva", nota: "Perfil para 1 pantalla", operationId: "op-p-ped01" });
  assert.equal(p.codigo, "PED-0001"); ped = p.pedidoId;
  assert.equal((await diana({ accion: "crear_pedido", clienteId: ana, plataforma: "Netflix", operationId: "op-p-ped01" })).duplicado, true);
  assert.equal((await diana({ accion: "actualizar_pedido", id: ped, estado: "ENTREGADO", cuentaRef: "x" })).status, 403);
  assert.equal((await sub({ accion: "actualizar_pedido", id: ped, estado: "ENTREGADO" })).status, 400, "sin referencia no");
  assert.equal((await sub({ accion: "actualizar_pedido", id: ped, estado: "ENTREGADO", cuentaRef: "Netflix 12 · clave 1234" })).status, 400, "nunca claves");
  assert.equal((await sub({ accion: "actualizar_pedido", id: ped, estado: "EN_PROCESO" })).estado, "EN_PROCESO");
  assert.equal((await sub({ accion: "actualizar_pedido", id: ped, estado: "ENTREGADO", cuentaRef: "Netflix #12 · perfil 3" })).estado, "ENTREGADO");
  assert.equal((await sub({ accion: "actualizar_pedido", id: ped, estado: "EN_PROCESO" })).status, 409, "entregado no retrocede");
  assert.equal((await diana({ accion: "reportar_incidencia", id: ped, detalle: "El perfil pide código" })).estado, "INCIDENCIA");
  assert.equal((await sub({ accion: "actualizar_pedido", id: ped, estado: "RESUELTO", respuesta: "Se cambió el perfil" })).estado, "RESUELTO");
  const l = await diana({ accion: "listar_pedidos" });
  assert.equal(l.pedidos[0].historial.map((h) => h.estado).join(">"), "SOLICITADO>EN_PROCESO>ENTREGADO>INCIDENCIA>RESUELTO");
  assert.equal(l.conteo.RESUELTO, 1);
  await db.collection("alianza_pedidos").doc("otra-p").set({ allianceId: "otra", estado: "ENTREGADO" });
  assert.equal((await diana({ accion: "reportar_incidencia", id: "otra-p", detalle: "x" })).status, 404);
});

test("combos: costo agregado validado, ganancia 50/50 y cobro con combo usa la suma de costos", async () => {
  await sub({ accion: "fijar_costo_plataforma", plataforma: "Netflix", costo: "75" });
  await sub({ accion: "fijar_costo_plataforma", plataforma: "Spotify", costo: "30" });
  assert.equal((await diana({ accion: "guardar_combo", nombre: "Solo uno", items: ["Netflix"], precio: "100" })).status, 400);
  const c = await diana({ accion: "guardar_combo", nombre: "Combo Familia", items: ["Netflix", "Spotify"], precio: "190", campana: "Diciembre" });
  assert.equal(c.costoValidado, true); assert.equal(c.costo, "L105.00"); assert.equal(c.ganancia, "L85.00"); assert.equal(c.parteDiana, "L42.50");
  const sinCosto = await diana({ accion: "guardar_combo", nombre: "Combo Max", items: ["Netflix", "Max"], precio: "200" });
  assert.equal(sinCosto.costoValidado, false); assert.equal(sinCosto.ganancia, null);
  assert.equal((await sub({ accion: "guardar_combo", nombre: "x", items: ["a", "b"], precio: "1" })).status, 403);
  const r = await diana({ accion: "registrar_cobro", clienteId: ana, comboId: c.id, tipo: "nueva", canal: "whatsapp", precio: "190", fechaCobro: hoy, operationId: "op-p-cob01" });
  const x = (await diana({ accion: "listar_cobros", clienteId: ana })).cobros.find((k) => k.id === r.cobroId);
  assert.equal(x.plataforma, "Combo Familia"); assert.equal(x.costo, "L105.00"); assert.equal(x.costoVerificado, true); assert.equal(x.canal, "whatsapp");
  await diana({ accion: "archivar_combo", id: sinCosto.id });
  assert.deepEqual((await sub({ accion: "listar_combos" })).combos.map((k) => k.nombre), ["Combo Familia"]);
});

test("analítica: 6 meses, canales y comparación del mes contra el mismo tramo del anterior", async () => {
  await diana({ accion: "registrar_cobro", clienteId: ana, plataforma: "Netflix", tipo: "renovacion", canal: "facebook", precio: "150", fechaCobro: hoy, operationId: "op-p-cob02" });
  const a = await diana({ accion: "analitica" });
  assert.equal(a.porMes.length, 6); assert.equal(a.porMes[5].mes, hoy.slice(0, 7));
  assert.equal(a.porMes[5].cobrado, "L340.00"); assert.equal(a.porMes[5].nuevas, 1); assert.equal(a.porMes[5].renovaciones, 1);
  assert.equal(a.porMes[5].ganancia, "L80.00"); // 42.50 + 37.50
  assert.equal(a.comparacion.actual.cobrado, "L340.00"); assert.equal(a.comparacion.variacionCobrado, null, "sin base anterior no inventa %");
  assert.deepEqual(a.canales.map((k) => [k.canal, k.cobrado]), [["whatsapp", "L190.00"], ["facebook", "L150.00"]]);
});

test("reportes: cobros con totales del servidor, filtro por servicio, clientes y cortes", async () => {
  const r = await diana({ accion: "reporte", tipo: "cobros", desde: hoy, hasta: hoy });
  assert.equal(r.filas.length, 2); assert.deepEqual(r.totales, { precio: 340, costo: 180, ganancia: 160, diana: 80, sublicuentas: 80, sinCosto: 0 });
  assert.equal((await diana({ accion: "reporte", tipo: "cobros", plataforma: "netflix" })).filas.length, 1);
  const c = await sub({ accion: "reporte", tipo: "clientes" });
  assert.deepEqual([c.filas[0].codigo, c.filas[0].compras, c.filas[0].total], ["PUB-0001", 2, 340]);
  assert.deepEqual((await diana({ accion: "reporte", tipo: "cortes" })).filas, []);
  assert.equal((await diana({ accion: "reporte", tipo: "raro" })).status, 400);
});
