// R231 · Portal de Publinexthn: efectos y íconos de la plantilla Eduna, y cambios instantáneos (memoria de lecturas).
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
const leer = (f) => fs.readFileSync(new URL("../" + f, import.meta.url), "utf8");
const js = leer("alianza-web.js"), css = leer("alianza-web.css");

test("íconos de la plantilla (UIcons) en subconjunto liviano; sin los íconos de trazo genéricos", () => {
  for (const f of ["uicons-rr.woff2", "uicons-sr.woff2"]) { const t = fs.statSync(new URL("../assets/alianza/iconos/" + f, import.meta.url)).size; assert.ok(t > 1000 && t < 30000, f + " pesa " + t); }
  assert.match(css, /@font-face\{font-family:azi-rr;src:url\('\/assets\/alianza\/iconos\/uicons-rr\.woff2'\)/);
  assert.match(js, /const ICONO = \{ inicio: 'home'/); assert.doesNotMatch(js, /const ICON = \{/);
  assert.match(css, /\.azi-home:before\{content:"\\f/); assert.match(js, /az-kpi-ico az-bg-/);
});

test("efectos de mouse de la plantilla: bola que sigue, tarjetas 3D, portada en capas, flecha en botones; solo con mouse", () => {
  assert.match(js, /\(hover: hover\) and \(pointer: fine\)/); assert.match(js, /bola\.id = 'azCursor'/);
  assert.match(js, /perspective\(800px\) rotateX/); assert.match(js, /\.az-dec'\)\.forEach/);
  assert.match(css, /#azCursor\.sobre\{/); assert.match(css, /\.az-btn-main::after,\.az-btn-rojo::after\{font-family:azi-rr;content:"\\f17d"/);
  assert.match(js, /function partirTitulo/); assert.match(js, /function contarNumeros/); assert.match(js, /IntersectionObserver/);
  assert.doesNotMatch(css.split("R231")[1], /gradient/i, "sin degradados");
});

test("instantáneo: lo leído se reutiliza, se precarga y se borra con cualquier cambio; la entrada solo al cambiar de sección", () => {
  assert.match(js, /const LECTURA = \/\^\(listar_\|ver_\|tablero\$/); assert.match(js, /if \(!LECTURA\.test\(accion\)\) \{ const r = await apiRed\(accion, datos\); memoria\.clear\(\); return r; \}/);
  assert.match(js, /function precargar\(\)/); assert.match(js, /precargar\(\); \/\/ R231/); assert.match(js, /memoria\.clear\(\); \/\/ R231/);
  assert.match(js, /if \(!entrada\) return; \/\/ mismo lugar/);
  assert.match(js, /cargando\._t = setTimeout/, "el «cargando» solo sale si de verdad tarda");
  assert.match(leer("alianza.html"), /alianza-web\.(css|js)\?v=r2[3-9][0-9]/);
});
