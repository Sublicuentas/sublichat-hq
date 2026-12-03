// R238 · Registrar cobro de Diana: cliente → su servicio → lo que pagó → banco → vence por plazos; Sublicuentas ve lo cobrado por banco
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const R = (f) => fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8');
test('formulario: sin canal ni tipo ni cuenta; banco obligatorio; plazos +31 días a 12 meses', () => {
  const s = R('alianza-web.js'); const f = s.slice(s.indexOf('async function formCobro('), s.indexOf('function confirmarCierre('));
  assert.doesNotMatch(f, /id="fCanal"|id="fTipo"|id="fCta"|Ya me pagó/);
  assert.match(f, /<span>Lo que pagó<\/span>/);
  assert.match(f, /<span>Banco donde pagó<\/span>/);
  assert.match(s, /const PLAZOS = \[\['d31', '\+31 días'\], \['m1', '1 mes'\], \['m2', '2 meses'\], \['m3', '3 meses'\], \['m6', '6 meses'\], \['m12', '12 meses'\]\];/);
  assert.match(f, /Elija el banco donde le pagó/);
});
test('sumar meses respeta fin de mes y +31 días', () => {
  const s = R('alianza-web.js');
  const src = s.match(/const sumarDiasF = [^\n]+\n  const sumarMeses = [^\n]+/)[0];
  const ctx = new Function(src + '; return { sumarDiasF, sumarMeses };')();
  assert.equal(ctx.sumarMeses('2026-01-31', 1), '2026-02-28');
  assert.equal(ctx.sumarMeses('2026-12-15', 3), '2027-03-15');
  assert.equal(ctx.sumarMeses('2026-12-02', 12), '2027-12-02');
  assert.equal(ctx.sumarDiasF('2026-12-02', 31), '2027-01-02');
});
test('servidor guarda el banco y lo devuelve; la ficha manda solo plataforma, vence y precio', () => {
  const a = R('api/alianza.js');
  assert.match(a, /const banco = pagos \? pagos\.map\(\(x\) => x\.banco\)\.join\(' \+ '\) : \(txt\(b\.banco, 60\) \|\| null\);/);
  assert.match(a, /tipo, vence, canal, banco, pagos, comboId:/);
  assert.match(a, /banco: d\.banco \|\| '',/);
  assert.match(a, /const resumenServicios = \(d\) => [^\n]*plataforma: sv\.plataformaNombre \|\| sv\.plataforma \|\| '', vence: aYmdF\(sv\.fechaRenovacion\) \|\| null, precio:/);
  assert.doesNotMatch(a.match(/const resumenServicios[^\n]+/)[0], /clave|pin/i); // R247 · el correo sí (para buscar), la clave y el PIN nunca
});
test('Sublicuentas ve lo que lleva cobrado Diana por banco (quincena y mes)', () => {
  const s = R('alianzas-web.js');
  assert.match(s, /Lo que lleva cobrado Diana · quincena/);
  assert.match(s, /Lo que lleva cobrado Diana · mes/);
  assert.match(s, /<th>Banco<\/th>/);
});
