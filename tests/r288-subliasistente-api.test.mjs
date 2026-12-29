// R288 · SubliAsistente 2.0 — API: banco, versiones, favoritos, eventos, asesor IA con respaldo, vínculo de extensión y aislamiento (datos ficticios).
import test from 'node:test'; import assert from 'node:assert/strict'; import { createRequire } from 'node:module';
import { fakeFirestore } from './helpers/fake-firestore.mjs';
const require = createRequire(import.meta.url);
const API = require('../api/subliasistente.js')._interno, C = require('../subliasistente-core.js'), banco = require('../lib/subliasistente/respuestas-v2.json');
const db = fakeFirestore({});
const SUP = { usuario: 'sublicuentas', rol: 'admin', esSup: true, esAdmin: true, canal: 'web' }, VEN = { usuario: 'jimena', rol: 'vendedor', esSup: false, esAdmin: false, canal: 'web' }, VEN2 = { usuario: 'abner', rol: 'vendedor', esSup: false, esAdmin: false, canal: 'web' };
const call = (yo, b, deps = {}) => API.manejar(db, { headers: {} }, b, () => new Date('2026-12-28T20:00:00Z'), { yo, ...deps }).then((r) => ({ ok: true, ...r }), (e) => ({ ok: false, status: e.status, error: e.publico || e.message, ...(e.extra || {}) }));

test('roles: socios/Diana y clientes no entran; supervisores y vendedores sí', () => {
  assert.equal(API.rolDe({ usuario: 'diana', role: 'alianza_publinexthn' }), null);
  assert.equal(API.rolDe({ usuario: 'naara', role: 'admin' }).rol, 'admin');
  assert.equal(API.rolDe({ usuario: 'jimena', role: 'vendedor' }).rol, 'vendedor');
});

test('sin importar: sale la semilla v2 en solo lectura (200)', async () => {
  const r = await call(VEN, { accion: 'plantillas' });
  assert.equal(r.semilla, true); assert.equal(r.plantillas.length, 200); assert.equal(r.categorias.length, 16);
});

test('importar: simulación, confirmar dos veces conserva 200 IDs y 600 textos; un vendedor no importa', async () => {
  assert.equal((await call(VEN, { accion: 'importar' })).status, 403);
  const s = await call(SUP, { accion: 'importar', modo: 'simular' });
  assert.equal(s.simulacion, true); assert.equal(s.resumen.nuevos, 200); assert.equal(s.resumen.textos, 600);
  const a = await call(SUP, { accion: 'importar', modo: 'confirmar' }); assert.equal(a.escritos, 200);
  const b2 = await call(SUP, { accion: 'importar', modo: 'confirmar' }); assert.equal(b2.escritos, 0); assert.equal(b2.resumen.iguales, 200);
  const l = await call(VEN, { accion: 'plantillas' }); assert.equal(l.semilla, false); assert.equal(l.plantillas.length, 200);
  assert.equal(new Set(l.plantillas.map((p) => p.id)).size, 200); assert.equal(new Set(l.plantillas.flatMap((p) => p.texts)).size, 600);
  assert.equal(C.buscar(l.plantillas, '/spam')[0].cmd, 'spam'); assert.equal(C.buscar(l.plantillas, 'me pide código')[0].cmd, 'codigo');
});

test('importar no reemplaza en silencio: un texto cambiado solo entra si se aprueba', async () => {
  const otro = structuredClone(banco); otro.respuestas[0].texts[1] = 'Bienvenido. ¿Qué servicio busca hoy?';
  const s = await call(SUP, { accion: 'importar', modo: 'confirmar', banco: otro });
  assert.equal(s.escritos, 0); assert.deepEqual(s.resumen.cambiados.map((x) => x.id), ['sc-hola']);
  const ok = await call(SUP, { accion: 'importar', modo: 'confirmar', banco: otro, reemplazar: ['sc-hola'] }); assert.equal(ok.escritos, 2); // historial + plantilla
});

test('editar con versión: conflicto 409, motivo obligatorio en el equipo, restaurar la anterior', async () => {
  const p = (await call(VEN, { accion: 'plantillas' })).plantillas.find((x) => x.id === 'sc-spam');
  const nuevo = { cat: p.cat, cmd: p.cmd, title: p.title, keys: p.keys, texts: [p.texts[0], 'Recibí sus mensajes. Ya reviso su caso.', p.texts[2]] };
  assert.equal((await call(VEN, { accion: 'editar', id: 'sc-spam', ifMatch: p.revision, cambios: nuevo, motivo: 'x' })).status, 403, 'un vendedor no edita lo del equipo');
  assert.equal((await call(SUP, { accion: 'editar', id: 'sc-spam', ifMatch: p.revision, cambios: nuevo })).status, 400, 'pide motivo');
  const e = await call(SUP, { accion: 'editar', id: 'sc-spam', ifMatch: p.revision, cambios: nuevo, motivo: 'Más corto' }); assert.equal(e.ok, true); assert.equal(e.plantilla.revision, p.revision + 1);
  const c = await call(SUP, { accion: 'editar', id: 'sc-spam', ifMatch: p.revision, cambios: nuevo, motivo: 'otra vez' }); assert.equal(c.status, 409); assert.equal(c.actual.revision, p.revision + 1);
  const h = await call(SUP, { accion: 'historial', id: 'sc-spam' }); assert.ok(h.versiones.some((v) => v.revision === p.revision));
  const r = await call(SUP, { accion: 'restaurar', id: 'sc-spam', revision: p.revision }); assert.equal(r.plantilla.texts[1], p.texts[1]);
  const cur = await call(VEN, { accion: 'plantillas', desde: '2026-01-01' }); assert.ok(cur.plantillas.some((x) => x.id === 'sc-spam'), 'el cursor trae el cambio');
});

test('borrador privado del vendedor → revisión → el supervisor publica; idempotente; otro vendedor no lo ve', async () => {
  const pl = { cat: 1, cmd: 'netflixtv', title: 'Netflix para TV', keys: 'tv', texts: ['', 'Netflix para TV desde {precio}. ¿Qué marca de TV tiene?', ''] };
  const a = await call(VEN, { accion: 'crear', plantilla: pl, idem: 'idem-12345678' }); const a2 = await call(VEN, { accion: 'crear', plantilla: pl, idem: 'idem-12345678' });
  assert.equal(a.ok, true); assert.equal(a2.duplicado, true); assert.equal(a2.id, a.id);
  assert.equal((await call(VEN, { accion: 'crear', plantilla: { ...pl, cmd: 'spam' }, idem: 'idem-otra-123' })).status, 409, 'comando repetido');
  assert.ok(!(await call(VEN2, { accion: 'plantillas' })).plantillas.some((x) => x.id === a.id));
  assert.equal((await call(VEN, { accion: 'publicar', id: a.id, ifMatch: 1 })).status, 403);
  const r = await call(VEN, { accion: 'enviar_revision', id: a.id, ifMatch: 1 }); assert.equal(r.plantilla.estado, 'revision');
  const pub = await call(SUP, { accion: 'publicar', id: a.id, ifMatch: 2 }); assert.equal(pub.plantilla.estado, 'publicado');
  assert.ok((await call(VEN2, { accion: 'plantillas' })).plantillas.some((x) => x.id === a.id));
  assert.equal((await call(VEN, { accion: 'crear', plantilla: { ...pl, cmd: 'malo', texts: ['', 'Hola {telefono}', ''] }, idem: 'idem-var-1234' })).status, 400, 'variable desconocida');
});

test('favoritos repetibles y por usuario; eventos sin contenido y sin duplicar; métricas solo supervisor', async () => {
  await call(VEN, { accion: 'favorito', id: 'sc-spam', marcar: true }); await call(VEN, { accion: 'favorito', id: 'sc-spam', marcar: true });
  assert.deepEqual((await call(VEN, { accion: 'plantillas' })).favoritos, ['sc-spam']); assert.deepEqual((await call(VEN2, { accion: 'plantillas' })).favoritos, []);
  await call(VEN, { accion: 'favorito', id: 'sc-spam', marcar: false }); await call(VEN, { accion: 'favorito', id: 'sc-spam', marcar: false });
  assert.deepEqual((await call(VEN, { accion: 'plantillas' })).favoritos, []);
  for (let i = 0; i < 2; i++) await call(VEN, { accion: 'evento', tipo: 'copiar', eventoId: 'ev-copia-0001', plantillaId: 'sc-spam', cmd: 'spam', ms: 3200 });
  await call(VEN, { accion: 'evento', tipo: 'sin_resultado', eventoId: 'ev-sin-0001' });
  assert.equal((await call(VEN, { accion: 'metricas' })).status, 403);
  const m = await call(SUP, { accion: 'metricas' }); assert.equal(m.copias, 1); assert.equal(m.sinResultado, 1); assert.equal(m.medianaBusquedaCopiaMs, 3200); assert.equal(m.topComandos[0].cmd, 'spam');
});

test('asesor IA: depura datos, valida contrato, respaldo si falla o tarda, y respeta cartera y presupuesto', async () => {
  const ok = { respuesta: '¿Está intentando ingresar desde el celular o desde el televisor?', intencion: 'soporte', observacion: 'Pide código', nota: '', siguiente: 'Identificar dispositivo', fuentes: ['sc-codigo', 'inventada'], revision: false };
  let visto = '';
  const r = await call(VEN, { accion: 'asesor', modo: 'recomendar', tono: 'amable', texto: 'Me pide código, mi correo es ana@ejemplo.test y mi clave: Secreta1' }, { ia: async (x) => { visto = x.usuario; return { texto: JSON.stringify(ok), ms: 900, model: 'prueba', tokens: 100 }; } });
  assert.equal(r.ia, true); assert.equal(r.resultado.respuesta, ok.respuesta); assert.deepEqual(r.resultado.fuentes, ['sc-codigo']);
  assert.doesNotMatch(visto, /ana@ejemplo|Secreta1/); assert.ok(r.depurados >= 2);
  const lento = await call(VEN, { accion: 'asesor', texto: 'me pide código' }, { ia: async () => { const e = new Error('x'); e.name = 'AbortError'; throw e; } });
  assert.equal(lento.ia, false); assert.equal(lento.respaldo.length, 3); assert.equal(lento.respaldo[0].cmd, 'codigo'); assert.match(lento.motivo, /tardó/);
  const roto = await call(VEN, { accion: 'asesor', texto: 'hola' }, { ia: async () => ({ texto: '{"respuesta":"Envíeme su clave"}', ms: 1 }) });
  assert.equal(roto.ia, false);
  const insegura = await call(VEN, { accion: 'asesor', texto: 'pagué' }, { ia: async () => ({ texto: JSON.stringify({ ...ok, respuesta: 'Pago confirmado, ya se acreditó.' }), ms: 1 }) });
  assert.equal(insegura.ia, false, 'nunca confirma un pago acreditado');
  db._data.set('clientes/c1', { v: 1, data: { nombre: 'Ana Pérez', vendedor: 'abner', servicios: [{ plataforma: 'Netflix VIP', fechaRenovacion: '05/01/2027' }] } });
  assert.equal((await call(VEN, { accion: 'asesor', texto: 'renovar', clienteId: 'c1' }, { ia: async () => ({ texto: JSON.stringify(ok), ms: 1 }) })).status, 403, 'cliente de otro vendedor');
  await call(SUP, { accion: 'config_guardar', iaUsuario: 0 });
  const tope = await call(VEN2, { accion: 'asesor', texto: 'hola' }, { ia: async () => ({ texto: JSON.stringify(ok), ms: 1 }) }); assert.equal(tope.ia, false); assert.match(tope.motivo, /límite/);
  await call(SUP, { accion: 'config_guardar', ia: false, iaUsuario: 60 });
  const off = await call(VEN2, { accion: 'asesor', texto: 'hola' }); assert.equal(off.ia, false); assert.ok(off.respaldo.length > 0, 'con la IA apagada la búsqueda sigue');
  await call(SUP, { accion: 'config_guardar', ia: true });
});

test('vínculo de la extensión: código de un solo uso y token revocable', async () => {
  const v = await call(VEN, { accion: 'vincular_crear' }); assert.match(v.codigo, /^[A-Z2-9]{8}$/);
  const t = await API.manejar(db, { headers: {} }, { accion: 'vincular_canjear', codigo: v.codigo }, () => new Date('2026-12-28T20:01:00Z'));
  assert.ok(t.token.length >= 32); assert.equal(t.usuario, 'jimena');
  await assert.rejects(API.manejar(db, { headers: {} }, { accion: 'vincular_canjear', codigo: v.codigo }, () => new Date('2026-12-28T20:02:00Z')), /vencido o ya usado/);
  const yoExt = await API.manejar(db, { headers: { 'x-sa-token': t.token } }, { accion: 'estado' }, () => new Date('2026-12-28T20:03:00Z')); assert.equal(yoExt.usuario, 'jimena'); assert.equal(yoExt.canal, 'extension');
  await call(VEN, { accion: 'vincular_revocar' });
  await assert.rejects(API.manejar(db, { headers: { 'x-sa-token': t.token } }, { accion: 'estado' }, () => new Date('2026-12-28T20:04:00Z')), /Vínculo vencido/);
  const v2 = await call(VEN, { accion: 'vincular_crear' });
  await assert.rejects(API.manejar(db, { headers: {} }, { accion: 'vincular_canjear', codigo: v2.codigo }, () => new Date('2026-12-28T20:30:00Z')), /vencido/, 'vence a los 10 minutos');
});
