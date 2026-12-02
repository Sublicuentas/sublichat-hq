// R237 · Sublicuentas ve quiénes renuevan de Publinexthn (Finanzas › Alianzas › Renovaciones)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const R = (f) => fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8');
test('pestaña Renovaciones en Alianzas, con vencimientos filtrables y cobros registrados', () => {
  const s = R('alianzas-web.js');
  assert.match(s, /\['pedidos', 'Pedidos'\], \['renovaciones', 'Renovaciones'\]/);
  assert.match(s, /sub === 'renovaciones'\) p = Promise\.all\(\[api\('tablero'\), api\('listar_cobros'\)\]\)/);
  assert.match(s, /Vencimientos de Publinexthn/);
  assert.match(s, /\['vencido', 'Vencidos'\]/);
  assert.match(s, /x\.cobrado \? 'Pago confirmado' : 'Pago pendiente'/);
});
test('tablero devuelve los vencimientos de los próximos 30 días', () => {
  assert.match(R('api/alianza.js'), /vencen30: venc\.filter\(\(v\) => v\.vence >= hoy && v\.vence <= sumarDias\(hoy, 30\)\)/);
});
