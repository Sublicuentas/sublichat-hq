// R244 · Publinexthn: logo visible, catálogo completo al pedir, costos desplegables y «A pagar a Sublicuentas» (Diana y Sublicuentas)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const R = (f) => fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8');
test('el emblema no se oscurece', () => {
  assert.match(R('alianza-valki.css'), /html\.az-valki \.az-hero-pj\{mix-blend-mode:normal!important;/);
});
test('pedido con el catálogo de Sublicuentas por categorías y con logos', () => {
  const s = R('alianza-web.js');
  assert.match(s, /\['Perfiles de streaming', \[\['Netflix VIP', 'netflix'\]/);
  assert.match(s, /\['TV Digital', /); assert.match(s, /\['Música', /); assert.match(s, /\['Software', /); assert.match(s, /\['Cuentas completas', /);
  const f = s.slice(s.indexOf('async function formPedido()'), s.indexOf('function formIncidencia('));
  assert.match(f, /catalogoHtml\(\)/); assert.match(f, /Elija el servicio del catálogo\./);
  const bloque = s.slice(s.indexOf('const CATALOGO = ['), s.indexOf('const catalogoHtml'));
  for (const [, xs] of [...bloque.matchAll(/\['[^']+', '([a-z0-9-]*)'\]/g)].map((m) => [0, m[1]])) if (xs) assert.ok(fs.existsSync(new URL(`../assets/platformas/${xs}.jpg`, import.meta.url)), xs);
});
test('a pagar a Sublicuentas por plataforma, en el portal y en Sublicuentas', () => {
  assert.match(R('api/alianza.js'), /costosPorPlataforma: \(\(\) => \{ const inc = new Set\(k\.incluidos\);/);
  assert.match(R('alianza-web.js'), /A pagar a Sublicuentas/);
  assert.match(R('alianza-web.js'), /<details class="vk-desp">/);
  assert.match(R('alianzas-web.js'), /Lo que Diana le paga a Sublicuentas · por plataforma/);
});
