// R242 · Publinexthn: pedido exacto (nombre y apellido, servicio, dónde tendrá la cuenta), secciones nuevas y costos en Finanzas
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const R = (f) => fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8');
test('secciones en el orden pedido', () => {
  assert.match(R('alianza-web.js'), /const SECCIONES = \[\['inicio', 'Inicio'\], \['clientes', 'Mis clientes'\], \['cuentas', 'Mis cuentas'\], \['pedidos', 'Ventas y pedidos'\], \['renovaciones', 'Renovaciones'\], \['combos', 'Combos'\], \['finanzas', 'Finanzas'\], \['ganancias', 'Ganancias'\], \['cortes', 'Cortes'\], \['reportes', 'Excel y reportes'\], \['sorteos', 'Sorteos'\], \['negocio', 'Mi negocio'\]\];/);
});
test('pedido: sin tipo ni notas; nombre y apellido, servicio y TV/Celular/PC/Tablet', () => {
  const s = R('alianza-web.js'); const f = s.slice(s.indexOf('async function formPedido()'), s.indexOf('function formIncidencia('));
  assert.doesNotMatch(f, /id="fTipo"|id="fNot"/);
  assert.match(f, /Nombre y apellido/); assert.match(f, /\['TV', 'Celular', 'PC', 'Tablet'\]/);
  assert.match(f, /Escriba nombre y apellido del cliente\./);
  const a = R('api/alianza.js');
  assert.match(a, /const DISPOSITIVOS = \['TV', 'Celular', 'PC', 'Tablet'\];/);
  assert.match(a, /dispositivo: DISPOSITIVOS\.includes\(b\.dispositivo\) \? b\.dispositivo : '',/);
});
test('costos: fuera de Mi negocio; en Finanzas su tabla de precios (R253)', () => {
  const s = R('alianza-web.js');
  const neg = s.slice(s.indexOf('async negocio()'), s.indexOf('async negocio()') + 3000);
  assert.doesNotMatch(neg, /Costo de las cuentas/);
  assert.match(s, /async finanzas\(\) \{[\s\S]*Mi tabla de precios Sublicuentas/); // R253 · con el plan de tabla, Diana ve su tabla de precios en vez de los costos de Sublicuentas
  assert.match(R('api/alianza.js'), /const costosCuenta = Object\.values\(d\.costosCuenta \|\| \{\}\)/);
});
test('vencimientos en celular como tarjetas', () => {
  assert.match(R('alianza-web.css'), /\.vz-t tr\.vz-f\{display:grid;grid-template-columns:minmax\(0,1fr\) auto;/);
});
