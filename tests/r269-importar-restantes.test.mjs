// R269 · Subir otra vez el Excel de Diana con los clientes que faltan: lo ya importado se omite (no bloquea); repetido en el mismo archivo sí es error.
import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const M = createRequire(import.meta.url)("../api/_alianza-motor.js");
const H = ["Nombre cliente", "Servicio", "Precio venta HNL", "Correo cuenta administrada", "Clave cuenta", "Fecha inicio AAAA-MM-DD", "Fecha renovación AAAA-MM-DD", "Dispositivo (Celular o TV)", "Observaciones"];
const A = ["Ana Prueba", "Netflix VIP", 150, "a@ejemplo.test", "x1", null, "2026-12-20", null, null], B = ["Beto Prueba", "Disney Premium", 90, "b@ejemplo.test", "x2", null, "2026-12-21", "TV", null];
test("lo ya importado se omite y el resto se puede importar", () => {
  const ya = new Set(M.previaImportacion([H, A], { allianceId: "publinexthn" }).servicios.map((s) => s.clave));
  const p = M.previaImportacion([H, A, B], { allianceId: "publinexthn", existentes: ya });
  assert.equal(p.errores, 0); assert.equal(p.listo, true); assert.equal(p.servicios.length, 1); assert.equal(p.omitidas, 1);
  assert.ok(p.avisos.some((x) => x.fila === 2 && /ya estaba importado, se omite/.test(x.texto)));
});
test("repetido dentro del mismo archivo sigue siendo error", () => {
  assert.equal(M.previaImportacion([H, A, A], { allianceId: "publinexthn" }).errores, 1);
});
