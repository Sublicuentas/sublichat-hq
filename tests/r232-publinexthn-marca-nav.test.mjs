// R232 · Publinexthn: logo y personaje editables (web, APK y ficha), sin pintar encima al cambiar rápido de sección, periodo visible, bola de mouse pequeña (datos ficticios).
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
const { default: sorteos } = await import("../api/sorteos.js");
const hoy = M.hoyHN();
const dia = (n) => { const d = new Date(hoy + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
async function get(handler, query) { let status = 200, out; const res = { setHeader() {}, status(s) { status = s; return this; }, json(x) { out = x; return this; }, end() { return this; } }; await handler({ method: "GET", headers: {}, query, socket: {} }, res); return { status, ...out }; }
import fs from "node:fs";
const leer = (f) => fs.readFileSync(new URL("../" + f, import.meta.url), "utf8");
const PNG = "data:image/png;base64," + Buffer.from("89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8ffff3f0005fe02fea7d6a5b80000000049454e44ae426082", "hex").toString("base64");
async function getMarca(q) { let st = 200, hdr = {}, body; const res = { setHeader(k, v) { hdr[k] = v; }, status(s) { st = s; return this; }, end(b) { body = b; return this; }, json(x) { body = x; return this; } }; await alianza({ method: "GET", headers: {}, query: q }, res); return { st, hdr, body }; }

test("logo y personaje: Diana los cambia; se sirven por URL; validaciones; volver al original", async () => {
  assert.equal((await diana({ accion: "guardar_marca", logo: "data:text/html;base64,PHNjcmlwdD4=" })).status, 400, "solo imágenes");
  assert.equal((await diana({ accion: "guardar_marca", logo: "data:image/png;base64," + "A".repeat(430000) })).status, 400, "muy pesada");
  assert.equal((await diana({ accion: "guardar_marca" })).status, 400);
  const r = await diana({ accion: "guardar_marca", logo: PNG, personaje: PNG }); assert.deepEqual(r.guardado, ["logo", "personaje"]);
  const v = await diana({ accion: "ver_marca" }); assert.match(v.logo, /^\/api\/alianza\?marca=publinexthn&img=logo&v=/); assert.match(v.personaje, /img=personaje/);
  const g = await getMarca({ marca: "publinexthn", img: "logo" }); assert.equal(g.st, 200); assert.equal(g.hdr["Content-Type"], "image/png"); assert.ok(Buffer.isBuffer(g.body) && g.body.length > 20);
  assert.equal((await getMarca({ marca: "otra", img: "logo" })).st, 404); assert.equal((await getMarca({ marca: "publinexthn", img: "clave" })).st, 404);
  const aud = [...db.store.values()].filter((a) => a.accion === "guardar_marca").pop(); assert.doesNotMatch(JSON.stringify(aud), /base64/);
  assert.equal((await sub({ accion: "guardar_marca", logo: null })).guardado[0], "logo", "Sublicuentas también puede, por ella");
  assert.equal((await diana({ accion: "ver_marca" })).logo, "", "el logo volvió al original");
});

test("la ficha del cliente sale con el personaje que subió Diana", async () => {
  const { __r220 } = await import("../api/acceso.js");
  const cli = (await diana({ accion: "crear_cliente", nombre: "Ficha Marca (prueba)", operationId: "op-r232-c1" })).clienteId;
  db.store.set(`alianza_clientes/${cli}`, { ...db.store.get(`alianza_clientes/${cli}`), servicios: [{ plataforma: "netflix", fechaRenovacion: "20/12/2026", compraId: "x1" }] });
  const [st, f] = await __r220.fichaAlianza(db, { allianceId: "publinexthn", clienteId: cli });
  assert.equal(st, 200); assert.match(f.marca.personaje, /^\/api\/alianza\?marca=publinexthn&img=personaje/); assert.equal(f.marca.logo, "/assets/alianza/publinexthn-logo.jpg");
});

test("portal: no pinta una sección vieja encima de la nueva; periodo visible; logo editable; bola pequeña", () => {
  const js = leer("alianza-web.js"), css = leer("alianza-web.css");
  assert.ok((js.match(/if \(yo !== navSeq\) return;/g) || []).length >= 13, "cada sección revisa que sigue siendo la actual");
  assert.match(js, /navSeq\+\+;/); assert.match(js, /id="azRango"/); assert.match(js, /data-subir="logo"/); assert.match(js, /function achicarImagen/);
  assert.match(css, /#azCursor\{width:22px;height:22px/);
  assert.match(leer("ui-eduna.js"), /function efectosMouse/); assert.match(leer("ui-eduna.css"), /html\.tema-eduna #eduCursor\{position:fixed/);
});
