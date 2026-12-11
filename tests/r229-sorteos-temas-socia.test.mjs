// R229 · Sorteos editables con tema, emoji y premios de todo tipo; plantillas y métodos de pago de Publinexthn con logos; Diana ES Publinexthn (datos ficticios).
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
const COND = "Participan clientes de Publinexthn con cobros confirmados en las fechas. Un boleto por cobro. Se avisa al ganador por WhatsApp.";
import fs from "node:fs";
const SST = require("../sorteo-temas.js");
const leer = (f) => fs.readFileSync(new URL("../" + f, import.meta.url), "utf8");

test("temas, emojis y premios: el servidor valida lo mismo que muestran las pantallas", () => {
  assert.ok(Object.keys(SST.TEMAS).length >= 8); assert.ok(SST.TEMAS.navidad && SST.TEMAS.vip && SST.TEMAS.cine);
  assert.equal(SST.estilo({ tema: "navidad" }).emoji, "🎄", "emoji del tema si no elige");
  assert.equal(SST.estilo({ tema: "inventado", emoji: "🎉" }).tema, "clasico");
  assert.equal(SST.emojiValido("<b>x</b>"), ""); assert.equal(SST.emojiValido("hola"), ""); assert.equal(SST.emojiValido("🎁🎉"), "🎁🎉");
  assert.equal(SST.premio({ tipo: "cuenta", valor: 2, plataforma: "Disney+ Premium" }).nombre, "2 meses de Disney+ Premium");
  assert.equal(SST.premio({ tipo: "descuento_porcentaje", valor: 150 }).valor, 100);
  assert.equal(SST.premio({ tipo: "descuento_fijo", valor: 50 }).nombre, "L50 de descuento", "L pegado al número");
  assert.equal(SST.premio({ tipo: "perfil", valor: 1, plataforma: "Netflix" }).tipo, "cuenta", "tipo viejo «perfil» = cuenta");
  for (const [, t] of Object.entries(SST.TEMAS)) assert.match(t.color, /^#[0-9A-F]{6}$/i);
  assert.doesNotMatch(SST.CSS, /gradient/i, "sin degradados");
  const html = SST.tarjetaHtml({ titulo: "<script>x</script>", tema: "fiesta", premio: { tipo: "cuenta", valor: 1, plataforma: "HBO Max Platinum" } });
  assert.doesNotMatch(html, /<script>/); assert.match(html, /1 mes de HBO Max Platinum/);
});

let sid, cli;
test("sorteo de Publinexthn: tema, emoji y premio de cualquier tipo; se guardan y se ven", async () => {
  assert.equal((await diana({ accion: "guardar_sorteo", titulo: "Cuenta", condiciones: COND, premio: { tipo: "cuenta", valor: 1 }, fechaInicio: dia(-2), fechaFin: dia(20) })).status, 400, "cuenta sin plataforma");
  assert.equal((await diana({ accion: "guardar_sorteo", titulo: "Desc", condiciones: COND, premio: { tipo: "descuento_porcentaje" }, fechaInicio: dia(-2), fechaFin: dia(20) })).status, 400, "descuento sin valor");
  const s = await diana({ accion: "guardar_sorteo", titulo: "Navidad VIP", tema: "navidad", emoji: "🎅", condiciones: COND, premio: { tipo: "cuenta", valor: 1, plataforma: "Netflix VIP" }, fechaInicio: dia(-2), fechaFin: dia(20) });
  sid = s.id; assert.equal(s.estado, "borrador");
  const l = (await diana({ accion: "listar_sorteos" })).sorteos.find((x) => x.id === sid);
  assert.equal(l.tema, "navidad"); assert.equal(l.emoji, "🎅"); assert.equal(l.premio.nombre, "1 mes de Netflix VIP"); assert.equal(l.premio.tipo, "cuenta");
  const av = [...db.store.values()].filter((a) => a.tipo === "sorteo_revision" && a.para === "sublicuentas").pop(); assert.match(av.texto, /🎅/);
});

test("siempre editable: forma sin revisión; fondo vuelve a revisión; con boletos no cambian reglas ni inicio", async () => {
  await sub({ accion: "revisar_sorteo", id: sid, aprobar: true, nota: "ok" });
  const base = { id: sid, condiciones: COND, premio: { tipo: "cuenta", valor: 1, plataforma: "Netflix VIP" }, fechaInicio: dia(-2), fechaFin: dia(20) };
  const f = await diana({ accion: "guardar_sorteo", ...base, titulo: "🎄 Navidad VIP", tema: "vip", emoji: "👑" });
  assert.equal(f.estado, "aprobado"); assert.equal(f.soloForma, true);
  assert.equal((await diana({ accion: "publicar_sorteo", id: sid })).estado, "activo");
  cli = (await diana({ accion: "crear_cliente", nombre: "Cliente R229 (prueba)", operationId: "op-r229-c1" })).clienteId;
  await diana({ accion: "registrar_cobro", clienteId: cli, plataforma: "Netflix", tipo: "nueva", precio: "150", fechaCobro: dia(-1), operationId: "op-r229-k1" });
  const r = await diana({ accion: "guardar_sorteo", ...base, titulo: "x", reglas: { boletosPorCobro: 3 } });
  assert.equal(r.status, 409); assert.match(r.error, /boleto/);
  const g = await sub({ accion: "guardar_sorteo", ...base, titulo: "Navidad VIP 2", premio: { tipo: "cuenta", valor: 2, plataforma: "Netflix VIP" } });
  assert.equal(g.estado, "activo", "Sublicuentas edita y sigue publicado");
  const d = await diana({ accion: "guardar_sorteo", ...base, titulo: "Navidad VIP 3", premio: { tipo: "descuento_fijo", valor: 50 } });
  assert.equal(d.estado, "borrador", "cambio de premio de Diana vuelve a revisión");
  const av = [...db.store.values()].filter((a) => a.tipo === "sorteo_revision" && a.para === "sublicuentas").pop(); assert.match(av.texto, /Estaba publicado/);
  await sub({ accion: "revisar_sorteo", id: sid, aprobar: true, nota: "ok" }); await diana({ accion: "publicar_sorteo", id: sid });
});

test("ficha del cliente: el sorteo sale con su tema, emoji, premio y SUS reglas", async () => {
  const ped = (await diana({ accion: "crear_pedido", clienteId: cli, plataforma: "Netflix", operationId: "op-r229-p1" })).pedidoId;
  await sub({ accion: "fijar_costo_plataforma", plataforma: "Netflix", costo: "75" });
  const tok = (await sub({ accion: "entregar_servicio", pedidoId: ped, correo: "c229@prueba.test", clave: "ClaveFicticia9", dispositivo: "cel", vence: dia(30) })).token;
  const r = await get(sorteos, { token: tok });
  const x = r.sorteos.find((y) => y.id === sid);
  assert.equal(x.tema, "vip"); assert.equal(x.emoji, "👑"); assert.equal(x.color, SST.TEMAS.vip.color);
  assert.equal(x.premios[0].nombre, "L50 de descuento"); assert.equal(x.premios[0].tipo, "descuento_fijo");
  assert.ok(x.reglasTexto.some((t) => /Compra nueva = 1 boleto/.test(t)));
  const js = leer("portal-cliente-publico.js"); assert.match(js, /raffle-tema-/); assert.match(js, /reglasTexto/);
  assert.doesNotMatch(leer("portal-cliente-publico.css").split("R229")[1], /gradient/);
});

test("métodos de pago de Publinexthn con los logos de la biblioteca de Sublicuentas", async () => {
  const r = await diana({ accion: "guardar_medios_pago", autorizo: true, medios: [{ logoKey: "bac", nombre: "BAC Credomatic", cuenta: "123456789", titular: "Publinexthn" }, { nombre: "Tigo Money", cuenta: "99990000" }, { nombre: "Cooperativa X", cuenta: "5555-1" }, { logoKey: "<img>", nombre: "Banco Atlántida", cuenta: "200100" }] });
  assert.equal(r.medios, 4);
  const lista = (db.store.get("alianzas/publinexthn") || {}).mediosPago.lista;
  assert.deepEqual(lista.map((m) => m.logoKey), ["bac", "tigo", "custom", "atlantida"], "se detecta por el nombre si no viene");
  const tok = Object.values(Object.fromEntries([...db.store.entries()].filter(([k, v]) => k.startsWith("enlaces/") && v.clienteId === cli))).length ? [...db.store.entries()].find(([k, v]) => k.startsWith("enlaces/") && v.clienteId === cli)[0].slice(8) : "";
  const p = await get(portal, { token: tok });
  assert.equal(p.metodosPago[0].logoKey, "bac"); assert.equal(p.metodosPago[2].logoKey, "custom");
  const js = leer("alianza-web.js"); assert.match(js, /az-logo-banco/); assert.match(leer("alianza-web.css"), /metodos-pago-sprite\.jpg/);
});

test("plantillas de entrega de Publinexthn: 6 variantes cortas como las de Sublicuentas, garantía pequeña y su firma", () => {
  const js = leer("alianza-web.js");
  const bloque = js.slice(js.indexOf("const MENSAJES_FICHA"), js.indexOf("const FIRMA_FICHA"));
  assert.equal((bloque.match(/\{link\}/g) || []).length, 6);
  assert.match(js, /Publinexthn · Tu pantalla, tu mundo/); assert.match(js, /_⚠️ Garantía válida al cumplir las reglas\._/);
  assert.doesNotMatch(bloque, /clave|contraseña/i, "nunca claves en el mensaje");
});

test("Diana ES Publinexthn: lo suyo en Sublicuentas pasa (copia, sin cobros), no duplica y lo nuevo pasa solo", async () => {
  await db.collection("clientes").doc("sub-d1").set({ nombre: "Cliente De Diana Uno", telefono: "+50411112222", servicios: [
    { plataforma: "netflix", correo: "d1@prueba.test", clave: "ClaveD1", fechaRenovacion: "20/12/2026", precio: 180, vendedor: "Diana", compraId: "c-d1" },
    { plataforma: "disneyp", correo: "otro@prueba.test", clave: "x", fechaRenovacion: "10/12/2026", precio: 120, vendedor: "Geisell", compraId: "c-g1" }] });
  await db.collection("clientes").doc("sub-d2").set({ nombre: "Cliente De Diana Dos", vendedor: "diana", servicios: [{ plataforma: "hbomax", perfiles: [{ nombre: "Perfil 2", pin: "1234", correo: "d2@prueba.test", clave: "ClaveD2" }], fechaRenovacion: "05/01/2027", precio: "L100", compraId: "c-d2" }] });
  await db.collection("clientes").doc("sub-x").set({ nombre: "Cliente De Otro", servicios: [{ plataforma: "netflix", vendedor: "Sublicuentas", compraId: "c-x" }] });
  assert.equal((await diana({ accion: "traer_socia_previa" })).status, 403, "solo Sublicuentas");
  const cobrosAntes = [...db.store.keys()].filter((k) => k.startsWith("alianza_cobros/")).length;
  const p = await sub({ accion: "traer_socia_previa" });
  assert.equal(p.clientes, 2); assert.equal(p.servicios, 2);
  assert.doesNotMatch(JSON.stringify(p), /ClaveD|d1@prueba|d2@prueba|5041111/, "la vista previa no lleva correos, claves ni teléfonos");
  assert.equal((await sub({ accion: "traer_socia_confirmar", loteId: "otro" })).status, 409);
  const c = await sub({ accion: "traer_socia_confirmar", loteId: p.loteId });
  assert.equal(c.clientesNuevos, 2); assert.equal(c.servicios, 2); assert.equal(c.fichas, 2);
  assert.equal([...db.store.keys()].filter((k) => k.startsWith("alianza_cobros/")).length, cobrosAntes, "no crea cobros");
  assert.ok(db.store.get("clientes/sub-d1").servicios.length === 2, "en Sublicuentas no se borra nada");
  const uno = [...db.store.values()].find((v) => v.allianceId === "publinexthn" && v.nombre === "Cliente De Diana Uno");
  assert.equal(uno.telefono, ""); assert.equal(uno.servicios.length, 1); assert.equal(uno.servicios[0].clave, "ClaveD1"); assert.equal(uno.servicios[0].fechaRenovacion, "20/12/2026"); assert.equal(uno.servicios[0].precioReferenciaCentavos, 18000);
  const dos = [...db.store.values()].find((v) => v.allianceId === "publinexthn" && v.nombre === "Cliente De Diana Dos");
  assert.equal(dos.servicios[0].perfil, "Perfil 2"); assert.equal(dos.servicios[0].pinPerfil, "1234"); assert.equal(dos.servicios[0].correo, "d2@prueba.test");
  const aud = [...db.store.values()].filter((a) => a.accion === "traer_socia").pop(); assert.doesNotMatch(JSON.stringify(aud), /ClaveD|@prueba/);
  assert.equal((await sub({ accion: "traer_socia_previa" })).servicios, 0, "no duplica");
  // Lo que entre después: venta nueva y renovación en Sublicuentas → pasan solos al abrir «Mis clientes»
  const d1 = db.store.get("clientes/sub-d1"); d1.servicios[0].fechaRenovacion = "20/01/2027"; d1.servicios.push({ plataforma: "crunchyroll", correo: "cr@prueba.test", clave: "ClaveCR", fechaRenovacion: "15/01/2027", vendedor: "Diana", compraId: "c-d1b" }); await db.collection("clientes").doc("sub-d1").set(d1);
  await diana({ accion: "listar_clientes" });
  const uno2 = [...db.store.values()].find((v) => v.allianceId === "publinexthn" && v.nombre === "Cliente De Diana Uno");
  assert.equal(uno2.servicios.length, 2, "la venta nueva pasó sola"); assert.equal(uno2.servicios[0].fechaRenovacion, "20/01/2027", "la renovación se actualizó");
  await diana({ accion: "listar_clientes" }); assert.equal([...db.store.values()].find((v) => v.allianceId === "publinexthn" && v.nombre === "Cliente De Diana Uno").servicios.length, 2, "sin duplicar");
  // Revertir el lote: quita lo que pasó y detiene el paso automático
  const rv = await sub({ accion: "importar_revertir", loteId: c.loteId, motivo: "prueba" }); assert.ok(rv.serviciosQuitados >= 1);
  assert.equal(db.store.get("alianzas/publinexthn").sociaSync.auto, false);
});

test("archivos: tema compartido cargado en HQ y en el portal; sin degradados; versiones nuevas", () => {
  const idx = leer("index.html"); assert.match(idx, /sorteo-temas\.js\?v=r229/); assert.match(idx, /alianzas-web\.js\?v=2026(1130-r229|1202-r23[789]|12[0-3][0-9]-r2[4-9][0-9])/); assert.match(idx, /sorteos-admin\.js\?v=20261130-r229/);
  assert.match(leer("alianza.html"), /alianza-web\.js\?v=r2[3-9][0-9]/);
  assert.match(leer("alianza-web.js"), /\/sorteo-temas\.js\?v=r229/);
  assert.match(leer("sorteos-admin.js"), /soloEstilo:true/); assert.match(leer("alianzas-web.js"), /traer_socia_previa/);
  assert.equal(leer("api/_sorteo-estilo.js").includes("require('../sorteo-temas.js')"), true);
  for (const f of ["alianza-web.css", "sorteo-temas.js"]) assert.doesNotMatch(leer(f).split("R229")[1] || "", /gradient/i, f);
});
