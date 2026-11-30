// R225 · Prime Video con gift card: Amazon debita 15 SAR por renovación; el sistema lleva el saldo solo y avisa cuando no alcanza.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fakeFirestore } from './helpers/fake-firestore.mjs';
import { handlePanel } from '../api/_finanzas-panel.js';
import { bankBalances } from '../api/_finanzas-libro.js';
const require = createRequire(import.meta.url);
const fc = require('../api/_finanzas-cuentas.js');
const methods = [{ id: 'bac', nombre: 'BAC Credomatic', logoKey: 'bac', activo: true }];
const ident = { usuario: 'sublicuentas', role: 'sublicuentas', admin: true };
const res = () => { const r = { code: 0, body: null, status(c) { r.code = c; return r; }, json(b) { r.body = b; return r; } }; return r; };
let HOY = '2026-11-16';
const deps = (db) => ({ hoyYmdHN: () => HOY, canUseLibro: () => true, loadMethods: async () => methods, libroOpDocId: (p, b, uid) => (b.operationId ? `${p}_op_${uid}_${b.operationId}` : ''),
  auditar: (tx, _db, i, ev) => tx.set(db.collection('auditoria_eventos').doc(), { actor: i.usuario, ...ev }),
  estadoLibro: async () => ({ saldos: bankBalances([], { bases: { bac: { saldo: 50000, desde: '2026-10-01' } } }, methods) }),
  baseMov: (i) => ({ registradoPor: i.usuario, origenCanal: 'web', createdAt: '2026-11-16T15:00:00Z' }),
  canonicalFinanceDate: (f) => { const [y, m, d] = f.split('-'); return { fecha: `${d}/${m}/${y}`, fechaPago: f, mesKey: `${y}-${m}` }; } });
const panel = async (db, accion, body) => { const r = res(); await handlePanel(db, accion, body, ident, { uid: 'u1' }, r, deps(db)); return r.body; };
const fila = async (db) => (await panel(db, 'finp_cuentas_lista', { plataforma: 'primevideo' })).filas.find((x) => x.cuentaId === 'pv-1');

test('R225 · cálculo: 96 SAR a 15 SAR/mes alcanzan 6 renovaciones; resta cada mes; avisa antes y cuando no alcanza; día 31 → fin de mes', () => {
  const cfg = { saldoSar: 96, saldoAl: '2026-11-16', proximoPago: '2026-12-16', planRenovacion: 'mensual' };
  let r = fc.saldoPrime(cfg, '2026-11-29');
  assert.deepEqual([r.saldoEfectivo, r.proximaRenovacion, r.mesesCubiertos, r.alcanzaHasta, r.alertaSar], [96, '2026-12-16', 6, '2027-05-16', '']);
  r = fc.saldoPrime(cfg, '2027-04-16'); assert.deepEqual([r.saldoEfectivo, r.cobros, r.proximaRenovacion, r.alertaSar], [21, 5, '2027-05-16', 'ultimo']);
  r = fc.saldoPrime(cfg, '2027-05-16'); assert.deepEqual([r.saldoEfectivo, r.proximaRenovacion, r.alertaSar], [6, '2027-06-16', 'no_alcanza']); assert.match(r.alertaTexto, /faltan 9 SAR/);
  r = fc.saldoPrime(cfg, '2027-06-20'); assert.equal(r.alertaSar, 'fallo'); assert.equal(r.proximaRenovacion, '2027-06-16', 'la renovación sin pagar sigue pendiente'); assert.equal(r.saldoEfectivo, 6, 'nunca queda negativo');
  r = fc.saldoPrime({ saldoSar: 60, saldoAl: '2026-12-01', proximoPago: '2027-01-31' }, '2027-03-31'); assert.deepEqual([r.cobros, r.saldoEfectivo, r.proximaRenovacion], [3, 15, '2027-04-30']);
  assert.equal(fc.saldoPrime({ saldoSar: 40, saldoAl: '2026-11-16' }, '2026-11-29').alertaSar, 'sin_fecha');
  assert.equal(fc.saldoPrime({ saldoSar: 40, saldoAl: '2026-11-16', proximoPago: '2026-12-01', planRenovacion: 'anual' }, '2026-11-29').alertaSar, 'sin_cuota');
  r = fc.saldoPrime({ saldoSar: 100, saldoAl: '2026-11-16', proximoPago: '2026-12-01', cuotaSar: 20 }, '2026-12-02'); assert.deepEqual([r.cuotaSar, r.saldoEfectivo], [20, 80]);
});

test('R225 · de punta a punta: gift card se suma al saldo YA descontado; corregir reemplaza; aviso en «Pagos próximos»', async () => {
  const db = fakeFirestore({ inventario: { 'pv-1': { plataforma: 'primevideo', correo: 'prime@prueba.test', capacidad: 5 } } });
  HOY = '2026-11-16';
  assert.equal((await panel(db, 'finp_cuenta_config', { cuentaId: 'pv-1', modalidad: 'gift_card', moneda: 'USD', frecuencia: 'mensual', proximoPago: '2026-12-16', saldoSar: 40, planRenovacion: 'mensual' })).ok, true);
  let f = await fila(db); assert.deepEqual([f.saldoSar, f.cuotaSar, f.proximoPago, f.alcanzaHasta], [40, 15, '2026-12-16', '2027-01-16']);
  HOY = '2027-01-20'; // pasaron 2 renovaciones: 40 − 30 = 10, ya no alcanza la del 16/02
  f = await fila(db); assert.deepEqual([f.saldoSar, f.cobrosSar, f.proximoPago, f.alertaSar, f.pronto], [10, 2, '2027-02-16', 'no_alcanza', true]);
  const prox = await panel(db, 'finp_cuentas_lista', { plataforma: 'proximos' }); assert.ok(prox.filas.some((x) => x.cuentaId === 'pv-1' && /faltan 5 SAR/.test(x.alertaTexto)), 'sale en Pagos a proveedores por vencer');
  const g = await panel(db, 'finp_giftcard_guardar', { cuentaId: 'pv-1', operationId: 'gc-r225', giftcard: { fechaCompra: '2027-01-20', montoSar: 56, costoUsd: 13.97, cargoHnl: 377 } });
  assert.equal(g.saldoSar, 66, '10 que quedaban + 56 (no 40 + 56)');
  f = await fila(db); assert.deepEqual([f.saldoSar, f.proximoPago, f.mesesCubiertos, f.alertaSar, f.pronto], [66, '2027-02-16', 4, '', false]);
  HOY = '2027-02-16'; f = await fila(db); assert.deepEqual([f.saldoSar, f.proximoPago], [51, '2027-03-16'], 'el día de la renovación ya resta');
  assert.equal((await panel(db, 'finp_cuenta_config', { cuentaId: 'pv-1', modalidad: 'gift_card', moneda: 'USD', frecuencia: 'mensual', proximoPago: '2027-03-16', planRenovacion: 'mensual' })).ok, true);
  f = await fila(db); assert.deepEqual([f.saldoSar, f.proximoPago], [51, '2027-03-16'], 'guardar sin corregir no pierde lo descontado');
  assert.equal((await panel(db, 'finp_cuenta_config', { cuentaId: 'pv-1', modalidad: 'gift_card', moneda: 'USD', frecuencia: 'mensual', proximoPago: '2027-03-16', saldoSar: 45 })).ok, true);
  f = await fila(db); assert.equal(f.saldoSar, 45, 'corregir reemplaza');
  HOY = '2027-04-16'; f = await fila(db); assert.deepEqual([f.saldoSar, f.cobrosSar], [15, 2]);
});
