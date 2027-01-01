// R293 · mobile-core 'token_vivo': token para escuchar en vivo desde la APK, mismo usuario y rol; nunca para alianzas.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
test('token_vivo exige sesión, copia usuario y rol, y rechaza alianzas', () => {
  const s = fs.readFileSync(new URL('../api/mobile-core.js', import.meta.url), 'utf8');
  assert.match(s, /if \(action === 'token_vivo'\) return tokenVivo\(req, res\);/);
  const f = s.slice(s.indexOf('async function tokenVivo'), s.indexOf('async function tokenVivo') + 700);
  assert.match(f, /const user = await requireFirebaseUser\(req, res\);/);
  assert.match(f, /startsWith\('alianza'\)/);
  assert.match(f, /createCustomToken\(String\(user\.uid\), claims\)/);
});
