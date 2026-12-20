// R274 · Diana agrega cuentas suyas (correo/clave) a la ficha; las ventas sin cuenta se ligan y Sublicuentas les pone costo (datos ficticios).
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



import fs from "node:fs";
const leer = (f) => fs.readFileSync(new URL("../" + f, import.meta.url), "utf8");
const hoyHN = new Date(Date.now() - 6 * 36e5).toISOString().slice(0, 10);
const cobros = (cli) => [...db.store.entries()].filter(([k, v]) => k.startsWith("alianza_cobros/") && v.clienteId === cli).map(([k, v]) => ({ id: k.split("/")[1], ...v }));

test("caso Nicolle: venta «Netflix» sin cuenta queda sin costo; al agregar su VIP se liga y con costo de cuenta se desbloquea", async () => {
  const cli = (await diana({ accion: "crear_cliente", nombre: "Nicolle Prueba", operationId: "op-r274-c1" })).clienteId;
  const v = await diana({ accion: "registrar_cobro", clienteId: cli, plataforma: "Netflix", precio: "150", banco: "BAC", cobrado: true, fechaCobro: hoyHN, operationId: "op-r274-v1" });
  assert.equal(v.ok, true, JSON.stringify(v));
  assert.equal(cobros(cli)[0].costoVerificado, false);
  const lc = await sub({ accion: "listar_cobros" }); assert.equal(lc.cobros.find((x) => x.id === v.cobroId).cuenta, "");
  const a = await diana({ accion: "agregar_servicio", clienteId: cli, plataforma: "Netflix VIP", correo: "Nico@Ejemplo.test", clave: "secreta1", perfil: "Nico", pin: "1234", operationId: "op-r274-a1" });
  assert.equal(a.ok, true, JSON.stringify(a)); assert.equal(a.ligados, 1); assert.equal(a.conCosto, false);
  const c1 = cobros(cli)[0]; assert.equal(c1.cuentaCorreo, "nico@ejemplo.test"); assert.equal(c1.plataforma, "Netflix VIP"); assert.equal(c1.plataformaAntes, "Netflix");
  const ficha = db.store.get(`alianza_clientes/${cli}`); assert.equal(ficha.servicios[0].origenEntrega, "diana"); assert.equal(ficha.servicios[0].pinPerfil, "1234");
  const av = [...db.store.values()].filter((x) => x.tipo === "cuenta_agregada"); assert.ok(av.length); assert.doesNotMatch(JSON.stringify(av), /secreta1/);
  const f = await sub({ accion: "fijar_costo_cuenta", plataforma: "Netflix VIP", correo: "nico@ejemplo.test", costo: "80" });
  assert.equal(f.ok, true); assert.equal(f.cobrosConCosto, 1);
  const c2 = cobros(cli)[0]; assert.equal(c2.costoVerificado, true); assert.equal(c2.costoCentavos, 8000); assert.equal(c2.costoOrigen, "cuenta");
  const dup = await diana({ accion: "agregar_servicio", clienteId: cli, plataforma: "Netflix VIP", correo: "nico@ejemplo.test", operationId: "op-r274-a2" });
  assert.equal(dup.status, 400); assert.match(dup.error, /ya tiene esa cuenta/);
  const sv = await diana({ accion: "servicios_cliente", id: cli }); assert.equal(sv.servicios[0].editable, true);
});

test("venta nueva con la cuenta incluida (correo y clave en el mismo formulario)", async () => {
  const cli = (await diana({ accion: "crear_cliente", nombre: "Soraya Prueba", operationId: "op-r274-c2" })).clienteId;
  await sub({ accion: "fijar_costo_cuenta", plataforma: "HBO Max", correo: "hbo.soraya@ejemplo.test", costo: "45" });
  const v = await diana({ accion: "registrar_cobro", clienteId: cli, plataforma: "HBO Max", precio: "120", banco: "BAC", cobrado: true, fechaCobro: hoyHN, cuenta: { correo: "hbo.soraya@ejemplo.test", clave: "k", perfil: "Sora" }, operationId: "op-r274-v2" });
  assert.equal(v.ok, true, JSON.stringify(v));
  const ficha = db.store.get(`alianza_clientes/${cli}`); assert.equal(ficha.servicios.length, 1); assert.equal(ficha.servicios[0].correo, "hbo.soraya@ejemplo.test");
  const c = cobros(cli)[0]; assert.equal(c.cuentaCorreo, "hbo.soraya@ejemplo.test");
  const mal = await diana({ accion: "registrar_cobro", clienteId: cli, plataforma: "HBO Max", precio: "120", banco: "BAC", cobrado: true, fechaCobro: hoyHN, cuenta: { correo: "no-es-correo" }, operationId: "op-r274-v3" });
  assert.equal(mal.status, 400);
});

test("pantallas: portal con «Agregar cuenta suya» y correo en la venta; HQ muestra cuenta y botón «Poner costo» en Cortes", () => {
  const w = leer("alianza-web.js"); assert.match(w, /data-sv-nueva/); assert.match(w, /api\('agregar_servicio'/); assert.match(w, /id="fCtaBox"/); assert.match(w, /entregaCompraId : undefined, cuenta \}/);
  const h = leer("alianzas-web.js"); assert.match(h, /function sinCostoHtml/); assert.match(h, /Poner costo<\/button>/); assert.match(h, /sin cuenta: Diana debe agregar el correo/);
  assert.match(leer("index.html"), /alianzas-web\.js\?v=2026121[89]-r2[78][0-9]|20261220-r2[78][0-9]/); assert.match(leer("alianza.html"), /alianza-web\.js\?v=r2[78][0-9]/);
});
