// R228 · Ajustes 30/11/2026: plantillas cortas con «Conectamos tu entretenimiento», Sublicuentas 1 y 2 con pagos y sorteos,
// botones Copiar pequeños, Diana socia = pago pendiente a su cargo.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const R = (f) => fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8');
test('seis plantillas de entrega cortas, garantía corta dentro, slogan nuevo; nada del slogan viejo', () => {
  const app = R('sublichat-app.js');
  assert.equal((app.match(/despedida: "\*Sublicuentas · Conectamos tu entretenimiento\*"/g) || []).length, 6);
  assert.match(app, /const texto=t\.cuerpo\+"\\n\\n_⚠️ Garantía válida al cumplir las reglas\._\\n"\+t\.despedida;/);
  for (const f of ['sublichat-app.js', 'sala-3d.js']) assert.doesNotMatch(R(f), /Conectamos emociones|creamos experiencias/);
});
test('«Sublicuentas 1» y «Sublicuentas 2» ven Métodos de pago y Sorteos en la ficha (servidor y página)', async () => {
  const src = R('api/portal-cliente.js'); assert.match(src, /if \(\/\^sublicuentas\? \?\\d\{1,2\}\$\/\.test\(valueNorm\)\) return 'sublicuentas';/);
  assert.match(R('portal-cliente-publico.js'), /if\(\/\^sublicuentas\? \?\\d\{1,2\}\$\/\.test\(normalized\)\)return 'sublicuentas';/);
  const { sorteoVendorGroup } = await import('../api/_sorteos-lib.js');
  for (const v of ['Sublicuentas 1', 'Sublicuentas 2', 'sublicuentas2', 'Sublicuentas']) assert.equal(sorteoVendorGroup(v), 'sublicuentas', v);
  assert.equal(sorteoVendorGroup('Geisell'), 'geisell'); assert.equal(sorteoVendorGroup('Sublicuentas Pro'), 'sublicuentas pro', 'solo número, no cualquier nombre');
});
test('ficha: botones Copiar más pequeños', () => { assert.match(R('portal-2027.css'), /\.field button\{min-height:44px;min-width:44px;border-radius:12px/); }); // R294 · portal 2027 (44 px táctiles)
test('Diana socia: la hoja de pago abre en «Pago pendiente» a su cargo en renovación y compra', () => {
  const app = R('sublichat-app.js');
  assert.match(app, /const PAGO_OP_SOCIAS_PENDIENTE=new Set\(\["diana"\]\);/);
  assert.match(app, /if\(PAGO_OP_SOCIAS_PENDIENTE\.has\(pagoOpClave\(vendedor\)\)\)\{st\.modo="pendiente";st\.responsable="vendedor";/);
  assert.equal((app.match(/pedirPagoOperacion\(\{tipo:[^;]*vendedor:/g) || []).length, 4, 'las 4 entradas pasan el vendedor');
});
