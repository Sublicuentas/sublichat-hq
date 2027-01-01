// R259 · En el enlace del cliente, Netflix VIP muestra el PIN si se le puso (opcional). Aplica a Sublicuentas, vendedores y Publinexthn.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const s = fs.readFileSync(new URL('../api/acceso.js', import.meta.url), 'utf8');
test('VIP con PIN: el enlace lo muestra; sin PIN no sale la fila', () => {
  assert.match(s, /const pinVip = vipP\.includes\("netflix"\) && vipP\.includes\("vip"\) && !!String\(p\.pinPerfil \|\| ""\)\.trim\(\)/);
  assert.match(s, /pin: !vencido && verPin \? p\.pinPerfil : ""/);
  assert.match(s, /usaPin: verPin,/);
  const h = fs.readFileSync(new URL('../portal-2027.js', import.meta.url), 'utf8'); // R294 · portal 2027
  assert.match(h, /if\(p\.usaPin===true\|\|p\.tienePin\) f\.push\(field\('pin','PIN',true\)\)/);
});
