// R260 · Web Spotify Familiar: sin la leyenda «Falta quitar en la app de Spotify» y botón «Eliminar cuenta madre» (solo Sublicuentas, cuenta vacía).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const app = fs.readFileSync(new URL('../sublichat-app.js', import.meta.url), 'utf8');
const inv = fs.readFileSync(new URL('../api/inventario.js', import.meta.url), 'utf8');
test('sin la leyenda y con eliminar cuenta madre', () => {
  assert.doesNotMatch(app, /Falta quitar(lo)? (el correo )?en la app de Spotify/);
  assert.match(app, /j\.puedeAdministrar&&fam\.ocupados===0\?`<div class="iv-row" style="margin-top:10px"><button class="cobro-btn" id="spfElimMadre"/);
  assert.match(app, /accion:"spotifyEliminarCuenta",familiaId:fam\.id,confirmo:true/);
  assert.match(inv, /accion === "spotifyEliminarCuenta" && !adminMadres\) return res\.status\(403\)/);
  assert.match(inv, /spotifyFam\.eliminarCuenta\(db, \{ familiaId: req\.body\.familiaId, usuario: u, confirmo: req\.body\.confirmo === true \}\)/);
});
