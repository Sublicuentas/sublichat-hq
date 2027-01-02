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
test('R303 pasos: solo los de la URL de 2026 según el modo asignado; nada inventado ni selector de equipo', () => {
  assert.match(js, /if\(modo==='codigo'\) return lista\('📲 Pasos para ingresar en celular',\['Copie e ingrese el correo asignado\.','Presione <b>Siguiente<\/b>\.','Presione <b>Iniciar sesión con código<\/b>\.','Solicite el código a su vendedor cuando aparezca\.'\]\);/);
  assert.match(js, /if\(modo==='perfil'\) return una\('📺 La cuenta ya está vinculada al TV\. Abra el perfil indicado e ingrese su PIN\.'\);/);
  assert.doesNotMatch(js, /data-do="pdev"|data-do="paso"|fila\('guia'/);
});
test('R303 Más sin plataforma; reglas una sola; Mi perfil con todas las fechas; calendario de un toque; ayuda abajo', () => {
  const mas = js.slice(js.indexOf('function masSheet'), js.indexOf('function ayudaSheet'));
  assert.doesNotMatch(mas, /contexto\(/);
  assert.match(js, /function reglasSheet\(trigger\)\{ modal\('reglas','Reglas y garantía',`\$\{reglasGenerales\(\)\}/);
  assert.match(js, /<h3 class="venc-title">Mis vencimientos<\/h3>/);
  assert.match(js, /calendar\.google\.com\/calendar\/render\?/);
  assert.doesNotMatch(js.slice(js.indexOf('function urlGoogleCal'), js.indexOf('function bajarIcs')), /S\.token|location/);
  assert.match(js, /\$\{supportCard\(\)\}<\/div>`;/);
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
  assert.match(js, /else if\(pin\) r\.push\(dato\('pin','PIN'\)\);/, 'R305 · PIN sin perfil en su propia fila, a la izquierda');
  assert.match(js, /pf\.length>1\?`<button data-do="perfiles" class="pf"/, 'selector de perfil solo con varios perfiles');
});
test('R301 botones: Renovar y Ayuda a la vista; «Más» con todo lo demás; ayudas por tipo', () => {
  assert.match(js, /<div class="acc-actions"><button data-do="renew" class="renew-b">/); assert.match(js, /data-do="ayuda" class="help-b"/);
  assert.match(html, /class="mas-btn" data-do="mas"/);
  for (const x of ["filaLink('pagos','Pagos'", "filaLink('promos','Promociones'", "filaLink('premios','Premios'", "fila('notices','Avisos'", "fila('reglas','Reglas y garantía'", "fila('profile','Mi perfil'"]) assert.ok(js.includes(x), x);
  assert.match(js, /No me llegó la invitación/); assert.match(js, /Me pide un código/);
  for (const c of ["case 'mas'", "case 'ayuda'", "case 'codigo'", "case 'guia'", "case 'reglas'", "case 'perfiles'", "case 'pickf'", "case 'reload-ficha'"]) assert.ok(js.includes(c), c);
});
test('R301 el borrador de WhatsApp no lleva enlace ni datos; diseño blanco sin degradados; cache nuevo', () => {
  assert.match(js, /codigo:\['Pedir el código',`Hola, en \$\{serv\} ya presioné «Estoy de viaje» y «Enviar código»/);
  assert.doesNotMatch(js.slice(js.indexOf('const temas={'), js.indexOf('const [titulo,texto]')), /S\.token|S\.ficha|clave/);
  assert.doesNotMatch(css, /gradient\(/);
  assert.match(html, /portal-2027\.js\?v=20270102-r305/); assert.match(html, /portal-2027\.css\?v=20270102-r305/);
});

test('R304 código de viaje solo Netflix Premium y HBO Max; en TV sin Copiar; accesos en memoria para abrir rápido', () => {
  assert.match(js, /const codigoViaje=\(s\)=>tipoAcceso\(s\)==='profile'&&\['netflix','hbomax'\]\.includes\(platKey\(s\.plataforma\)\)/);
  assert.match(js, /Presione <b>«Esta es mi cuenta»<\/b>\./); assert.match(js, /Presione <b>«Estoy de viaje»<\/b>\./);
  assert.match(js, /S\.enTV=equipoDe\(s\)==='TV';/); assert.match(js, /if\(S\.enTV\) return `<div class="data"/);
  assert.match(js, /const CACHE_ACC=new Map\(\);/); assert.match(js, /CACHE_ACC\.clear\(\);/);
  assert.doesNotMatch(js, /localStorage|sessionStorage/);
});
