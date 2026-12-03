// R220 · Decisiones 29/11 (pérdidas a la mitad, cupos vacíos 50/50, costos fijos que Diana paga completos) + ETAPA G: medios de pago autorizados y ficha con la marca Publinexthn (datos ficticios).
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
      let docs = [...store.entries()].filter(([k]) => k.startsWith(`${col}/`) && !k.slice(col.length + 1).includes("/")).map(([k, d]) => ({ id: k.slice(col.length + 1), ref: docRef(col, k.slice(col.length + 1)), data: () => structuredClone(d), _d: d }));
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


const portal = require("../api/portal-cliente.js");
const { __r220, default: acceso } = await import("../api/acceso.js");
const { default: sorteos } = await import("../api/sorteos.js");
const hoy = M.hoyHN();
async function get(handler, query) { let status = 200, out; const res = { setHeader() {}, status(s) { status = s; return this; }, json(x) { out = x; return this; }, end() { return this; } }; await handler({ method: "GET", headers: {}, query, socket: {} }, res); return { status, ...out }; }

test("motor: costo fijo lo paga Diana completo aunque no venda; cupos vacíos se reparten 50/50", () => {
  const sinVentas = M.calcularCorte({ periodoId: "2026-11-A", movimientos: [], cargos: [{ id: "f", reparto: "diana", costoCentavos: 30000 }] });
  assert.equal(sinVentas.saldoCentavos, 30000); assert.equal(sinVentas.utilidadCentavos, 0); assert.equal(sinVentas.conPerdida, false);
  const r = M.calcularCorte({ periodoId: "2026-11-A", movimientos: [{ id: "a", clienteId: "c", ingresoCentavos: 15000, costoCentavos: 7500, cobroConfirmado: true, costoVerificado: true, fechaCobro: "2026-11-05" }], cargos: [{ id: "o", reparto: "50/50", costoCentavos: 4000 }] });
  assert.deepEqual([r.costosCentavos, r.utilidadCentavos, r.dianaCentavos, r.sublicuentasCentavos, r.saldoCentavos], [11500, 3500, 1750, 1750, 13250]);
  const i = M.instantanea(r, { aprobadoPor: "x", aprobadoAt: "y" }); assert.equal(i.cargos.length, 1); assert.equal(M.verificarInstantanea(i), true);
});

let cli, ped;
test("API: costo fijo y cupos vacíos entran al corte; Diana no puede ponerlos; se cierra aunque solo haya fijos", async () => {
  assert.equal((await diana({ accion: "guardar_fijo", plataforma: "Netflix VIP", costo: "300" })).status, 403);
  const f = await sub({ accion: "guardar_fijo", plataforma: "Netflix VIP", cuentaRef: "VIP #3", costo: "300", desde: "2026-10-01" });
  assert.ok(f.id);
  const vacio = await sub({ accion: "agregar_cupos_vacios", periodoId: "2026-10-B", plataforma: "Disney+", cuentaRef: "Disney #7", cupos: 2, costoCupo: "45" });
  assert.equal(vacio.costo, "L90.00"); assert.equal(vacio.parteDiana, "L45.00");
  const v = await diana({ accion: "ver_corte", periodoId: "2026-10-B" });
  assert.equal(v.resumen.costosFijosDiana, "L300.00"); assert.equal(v.resumen.cuposVacios, "L90.00");
  assert.equal(v.resumen.aPagar, "L345.00"); // 300 fijo + 90 cupos − 45 (mitad de la pérdida de Diana)
  assert.equal(v.resumen.conPerdida, true);
  assert.equal((await diana({ accion: "cerrar_corte", periodoId: "2026-10-B" })).status, 409, "pérdida: Sublicuentas la revisa");
  await sub({ accion: "revisar_perdida", periodoId: "2026-10-B", nota: "Cupos vacíos de octubre" });
  const c = await diana({ accion: "cerrar_corte", periodoId: "2026-10-B" });
  assert.equal(c.status, 200, JSON.stringify(c)); assert.equal(c.aPagar, "L345.00");
  assert.equal((await sub({ accion: "agregar_cupos_vacios", periodoId: "2026-10-B", plataforma: "Disney+", cupos: 1, costoCupo: "45" })).status, 409, "corte cerrado no cambia");
  await sub({ accion: "quitar_fijo", id: f.id });
  const futuro = await diana({ accion: "ver_corte", periodoId: "2027-01-A" });
  assert.equal(futuro.resumen.costosFijosDiana, "L0.00", "quitado: ya no se cobra");
});

test("medios de pago: solo con autorización de Diana; nunca números de identidad; bitácora enmascarada", async () => {
  const m = [{ nombre: "Tigo Money", cuenta: "9999-0000", titular: "Diana (prueba)" }, { nombre: "Banco Atlántida", cuenta: "1234567890", titular: "Otra persona (prueba)", terceros: true }];
  assert.equal((await diana({ accion: "guardar_medios_pago", medios: m })).status, 400, "sin autorización no");
  assert.equal((await diana({ accion: "guardar_medios_pago", medios: [{ nombre: "Banco", cuenta: "0801-1990-12345", titular: "x" }], autorizo: true })).status, 400, "identidad no");
  assert.equal((await sub({ accion: "guardar_medios_pago", medios: m, autorizo: true })).status, 403);
  assert.equal((await diana({ accion: "guardar_medios_pago", medios: m, autorizo: true })).autorizado, true);
  const aud = [...db.store.values()].filter((a) => a.accion === "guardar_medios_pago").pop();
  assert.doesNotMatch(JSON.stringify(aud), /1234567890|9999-0000/); assert.match(JSON.stringify(aud), /••••7890/);
});

test("entregar con acceso: va a la ficha (no al pedido, avisos ni bitácora); ficha con marca, medios de Diana, sin sorteos ni promociones", async () => {
  cli = (await diana({ accion: "crear_cliente", nombre: "Juan María (prueba)", telefono: "9999-1111", operationId: "op-g-cli01" })).clienteId;
  ped = (await diana({ accion: "crear_pedido", clienteId: cli, plataforma: "Netflix", tipo: "nueva", operationId: "op-g-ped01" })).pedidoId;
  assert.equal((await diana({ accion: "entregar_servicio", pedidoId: ped, correo: "a@prueba.test", clave: "Clave123", vence: "2026-12-28" })).status, 403);
  const e = await sub({ accion: "entregar_servicio", pedidoId: ped, correo: "cuenta@prueba.test", clave: "ClaveFicticia9", perfil: "Juan", pin: "1234", dispositivo: "cel", vence: "2026-12-28", cuentaRef: "Netflix #12" });
  assert.equal(e.entregado, true); assert.ok(e.token);
  const sinClave = [...db.store.entries()].filter(([k]) => !k.startsWith("alianza_clientes/"));
  assert.ok(!JSON.stringify(sinClave).includes("ClaveFicticia9"), "la clave solo vive en la ficha del cliente");
  assert.equal((await sub({ accion: "entregar_servicio", pedidoId: ped, correo: "x", clave: "y", vence: "2026-12-28" })).status, 409, "no se entrega dos veces");
  const f = await diana({ accion: "ficha_cliente", id: cli });
  assert.equal(f.token, e.token); assert.deepEqual(f.servicios, [{ plataforma: "Netflix", vence: "28/12/2026", conAcceso: true }]);
  assert.ok(!JSON.stringify(await diana({ accion: "ver_cliente", id: cli })).includes("ClaveFicticia9"), "el portal nunca devuelve la clave");
  const [st, pub] = await __r220.fichaAlianza(db, db.store.get(`enlaces/${e.token}`));
  assert.equal(st, 200); assert.equal(pub.marca.nombre, "Publinexthn"); assert.equal(pub.marca.lema, "Tu pantalla, tu mundo");
  // Misma política de entrega que las fichas de Sublicuentas (Netflix en celular: correo + PIN, sin clave).
  assert.deepEqual([pub.servicios[0].modo, pub.servicios[0].correo, pub.servicios[0].clave, pub.servicios[0].pin], ["codigo", "cuenta@prueba.test", "", "1234"]);
  assert.equal(pub.vendedor, "Publinexthn"); assert.equal(pub.fidelidad, null);
  const h = await get(acceso, { token: e.token }); // el endpoint público completo /c/{token}
  assert.equal(h.status, 200); assert.equal(h.marca.id, "publinexthn"); assert.equal(h.servicios.length, 1);
  const p = await get(portal, { token: e.token });
  assert.equal(p.secciones.pagos, true); assert.equal(p.secciones.promociones, false); assert.equal(p.secciones.sorteos, true); // R251 · la sección Sorteos siempre se ve (vacía si no hay sorteo publicado)
  assert.deepEqual(p.metodosPago.map((x) => x.cuenta), ["9999-0000", "1234567890"]);
  const so = await get(sorteos, { token: e.token }); assert.equal(so.habilitado, true); assert.deepEqual(so.sorteos, [], "nunca sorteos de Sublicuentas (R221: solo los publicados de su alianza); R251: la sección se ve vacía");
});

test("renovación con vence actualiza la misma ficha; cambiar enlace apaga el anterior; otra alianza no se ve", async () => {
  await diana({ accion: "registrar_cobro", clienteId: cli, plataforma: "Netflix", tipo: "renovacion", precio: "150", fechaCobro: hoy, vence: "2027-01-28", operationId: "op-g-ren01" });
  assert.equal((await diana({ accion: "ficha_cliente", id: cli })).servicios[0].vence, "28/01/2027");
  const viejo = (await diana({ accion: "ficha_cliente", id: cli })).token;
  const r = await diana({ accion: "revocar_ficha", id: cli });
  assert.notEqual(r.token, viejo); assert.equal(db.store.get(`enlaces/${viejo}`).activo, false);
  await db.collection("alianza_clientes").doc("otra-x").set({ allianceId: "otra", nombre: "x", servicios: [{ plataforma: "netflix", fechaRenovacion: "28/12/2026", correo: "o@x", clave: "z" }] });
  const [st] = await __r220.fichaAlianza(db, { allianceId: "publinexthn", clienteId: "otra-x" }); assert.equal(st, 404);
});
