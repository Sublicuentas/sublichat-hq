// R243 · Publinexthn con el estilo Valkivid: día/noche, menú lateral por grupos, ☰ en celular y transiciones
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const R = (f) => fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8');
test('alianza.html carga el tema después del portal', () => {
  const h = R('alianza.html');
  assert.ok(h.indexOf('/alianza-web.css?v=') < h.indexOf('/alianza-valki.css?v=r2'));
  assert.ok(h.indexOf('/alianza-web.js?v=') < h.indexOf('/alianza-valki.js?v=r2'));
});
test('tema: Rajdhani propia, rojo de la plantilla, noche y sin difuminados', () => {
  const c = R('alianza-valki.css');
  assert.match(c, /url\(\/assets\/alianza\/fuentes\/rajdhani-latin-700-normal\.woff2\)/);
  assert.match(c, /--vk-rojo:#ff4654/);
  assert.match(c, /html\.az-valki\.az-noche\{/);
  assert.doesNotMatch(c, /gradient\(/);
  for (const w of [500, 600, 700]) assert.ok(fs.existsSync(new URL(`../assets/alianza/fuentes/rajdhani-latin-${w}-normal.woff2`, import.meta.url)));
});
test('menú por grupos en el orden pedido, ☰ y día/noche recordado', () => {
  const j = R('alianza-valki.js');
  assert.match(j, /\{ titulo: 'Ventas', icono: 'pedidos', items: \['clientes', 'cuentas', 'pedidos', 'renovaciones', 'combos'\] \}/);
  assert.match(j, /\{ titulo: 'Dinero', icono: 'finanzas', items: \['finanzas', 'ganancias', 'cortes', 'reportes'\] \}/);
  assert.match(j, /var LLAVE = 'publinexthn-tema';/);
  assert.match(j, /hb\.className = 'vk-hamb'/);
  assert.doesNotMatch(j, /Naara|Libni/);
});
