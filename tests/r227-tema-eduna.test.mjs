// R227 · Tema Eduna (predeterminado) en Sublichat Web y portal Publinexthn. Solo piel visual.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const R = (f) => fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8');
const css = R('ui-eduna.css'), js = R('ui-eduna.js'), html = R('index.html'), app = R('sublichat-app.js'), perfil = R('api/perfil.js');
test('Eduna solo aplica con <html class="tema-eduna">: Ejecutivo clásico y Lego quedan intactos', () => {
  const reglas = css.replace(/\/\*[\s\S]*?\*\//g, '').replace(/@import url\([^)]*\);/g, '').replace(/@keyframes[^{]+\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g, '');
  const selectores = [...reglas.matchAll(/([^{}]+)\{[^{}]*\}/g)].map((m) => m[1].trim()).filter((s) => s && !s.startsWith('@') && !/^(from|to|\d+%)/.test(s));
  for (const sel of selectores) for (const parte of sel.split(',')) assert.match(parte.trim(), /^html\.tema-eduna/, `regla sin alcance: ${parte.trim().slice(0, 80)}`);
  assert.doesNotMatch(css, /linear-gradient|conic-gradient/, 'sin degradados (solo puntos decorativos)');
  assert.match(css, /prefers-reduced-motion/);
  assert.match(js, /if \(!activo\(\)\) return;/);
});
test('index.html: clase antes de pintar, hoja y script al final; tema guardado por usuario con Eduna como predeterminado', () => {
  assert.match(html, /<head>\n<script>\/\* R227[\s\S]*?classList\.add\('tema-eduna'\)/);
  assert.match(html, /ui-eduna\.css\?v=2026(?:1130|12\d\d)-r23[0-9]"><!--[^>]*-->\n(?:<link[^\n]*(?:Inter:wght|entrada-3d)[^\n]*\n|<script defer src="\.\/entrada-3d[^\n]*\n)*<script defer src="\.\/ui-eduna\.js\?v=2026(?:1130|12\d\d)-r23[0-9]"><\/script>\n<\/body>/);
  assert.match(app, /data-tema-ui="eduna"/); assert.match(app, /classList\.toggle\('tema-eduna',t==='eduna'\)/);
  assert.match(perfil, /body\.temaUi === 'eduna'/, 'el servidor guarda la elección');
});
test('Publinexthn (web y APK): portada Eduna con su personaje; sin nombres internos', () => {
  const a = R('alianza-web.js'), c = R('alianza-web.css'), h = R('alianza.html');
  assert.match(a, /heroHtml\('Bienvenida a Publinexthn'/); assert.match(c, /\.az-hero\{/); assert.match(h, /id="azLogin" class="e3 e3-pub"/); // R291 · la portada vieja pasó a la entrada 3D
  assert.doesNotMatch(c, /linear-gradient/);
  for (const t of [css, js, a, c, h]) assert.doesNotMatch(t, /naara|libni/i);
});
