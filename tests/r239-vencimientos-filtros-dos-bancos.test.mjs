// R239 · Vencimientos con filtros y colores (Diana y Sublicuentas), pago en dos bancos y actualización sola
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const R = (f) => fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8');
test('servidor: lista completa de vencimientos y pagos repartidos que deben sumar el precio', () => {
  const a = R('api/alianza.js');
  assert.match(a, /vencimientos: venc\.filter\(\(v\) => v\.vence >= sumarDias\(hoy, -90\)\)/);
  assert.match(a, /if \(pagos && pagos\.reduce\(\(a2, x\) => a2 \+ x\.centavos, 0\) !== precio\) return no\(400, 'La suma de los pagos no da lo que pagó el cliente\.'\);/);
  assert.match(a, /pagos: Array\.isArray\(d\.pagos\) \? d\.pagos\.map\(\(x\) => \(\{ banco: x\.banco, monto: L\(x\.centavos\) \}\)\) : null,/);
});
test('portal de Diana: filtros por estado, nombre, servicio y fechas, con colores y botón Renovar', () => {
  const s = R('alianza-web.js'), c = R('alianza-web.css');
  assert.match(s, /const ESTADOS_V = \[\['urg', 'Urgentes'\], \['vencido', 'Vencidos'\], \['hoy', 'Vence hoy'\], \['manana', 'Mañana'\], \['semana', 'Próximos 7 días'\], \['mes', 'Próximos 30 días'\], \['todos', 'Todos'\]\];/);
  assert.match(s, /data-vf="q" placeholder="Buscar nombre, código o servicio"/);
  assert.match(s, /data-vf="desde"/); assert.match(s, /data-vf="hasta"/);
  assert.match(s, /data-vren=/);
  assert.match(s, /id="fDos"> Pagó en dos bancos/);
  assert.match(c, /\.vz-pill\.vz-vencido\{background:#fdecec;color:#b4141a\}/);
  assert.doesNotMatch(c.slice(c.indexOf('R239')), /gradient\(/);
});
test('Finanzas › Alianzas › Renovaciones: mismos filtros y colores, totales por banco repartidos y se actualiza solo', () => {
  const s = R('alianzas-web.js');
  assert.match(s, /var VZ_EST = \[\['urg', 'Urgentes'\]/);
  assert.match(s, /data-al-vf="q"/);
  assert.match(s, /var partes = function \(x\) \{ return x\.pagos && x\.pagos\.length \?/);
  assert.match(s, /\}, 60000\);/);
  assert.match(s, /host\.addEventListener\('input', enFiltroVz\)/);
});
test('R240 · Publinexthn: Renovaciones sin botón «Registrar cobro» (se usa «Renovar» en cada vencimiento)', () => {
  const s = R('alianza-web.js');
  assert.doesNotMatch(s, /id="azNuevoCobro"/);
  assert.match(s, /data-vren=/);
});
