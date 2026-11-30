#!/usr/bin/env node
// R222 · ETAPA J Publinexthn — ayuda para el lanzamiento. Se corre en SU computadora (no en Vercel):
//   node scripts/alianza-lanzamiento.mjs secreto   → genera ALIANZA_SESSION_SECRET (péguelo en Vercel › Settings › Environment Variables)
//   node scripts/alianza-lanzamiento.mjs usuario   → pide el usuario y la clave de Diana y genera la línea para AUTH_USERS_JSON
// La clave nunca se imprime ni se guarda: solo su huella (pbkdf2, el mismo formato que valida api/login.js).
import crypto from "node:crypto";
import readline from "node:readline";

const modo = process.argv[2];
if (modo === "secreto") {
  console.log("\nALIANZA_SESSION_SECRET =", crypto.randomBytes(36).toString("base64url"));
  console.log("\nGuárdelo solo en Vercel. Si lo cambia, todas las sesiones de la alianza se cierran.\n");
  process.exit(0);
}
if (modo !== "usuario") { console.log("Uso: node scripts/alianza-lanzamiento.mjs secreto | usuario"); process.exit(1); }

const tty = !!process.stdin.isTTY;
const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: tty });
const lineas = rl[Symbol.asyncIterator]();
const pregunta = async (t, oculta = false) => {
  process.stdout.write(t);
  const antes = rl._writeToOutput; if (oculta && tty) rl._writeToOutput = () => {}; // no muestra la clave en pantalla
  const { value } = await lineas.next();
  rl._writeToOutput = antes; if (oculta && tty) process.stdout.write("\n");
  return String(value == null ? "" : value);
};
const usuario = String(await pregunta("Usuario de la alianza (use: publinexthn): ")).trim().toLowerCase();
if (!/^[a-z0-9._-]{3,30}$/.test(usuario)) { console.log("Usuario no válido."); process.exit(1); }
const c1 = await pregunta("Clave (mínimo 10 caracteres): ", true), c2 = await pregunta("Repita la clave: ", true);
rl.close();
if (c1 !== c2) { console.log("Las claves no coinciden."); process.exit(1); }
if (String(c1).length < 10) { console.log("La clave es muy corta."); process.exit(1); }
const salt = crypto.randomBytes(16).toString("hex"), iter = 120000;
const hash = crypto.pbkdf2Sync(String(c1), salt, iter, 32, "sha256").toString("hex");
console.log("\nEn Vercel cree la variable ALIANZA_USERS_JSON con este valor completo (no toque AUTH_USERS_JSON):\n");
console.log(JSON.stringify({ [usuario]: { role: "alianza_publinexthn", passwordHash: `pbkdf2$${iter}$${salt}$${hash}` } }));
console.log("\nNo lleva uid: la alianza nunca recibe acceso de Firebase. Entregue la clave a Diana por un medio privado.\n");
