// R268 · APK en vivo (mobile-core «cambios»), avisos de pagos a proveedores en Inicio y Pendientes con buscador.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const PP = require("../api/_pagos-proveedor.js");
const leer = (f) => fs.readFileSync(new URL("../" + f, import.meta.url), "utf8");

test("pagos a proveedores: 3 días, mañana, hoy y vencidos (misma regla que bot y APK)", () => {
  const xs = PP.pagosProximos({ inv: [{ id: "p1", plataforma: "primevideo", correo: "p@ejemplo.test" }], cfgs: [{ id: "p1", frecuencia: "mensual", proximoPago: "2026-12-16" }], vipExtras: [{ id: "v", correo: "x@ejemplo.test", proximoPagoProveedor: "2026-12-10", estadoSeguimiento: "activo" }] }, "2026-12-16");
  assert.deepEqual(xs.map((x) => x.cuando), ["vencido hace 6 días", "hoy"]);
  assert.match(leer("api/_finanzas-panel.js"), /accion === "finp_avisos_pagos"/);
  assert.match(leer("api/_finanzas-panel.js"), /ACCIONES_PANEL = Object\.freeze\(\["finp_avisos_pagos",/);
  assert.match(leer("index.html"), /avisos-pagos-web\.js\?v=20261216-r268/);
});

test("mobile-core: «cambios» trae solo lo que cambió (Timestamp, texto e número) y fichas por id", () => {
  const s = leer("api/mobile-core.js");
  assert.match(s, /if \(action === 'cambios'\) return cambiosResource\(req, res\);/);
  assert.match(s, /ref\.where\(campo, '>=', ts\)/); assert.match(s, /ref\.where\(campo, '>=', iso\)\.where\(campo, '<', '2100'\)/); assert.match(s, /ref\.where\(campo, '>=', desde\)/);
  assert.match(s, /db\.getAll\(\.\.\.ids\.map/);
  assert.match(s, /completo:true/);
});

test("Pendientes web: buscador, orden, fecha de la deuda y el formulario queda a la vista", () => {
  const s = leer("pendientes-web.js");
  assert.match(s, /data-pw-q placeholder="🔎 Buscar cliente, vendedor o plataforma"/);
  assert.match(s, /data-pw-ord/); assert.match(s, /<small>desde /); assert.match(s, /scrollIntoView\(\{ block: 'center'/);
});
