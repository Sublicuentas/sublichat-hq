// R298 · Portal: PIN y clave a la vista; enlace, servicio y perfil viajan por POST (nunca en la URL).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import handler from '../api/acceso.js';
const js = readFileSync(new URL('../portal-2027.js', import.meta.url), 'utf8');

test('R298 PIN y clave sin ocultar (sin ojito)', () => {
  assert.match(js, /<input id="val-\$\{key\}" type="text" readonly/);
  assert.doesNotMatch(js, /type="\$\{masked\?'password'/);
  assert.doesNotMatch(js, /data-do="show" data-key=/);
});
test('R298 el portal pide por POST con los datos en el cuerpo', () => {
  assert.match(js, /fetch\('\/api\/acceso',\{method:'POST',headers:\{'Content-Type':'application\/json'\},body:JSON\.stringify\(datos\)/);
  assert.doesNotMatch(js, /\/api\/acceso\?/);
});
const resFalso = () => { const r = { code: 200, body: null, headers: {}, setHeader(k, v) { this.headers[k] = v; }, status(c) { this.code = c; return this; }, json(b) { this.body = b; return this; } }; return r; };
test('R298 la API acepta POST y valida el enlace del cuerpo; otros métodos no', async () => {
  let r = resFalso(); await handler({ method: 'POST', body: { token: 'x' }, headers: {}, socket: {} }, r);
  assert.equal(r.code, 400, 'token inválido en el cuerpo'); assert.match(r.body.error, /Enlace inválido/);
  r = resFalso(); await handler({ method: 'PUT', body: {}, headers: {}, socket: {} }, r);
  assert.equal(r.code, 405); assert.equal(r.headers.Allow, 'GET, POST');
});
