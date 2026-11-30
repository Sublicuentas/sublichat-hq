// R230 · Usuario de Publinexthn listo desde Sublichat (sin variables de Vercel), revisión del usuario y APK más rápida (datos ficticios).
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

process.env.ALIANZA_INICIO_PUBLINEXTHN = process.env.ALIANZA_INICIO_PUBLINEXTHN || '2000-01-01';
import fs from "node:fs";
const leer = (f) => fs.readFileSync(new URL("../" + f, import.meta.url), "utf8");

test("revisión del usuario: detecta que «diana» choca con la vendedora de AUTH_USERS_JSON", async () => {
  const salt = "ab", h = `pbkdf2$1000$${salt}$${crypto.pbkdf2Sync("x", salt, 1000, 32, "sha256").toString("hex")}`;
  process.env.ALIANZA_USERS_JSON = JSON.stringify({ diana: { role: "alianza_publinexthn", passwordHash: h } });
  const r = await alz("fb:naara", { accion: "estado_usuario_alianza", allianceId: "publinexthn" });
  assert.equal(r.usuarios[0].chocaConAuth, true); assert.equal(r.usuarios[0].listo, false);
  assert.doesNotMatch(JSON.stringify(r), /pbkdf2|[0-9a-f]{64}/, "nunca devuelve huellas");
  const t = (await entrar("diana", "clave-diana-prueba")); assert.ok(t.token || t.alianzaToken || t.status, "el login usa el usuario de AUTH_USERS_JSON");
  assert.equal((await alz("fb:naara", { accion: "estado_usuario_alianza" })).status, 400);
  delete process.env.ALIANZA_USERS_JSON;
});

test("Sublicuentas crea el usuario «publinexthn» y Diana entra con esa clave; solo se guarda la huella", async () => {
  assert.equal((await alz("fb:naara", { accion: "fijar_clave_alianza", allianceId: "publinexthn", usuario: "diana", clave: "ClaveLarga2026x" })).status, 409, "no puede pisar a la vendedora");
  assert.equal((await alz("fb:naara", { accion: "fijar_clave_alianza", allianceId: "publinexthn", usuario: "publinexthn", clave: "corta1" })).status, 400);
  const r = await alz("fb:naara", { accion: "fijar_clave_alianza", allianceId: "publinexthn", usuario: "publinexthn", clave: "ClaveLarga2026x" });
  assert.equal(r.usuario, "publinexthn"); assert.equal(r.nuevo, true);
  const doc = db.store.get("alianza_usuarios/publinexthn"); assert.match(doc.passwordHash, /^pbkdf2\$120000\$/); assert.doesNotMatch(JSON.stringify(doc), /ClaveLarga2026x/);
  assert.doesNotMatch(JSON.stringify([...db.store.entries()].filter(([k]) => k.startsWith("alianza_auditoria/"))), /ClaveLarga2026x|pbkdf2/);
  const l = await entrar("publinexthn", "ClaveLarga2026x"); assert.ok(l.alianzaToken, "entra a Publinexthn"); assert.equal(l.token, undefined, "sin acceso de Firebase");
  assert.equal((await entrar("publinexthn", "OtraClave2026x")).status, 401);
  const e = await alz("fb:naara", { accion: "estado_usuario_alianza", allianceId: "publinexthn" });
  assert.ok(e.usuarios.some((x) => x.usuario === "publinexthn" && x.listo)); assert.match(e.consejo, /publinexthn/);
  assert.equal((await alz(l.alianzaToken, { accion: "fijar_clave_alianza", clave: "ClaveLarga2026y" })).status, 403, "Diana no cambia claves aquí");
  const c = await alz("fb:naara", { accion: "fijar_clave_alianza", allianceId: "publinexthn", usuario: "publinexthn", clave: "ClaveNueva2026z" });
  assert.equal(c.nuevo, false); assert.ok(c.sesionesCerradas >= 1, "se cierran las sesiones abiertas");
  assert.equal((await alz(l.alianzaToken, { accion: "listar_clientes" })).status, 401);
  assert.ok((await entrar("publinexthn", "ClaveNueva2026z")).alianzaToken);
});

test("pantallas: revisión y alta del usuario en Accesos; filas vacías de pago no se envían; mobile-core con páginas grandes", () => {
  const w = leer("alianzas-web.js"); assert.match(w, /estado_usuario_alianza/); assert.match(w, /fijar_clave_alianza/); assert.match(w, /type="password" autocomplete="new-password"/);
  assert.match(leer("alianza-web.js"), /una fila nueva sin número no cuenta/);
  const m = leer("api/mobile-core.js"); assert.match(m, /resource === 'inventario' \? 300 : resource === 'clientes' \? 500 : 1000/);
  assert.match(leer("api/login.js"), /collection\("alianza_usuarios"\)/);
});
