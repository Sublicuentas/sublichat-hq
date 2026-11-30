// R218 · ETAPA E — enlace de Telegram de la alianza y avisos para el bot (datos ficticios).
import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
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


import crypto from "node:crypto";
process.env.ALIANZA_INICIO_PUBLINEXTHN = process.env.ALIANZA_INICIO_PUBLINEXTHN || '2000-01-01'; // R228 · estas pruebas no dependen de la fecha real de inicio (01/12/2026)
const avisos = () => [...db.store.entries()].filter(([k]) => k.startsWith("alianza_avisos/")).map(([, v]) => v);
test("enlace de Telegram: solo Diana lo genera, de un uso y se guarda solo su huella", async () => {
  await db.collection("sala_config").doc("telegram").set({ botUsername: "SublicuentasBot" });
  assert.equal((await sub({ accion: "telegram_token" })).status, 403);
  const r = await diana({ accion: "telegram_token" });
  assert.match(r.enlace, /^https:\/\/t\.me\/SublicuentasBot\?start=alz_[A-Za-z0-9_-]{20,}$/); assert.equal(r.venceEnMin, 10);
  const token = r.start.slice(4); const h = crypto.createHash("sha256").update(token).digest("hex");
  assert.ok(db.store.get(`alianza_tg_tokens/${h}`)); assert.ok(![...db.store.keys()].some((k) => k.includes(token)), "el token en claro no se guarda");
});
test("estado y desvincular: Diana solo el suyo; Sublicuentas cualquiera", async () => {
  await db.collection("alianza_telegram").doc("7001").set({ allianceId: "publinexthn", usuario: "diana", chatId: "7001", activo: true, desde: "2026-11-28T10:00:00Z" });
  await db.collection("alianza_telegram").doc("7002").set({ allianceId: "otra", usuario: "x", chatId: "7002", activo: true });
  const e = await diana({ accion: "telegram_estado" }); assert.deepEqual(e.vinculos.map((v) => v.id), ["7001"]); assert.equal(e.botUsername, "SublicuentasBot");
  assert.equal((await diana({ accion: "desvincular_telegram", id: "7002" })).status, 404);
  assert.equal((await sub({ accion: "desvincular_telegram", id: "7001" })).desvinculado, true);
  assert.equal(db.store.get("alianza_telegram/7001").activo, false);
});
test("avisos: pedido, entrega, incidencia, venta de Sublicuentas, cierre y pago avisado — sin claves", async () => {
  const c = (await diana({ accion: "crear_cliente", nombre: "Ana (prueba)", operationId: "op-t-cli01" })).clienteId;
  const p = await diana({ accion: "crear_pedido", clienteId: c, plataforma: "Netflix", operationId: "op-t-ped01" });
  await sub({ accion: "actualizar_pedido", id: p.pedidoId, estado: "ENTREGADO", cuentaRef: "Netflix #12 · perfil 3" });
  await diana({ accion: "reportar_incidencia", id: p.pedidoId, detalle: "Pide código" });
  await sub({ accion: "registrar_cobro", clienteId: c, plataforma: "Netflix", precio: "150", operationId: "op-t-ven01" });
  const xs = avisos();
  assert.deepEqual(xs.map((a) => [a.para, a.tipo]), [["sublicuentas", "pedido_nuevo"], ["alianza", "pedido_estado"], ["sublicuentas", "incidencia"], ["alianza", "venta_sublicuentas"]]);
  assert.ok(xs.every((a) => a.estado === "pendiente" && !/clave|contraseña/i.test(a.texto)));
  assert.match(xs[3].texto, /L150\.00/);
});
