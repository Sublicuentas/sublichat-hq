// R222 · Sublicuentas arma y edita sorteos de Diana + ETAPA J: pausa de la alianza y herramienta de usuario (datos ficticios).
import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { createRequire } from "node:module";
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


import { execFileSync } from "node:child_process";
const H = (await import("node:crypto")).default;
let tD;
test("Sublicuentas crea un sorteo para Diana: queda aprobado, lo publica y lo edita aun publicado; Diana es avisada", async () => {
  tD = (await entrar("diana", "clave-diana-prueba")).alianzaToken;
  const COND = "Participan clientes de Publinexthn con cobros confirmados. Un boleto por cobro. Se avisa por WhatsApp.";
  assert.equal((await alz("fb:naara", { accion: "guardar_sorteo", titulo: "x", condiciones: COND, premio: { nombre: "p" }, fechaInicio: "2026-12-01", fechaFin: "2026-12-20" })).status, 400, "debe decir la alianza");
  const s = await alz("fb:naara", { accion: "guardar_sorteo", allianceId: "publinexthn", titulo: "Diciembre (prueba)", condiciones: COND, premio: { nombre: "1 mes de Netflix" }, fechaInicio: "2026-12-01", fechaFin: "2026-12-20" });
  assert.equal(s.estado, "aprobado");
  assert.equal((await alz("fb:naara", { accion: "publicar_sorteo", allianceId: "publinexthn", id: s.id })).estado, "activo");
  const e = await alz("fb:naara", { accion: "guardar_sorteo", allianceId: "publinexthn", id: s.id, titulo: "Diciembre (prueba) v2", condiciones: COND, premio: { nombre: "2 meses de Netflix" }, fechaInicio: "2026-12-01", fechaFin: "2026-12-24" });
  assert.equal(e.estado, "activo", "editado por Sublicuentas sigue publicado");
  assert.equal((await alz(tD, { accion: "guardar_sorteo", id: s.id, titulo: "x", condiciones: COND, premio: { nombre: "y" }, fechaInicio: "2026-12-01", fechaFin: "2026-12-24" })).status, 409, "Diana no edita uno publicado");
  const l = await alz(tD, { accion: "listar_sorteos" }); assert.equal(l.sorteos[0].titulo, "Diciembre (prueba) v2"); assert.equal(l.sorteos[0].premio.nombre, "2 meses de Netflix");
  const av = [...db.store.values()].filter((a) => a.tipo === "sorteo_revision" && a.para === "alianza");
  assert.equal(av.length, 2); assert.match(av[1].texto, /Sublicuentas editó/);
  const aud = [...db.store.values()].filter((a) => a.accion === "guardar_sorteo").pop(); assert.equal(aud.antes.fechaFin, "2026-12-20", "la bitácora guarda cómo estaba");
});

test("pausa: Diana deja de entrar (login, sesión abierta) y vuelve al reanudar; solo Sublicuentas la controla", async () => {
  assert.equal((await alz(tD, { accion: "pausar_alianza", motivo: "x" })).status, 403);
  assert.equal((await alz("fb:naara", { accion: "pausar_alianza", allianceId: "publinexthn" })).status, 400, "exige motivo");
  assert.equal((await alz("fb:naara", { accion: "pausar_alianza", allianceId: "publinexthn", motivo: "Revisión de lanzamiento" })).pausada, true);
  const r = await alz(tD, { accion: "listar_clientes" }); assert.equal(r.status, 403); assert.match(r.error, /pausa/);
  const l = await entrar("diana", "clave-diana-prueba"); assert.equal(l.status, 403); assert.equal(l.alianzaToken, undefined);
  assert.equal((await alz("fb:naara", { accion: "reanudar_alianza", allianceId: "publinexthn" })).pausada, false);
  assert.equal((await alz(tD, { accion: "listar_clientes" })).status, 200, "sus datos quedaron intactos");
});

test("herramienta de lanzamiento: genera secreto; la huella de clave que crea la acepta el login", async () => {
  const out = execFileSync(process.execPath, [new URL("../scripts/alianza-lanzamiento.mjs", import.meta.url).pathname, "secreto"]).toString();
  assert.match(out, /ALIANZA_SESSION_SECRET = [A-Za-z0-9_-]{40,}/);
  const fuente = (await import("node:fs")).readFileSync(new URL("../scripts/alianza-lanzamiento.mjs", import.meta.url), "utf8");
  assert.match(fuente, /pbkdf2Sync\(String\(c1\), salt, iter, 32, "sha256"\)/); assert.doesNotMatch(fuente, /console\.log\([^)]*c1/);
  const salt = "ab12", hash = H.pbkdf2Sync("clave-larga-prueba", salt, 120000, 32, "sha256").toString("hex");
  process.env.AUTH_USERS_JSON = JSON.stringify({ diana2: { role: "alianza_publinexthn", passwordHash: `pbkdf2$120000$${salt}$${hash}` } });
  assert.ok((await entrar("diana2", "clave-larga-prueba")).alianzaToken);
});

test("R223 · ALIANZA_USERS_JSON: Diana entra sin tocar AUTH_USERS_JSON; esa variable nunca da acceso de Firebase", async () => {
  const salt = "cd34", h = (c) => `pbkdf2$120000$${salt}$${H.pbkdf2Sync(c, salt, 120000, 32, "sha256").toString("hex")}`;
  process.env.AUTH_USERS_JSON = JSON.stringify({ naara: { uid: "asesor-naara", role: "asesor", passwordHash: h("clave-sub-prueba") } });
  process.env.ALIANZA_USERS_JSON = JSON.stringify({
    diana3: { role: "alianza_publinexthn", passwordHash: h("clave-diana3-prueba") },
    intruso: { uid: "asesor-libni", role: "asesor", passwordHash: h("clave-intruso-prueba") },
    naara: { role: "alianza_publinexthn", passwordHash: h("otra-clave-prueba") },
  });
  const d = await entrar("diana3", "clave-diana3-prueba"); assert.ok(d.alianzaToken); assert.equal(d.token, undefined);
  assert.equal((await entrar("diana3", "clave-mala-prueba")).status, 401);
  const i = await entrar("intruso", "clave-intruso-prueba"); assert.equal(i.status, 401, "un rol que no es de alianza se ignora"); assert.equal(i.token, undefined);
  assert.equal((await entrar("naara", "otra-clave-prueba")).status, 401, "no puede reemplazar a un usuario de AUTH_USERS_JSON");
  assert.ok((await entrar("naara", "clave-sub-prueba")).token, "los usuarios de siempre siguen entrando");
  process.env.ALIANZA_USERS_JSON = "{roto"; assert.ok((await entrar("naara", "clave-sub-prueba")).token, "si la variable está mal, el login normal no se cae");
  delete process.env.ALIANZA_USERS_JSON;
});

test("R223 · Sublicuentas importa el Excel de Diana: vista previa, importa, no duplica, Diana lo ve, se revierte; sin teléfonos ni claves", async () => {
  process.env.AUTH_USERS_JSON = JSON.stringify({ naara: { uid: "asesor-naara", role: "asesor", passwordHash: hash("clave-sub-prueba") }, diana: { role: "alianza_publinexthn", passwordHash: hash("clave-diana-prueba") } });
  const filas = [
    ["Codigo cliente", "Nombre cliente", "Servicio", "Precio venta HNL", "Correo cuenta administrada", "Perfil o cupo", "Fecha vencimiento AAAA-MM-DD", "Telefono", "Clave"],
    ["X-1", "Cliente Importado Uno", "Netflix", "150", "cuenta.prueba@ejemplo.test", "Perfil 2", "2026-12-20", "+50499990000", "secreta123"],
    ["X-1", "Cliente Importado Uno", "Disney+", "120", "otra.prueba@ejemplo.test", "Perfil 1", "2026-12-22", "", ""],
    ["X-2", "Cliente Importado Dos", "HBO Max", "100", "hbo.prueba@ejemplo.test", "Perfil 4", "2026-12-25", "", ""],
  ];
  assert.equal((await alz("fb:naara", { accion: "importar_previa", filas })).status, 400, "Sublicuentas debe decir la alianza");
  const p = await alz("fb:naara", { accion: "importar_previa", allianceId: "publinexthn", filas });
  assert.equal(p.personas, 2); assert.equal(p.servicios, 3); assert.equal(p.listo, true);
  const antes = [...db.store.values()].filter((x) => x.creadoPorLote).length;
  const r = await alz("fb:naara", { accion: "importar_confirmar", allianceId: "publinexthn", filas, loteId: p.loteId });
  assert.equal(r.clientesNuevos, 2); assert.equal(r.servicios, 3);
  assert.equal((await alz("fb:naara", { accion: "importar_confirmar", allianceId: "publinexthn", filas, loteId: p.loteId })).duplicado, true, "doble clic no duplica");
  const nuevos = [...db.store.values()].filter((x) => x.creadoPorLote === p.loteId);
  assert.equal(nuevos.length, 2); assert.ok(nuevos.every((c) => c.allianceId === "publinexthn" && c.telefono === "" && /^PUB-\d{4}$/.test(c.codigo)));
  const todo = JSON.stringify(nuevos); assert.doesNotMatch(todo, /secreta123|99990000|cuenta\.prueba@ejemplo\.test/, "ni clave, ni teléfono, ni correo completo");
  const tD2 = (await entrar("diana", "clave-diana-prueba")).alianzaToken;
  const vis = (await alz(tD2, { accion: "listar_clientes" })).clientes.map((c) => c.nombre); assert.ok(vis.includes("Cliente Importado Uno"), "Diana ve lo que subió Sublicuentas");
  assert.equal((await alz(tD2, { accion: "importar_previa", allianceId: "otra", filas })).errores, 3, "Diana siempre importa a la suya (allianceId ajeno se ignora): todo sale duplicado");
  const aud = [...db.store.values()].filter((a) => a.accion === "importar_confirmar").pop(); assert.equal(aud.allianceId, "publinexthn"); assert.equal(aud.actorTipo, "sublicuentas");
  const rv = await alz("fb:naara", { accion: "importar_revertir", allianceId: "publinexthn", loteId: p.loteId, motivo: "Prueba" });
  assert.equal(rv.serviciosQuitados, 3); assert.equal(antes + 2, [...db.store.values()].filter((x) => x.creadoPorLote).length, "revertir no borra en silencio: quedan inactivos");
});
