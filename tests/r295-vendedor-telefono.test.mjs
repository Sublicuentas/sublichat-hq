// R295 · El número escrito en la ficha para un vendedor sin número queda en el registro único (Web, APK y Bot).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { registrarTelefonoVendedorFicha } from '../api/renovar.js';
const require = createRequire(import.meta.url);
const real = require('../api/_vendedores.js');

function regFalso(lista) {
  const guardados = [];
  const reg = {
    telValido: real.telValido,
    leerRegistro: async () => ({ lista }),
    buscar: (r, n) => r.lista.find((v) => real.claveVendedor(v.nombre) === real.claveVendedor(n)) || null,
    guardarVendedor: async (_db, x) => { guardados.push(x); const v = lista.find((e) => e.nombre === x.nombre); if (v) v.telefono = x.telefono; else lista.push({ nombre: x.nombre, telefono: x.telefono }); return x; },
    registroPublico: (r) => ({ sellers: r.lista.map((v) => v.nombre), sellerPhones: Object.fromEntries(r.lista.map((v) => [real.claveVendedor(v.nombre), v.telefono || ''])) }),
  };
  return { reg, guardados };
}

test('R295 vendedor registrado sin número → se guarda el de la ficha y se devuelve la lista', async () => {
  const { reg, guardados } = regFalso([{ nombre: 'Lucy', telefono: '' }]);
  const out = await registrarTelefonoVendedorFicha({}, { vendedor: 'lucy', telefono: '9555-1234', usuario: 'u' }, reg);
  assert.equal(guardados.length, 1); assert.equal(guardados[0].nombre, 'Lucy'); assert.equal(guardados[0].telefono, '95551234');
  assert.equal(out.sellerPhones.lucy, '95551234');
});

test('R295 vendedor con número → no se toca (el otro número es soporte de esa ficha)', async () => {
  const { reg, guardados } = regFalso([{ nombre: 'Manuel', telefono: '87989267' }]);
  assert.equal(await registrarTelefonoVendedorFicha({}, { vendedor: 'Manuel', telefono: '33334444' }, reg), null);
  assert.equal(guardados.length, 0);
});

test('R295 vendedor nuevo: solo Sublicuentas/Relojes lo crean desde la ficha', async () => {
  const a = regFalso([]);
  assert.equal(await registrarTelefonoVendedorFicha({}, { vendedor: 'Nuevo', telefono: '95551234', puedeCrear: false }, a.reg), null);
  assert.equal(a.guardados.length, 0);
  const b = regFalso([]);
  const out = await registrarTelefonoVendedorFicha({}, { vendedor: 'Nuevo', telefono: '+52 55 1234 5678', puedeCrear: true }, b.reg);
  assert.equal(b.guardados[0].telefono, '525512345678'); assert.ok(out.sellers.includes('Nuevo'));
});

test('R295 número inválido o sin vendedor → no hace nada', async () => {
  const { reg, guardados } = regFalso([{ nombre: 'Lucy', telefono: '' }]);
  assert.equal(await registrarTelefonoVendedorFicha({}, { vendedor: 'Lucy', telefono: '123' }, reg), null);
  assert.equal(await registrarTelefonoVendedorFicha({}, { vendedor: '', telefono: '95551234' }, reg), null);
  assert.equal(guardados.length, 0);
});

test('R295 ficha_upsert responde la lista de vendedores y la Web la aplica al instante', () => {
  const api = readFileSync(new URL('../api/renovar.js', import.meta.url), 'utf8');
  assert.match(api, /vendedoresPublico \? \{ vendedores: vendedoresPublico \}/);
  assert.match(api, /puedeCrear: esUsuarioLibro\(authUser\)/);
  const web = readFileSync(new URL('../sublichat-app.js', import.meta.url), 'utf8');
  assert.match(web, /window\.sublichatAplicarVendedores\(j\.vendedores\)/);
  assert.match(web, /fichaAbiertaVendedores\(\)\?30\*1000:5\*60\*1000/);
});
