// R285 · Control Maestro: vender un cliente en una cuenta ya revisada no pide revisarla otra vez; la revisión dura 15 días.
import test from "node:test"; import assert from "node:assert/strict"; import fs from "node:fs";
const s = fs.readFileSync(new URL("../control-maestro.js", import.meta.url), "utf8");
test("ciclo de 15 días y sin reinicio por cambio de clientes", () => {
  assert.match(s, /const REVIEW_CYCLE_DAYS=15;/);
  assert.match(s, /const reviewDataChanged=!!revision&&internalIssueCount>Number\(revision\.diferencias\|\|0\);/);
  assert.doesNotMatch(s, /clientesEsperados\)!==roster\.length/);
  assert.match(fs.readFileSync(new URL("../index.html", import.meta.url), "utf8"), /control-maestro\.js\?v=20261223-r285/);
});
