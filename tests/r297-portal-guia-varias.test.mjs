// R297 · Guía del portal: el cliente NO entra con contraseña salvo excepciones; mensaje de varias plataformas en Web y Publinexthn.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const leer = (f) => readFileSync(new URL('../' + f, import.meta.url), 'utf8');

test('R297 portal: celular y PC sin clave visible → pasos con código; excepciones con clave', () => {
  const p = leer('portal-2027.js');
  assert.match(p, /const conClave=k==='vipnetflix'\|\|k==='primevideo'\|\|perfilesDe\(s\)\.some\(x=>x\.tieneClave===true\)/);
  assert.match(p, /const porCodigo=modo==='codigo'\|\|\(!conClave&&v!=='tv'\)/);
  assert.match(p, /if\(porCodigo&&v!=='tv'\) return \{pasos:\['Copie e ingrese el correo asignado\.','Presione «Siguiente»\.','Presione «Iniciar sesión con código»\./);
  // el paso con contraseña solo queda después de descartar el código
  assert.ok(p.indexOf("pegue el correo y la contraseña") > p.indexOf('if(porCodigo&&v!==\'tv\')'));
});
test('R297 Web y Publinexthn: varias plataformas en la misma URL', () => {
  const w = leer('sublichat-app.js');
  assert.match(w, /plataformas:fichaPlataformasDeLaUrl\(\)/); assert.match(w, /Su acceso a sus \*plataformas premium\* ya está listo/);
  const a = leer('alianza-web.js');
  assert.match(a, /MENSAJES_FICHA_VARIAS/); assert.match(a, /f\.servicios\.map\(\(sv\) => sv\.plataforma\)\)/);
});
