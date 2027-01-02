// R301 · Portal /c/{token} «Acceso directo»: logos arriba, una ficha a la vez, Renovar y Ayuda a la vista, el resto en «Más».
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const R = (f) => readFileSync(new URL('../' + f, import.meta.url), 'utf8');
const js = R('portal-2027.js'), css = R('portal-2027.css'), html = R('acceso.html');

test('R302 lista hacia abajo como la URL de 2026; una cuenta abierta a la vez', () => {
  assert.match(js, /Mis cuentas activas <strong>\(\$\{n\} \$\{n===1\?'acceso':'accesos'\}\)<\/strong>/);
  assert.match(js, /<div class="acc-list">\$\{filas\.map\(\(\{s,i\}\)=>filaCuenta\(s,i\)\)/, 'filas hacia abajo');
  assert.match(js, /data-do="abrir" data-plan="\$\{i\}" aria-expanded="\$\{abierta\}"/);
  assert.match(js, /S\.abierta=lista\.length===1;/, '1 cuenta: abierta directo; varias: no se adivina cuál');
  assert.match(js, /No hay cuentas disponibles/);
  assert.match(js, /n>8\?`<label class="search">/, 'muchas cuentas: buscador');
  assert.match(css, /\.acc-list\{display:flex;flex-direction:column/);
});
test('R302 «Cómo entrar» paso a paso con las guías reales y el equipo asignado; «Ya entré» no registra nada', () => {
  assert.match(js, /if\(!v\.includes\(S\.guia\)\) S\.guia=guiaInicial\(s\);/);
  assert.match(js, /Paso \$\{S\.paso\+1\} de \$\{n\}/);
  assert.match(js, /if\(d==='fin'\) S\.pasoListo=true;/);
  assert.doesNotMatch(js.slice(js.indexOf("case 'paso'"), js.indexOf("case 'pdev'")), /fetch|pedirAcceso|wa\.me/);
});
test('R301 ventas de la misma plataforma quedan separadas con alias', () => {
  assert.match(js, /function cortoLogo\(s,i\)/);
  assert.match(js, /const titulo=\(t==='player'\?nombreCorto\(s\):nombrePlat\(s\)\)\+\(S\.servicios\.filter/);
});
test('R301 una ficha: datos por POST solo de esa venta y perfil; respuestas tardías descartadas', () => {
  assert.match(js, /const mio=\+\+S\.reqF, perfil=S\.perfil;/);
  assert.match(js, /pedirAcceso\(\{token:S\.token,servicio:s\.id,perfil\}\)/);
  assert.match(js, /if\(mio!==S\.reqF\|\|!vivo\|\|vivo\.dataset\.ficha!==String\(s\.id\)\|\|vivo\.dataset\.perfil!==String\(perfil\)\) return;/);
  assert.match(js, /function olvidarFicha\(\)\{ S\.reqF\+\+; S\.ficha=null;/, 'al cambiar se borran los datos anteriores');
  assert.doesNotMatch(js, /\/api\/acceso\?/);
});
test('R301 PIN y clave a la vista (orden del dueño, R298) y «Copiado» solo si se copió', () => {
  assert.doesNotMatch(js, /data-do="show" data-key=/);
  assert.match(js, /if\(ok\)\{ btn\.innerHTML=icon\('check'\)\+etq\[0\];/);
  assert.match(js, /if\(pfBtn\|\|pin\) r\.push/, 'fila de PIN solo si tiene');
  assert.match(js, /pf\.length>1\?`<button data-do="perfiles" class="pf"/, 'selector de perfil solo con varios perfiles');
});
test('R301 botones: Renovar y Ayuda a la vista; «Más» con todo lo demás; ayudas por tipo', () => {
  assert.match(js, /<div class="acc-actions"><button data-do="renew" class="renew-b">/); assert.match(js, /data-do="ayuda" class="help-b"/);
  assert.match(html, /class="mas-btn" data-do="mas"/);
  for (const x of ["fila('guia','Cómo entrar'", "filaLink('pagos','Pagos'", "filaLink('promos','Promociones'", "filaLink('premios','Premios'", "fila('notices','Avisos'", "fila('reglas','Reglas y garantía'", "fila('profile','Mi perfil'"]) assert.ok(js.includes(x), x);
  assert.match(js, /No me llegó la invitación/); assert.match(js, /Cómo entrar a la TV/); assert.match(js, /Me pide un código/);
  for (const c of ["case 'mas'", "case 'ayuda'", "case 'codigo'", "case 'guia'", "case 'reglas'", "case 'perfiles'", "case 'pickf'", "case 'reload-ficha'"]) assert.ok(js.includes(c), c);
});
test('R301 el borrador de WhatsApp no lleva enlace ni datos; diseño blanco sin degradados; cache nuevo', () => {
  assert.match(js, /codigo:\['Pedir ayuda con el código',`Hola, me aparece un código al entrar a \$\{serv\}/);
  assert.doesNotMatch(js.slice(js.indexOf('const temas={'), js.indexOf('const [titulo,texto]')), /S\.token|S\.ficha|clave/);
  assert.doesNotMatch(css, /gradient\(/);
  assert.match(html, /portal-2027\.js\?v=20270101-r302/); assert.match(html, /portal-2027\.css\?v=20270101-r302/);
});
