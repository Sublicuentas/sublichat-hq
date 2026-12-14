// R264 · Enlace del cliente (Sublicuentas, vendedores y Publinexthn): Paramount+ con el mismo aviso de 1 dispositivo que las demás.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
for (const f of ['../api/acceso.js', '../acceso.js']) test(`Paramount+ · ${f}`, () => {
  const s = fs.readFileSync(new URL(f, import.meta.url), 'utf8');
  assert.match(s, /paramount: \["!Cuenta solo para 1 dispositivo, no se permite acceder en otro\."/);
  assert.doesNotMatch(s, /No se puede usar en dos dispositivos al mismo tiempo/);
});
