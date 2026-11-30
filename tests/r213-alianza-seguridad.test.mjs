// R213 · ETAPA B Publinexthn — seguridad del acceso de alianza (datos ficticios, Firestore simulado, sin red).
import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { createRequire } from "node:module";
process.env.ALIANZA_INICIO_PUBLINEXTHN = process.env.ALIANZA_INICIO_PUBLINEXTHN || '2000-01-01'; // R228 · estas pruebas no dependen de la fecha real de inicio (01/12/2026)
const require = createRequire(import.meta.url);
const admin = require("firebase-admin");

// ---------- Firestore en memoria ----------
function fakeDb() {
  const store = new Map(); let auto = 0;
  const docRef = (col, id) => ({
    id,
    async get() { const d = store.get(`${col}/${id}`); return { id, exists: !!d, data: () => (d ? structuredClone(d) : undefined) }; },
    async set(data, opts) { const k = `${col}/${id}`; store.set(k, opts?.merge ? { ...(store.get(k) || {}), ...structuredClone(data) } : structuredClone(data)); },
    async delete() { store.delete(`${col}/${id}`); },
  });
  const query = (col, filters = []) => ({
    where(f, op, v) { return query(col, [...filters, [f, op, v]]); },
    async get() {
      let docs = [...store.entries()].filter(([k]) => k.startsWith(`${col}/`)).map(([k, d]) => ({ id: k.slice(col.length + 1), data: () => structuredClone(d), _d: d }));
      for (const [f, op, v] of filters) docs = docs.filter((x) => (op === "==" ? x._d[f] === v : true));
      return { docs, size: docs.length, forEach: (fn) => docs.forEach(fn) };
    },
  });
  return {
    store,
    collection: (col) => ({ ...query(col), doc: (id) => docRef(col, id || `auto${++auto}`) }),
    async runTransaction(fn) { return fn({ get: (r) => r.get(), set: (r, d, o) => r.set(d, o) }); },
  };
}

const db = fakeDb();
const SECRETO = "s".repeat(40);
process.env.ALIANZA_SESSION_SECRET = SECRETO;
delete process.env.TURNSTILE_SECRET_KEY;
const hash = (clave) => { const salt = "salprueba"; return `pbkdf2$1000$${salt}$${crypto.pbkdf2Sync(clave, salt, 1000, 32, "sha256").toString("hex")}`; };
process.env.AUTH_USERS_JSON = JSON.stringify({
  naara: { uid: "asesor-naara", role: "asesor", passwordHash: hash("clave-sub-prueba") },
  diana: { role: "alianza_publinexthn", passwordHash: hash("clave-diana-prueba") },
});

// Firebase simulado: solo acepta tokens «fb:<usuario>» (como el verifyIdToken real rechaza cualquier otro).
const FB = { naara: { uid: "asesor-naara", usuario: "naara", role: "asesor" }, libni: { uid: "asesor-libni", usuario: "libni", role: "asesor" }, geisell: { uid: "admin-geisell", usuario: "geisell", role: "geisell_admin" }, raro: { uid: "x", usuario: "raro", role: "alianza_publinexthn" } };
const customTokens = [];
Object.defineProperty(admin, "apps", { get: () => [1], configurable: true });
Object.defineProperty(admin, "app", { value: () => ({ firestore: () => db }), configurable: true, writable: true });
Object.defineProperty(admin, "firestore", { value: () => db, configurable: true, writable: true });
Object.defineProperty(admin, "auth", { value: () => ({
  verifyIdToken: async (t) => { const u = String(t).startsWith("fb:") && FB[String(t).slice(3)]; if (!u) throw new Error("token inválido"); return u; },
  createCustomToken: async (uid, claims) => { customTokens.push({ uid, claims }); return "fb:" + claims.usuario; },
}), configurable: true, writable: true });

const login = require("../api/login.js");
const alianza = require("../api/alianza.js");
const ALZ = require("../api/_alianza-sesion.js");
const { default: comercial } = await import("../api/comercial.js");

async function llamar(handler, { token, body, headers = {} }) {
  let status = 200, out;
  const res = { setHeader() {}, status(s) { status = s; return this; }, json(x) { out = x; return this; }, end() { return this; } };
  await handler({ method: "POST", headers: { ...(token ? { authorization: "Bearer " + token } : {}), ...headers }, body }, res);
  return { status, ...out };
}
const entrar = (usuario, clave) => llamar(login, { body: { usuario, clave } });
const alz = (token, body) => llamar(alianza, { token, body });

// Datos ficticios de Sublicuentas y de otra alianza que Diana NUNCA debe ver.
await db.collection("clientes").doc("cli-sub-1").set({ nombre: "Cliente Sublicuentas Ficticio", telefono: "+50400000000" });
await db.collection("alianza_clientes").doc("otra-1").set({ codigo: "OTR-0001", allianceId: "otra", nombre: "Cliente De Otra Alianza" });

let tokenDiana;
test("login: Diana recibe sesión de alianza y NUNCA token de Firebase; Sublicuentas sigue igual", async () => {
  const d = await entrar("diana", "clave-diana-prueba");
  assert.equal(d.status, 200, JSON.stringify(d));
  assert.equal(d.token, undefined, "sin token de Firebase");
  assert.ok(ALZ.esTokenAlianza(d.alianzaToken)); assert.equal(d.allianceId, "publinexthn");
  assert.equal(customTokens.length, 0, "no se pidió token de Firebase para la alianza");
  tokenDiana = d.alianzaToken;
  const n = await entrar("naara", "clave-sub-prueba");
  assert.equal(n.status, 200); assert.equal(n.token, "fb:naara"); assert.equal(customTokens.length, 1);
  const mala = await entrar("diana", "otra-clave");
  assert.equal(mala.status, 401);
});

test("login: sin ALIANZA_SESSION_SECRET la alianza no entra (503) y tampoco cae a Firebase", async () => {
  process.env.ALIANZA_SESSION_SECRET = "corto";
  const d = await entrar("diana", "clave-diana-prueba");
  process.env.ALIANZA_SESSION_SECRET = SECRETO;
  assert.equal(d.status, 503); assert.equal(d.token, undefined); assert.equal(customTokens.length, 1);
});

test("el token de Diana no abre ninguna otra API de Sublichat", async () => {
  const r = await llamar(comercial, { token: tokenDiana, body: { accion: "panel" } });
  assert.equal(r.status, 401);
});

test("Diana crea clientes PUB-0001/PUB-0002; doble clic no duplica; teléfono internacional", async () => {
  const a = await alz(tokenDiana, { accion: "crear_cliente", nombre: "Juan María (prueba)", telefono: "9999-0000", operationId: "op-alz-0001" });
  assert.equal(a.status, 200, JSON.stringify(a)); assert.equal(a.codigo, "PUB-0001");
  const rep = await alz(tokenDiana, { accion: "crear_cliente", nombre: "Juan María (prueba)", telefono: "9999-0000", operationId: "op-alz-0001" });
  assert.equal(rep.duplicado, true); assert.equal(rep.codigo, "PUB-0001");
  const b = await alz(tokenDiana, { accion: "crear_cliente", nombre: "Cliente USA (prueba)", telefono: "+1 305 000 0000", operationId: "op-alz-0002" });
  assert.equal(b.codigo, "PUB-0002");
  const c = await alz(tokenDiana, { accion: "ver_cliente", id: a.clienteId });
  assert.equal(c.cliente.telefono, "+50499990000");
  assert.equal((await alz(tokenDiana, { accion: "ver_cliente", id: b.clienteId })).cliente.telefono, "+13050000000");
  const aud = [...db.store.entries()].filter(([k, v]) => k.startsWith("alianza_auditoria/") && v.accion === "crear_cliente");
  assert.equal(aud.length, 2, "cada alta queda en la bitácora una sola vez");
});

test("petición forzada: Diana no ve clientes de Sublicuentas ni de otra alianza (404 / filtrado)", async () => {
  assert.equal((await alz(tokenDiana, { accion: "ver_cliente", id: "cli-sub-1" })).status, 404);
  assert.equal((await alz(tokenDiana, { accion: "ver_cliente", id: "otra-1" })).status, 404);
  assert.equal((await alz(tokenDiana, { accion: "ver_cliente", id: "../clientes/cli-sub-1" })).status, 404);
  const l = await alz(tokenDiana, { accion: "listar_clientes", allianceId: "otra" });
  assert.equal(l.total, 2); assert.ok(l.clientes.every((c) => c.allianceId === "publinexthn"));
  assert.equal((await alz(tokenDiana, { accion: "actualizar_cliente", id: "otra-1", cambios: { nombre: "x" }, operationId: "op-alz-forz" })).status, 404);
  assert.equal(db.store.get("alianza_clientes/otra-1").nombre, "Cliente De Otra Alianza");
});

test("Diana no puede usar acciones de Sublicuentas; nunca se borra un cliente", async () => {
  assert.equal((await alz(tokenDiana, { accion: "listar_sesiones" })).status, 403);
  assert.equal((await alz(tokenDiana, { accion: "revocar_sesion", sid: "x" })).status, 403);
  const l = await alz(tokenDiana, { accion: "listar_clientes" });
  const r = await alz(tokenDiana, { accion: "actualizar_cliente", id: l.clientes[0].id, cambios: { estado: "eliminado" }, operationId: "op-alz-est1" });
  assert.equal(r.status, 400);
});

test("Sublicuentas ve TODO de las alianzas; no edita sus clientes; Relojes y Geisell no entran", async () => {
  const t = await alz("fb:naara", { accion: "listar_clientes" });
  assert.equal(t.status, 200); assert.equal(t.total, 3);
  assert.equal((await alz("fb:naara", { accion: "ver_cliente", id: "otra-1" })).status, 200);
  assert.equal((await alz("fb:naara", { accion: "crear_cliente", nombre: "x", operationId: "op-sub-0001" })).status, 400, "Sublicuentas debe decir para qué alianza");
  assert.equal((await alz("fb:naara", { accion: "actualizar_cliente", id: "otra-1", cambios: { nombre: "x" }, operationId: "op-sub-0002" })).status, 403, "editar clientes sigue siendo de Diana");
  assert.equal((await alz("fb:libni", { accion: "listar_clientes" })).status, 403);
  assert.equal((await alz("fb:geisell", { accion: "listar_clientes" })).status, 403);
  assert.equal((await alz("fb:raro", { accion: "listar_clientes" })).status, 403, "token de Firebase con rol de alianza: rechazado");
  assert.equal((await alz(null, { accion: "listar_clientes" })).status, 401);
});

test("token alterado, vencido, revocado o de usuario dado de baja → fuera", async () => {
  const [v, cuerpo, firma] = tokenDiana.split(".");
  const p = JSON.parse(Buffer.from(cuerpo, "base64url").toString()); p.allianceId = "otra";
  const alterado = `${v}.${Buffer.from(JSON.stringify(p)).toString("base64url")}.${firma}`;
  assert.equal((await alz(alterado, { accion: "listar_clientes" })).status, 401);
  const viejo = ALZ.firmar({ ...JSON.parse(Buffer.from(cuerpo, "base64url").toString()), exp: Date.now() - 1 }, SECRETO);
  assert.equal((await alz(viejo, { accion: "listar_clientes" })).status, 401);
  // Sublicuentas cierra la sesión de Diana.
  const ses = await alz("fb:naara", { accion: "listar_sesiones" });
  assert.equal(ses.sesiones.length, 1);
  assert.equal((await alz("fb:naara", { accion: "revocar_sesion", sid: ses.sesiones[0].sid })).revocada, true);
  assert.equal((await alz(tokenDiana, { accion: "listar_clientes" })).status, 401);
  // Entra de nuevo; luego Sublicuentas la retira en Permisos → pierde el acceso al instante.
  const d2 = await entrar("diana", "clave-diana-prueba");
  assert.equal((await alz(d2.alianzaToken, { accion: "sesion" })).marca, "Publinexthn");
  await db.collection("config").doc("sublichat_permisos").set({ retirados: { diana: { at: "2026-11-28" } } });
  assert.equal((await alz(d2.alianzaToken, { accion: "listar_clientes" })).status, 403);
  assert.equal((await entrar("diana", "clave-diana-prueba")).status, 403);
  await db.collection("config").doc("sublichat_permisos").set({});
});

test("salir cierra la sesión propia", async () => {
  const d = await entrar("diana", "clave-diana-prueba");
  assert.equal((await alz(d.alianzaToken, { accion: "salir" })).cerrada, true);
  assert.equal((await alz(d.alianzaToken, { accion: "sesion" })).status, 401);
});
