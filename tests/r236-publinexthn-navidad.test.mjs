// R236 · Modo navideño del portal de Publinexthn: temporada, carga y trineo una sola vez
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const R = (f) => fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8');
test('alianza.html carga el modo navideño después del portal', () => {
  const h = R('alianza.html');
  assert.match(h, /<link rel="stylesheet" href="\/alianza-navidad\.css\?v=r236">/);
  assert.ok(h.indexOf('/alianza-web.js?v=') < h.indexOf('/alianza-navidad.js?v=r236'));
});
test('solo en temporada, decorativo y sin difuminados', () => {
  const js = R('alianza-navidad.js'), css = R('alianza-navidad.css');
  assert.match(js, /if \(!forzar && !\(m === 12 \|\| \(m === 1 && d <= 6\)\)\) return;/);
  assert.match(css, /\.nvz-nevada\{position:fixed;inset:0;z-index:40;pointer-events:none\}/);
  assert.match(css, /\.nvz-trineo\{position:fixed;[^}]*pointer-events:none;animation:nvzTrineoX 6s linear both\}/);
  assert.doesNotMatch(css, /gradient\(/);
  assert.doesNotMatch(js, /Naara|Libni/);
});
test('el trineo pasa una sola vez por sesión', () => {
  const js = R('alianza-navidad.js');
  assert.match(js, /if \(trineoListo \|\| quieto\) return;\n    trineoListo = true; try \{ sessionStorage\.setItem\('az_trineo', '1'\); \}/);
});
