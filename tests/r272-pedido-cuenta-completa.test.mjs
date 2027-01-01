// R272 · Diana pide cuentas completas (Disney, HBO, Prime, Crunchyroll…) y Sublicuentas las entrega con precio y fecha (datos ficticios).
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

test("portal: el catálogo trae cuentas completas de Disney, HBO, Prime, Crunchyroll y más; «Para mí» y sin dispositivo", () => {
  const w = leer("alianza-web.js");
  for (const n of ["Netflix", "Disney Premium", "HBO Max", "Prime Video", "Paramount+", "Crunchyroll", "ViX", "Viki Rakuten"]) assert.ok(w.includes(`['${n}', `), n);
  assert.match(w, /n \+ ' \(cuenta completa\)'/);
  assert.match(w, /value="__yo" hidden/); assert.match(w, /cuentaCompleta: cc/); assert.match(w, /!disp && !cc/);
  assert.match(leer("alianza.html"), /alianza-web\.js\?v=r2[789][0-9]/);
});

test("pedido de cuenta completa: para ella (sin cliente) o para un cliente; perfil normal sigue pidiendo cliente", async () => {
  const yo = await diana({ accion: "crear_pedido", plataforma: "Disney Premium (cuenta completa)", tipo: "nueva", dispositivo: "", cuentaCompleta: true, operationId: "op-r272-yo-1" });
  assert.equal(yo.ok, true, JSON.stringify(yo));
  const p = db.store.get(`alianza_pedidos/${yo.pedidoId}`); assert.equal(p.cuentaCompleta, true); assert.equal(p.clienteId, ""); assert.match(p.clienteNombre, /Para Diana/);
  const cli = (await diana({ accion: "crear_cliente", nombre: "Lola Ficticia", operationId: "op-r272-cli" })).clienteId;
  const pc = await diana({ accion: "crear_pedido", clienteId: cli, plataforma: "Crunchyroll (cuenta completa)", tipo: "nueva", operationId: "op-r272-cli-1" });
  assert.equal(pc.ok, true); assert.equal(db.store.get(`alianza_pedidos/${pc.pedidoId}`).cuentaCompleta, true);
  const mal = await diana({ accion: "crear_pedido", plataforma: "HBO Max", tipo: "nueva", dispositivo: "TV", operationId: "op-r272-mal-1" });
  assert.equal(mal.status, 404, "un perfil sin cliente no pasa");
  const ls = await sub({ accion: "listar_pedidos" }); assert.equal(ls.pedidos.find((x) => x.id === yo.pedidoId).cuentaCompleta, true);
});

test("Sublicuentas entrega el pedido: queda como cuenta completa de Diana (precio y fecha) y el pedido pasa a Entregado", async () => {
  const yo = await diana({ accion: "crear_pedido", plataforma: "HBO Max (cuenta completa)", cuentaCompleta: true, operationId: "op-r272-ent-1" });
  assert.equal((await diana({ accion: "guardar_cuenta_completa", pedidoId: yo.pedidoId, plataforma: "HBO Max", correo: "hbo@ejemplo.test", capacidad: 5, precio: "300", vence: "2027-01-18" })).status, 403, "Diana no se la entrega sola");
  const r = await sub({ accion: "guardar_cuenta_completa", pedidoId: yo.pedidoId, plataforma: "HBO Max", correo: "HBO@ejemplo.test", clave: "k1", capacidad: 5, precio: "300", vence: "2027-01-18" });
  assert.equal(r.ok, true, JSON.stringify(r));
  const cta = db.store.get(`alianza_cuentas/${r.id}`); assert.equal(cta.correo, "hbo@ejemplo.test"); assert.equal(cta.precioCentavos, 30000); assert.equal(cta.fechaRenovacion, "2027-01-18");
  const p = db.store.get(`alianza_pedidos/${yo.pedidoId}`); assert.equal(p.estado, "ENTREGADO"); assert.equal(p.cuentaCompletaId, r.id); assert.doesNotMatch(p.cuentaRef, /k1/);
  const av = [...db.store.values()].filter((x) => x.tipo === "cuenta_completa" && x.ref === r.id); assert.ok(av.length && /Pedido PED-/.test(av[0].texto)); assert.doesNotMatch(JSON.stringify(av), /k1/);
  const otra = await sub({ accion: "guardar_cuenta_completa", pedidoId: yo.pedidoId, plataforma: "HBO Max", correo: "hbo2@ejemplo.test", capacidad: 5, precio: "300", vence: "2027-01-18" });
  assert.equal(otra.status, 409, "un pedido entregado no se entrega dos veces");
  const mis = await diana({ accion: "cuentas_completas" }); assert.ok(mis.cuentas.some((c) => c.id === r.id), "aparece en «Mis cuentas» de Diana");
});

test("HQ: el pedido de cuenta completa se entrega con formulario de precio y fecha", () => {
  const w = leer("alianzas-web.js");
  assert.match(w, /data-al-ccent=/); assert.match(w, /api\('guardar_cuenta_completa', bk\)/);
  assert.match(leer("index.html"), /alianzas-web\.js\?v=20261[0-9]{3}-r2[78][0-9]/);
});

test("R273 · buscador en Cuentas completas: filtra sin repintar y busca por cliente", async () => {
  const w = leer("alianzas-web.js");
  assert.match(w, /data-cc-q/); assert.match(w, /matches\('\[data-cc-q\]'\)\) \{ ccQ = e\.target\.value; ccFiltrar\(\)/);
  assert.match(w, /data-ccg="c" data-ccq=/); assert.match(w, /data-ccg="d" data-ccq=/);
  assert.match(leer("index.html"), /alianzas-web\.js\?v=20261[0-9]{3}-r2[78][0-9]/);
  const cli = (await diana({ accion: "crear_cliente", nombre: "Rita Buscable", operationId: "op-r273-cli" })).clienteId;
  db.store.set(`alianza_clientes/${cli}`, { ...db.store.get(`alianza_clientes/${cli}`), servicios: [{ plataforma: "Netflix VIP", plataformaNombre: "Netflix VIP", correo: "busca@ejemplo.test", clave: "z" }] });
  const r = await sub({ accion: "cuentas_completas" });
  const d = r.detectadas.find((x) => x.correo === "busca@ejemplo.test"); assert.ok(d); assert.equal(d.clientes[0].nombre, "Rita Buscable"); assert.match(d.clientes[0].codigo, /^PUB-/);
});
