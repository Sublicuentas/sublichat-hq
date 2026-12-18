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
process.env.ALIANZA_INICIO_PUBLINEXTHN = process.env.ALIANZA_INICIO_PUBLINEXTHN || '2000-01-01'; // R228 · estas pruebas no dependen de la fecha real de inicio (01/12/2026)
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
  const l = await alz(tD, { accion: "listar_sorteos" }); assert.equal(l.sorteos[0].titulo, "Diciembre (prueba) v2"); assert.equal(l.sorteos[0].premio.nombre, "2 meses de Netflix");
  const av = [...db.store.values()].filter((a) => a.tipo === "sorteo_revision" && a.para === "alianza");
  assert.equal(av.length, 2); assert.match(av[1].texto, /Sublicuentas editó/);
  const aud = [...db.store.values()].filter((a) => a.accion === "guardar_sorteo").pop(); assert.equal(aud.antes.fechaFin, "2026-12-20", "la bitácora guarda cómo estaba");
  // R229 · Diana SIEMPRE puede editar: un cambio de fondo en uno publicado vuelve a revisión (se oculta hasta que lo aprueben)
  const d = await alz(tD, { accion: "guardar_sorteo", id: s.id, titulo: "x", condiciones: COND, premio: { nombre: "y" }, fechaInicio: "2026-12-01", fechaFin: "2026-12-24" });
  assert.equal(d.status, 200); assert.equal(d.estado, "borrador");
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
  const r = await alz("fb:naara", { accion: "importar_confirmar", allianceId: "publinexthn", filas, loteId: p.loteId });
  assert.equal(r.clientesNuevos, 2); assert.equal(r.servicios, 3);
  assert.equal((await alz("fb:naara", { accion: "importar_confirmar", allianceId: "publinexthn", filas, loteId: p.loteId })).duplicado, true, "doble clic no duplica");
  const nuevos = [...db.store.entries()].filter(([k, x]) => k.startsWith("alianza_clientes/") && x.creadoPorLote === p.loteId).map(([, x]) => x);
  assert.equal(nuevos.length, 2); assert.ok(nuevos.every((c) => c.allianceId === "publinexthn" && c.telefono === "" && /^PUB-\d{4}$/.test(c.codigo)));
  const todo = JSON.stringify(nuevos); assert.doesNotMatch(todo, /99990000/, "nunca teléfono"); assert.equal(nuevos.find((c) => c.nombre === "Cliente Importado Uno").servicios.find((x) => x.plataformaNombre === "Netflix").clave, "secreta123", "R223 · la clave va a su ficha");
  const tD2 = (await entrar("diana", "clave-diana-prueba")).alianzaToken;
  const vis = (await alz(tD2, { accion: "listar_clientes" })).clientes.map((c) => c.nombre); assert.ok(vis.includes("Cliente Importado Uno"), "Diana ve lo que subió Sublicuentas");
  { const r2 = await alz(tD2, { accion: "importar_previa", allianceId: "otra", filas }); assert.equal(r2.omitidas, 3, "Diana siempre importa a la suya (allianceId ajeno se ignora): todo sale como ya importado"); assert.equal(r2.servicios, 0); } // R269
  const aud = [...db.store.values()].filter((a) => a.accion === "importar_confirmar").pop(); assert.equal(aud.allianceId, "publinexthn"); assert.equal(aud.actorTipo, "sublicuentas");
  const rv = await alz("fb:naara", { accion: "importar_revertir", allianceId: "publinexthn", loteId: p.loteId, motivo: "Prueba" });
  assert.equal(rv.serviciosQuitados, 3); assert.equal(nuevos.length, [...db.store.entries()].filter(([k, x]) => k.startsWith("alianza_clientes/") && x.creadoPorLote === p.loteId && x.estado === "inactivo").length, "revertir no borra en silencio: quedan inactivos");
});

test("R223 · Excel POR PLATAFORMA (formato de Diana): claves a la ficha, «Libre» = cupo libre, combos cruzados, nada sensible en vista previa/bitácora/lote", async () => {
  const { __r220 } = await import("../api/acceso.js");
  const hojas = [
    { nombre: "Netflix VIP", filas: [["", "Perfiles VIP Netflix 2026"], ["", "Pago al proveedor", "Cliente", "Correo", "Clave", "Fecha que el cliente paga"],
      [1, 1, "Rosa Ficticia", "rosa.vip@prueba.test", "claveRosa77", "18"], [2, 3, "Libre", "libre.vip@prueba.test", "CLAVE MALA", "0"], [3, 5, "Pedro Ficticio", "pedro.vip@prueba.test", "clavePedro88", "30"]] },
    { nombre: "HBO Max", filas: [["Nombre cliente", "Correo", "Clave", "Lo que paga", "Día que paga", "Perfil", "PIN", "Dispositivo"], ["rosa ficticia", "rosa.hbo@prueba.test", "claveHbo55", "120", "5", "2", "1234", "Celular"]] },
    { nombre: "Instrucciones", filas: [["Llene una hoja por plataforma"]] },
  ];
  const p = await alz("fb:naara", { accion: "importar_previa", allianceId: "publinexthn", hojas });
  assert.equal(p.personas, 2); assert.equal(p.servicios, 3); assert.equal(p.libres, 1); assert.equal(p.conAcceso, 3); assert.equal(p.listo, true);
  assert.deepEqual(p.cruzados, [{ nombre: "Rosa Ficticia", plataformas: ["Netflix VIP", "HBO Max"] }]);
  assert.doesNotMatch(JSON.stringify(p), /clave(Rosa|Pedro|Hbo)|@prueba\.test|1234/, "la vista previa no trae claves, correos ni PIN");
  const r = await alz("fb:naara", { accion: "importar_confirmar", allianceId: "publinexthn", hojas, loteId: p.loteId });
  assert.equal(r.clientesNuevos, 2); assert.equal(r.fichas, 2); assert.equal(r.servicios, 3);
  const rosa = [...db.store.entries()].find(([k, c]) => k.startsWith("alianza_clientes/") && c.nombre === "Rosa Ficticia");
  assert.equal(rosa[1].servicios.length, 2); const vip = rosa[1].servicios.find((x) => x.plataforma === "vipnetflix");
  assert.equal(vip.clave, "claveRosa77"); assert.equal(vip.diaPago, 18); assert.match(vip.fechaRenovacion, /^18\/\d{2}\/20\d{2}$/);
  const [st, ficha] = await __r220.fichaAlianza(db, db.store.get(`enlaces/${rosa[1].tokenAcceso}`));
  assert.equal(st, 200); assert.equal(ficha.marca.nombre, "Publinexthn"); assert.equal(ficha.servicios.length, 2);
  const pubVip = ficha.servicios.find((x) => /Netflix VIP/.test(x.plataformaLabel)); assert.equal(pubVip.perfiles[0].correo, "rosa.vip@prueba.test"); assert.equal(pubVip.perfiles[0].clave, "claveRosa77");
  const pubHbo = ficha.servicios.find((x) => /HBO/.test(x.plataformaLabel)); assert.equal(pubHbo.perfiles[0].correo, "rosa.hbo@prueba.test", "con Celular muestra el correo"); assert.equal(pubHbo.perfiles[0].clave, "", "en perfiles la clave no se enseña (política de siempre: modo código)");
  const sensibles = [...db.store.entries()].filter(([k]) => /^(alianza_auditoria|alianza_lotes|alianza_avisos)\//.test(k)).map(([, v]) => JSON.stringify(v)).join(" ");
  assert.doesNotMatch(sensibles, /clave(Rosa|Pedro|Hbo)|@prueba\.test/, "bitácora, lote y avisos sin claves ni correos");
  assert.ok(![...db.store.values()].some((c) => c.nombre === "Libre"), "«Libre» no se vuelve cliente");
  const p2 = await alz("fb:naara", { accion: "importar_previa", allianceId: "publinexthn", hojas }); assert.equal(p2.errores, 3, "volver a subir el mismo archivo: todo repetido");
  const rv = await alz("fb:naara", { accion: "importar_revertir", allianceId: "publinexthn", loteId: p.loteId, motivo: "Prueba" });
  assert.equal(rv.serviciosQuitados, 3); assert.equal(db.store.get(`enlaces/${rosa[1].tokenAcceso}`).activo, false, "al revertir, su ficha deja de abrir");
  assert.equal((await alz("fb:naara", { accion: "importar_previa", allianceId: "publinexthn", hojas: [{ nombre: "x", filas: "no" }] })).status, 400);
});

test("R223 · Plantilla nueva (Clave cuenta, lista de plataformas) + COSTO POR CUENTA: lo toma cada venta de esa cuenta; sin costo, el de la plataforma", async () => {
  const filas = [["Nombre cliente", "Servicio", "Precio venta HNL", "Correo cuenta administrada", "Clave cuenta", "Fecha inicio AAAA-MM-DD", "Fecha renovación AAAA-MM-DD", "Dispositivo (Celular o TV)", "Observaciones"],
    ["Lucía Costo", "Netflix VIP", "180", "vip.costo@prueba.test", "claveVip1", "2026-11-01", "20/12/2026", "", ""],
    ["Lucía Costo", "HBO Max Platinum", "130", "hbo.costo@prueba.test", "claveHbo2", "", "2026-12-22", "TV", ""],
    ["Mario Costo", "Crunchyroll", "70", "cr.costo@prueba.test", "claveCr3", "", "2026-12-23", "", ""]];
  const p = await alz("fb:naara", { accion: "importar_previa", allianceId: "publinexthn", filas });
  assert.equal(p.listo, true); assert.equal(p.conAcceso, 3); assert.deepEqual(p.cruzados, [{ nombre: "Lucía Costo", plataformas: ["Netflix VIP", "HBO Max Platinum"] }]);
  const r = await alz("fb:naara", { accion: "importar_confirmar", allianceId: "publinexthn", filas, loteId: p.loteId }); assert.equal(r.fichas, 2);
  const lucia = [...db.store.entries()].find(([k, c]) => k.startsWith("alianza_clientes/") && c.nombre === "Lucía Costo");
  const hbo = lucia[1].servicios.find((x) => x.plataformaNombre === "HBO Max Platinum"); assert.equal(hbo.plataforma, "hbomax"); assert.equal(hbo.dispositivo, "tv"); assert.equal(hbo.fechaRenovacion, "22/12/2026");
  let c = await alz("fb:naara", { accion: "listar_cuentas", allianceId: "publinexthn" });
  const vip = c.cuentas.find((x) => x.correo === "vip.costo@prueba.test"); assert.ok(vip); assert.equal(vip.costo, null); assert.doesNotMatch(JSON.stringify(c), /claveVip1/, "la lista de cuentas no trae claves");
  assert.equal((await alz(tD, { accion: "listar_cuentas" })).status, 403, "solo Sublicuentas");
  assert.equal((await alz("fb:naara", { accion: "fijar_costo_cuenta", allianceId: "publinexthn", plataforma: "Netflix VIP", correo: "vip.costo@prueba.test", costo: "95" })).costo, "L95.00");
  await alz("fb:naara", { accion: "fijar_costo_plataforma", allianceId: "publinexthn", plataforma: "Crunchyroll", costo: "30" });
  c = await alz("fb:naara", { accion: "listar_cuentas", allianceId: "publinexthn" }); assert.equal(c.cuentas.find((x) => x.correo === "vip.costo@prueba.test").costo, "L95.00");
  const tabla = JSON.stringify(db.store.get("alianzas/publinexthn").costosCuenta); assert.doesNotMatch(tabla, /vip\.costo@prueba\.test/, "la tabla de costos guarda el correo enmascarado");
  const v1 = await alz("fb:naara", { accion: "registrar_cobro", allianceId: "publinexthn", clienteId: lucia[0].split("/")[1], plataforma: "Netflix VIP", tipo: "renovacion", precio: "180", operationId: "t-costo-1" });
  const cob1 = db.store.get(`alianza_cobros/${v1.cobroId}`); assert.equal(cob1.costoCentavos, 9500); assert.equal(cob1.costoOrigen, "cuenta");
  const mario = [...db.store.entries()].find(([k, x]) => k.startsWith("alianza_clientes/") && x.nombre === "Mario Costo");
  const v2 = await alz("fb:naara", { accion: "registrar_cobro", allianceId: "publinexthn", clienteId: mario[0].split("/")[1], plataforma: "Crunchyroll", tipo: "renovacion", precio: "70", operationId: "t-costo-2" });
  assert.equal(db.store.get(`alianza_cobros/${v2.cobroId}`).costoOrigen, "tabla", "sin costo de cuenta usa el de la plataforma");
  const v3 = await alz("fb:naara", { accion: "registrar_cobro", allianceId: "publinexthn", clienteId: lucia[0].split("/")[1], plataforma: "HBO Max Platinum", tipo: "renovacion", precio: "130", operationId: "t-costo-3" });
  assert.equal(db.store.get(`alianza_cobros/${v3.cobroId}`).costoOrigen, "pendiente", "sin ningún costo queda por verificar (no cuenta como cero)");
});

test("R228 · la alianza cuenta desde su inicio: no hay corte antes; un cobro de antes no entra; pendientes sí; el primer corte es el del inicio", async () => {
  const { hoyHN, periodoCorte } = await import("../api/_alianza-motor.js").then((m) => m.default || m);
  const hoy = hoyHN(), per = periodoCorte(hoy);
  const d = new Date(per.fin + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + 1); const inicio = d.toISOString().slice(0, 10); // el próximo corte empieza «mañana»
  const antes = process.env.ALIANZA_INICIO_PUBLINEXTHN; process.env.ALIANZA_INICIO_PUBLINEXTHN = inicio;
  try {
    const cli = [...db.store.entries()].find(([k, c]) => k.startsWith("alianza_clientes/") && c.allianceId === "publinexthn" && c.estado !== "inactivo");
    const id = cli[0].split("/")[1];
    const c = await alz("fb:naara", { accion: "ver_corte", allianceId: "publinexthn" });
    assert.equal(c.periodoId, periodoCorte(inicio).id, "el corte «actual» antes del inicio es el primero"); assert.equal(c.inicioAlianza, inicio);
    const v = await alz("fb:naara", { accion: "ver_corte", allianceId: "publinexthn", periodoId: per.id });
    assert.equal(v.estado, "ANTES_DEL_INICIO"); assert.equal(v.resumen, null);
    assert.equal((await alz(tD, { accion: "cerrar_corte", periodoId: per.id })).status, 400, "Diana no puede cerrar un corte de antes del inicio");
    const r1 = await alz(tD, { accion: "registrar_cobro", clienteId: id, plataforma: "Netflix", tipo: "renovacion", precio: "150", cobrado: true, fechaCobro: hoy, operationId: "t-inicio-cobrado" });
    assert.equal(r1.status, 400); assert.match(r1.error, /ya era de Diana/);
    const r2 = await alz("fb:naara", { accion: "registrar_cobro", allianceId: "publinexthn", clienteId: id, plataforma: "Netflix", tipo: "renovacion", precio: "150", operationId: "t-inicio-pend" });
    assert.ok(r2.cobroId, "una venta pendiente de pago Diana sí se registra; cuenta cuando se cobre desde el inicio");
    assert.equal((await alz("fb:naara", { accion: "confirmar_cobros", allianceId: "publinexthn", ids: [r2.cobroId], fechaCobro: hoy })).status, 400);
  } finally { process.env.ALIANZA_INICIO_PUBLINEXTHN = antes; }
  const sesion = require("../api/_alianza-sesion.js"); delete process.env.ALIANZA_INICIO_PUBLINEXTHN;
  assert.equal(sesion.inicioAlianza("publinexthn"), "2026-12-01", "en producción Publinexthn empieza el 01/12/2026");
  process.env.ALIANZA_INICIO_PUBLINEXTHN = antes;
});
