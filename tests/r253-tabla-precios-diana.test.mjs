// R253 · Plan nuevo de Diana: tabla de precios. Por cada venta le da a Sublicuentas el precio de tabla (× meses o por plan); la ganancia es de ella (datos ficticios).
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
const cli = (await diana({ accion: "crear_cliente", nombre: "Gabriel (prueba)", operationId: "op-r253-cli1" })).clienteId;
const hoy = M.hoyHN();
const sumarMes = (n) => { const d = new Date(hoy + "T12:00:00Z"); d.setUTCMonth(d.getUTCMonth() + n); return d.toISOString().slice(0, 10); };
const vender = (plat, precio, meses, op, extra = {}) => diana({ accion: "registrar_cobro", clienteId: cli, plataforma: plat, precio, banco: "Tigo Money", vence: sumarMes(meses), meses, cobrado: true, fechaCobro: hoy, operationId: op, ...extra });
const corte = async () => (await diana({ accion: "ver_corte" })).resumen;
const cobro = async (id) => (await diana({ accion: "listar_cobros" })).cobros.find((x) => x.id === id);

test("Canva L70 un mes: Diana le da L30 a Sublicuentas y le quedan L40", async () => {
  const r = await vender("Canva Edu", "70", 12, "op-r253-c1"); // activación: una vez, aunque dure el año assert.equal(r.ok, true, JSON.stringify(r));
  const c = await cobro(r.cobroId);
  assert.equal(c.deTabla, true); assert.equal(c.paraSublicuentas, "L30.00"); assert.equal(c.miGanancia, "L40.00");
  assert.equal(c.costoRealCentavos, undefined, "Diana nunca ve el costo real de Sublicuentas");
  const k = await corte(); assert.equal(k.aPagar, "L30.00"); assert.equal(k.parteDiana, "L40.00"); assert.equal(k.parteSublicuentas, "L0.00");
});

test("perfiles por mes (HBO 3 meses = L90); activaciones una vez (Office, Open English, Gemini); ViX plan 3 meses = L50", async () => {
  const h = await vender("HBO Max", "240", 3, "op-r253-h3"); assert.equal((await cobro(h.cobroId)).paraSublicuentas, "L90.00");
  const v = await vender("ViX", "120", 3, "op-r253-v3"); assert.equal((await cobro(v.cobroId)).paraSublicuentas, "L50.00");
  const o = await vender("Office 2021", "350", 12, "op-r253-o1"); assert.equal((await cobro(o.cobroId)).paraSublicuentas, "L200.00");
  const oe = await vender("Open English", "300", 3, "op-r253-oe"); assert.equal((await cobro(oe.cobroId)).paraSublicuentas, "L110.00");
  const ge = await vender("Gemini Plus", "150", 2, "op-r253-ge"); assert.equal((await cobro(ge.cobroId)).paraSublicuentas, "L69.00", "IA: por activación");
  const ol = await vender("Oleada TV 3 pantallas", "180", 1, "op-r253-ol3"); assert.equal((await cobro(ol.cobroId)).paraSublicuentas, "L120.00");
  const mc = await vender("McAfee 1 dispositivo", "250", 12, "op-r253-mc1"); assert.equal((await cobro(mc.cobroId)).paraSublicuentas, "L150.00");
});

test("Netflix VIP: cuenta de L70 → L75; cuenta de L76 → L80 (por mes)", async () => {
  await sub({ accion: "fijar_costo_plataforma", plataforma: "Netflix VIP", costo: "70" });
  const a = await vender("Netflix VIP", "150", 1, "op-r253-vip1"); assert.equal((await cobro(a.cobroId)).paraSublicuentas, "L75.00");
  await sub({ accion: "fijar_costo_plataforma", plataforma: "Netflix VIP", costo: "76" });
  const b = await vender("Netflix VIP", "300", 2, "op-r253-vip2"); assert.equal((await cobro(b.cobroId)).paraSublicuentas, "L160.00");
});

test("cotizar mientras llena la venta; Sublicuentas cambia un precio (Diana no puede)", async () => {
  const q = await diana({ accion: "cotizar_tabla", clienteId: cli, plataforma: "Spotify", meses: 2, precio: "220" });
  assert.equal(q.enTabla, true); assert.equal(q.paraSublicuentas, "L160.00"); assert.equal(q.miGanancia, "L60.00");
  assert.equal((await diana({ accion: "cotizar_tabla", plataforma: "Netflix", meses: 1 })).enTabla, false);
  assert.equal((await diana({ accion: "fijar_precio_diana", producto: "spotify", precio: "90" })).status, 403);
  const t = await sub({ accion: "fijar_precio_diana", producto: "spotify", precio: "90" }); assert.equal(t.ok, true);
  assert.equal(t.productos.find((x) => x.producto === "spotify").precio, "L90.00");
  assert.equal((await diana({ accion: "ver_tabla_diana" })).productos.find((x) => x.producto === "spotify").precio, "L90.00");
});

test("sin cupos vacíos ni costos fijos en el corte con la tabla", async () => {
  const k = await corte(); assert.equal((k.cargos || []).length, 0);
});

test("pantallas: Diana ve «Mi tabla de precios Sublicuentas» y en la venta «Le da a Sublicuentas / Su ganancia»", async () => {
  const fs = await import("node:fs");
  const w = fs.readFileSync(new URL("../alianza-web.js", import.meta.url), "utf8");
  assert.match(w, /Mi tabla de precios Sublicuentas/); assert.match(w, /cotizar_tabla/); assert.match(w, /Le da a Sublicuentas/); assert.match(w, /meses: mesesSel\(\)/);
  const a = fs.readFileSync(new URL("../alianzas-web.js", import.meta.url), "utf8");
  assert.match(a, /Tabla de precios de Diana/); assert.match(a, /fijar_precio_diana/);
});
