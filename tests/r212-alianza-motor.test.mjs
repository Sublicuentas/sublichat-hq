// R212 · Alianza Publinexthn — motor financiero puro: las pruebas de aceptación obligatorias del plan maestro (§16).
// Datos ficticios. Sin Firestore ni red.
import test from 'node:test';
import assert from 'node:assert/strict';
import M from '../api/_alianza-motor.js';
process.env.ALIANZA_INICIO_PUBLINEXTHN = process.env.ALIANZA_INICIO_PUBLINEXTHN || '2000-01-01'; // R228 · estas pruebas no dependen de la fecha real de inicio (01/12/2026)
const L = M.aCentavos;
const ren = (o) => M.calcularRenovacion({ clienteId: 'PUB-0001', cobroConfirmado: true, costoVerificado: true, fechaCobro: '2026-11-11', ...o });

test('Juan María: L150 cobro, L75 costo → utilidad L75; Diana L37.50; Sublicuentas L37.50; transfiere L112.50', () => {
  const r = ren({ id: 'r1', ingresoCentavos: L('150'), costoCentavos: L('75') });
  assert.equal(r.utilidadCentavos, 7500); assert.equal(r.dianaCentavos, 3750); assert.equal(r.sublicuentasCentavos, 3750); assert.equal(r.transferirCentavos, 11250);
  assert.equal(M.aLempiras(r.transferirCentavos), 'L112.50');
});

test('corte: L9,000 ingresos, L3,000 costos → L6,000 utilidad; L3,000 cada parte; transferir L6,000 antes de anticipos', () => {
  const movs = [];
  for (let i = 0; i < 60; i++) movs.push(ren({ id: 'm' + i, clienteId: 'c' + (i % 20), ingresoCentavos: L('150'), costoCentavos: L('50'), fechaCobro: `2026-11-${String(1 + (i % 15)).padStart(2, '0')}` }));
  const c = M.calcularCorte({ periodoId: '2026-11-A', movimientos: movs });
  assert.equal(c.ingresosCentavos, L('9000')); assert.equal(c.costosCentavos, L('3000')); assert.equal(c.utilidadCentavos, L('6000'));
  assert.equal(c.dianaCentavos, L('3000')); assert.equal(c.sublicuentasCentavos, L('3000')); assert.equal(c.saldoCentavos, L('6000'));
  const conAnticipo = M.calcularCorte({ periodoId: '2026-11-A', movimientos: movs, anticiposCentavos: L('1000') });
  assert.equal(conAnticipo.saldoCentavos, L('5000'));
});

test('cobro pendiente: NO suma ingresos ni entra a la liquidación; costo desconocido: bloquea esa renovación y el cierre', () => {
  const a = ren({ id: 'a', ingresoCentavos: 15000, costoCentavos: 7500 });
  const b = ren({ id: 'b', ingresoCentavos: 9000, costoCentavos: 4500, cobroConfirmado: false });
  const x = ren({ id: 'x', ingresoCentavos: 10000, costoCentavos: null, costoVerificado: false });
  const c = M.calcularCorte({ periodoId: '2026-11-A', movimientos: [a, b, x] });
  assert.deepEqual(c.incluidos, ['a']); assert.equal(c.ingresosCentavos, 15000);
  assert.deepEqual(c.rechazados, [{ id: 'b', motivo: 'cobro_pendiente' }, { id: 'x', motivo: 'costo_por_verificar', bloquea: true }]);
  assert.throws(() => M.transicion('EN_REVISION', 'aprobar', 'admin', { corte: c }), /costo por verificar/);
});

test('cuenta madre con varios perfiles: costo atribuido + ocioso = costo de origen, sin duplicar', () => {
  const d = M.distribuirCostoCuenta({ cuentaId: 'CTA-1', costoCentavos: L('377'), capacidad: 7, asignaciones: [{ renovacionId: 'r1' }, { renovacionId: 'r2' }, { renovacionId: 'r3', cupos: 2 }] });
  const suma = Object.values(d.porRenovacion).reduce((a, v) => a + v, 0);
  assert.equal(suma + d.ociosoCentavos, L('377')); assert.equal(d.cuposVacios, 3); assert.ok(d.ociosoCentavos > 0);
  assert.equal(d.porRenovacion.r3, 2 * Math.floor(37700 / 7) + Math.min(2, 37700 - 7 * Math.floor(37700 / 7) - 2));
  assert.throws(() => M.distribuirCostoCuenta({ costoCentavos: 100, capacidad: 2, asignaciones: [{ renovacionId: 'a', cupos: 3 }] }), /2 cupos/);
  assert.throws(() => M.distribuirCostoCuenta({ costoCentavos: 100, capacidad: 2, asignaciones: [{ renovacionId: 'a' }, { renovacionId: 'a' }] }), /duplicada/);
});

test('prepago: un contrato de 3 meses se reparte por días entre cortes y no se descuenta dos veces', () => {
  const t = M.amortizarCosto({ costoId: 'VIP-T1', costoCentavos: L('1500'), desde: '2026-11-01', hasta: '2027-01-31' });
  assert.equal(t.reduce((a, x) => a + x.centavos, 0), L('1500'));
  assert.deepEqual(t.map((x) => x.periodoId), ['2026-11-A', '2026-11-B', '2026-12-A', '2026-12-B', '2027-01-A', '2027-01-B']);
  const r = { ...ren({ id: 'p1', ingresoCentavos: 30000, costoCentavos: t[0].centavos }), origenCostoId: 'VIP-T1', periodoCostoId: '2026-11-A' };
  const c1 = M.calcularCorte({ periodoId: '2026-11-A', movimientos: [r] });
  assert.deepEqual(c1.costosImputadosNuevos, ['VIP-T1|2026-11-A']);
  const r2 = { ...ren({ id: 'p2', ingresoCentavos: 30000, costoCentavos: t[0].centavos, fechaCobro: '2026-11-12' }), origenCostoId: 'VIP-T1', periodoCostoId: '2026-11-A' };
  const c2 = M.calcularCorte({ periodoId: '2026-11-A', movimientos: [r2], costosImputados: new Set(c1.costosImputadosNuevos) });
  assert.deepEqual(c2.rechazados, [{ id: 'p2', motivo: 'costo_ya_imputado', bloquea: true }]);
});

test('fin de febrero 28/29, fechas de Honduras y cortes por fecha de COBRO', () => {
  assert.equal(M.periodoCorte('2027-02-20').fin, '2027-02-28'); assert.equal(M.periodoCorte('2028-02-16').fin, '2028-02-29');
  assert.equal(M.periodoCorte('2026-11-30').fin, '2026-11-30'); assert.equal(M.periodoCorte('2026-12-31').fin, '2026-12-31');
  assert.equal(M.periodoCorte('2026-11-15').id, '2026-11-A'); assert.equal(M.periodoCorte('2026-11-16').id, '2026-11-B');
  assert.equal(M.hoyHN(new Date('2026-12-01T03:00:00Z')), '2026-11-30', '9 p. m. del 30 en Honduras sigue siendo noviembre');
  const fuera = M.calcularCorte({ periodoId: '2026-11-A', movimientos: [ren({ id: 'f', ingresoCentavos: 100, costoCentavos: 50, fechaCobro: '2026-11-16' })] });
  assert.deepEqual(fuera.rechazados, [{ id: 'f', motivo: 'fuera_del_corte' }]);
  assert.throws(() => M.periodoCorte('2027-02-29'));
});

test('lote repetido o doble clic: misma clave y nada se duplica; no se liquida dos veces', () => {
  assert.equal(M.claveLote('confirmar', ['b', 'a', 'a']), M.claveLote('confirmar', ['a', 'b']));
  assert.notEqual(M.claveLote('confirmar', ['a']), M.claveLote('confirmar', ['a'], 'otra-alianza'));
  assert.deepEqual(M.confirmarCobrosLote(['a'], ['a', 'b', 'b']), { nuevos: ['b'], repetidos: 2 });
  const m = ren({ id: 'z', ingresoCentavos: 100, costoCentavos: 0 });
  assert.throws(() => M.calcularCorte({ movimientos: [m, m] }), /duplicado/);
  assert.deepEqual(M.calcularCorte({ movimientos: [m], yaLiquidados: new Set(['z']) }).rechazados, [{ id: 'z', motivo: 'ya_liquidado' }]);
});

test('corte aprobado es inmutable (huella); corrección = ajuste compensatorio trazable; pérdida exige revisión', () => {
  const c = M.calcularCorte({ periodoId: '2026-11-A', movimientos: [ren({ id: 'a', ingresoCentavos: 15000, costoCentavos: 7500 })] });
  assert.equal(M.transicion('BORRADOR', 'enviar_revision', 'alianza'), 'EN_REVISION');
  assert.equal(M.transicion('EN_REVISION', 'aprobar', 'admin', { corte: c }), 'APROBADO');
  assert.throws(() => M.transicion('EN_REVISION', 'aprobar', 'alianza', { corte: c }), /rol alianza/);
  assert.throws(() => M.transicion('LIQUIDADO', 'aprobar', 'admin'), /estado LIQUIDADO/);
  const s = M.instantanea(c, { aprobadoPor: 'sublicuentas', aprobadoAt: '2026-11-16T15:00:00Z' });
  assert.equal(M.verificarInstantanea(s), true);
  const alterada = structuredClone(s); alterada.totales.saldoCentavos += 1; assert.equal(M.verificarInstantanea(alterada), false);
  const aj = M.ajusteCompensatorio({ corteId: '2026-11-A', motivo: 'Costo real de proveedor mayor', deltaCostoCentavos: 1000, por: 'sublicuentas', at: '2026-11-20' });
  assert.equal(aj.utilidadCentavos, -1000); assert.equal(aj.dianaCentavos + aj.sublicuentasCentavos, -1000);
  assert.throws(() => M.ajusteCompensatorio({ corteId: 'x', motivo: ' ' }), /motivo/);
  const perdida = M.calcularCorte({ movimientos: [ren({ id: 'p', ingresoCentavos: 5000, costoCentavos: 7000 })] });
  assert.equal(perdida.conPerdida, true); assert.equal(perdida.utilidadCentavos, -2000);
  assert.throws(() => M.transicion('EN_REVISION', 'aprobar', 'admin', { corte: perdida }), /pérdida/);
  assert.equal(M.transicion('EN_REVISION', 'aprobar', 'admin', { corte: { ...perdida, perdidaRevisada: true } }), 'APROBADO');
});

test('centavos exactos (sin flotantes) y centavo impar determinista', () => {
  assert.equal(L('0.10') + L('0.20'), L('0.30')); assert.equal(L('L1,234.5'), 123450); assert.throws(() => L(0.1 + 0.2)); assert.throws(() => L('12.345'));
  for (const u of [1, 3, 7501, -1, -3, 0]) { const r = M.repartir(u); assert.equal(r.dianaCentavos + r.sublicuentasCentavos, u); }
  assert.deepEqual(M.repartir(7501), { dianaCentavos: 3750, sublicuentasCentavos: 3751 });
});

test('importar Excel: misma persona con 2 servicios no se duplica; ejemplos, teléfonos y claves fuera; cobro PENDIENTE', () => {
  const H = ['Codigo cliente', 'Nombre cliente', 'Servicio', 'Precio venta HNL', 'Correo cuenta administrada', 'Perfil o cupo', 'Fecha inicio AAAA-MM-DD', 'Fecha vencimiento AAAA-MM-DD', 'Tipo costo', 'Costo real HNL', 'Periodo costo inicio', 'Periodo costo fin', 'Estado cobro', 'Cuenta fija ID', 'Proveedor / referencia', 'Observaciones', 'Telefono'];
  const filas = [H,
    ['PUB-0001 (EJEMPLO)', 'Juan María', 'Netflix Premium VIP', 150, 'x@y.com', 'Perfil 1', '2026-11-11', '2026-12-11', 'MENSUAL', 75, '', '', 'PENDIENTE', '', '', 'Fila ilustrativa: eliminar antes de importar', ''],
    ['PUB-0101', 'Ana Prueba', 'Netflix Premium VIP', 150, 'cta1@correo.com', 'Perfil 2', '2026-11-01', '2026-12-01', 'MENSUAL', 75, '', '', 'COBRADO', 'CTA-1', '', '', '99999999'],
    ['PUB-0101', 'Ana Prueba', 'Disney+ Premium', 100, 'cta2@correo.com', 'Perfil 1', '2026-11-05', '2026-12-05', 'ACTIVACION', '', '', '', '', '', '', '', ''],
    ['PUB-0101', 'Ana Prueba', 'Disney+ Premium', 100, 'cta2@correo.com', 'Perfil 1', '2026-11-05', '2026-12-05', 'ACTIVACION', '', '', '', '', '', '', '', ''],
    ['PUB-0102', 'Beto Prueba', 'HBO Max', 'cien', 'mal@', '', '2026-11-30', '2026-11-01', '', 60, '', '', '', '', '', '', ''],
  ];
  const p = M.previaImportacion(filas);
  assert.equal(p.omitidas, 1); assert.equal(p.personas.length, 2);
  assert.equal(p.personas.find((x) => x.codigo === 'PUB-0101').servicios, 3);
  assert.equal(p.servicios.filter((s) => s.persona === 'c:pub-0101').length, 2, 'Netflix y Disney, el repetido no');
  assert.ok(p.servicios.every((s) => s.estadoCobro === 'PENDIENTE' && s.costoVerificado === false && !('telefono' in s)));
  assert.ok(p.avisos.some((a) => /teléfono se IGNORA/.test(a.texto)));
  assert.ok(p.avisos.some((a) => a.fila === 5 && /Duplicado/.test(a.texto)));
  assert.ok(p.avisos.some((a) => a.fila === 6 && /Precio no válido/.test(a.texto)));
  assert.ok(p.avisos.some((a) => a.fila === 6 && /anterior al inicio/.test(a.texto)));
  assert.ok(p.avisos.some((a) => a.fila === 4 && /Sin costo real/.test(a.texto)));
  assert.equal(p.listo, false, 'con errores no se puede importar');
  assert.ok(p.loteId.length === 32, 'lote con identificador para poder revertirlo');
});
