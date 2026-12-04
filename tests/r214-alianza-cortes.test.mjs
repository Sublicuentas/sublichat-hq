// R214 · ETAPA C Publinexthn — cobros, costos editables y cierre de corte con asiento en el libro (datos ficticios).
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

let juan, cobroMax, cobroPend;
test("costos: Sublicuentas fija y edita; Diana no puede", async () => {
  assert.equal((await sub({ accion: "fijar_costo_plataforma", plataforma: "Netflix", costo: "75" })).costo, "L75.00");
  assert.equal((await diana({ accion: "fijar_costo_plataforma", plataforma: "Netflix", costo: "1" })).status, 403);
  juan = (await diana({ accion: "crear_cliente", nombre: "Juan María (prueba)", operationId: "op-c-juan1" })).clienteId;
  assert.ok(juan);
});

test("Juan María: L150 − L75 = L75 → L37.50 cada parte; paga L112.50", async () => {
  const r = await diana({ accion: "registrar_cobro", clienteId: juan, plataforma: "Netflix", precio: "150", fechaCobro: "2026-11-05", operationId: "op-c-cob01" });
  assert.equal(r.status, 200, JSON.stringify(r));
  const rep = await diana({ accion: "registrar_cobro", clienteId: juan, plataforma: "Netflix", precio: "150", fechaCobro: "2026-11-05", operationId: "op-c-cob01" });
  assert.equal(rep.duplicado, true, "doble clic no duplica");
  const v = await diana({ accion: "ver_corte", periodoId: "2026-11-A" });
  assert.equal(v.resumen.utilidad, "L75.00"); assert.equal(v.resumen.parteDiana, "L37.50"); assert.equal(v.resumen.parteSublicuentas, "L37.50"); assert.equal(v.resumen.aPagar, "L112.50");
  assert.equal(ventasAlianza().length, 0, "mientras Diana no cierre, nada en el libro de Sublicuentas");
});

test("cobro sin costo bloquea el cierre; Sublicuentas lo edita con motivo; pendiente no cuenta; Diana no edita costos", async () => {
  cobroMax = (await diana({ accion: "registrar_cobro", clienteId: juan, plataforma: "Deezer", precio: "100", fechaCobro: "2026-11-10", operationId: "op-c-cob02" })).cobroId;
  cobroPend = (await diana({ accion: "registrar_cobro", clienteId: juan, plataforma: "Netflix", precio: "150", cobrado: false, operationId: "op-c-cob03" })).cobroId;
  const c = await diana({ accion: "cerrar_corte", periodoId: "2026-11-A" });
  assert.equal(c.status, 409); assert.match(c.error, /sin costo/); assert.equal(c.resumen.porVerificarCosto, 1);
  assert.equal((await diana({ accion: "editar_costo", cobroId: cobroMax, costo: "1", motivo: "x" })).status, 403);
  assert.equal((await sub({ accion: "editar_costo", cobroId: cobroMax, costo: "60" })).status, 400, "sin motivo no");
  assert.equal((await sub({ accion: "editar_costo", cobroId: cobroMax, costo: "60", motivo: "Costo de la cuenta Max de noviembre" })).costo, "L60.00");
  const v = await diana({ accion: "ver_corte", periodoId: "2026-11-A" });
  assert.equal(v.resumen.incluidos, 2); assert.equal(v.resumen.aPagar, "L192.50"); // 112.50 + (60 + 20)
  const sv = await sub({ accion: "registrar_cobro", clienteId: juan, plataforma: "Netflix", precio: "150", operationId: "op-c-sub01" });
  assert.equal(sv.status, 200); // R217 · Sublicuentas vende por Diana: queda pendiente de pago, no entra al corte
  assert.equal((await diana({ accion: "ver_corte", periodoId: "2026-11-A" })).resumen.aPagar, "L192.50");
});

test("no se cierra antes de su fecha; fecha futura rechazada", async () => {
  const hoy = M.hoyHN(); const [y, m] = hoy.split("-").map(Number);
  const sig = m === 12 ? `${y + 1}-01-A` : `${y}-${String(m + 1).padStart(2, "0")}-A`;
  assert.equal((await diana({ accion: "cerrar_corte", periodoId: sig })).status, 409);
  assert.equal((await diana({ accion: "registrar_cobro", clienteId: juan, plataforma: "Netflix", precio: "150", fechaCobro: "2099-01-01", operationId: "op-c-fut01" })).status, 400);
});

test("Diana cierra el corte: entra UNA venta pendiente de cobro al libro, sin tocar bancos; repetir no duplica", async () => {
  const ing0 = ingresos().length;
  const c = await diana({ accion: "cerrar_corte", periodoId: "2026-11-A" });
  assert.equal(c.status, 200, JSON.stringify(c)); assert.equal(c.aPagar, "L192.50"); assert.equal(c.libro.estado, "asentado", JSON.stringify(c.libro));
  const vs = ventasAlianza(); assert.equal(vs.length, 1); assert.equal(vs[0][1].monto, 192.5); assert.equal(vs[0][1].allianceId, "publinexthn");
  const cxc = db.store.get(`cuentas_por_cobrar/${c.libro.cuentaPorCobrarId}`);
  assert.equal(cxc.saldoPendiente, 192.5); assert.equal(cxc.corteAlianzaId, "publinexthn_2026-11-A"); assert.equal(cxc.clienteNombre, "Publinexthn");
  assert.equal(ingresos().length, ing0, "no entra dinero a bancos hasta que Sublicuentas registre el pago real");
  assert.equal((await diana({ accion: "cerrar_corte", periodoId: "2026-11-A" })).duplicado, true);
  assert.equal((await sub({ accion: "reintentar_libro", periodoId: "2026-11-A" })).libro.estado, "asentado");
  assert.equal(ventasAlianza().length, 1, "nunca entra dos veces");
});

test("corte cerrado es fijo: instantánea íntegra, costo no se edita, cobros no se reconfirman; pendiente sigue fuera", async () => {
  const v = await sub({ accion: "ver_corte", periodoId: "2026-11-A" });
  assert.equal(v.estado, "CERRADO"); assert.equal(v.integra, true); assert.equal(v.instantanea.totales.saldoCentavos, 19250);
  assert.equal((await sub({ accion: "editar_costo", cobroId: cobroMax, costo: "1", motivo: "x" })).status, 409);
  const lote = await diana({ accion: "confirmar_cobros", ids: [cobroPend, cobroMax], fechaCobro: "2026-11-20" });
  assert.equal(lote.confirmados, 1); assert.equal(lote.ignorados, 1);
  assert.equal((await diana({ accion: "confirmar_cobros", ids: [cobroMax, cobroPend], fechaCobro: "2026-11-20" })).duplicado, true, "mismo lote, otro orden: no duplica");
  const cob = (await diana({ accion: "listar_cobros", periodoId: "2026-11-B" })).cobros;
  assert.equal(cob.length, 1); assert.equal(cob[0].cobrado, true);
});

test("pérdida: no cierra hasta que Sublicuentas la revisa; Diana carga su mitad de la pérdida", async () => {
  await diana({ accion: "registrar_cobro", clienteId: juan, plataforma: "Netflix", precio: "50", fechaCobro: "2026-10-20", operationId: "op-c-per01" });
  const c = await diana({ accion: "cerrar_corte", periodoId: "2026-10-B" });
  assert.equal(c.status, 409); assert.match(c.error, /pérdida/);
  assert.equal((await diana({ accion: "revisar_perdida", periodoId: "2026-10-B", nota: "x" })).status, 403);
  await sub({ accion: "revisar_perdida", periodoId: "2026-10-B", nota: "Precio de promoción acordado" });
  const ok = await diana({ accion: "cerrar_corte", periodoId: "2026-10-B" });
  assert.equal(ok.status, 200, JSON.stringify(ok)); assert.equal(ok.aPagar, "L62.50"); // costo 75 + (−25 / 2)
});

test("Diana reporta su pago; Sublicuentas ve los cortes de la alianza", async () => {
  assert.equal((await diana({ accion: "reportar_pago", periodoId: "2026-11-A", monto: "192.50", fecha: "2026-11-16", referencia: "Transferencia prueba" })).reportado, "L192.50");
  const l = await sub({ accion: "listar_cortes" });
  assert.deepEqual(l.cortes.map((x) => [x.periodoId, x.aPagar, x.libro]), [["2026-11-A", "L192.50", "asentado"], ["2026-10-B", "L62.50", "asentado"]]);
  assert.equal(l.cortes[0].reportado, "L192.50");
  assert.equal((await diana({ accion: "listar_cortes", allianceId: "otra" })).cortes.length, 2, "Diana siempre ve los suyos");
});
