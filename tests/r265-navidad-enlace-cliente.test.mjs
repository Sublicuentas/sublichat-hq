// R265 · Motivos navideños en el enlace de todos los clientes, solo hasta el 31/12/2026.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const js = fs.readFileSync(new URL('../acceso-navidad.js', import.meta.url), 'utf8');
const html = fs.readFileSync(new URL('../acceso.html', import.meta.url), 'utf8');
test('cargado en acceso.html y con fecha límite 31/12/2026', () => {
  assert.match(html, /\/acceso-navidad\.css\?v=r265/); assert.match(html, /\/acceso-navidad\.js\?v=r265" defer/);
  assert.match(js, /hoyHN >= '2026-12-01' && hoyHN <= '2026-12-31'/);
  assert.match(js, /¡Felices fiestas y próspero 2027!/);
  assert.doesNotMatch(fs.readFileSync(new URL('../acceso-navidad.css', import.meta.url), 'utf8'), /gradient/);
});
