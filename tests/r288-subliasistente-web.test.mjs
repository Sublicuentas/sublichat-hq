import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const app = fs.readFileSync('sublichat-app.js', 'utf8');
const ui = fs.readFileSync('ui-v2.js', 'utf8');
const html = fs.readFileSync('index.html', 'utf8');
const web = fs.readFileSync('subliasistente-web.js', 'utf8');
const css = fs.readFileSync('subliasistente.css', 'utf8');

test('R288 · SubliAsistente queda en el menú, pantalla y permisos de Sublichat', () => {
  assert.match(app, /subliasistente:\['💬','SubliAsistente'\]/);
  assert.match(app, /ensureScreen\('subliasistente'/);
  assert.match(app, /screen==='subliasistente'&&window\.SublichatSubliAsistente\)window\.SublichatSubliAsistente\.open\(\)/);
  assert.match(app, /if\(screen==='subliasistente'\)return !!norm\(currentUser\(\)\)/);
  assert.match(app, /window\.sublichatIrA=function/);
  assert.match(ui, /items: \['subliasistente', 'sorteos'/);
});

test('R288 · la ficha del cliente tiene «Responder con SubliAsistente» sin precio inventado', () => {
  assert.match(app, /💬 Responder con SubliAsistente/);
  const trozo = app.slice(app.indexOf('data-sa-responder'), app.indexOf('data-sa-responder') + 1400);
  assert.doesNotMatch(trozo, /precio:/, 'la ficha no manda precio: se verifica en SubliAsistente');
});

test('R288 · index.html carga CSS, núcleo y módulo con la misma versión', () => {
  for (const f of ['subliasistente.css', 'subliasistente-core.js', 'subliasistente-web.js']) assert.ok(html.includes('/' + f + '?v=20261228-r288'), f);
  assert.ok(html.indexOf('subliasistente-core.js') < html.indexOf('subliasistente-web.js'));
});

test('R288 · diseño del manual: sin degradados, botón rojo con base, movimiento reducido', () => {
  assert.doesNotMatch(css, /gradient\(/);
  assert.match(css, /#E2231A/i); assert.match(css, /#A4251D/i);
  assert.match(css, /prefers-reduced-motion/);
  assert.match(css, /224px/);
});

test('R288 · la web nunca envía sola ni copia la nota interna', () => {
  assert.doesNotMatch(web, /KeyboardEvent\(['"]keydown['"][^)]*Enter/);
  assert.doesNotMatch(web, /notaInterna[^;]*writeText/);
});

test('R288 · núcleo compartido: ranking y depuración', () => {
  const C = require('../subliasistente-core.js');
  const banco = JSON.parse(fs.readFileSync('lib/subliasistente/respuestas-v2.json', 'utf8'));
  assert.equal(C.validarBanco(banco).ok, true);
  assert.equal(C.buscar(banco.respuestas, '/spam')[0].cmd.replace(/^\//, ''), 'spam');
  const d = C.depurar('mi correo ana@x.com y clave: 1234abcd, cel 9999-8888').texto;
  assert.doesNotMatch(d, /ana@x\.com|1234abcd|9999-8888/);
});
