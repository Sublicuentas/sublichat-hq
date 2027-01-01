// R292 · Los sorteos de años anteriores (2026) ya no salen en las URL de clientes (Sublicuentas ni Publinexthn).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const { anioSorteo, sorteoVigenteEnUrl } = await import('../api/sorteos.js');

test('año del sorteo: cierre, sorteo o inicio (ISO o DD/MM/AAAA)', () => {
  assert.equal(anioSorteo({ fechaFin: '2026-12-24T18:00:00.000Z' }), 2026);
  assert.equal(anioSorteo({ fechaInicio: '05/01/2027' }), 2027);
  assert.equal(anioSorteo({}), 0);
});
test('en 2027 los de 2026 no salen; los de 2027 y los sin fecha sí', () => {
  assert.equal(sorteoVigenteEnUrl({ fechaFin: '2026-12-31' }, 2027), false);
  assert.equal(sorteoVigenteEnUrl({ fechaInicio: '2026-12-01', fechaFin: '2027-01-15' }, 2027), true);
  assert.equal(sorteoVigenteEnUrl({ fechaInicio: '2027-01-02' }, 2027), true);
  assert.equal(sorteoVigenteEnUrl({}, 2027), true);
});
test('el filtro se aplica en la carga pública de Sublicuentas y de alianzas', () => {
  const src = fs.readFileSync(new URL('../api/sorteos.js', import.meta.url), 'utf8');
  assert.match(src, /draw\.estado !== "borrador" && sorteoVigenteEnUrl\(draw\)/);
  assert.match(src, /x\.fechaInicio <= hoy && sorteoVigenteEnUrl\(x\)/);
});
