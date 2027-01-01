// R235 · cuota de Firestore (APK), login de la alianza, intro navideño y figuras Eduna en celular
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const leer = (f) => fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8');

test('mobile-core guarda 10 min las páginas de finanzas; clientes e inventario siempre frescos', () => {
  const s = leer('api/mobile-core.js');
  assert.match(s, /const CACHE_FIN_MS = 10 \* 60 \* 1000;/);
  assert.match(s, /const cacheable = resource === 'finanzas_movimientos' \|\| resource === 'finanzas';/);
  assert.ok(s.indexOf('CACHE_FIN.get(ck)') < s.indexOf('const snap = await query.get();'), 'la memoria se revisa antes de leer Firestore');
});

test('login: la clave fijada en Sublichat se revisa antes que ALIANZA_USERS_JSON', () => {
  const s = leer('api/login.js');
  assert.ok(s.indexOf('collection("alianza_usuarios")') < s.indexOf('process.env.ALIANZA_USERS_JSON'));
});

test('intro navideño: solo en temporada, celular, mismo intro; CSS y JS cargados', () => {
  const html = leer('index.html'), js = leer('intro-navidad.js'), css = leer('intro-navidad.css');
  assert.match(html, /<link rel="stylesheet" href="\/intro-navidad\.css\?v=r235">/);
  assert.match(html, /<button type="button" class="e3i-saltar" id="introSaltar">Saltar<\/button>\n<\/div>\n<script src="\/intro-navidad\.js\?v=r235"><\/script>/);
  assert.match(js, /return m === 12;/); // R291: solo diciembre
  assert.match(js, /min-width:760px/);
  assert.match(js, /sublichat_intro_seen/);
  assert.doesNotMatch(css, /radial-gradient|(?<!repeating-)linear-gradient\(/, "sin difuminados (las rayas del bastón son de corte limpio)");
});

test('figuras Eduna con tamaño propio (no se estiran si el CSS llega tarde)', () => {
  assert.match(leer('ui-eduna.js'), /s\.setAttribute\('width', vb\[2\]\); s\.setAttribute\('height', vb\[3\]\);/);
});
