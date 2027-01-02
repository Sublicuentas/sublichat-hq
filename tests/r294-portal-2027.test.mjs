// R294 · Portal de clientes 2027 (/c/{token}): la ficha llega sin claves y cada servicio/perfil se abre por su código.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const { __r188, salidaPortal, sinCredenciales, codigoServicio } = await import('../api/acceso.js');
const SP = __r188.servicioPublico;
const R = (f) => fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8');
const fut = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`; };
const cli = { nombrePerfil: 'Cliente Prueba' };
const nf = { compraId: 'c-1', plataforma: 'netflix', fechaRenovacion: fut(20), perfiles: [{ nombre: 'P2', perfil: 'Perfil 2', correo: 'a@prueba.test', clave: 'Clave-Ficticia', pinPerfil: '0022', dispositivo: 'cel' }, { nombre: 'P4', perfil: 'Perfil 4', correo: 'a@prueba.test', clave: 'Clave-Ficticia', pinPerfil: '0044', dispositivo: 'cel' }] };
const sp = { compraId: 'c-2', plataforma: 'spotify', fechaRenovacion: fut(40), correo: 'm@prueba.test' };
const venc = { compraId: 'c-3', plataforma: 'hbomax', fechaRenovacion: fut(-5), perfiles: [{ nombre: 'X', correo: 'h@prueba.test', clave: 'Otra-Clave' }] };
const cuerpo = () => ({ ok: true, multi: true, titular: 'Cliente Prueba', servicios: [SP(cli, nf), SP(cli, sp), SP(cli, venc)] });

test('la lista NO lleva correo, clave, PIN ni servidores; sí un código por servicio y qué datos existen', () => {
  const [st, out] = salidaPortal(cuerpo(), {});
  assert.equal(st, null);
  const txt = JSON.stringify(out);
  for (const secreto of ['Clave-Ficticia', '0022', '0044', 'a@prueba.test', 'Otra-Clave']) assert.ok(!txt.includes(secreto), `no debe salir ${secreto}`);
  assert.equal(out.servicios[0].id, codigoServicio(nf)); assert.match(out.servicios[0].id, /^[A-Za-z0-9_-]{12}$/);
  assert.equal(out.servicios[0].perfiles.length, 2); assert.equal(out.servicios[0].perfiles[1].tienePin, true);
  assert.equal(out.servicios[2].tieneDatos, false, 'vencido: sin datos');
});
test('por código: solo ese servicio y ese perfil; código ajeno → 404; vencido → sin datos', () => {
  const lista = salidaPortal(cuerpo(), {})[1].servicios;
  const [st, r] = salidaPortal(cuerpo(), { servicio: lista[0].id, perfil: '1' });
  assert.equal(st, 200); assert.equal(r.acceso.perfil, 1); assert.equal(r.acceso.pin, '0044');
  assert.ok(!JSON.stringify(r).includes('0022'), 'el otro perfil no viaja');
  assert.ok(!JSON.stringify(r).includes('m@prueba.test'), 'los otros servicios no viajan');
  assert.equal(salidaPortal(cuerpo(), { servicio: 'NOEXISTE1234' })[0], 404);
  const v = salidaPortal(cuerpo(), { servicio: lista[2].id })[1];
  assert.equal(v.acceso.vencido, true); assert.ok(!('clave' in v.acceso));
  assert.deepEqual(Object.keys(sinCredenciales({ plataforma: 'x', correo: 'z', clave: 'y' })).filter((k) => ['correo', 'clave'].includes(k)), []);
});
test('enlace de un solo servicio también pasa por la salida (sin claves)', () => {
  const uno = { ok: true, ...SP(cli, sp) };
  const [, out] = salidaPortal(uno, {});
  assert.ok(!('correo' in out)); assert.equal(out.tieneDatos, true);
  assert.equal(salidaPortal(uno, { servicio: out.id })[1].acceso.correo, 'm@prueba.test');
});
test('página privada: noindex, sin referer, Inter local, portal 2027 y sin guardar datos en el teléfono', () => {
  const h = R('acceso.html'), js = R('portal-2027.js'), css = R('portal-2027.css');
  assert.match(h, /<meta name="robots" content="noindex, nofollow, noarchive">/); assert.match(h, /<meta name="referrer" content="no-referrer">/);
  assert.match(h, /\/portal-2027\.js\?v=[\w-]+" defer/); assert.match(h, /id="portal-juego-slot"|juego-premio\.js/);
  assert.doesNotMatch(js, /localStorage|sessionStorage/, 'nada privado en almacenamiento local');
  assert.match(js, /pedirAcceso\(\{token:S\.token,servicio:s\.id,perfil\}\)/); // R298 · por POST, nada en la URL
  assert.doesNotMatch(js, /api\/acceso\?token=/);
  assert.match(js, /if\(mio!==S\.req\|\|!sheet\.open\|\|sheet\.dataset\.view!=='access'\) return;/, 'descarta respuestas tardías');
  assert.match(js, /document\.addEventListener\('visibilitychange',\(\)=>\{ if\(document\.hidden\) ocultarTodo\(\); \}\);/);
  assert.match(js, /n<=3\) return `<div class="choices services"/, '2 o 3 cuentas: pestañas'); assert.match(js, /class="acct-picker" data-do="cuentas"/, '4 o más: selector');
  assert.match(js, /wa\.me\/\$\{tel\}\?text=/); assert.doesNotMatch(js.slice(js.indexOf("case 'wa'"), js.indexOf("case 'wa'") + 300), /S\.token/, 'el mensaje de WhatsApp no lleva el enlace');
  assert.match(css, /font-family:Inter;src:url\("\/assets\/portal-2027\/inter-400\.woff"\)/);
  assert.doesNotMatch(css, /gradient\(/);
  assert.ok(fs.existsSync(new URL('../assets/portal-2027/Inter-OFL.txt', import.meta.url)));
});
