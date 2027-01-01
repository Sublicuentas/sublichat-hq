// R275 · Corte claro: una sola cifra «Diana paga» con su desglose; lo atrasado no se suma en dos cortes (datos ficticios).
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
const hoy = new Date(Date.now() - 6 * 36e5).toISOString().slice(0, 10);
const actual = M.periodoCorte(hoy); const dPrev = new Date(actual.inicio + "T12:00:00Z"); dPrev.setUTCDate(dPrev.getUTCDate() - 1); const prev = M.periodoCorte(dPrev.toISOString().slice(0, 10));

test("cuenta completa del corte anterior sin cerrar: sale solo en ese corte, no en el actual; con el anterior cerrado sí entra atrasada", async () => {
  const r = await sub({ accion: "guardar_cuenta_completa", plataforma: "Netflix VIP", correo: "vip.prev@ejemplo.test", capacidad: 5, precio: "73", vence: prev.inicio });
  assert.equal(r.ok, true, JSON.stringify(r));
  const a = await sub({ accion: "ver_corte", periodoId: prev.id }), b = await sub({ accion: "ver_corte" });
  const tiene = (v) => (v.resumen.cargos || []).some((c) => /vip\.prev@ejemplo\.test/.test(c.descripcion));
  assert.equal(tiene(a), true, "en el corte anterior"); assert.equal(tiene(b), false, "no se repite en el actual");
  assert.equal(a.resumen.desglose.completas.n >= 1, true); assert.equal(a.resumen.desglose.completas.total !== "L0.00", true);
  const suma = ["ventas", "completas", "sublicuentas", "otros"].reduce((t, k) => t + Number(a.resumen.desglose[k].total.replace(/[L,]/g, "")), 0);
  assert.equal(suma.toFixed(2), a.resumen.aPagar.replace(/[L,]/g, ""), "el desglose suma exactamente lo que paga Diana");
  db.store.set(`alianza_cortes/publinexthn_${prev.id}`, { allianceId: "publinexthn", periodoId: prev.id, estado: "CERRADO" });
  const b2 = await sub({ accion: "ver_corte" }); assert.equal(tiene(b2), true, "anterior cerrado: lo atrasado entra al actual");
});

test("pantallas: HQ y portal muestran una sola cifra con desglose", () => {
  const h = leer("alianzas-web.js"); assert.match(h, /function resumenCorte\(r\) \{ var d = r\.desglose/); assert.match(h, /Clientes en cuentas de Sublicuentas/);
  const w = leer("alianza-web.js"); assert.match(w, /const desgloseCorte = /); assert.match(w, /desgloseCorte\(r, actualCorte/);
  assert.match(leer("index.html"), /alianzas-web\.js\?v=2026122[0-9]-r2[78][0-9]/); assert.match(leer("alianza.html"), /alianza-web\.js\?v=r2[789][0-9]/);
});

test("R276 · aviso de cierre: una sola cifra «Diana paga» con su desglose (sin Cobrado/Costo)", async () => {
  db.store.delete(`alianza_cortes/publinexthn_${prev.id}`);
  const r = await diana({ accion: "cerrar_corte", periodoId: prev.id, operationId: "op-r276-cierre" });
  assert.equal(r.ok, true, JSON.stringify(r));
  const av = [...db.store.values()].filter((x) => x.tipo === "corte_cerrado").pop();
  assert.match(av.texto, /💰 Diana paga: L/); assert.match(av.texto, /Cuentas completas: L/); assert.doesNotMatch(av.texto, /Cobrado:|Costo:/);
});

test("R277 · Ganancias: «Le doy a Sublicuentas» suma tabla + cuentas completas, y la ganancia las resta", async () => {
  const t = await diana({ accion: "tablero" });
  const m = t.periodos.mes, n = (x) => Number(String(x).replace(/[L,]/g, ""));
  assert.ok("cuentas" in m && "cuotaTabla" in m);
  assert.equal((n(m.cuotaTabla) + n(m.cuentas)).toFixed(2), n(m.cuota).toFixed(2));
  assert.ok(n(m.cuentas) > 0, "la cuenta completa de prueba entra al mes");
  assert.match(leer("alianza-web.js"), /ventas \$\{m\.cuotaTabla\} · cuentas \$\{m\.cuentas\}/);
});

test("R278 · venta registrada ANTES de hacer completa la cuenta: no se cobra dos veces (tabla + cuenta completa)", async () => {
  const cli = (await diana({ accion: "crear_cliente", nombre: "Doble Prueba", operationId: "op-r278-c" })).clienteId;
  db.store.set(`alianza_clientes/${cli}`, { ...db.store.get(`alianza_clientes/${cli}`), servicios: [{ plataforma: "Netflix VIP", plataformaNombre: "Netflix VIP", correo: "doble@ejemplo.test", clave: "x" }] });
  const v = await diana({ accion: "registrar_cobro", clienteId: cli, plataforma: "Netflix VIP", precio: "140", banco: "BAC", cobrado: true, fechaCobro: hoy, operationId: "op-r278-v" });
  assert.equal(v.ok, true, JSON.stringify(v));
  const costoDe = async () => (await sub({ accion: "listar_cobros" })).cobros.find((x) => x.id === v.cobroId);
  await sub({ accion: "fijar_costo_cuenta", plataforma: "Netflix VIP", correo: "doble@ejemplo.test", costo: "73" });
  const antes = await costoDe(); assert.notEqual(antes.costo, "L0.00", "sin cuenta completa lleva tabla");
  const r = await sub({ accion: "guardar_cuenta_completa", plataforma: "Netflix VIP", correo: "doble@ejemplo.test", capacidad: 1, precio: "73", vence: actual.fin });
  assert.equal(r.ok, true, JSON.stringify(r));
  const desp = await costoDe(); assert.equal(desp.costo, "L0.00", "con cuenta completa ya no lleva tabla");
});

test("R279 · porCuenta: cada cuenta del corte con lo que paga, lo que cobró y lo que le queda (sin claves)", async () => {
  const cli = (await diana({ accion: "crear_cliente", nombre: "Cuenta Simple", operationId: "op-r279-c" })).clienteId;
  db.store.set(`alianza_clientes/${cli}`, { ...db.store.get(`alianza_clientes/${cli}`), servicios: [{ plataforma: "Netflix VIP", plataformaNombre: "Netflix VIP", correo: "simple@ejemplo.test", clave: "secretisima" }] });
  await sub({ accion: "guardar_cuenta_completa", plataforma: "Netflix VIP", correo: "simple@ejemplo.test", clave: "secretisima", capacidad: 1, precio: "73", vence: actual.fin });
  await diana({ accion: "registrar_cobro", clienteId: cli, plataforma: "Netflix VIP", precio: "150", banco: "BAC", cobrado: true, fechaCobro: hoy, operationId: "op-r279-v" });
  const v = await diana({ accion: "ver_corte" }); const pc = v.resumen.porCuenta;
  const c = pc.cuentas.find((x) => x.correo === "simple@ejemplo.test");
  assert.ok(c, JSON.stringify(pc.cuentas.slice(0, 3)));
  assert.equal(c.paga, "L73.00"); assert.equal(c.cobrado, "L150.00"); assert.equal(c.queda, "L77.00"); assert.deepEqual(c.clientes, ["Cuenta Simple"]);
  assert.doesNotMatch(JSON.stringify(v), /secretisima/);
  const w = leer("alianza-web.js"); assert.match(w, /📅 Paga el \$\{fd\(f\)\}/); assert.match(w, /'Me queda'/); assert.match(w, /Cobros de cuentas que ya pagué/);
});

test("R280 · revisar corte cerrado: encuentra las ventas cobradas dos veces y el ajuste se rebaja en el corte que corre", async () => {
  const cid = `publinexthn_${prev.id}`;
  db.store.set(`alianza_cortes/${cid}`, { allianceId: "publinexthn", periodoId: prev.id, estado: "CERRADO", aPagarCentavos: 100000 });
  await sub({ accion: "guardar_cuenta_completa", plataforma: "Netflix VIP", correo: "dob.cerrado@ejemplo.test", capacidad: 1, precio: "73", vence: actual.fin });
  db.store.set("alianza_cobros/cob-dob-1", { allianceId: "publinexthn", clienteId: "x1", clienteCodigo: "PUB-9001", clienteNombre: "Dob Uno", plataforma: "Netflix VIP", cuentaCorreo: "dob.cerrado@ejemplo.test", ingresoCentavos: 15000, costoCentavos: 8000, costoOrigen: "tabla_diana", costoVerificado: true, cobroConfirmado: true, fechaCobro: prev.inicio, periodoId: prev.id, corteId: cid });
  db.store.set("alianza_cobros/cob-ok-1", { allianceId: "publinexthn", clienteId: "x2", clienteCodigo: "PUB-9002", clienteNombre: "Sin Doble", plataforma: "HBO Max", cuentaCorreo: "otra@ejemplo.test", ingresoCentavos: 6000, costoCentavos: 3000, costoOrigen: "tabla_diana", costoVerificado: true, cobroConfirmado: true, fechaCobro: prev.inicio, periodoId: prev.id, corteId: cid });
  const v = await sub({ accion: "revisar_corte_cerrado", periodoId: prev.id });
  assert.equal(v.ok, true, JSON.stringify(v)); assert.equal(v.dobles.length, 1); assert.equal(v.dobles[0].cliente, "PUB-9001 Dob Uno"); assert.equal(v.total, "L80.00"); assert.equal(v.quedaba, "L920.00");
  assert.equal((await diana({ accion: "aplicar_ajuste_corte", periodoId: prev.id })).status, 403);
  const antes = await sub({ accion: "ver_corte" });
  const a = await sub({ accion: "aplicar_ajuste_corte", periodoId: prev.id }); assert.equal(a.ok, true, JSON.stringify(a)); assert.equal(a.total, "L80.00");
  assert.equal((await sub({ accion: "aplicar_ajuste_corte", periodoId: prev.id })).status, 409, "no se aplica dos veces");
  const desp = await sub({ accion: "ver_corte" }); const n = (t) => Number(String(t).replace(/[L,]/g, ""));
  assert.equal((n(antes.resumen.aPagar) - n(desp.resumen.aPagar)).toFixed(2), "80.00");
  assert.equal(desp.resumen.desglose.ajustes.n, 1); assert.equal(desp.resumen.desglose.ajustes.total, "-L80.00");
  const suma = ["ventas", "completas", "sublicuentas", "ajustes", "otros"].reduce((t, k) => t + n(desp.resumen.desglose[k].total), 0);
  assert.equal(suma.toFixed(2), n(desp.resumen.aPagar).toFixed(2));
  assert.ok([...db.store.values()].some((x) => x.tipo === "ajuste_corte" && /rebajó L80\.00/.test(x.texto)));
  const v2 = await sub({ accion: "revisar_corte_cerrado", periodoId: prev.id }); assert.equal(v2.ajusteAplicado.monto, "L80.00");
});
