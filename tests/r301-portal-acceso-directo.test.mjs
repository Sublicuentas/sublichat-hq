// R301 · Portal /c/{token} «Acceso directo»: logos arriba, una ficha a la vez, Renovar y Ayuda a la vista, el resto en «Más».
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const R = (f) => readFileSync(new URL('../' + f, import.meta.url), 'utf8');
const js = R('portal-2027.js'), css = R('portal-2027.css'), html = R('acceso.html');

test('R301 primera pantalla según cantidad de cuentas', () => {
  assert.match(js, /const n=S\.servicios\.length; if\(n<2\) return '';/, '1 cuenta: sin selector, ficha directa');
  assert.match(js, /No hay cuentas disponibles/, '0 cuentas: aviso y ayuda');
  assert.match(js, /if\(n<=4\) return idx;/, '2 a 4: todos los logos');
  assert.match(js, /if\(!top\.includes\(S\.sel\)\) top\[3\]=S\.sel;/, 'la elegida desde la lista ocupa el 4.º lugar');
  assert.match(js, /Ver todas \(\$\{n\}\)/);
  assert.match(js, /class="tick" aria-hidden="true"/, 'selección con visto, no solo color');
  assert.match(css, /\.quick button\.sel:after\{content:""/, 'y con línea');
  assert.match(js, /class="biglist" role="list"/, 'lista completa en 2 columnas');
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
  assert.match(js, /data-do="renew" class="renew-b"/); assert.match(js, /data-do="ayuda" class="help-b"/);
  assert.match(html, /class="mas-btn" data-do="mas"/);
  for (const x of ["fila('guia','Cómo entrar'", "filaLink('pagos','Pagos'", "filaLink('promos','Promociones'", "filaLink('premios','Premios'", "fila('notices','Avisos'", "fila('reglas','Reglas y garantía'", "fila('profile','Mi perfil'"]) assert.ok(js.includes(x), x);
  assert.match(js, /No me llegó la invitación/); assert.match(js, /Cómo entrar a la TV/); assert.match(js, /Me pide un código/);
  for (const c of ["case 'mas'", "case 'ayuda'", "case 'codigo'", "case 'guia'", "case 'reglas'", "case 'perfiles'", "case 'pickf'", "case 'reload-ficha'"]) assert.ok(js.includes(c), c);
});
test('R301 el borrador de WhatsApp no lleva enlace ni datos; diseño blanco sin degradados; cache nuevo', () => {
  assert.match(js, /codigo:\['Pedir ayuda con el código',`Hola, me aparece un código al entrar a \$\{serv\}/);
  assert.doesNotMatch(js.slice(js.indexOf('const temas={'), js.indexOf('const [titulo,texto]')), /S\.token|S\.ficha|clave/);
  assert.doesNotMatch(css, /gradient\(/);
  assert.match(html, /portal-2027\.js\?v=20270101-r301/); assert.match(html, /portal-2027\.css\?v=20270101-r301/);
});
