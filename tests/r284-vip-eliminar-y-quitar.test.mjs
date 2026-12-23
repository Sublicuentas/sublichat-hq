// R284 · Netflix VIP: eliminar cuentas que no son de Sublicuentas (a la papelera) y quitar filas antes de subir el Excel. Datos ficticios.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { fakeFirestore } from './helpers/fake-firestore.mjs';
import { handlePanel, PLANTILLAS_SIMPLES, previsualizarSimple, normCorreoVip, docIdVipCorreo } from '../api/_finanzas-panel.js';
const require = createRequire(import.meta.url);
const bodega = require('../api/_bodega-vip.js');

function mkRes() { const r = { code: 0, body: null, status(c) { r.code = c; return r; }, json(b) { r.body = b; return r; } }; return r; }
const deps = { hoyYmdHN: () => '2026-11-16', auditar: (tx, db, identity, ev) => tx.set(db.collection('auditoria_eventos').doc(), { ...ev, actor: identity.usuario }) };
const ident = { usuario: 'sublicuentas', role: 'sublicuentas', admin: true };
async function call(db, accion, body) { const res = mkRes(); await handlePanel(db, accion, body, ident, {}, res, deps); return res.body; }
const enc = PLANTILLAS_SIMPLES.vip;
const intocable = (db) => JSON.stringify([...db._data.entries()].filter(([k]) => /^(inventario|clientes|ventas|cobros)\//.test(k)));


test("eliminar: sin clientes va a la papelera (Finanzas y, si se pide, Control Maestro); con clientes no se deja", async () => {
  const db = fakeFirestore({
    inventario: { "cm-con": { plataforma: "vipnetflix", correo: "con@prueba.test", capacidad: 1, clientes: [{ nombre: "Cliente Real" }] }, "cm-sin": { plataforma: "vipnetflix", correo: "ajena@prueba.test", capacidad: 1, clientes: [] } },
    fin_vip_extras: { "cm-con": { correo: "con@prueba.test", proveedorId: "trap" }, "cm-sin": { correo: "ajena@prueba.test", proveedorId: "trap" }, "solo-fin": { correo: "solofin@prueba.test", sinInventario: true } },
  });
  const r1 = await call(db, "finp_vip_eliminar", { cmId: "cm-con", tambienControlMaestro: true });
  assert.match(r1.error || "", /Tiene 1 cliente/); assert.ok(db._data.has("fin_vip_extras/cm-con"));
  const r2 = await call(db, "finp_vip_eliminar", { cmId: "cm-sin", tambienControlMaestro: true, motivo: "Es de otro vendedor" });
  assert.equal(r2.ok, true, JSON.stringify(r2)); assert.equal(r2.controlMaestro, true);
  assert.ok(!db._data.has("fin_vip_extras/cm-sin")); assert.ok(!db._data.has("inventario/cm-sin"));
  const pap = [...db._data.entries()].filter(([k]) => k.startsWith("fin_papelera/")).map(([, v]) => v.data);
  assert.equal(pap.length, 2); assert.ok(pap.every((p) => p.motivo === "Es de otro vendedor" && p.correo === "ajena@prueba.test"));
  const r3 = await call(db, "finp_vip_eliminar", { cmId: "solo-fin" }); assert.equal(r3.ok, true); assert.ok(!db._data.has("fin_vip_extras/solo-fin"));
  const res = mkRes(); await handlePanel(db, "finp_vip_eliminar", { cmId: "cm-con" }, { usuario: "vendedor", role: "vendedor" }, {}, res, deps);
  assert.match(res.body.error || "", /Solo Sublicuentas/);
});

test("pantalla: menú «Eliminar (no es mía)» y Excel con filtros, buscador, páginas y «Quitar»", () => {
  const w = fs.readFileSync(new URL("../finanzas-web.js", import.meta.url), "utf8");
  assert.match(w, /data-fz-vip="eliminar"/); assert.match(w, /api\('finp_vip_eliminar'/);
  assert.match(w, /data-fz-quitar=/); assert.match(w, /data-fz-quitarsin/); assert.match(w, /👤 Con cliente/); assert.match(w, /vis\.slice\(\(imp\.pag - 1\) \* 100/);
  assert.match(w, /filas: imp\.todas\.filter\(function \(f\) \{ return !imp\.quitar\[f\._fila\]; \}\)/);
  assert.doesNotMatch(w, /r\.filas\.slice\(0, 200\)\.map\(function \(x\) \{ var d = x\.datos/);
});
