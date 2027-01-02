// R300 · Auditoría › Cruce de correos: lista de Excel contra fichas, alianzas (Diana), bot y Bodega.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import cruce from '../api/_cruce-correos.js';

const datos = {
  clientes: [
    { nombre: 'Ana Pérez', telefono: '99990001', vendedor: 'Naara', servicios: [{ plataforma: 'netflix', correo: 'Extra1@Demo.lat ', fechaRenovacion: '05/01/2027', clave: 'NO-SALE' }] },
    { nombre: 'Luis Mejía', vendedor: 'Manuel', servicios: [{ plataforma: 'netflix', perfiles: [{ correo: 'extra2@demo.lat', pin: '1234' }], fechaRenovacion: '2027-02-01' }, { plataforma: 'disneyp', correo: 'otro@demo.lat' }] },
    { nombre: 'Baja', servicios: [{ plataforma: 'netflix', correo: 'extra5@demo.lat', eliminado: true }] },
  ],
  alianzaClientes: [{ allianceId: 'publinexthn', nombre: 'Cliente de Diana', servicios: [{ plataforma: 'netflix', correo: 'extra3@demo.lat', fechaRenovacion: '10/01/2027' }] }],
  alianzas: { publinexthn: 'Publinexthn' },
  vipExtras: [{ correo: 'extra4@demo.lat', asignacionesTelegram: [{ nombre: 'Cliente Bot' }] }],
  inventario: [{ plataforma: 'vipnetflix', correo: 'extra1@demo.lat', clientes: [{ nombre: 'Ana Pérez' }] }],
};

test('R300 extrae correos de cualquier texto o columna, sin repetir y en minúscula', () => {
  assert.deepEqual(cruce.extraerCorreos('Correo\nExtra1@Demo.lat\n"extra1@demo.lat",x\nmailto:b@c.com; nada'), ['extra1@demo.lat', 'b@c.com']);
  assert.deepEqual(cruce.extraerCorreos(['a@b.co', 'sin correo']), ['a@b.co']);
});

test('R300 cruza: Sublicuentas (con vendedor), perfiles, Diana, bot y Bodega; libres y bajas', () => {
  const correos = ['extra1@demo.lat', 'extra2@demo.lat', 'extra3@demo.lat', 'extra4@demo.lat', 'extra5@demo.lat', 'libre@demo.lat'];
  const r = cruce.cruzar(correos, cruce.indexar(datos, new Set(correos)));
  assert.equal(r.total, 6); assert.equal(r.conectados, 4); assert.equal(r.libres, 2);
  const f = Object.fromEntries(r.filas.map((x) => [x.correo, x]));
  assert.equal(f['extra1@demo.lat'].conexiones[0].origen, 'Sublicuentas');
  assert.equal(f['extra1@demo.lat'].conexiones[0].vendedor, 'Sublicuentas', 'Naara se muestra como Sublicuentas');
  assert.equal(f['extra1@demo.lat'].conexiones[0].vence, '2027-01-05');
  assert.ok(f['extra1@demo.lat'].conexiones.some((c) => c.origen === 'Bodega'));
  assert.equal(f['extra2@demo.lat'].conexiones[0].vendedor, 'Manuel');
  assert.equal(f['extra3@demo.lat'].conexiones[0].origen, 'Publinexthn');
  assert.equal(f['extra4@demo.lat'].conexiones[0].origen, 'Bot Telegram');
  assert.equal(f['extra5@demo.lat'].conectado, false, 'servicio eliminado no cuenta');
  assert.equal(f['libre@demo.lat'].conectado, false);
  assert.deepEqual(r.porOrigen, { Sublicuentas: 2, Bodega: 1, Publinexthn: 1, 'Bot Telegram': 1 });
  assert.doesNotMatch(JSON.stringify(r), /NO-SALE|1234/, 'nunca salen claves ni PIN');
});

test('R300 cruceCorreos con Firestore simulado y límites', async () => {
  const col = { clientes: datos.clientes, alianza_clientes: datos.alianzaClientes, alianzas: [{ id: 'publinexthn', nombre: 'Publinexthn' }], fin_vip_extras: datos.vipExtras, inventario: datos.inventario };
  const db = { collection: (n) => ({ get: async () => ({ docs: (col[n] || []).map((d, i) => ({ id: d.id || String(i), data: () => d })) }) }) };
  const r = await cruce.cruceCorreos(db, 'extra3@demo.lat\nlibre@demo.lat');
  assert.equal(r.ok, true); assert.equal(r.conectados, 1); assert.equal(r.filas[0].conexiones[0].origen, 'Publinexthn');
  assert.equal((await cruce.cruceCorreos(db, 'sin correos')).ok, false);
  assert.match((await cruce.cruceCorreos(db, Array.from({ length: 3001 }, (_, i) => `c${i}@x.co`))).error, /hasta 3000/);
});

test('R300 API y pantalla: acción protegida en inventario y tarjeta en Auditoría', () => {
  const api = readFileSync(new URL('../api/inventario.js', import.meta.url), 'utf8');
  assert.match(api, /accion === "cruceCorreos"/); assert.match(api, /No tiene acceso a Auditoría/);
  const web = readFileSync(new URL('../cruce-correos-web.js', import.meta.url), 'utf8');
  assert.match(web, /accion: 'cruceCorreos'/); assert.match(web, /screen-auditoria/); assert.match(web, /Descargar Excel/);
  assert.match(readFileSync(new URL('../index.html', import.meta.url), 'utf8'), /cruce-correos-web\.js\?v=/);
});
