// R290 · «Datos visibles en la ficha URL»: lo que se elige es lo que ve el cliente, en todas las plataformas.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { __r188 as A } from '../api/acceso.js';
import { __r188 as R } from '../api/renovar.js';

const base = { correo: 'cuenta@x.com', clave: 'Clave9', pinPerfil: '3000', perfil: 'Ana', fechaRenovacion: '30/01/2099' };
const perso = (correo, clave, pin) => ({ modo: 'personalizado', campos: { correo, clave, pin } });
const ver = (s) => A.servicioPublico({ nombrePerfil: 'Ana' }, { ...base, ...s });
const campos = (o) => [o.correo, o.clave, o.pin].map((v) => !!v).join();

const CASOS = [['appletv', {}], ['disneyp', { dispositivo: 'tv', esRoku: false }], ['disneys', { dispositivo: 'tv' }], ['disneyp', { dispositivo: 'cel' }], ['netflix', { dispositivo: 'tv' }], ['netflix', { dispositivo: 'cel' }], ['hbomax', { dispositivo: 'tv' }], ['hbomax', { dispositivo: 'cel' }], ['primevideo', { dispositivo: 'tv' }], ['universal', { dispositivo: 'tv' }], ['crunchyroll', {}], ['vipnetflix', {}]];
for (const [plataforma, x] of CASOS) test(`${plataforma} ${JSON.stringify(x)}: cada combinación se respeta`, () => {
  for (const c of [true, false]) for (const k of [true, false]) for (const p of [true, false]) assert.equal(campos(ver({ plataforma, ...x, visibilidadUrl: perso(c, k, p) })), [c, k, p].join(), JSON.stringify([c, k, p]));
  for (const [modo, r] of [['todos', 'true,true,true'], ['correo_clave', 'true,true,false'], ['solo_correo', 'true,false,false'], ['solo_pin', 'false,false,true']]) assert.equal(campos(ver({ plataforma, ...x, visibilidadUrl: { modo } })), r, modo);
});
test('«Según plataforma» sigue igual: Apple TV solo PIN y Disney en TV solo perfil y PIN', () => {
  for (const v of [undefined, { modo: 'plataforma' }]) { const a = ver({ plataforma: 'appletv', visibilidadUrl: v }), d = ver({ plataforma: 'disneyp', dispositivo: 'tv', visibilidadUrl: v }); assert.equal(campos(a), 'false,false,true'); assert.equal(campos(d), 'false,false,true'); assert.equal(d.modo, 'perfil'); }
});
test('la nota acompaña a lo que se muestra', () => {
  const d = (v) => ver({ plataforma: 'disneyp', dispositivo: 'tv', visibilidadUrl: v }).modo;
  assert.equal(d({ modo: 'todos' }), 'cred'); assert.equal(d({ modo: 'solo_pin' }), 'perfil'); assert.equal(d(perso(false, false, false)), 'pin');
  assert.equal(ver({ plataforma: 'netflix', dispositivo: 'cel', visibilidadUrl: { modo: 'solo_correo' } }).modo, 'codigo'); assert.equal(ver({ plataforma: 'netflix', dispositivo: 'cel', visibilidadUrl: { modo: 'todos' } }).modo, 'cred');
});
test('vencido: nunca enseña accesos aunque se haya elegido «todos»', () => assert.equal(campos(ver({ plataforma: 'appletv', fechaRenovacion: '01/01/2020', visibilidadUrl: { modo: 'todos' } })), 'false,false,false'));

// Guardado (mismo camino para web y APK: api/renovar.js → buildServicio)
const P = (n, extra = {}) => ({ perfilId: n, nombre: n, perfil: n, correo: 'a@x.com', clave: 'c1', pinPerfil: '1111', ...extra });
const guardar = (vis, perfiles, anterior = {}) => R.buildServicio({ plataforma: 'appletv', fechaRenovacion: '30/01/2099', visibilidadUrl: vis, perfiles }, '', anterior, 'Ana');
test('APK con 2 perfiles: el cambio vale para todos; sin cambio cada perfil conserva lo suyo', () => {
  const alta = guardar({ modo: 'todos' }, [P('p1'), P('p2')]); assert.deepEqual(alta.perfiles.map((p) => p.visibilidadUrl.modo), ['todos', 'todos']);
  const web = guardar({ modo: 'todos' }, [P('p1', { visibilidadUrl: { modo: 'todos' } }), P('p2', { visibilidadUrl: { modo: 'solo_pin' } })], alta); assert.deepEqual(web.perfiles.map((p) => p.visibilidadUrl.modo), ['todos', 'solo_pin']);
  assert.deepEqual(guardar({ modo: 'todos' }, [P('p1'), P('p2')], web).perfiles.map((p) => p.visibilidadUrl.modo), ['todos', 'solo_pin']);
  assert.deepEqual(guardar(perso(true, false, true), [P('p1'), P('p2')], web).perfiles.map((p) => p.visibilidadUrl), [perso(true, false, true), perso(true, false, true)]);
});
test('IPTV: la casilla URL elegida en la web no se pierde al guardar desde la APK', () => {
  const s = (v, ant) => R.buildServicio({ plataforma: 'latintv1', fechaRenovacion: '30/01/2099', correo: 'u', clave: 'c', perfil: 'Ana', mesesContratados: 1, visibilidadUrl: v }, '', ant, 'Ana');
  const w = s({ modo: 'personalizado', campos: { correo: true, clave: true, pin: false, url: false } }, {}); assert.equal(s(perso(true, true, false), w).visibilidadUrl.campos.url, false);
});
test('formulario web: sin bloqueos para Apple TV ni Disney', () => {
  const s = fs.readFileSync(new URL('../sublichat-app.js', import.meta.url), 'utf8'), f = s.slice(s.indexOf('function fichaCamposUrlEfectivos'), s.indexOf('const fichaTemplateFor')); assert.doesNotMatch(f, /esApple|disneyp/);
});
