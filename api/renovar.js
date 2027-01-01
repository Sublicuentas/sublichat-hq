// api/renovar.js  ·  VERSION 28  ·  identidad telefónica canónica + Stella TV
//
// Usa Firebase Admin con una cuenta de servicio (clave privada), NO el config público.
// Variables en Vercel:
//   FIREBASE_PROJECT_ID
//   FIREBASE_CLIENT_EMAIL
//   FIREBASE_PRIVATE_KEY

import admin from "firebase-admin";
import { randomBytes } from "node:crypto";
import { registrarEventoSorteosSeguro } from "./_sorteos-eventos.js";
import { prepararPago, leerPago, escribirPago, esUsuarioLibro } from "./_finanzas-operacion.js";
import { sumarPeriodo, sigueVencida, aCentavos, deCentavos } from "./_renovacion-motor.js"; // R186 · motor único de fechas
import entrega from "./_entrega-plataforma.js";
import hboPlanes from "./_hbo-planes.js"; // R196v · HBO Standard 3 / Platinum 5 en la venta
import perfilesInv from "./_perfiles-inventario.js"; // R199e · un perfil = una fila en Bodega (misma regla que el bot)
import vendedoresReg from "./_vendedores.js"; // R295 · número del vendedor escrito en la ficha → registro único (Web, APK y Bot)
import spotifyFam from "./_spotify-familias.js"; // R188 · ficha Spotify → familia del correo invitado // R188 · avisos, modalidad de acceso y dispositivo por servicio
import { clasificarServicio, normalizarServicioVenta } from "./_catalogo-categorias.js"; // R112 // R107: pago en la misma transacción

function getApp() {
  if (admin.apps.length) return admin.app();
  const projectId = process.env.FIREBASE_PROJECT_ID;
  const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
  let privateKey = process.env.FIREBASE_PRIVATE_KEY || "";
  privateKey = privateKey.replace(/\\n/g, "\n");
  return admin.initializeApp({
    credential: admin.credential.cert({ projectId, clientEmail, privateKey })
  });
}

async function requireFirebaseUser(req, res) {
  const auth = String(req.headers.authorization || "");
  const token = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
  if (!token) {
    res.status(401).json({ ok: false, error: "Sesión requerida." });
    return null;
  }
  try {
    const user = await admin.auth().verifyIdToken(token);
    if (!String(user.usuario || "").trim() || !String(user.role || "").trim()) throw new Error("claims_missing");
    return user;
  } catch (_) {
    res.status(401).json({ ok: false, error: "Sesión inválida o vencida." });
    return null;
  }
}

function parseFechaDMY(fechaStr) {
  const m = String(fechaStr || "").trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (!m) return null;
  const d = Number(m[1]), mes = Number(m[2]), y = Number(m[3]);
  const fecha = new Date(y, mes - 1, d);
  if (fecha.getFullYear() !== y || fecha.getMonth() !== mes - 1 || fecha.getDate() !== d) return null;
  return fecha;
}

const TV_DIGITAL_MESES_VALIDOS = Object.freeze({
  latintv:[1,4,8,12],
  liontv:[1,3,5,12],
  stellatv:[1,3,7],
  oleadatv:[1,3,7,14],
  evoutouch:[1,3,6,12], // Nanotech: 1, 3, 6 y 12 meses (sin meses gratis)
  icomplay:[1,3,6,12],  // ICOMPLAY: 1, 3, 6 y 12 meses
});
function familiaMesesTvDigital(plataforma=""){
  const p=canonPlat(plataforma||"");
  if(p.startsWith("latintv"))return "latintv";
  if(p.startsWith("liontv"))return "liontv";
  if(p.startsWith("stellatv"))return "stellatv";
  if(p.startsWith("oleada"))return "oleadatv";
  if(p.startsWith("evoutouch"))return "evoutouch";
  if(p.startsWith("icomplay"))return "icomplay";
  return "";
}
function mesesValidosTvDigital(plataforma=""){return TV_DIGITAL_MESES_VALIDOS[familiaMesesTvDigital(plataforma)]||[];}
function normalizarMesesLegacyTvDigital(plataforma="",meses=1){
  const familia=familiaMesesTvDigital(plataforma);
  const n=Math.max(1,Math.min(24,Math.round(Number(meses)||1)));
  const bonus={latintv:{3:4},liontv:{10:12},stellatv:{6:7},oleadatv:{6:7,12:14}};
  return bonus[familia]?.[n]||n;
}
function validarMesesTvDigital(plataforma="",meses=1,{legacy=false}={}){
  const permitidos=mesesValidosTvDigital(plataforma);
  let n=Math.max(1,Math.min(24,Math.round(Number(meses)||1)));
  if(legacy)n=normalizarMesesLegacyTvDigital(plataforma,n);
  if(permitidos.length&&!permitidos.includes(n)){
    throw crmUserError(`Plan no válido para ${plataforma}: ${n} meses. Use ${permitidos.join(", ")} meses.`);
  }
  return n;
}

// Plan permitido más cercano (empate → el mayor). Solo se usa para fichas ya guardadas
// cuyo plan no está en la tabla comercial y cuya fecha el vendedor no cambió.
function planValidoMasCercanoTvDigital(plataforma="",meses=1){
  const permitidos=mesesValidosTvDigital(plataforma);
  const n=Math.max(1,Math.min(24,Math.round(Number(meses)||1)));
  if(!permitidos.length||permitidos.includes(n))return n;
  return permitidos.reduce((mejor,p)=>{
    const d=Math.abs(p-n),dm=Math.abs(mejor-n);
    return d<dm||(d===dm&&p>mejor)?p:mejor;
  },permitidos[0]);
}

// Meses que se guardan al RENOVAR. La renovación nunca se bloquea por este
// dato: antes se validaba estricto contra la tabla de planes con la diferencia
// de fechas, y cualquier fecha grande (cliente vencido hace meses, fecha exacta
// lejana, meses gratis) daba "Plan no válido" y la fecha no se guardaba.
// 1) Si el llamado trae los meses elegidos y son válidos, se usan.
// 2) Si no, se calcula desde la fecha más reciente entre la anterior y HOY
//    (un cliente vencido no "paga" los meses que estuvo sin servicio) y se
//    ajusta al plan válido más cercano.
function hoyDMYTegucigalpa() {
  const partes = new Intl.DateTimeFormat("en-US", { timeZone:"America/Tegucigalpa", year:"numeric", month:"2-digit", day:"2-digit" }).formatToParts(new Date());
  const pick = t => partes.find(x => x.type === t)?.value || "";
  return `${pick("day")}/${pick("month")}/${pick("year")}`;
}
function mesesRenovacionSeguro(plataforma = "", mesesPedidos, fechaAnterior, fechaNueva) {
  const pedidos = Math.round(Number(mesesPedidos));
  if (Number.isFinite(pedidos) && pedidos > 0) {
    try { return validarMesesTvDigital(plataforma, pedidos); } catch (_) {}
  }
  const hoy = hoyDMYTegucigalpa();
  const a = parseFechaDMY(fechaAnterior), h = parseFechaDMY(hoy);
  const base = a && h && a > h ? fechaAnterior : hoy;
  return planValidoMasCercanoTvDigital(plataforma, mesesPagadosEntre(base, fechaNueva));
}

function mesesPagadosEntre(inicio, fin) {
  const a = parseFechaDMY(inicio), b = parseFechaDMY(fin);
  if (!a || !b || b <= a) return 1;
  return Math.max(1, Math.min(24, Math.round((b.getTime() - a.getTime()) / 2592000000)));
}

// Suma días a una fecha en formato DD/MM/YYYY y devuelve igual DD/MM/YYYY.
function sumarDias(fechaStr, dias) {
  const base = parseFechaDMY(fechaStr);
  const cantidad = Number(dias);
  if (!base || !Number.isInteger(cantidad) || cantidad <= 0) return "";
  base.setDate(base.getDate() + cantidad);
  const dd = String(base.getDate()).padStart(2, "0");
  const mm = String(base.getMonth() + 1).padStart(2, "0");
  return `${dd}/${mm}/${base.getFullYear()}`;
}

// Renovación por duración (días, meses o personalizado). Esta es la regla que usan la web y la APK.
// R163 (04/11/2026), igual que el bot de Telegram:
//   · Se cuenta SIEMPRE desde la fecha de vencimiento: si vencía el 1 y renueva el 4, se cuenta desde el 1.
//     Solo si el servicio no tiene fecha válida (o se pide base "hoy" de forma explícita) se usa hoy.
//   · 1 mes = 30 días exactos (2 meses = 60, 3 = 90, 6 = 180, 12 = 360). "+31 días" = 31 días.
function dmyDe(d) {
  return `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}/${d.getFullYear()}`;
}
// R186 (07/11/2026): 1 mes = 30 días; 2+ meses = meses calendario con día ancla (motor único _renovacion-motor.js).
function sumarMesesDMY(fechaStr, meses, diaAncla) {
  const n = Number(meses);
  if (!Number.isInteger(n) || n <= 0) return "";
  try { return sumarPeriodo(fechaStr, { unidad: "meses", cantidad: n, diaAncla }).fechaNueva; } catch (_) { return ""; }
}
function calcularRenovacionPorDuracion(fechaActual, duracion = {}, diaAncla) {
  const unidad = String(duracion.unidad || "").toLowerCase() === "dias" ? "dias" : "meses";
  const cantidad = Math.round(Number(duracion.cantidad));
  const max = unidad === "dias" ? 730 : 24;
  if (!Number.isInteger(cantidad) || cantidad < 1 || cantidad > max) throw crmUserError(`Duración inválida: use 1 a ${max} ${unidad === "dias" ? "días" : "meses"}.`);
  const hoy = hoyDMYTegucigalpa();
  const actual = parseFechaDMY(fechaActual);
  const vigente = actual && actual >= parseFechaDMY(hoy);
  const baseElegida = ["vencimiento", "hoy"].includes(String(duracion.base || "")) ? String(duracion.base) : "auto";
  const fechaBase = baseElegida === "hoy" || !actual ? hoy : fechaActual;
  const motor = sumarPeriodo(fechaBase, { unidad, cantidad, diaAncla: fechaBase === fechaActual ? diaAncla : undefined });
  const fechaNueva = motor.fechaNueva;
  return { unidad, cantidad, dias: motor.dias, regla: motor.regla, diaAncla: motor.diaAncla, base: baseElegida, baseUsada: fechaBase === fechaActual ? "vencimiento" : "hoy", fechaBase, fechaNueva, vigente: !!vigente, sigueVencida: sigueVencida(fechaNueva, hoy) };
}

function normPlat(v) {
  return String(v || "")
    .trim()
    .toLowerCase()
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ");
}

// Clave "dura": quita todo lo que no sea letra/número (espacios, +, -, /, etc.)
// para poder comparar valores guardados con distinto formato (código interno de la
// ficha vs. etiqueta importada de Excel/bot viejo) sin que un simple espacio o un
// "+" rompan la coincidencia.
function normPlatKey(v) {
  return normPlat(v).replace(/[^a-z0-9]/g, "");
}

// Alias conocidos: distintas formas en que puede haber quedado guardada la misma
// plataforma según de dónde vino el dato (ficha nueva, Excel importado, bot viejo).
const PLAT_ALIASES = {
  netflix: "netflix", netflixpremium: "netflix",
  vipnetflix: "vipnetflix", vip: "vipnetflix",
  disneyp: "disneyp", disneypremium: "disneyp",
  disneys: "disneys", disneystandard: "disneys", disneystandardsinespn: "disneys",
  disney: "disney",
  hbomax: "hbomax", hbo: "hbomax", max: "hbomax",
  primevideo: "primevideo", prime: "primevideo",
  paramount: "paramount", paramountp: "paramount",
  crunchyroll: "crunchyroll",
  vix: "vix",
  appletv: "appletv", apple: "appletv",
  universal: "universal", universalp: "universal",
  spotify: "spotify", youtube: "youtube", deezer: "deezer", duolingo: "duolingo",
  canva: "canva", gemini: "gemini", chatgpt: "chatgpt",
  office: "office", office2021: "office2021", microsoft: "office", star: "star",
  viki: "viki", rakutenviki: "viki",
  windows10: "windows10", win10: "windows10",
  windows11: "windows11", win11: "windows11",
  adobeexpress: "adobeexpress", adobe: "adobeexpress",
  eset: "eset", esetnod32: "eset",
  autocad: "autocad", autodesk: "autocad", autodeskautocad: "autocad", elevenreader: "elevenreader", eleven: "elevenreader", // R196u
  stellatv: "stellatv", stella: "stellatv", evoutouch: "evoutouch1", evoutouch1: "evoutouch1", evoutouch2: "evoutouch2", evoutouch3: "evoutouch3", evoutouch4: "evoutouch1",
  icomplay: "icomplay1", icomplaymax: "icomplay1"
};
function canonPlat(v) {
  const key = normPlatKey(v);
  if (/^hbomax(standard|platinum)$/.test(key)) return "hbomax"; // R196v · opción de venta con plan
  if (PLAT_ALIASES[key]) return PLAT_ALIASES[key];
  const stella = key.match(/^stella(?:tv)?([123])(?:dispositivos?)?$/);
  if (stella) return `stellatv${stella[1]}`;
  const oleada = key.match(/^oleada(?:tv)?([13])$/);
  if (oleada) return `oleadatv${oleada[1]}`;
  if (/^latintv[1234]$/.test(key)) return key;
  if (/^liontv[1235]$/.test(key)) return key;
  if (/^evoutouch[1-4]?$/.test(key)) return key.endsWith("2") ? "evoutouch2" : key.endsWith("3") ? "evoutouch3" : "evoutouch1";
  if (/^iptv[134]$/.test(key)) return key; // registros anteriores sin marca
  { const ic = key.match(/^icomplay(?:max)?([12357])$/); if (ic) return `icomplay${ic[1]}`; } // R187 · ICOMPLAY · 1/2/3/5/7 pantallas
  if (key.startsWith("stellatv") || key.startsWith("stella")) return "stellatv";
  if (key.startsWith("oleada")) return "oleada";
  if (key.startsWith("latintv")) return "latintv";
  if (key.startsWith("liontv")) return "liontv";
  if (key.startsWith("evoutouch")) { const m=key.match(/([123])$/); return `evoutouch${m?m[1]:"1"}`; }
  if (key.startsWith("iptv")) return "iptv";
  return key;
}

function familiaInventario(v) {
  const p = canonPlat(v);
  return ["disneyp", "disneys", "disney"].includes(p) ? "disney" : p;
}

// Busca el índice del servicio dentro del array guardado en Firestore. El índice
// explícito solo se acepta si también coincide con plataforma/correo; así un índice
// válido pero perteneciente a otra ficha no puede renovar el servicio equivocado.
function normCorreo(v) {
  return String(v || "").trim().toLowerCase();
}

function servicioCoincide(servicio, { plataforma, correo } = {}) {
  const tienePlataforma = !!String(plataforma || "").trim();
  const tieneCorreo = !!normCorreo(correo);
  if (tienePlataforma && canonPlat(servicio && servicio.plataforma) !== canonPlat(plataforma)) return false;
  if (tieneCorreo && normCorreo(servicio && servicio.correo) !== normCorreo(correo)) return false;
  return true;
}

function resolveServicioIndex(servicios, { servicioIndex, plataforma, correo, compraId } = {}) {
  const lista = Array.isArray(servicios) ? servicios : [];
  const compraBuscada = String(compraId || "").trim();
  if (compraBuscada) {
    const porCompra = lista.findIndex(s => String(s && s.compraId || "").trim() === compraBuscada);
    // compraId es la identidad autoritativa. Si llegó en la solicitud y ya no
    // existe, JAMÁS caemos al índice: hacerlo podría modificar otra compra que
    // ocupó la posición anterior después de una eliminación/reordenamiento.
    return porCompra;
  }
  const tieneCriterio = !!String(plataforma || "").trim() || !!normCorreo(correo);
  if (servicioIndex != null && Number.isInteger(Number(servicioIndex))) {
    const i = Number(servicioIndex);
    if (i >= 0 && i < lista.length && (!tieneCriterio || servicioCoincide(lista[i], { plataforma, correo }))) return i;
  }
  if (tieneCriterio) {
    const idx = lista.findIndex(s => servicioCoincide(s, { plataforma, correo }));
    if (idx !== -1) return idx;
  }
  if (lista.length === 1 && (!tieneCriterio || servicioCoincide(lista[0], { plataforma, correo }))) return 0;
  return -1;
}

// Al abrir una ficha antigua, la interfaz y Firebase pueden asignar compraId en
// momentos distintos. Si ambos IDs difieren, conciliamos únicamente cuando la
// plataforma/correo originales identifican UNA sola compra dentro del mismo
// documento del cliente. Una coincidencia ambigua nunca se acepta.
function resolveFichaUpsertIndex(servicios, { compraId, plataformaOriginal, correoOriginal } = {}) {
  const lista = Array.isArray(servicios) ? servicios : [];
  const compraBuscada = String(compraId || "").trim();
  if (compraBuscada) {
    const exacto = lista.findIndex(s => String(s?.compraId || "").trim() === compraBuscada);
    if (exacto !== -1) return { idx: exacto, compraIdReconciliado: false };
  }

  // Sin el ID enviado y la plataforma que la pantalla abrió originalmente no
  // hay información suficiente para sustituir la validación estricta.
  if (!compraBuscada || !String(plataformaOriginal || "").trim()) {
    return { idx: -1, compraIdReconciliado: false };
  }

  const candidatos = [];
  lista.forEach((actual, index) => {
    if (servicioCoincide(actual, { plataforma: plataformaOriginal, correo: correoOriginal })) {
      candidatos.push(index);
    }
  });
  return candidatos.length === 1
    ? { idx: candidatos[0], compraIdReconciliado: true }
    : { idx: -1, compraIdReconciliado: false };
}

function crmUserError(message) {
  const error = new Error(String(message || "No se pudo completar el cambio."));
  error.crmUserMessage = error.message;
  return error;
}
// R198c · PDF «Sublichat APK: modo offline completo», fase 3. Conflictos de la COLA OFFLINE de la APK: solo cuando el
// cuerpo trae colaOffline === true (Web, Telegram y APKs anteriores no lo mandan: su comportamiento no cambia).
// Nada se escribe: la operación vuelve a la APK como «Requiere revisión» con el motivo.
function conflictoCola(codigo, mensaje, extra = {}) { const e = crmUserError(mensaje); e.conflicto = { codigo, ...extra }; return e; }
const enmascararCorreoCola = (c = "") => { const [u, d] = String(c || "").split("@"); return d ? `${u.slice(0, 2)}***@${d}` : "cuenta"; };
function revisarFechaCola(body, s = {}, plataforma = "") {
  if (body?.colaOffline !== true || !String(body.fechaEsperada || "").trim()) return;
  const enServidor = parseFechaDMY(aFechaFB(s.fechaRenovacion || "")), vista = parseFechaDMY(aFechaFB(body.fechaEsperada));
  if (enServidor && vista && enServidor.getTime() === vista.getTime()) return;
  throw conflictoCola("fecha_cambio", `La fecha de ${s.plataforma || plataforma || "este servicio"} cambió mientras usted estaba sin conexión (el teléfono tenía ${body.fechaEsperada}; ahora es ${s.fechaRenovacion || "sin fecha"}). No se renovó para no duplicar: revise y vuelva a renovar si corresponde.`, { fechaEsperada: String(body.fechaEsperada), fechaServidor: String(s.fechaRenovacion || "") });
}
async function validarColaOffline(db, body, nuevo = null, anterior = null) {
  if (body?.colaOffline !== true || !nuevo) return;
  const esp = body.esperado && typeof body.esperado === "object" ? body.esperado : {};
  // 1) Ficha editada desde Web/Telegram mientras el teléfono estaba sin señal: no se pisa en silencio.
  if (anterior && esp.servicioUpdatedAt && String(anterior.updatedAt || "") && String(anterior.updatedAt) !== String(esp.servicioUpdatedAt)) {
    throw conflictoCola("ficha_cambio", "Esta venta se modificó desde Web o Telegram mientras usted estaba sin conexión. No se pisó: abra la ficha actual y repita el cambio si sigue siendo válido.", { servidorUpdatedAt: String(anterior.updatedAt), esperado: String(esp.servicioUpdatedAt) });
  }
  // 2) Cupo: la cuenta que se eligió sin señal pudo llenarse desde Web/Telegram. No se vende doble.
  const fam = canonPlat(nuevo.plataforma);
  const antes = new Set((anterior ? perfilesOperativos(anterior, "") : []).map((p) => normCorreo(p.correo)));
  for (const p of perfilesOperativos(nuevo, "")) {
    const c = normCorreo(p.correo); if (!c || antes.has(c)) continue;
    const cuenta = await buscarCuentaInventario(db, { plataforma: fam, correo: p.correo, inventarioId: p.inventarioId || "" });
    if (!cuenta) continue;
    const d = cuenta.data() || {}; const lista = Array.isArray(d.clientes) ? d.clientes : [];
    if (nuevo.compraId && lista.some((x) => String(x?.compraId || "") === String(nuevo.compraId))) continue; // ya era suya (reintento)
    const cap = Number(d.capacidad) || 0;
    if (lista.some((x) => x && x.cuentaCompleta === true) || (cap > 0 && lista.length >= cap)) {
      throw conflictoCola("sin_cupo", `La cuenta ${enmascararCorreoCola(c)} ya no tiene cupo: se ocupó desde Web o Telegram mientras usted estaba sin conexión. No se guardó la venta; elija otra cuenta.`, { cuenta: enmascararCorreoCola(c), ocupados: lista.length, capacidad: cap });
    }
  }
}

// R196u · Netflix VIP: el PIN de perfil NO es obligatorio, pero se GUARDA si el operador lo registró (cliente que lo pidió).
function servicioPinOpcional(plataforma) { const p = normPlat(plataforma).replace(/\s+/g, ""); return p.includes("netflixvip") || p === "vipnetflix" || (p.includes("netflix") && p.includes("vip")); }
// «No usa PIN» para guardar = no lo usa Y no es opcional.
function servicioDescartaPin(plataforma) { return servicioNoUsaPinPerfil(plataforma) && !servicioPinOpcional(plataforma); }
function servicioNoUsaPinPerfil(plataforma) {
  const p = normPlat(plataforma).replace(/\s+/g, "");
  return (
    p.includes("netflixvip") ||
    (p.includes("netflix") && p.includes("vip")) ||
    p.includes("spotify") ||
    p.includes("deezer") ||
    p.includes("youtube") ||
    p.includes("office") ||
    p.includes("paramount") ||
    p.includes("vix") ||
    p.includes("canva") ||
    p.includes("gemini") ||
    p.includes("chatgpt") ||
    p.includes("duolingo") ||
    p.includes("stella") ||
    p.includes("oleada") ||
    p.includes("latintv") ||
    p.includes("liontv") ||
    p.includes("evoutouch") ||
    p.includes("icomplay") ||
    p.includes("iptv") ||
    p.includes("viki") ||
    p.includes("windows") ||
    p.includes("adobe") ||
    p.includes("eset") ||
    p.includes("autocad") || // R196u
    p.includes("eleven") // R196u
  );
}

function servicioNoUsaClave(plataforma, servicio = null) {
  // R188 · ChatGPT lleva contraseña; Gemini/Duolingo según modalidad (correo propio del cliente = sin contraseña).
  const porModalidad = entrega.claveSegunModalidad(plataforma, servicio || {});
  if (porModalidad !== null) return !porModalidad;
  const p = normPlat(plataforma).replace(/\s+/g, "");
  return (
    p.includes("canva") ||
    p.includes("gemini") ||
    p.includes("chatgpt") ||
    p.includes("duolingo") ||
    p.includes("adobeexpress")
  );
}

function servicioEsSerial(plataforma) {
  const p = canonPlat(plataforma);
  return p === "windows10" || p === "windows11" || p === "eset";
}

function servicioCredencialesSiempre(plataforma) {
  const p = canonPlat(plataforma);
  if (p.includes("netflix") && p.includes("vip")) return true;
  if (p.startsWith("stellatv") || p.startsWith("oleada") || p.startsWith("latintv") || p.startsWith("liontv") || p.startsWith("evoutouch") || p.startsWith("icomplay") || p.startsWith("iptv")) return true;
  return ["vipnetflix", "spotify", "youtube", "viki", "deezer", "crunchyroll", "elevenreader"].includes(p); // R196u · Eleven Reader: correo + contraseña
}

function servicioUsaSelectorDispositivo(plataforma) {
  const p = canonPlat(plataforma);
  return ["netflix", "disneyp", "disneys", "hbomax", "vix", "universal", "primevideo"].includes(p);
}

function servicioRequiereCorreo(plataforma) {
  const p = canonPlat(plataforma);
  return !servicioEsSerial(p);
}

// 2026-09-17 FIX: este normalizador debe producir EXACTAMENTE el mismo
// resultado que normTxt() del bot de Telegram (index_02_utils_roles.js,
// index_03_clientes_crm.js, index_11_clientes_excel.js), porque nombre_norm
// es la clave que ambos sistemas usan para reconocer que es el mismo
// cliente. Antes esta función también quitaba la puntuación (guiones,
// apóstrofes, puntos) y el bot nunca lo hacía — un nombre como "María-José"
// o "D'Leon" normalizaba distinto en cada lado, así que una ficha creada en
// Sublichat dejaba de "reconocerse" al tocarla desde el bot (y viceversa).
function normName(v) {
  return String(v || "")
    .toLowerCase()
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function canonicalVendedor(v = "") {
  const raw = String(v || "").replace(/\s+/g, " ").trim();
  const norm = normName(raw);
  if (norm === "geissel" || norm === "geisell") return "Geisell";
  return raw;
}

function normVendedorIdentidad(v = "") {
  const norm = normName(v);
  return norm === "geissel" ? "geisell" : norm;
}

function vendedorEfectivoServicio(servicio = {}, cliente = {}) {
  const vendedor = canonicalVendedor(
    servicio?.vendedor || cliente?.vendedor ||
    (Array.isArray(cliente?.vendedores) ? cliente.vendedores[0] : "") || ""
  );
  const vendedorNormRaw = normName(servicio?.vendedor_norm || vendedor || cliente?.vendedor_norm || "");
  const vendedorNorm = vendedorNormRaw === "geissel" ? "geisell" : vendedorNormRaw;
  const vendedorTelefono = String(
    servicio?.vendedorTelefono ||
    (vendedorNorm && vendedorNorm === normVendedorIdentidad(cliente?.vendedor_norm || cliente?.vendedor || "")
      ? cliente?.vendedorTelefono
      : "") || ""
  ).trim();
  return { vendedor, vendedor_norm: vendedorNorm, vendedorTelefono };
}

function heredarVendedorServicios(servicios = [], cliente = {}) {
  return (Array.isArray(servicios) ? servicios : []).map(servicio => {
    const actual = { ...(servicio || {}) };
    const vendedor = vendedorEfectivoServicio(actual, cliente);
    if (!vendedor.vendedor_norm) return actual;
    return {
      ...actual,
      vendedor: vendedor.vendedor,
      vendedor_norm: vendedor.vendedor_norm,
      ...(vendedor.vendedorTelefono ? { vendedorTelefono: vendedor.vendedorTelefono } : {})
    };
  });
}

function resumenVendedoresCliente(servicios = [], cliente = {}) {
  const porNorm = new Map();
  (Array.isArray(servicios) ? servicios : []).forEach(servicio => {
    const vendedor = vendedorEfectivoServicio(servicio, cliente);
    if (vendedor.vendedor_norm && !porNorm.has(vendedor.vendedor_norm)) porNorm.set(vendedor.vendedor_norm, vendedor);
  });
  if (!porNorm.size) {
    const vendedor = vendedorEfectivoServicio({}, cliente);
    if (vendedor.vendedor_norm) porNorm.set(vendedor.vendedor_norm, vendedor);
  }
  const vendedores = [...porNorm.values()];
  const legacyNorm = normVendedorIdentidad(cliente?.vendedor_norm || cliente?.vendedor || "");
  const principal = vendedores.find(v => v.vendedor_norm === legacyNorm) || vendedores[0] || { vendedor: "", vendedor_norm: "", vendedorTelefono: "" };
  return {
    vendedores: vendedores.map(v => v.vendedor),
    vendedores_norm: vendedores.map(v => v.vendedor_norm),
    clienteCompartido: vendedores.length > 1,
    vendedor: principal.vendedor,
    vendedor_norm: principal.vendedor_norm,
    vendedorTelefono: principal.vendedorTelefono || (
      principal.vendedor_norm && principal.vendedor_norm === legacyNorm
        ? String(cliente?.vendedorTelefono || "").trim()
        : ""
    )
  };
}

function clienteTieneVendedor(cliente = {}, vendedor = "") {
  const buscado = normVendedorIdentidad(vendedor);
  if (!buscado) return true;
  return resumenVendedoresCliente(cliente?.servicios || [], cliente).vendedores_norm.includes(buscado);
}

function normPhone(v) {
  let digits = String(v || "").replace(/\D/g, "");
  if (digits.startsWith("00")) digits = digits.slice(2); // 00 52… = +52…
  // Honduras: +504 8777-7777 y 87777777 representan el mismo número.
  if (digits.length === 11 && digits.startsWith("504")) digits = digits.slice(3);
  return digits;
}

function safeDocId(v) {
  const x = String(v || "cliente")
    .toLowerCase()
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
  return x || "cliente";
}

// Un cliente puede comprar para sí mismo o para terceros. Cada persona que
// realmente usa las cuentas recibe una sola URL permanente, aunque sus
// plataformas y fechas de renovación sean diferentes.
function datosBeneficiario(servicio = {}, nombreTitular = "") {
  const tipoGuardado = String(servicio.beneficiarioTipo || "").trim().toLowerCase();
  const tipo = tipoGuardado === "tercero" ? "tercero" : "titular";
  const nombreTercero = String(servicio.beneficiarioNombre || servicio.beneficiario || "").trim();
  const nombre = tipo === "tercero" ? nombreTercero : String(nombreTitular || "Cliente").trim();
  const key = tipo === "tercero" ? `tercero-${safeDocId(normName(nombre) || "persona")}` : "titular";
  return { tipo, nombre: nombre || String(nombreTitular || "Cliente").trim(), key };
}

// Valida un ID recibido desde una fila ya cargada. No lo transforma: debe
// apuntar exactamente al documento de Firestore que el usuario está viendo.
function cleanExistingDocId(v) {
  const id = String(v || "").trim();
  return id && id.length <= 1500 && !id.includes("/") ? id : "";
}

function aFechaFB(f) {
  if (!f) return "";
  const s = String(f);
  if (s.includes("/")) return s;
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : s;
}

function isoNow() {
  return new Date().toISOString();
}

function parseMoney(v) {
  if (v == null || v === "") return 0;
  if (typeof v === "number") return Number.isFinite(v) ? v : 0;
  const clean = String(v).replace(/Lps\.?/gi, "").replace(/,/g, ".").replace(/[^0-9.]/g, "");
  const n = Number(clean);
  return Number.isFinite(n) ? n : 0;
}

function recordId(prefix = "id") {
  const random = randomBytes(8).toString("hex");
  return `${prefix}_${Date.now().toString(36)}_${random}`;
}

// Token público tipo bearer para /c/{token}: 128 bits de entropía criptográfica.
// Los enlaces históricos de 11 caracteres continúan funcionando; solo cambian
// los tokens que se creen a partir de esta versión.
function genToken() {
  return randomBytes(16).toString("base64url");
}

function prepararAccesosBeneficiarios({ servicios = [], registroAnterior = {}, nombreTitular = "", tokenTitularAnterior = "" } = {}) {
  const lista = Array.isArray(servicios) ? servicios : [];
  const anterior = registroAnterior && typeof registroAnterior === "object" && !Array.isArray(registroAnterior)
    ? registroAnterior : {};
  const registro = {};
  const grupos = new Map();
  lista.forEach(servicio => {
    const b = datosBeneficiario(servicio, nombreTitular);
    servicio.beneficiarioTipo = b.tipo;
    servicio.beneficiarioNombre = b.nombre;
    servicio.beneficiarioKey = b.key;
    if (!grupos.has(b.key)) grupos.set(b.key, { beneficiario: b, servicios: [] });
    grupos.get(b.key).servicios.push(servicio);
  });

  const activos = new Set(grupos.keys());
  const propietarioAnterior = new Map();
  Object.entries(anterior).forEach(([key, value]) => {
    const token = String(value?.token || "").trim();
    if (token) propietarioAnterior.set(token, key);
  });
  const usados = new Set();
  const elegirToken = (key, serviciosGrupo = []) => {
    const candidatos = [
      anterior[key]?.token,
      key === "titular" ? tokenTitularAnterior : "",
      ...serviciosGrupo.map(s => s?.token)
    ].map(x => String(x || "").trim()).filter(Boolean);
    for (const token of candidatos) {
      const propietario = propietarioAnterior.get(token);
      if (usados.has(token)) continue;
      if (propietario && propietario !== key && activos.has(propietario)) continue;
      usados.add(token);
      return token;
    }
    let token = genToken();
    while (usados.has(token)) token = genToken();
    usados.add(token);
    return token;
  };

  // Titular primero para conservar el enlace histórico del cliente siempre
  // que todavía tenga al menos un servicio propio.
  const orden = [...grupos.keys()].sort((a, b) => a === "titular" ? -1 : b === "titular" ? 1 : a.localeCompare(b));
  orden.forEach(key => {
    const grupo = grupos.get(key);
    const b = grupo.beneficiario;
    const token = elegirToken(key, grupo.servicios);
    registro[b.key] = {
      ...(anterior[b.key] || {}),
      tipo: b.tipo,
      nombre: b.nombre,
      token,
      updatedAt: isoNow()
    };
  });

  // Se conserva una raíz para compatibilidad del CRM; si el titular aún no
  // tiene servicios, su URL no se publica y por eso no expone ningún acceso.
  const tokenTitular = String(
    registro.titular?.token || tokenTitularAnterior || anterior.titular?.token || genToken()
  ).trim();
  return { registro, tokenTitular };
}

async function sincronizarEnlacesPublicos(db, { clienteId, servicios = [], registro = {} } = {}) {
  const tokensGrupo = new Set(
    Object.values(registro).map(x => String(x?.token || "").trim()).filter(Boolean)
  );
  const batch = db.batch();

  // Los tokens antiguos que no fueron elegidos como URL unificada siguen
  // resolviendo su servicio puntual, para no romper mensajes ya enviados.
  servicios.forEach((servicio, servicioIndex) => {
    const token = String(servicio?.token || "").trim();
    if (!token || tokensGrupo.has(token)) return;
    batch.set(db.collection("enlaces").doc(token), {
      tipo: "servicio",
      clienteId,
      servicioIndex,
      compraId: String(servicio?.compraId || ""),
      plataforma: servicio?.plataforma || "",
      activo: true,
      updatedAt: isoNow()
    }, { merge: true });
  });

  Object.entries(registro).forEach(([beneficiarioKey, acceso]) => {
    const token = String(acceso?.token || "").trim();
    if (!token) return;
    batch.set(db.collection("enlaces").doc(token), {
      tipo: "beneficiario",
      clienteId,
      beneficiarioKey,
      beneficiarioNombre: String(acceso?.nombre || ""),
      activo: true,
      updatedAt: isoNow()
    }, { merge: true });
  });

  await batch.commit();
}

// VERSION 20 · Regla NUEVA confirmada (11-ago-2026): en celular, estas plataformas
// se entregan SOLO con correo — el cliente inicia sesión con "código", no con clave.
// No confundir con servicioNoUsaClave/servicioNoUsaPinPerfil, que rigen lo que se
// GUARDA en el CRM (la clave real sigue guardándose como respaldo interno). Esta
// regla solo controla qué se muestra en la ficha pública /c/{token}. La ficha
// tradicional de WhatsApp/respaldo utiliza los datos guardados, excepto Apple
// TV: correo y clave quedan internos y la entrega al cliente lleva solo el PIN.
function celularSoloCodigo(plataforma) {
  const p = normPlat(plataforma).replace(/\s+/g, "");
  if (p.includes("netflix") && p.includes("vip")) return false; // Netflix VIP no entra aquí
  return (
    p.includes("disney") ||
    p.includes("hbo") || p === "max" ||
    p.includes("vix") ||
    p.includes("universal") ||
    p.includes("netflix")
  );
}

function perfilPinRaw(perfil = {}) {
  return String(
    perfil.pinPerfil ?? perfil.pin_perfil ?? perfil.perfilPin ?? perfil.pin ?? ""
  ).trim();
}

function perfilesOperativos(servicio = {}, nombreTitular = "") {
  const lista = Array.isArray(servicio.perfiles) && servicio.perfiles.length
    ? servicio.perfiles
    : [{
        perfilId: servicio.perfilId || "",
        nombre: servicio.nombrePerfil || servicio.perfil || nombreTitular || "Cliente",
        perfil: servicio.perfil || servicio.nombrePerfil || nombreTitular || "",
        correo: servicio.correo || "",
        clave: servicio.clave || servicio.password || servicio.contrasena || servicio.pin || "",
        pinPerfil: servicio.pinPerfil || servicio.pin_perfil || servicio.perfilPin || ""
      }];

  const usaDispositivo = servicioUsaSelectorDispositivo(servicio.plataforma);
  return lista.map((p, index) => {
    const dispositivoRaw = p?.dispositivo != null ? p.dispositivo : servicio.dispositivo;
    const dispositivo = usaDispositivo && ["tv", "cel"].includes(String(dispositivoRaw || ""))
      ? String(dispositivoRaw)
      : "";
    const esRokuRaw = p?.esRoku != null ? p.esRoku : servicio.esRoku;
    return {
      perfilId: String(p?.perfilId || p?.id || ""),
      inventarioId: String(p?.inventarioId || servicio.inventarioId || ""),
      nombre: String(p?.nombre || p?.nombrePerfil || p?.cliente || p?.perfil || nombreTitular || `Perfil ${index + 1}`).trim(),
      perfil: String(p?.perfil || p?.nombrePerfil || p?.nombre || "").trim(),
      correo: String(p?.correo || servicio.correo || "").trim(),
      clave: String(p?.clave ?? p?.password ?? p?.contrasena ?? servicio.clave ?? servicio.password ?? servicio.contrasena ?? "").trim(),
      pinPerfil: perfilPinRaw(p) || (index === 0 ? perfilPinRaw(servicio) : ""),
      dispositivo,
      esRoku: dispositivo === "tv" && esRokuRaw === true,
      visibilidadUrl: normalizarVisibilidadUrl(
        p?.visibilidadUrl,
        index === 0 ? (servicio.visibilidadUrl || { modo:"plataforma" }) : { modo:"plataforma" }
      )
    };
  });
}

function normalizarPerfilesServicio(servicio = {}, anterior = {}, nombreTitular = "") {
  const tieneListaNueva = Array.isArray(servicio.perfiles);
  let base;
  if (tieneListaNueva && servicio.perfiles.length) base = servicio.perfiles;
  else if (!tieneListaNueva && Array.isArray(anterior.perfiles) && anterior.perfiles.length) base = anterior.perfiles;
  else base = perfilesOperativos({ ...anterior, ...servicio }, nombreTitular);

  const prev = perfilesOperativos(anterior, nombreTitular);
  const plataforma = servicio.plataforma || anterior.plataforma || "";
  const sinCorreo = !servicioRequiereCorreo(plataforma);
  const sinClave = servicioNoUsaClave(plataforma, { ...anterior, ...servicio });
  const sinPin = servicioDescartaPin(plataforma); // R196u · VIP: PIN opcional
  const usaDispositivo = servicioUsaSelectorDispositivo(plataforma);
  // R290 · Compra de varios perfiles editada desde la APK (un solo selector para todo el servicio): si ahí se CAMBIÓ lo que
  // ve el cliente, el cambio vale para todos los perfiles. Si no se tocó, cada perfil conserva lo suyo. La web manda la
  // visibilidad de cada perfil, y esa siempre gana.
  const visServicioCambio = servicio.visibilidadUrl != null
    && JSON.stringify(normalizarVisibilidadUrl(servicio.visibilidadUrl, anterior.visibilidadUrl)) !== JSON.stringify(normalizarVisibilidadUrl(anterior.visibilidadUrl));

  return base.map((raw = {}, index) => {
    const previo = prev.find((p) => p.perfilId && p.perfilId === String(raw.perfilId || raw.id || "")) || prev[index] || {};
    const topCorreo = index === 0 && servicio.correo != null ? servicio.correo : undefined;
    const topClave = index === 0 && (servicio.clave != null || servicio.password != null || servicio.contrasena != null)
      ? (servicio.clave ?? servicio.password ?? servicio.contrasena ?? "")
      : undefined;
    const topPin = index === 0 && (servicio.pinPerfil != null || servicio.pin_perfil != null || servicio.perfilPin != null)
      ? (servicio.pinPerfil ?? servicio.pin_perfil ?? servicio.perfilPin ?? "")
      : undefined;
    const topNombre = index === 0 && servicio.perfil != null ? servicio.perfil : undefined;
    const nombre = String(topNombre ?? raw.nombre ?? raw.nombrePerfil ?? raw.cliente ?? raw.perfil ?? previo.nombre ?? nombreTitular ?? `Perfil ${index + 1}`).trim();
    const out = {
      perfilId: String(raw.perfilId || raw.id || previo.perfilId || recordId("perfil")),
      nombre,
      perfil: String(topNombre ?? raw.perfil ?? raw.nombrePerfil ?? raw.nombre ?? previo.perfil ?? nombre).trim(),
      correo: sinCorreo ? "" : String(topCorreo ?? raw.correo ?? previo.correo ?? servicio.correo ?? anterior.correo ?? "").trim(),
      clave: sinClave ? "" : String(topClave ?? raw.clave ?? raw.password ?? raw.contrasena ?? previo.clave ?? servicio.clave ?? anterior.clave ?? "").trim()
    };
    // R188 · D01/D02: el dispositivo que se ELIGE para el servicio en esta solicitud manda sobre el que traía guardado el
    // perfil principal (antes ganaba el viejo y la URL seguía mostrando el dispositivo anterior).
    const dispExplicito = index === 0 && servicio._dispositivoElegido !== false && servicio.dispositivo != null && String(servicio.dispositivo) !== "" && !tieneListaNueva;
    const dispositivoRaw = dispExplicito ? servicio.dispositivo : raw.dispositivo != null
      ? raw.dispositivo
      : (previo.dispositivo != null ? previo.dispositivo : (servicio.dispositivo != null ? servicio.dispositivo : anterior.dispositivo));
    out.dispositivo = usaDispositivo && ["tv", "cel"].includes(String(dispositivoRaw || "")) ? String(dispositivoRaw) : "";
    // accountId (= ID del documento de Bodega). Se conserva mientras el correo del perfil sea el mismo;
    // si el usuario mueve el perfil a otro correo, el enlace se recalcula al sincronizar Bodega.
    const invPrevio = String(raw.inventarioId || previo.inventarioId || "").trim();
    if (invPrevio && (!previo.correo || normCorreo(previo.correo) === normCorreo(out.correo))) out.inventarioId = invPrevio;
    const esRokuRaw = dispExplicito && servicio.esRoku != null ? servicio.esRoku : raw.esRoku != null
      ? raw.esRoku
      : (previo.esRoku != null ? previo.esRoku : (servicio.esRoku != null ? servicio.esRoku : anterior.esRoku));
    out.esRoku = out.dispositivo === "tv" && esRokuRaw === true;
    // R102 · Visibilidad de la URL: lo que se ELIGE al guardar manda.
    // Antes, si el perfil principal no traía su propia visibilidad (la APK solo manda la del servicio),
    // ganaba la vieja del perfil ("Según plataforma") y la URL seguía mostrando todo, hasta la clave.
    // Ahora el perfil principal toma: la suya propia → la del servicio que viene en esta solicitud → la anterior.
    const visPerfil = raw.visibilidadUrl != null
      ? raw.visibilidadUrl
      : (servicio.visibilidadUrl != null && (index === 0 || visServicioCambio || !prev[index]) ? servicio.visibilidadUrl : undefined);
    out.visibilidadUrl = normalizarVisibilidadUrl(
      visPerfil,
      previo.visibilidadUrl || (index === 0 ? (anterior.visibilidadUrl ?? { modo:"plataforma" }) : { modo:"plataforma" })
    );
    const pin = sinPin ? "" : String(
      topPin ?? raw.pinPerfil ?? raw.pin_perfil ?? raw.perfilPin ?? raw.pin ?? previo.pinPerfil ?? ""
    ).trim();
    if (pin) out.pinPerfil = pin;
    return out;
  });
}

function nombrePerfilRealInventario(servicio = {}, perfil = {}, nombreTitular = "", totalPerfiles = 1) {
  const pagador = String(nombreTitular || "").trim();
  const tercero = String(servicio?.beneficiarioTipo || "").trim().toLowerCase() === "tercero";
  const beneficiario = tercero ? String(servicio?.beneficiarioNombre || servicio?.beneficiario || "").trim() : "";
  const guardado = String(perfil?.nombre || perfil?.perfil || "").trim();
  if (beneficiario && (totalPerfiles === 1 || !guardado || normName(guardado) === normName(pagador))) return beneficiario;
  return guardado || beneficiario || pagador || "—";
}

async function sincronizarInventarioServicio(db, { anterior = null, nuevo = null, nombreTitular = "", clienteId = "" } = {}) {
  const plataformaAnterior = anterior?.plataforma || nuevo?.plataforma || "";
  const plataformaNueva = nuevo?.plataforma || anterior?.plataforma || "";
  const antes = anterior && servicioRequiereCorreo(plataformaAnterior) ? perfilesOperativos(anterior, nombreTitular) : [];
  const despues = nuevo && servicioRequiereCorreo(plataformaNueva) ? perfilesOperativos(nuevo, nombreTitular) : [];
  const key = (p, plataforma, servicio, total) => `${familiaInventario(plataforma)}|${normCorreo(p.correo)}|${normName(nombrePerfilRealInventario(servicio,p,nombreTitular,total))}`;
  const nuevas = new Set(despues.map((p) => key(p, plataformaNueva, nuevo, despues.length)));
  const resultados = [];

  for (const p of antes) {
    if (!nuevas.has(key(p, plataformaAnterior, anterior, antes.length))) {
      resultados.push(await ajustarInventario(db, {
        modo: "liberar", plataforma: plataformaAnterior, correo: p.correo,
        nombreCliente: nombrePerfilRealInventario(anterior,p,nombreTitular,antes.length),
        pagadoPor: nombreTitular, pin: p.pinPerfil || "",
        perfilId: p.perfilId || "", compraId: anterior?.compraId || "",
        clienteId, inventarioId: p.inventarioId || ""
      }));
    }
  }
  const enlaces = [];
  // R199e · todos los perfiles vigentes de la compra: sirven para no pisar a un perfil hermano y para quitar copias repetidas
  const perfilesCompraNuevo = despues.map(p => ({ perfilId: p.perfilId || "", nombre: nombrePerfilRealInventario(nuevo, p, nombreTitular, despues.length), pin: p.pinPerfil || "", correo: p.correo || "" }));
  for (const p of despues) {
    const r = await ajustarInventario(db, {
      modo: "ocupar", plataforma: plataformaNueva, correo: p.correo,
      nombreCliente: nombrePerfilRealInventario(nuevo,p,nombreTitular,despues.length),
      pagadoPor: nombreTitular, pin: p.pinPerfil || "",
      perfilId: p.perfilId || "", compraId: nuevo?.compraId || "",
      clienteId, inventarioId: p.inventarioId || "",
      cuentaCompleta: familiaInventario(plataformaNueva) === "hbomax" && nuevo?.tipoVenta === "cuenta_completa", // R196v
      perfilesCompra: perfilesCompraNuevo // R199e
    });
    resultados.push(r);
    if (r?.accountId && p.perfilId && r.accountId !== p.inventarioId) enlaces.push({ perfilId: p.perfilId, inventarioId: r.accountId });
  }

  const ultimo = [...resultados].reverse().find((x) => x && x.tocado) || {};
  return {
    tocado: resultados.some((x) => x?.tocado),
    perfiles: despues.length,
    ocupados: ultimo.ocupados,
    disponibles: ultimo.disponibles,
    resultados,
    enlaces,
    sobreasignadas: resultados.filter((x) => x?.sobreasignada).length,
    advertencias: resultados.filter((x) => x && !x.tocado && x.motivo).map((x) => x.motivo)
  };
}

// R196v · HBO Standard (3) / Platinum (5): el SERVIDOR valida plan, cupos y cuenta completa antes de guardar la venta.
// · Solo revisa cuentas de Bodega que la venta ocupa por primera vez o si cambió plan/modalidad (editar precio o fecha
//   de una venta vieja nunca se bloquea). · Venta sin plan («HBO Max» anterior): toma el plan SOLO si su cuenta ya lo tiene.
async function validarHboServicio(db, nuevo = null, anterior = null) {
  if (!nuevo || canonPlat(nuevo.plataforma) !== "hbomax") return;
  const completa = nuevo.tipoVenta === "cuenta_completa";
  const mismoModo = !!anterior && canonPlat(anterior.plataforma) === "hbomax" && String(anterior.planHbo || "") === String(nuevo.planHbo || "") && (anterior.tipoVenta === "cuenta_completa") === completa;
  const correosAntes = new Set((anterior ? perfilesOperativos(anterior, "") : []).map((p) => normCorreo(p.correo)));
  for (const p of perfilesOperativos(nuevo, "")) {
    if (mismoModo && correosAntes.has(normCorreo(p.correo))) continue;
    const cuenta = await buscarCuentaInventario(db, { plataforma: "hbomax", correo: p.correo, inventarioId: p.inventarioId || "" });
    if (!cuenta) continue; // cuenta fuera de Bodega: igual que hasta hoy
    const d = cuenta.data() || {};
    const motivo = hboPlanes.validarAsignacion(d, { plan: nuevo.planHbo || "", completa, compraId: nuevo.compraId || "" });
    if (motivo) throw crmUserError(motivo);
    if (!nuevo.planHbo && hboPlanes.planValido(d.planHbo)) nuevo.planHbo = hboPlanes.planValido(d.planHbo); // verificable por la cuenta
  }
}

// Guarda en la ficha el accountId (inventarioId) de cada perfil recién enlazado.
// Va por compraId + perfilId dentro de una transacción para no pisar otra edición simultánea.
async function guardarEnlacesInventario(db, clienteRef, compraId, enlaces = []) {
  if (!clienteRef || !compraId || !enlaces.length) return 0;
  const porPerfil = new Map(enlaces.map((e) => [String(e.perfilId), String(e.inventarioId)]));
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(clienteRef);
    if (!snap.exists) return 0;
    const data = snap.data() || {};
    const servicios = Array.isArray(data.servicios) ? data.servicios : [];
    let cambios = 0;
    const next = servicios.map((s) => {
      if (String(s?.compraId || "") !== String(compraId)) return s;
      const perfiles = Array.isArray(s.perfiles) ? s.perfiles : [];
      let local = false;
      const nuevos = perfiles.map((p) => {
        const id = porPerfil.get(String(p?.perfilId || ""));
        if (!id || p.inventarioId === id) return p;
        local = true; cambios++;
        return { ...p, inventarioId: id };
      });
      if (!local) return s;
      return { ...s, perfiles: nuevos, inventarioId: nuevos[0]?.inventarioId || s.inventarioId || "" };
    });
    if (cambios) tx.set(clienteRef, { servicios: next }, { merge: true });
    return cambios;
  });
}

// 2026-09-17: replica una clave nueva a todas las demás fichas que comparten
// la misma cuenta (misma familia de plataforma + mismo correo/usuario), y
// también a su registro en Bodega (colección "inventario"), para que quede
// sincronizada sin importar desde qué pantalla se cambió la clave.
async function propagarClaveCompartida(db, plan) {
  if (!plan) return { documentos: 0 };
  const familia = familiaInventario(plan.plataforma);
  const correoNorm = normCorreo(plan.correo);
  if (!familia || !correoNorm) return { documentos: 0 };
  let documentos = 0;
  try {
    const snap = await db.collection("clientes").limit(5000).get();
    let batch = db.batch();
    let ops = 0;
    for (const doc of snap.docs) {
      if (doc.id === plan.excluirClienteId) continue;
      const data = doc.data() || {};
      const servicios = Array.isArray(data.servicios) ? data.servicios : [];
      let changed = false;
      const next = servicios.map((s) => {
        if (!s || familiaInventario(s.plataforma) !== familia) return s;
        if (normCorreo(s.correo) !== correoNorm) return s;
        if (String(s.clave || "") === plan.claveNueva) return s;
        changed = true;
        const copy = { ...s, clave: plan.claveNueva, updatedAt: isoNow() };
        if (Array.isArray(copy.perfiles) && copy.perfiles.length) {
          copy.perfiles = copy.perfiles.map((p) => ({ ...(p || {}), clave: plan.claveNueva }));
        }
        return copy;
      });
      if (changed) {
        batch.set(doc.ref, { servicios: next, updatedAt: isoNow() }, { merge: true });
        documentos++; ops++;
        if (ops >= 400) { await batch.commit(); batch = db.batch(); ops = 0; }
      }
    }
    if (ops) await batch.commit();
  } catch (e) {
    // No revierte la edición ya guardada; el próximo cambio de clave vuelve a intentar la réplica.
  }
  try {
    const invSnap = await db.collection("inventario").where("correo", "==", plan.correo).get();
    if (!invSnap.empty) {
      const batch2 = db.batch();
      let tocados = 0;
      invSnap.docs.forEach((d) => {
        const acc = d.data() || {};
        if (familiaInventario(acc.plataforma) === familia && String(acc.clave || "") !== plan.claveNueva) {
          batch2.set(d.ref, { clave: plan.claveNueva, updatedAt: isoNow() }, { merge: true });
          tocados++;
        }
      });
      if (tocados) await batch2.commit();
    }
  } catch (e) {
    // idem: la edición de la ficha ya quedó guardada.
  }
  return { documentos };
}

// Ajusta los cupos de una cuenta del inventario buscándola por correo.
// modo "ocupar": suma el cliente y descuenta 1 disponible.
// modo "liberar": quita el cliente y suma 1 disponible.
//
// ⚠️ FIX: antes, "ya existe" se checaba por nombre + PIN exactos. Si el PIN
// guardado no coincidía letra por letra con el que llegaba en la renovación
// (ej: uno vacío "" y el otro "0000"), el cliente se consideraba "nuevo" y se
// duplicaba en el arreglo — cada renovación con un PIN levemente distinto
// agregaba otra copia. Ahora la identidad es SOLO por nombre; si el PIN
// cambió, se actualiza en el mismo registro en vez de crear uno nuevo.
// También se agregó el tope de capacidad, que antes no existía acá (por eso
// una cuenta de 5 cupos podía terminar con 15 "clientes").
async function buscarCuentaInventario(db, { plataforma, correo, inventarioId = "" }) {
  const familiaBuscada = familiaInventario(plataforma);
  const correoNormalizado = normCorreo(correo);
  // 1) accountId inmutable: sobrevive a cambios de correo hechos desde Web, Bot o APK.
  const id = String(inventarioId || "").trim();
  if (id && !id.includes("/")) {
    const byId = await db.collection("inventario").doc(id).get();
    if (byId.exists) {
      const d = byId.data() || {};
      if (familiaInventario(d.plataforma) === familiaBuscada && (!correoNormalizado || normCorreo(d.correo) === correoNormalizado)) return byId;
    }
  }
  // 2) Compatibilidad: plataforma + correo (fichas que todavía no tienen accountId).
  if (!correoNormalizado) return null;
  const correoOriginal = String(correo || "").trim();
  let invSnap = await db.collection("inventario").where("correo", "==", correoOriginal).get();
  if (invSnap.empty && correoNormalizado !== correoOriginal) {
    invSnap = await db.collection("inventario").where("correo", "==", correoNormalizado).get();
  }
  if (invSnap.empty) return null;
  let cuenta = invSnap.docs.find((d) => familiaInventario(d.data()?.plataforma) === familiaBuscada) || null;
  // Cuenta antigua sin plataforma: solo es segura cuando el correo devuelve un único documento.
  if (!cuenta && invSnap.docs.length === 1 && !String(invSnap.docs[0].data()?.plataforma || "").trim()) cuenta = invSnap.docs[0];
  return cuenta;
}

// Ajusta los cupos de UNA cuenta de Bodega para UN perfil.
// modo "ocupar": registra (o actualiza) el perfil en la cuenta.
// modo "liberar": retira únicamente ese perfil.
//
// Reglas (oct-2026, sincronización total):
// - La cuenta se busca primero por accountId (inventarioId) y luego por plataforma+correo.
// - Si la ficha dice que el perfil está en la cuenta, Bodega lo refleja aunque la cuenta esté llena:
//   la sobreasignación queda visible (sobreasignada:true, 0 libres) en vez de esconder al cliente.
//   Antes se devolvía "cuenta llena" sin registrarlo y la cuenta mostraba menos clientes de los reales.
// - "liberar" nunca quita a otro cliente: antes, si no encontraba el perfil, sacaba el último de la lista.
async function ajustarInventario(db, { modo, plataforma, correo, nombreCliente, pagadoPor = "", pin, perfilId = "", compraId = "", clienteId = "", inventarioId = "", cuentaCompleta = false, perfilesCompra = [] }) {
  if (!correo && !inventarioId) return { tocado: false, motivo: "sin correo" };
  try {
    const familiaBuscada = familiaInventario(plataforma);
    const cuenta = await buscarCuentaInventario(db, { plataforma, correo, inventarioId });
    if (!cuenta) return { tocado: false, motivo: `correo no está en inventario para ${familiaBuscada || "esa plataforma"}` };
    const ref = cuenta.ref;
    return await db.runTransaction(async transaction => {
      const latest = await transaction.get(ref);
      if (!latest.exists) return { tocado: false, motivo: "cuenta de inventario ya no existe" };
      const data = latest.data() || {};
      let clientes = Array.isArray(data.clientes) ? [...data.clientes] : [];
      const cap = Number(data.capacidad) || 0;
      const perfilKey = String(perfilId || "").trim();
      const compraKey = String(compraId || "").trim();
      const clienteKey = String(clienteId || "").trim();
      const pinNorm = String(pin || "").trim();
      let removido = false;

      if (modo === "ocupar") {
        const pagadorNorm = normName(pagadoPor || "");
        // R199e · misma regla que el bot: por perfilId; si no, mismo cliente/compra + NOMBRE + PIN (nunca solo PIN),
        // también cuando la fila trae un perfilId viejo/ajeno (antes se agregaba una fila nueva en cada guardado),
        // sin pisar la fila de un perfil hermano vigente de la misma compra. El pagador vale como nombre alterno.
        const perfilIdsCompra = (Array.isArray(perfilesCompra) ? perfilesCompra : []).map(p => String(p?.perfilId || "").trim()).filter(Boolean);
        let idxExiste = perfilesInv.buscarFilaDePerfil(clientes,
          { perfilId: perfilKey, compraId: compraKey, clienteId: clienteKey, nombre: nombreCliente, pin: pinNorm },
          { perfilIdsCompra, nombresAlternos: pagadorNorm ? [pagadoPor] : [] });
        // Último fallback: compraId, pero solo si identifica una única fila.
        if (idxExiste === -1 && compraKey) {
          const porCompra = clientes.map((c,i)=>({c,i})).filter(({c}) => (!perfilKey || !c?.perfilId) && String(c?.compraId || "").trim() === compraKey && (!pinNorm || String(c?.pin || "").trim() === pinNorm));
          if (porCompra.length === 1) idxExiste = porCompra[0].i;
        }
        if (idxExiste !== -1) {
          const actual = clientes[idxExiste] || {};
          const actualizado = {
            ...actual,
            nombre: nombreCliente || actual.nombre || "—",
            ...(pinNorm ? { pin: pinNorm } : {}),
            ...(perfilKey ? { perfilId: perfilKey } : {}),
            ...(compraKey ? { compraId: compraKey } : {}),
            ...(clienteKey ? { clienteId: clienteKey } : {})
          };
          if (pagadoPor && normName(pagadoPor) !== normName(nombreCliente)) actualizado.pagadoPor = String(pagadoPor).trim();
          else delete actualizado.pagadoPor;
          if (familiaBuscada === "hbomax") { if (cuentaCompleta) actualizado.cuentaCompleta = true; else delete actualizado.cuentaCompleta; } // R196v
          clientes[idxExiste] = actualizado;
        } else {
          const usados = clientes.map(c => Number(c.slot) || 0);
          let slot = 1; while (usados.includes(slot)) slot++;
          clientes.push({
            nombre: nombreCliente || "—", pin: pinNorm, slot,
            ...(perfilKey ? { perfilId: perfilKey } : {}),
            ...(compraKey ? { compraId: compraKey } : {}),
            ...(clienteKey ? { clienteId: clienteKey } : {}),
            ...(pagadoPor && normName(pagadoPor) !== normName(nombreCliente) ? { pagadoPor: String(pagadoPor).trim() } : {}),
            ...(familiaBuscada === "hbomax" && cuentaCompleta ? { cuentaCompleta: true } : {}) // R196v
          });
        }
      } else if (modo === "liberar") {
        let i = perfilKey ? clientes.findIndex(c => String(c?.perfilId || "").trim() === perfilKey) : -1;
        if (i === -1) i = clientes.findIndex(c => (!perfilKey || !c?.perfilId) && (!clienteKey || !c?.clienteId || String(c.clienteId) === clienteKey) && nombreCliente && normName(c.nombre) === normName(nombreCliente) && (!pinNorm || String(c?.pin || "").trim() === pinNorm));
        if (i === -1 && pagadoPor) i = clientes.findIndex(c => (!perfilKey || !c?.perfilId) && (!clienteKey || !c?.clienteId || String(c.clienteId) === clienteKey) && normName(c.nombre) === normName(pagadoPor) && (!pinNorm || String(c?.pin || "").trim() === pinNorm));
        if (i === -1 && compraKey) {
          const porCompra = clientes.map((c,idx)=>({c,idx})).filter(({c}) => String(c?.compraId || "").trim() === compraKey && (!pinNorm || String(c?.pin || "").trim() === pinNorm));
          if (porCompra.length === 1) i = porCompra[0].idx;
        }
        if (i !== -1) { clientes.splice(i, 1); removido = true; }
      }

      if (modo === "ocupar" && clienteKey && compraKey) { // R199e · filas repetidas de esta misma compra en esta cuenta → una por perfil
        const enCuenta = (Array.isArray(perfilesCompra) ? perfilesCompra : []).filter(p => normCorreo(p?.correo || "") === normCorreo(data.correo || data.ident || data.usuario || data.acceso || correo || ""));
        if (enCuenta.length) {
          const mapa = new Map([[perfilesInv.claveCompra(clienteKey, compraKey), enCuenta.map(p => ({ perfilId: String(p.perfilId || "").trim(), nombre: String(p.nombre || "").trim(), pin: String(p.pin || "").trim() }))]]);
          clientes = perfilesInv.colapsarPerfilesRepetidos(clientes, { perfilesPorCompra: mapa }).filas;
        }
      }
      const ocupados = clientes.length;
      const disponibles = hboPlanes.vendidaCompleta({ ...data, clientes }) ? 0 : Math.max(0, cap - ocupados); // R198j · cuenta completa de cualquier plataforma // R196v · completa = 0 para terceros
      const update = { clientes, ocupados, disponibles, accountId: ref.id, sobreasignada: cap > 0 && ocupados > cap, updatedAt: isoNow() };
      if (data.disp != null) update.disp = disponibles;
      transaction.set(ref, update, { merge: true });
      return { tocado: modo === "ocupar" || removido, accountId: ref.id, plataforma: familiaBuscada, ocupados, disponibles, capacidad: cap, sobreasignada: update.sobreasignada,
        ...(modo === "liberar" && !removido ? { motivo: "el perfil no estaba registrado en esa cuenta" } : {}) };
    });
  } catch (e) {
    return { tocado: false, motivo: e.message };
  }
}

async function findCliente(db, { clienteNorm, telefono, nombrePerfil, vendedorNorm } = {}) {
  // LEGACY ONLY. Nunca se usa para decidir dónde CREAR una ficha nueva.
  // La identidad real es el ID del documento (clienteId). Nombre, teléfono y
  // vendedor son atributos editables y por definición NO pueden ser una llave.
  //
  // Para llamadas antiguas que todavía no mandan clienteId, solo devolvemos
  // una ficha cuando la combinación disponible produce UNA ÚNICA coincidencia.
  // Si hay 0 o >1 candidatos, devolvemos null para impedir una fusión silenciosa.
  const n = clienteNorm || normName(nombrePerfil);
  const vNorm = normName(vendedorNorm || "");
  const tNorm = normPhone(telefono || "");
  if (!n) return null;

  const snap = await db.collection("clientes").where("nombre_norm", "==", n).limit(25).get();
  if (snap.empty) return null;

  let candidatos = snap.docs.slice();
  if (vNorm) candidatos = candidatos.filter(d => clienteTieneVendedor(d.data() || {}, vNorm));
  // El teléfono se usa solo como DESAMBIGUADOR cuando viene presente; nunca
  // como llave de creación. Esto permite distinguir homónimos del mismo vendedor.
  if (tNorm) candidatos = candidatos.filter(d => normPhone(d.data()?.telefono || "") === tNorm);

  return candidatos.length === 1 ? candidatos[0] : null;
}

async function findClienteExactoPorNombreTelefono(db, nombreNorm, telefonoNorm) {
  const n = normName(nombreNorm || "");
  const t = normPhone(telefonoNorm || "");
  if (!n || t.length < 8 || t.length > 15) return { doc: null, duplicados: [] }; // 8 = Honduras; más = otro país con su código
  const snap = await db.collection("clientes").where("nombre_norm", "==", n).limit(50).get();
  const matches = snap.docs.filter((item) => {
    const data = item.data() || {};
    if (String(data.consolidadoEn || "").trim()) return false;
    return normPhone(data.telefono_norm || data.telefono || "") === t;
  });
  return { doc: matches.length === 1 ? matches[0] : null, duplicados: matches };
}

const VISIBILIDAD_URL_MODOS = new Set(["plataforma", "todos", "correo_clave", "solo_correo", "solo_pin", "personalizado"]);
function normalizarVisibilidadUrl(raw, anterior = null) {
  const valor = raw != null ? raw : anterior;
  const fuente = valor && typeof valor === "object" && !Array.isArray(valor) ? valor : { modo: valor };
  const modoRaw = String(fuente?.modo || "plataforma");
  const modo = VISIBILIDAD_URL_MODOS.has(modoRaw) ? modoRaw : "plataforma";
  if (modo !== "personalizado") return { modo };
  const camposRaw = fuente.campos && typeof fuente.campos === "object" && !Array.isArray(fuente.campos)
    ? fuente.campos : fuente;
  // R290 · La APK no tiene la casilla «URL»: si no la manda, se conserva la que ya se había elegido en la web.
  const urlPrevia = raw != null && anterior?.modo === "personalizado" ? anterior?.campos?.url : undefined;
  return {
    modo,
    campos: {
      correo: camposRaw.correo === true,
      clave: camposRaw.clave === true,
      pin: camposRaw.pin === true,
      // R83 · TV digital: la URL del servidor es opcional en la ficha URL (solo se guarda si se eligió).
      ...(typeof camposRaw.url === "boolean" ? { url: camposRaw.url } : {}),
      ...(typeof camposRaw.url !== "boolean" && typeof urlPrevia === "boolean" ? { url: urlPrevia } : {})
    }
  };
}

function buildServicio(servicio = {}, fichaTexto = "", anterior = {}, nombreTitular = "") {
  // Modelo limpio del CRM:
  //   clave     = contraseña/acceso de la cuenta cuando aplique
  //   pinPerfil = PIN del perfil cuando aplique
  // Reglas principales:
  //   Netflix Premium, HBO Max, Disney Premium/Standard, Crunchyroll, Prime Video y Universal+ llevan correo + clave + PIN.
  //   Netflix VIP, Paramount+, ViX+, Spotify, YouTube, Deezer, Office 365, Stella TV, Oleada e IPTV llevan clave, pero no PIN.
  //   Canva, Gemini, ChatGPT y Duolingo son solo correo.
  //   Apple TV guarda correo, clave y PIN; el enlace entrega solo el PIN, salvo que se elija otra cosa (R290).
  const tieneClaveNueva =
    servicio.clave != null || servicio.password != null || servicio.contrasena != null || servicio.pinClave != null;
  const sinPinPerfil = servicio.sinPinPerfil === true || servicio.removePinPerfil === true || servicio.pinPerfil === null || servicioDescartaPin(servicio.plataforma); // R196u
  const sinClave = servicio.sinClave === true || servicio.removeClave === true || servicioNoUsaClave(servicio.plataforma || anterior.plataforma, { ...anterior, ...servicio });

  const clave = sinClave ? "" : (servicio.clave != null
    ? String(servicio.clave || "")
    : String(servicio.password || servicio.contrasena || servicio.pinClave || (!tieneClaveNueva ? servicio.pin || "" : "")));

  const pinPerfil = sinPinPerfil ? "" : (servicio.pinPerfil != null
    ? String(servicio.pinPerfil || "")
    : String(servicio.pin_perfil || servicio.perfilPin || servicio.pinDePerfil || servicio.pin_de_perfil || (tieneClaveNueva && servicio.pin != null ? servicio.pin || "" : "")));

  const perfiles = normalizarPerfilesServicio(servicio, anterior, nombreTitular);
  const principal = perfiles[0] || {};
  const beneficiario = datosBeneficiario({
    beneficiarioTipo: servicio.beneficiarioTipo != null ? servicio.beneficiarioTipo : anterior.beneficiarioTipo,
    beneficiarioNombre: servicio.beneficiarioNombre != null ? servicio.beneficiarioNombre : anterior.beneficiarioNombre,
    beneficiario: servicio.beneficiario != null ? servicio.beneficiario : anterior.beneficiario
  }, nombreTitular);
  const plataformaFinal = hboPlanes.planDesdePlataforma(servicio.plataforma) ? "hbomax" : (servicio.plataforma || anterior.plataforma || ""); // R196v · «hbomax_standard» se guarda como hbomax + planHbo
  const usaDispositivo = servicioUsaSelectorDispositivo(plataformaFinal);
  const dispositivoFinal = usaDispositivo && ["tv", "cel"].includes(String(principal.dispositivo || ""))
    ? String(principal.dispositivo)
    : "";
  const vendedor = vendedorEfectivoServicio(servicio, anterior);
  const fechaRenovacionFinal = aFechaFB(servicio.fechaRenovacion || anterior.fechaRenovacion || "");
  const mesesSolicitados = Number(servicio.mesesContratados);
  const mesesAnteriores = Number(anterior.mesesContratados);
  let mesesContratados = Number.isFinite(mesesSolicitados) && mesesSolicitados > 0 ? Math.round(mesesSolicitados) : 0;
  if (!mesesContratados && fechaRenovacionFinal === String(anterior.fechaRenovacion || "") && Number.isFinite(mesesAnteriores) && mesesAnteriores > 0) mesesContratados = Math.round(mesesAnteriores);
  if (!mesesContratados && fechaRenovacionFinal) {
    const partes = new Intl.DateTimeFormat("en-US", { timeZone:"America/Tegucigalpa", year:"numeric", month:"2-digit", day:"2-digit" }).formatToParts(new Date());
    const pick = t => partes.find(x => x.type === t)?.value || "";
    mesesContratados = mesesPagadosEntre(`${pick("day")}/${pick("month")}/${pick("year")}`, fechaRenovacionFinal);
  }
  mesesContratados = Math.max(1, Math.min(24, mesesContratados || 1));
  const fechaSinCambio = fechaRenovacionFinal === String(anterior.fechaRenovacion || "");
  const legacyMeses = fechaSinCambio && Number.isFinite(mesesAnteriores) && mesesAnteriores > 0;
  // Editar una compra que YA existe (creada en Telegram o en el CRM) sin cambiar su fecha
  // nunca debe quedar bloqueado por la tabla de planes: la tabla solo protege altas nuevas
  // y cambios de fecha. Así una ficha de Telegram se abre y se guarda igual en el CRM.
  const familiaTvFinal = familiaMesesTvDigital(plataformaFinal);
  const editandoSinCambioFecha = fechaSinCambio
    && !!String(anterior.fechaRenovacion || "").trim()
    && !!familiaTvFinal
    && familiaTvFinal === familiaMesesTvDigital(anterior.plataforma || "");
  try {
    mesesContratados = validarMesesTvDigital(plataformaFinal, mesesContratados, { legacy: legacyMeses });
  } catch (errorPlan) {
    // Solo se bloquea cuando el vendedor ELIGIÓ un plan que no existe. Si los
    // meses salieron de calcular fechas (fecha grande, APK/bot sin selector de
    // plan), se guarda la ficha con el plan válido más cercano.
    const planElegido = Number.isFinite(mesesSolicitados) && mesesSolicitados > 0;
    if (!editandoSinCambioFecha && planElegido) throw errorPlan;
    mesesContratados = legacyMeses
      ? Math.round(mesesAnteriores)
      : planValidoMasCercanoTvDigital(plataformaFinal, mesesContratados);
  }
  const out = {
    schemaVersion: 2,
    compraId: String(servicio.compraId || anterior.compraId || recordId("compra")),
    modalidad: perfiles.length > 1 ? "multiperfil" : "individual",
    plataforma: plataformaFinal,
    precio: parseMoney(servicio.precio || servicio.precioLps || servicio.pago || servicio.monto),
    fechaRenovacion: fechaRenovacionFinal,
    mesesContratados,
    correo: servicioRequiereCorreo(plataformaFinal) ? (principal.correo || servicio.correo || "") : "",
    clave: sinClave ? "" : (principal.clave || clave),
    perfil: principal.perfil || servicio.perfil || principal.nombre || "",
    perfiles,
    vendedor: vendedor.vendedor,
    vendedor_norm: vendedor.vendedor_norm,
    vendedorTelefono: vendedor.vendedorTelefono,
    visibilidadUrl: normalizarVisibilidadUrl(servicio.visibilidadUrl, anterior.visibilidadUrl),
    beneficiarioTipo: beneficiario.tipo,
    beneficiarioNombre: beneficiario.nombre,
    beneficiarioKey: beneficiario.key,
    // Solo las plataformas cuyo método cambia entre TV y celular conservan
    // esta selección. Netflix VIP y las cuentas con credenciales directas no
    // deben heredar por accidente la regla "TV ya vinculada".
    dispositivo: dispositivoFinal,       // "tv" | "cel" | ""
    esRoku: dispositivoFinal === "tv" && principal.esRoku === true,
    // Token de la ficha pública /c/{token}. Se genera una sola vez y se conserva
    // en renovaciones/ediciones para que el link que ya tiene el cliente no cambie.
    token: anterior.token || servicio.token || genToken(),
    updatedAt: isoNow()
  };

  // Oct-2026: la nota interna se edita aparte (accion "nota_interna"); editar la ficha la conserva.
  if (anterior.notaInterna && out.notaInterna == null) out.notaInterna = anterior.notaInterna;
  if (perfiles[0] && perfiles[0].inventarioId) out.inventarioId = perfiles[0].inventarioId;
  const familia = canonPlat(plataformaFinal);
  if (familia.startsWith("latintv") || familia.startsWith("liontv") || familia.startsWith("evoutouch") || familia.startsWith("icomplay") || familia.startsWith("iptv")) {
    out.iptvProveedor = String(servicio.iptvProveedor ?? anterior.iptvProveedor ?? (familia.startsWith("evoutouch") ? "evoutouch" : familia.startsWith("icomplay") ? "icomplay" : ""));
    if (familia.startsWith("icomplay")) out.iptvProveedor = "icomplay";
    out.iptvPantallas = familia.startsWith("evoutouch") ? Math.max(1, Math.min(3, Number(servicio.iptvPantallas ?? anterior.iptvPantallas ?? 1) || 1))
      : familia.startsWith("icomplay") ? Number((familia.match(/([12357])$/) || [])[1] || 1)
      : Math.max(1, Number(servicio.iptvPantallas ?? anterior.iptvPantallas ?? 1) || 1);
    out.iptvLista = String(servicio.iptvLista ?? anterior.iptvLista ?? "");
    out.iptvHora = String(servicio.iptvHora ?? anterior.iptvHora ?? "");
    // R58 · Max Player: app aparte con SU PROPIO usuario y contraseña (distintos a los de la lista IPTV).
    // Si quien guarda no manda el campo (bot de Telegram o versiones anteriores), se conserva lo que ya tenía la ficha.
    const mpActivo = (servicio.maxPlayer ?? anterior.maxPlayer) === true;
    out.maxPlayer = mpActivo;
    out.maxPlayerUsuario = mpActivo ? String(servicio.maxPlayerUsuario ?? anterior.maxPlayerUsuario ?? "").trim().slice(0, 120) : "";
    out.maxPlayerClave = mpActivo ? String(servicio.maxPlayerClave ?? anterior.maxPlayerClave ?? "").trim().slice(0, 120) : "";
  }
  if (familia.startsWith("oleada")) {
    out.oleadaDispositivos = Math.max(1, Number(servicio.oleadaDispositivos ?? anterior.oleadaDispositivos ?? 1) || 1);
  }
  if (familia.startsWith("stellatv")) {
    const limiteCodigo = familia.match(/^stellatv([123])$/)?.[1] || 1;
    out.stellaDispositivos = Math.max(1, Math.min(3, Number(servicio.stellaDispositivos ?? anterior.stellaDispositivos ?? limiteCodigo) || 1));
  }

  // R112: categoría y tipo de venta GUARDADOS en la compra (mismo contrato en APK, Web, Telegram y Finanzas).
  { const cls = clasificarServicio({ plataforma: plataformaFinal, categoria: servicio.categoria ?? anterior.categoria, tipoVenta: servicio.tipoVenta ?? anterior.tipoVenta });
    out.categoria = cls.categoria; out.tipoVenta = cls.tipoVenta; }
  // R188 · modalidad de acceso (Gemini/Duolingo/ChatGPT) y dispositivo de TV Digital: del SERVICIO, versionados con la ficha.
  { const mod = entrega.modalidadAcceso(plataformaFinal, { ...anterior, ...servicio });
    if (mod) out.modalidadAcceso = mod;
    if (canonPlat(plataformaFinal) === "hbomax") { const ph = hboPlanes.planDesdePlataforma(servicio.plataforma) || hboPlanes.planValido(servicio.planHbo) || hboPlanes.planValido(anterior.planHbo); if (ph) out.planHbo = ph; } // R196v · plan HBO de la venta (sin plan = venta anterior «HBO Max», se respeta)
    if (entrega.entregaPorInvitacion(plataformaFinal)) { const ei = servicio.estadoInvitacion !== undefined ? servicio.estadoInvitacion : anterior.estadoInvitacion; out.estadoInvitacion = entrega.estadoInvitacion({ estadoInvitacion: ei }); out.entregaModalidad = "invitacion"; } // R196u · AutoCAD
    if (entrega.familiaTv(plataformaFinal)) {
      const eq = servicio.equipoTv !== undefined ? servicio.equipoTv : anterior.equipoTv;
      try { out.equipoTv = entrega.validarEquipoTv(plataformaFinal, eq, servicio._baulVistas || null); } catch (e) { throw crmUserError(e.message); }
    }
    out.fichaVersion = Number(anterior.fichaVersion || 0) + 1; }
  if (sinClave) out.sinClave = true;
  if (sinPinPerfil || out.tipoVenta === "cuenta_completa") out.sinPinPerfil = true;
  else if (principal.pinPerfil || pinPerfil) out.pinPerfil = principal.pinPerfil || pinPerfil;

  if (fichaTexto) {
    out.fichaTexto = refrescarCredencialesFicha(fichaTexto, out); // R143
    out.fichaActualizadaAt = isoNow();
  }
  return out;
}

// R143 · La APK/web reenvían la ficha de texto que ya estaba guardada. Si se corrigió la clave, el correo o el
// PIN, ese texto viejo seguía diciendo "Contraseña: —". Aquí se actualizan esas líneas con lo que REALMENTE
// quedó guardado (solo fichas de 1 perfil y sin Max Player; el resto del texto no se toca).
function refrescarCredencialesFicha(texto = "", s = {}) {
  let t = String(texto || "");
  if (!t || s.maxPlayer === true || (Array.isArray(s.perfiles) && s.perfiles.length > 1)) return t;
  const p0 = (Array.isArray(s.perfiles) && s.perfiles[0]) || {};
  const linea = (etiquetas, valor) => {
    const v = String(valor || "").trim();
    if (!v || /[*\n]/.test(v)) return;
    const re = new RegExp(`^([ \\t]*\\*?[^\\p{L}\\p{N}\\n]{0,8})(${etiquetas})(\\s*:\\s*)([^*\\n]*?)([ \\t]*\\*?[ \\t]*)$`, "gimu");
    t = t.replace(re, (m, a, b, c, viejo, d) => `${a}${b}${c}${v}${d}`);
  };
  if (!s.sinClave) linea("Contraseña|Contrasena|Clave", p0.clave || s.clave);
  if (s.correo) linea("Correo", p0.correo || s.correo);
  if (s.pinPerfil) linea("Pin|PIN", p0.pinPerfil || s.pinPerfil);
  return t;
}

function limpiarServicioCRM(servicio = {}) {
  const s = { ...servicio };
  // Toda compra, incluso las fichas antiguas de un solo perfil, recibe una ID
  // permanente. servicioIndex queda únicamente como compatibilidad visual.
  if (!String(s.compraId || "").trim()) s.compraId = recordId("compra");
  s.visibilidadUrl = normalizarVisibilidadUrl(s.visibilidadUrl);
  const tieneClave = s.clave != null && String(s.clave) !== "";

  if ((s.pinPerfil == null || s.pinPerfil === "") && s.pin_perfil != null) s.pinPerfil = s.pin_perfil;
  if ((s.pinPerfil == null || s.pinPerfil === "") && s.perfilPin != null) s.pinPerfil = s.perfilPin;

  // Bases antiguas: "pin" era la clave. Versiones intermedias: "pin" pudo ser PIN de perfil.
  if (!tieneClave && s.pin != null) s.clave = String(s.pin || "");
  if (tieneClave && (s.pinPerfil == null || s.pinPerfil === "") && s.pin != null) s.pinPerfil = String(s.pin || "");

  if (servicioNoUsaClave(s.plataforma, s)) s.clave = "";
  if (servicioDescartaPin(s.plataforma)) delete s.pinPerfil; // R196u · VIP conserva su PIN opcional
  if (!servicioRequiereCorreo(s.plataforma)) s.correo = "";
  if (s.pinPerfil == null || s.pinPerfil === "") delete s.pinPerfil;
  const usaDispositivo = servicioUsaSelectorDispositivo(s.plataforma);
  if (Array.isArray(s.perfiles) && s.perfiles.length) {
    s.perfiles = s.perfiles.map((perfil, index) => {
      const p = { ...(perfil || {}) };
      p.perfilId = String(p.perfilId || p.id || recordId("perfil"));
      p.nombre = String(p.nombre || p.nombrePerfil || p.perfil || `Perfil ${index + 1}`).trim();
      p.perfil = String(p.perfil || p.nombrePerfil || p.nombre || "").trim();
      p.correo = servicioRequiereCorreo(s.plataforma) ? String(p.correo ?? s.correo ?? "").trim() : "";
      p.clave = servicioNoUsaClave(s.plataforma, s) ? "" : String(p.clave ?? p.password ?? p.contrasena ?? s.clave ?? "").trim();
      const pPin = servicioDescartaPin(s.plataforma) ? "" : perfilPinRaw(p); // R196u
      if (pPin) p.pinPerfil = pPin;
      else delete p.pinPerfil;
      p.visibilidadUrl = normalizarVisibilidadUrl(
        p.visibilidadUrl,
        index === 0 ? (s.visibilidadUrl || { modo:"plataforma" }) : { modo:"plataforma" }
      );
      if (usaDispositivo) {
        p.dispositivo = ["tv", "cel"].includes(String(p.dispositivo || ""))
          ? String(p.dispositivo)
          : (["tv", "cel"].includes(String(s.dispositivo || "")) ? String(s.dispositivo) : "");
        p.esRoku = p.dispositivo === "tv" && (p.esRoku != null ? p.esRoku === true : s.esRoku === true);
      } else {
        delete p.dispositivo;
        delete p.esRoku;
      }
      delete p.id; delete p.nombrePerfil; delete p.pin; delete p.pin_perfil; delete p.perfilPin;
      delete p.password; delete p.contrasena;
      return p;
    });
    s.modalidad = s.perfiles.length > 1 ? "multiperfil" : "individual";
    if (!s.compraId) s.compraId = recordId("compra");
    const principal = s.perfiles[0];
    s.correo = servicioRequiereCorreo(s.plataforma) ? (principal.correo || s.correo || "") : "";
    s.clave = servicioNoUsaClave(s.plataforma, s) ? "" : (principal.clave || s.clave || "");
    s.perfil = principal.perfil || principal.nombre || s.perfil || "";
    if (principal.pinPerfil) s.pinPerfil = principal.pinPerfil;
    else delete s.pinPerfil;
    if (usaDispositivo) {
      s.dispositivo = principal.dispositivo || "";
      s.esRoku = principal.dispositivo === "tv" && principal.esRoku === true;
    }
  }
  if (!usaDispositivo) {
    delete s.dispositivo;
    delete s.esRoku;
  }
  delete s.pin;
  delete s.pin_perfil;
  delete s.perfilPin;
  delete s.pinClave;
  delete s.sinClave;
  delete s.removeClave;
  delete s.sinPinPerfil;
  delete s.removePinPerfil;
  return s;
}

function aplicarNuevoServicio(servicioAnterior, nuevo) {
  const merged = { ...(servicioAnterior || {}), ...nuevo };
  if (nuevo && nuevo.sinClave) {
    merged.clave = "";
    delete merged.password;
    delete merged.contrasena;
    delete merged.pinClave;
  }
  if (nuevo && nuevo.sinPinPerfil) {
    delete merged.pinPerfil;
    delete merged.pin_perfil;
    delete merged.perfilPin;
    delete merged.pin;
  }
  delete merged.sinClave;
  delete merged.removeClave;
  delete merged.sinPinPerfil;
  delete merged.removePinPerfil;
  return limpiarServicioCRM(merged);
}

async function handlerCore(req, res) {
  res.setHeader("Cache-Control", "private, no-store, max-age=0");
  res.setHeader("X-Content-Type-Options", "nosniff");
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ ok: false, error: "Método no permitido." });
  }

  const body = req.body || {};
  const { accion, clienteId, clienteNorm, telefono, plataforma, correo } = body;
  const acc = accion || "renovar";

  try {
    const db = getApp().firestore();
    const authUser = await requireFirebaseUser(req, res);
    if (!authUser) return;

    if (!clienteId && !clienteNorm && !telefono && acc !== "ficha_upsert")
      return res.status(200).json({ error: "Falta identificar el cliente." });

    // Oct-2026 · Nota interna por cliente o por servicio (compraId). Campo SEPARADO de fichaTexto:
    // nunca entra en entregas, mensajes de cobro ni en el portal /c/ (que arma sus campos uno por uno).
    if (acc === "nota_interna") {
      const rol = String(authUser.role || "").toLowerCase();
      const usr = String(authUser.usuario || "").toLowerCase();
      const staff = ["admin", "administrador", "sublicuentas", "owner", "relojes", "finanzas", "geisell_admin", "control_admin"].includes(rol)
        || ["sublicuentas", "naara", "relojes", "libni", "geisell", "geissel"].includes(usr);
      if (!staff) return res.status(403).json({ ok: false, error: "Solo el personal autorizado puede editar notas internas." });
      const exactId = cleanExistingDocId(clienteId);
      if (!exactId) return res.status(200).json({ error: "Falta identificar exactamente al cliente." });
      const texto = String(body.texto == null ? "" : body.texto).replace(/\r\n/g, "\n").trim().slice(0, 2000);
      const compraNota = String(body.compraId || "").trim();
      const nota = { texto, actualizadoPor: String(authUser.usuario || authUser.uid || ""), actualizadoAt: isoNow() };
      const docRef = db.collection("clientes").doc(exactId);
      await db.runTransaction(async (tx) => {
        const doc = await tx.get(docRef);
        if (!doc.exists) throw crmUserError("La ficha seleccionada ya no existe. Recargue la lista.");
        if (!compraNota) { tx.set(docRef, { notaInterna: nota, updatedAt: isoNow() }, { merge: true }); return; }
        const servicios = Array.isArray(doc.data()?.servicios) ? doc.data().servicios : [];
        const idx = servicios.findIndex((s) => String(s?.compraId || "") === compraNota);
        if (idx === -1) throw crmUserError("No encontré ese servicio en el cliente.");
        const next = servicios.slice(); next[idx] = { ...next[idx], notaInterna: nota };
        tx.set(docRef, { servicios: next, updatedAt: isoNow() }, { merge: true });
      });
      await db.collection("auditoria_eventos").add({ tipo: "nota_interna_editada", clienteId: exactId, compraId: compraNota, largo: texto.length, usuario: nota.actualizadoPor, createdAt: nota.actualizadoAt });
      return res.status(200).json({ ok: true, accion: acc, clienteId: exactId, compraId: compraNota, notaInterna: nota });
    }

    // Permite recuperar/generar las URLs de clientes antiguos desde
    // Clientes → Acciones, sin obligar a editar ni volver a guardar sus datos.
    if (acc === "asegurar_enlaces") {
      const exactId = cleanExistingDocId(clienteId);
      if (!exactId) return res.status(200).json({ error: "Falta identificar exactamente al cliente." });
      const docRef = db.collection("clientes").doc(exactId);
      const enlaceResultado = await db.runTransaction(async transaction => {
        const doc = await transaction.get(docRef);
        if (!doc.exists) throw crmUserError("La ficha seleccionada ya no existe. Recargue la lista.");
        const data = doc.data() || {};
        const nombreTitular = data.nombrePerfil || data.nombre || "Cliente";
        const servicios = heredarVendedorServicios(data.servicios || [], data).map(limpiarServicioCRM);
        if (!servicios.length) throw crmUserError("Este cliente todavía no tiene servicios para publicar.");
        const accesos = prepararAccesosBeneficiarios({
          servicios,
          registroAnterior: data.accesosBeneficiarios,
          nombreTitular,
          tokenTitularAnterior: data.tokenAcceso
        });
        const serviciosLimpios = servicios.map(limpiarServicioCRM);
        transaction.set(docRef, {
          servicios: serviciosLimpios,
          ...resumenVendedoresCliente(serviciosLimpios, data),
          tokenAcceso: accesos.tokenTitular,
          accesosBeneficiarios: accesos.registro,
          updatedAt: isoNow()
        }, { merge: true });
        return { accesos, serviciosLimpios };
      });
      const { accesos, serviciosLimpios } = enlaceResultado;
      await sincronizarEnlacesPublicos(db, {
        clienteId: docRef.id,
        servicios: serviciosLimpios,
        registro: accesos.registro
      });

      const solicitado = String(body.beneficiarioKey || "").trim();
      const key = accesos.registro[solicitado]
        ? solicitado
        : (accesos.registro.titular ? "titular" : Object.keys(accesos.registro)[0]);
      const token = String(accesos.registro[key]?.token || "");
      const enlaces = Object.fromEntries(Object.entries(accesos.registro).map(([beneficiarioKey, acceso]) => [beneficiarioKey, {
        nombre: String(acceso?.nombre || ""),
        linkPublico: acceso?.token ? `/c/${acceso.token}` : ""
      }]));
      return res.status(200).json({
        ok: true,
        accion: acc,
        clienteId: docRef.id,
        beneficiarioKey: key,
        linkPublico: token ? `/c/${token}` : "",
        enlaces
      });
    }

    // NUEVO: crear o actualizar cliente + servicio desde el panel de entrega de ficha.
    if (acc === "ficha_upsert") {
      const cliente = body.cliente || {};
      const normVenta = normalizarServicioVenta(body.servicio || {}); // R112: cuenta completa = correo + clave + precio, sin PIN
      if (normVenta.error) return res.status(200).json({ ok: false, error: normVenta.error });
      const servicio = normVenta.servicio;
      const nombrePerfil = cliente.nombrePerfil || cliente.nombre || body.nombrePerfil || "";
      const tel = cliente.telefono || telefono || "";
      const vendedor = canonicalVendedor(servicio.vendedor || cliente.vendedor || body.vendedor || "");
      const vendedorTelefono = servicio.vendedorTelefono || cliente.vendedorTelefono || body.vendedorTelefono || "";
      const nNorm = cliente.nombre_norm || clienteNorm || normName(nombrePerfil);
      const tNorm = normPhone(tel);

      if (!nombrePerfil && !tel) return res.status(200).json({ error: "Ponga nombre o teléfono del cliente." });
      if (!servicio.plataforma) return res.status(200).json({ error: "Falta la plataforma de la ficha." });

      // Si la ficha se abrió desde una fila existente, actualiza exactamente
      // ese documento. El nombre queda solo como compatibilidad para fichas nuevas.
      const exactId = cleanExistingDocId(clienteId);
      if (clienteId && !exactId) return res.status(200).json({ error: "El identificador del cliente no es válido." });
      let doc = null;
      if (exactId) {
        let exactDoc = await db.collection("clientes").doc(exactId).get();
        if (!exactDoc.exists) return res.status(200).json({ error: "La ficha seleccionada ya no existe. Recargue la lista." });
        const consolidadoEn = cleanExistingDocId(exactDoc.data()?.consolidadoEn);
        if (consolidadoEn) {
          exactDoc = await db.collection("clientes").doc(consolidadoEn).get();
          if (!exactDoc.exists) return res.status(200).json({ error: "La ficha consolidada ya no existe. Recargue la lista." });
        }
        doc = exactDoc;
      } else if (nNorm && tNorm) {
        // Regla solicitada: el mismo nombre exacto y el mismo teléfono
        // hondureño (con o sin guion/+504) representan una sola ficha.
        const identidad = await findClienteExactoPorNombreTelefono(db, nNorm, tNorm);
        if (identidad.duplicados.length > 1) {
          return res.status(409).json({ error: "Ya existen varias fichas con ese mismo nombre y teléfono. Reinicie el bot para ejecutar la consolidación segura y vuelva a intentarlo." });
        }
        doc = identidad.doc;
      }
      let docRef;
      if (doc) {
        docRef = doc.ref;
      } else {
        // El ID sigue siendo aleatorio; nombre+teléfono solo evita crear una
        // segunda ficha cuando la identidad exacta ya existe.
        docRef = db.collection("clientes").doc();
      }

      // Telegram y Sublichat pueden guardar con pocos milisegundos de diferencia.
      // Por eso toda la lectura, modificación puntual y escritura de servicios[]
      // ocurre dentro de UNA transacción sobre la versión más reciente de Firebase.
      // R107: si viene el pago de la compra (Sublicuentas/Relojes), se valida aquí y se guarda DENTRO de la transacción.
      const prepPagoFicha = await prepararPago(db, body.pago, authUser, "compra");
      const fichaResultado = await db.runTransaction(async transaction => {
        const latest = await transaction.get(docRef);
        const lecturaPagoFicha = await leerPago(transaction, db, prepPagoFicha);
        if (doc && !latest.exists) throw crmUserError("La ficha seleccionada ya no existe. Recargue la lista.");
        const data = latest.exists ? (latest.data() || {}) : {};
        const created = !latest.exists;
        let servicios = heredarVendedorServicios(data.servicios || [], data).map(limpiarServicioCRM);
        const pNorm = normPlat(servicio.plataforma);
        const correoEntrada = Array.isArray(servicio.perfiles) && servicio.perfiles.length
          ? (servicio.perfiles[0]?.correo ?? servicio.correo ?? "")
          : (servicio.correo || "");
        const correoNorm = String(correoEntrada || "").trim().toLowerCase();
        const compraIdEntrada = String(servicio.compraId || "").trim();
        const tieneIndice = body.servicioIndex !== null && body.servicioIndex !== undefined && body.servicioIndex !== "";
        const tieneCorreoOriginal = body.correoOriginal !== null && body.correoOriginal !== undefined;
        const plataformaOriginal = body.plataformaOriginal || "";
        const correoOriginal = tieneCorreoOriginal ? body.correoOriginal : "";
        const compraResuelta = resolveFichaUpsertIndex(servicios, {
          compraId: compraIdEntrada,
          plataformaOriginal,
          correoOriginal
        });
        let idx = compraResuelta.idx;
        const compraIdReconciliado = compraResuelta.compraIdReconciliado;

        if (idx === -1 && tieneIndice) {
          const solicitado = Number(body.servicioIndex);
          if (!Number.isInteger(solicitado) || solicitado < 0 || solicitado >= servicios.length) {
            throw crmUserError("La ficha seleccionada cambió de posición. Recargue el cliente y vuelva a intentarlo.");
          }
          const compraActual = String(servicios[solicitado]?.compraId || "").trim();
          if (compraIdEntrada && compraActual && compraActual !== compraIdEntrada) {
            throw crmUserError("La compra seleccionada cambió en Firebase. Recargue antes de guardar.");
          }
          const plataformaEsperada = plataformaOriginal || servicios[solicitado].plataforma || "";
          const correoEsperado = tieneCorreoOriginal ? correoOriginal : (servicios[solicitado].correo || "");
          if (!servicioCoincide(servicios[solicitado], { plataforma: plataformaEsperada, correo: correoEsperado })) {
            throw crmUserError("La ficha seleccionada ya no coincide con Firebase. Recargue antes de guardar.");
          }
          idx = solicitado;
        } else if (idx === -1 && !tieneIndice && !compraIdEntrada) {
          // Compatibilidad con compras antiguas que todavía no tenían compraId.
          idx = servicios.findIndex(s =>
            normPlat(s.plataforma) === pNorm &&
            String(s.correo || "").trim().toLowerCase() === correoNorm
          );
          if (idx === -1 && !correoNorm) {
            idx = servicios.findIndex(s =>
              normPlat(s.plataforma) === pNorm && !String(s.correo || "").trim()
            );
          }
        }

        const servicioActualizado = idx >= 0;
        const nombreFinal = nombrePerfil || data.nombrePerfil || data.nombre || "—";
        const servicioAnterior = idx >= 0 ? { ...servicios[idx] } : null;
        if (String(servicio.beneficiarioTipo || "").toLowerCase() === "tercero" && !String(servicio.beneficiarioNombre || "").trim()) {
          throw crmUserError("Falta el nombre de la persona que usará este acceso.");
        }
        // Si acabamos de conciliar un ID viejo, el ID ya guardado en Firebase
        // prevalece. Así la próxima edición usa una identidad estable.
        const compraIdAutoritativo = String(servicioAnterior?.compraId || compraIdEntrada || "").trim();
        const nuevo = buildServicio({
          ...servicio,
          compraId: compraIdAutoritativo,
          vendedor: vendedor || servicioAnterior?.vendedor || data.vendedor || "",
          vendedor_norm: normName(vendedor || servicioAnterior?.vendedor_norm || data.vendedor_norm || ""),
          vendedorTelefono: vendedorTelefono || servicioAnterior?.vendedorTelefono || ""
        }, body.fichaTexto || "", servicioAnterior || {}, nombreFinal);
        await validarHboServicio(db, nuevo, servicioAnterior); // R196v
        await validarColaOffline(db, body, nuevo, servicioAnterior); // R198c · cola offline: ficha cambiada o cuenta sin cupo
        for (let i = 0; i < nuevo.perfiles.length; i++) {
          const p = nuevo.perfiles[i] || {};
          if (nuevo.tipoVenta !== "cuenta_completa" && servicioUsaSelectorDispositivo(nuevo.plataforma) && !["tv", "cel"].includes(String(p.dispositivo || ""))) /* R142: la cuenta completa no tiene perfiles ni TV/celular */ throw crmUserError(`Perfil ${i + 1}: seleccione si se instalará en TV o celular.`);
          if (!String(p.nombre || "").trim()) throw crmUserError(`Falta el nombre del perfil ${i + 1}.`);
          if (servicioRequiereCorreo(nuevo.plataforma) && !String(p.correo || "").trim()) throw crmUserError(`Falta el correo o usuario del perfil ${i + 1}.`);
          if (!servicioNoUsaClave(nuevo.plataforma, nuevo) && !entrega.claveOpcional(nuevo.plataforma) /* R196u · AutoCAD */ && !String(p.clave || "").trim()) throw crmUserError(`Falta la clave del perfil ${i + 1}.`);
          if (nuevo.tipoVenta !== "cuenta_completa" && !servicioNoUsaPinPerfil(nuevo.plataforma) && !String(p.pinPerfil || "").trim()) throw crmUserError(`Falta el PIN individual del perfil ${i + 1}.`);
        }

        if (idx >= 0) servicios[idx] = aplicarNuevoServicio(servicios[idx], nuevo);
        else {
          idx = servicios.length;
          servicios.push(aplicarNuevoServicio({}, nuevo));
        }

        const accesos = prepararAccesosBeneficiarios({
          servicios,
          registroAnterior: data.accesosBeneficiarios,
          nombreTitular: nombreFinal,
          tokenTitularAnterior: data.tokenAcceso
        });
        const serviciosLimpios = servicios.map(limpiarServicioCRM);
        const resumenVendedores = resumenVendedoresCliente(serviciosLimpios, data);
        const beneficiarioActual = datosBeneficiario(serviciosLimpios[idx], nombreFinal);
        const tokenPublico = String(accesos.registro[beneficiarioActual.key]?.token || accesos.tokenTitular || "");
        const update = {
          clienteUid: data.clienteUid || docRef.id,
          nombrePerfil: nombreFinal,
          nombre: nombreFinal,
          nombre_norm: nNorm || data.nombre_norm || normName(nombrePerfil),
          telefono: tNorm || normPhone(data.telefono_norm || data.telefono || "") || tel || data.telefono || "",
          telefono_norm: tNorm || data.telefono_norm || "",
          ...resumenVendedores,
          servicios: serviciosLimpios,
          tokenAcceso: accesos.tokenTitular,
          accesosBeneficiarios: accesos.registro,
          updatedAt: isoNow()
        };
        if (created) update.createdAt = isoNow();
        transaction.set(docRef, update, { merge: true });
        const pagoOperacion = escribirPago(transaction, db, prepPagoFicha, lecturaPagoFicha, { clienteId: docRef.id, clienteNombre: nombreFinal || nombrePerfil || "", compraId: serviciosLimpios[idx]?.compraId || "", plataforma: serviciosLimpios[idx]?.plataforma || servicio.plataforma || "", categoria: serviciosLimpios[idx]?.categoria || "", tipoVenta: serviciosLimpios[idx]?.tipoVenta || "" });
        return {
          created, idx, nombreFinal, serviciosLimpios, accesos,
          servicioActualizado, servicioAnterior, compraIdReconciliado,
          servicioGuardado: serviciosLimpios[idx], beneficiarioActual, tokenPublico, pagoOperacion
        };
      });

      const {
        created, idx, nombreFinal, serviciosLimpios, accesos,
        servicioActualizado, servicioAnterior, servicioGuardado,
        beneficiarioActual, tokenPublico, compraIdReconciliado
      } = fichaResultado;

      // Rastro forense de identidad para futuras auditorías. La creación nunca
      // fusiona por nombre/teléfono/vendedor; este evento permite reconstruir
      // quién escribió cada ficha y compra si vuelve a aparecer una anomalía.
      try {
        await db.collection("auditoria_eventos").add({
          tipo: "crm_ficha_upsert",
          clienteId: docRef.id,
          compraId: String(servicioGuardado?.compraId || ""),
          creado: !!created,
          nombre: nombreFinal || "",
          telefono: tel || "",
          vendedor: servicioGuardado?.vendedor || vendedor || "",
          vendedor_norm: servicioGuardado?.vendedor_norm || normName(vendedor || ""),
          atendidoPor: String(authUser.usuario || authUser.uid || "sublichat"),
          servicioActualizado: !!servicioActualizado,
          compraIdReconciliado: !!compraIdReconciliado,
          createdAt: isoNow()
        });
      } catch (_) {}

      // Sorteos: boleto automático por compra nueva o por renovación real (la
      // fecha del servicio se movió). Una edición que no toca fechaRenovacion
      // (ej. cambiar solo el correo) no genera boleto. eventoId es estable por
      // compra/fecha, así un reintento del mismo guardado nunca duplica boletos —
      // el candado real vive en sorteo_eventos dentro de sorteos-eventos.js.
      let sorteoResult = null;
      try {
        const compraId = String(servicioGuardado?.compraId || "");
        const fechaNueva = String(servicioGuardado?.fechaRenovacion || "");
        const fechaPrevia = String(servicioAnterior?.fechaRenovacion || "");
        const esCompraNueva = compraId && (created || !servicioActualizado);
        const esRenovacionReal = compraId && servicioActualizado && fechaNueva && fechaNueva !== fechaPrevia;
        if (esCompraNueva) {
          sorteoResult = await registrarEventoSorteosSeguro({
            tipo: "compra", clientId: docRef.id, compraId, eventoId: `compra:${compraId}`, meses: Number(servicioGuardado?.mesesContratados) || 1, // R115: boletos según meses
            clienteNombre: nombreFinal, telefono: tel, vendedor: servicioGuardado?.vendedor || vendedor, origen: "Sublichat"
          });
        } else if (esRenovacionReal) {
          sorteoResult = await registrarEventoSorteosSeguro({
            tipo: "renovacion", clientId: docRef.id, compraId, fechaEvento: fechaNueva,
            eventoId: `renov:${compraId}:${fechaNueva}`,
            meses: mesesPagadosEntre(fechaPrevia, fechaNueva),
            clienteNombre: nombreFinal, telefono: tel, vendedor: servicioGuardado?.vendedor || vendedor, origen: "Sublichat"
          });
        }
      } catch (error) {
        sorteoResult = { ok: false, creados: 0, error: String(error?.message || error || "No se generaron boletos.") };
      }

      // Evidencia exacta para la auditoría de sorteos. Antes esta ruta dejaba
      // únicamente crm_ficha_upsert; ese rastro confirma que se editó la ficha,
      // pero no cuál servicio renovó ni cuál fue su nueva fecha.
      try {
        const compraEvento = String(servicioGuardado?.compraId || "");
        const fechaAnterior = String(servicioAnterior?.fechaRenovacion || "");
        const fechaRenovacion = String(servicioGuardado?.fechaRenovacion || "");
        const esRenovacionReal = compraEvento && servicioActualizado && fechaRenovacion && fechaRenovacion !== fechaAnterior;
        if (esRenovacionReal) {
          await db.collection("historial_clientes").add({
            clientId: docRef.id,
            tipo: "servicio_renovado",
            compraId: compraEvento,
            servicioIndex: idx,
            descripcion: `Renovación confirmada: ${fechaAnterior || "-"} → ${fechaRenovacion}`,
            plataforma: String(servicioGuardado?.plataforma || ""),
            fechaAnterior,
            fechaRenovacion,
            meses: mesesPagadosEntre(fechaAnterior, fechaRenovacion),
            vendedor: String(servicioGuardado?.vendedor || vendedor || ""),
            procesadoPor: String(authUser.usuario || authUser.uid || "sublichat"),
            origen: "Sublichat",
            sorteoOk: sorteoResult?.ok !== false,
            boletosCreados: Math.max(0, Number(sorteoResult?.creados) || 0),
            createdAt: admin.firestore.FieldValue.serverTimestamp()
          });
        }
      } catch (_) {}

      // Crea una URL permanente por beneficiario y conserva, como enlaces
      // puntuales, los tokens antiguos que no fueron elegidos para la fusión.
      try {
        await sincronizarEnlacesPublicos(db, {
          clienteId: docRef.id,
          servicios: serviciosLimpios,
          registro: accesos.registro
        });
      } catch (e) {
        // El CRM queda guardado; un nuevo guardado reintentará crear los punteros.
      }

      // Cada perfil de una compra ocupa su propio cupo. El precio y la fecha,
      // en cambio, siguen guardados una sola vez en el servicio/compra.
      let invResult = null;
      try {
        invResult = await sincronizarInventarioServicio(db, {
          anterior: servicioAnterior,
          nuevo: servicioGuardado,
          nombreTitular: nombreFinal,
          clienteId: docRef.id
        });
      } catch (e) {
        invResult = { tocado: false, motivo: e.message };
      }
      try {
        if (invResult?.enlaces?.length) await guardarEnlacesInventario(db, docRef, String(servicioGuardado?.compraId || ""), invResult.enlaces);
      } catch (e) { /* se completa con el próximo guardado o con Reparar inventario */ }

      const perfilesGuardados = perfilesOperativos(servicioGuardado, nombreFinal);
      // R188 · Alta/edición de ficha Spotify: si el correo invitado ya pertenece a una familia, se asigna sola (madre, familia, espacio).
      let spotifyFamilia = null;
      if (spotifyFam.esPlataformaSpotify(servicioGuardado?.plataforma) && servicioGuardado?.correo) {
        try { spotifyFamilia = await spotifyFam.asignarServicio(db, { correo: servicioGuardado.correo, clienteId: docRef.id, compraId: String(servicioGuardado.compraId || ""), usuario: String(authUser?.usuario || "") }); } catch (_) { spotifyFamilia = null; }
      }

      // R295 · Si el vendedor no tenía número en el registro, el que se escribió en la ficha queda como SU número
      // (sale solo en Web, APK y Bot al elegirlo). Un número distinto al registrado se respeta solo en esta ficha.
      let vendedoresPublico = null;
      try {
        vendedoresPublico = await registrarTelefonoVendedorFicha(db, {
          vendedor: servicioGuardado?.vendedor || vendedor,
          telefono: servicioGuardado?.vendedorTelefono || vendedorTelefono,
          usuario: String(authUser.usuario || authUser.uid || ""),
          puedeCrear: esUsuarioLibro(authUser)
        });
      } catch (_) {}

      return res.status(200).json({
        ok: true,
        accion: acc,
        guardadoEnFirebase: true,
        ...(vendedoresPublico ? { vendedores: vendedoresPublico } : {}),
        ...(spotifyFamilia ? { spotifyFamilia } : {}),
        ...(fichaResultado.pagoOperacion ? { pagoOperacion: fichaResultado.pagoOperacion } : {}),
        schemaVersion: Number(servicioGuardado?.schemaVersion) || 2,
        compraId: String(servicioGuardado?.compraId || servicio.compraId || ""),
        created,
        clienteId: docRef.id,
        totalServicios: serviciosLimpios.length,
        totalPerfiles: perfilesGuardados.length,
        perfilesGuardados: perfilesGuardados.map((p) => ({
          perfilId: p.perfilId,
          nombre: p.nombre,
          correo: p.correo,
          tieneClave: !!p.clave,
          tienePin: !!p.pinPerfil
        })),
        servicioActualizado,
        compraIdReconciliado,
        servicioIndex: idx,
        inventario: invResult,
        beneficiarioTipo: beneficiarioActual.tipo,
        beneficiarioNombre: beneficiarioActual.nombre,
        token: tokenPublico,
        linkPublico: tokenPublico ? `/c/${tokenPublico}` : "",
        sorteos: sorteoResult
      });
    }

    if (acc === "renovar_lote") return await renovarLote(db, authUser, body, res); // R186

    const query = db.collection("clientes");
    let snap;
    const exactId = cleanExistingDocId(clienteId);
    if (clienteId && !exactId) return res.status(200).json({ error: "El identificador del cliente no es válido." });
    if (exactId) {
      const exactDoc = await query.doc(exactId).get();
      if (!exactDoc.exists) return res.status(200).json({ error: "La ficha seleccionada ya no existe. Recargue la lista." });
      snap = { empty: false, docs: [exactDoc] };
    } else {
      // 🚨 FIX URGENTE (ago-2026): mismo problema que en ficha_upsert/findCliente
      // (ver comentario arriba) pero acá, aunque el nombre SÍ encontraba
      // resultado, nunca se filtraba por vendedor — se quedaba con cualquier
      // ficha homónima de OTRO vendedor y de ahí seguía a la desambiguación
      // por servicio, que tampoco mira el vendedor. Si el llamado trae
      // vendedor, ahora se descartan de entrada las coincidencias que no son
      // de ese mismo vendedor.
      const vendedorNormBody = normName(body.vendedor || "");
      const filtrarPorVendedor = (s) => {
        if (!s || s.empty || !vendedorNormBody) return s;
        const propios = s.docs.filter(d => clienteTieneVendedor(d.data() || {}, vendedorNormBody));
        return { empty: propios.length === 0, docs: propios };
      };
      if (clienteNorm) snap = filtrarPorVendedor(await query.where("nombre_norm", "==", clienteNorm).limit(5).get());
      if ((!snap || snap.empty) && telefono) snap = filtrarPorVendedor(await query.where("telefono", "==", telefono).limit(5).get());
      if (!snap || snap.empty) {
        // Si el llamado trae vendedor, se usa para no toparse con el cliente
        // homónimo de otro vendedor (ver findCliente).
        const doc = await findCliente(db, { clienteNorm, telefono, vendedorNorm: vendedorNormBody });
        if (doc) snap = { empty: false, docs: [doc] };
      }
    }
    if (!snap || snap.empty)
      return res.status(200).json({ error: "No encontré ese cliente en la base." });

    // ⚠️ FIX: si hay dos fichas distintas con el mismo nombre_norm (una
    // colisión — el mismo cliente quedó duplicado en dos documentos), antes
    // se tomaba SIEMPRE la primera que devolviera Firestore, sin fijarse si
    // esa era la ficha que realmente tenía el servicio que se quería renovar.
    // Eso hacía que "renovar" pareciera no hacer nada: el cambio se guardaba
    // en la ficha duplicada equivocada, no en la que el usuario veía en
    // pantalla. Ahora, si hay más de una coincidencia, se elige la que sí
    // tiene el servicio pedido (por plataforma o índice).
    let elegido = snap.docs[0];
    if (snap.docs.length > 1) {
      const conServicio = snap.docs.find(d => {
        const servs = Array.isArray(d.data().servicios) ? d.data().servicios : [];
        return resolveServicioIndex(servs, {
          servicioIndex: body.servicioIndex,
          plataforma,
          correo,
          compraId: body.compraId || body.servicio?.compraId
        }) !== -1;
      });
      if (conServicio) elegido = conServicio;
    }

    const docRef = elegido.ref;
    const noRenovoAuditRef = acc === "no_renovo" ? db.collection("auditoria_eventos").doc() : null;
    const prepPagoRenov = acc === "renovar" ? await prepararPago(db, body.pago, authUser, "renovacion") : null; // R107
    const mutation = await db.runTransaction(async transaction => {
      const latest = await transaction.get(docRef);
      const lecturaPagoRenov = await leerPago(transaction, db, prepPagoRenov);
      if (!latest.exists) throw crmUserError("La ficha seleccionada ya no existe. Recargue la lista.");
      // R186 · Reintento del mismo cobro (APK/Web/bot): el pago ya existe → NO se vuelve a mover la fecha.
      if (acc === "renovar" && lecturaPagoRenov?.yaExiste && !lecturaPagoRenov.socio) return { duplicadoPago: true };
      const data = latest.data() || {};
      let servicios = heredarVendedorServicios(data.servicios || [], data).map(limpiarServicioCRM);
      const nombreTitular = data.nombrePerfil || data.nombre || "";
      const compraIdBody = String(body.compraId || body.servicio?.compraId || "").trim();
      let fechaAnterior = null, fechaNueva = null, touchedIndex = null, touchedCompraId = "";
      let inventarioPlan = null, perfilEliminado = "";
      let eliminarClienteCompleto = false; // 2026-09-17: ya no se borra la ficha del cliente nunca (ver acción "no_renovo").
      let claveCompartidaPlan = null; // 2026-09-17: si cambia la clave de una cuenta compartida, se replica en las demás fichas (ver "editar" y propagarClaveCompartida()).

      if (acc === "renovar") {
        const { dias, fechaActual, fechaExacta, servicioIndex } = body;
        if (!plataforma && servicioIndex == null && !compraIdBody) throw crmUserError("Faltan datos (plataforma o fecha).");
        if (!dias && !fechaExacta && !(body.duracion && typeof body.duracion === "object")) throw crmUserError("Faltan datos (plataforma o fecha).");
        // R104 · Ajuste administrativo (garantía, cortesía, corrección): mueve la fecha SIN crear ingreso,
        // pero exige motivo y queda auditado. Nunca se registra un ingreso ficticio de L0.
        const ajusteAdministrativo = body.ajusteAdministrativo === true;
        const motivoAjuste = String(body.motivoAjuste || body.motivo || "").trim().slice(0, 200);
        if (ajusteAdministrativo && motivoAjuste.length < 4) throw crmUserError("El ajuste de fecha sin pago necesita un motivo.");
        const idx = resolveServicioIndex(servicios, { servicioIndex, plataforma, correo, compraId: compraIdBody });
        if (idx === -1) throw crmUserError("No encontré esa plataforma en el cliente.");
        const s = servicios[idx];
        // R198c · cola offline: si la fecha del servidor ya no es la que vio el teléfono, NO se renueva (evita doble renovación).
        revisarFechaCola(body, s, plataforma);
        fechaAnterior = s.fechaRenovacion || fechaActual || null;
        // Oct-2026: "duracion" = {unidad:"dias"|"meses", cantidad, base:"auto"|"vencimiento"|"hoy"}.
        // Clientes viejos siguen mandando dias/fechaExacta y conservan su comportamiento.
        // R186 · La APK instalada calcula la fecha en el teléfono (meses calendario y "desde hoy" si ya venció) y la manda
        // como fechaExacta junto con duracionElegida. Si viene la duración elegida, manda el SERVIDOR con el motor único:
        // así la regla (desde el vencimiento · 1 mes = 30 días · 2+ meses calendario) aplica sin esperar una APK nueva.
        const de = body.duracionElegida && typeof body.duracionElegida === "object" ? body.duracionElegida : null;
        const desdeDuracionApk = !!(de && ["dias", "meses"].includes(String(de.unidad || "")) && Number(de.cantidad) > 0);
        const duracionPedida = body.duracion && typeof body.duracion === "object" ? body.duracion
          : (desdeDuracionApk ? { unidad: String(de.unidad), cantidad: Number(de.cantidad), base: String(de.base || "") === "hoy" ? "hoy" : "auto" } : null);
        const usarFechaExacta = !!fechaExacta && !desdeDuracionApk;
        const calculo = !usarFechaExacta && duracionPedida ? calcularRenovacionPorDuracion(aFechaFB(s.fechaRenovacion || fechaActual || ""), duracionPedida, s.diaAncla) : null;
        const nuevaFecha = usarFechaExacta ? aFechaFB(fechaExacta) : (calculo ? calculo.fechaNueva : sumarDias(s.fechaRenovacion || fechaActual, parseInt(dias, 10)));
        if (!parseFechaDMY(nuevaFecha)) throw crmUserError("La fecha de renovación no es válida.");
        const elegida = calculo || (body.duracionElegida && typeof body.duracionElegida === "object" ? body.duracionElegida : null);
        fechaNueva = nuevaFecha;
        touchedIndex = idx;
        touchedCompraId = String(s.compraId || compraIdBody || "");
        servicios[idx] = {
          ...s,
          fechaRenovacion: nuevaFecha,
          diaAncla: calculo ? calculo.diaAncla : (parseFechaDMY(nuevaFecha) ? parseFechaDMY(nuevaFecha).getDate() : (s.diaAncla ?? null)), // R186
          mesesContratados: mesesRenovacionSeguro(s.plataforma || plataforma || "", body.meses ?? body.mesesContratados, fechaAnterior || aFechaFB(fechaActual || ""), nuevaFecha),
          ultimaRenovacionProcesadaPor: String(authUser.usuario || authUser.uid || "sublichat"),
          ultimaRenovacionProcesadaAt: isoNow(),
          // Auditoría: duración elegida + fecha calculada (y desde qué fecha se contó).
          ultimaRenovacion: {
            duracion: elegida ? { unidad: String(elegida.unidad || "").slice(0, 10), cantidad: Number(elegida.cantidad) || 0, base: String(elegida.base || "auto").slice(0, 12) } : (fechaExacta ? { unidad: "fecha_exacta" } : { unidad: "dias", cantidad: parseInt(dias, 10) || 0, base: "vencimiento" }),
            fechaBase: calculo ? calculo.fechaBase : String(fechaAnterior || ""),
            fechaAnterior: String(fechaAnterior || ""), fechaNueva: nuevaFecha,
            por: String(authUser.usuario || authUser.uid || "sublichat"), at: isoNow(), origen: String(body.origen || "").slice(0, 20)
          },
          ...(ajusteAdministrativo ? { ultimoAjusteAdministrativo: { motivo: motivoAjuste, fechaAnterior: fechaAnterior || "", fechaNueva: nuevaFecha, por: String(authUser.usuario || authUser.uid || "sublichat"), at: isoNow(), origen: String(body.origen || "apk").slice(0, 20) } } : {}),
          updatedAt: isoNow()
        };

      } else if (acc === "eliminar") {
        const { servicioIndex } = body;
        if (!plataforma && servicioIndex == null && !compraIdBody) throw crmUserError("Falta la plataforma a eliminar.");
        const idx = resolveServicioIndex(servicios, { servicioIndex, plataforma, correo, compraId: compraIdBody });
        if (idx === -1) throw crmUserError("No encontré esa plataforma en el cliente.");
        const anterior = servicios[idx];
        touchedIndex = idx;
        touchedCompraId = String(anterior.compraId || compraIdBody || "");
        servicios.splice(idx, 1);
        inventarioPlan = { anterior, nuevo: null, nombreTitular };

      } else if (acc === "no_renovo") {
        // 2026-09-17 FIX: botón "❌ No renovó" en Clientes. Antes, si esa era
        // la única plataforma del cliente, esta acción BORRABA el documento
        // completo (transaction.delete) — perdiendo antigüedad, historial y
        // boletos de sorteos, obligando a recrear al cliente desde cero.
        // Ahora nunca se borra la ficha: solo se da de baja la plataforma
        // (igual que "eliminar") y se libera su cupo en Bodega. Si era su
        // último servicio, el cliente queda con servicios: [] pero su ficha,
        // antigüedad e historial permanecen intactos.
        const { servicioIndex } = body;
        if (!plataforma && servicioIndex == null && !compraIdBody) throw crmUserError("Falta la plataforma que no renovó.");
        const idx = resolveServicioIndex(servicios, { servicioIndex, plataforma, correo, compraId: compraIdBody });
        if (idx === -1) throw crmUserError("No encontré esa plataforma en el cliente.");
        const anterior = servicios[idx];
        touchedIndex = idx;
        touchedCompraId = String(anterior.compraId || compraIdBody || "");
        servicios.splice(idx, 1);
        inventarioPlan = { anterior, nuevo: null, nombreTitular };

      } else if (acc === "eliminar_perfil") {
        const { servicioIndex, perfilIndex, perfilId } = body;
        const idx = resolveServicioIndex(servicios, { servicioIndex, plataforma, compraId: compraIdBody });
        if (idx === -1) throw crmUserError("No encontré esa compra en el cliente.");
        const anterior = servicios[idx];
        const perfiles = perfilesOperativos(anterior, nombreTitular);
        let pidx = Number.isInteger(Number(perfilIndex)) ? Number(perfilIndex) : -1;
        if (perfilId) pidx = perfiles.findIndex((p) => String(p.perfilId || "") === String(perfilId));
        if (pidx < 0 || pidx >= perfiles.length) throw crmUserError("No encontré ese perfil en la compra.");
        const eliminado = perfiles[pidx];
        const restantes = perfiles.filter((_, i) => i !== pidx);
        touchedIndex = idx;
        touchedCompraId = String(anterior.compraId || compraIdBody || "");
        perfilEliminado = eliminado.nombre || eliminado.perfil || "Perfil";
        if (!restantes.length) {
          servicios.splice(idx, 1);
          inventarioPlan = { anterior, nuevo: null, nombreTitular };
        } else {
          const actualizado = buildServicio({
            ...anterior, perfiles: restantes,
            correo: restantes[0].correo, clave: restantes[0].clave,
            pinPerfil: restantes[0].pinPerfil, perfil: restantes[0].perfil
          }, anterior.fichaTexto || "", anterior, nombreTitular);
          servicios[idx] = aplicarNuevoServicio(anterior, actualizado);
          inventarioPlan = { anterior, nuevo: servicios[idx], nombreTitular };
        }

      } else if (acc === "agregar") {
        const { servicio } = body;
        if (!servicio || !servicio.plataforma) throw crmUserError("Faltan datos del servicio nuevo.");
        const nuevo = buildServicio({
          ...servicio,
          vendedor: servicio.vendedor || body.vendedor || data.vendedor || "",
          vendedor_norm: servicio.vendedor_norm || normName(servicio.vendedor || body.vendedor || data.vendedor_norm || data.vendedor || ""),
          vendedorTelefono: servicio.vendedorTelefono || (
            normName(servicio.vendedor || body.vendedor || data.vendedor || "") === normName(data.vendedor_norm || data.vendedor || "")
              ? data.vendedorTelefono || ""
              : ""
          )
        }, "", {}, nombreTitular);
        await validarHboServicio(db, nuevo, null); // R196v
        for (let i = 0; i < nuevo.perfiles.length; i++) {
          const p = nuevo.perfiles[i] || {};
          if (nuevo.tipoVenta !== "cuenta_completa" && servicioUsaSelectorDispositivo(nuevo.plataforma) && !["tv", "cel"].includes(String(p.dispositivo || ""))) /* R142: la cuenta completa no tiene perfiles ni TV/celular */ throw crmUserError(`Perfil ${i + 1}: seleccione si se instalará en TV o celular.`);
          if (!p.nombre || (servicioRequiereCorreo(nuevo.plataforma) && !p.correo)) throw crmUserError(`Complete los datos requeridos del perfil ${i + 1}.`);
          if (!servicioNoUsaClave(nuevo.plataforma, nuevo) && !entrega.claveOpcional(nuevo.plataforma) /* R196u · AutoCAD */ && !p.clave) throw crmUserError(`Falta la clave del perfil ${i + 1}.`);
          if (nuevo.tipoVenta !== "cuenta_completa" && !servicioNoUsaPinPerfil(nuevo.plataforma) && !p.pinPerfil) throw crmUserError(`Falta el PIN individual del perfil ${i + 1}.`); // R142
        }
        touchedIndex = servicios.length;
        touchedCompraId = String(nuevo.compraId || "");
        servicios.push(nuevo);
        inventarioPlan = { anterior: null, nuevo, nombreTitular };

      } else if (acc === "editar") {
        const { plataformaOriginal, correoOriginal, servicio, servicioIndex } = body;
        const buscar = plataformaOriginal || plataforma;
        if (!buscar && servicioIndex == null && !compraIdBody) throw crmUserError("Faltan datos para editar.");
        if (!servicio) throw crmUserError("Faltan datos para editar.");
        const idx = resolveServicioIndex(servicios, {
          servicioIndex,
          plataforma: buscar,
          correo: correoOriginal || correo,
          compraId: compraIdBody
        });
        if (idx === -1) throw crmUserError("No encontré ese servicio.");
        const anterior = servicios[idx];
        const nuevo = buildServicio({
          plataforma: servicio.plataforma || anterior.plataforma,
          precio: servicio.precio != null ? servicio.precio : anterior.precio,
          fechaRenovacion: servicio.fechaRenovacion ? servicio.fechaRenovacion : anterior.fechaRenovacion,
          correo: servicio.correo != null ? servicio.correo : (anterior.correo || ""),
          clave: servicio.clave != null ? servicio.clave : (anterior.clave || anterior.pin || ""),
          pinPerfil: servicio.pinPerfil != null ? servicio.pinPerfil : (anterior.pinPerfil || anterior.pin_perfil || anterior.perfilPin || ""),
          perfil: servicio.perfil != null ? servicio.perfil : (anterior.perfil || nombreTitular),
          perfiles: Array.isArray(servicio.perfiles) ? servicio.perfiles : undefined,
          compraId: servicio.compraId || anterior.compraId || "",
          beneficiarioTipo: servicio.beneficiarioTipo != null ? servicio.beneficiarioTipo : anterior.beneficiarioTipo,
          beneficiarioNombre: servicio.beneficiarioNombre != null ? servicio.beneficiarioNombre : anterior.beneficiarioNombre,
          dispositivo: servicio.dispositivo != null ? servicio.dispositivo : anterior.dispositivo,
          esRoku: servicio.esRoku != null ? servicio.esRoku : anterior.esRoku,
          _dispositivoElegido: servicio.dispositivo != null, // R188
          modalidadAcceso: servicio.modalidadAcceso != null ? servicio.modalidadAcceso : anterior.modalidadAcceso,
          estadoInvitacion: servicio.estadoInvitacion != null ? servicio.estadoInvitacion : anterior.estadoInvitacion, // R196u
          planHbo: servicio.planHbo != null ? servicio.planHbo : anterior.planHbo, // R196v
          equipoTv: servicio.equipoTv !== undefined ? servicio.equipoTv : anterior.equipoTv,
          _baulVistas: servicio._baulVistas,
          visibilidadUrl: servicio.visibilidadUrl != null ? servicio.visibilidadUrl : anterior.visibilidadUrl,
          vendedor: servicio.vendedor != null ? servicio.vendedor : anterior.vendedor,
          vendedor_norm: servicio.vendedor_norm != null ? servicio.vendedor_norm : anterior.vendedor_norm,
          vendedorTelefono: servicio.vendedorTelefono != null ? servicio.vendedorTelefono : anterior.vendedorTelefono
        }, servicio.fichaTexto || anterior.fichaTexto || "", anterior, nombreTitular);
        await validarHboServicio(db, nuevo, anterior); // R196v
        for (let i = 0; i < nuevo.perfiles.length; i++) {
          const p = nuevo.perfiles[i] || {};
          if (nuevo.tipoVenta !== "cuenta_completa" && servicioUsaSelectorDispositivo(nuevo.plataforma) && !["tv", "cel"].includes(String(p.dispositivo || ""))) /* R142: la cuenta completa no tiene perfiles ni TV/celular */ throw crmUserError(`Perfil ${i + 1}: seleccione si se instalará en TV o celular.`);
          if (!String(p.nombre || "").trim()) throw crmUserError(`Falta el nombre del perfil ${i + 1}.`);
          if (servicioRequiereCorreo(nuevo.plataforma) && !String(p.correo || "").trim()) throw crmUserError(`Falta el correo o usuario del perfil ${i + 1}.`);
          if (!servicioNoUsaClave(nuevo.plataforma, nuevo) && !entrega.claveOpcional(nuevo.plataforma) /* R196u · AutoCAD */ && !String(p.clave || "").trim()) throw crmUserError(`Falta la clave del perfil ${i + 1}.`);
          if (nuevo.tipoVenta !== "cuenta_completa" && !servicioNoUsaPinPerfil(nuevo.plataforma) && !String(p.pinPerfil || "").trim()) throw crmUserError(`Falta el PIN individual del perfil ${i + 1}.`);
        }
        // 2026-09-17 FIX: "cuando actualizo la clave de una cuenta, se debe
        // actualizar en todas las fichas de los clientes en automático" — esto
        // ya existía SOLO al editar la cuenta desde Bodega (api/inventario.js);
        // editando la clave aquí, desde la ficha del cliente, nunca se
        // replicaba a nadie más. Si la plataforma+correo no cambiaron (sigue
        // siendo la misma cuenta compartida) pero la clave sí, se arma el plan
        // para replicarla después de guardar (ver propagarClaveCompartida()).
        {
          const correoNormAnterior = normCorreo(anterior.correo);
          const correoNormNuevo = normCorreo(nuevo.correo);
          const claveAnteriorVal = String(anterior.clave || anterior.pin || "");
          const claveNuevaVal = String(nuevo.clave || "");
          if (correoNormAnterior && correoNormAnterior === correoNormNuevo && claveAnteriorVal !== claveNuevaVal) {
            claveCompartidaPlan = {
              plataforma: nuevo.plataforma || anterior.plataforma || "",
              correo: nuevo.correo || anterior.correo || "",
              claveNueva: claveNuevaVal,
              excluirClienteId: docRef.id
            };
          }
        }
        servicios[idx] = aplicarNuevoServicio(anterior, nuevo);
        touchedIndex = idx;
        touchedCompraId = String(servicios[idx].compraId || compraIdBody || "");
        inventarioPlan = { anterior, nuevo: servicios[idx], nombreTitular };
      } else {
        throw crmUserError("Acción no reconocida.");
      }

      const accesos = prepararAccesosBeneficiarios({
        servicios,
        registroAnterior: data.accesosBeneficiarios,
        nombreTitular,
        tokenTitularAnterior: data.tokenAcceso
      });
      const serviciosLimpios = servicios.map(limpiarServicioCRM);
      if (noRenovoAuditRef && inventarioPlan?.anterior) {
        const servicioArchivado = limpiarServicioCRM(inventarioPlan.anterior);
        transaction.set(noRenovoAuditRef, {
          tipo: "cliente_no_renovo", clienteId: docRef.id,
          cliente: String(data.nombrePerfil || data.nombre || nombreTitular || ""),
          telefono: String(data.telefono || data.whatsapp || ""),
          vendedor: String(servicioArchivado.vendedor || data.vendedor || ""),
          vendedorTelefono: String(servicioArchivado.vendedorTelefono || data.vendedorTelefono || ""),
          plataforma: String(servicioArchivado.plataforma || plataforma || ""),
          correo: String(servicioArchivado.correo || correo || ""),
          compraId: String(servicioArchivado.compraId || touchedCompraId || ""),
          precio: Number(servicioArchivado.precio || 0),
          fechaRenovacion: String(servicioArchivado.fechaRenovacion || ""),
          perfiles: Array.isArray(servicioArchivado.perfiles) ? servicioArchivado.perfiles : [],
          servicio: servicioArchivado, clienteEliminado: false,
          totalServiciosRestantes: serviciosLimpios.length,
          usuario: String(authUser.usuario || authUser.uid || "sublichat"), rol: String(authUser.role || ""),
          createdAt: admin.firestore.FieldValue.serverTimestamp()
        });
      }
      // La ficha del cliente nunca se borra (ver nota 2026-09-17 en "no_renovo"),
      // incluso si se queda sin servicios activos: se conserva su antigüedad,
      // historial y boletos de sorteos.
      transaction.set(docRef, {
        servicios: serviciosLimpios,
        ...resumenVendedoresCliente(serviciosLimpios, data),
        tokenAcceso: accesos.tokenTitular,
        accesosBeneficiarios: accesos.registro,
        updatedAt: isoNow()
      }, { merge: true });
      const pagoOperacion = acc === "renovar" ? escribirPago(transaction, db, prepPagoRenov, lecturaPagoRenov, { clienteId: docRef.id, clienteNombre: String(data.nombrePerfil || data.nombre || nombreTitular || ""), compraId: touchedCompraId || "", plataforma: String(serviciosLimpios[touchedIndex]?.plataforma || ""), fechaAnterior: fechaAnterior || "", fechaNueva: fechaNueva || "" }) : null;
      return {
        pagoOperacion,
        serviciosLimpios, accesos, nombreTitular, inventarioPlan, perfilEliminado,
        fechaAnterior, fechaNueva, touchedIndex, touchedCompraId, eliminarClienteCompleto, claveCompartidaPlan,
        clienteMeta: {
          nombre: String(data.nombrePerfil || data.nombre || nombreTitular || ""),
          telefono: String(data.telefono || data.whatsapp || ""),
          vendedor: String(inventarioPlan?.anterior?.vendedor || data.vendedor || ""),
          vendedorTelefono: String(inventarioPlan?.anterior?.vendedorTelefono || data.vendedorTelefono || "")
        },
        servicioNoRenovado: acc === "no_renovo" && inventarioPlan?.anterior
          ? limpiarServicioCRM(inventarioPlan.anterior)
          : null
      };
    });

    if (mutation?.duplicadoPago) {
      const actual = (await docRef.get()).data() || {};
      const servs = Array.isArray(actual.servicios) ? actual.servicios : [];
      const cid = String(body.compraId || body.servicio?.compraId || "");
      const sv = (cid && servs.find((x) => String(x?.compraId || "") === cid)) || servs[resolveServicioIndex(servs, { servicioIndex: body.servicioIndex, plataforma, correo, compraId: cid })] || {};
      return res.status(200).json({ ok: true, verified: true, duplicado: true, accion: acc, clienteId: docRef.id, compraId: String(sv.compraId || cid), fechaNueva: String(sv.fechaRenovacion || ""), fechaAnterior: String(sv.ultimaRenovacion?.fechaAnterior || ""), mensaje: "Ese cobro ya estaba registrado: no se renovó otra vez." });
    }
    let invResult = null;
    if (acc === "renovar" && body.ajusteAdministrativo === true) {
      try {
        await db.collection("auditoria_eventos").add({ tipo: "renovacion_ajuste_sin_pago", clienteId: docRef.id, compraId: String(body.compraId || ""), plataforma: String(plataforma || ""), motivo: String(body.motivoAjuste || body.motivo || "").trim().slice(0, 200), registradoPor: String(authUser.usuario || authUser.uid || "sublichat"), origen: String(body.origen || "apk").slice(0, 20), createdAt: isoNow() });
      } catch (e) { console.error("auditoria ajuste renovacion", e?.message || e); }
    }
    if (mutation.inventarioPlan) {
      try { invResult = await sincronizarInventarioServicio(db, { ...mutation.inventarioPlan, clienteId: docRef.id }); }
      catch (e) { invResult = { tocado: false, motivo: e.message }; }
      try {
        const compraEnlace = String(mutation.inventarioPlan?.nuevo?.compraId || "");
        if (invResult?.enlaces?.length) await guardarEnlacesInventario(db, docRef, compraEnlace, invResult.enlaces);
      } catch (e) { /* el enlace se completa en el próximo guardado o con Reparar inventario */ }
    }
    if (mutation.claveCompartidaPlan) {
      try { await propagarClaveCompartida(db, mutation.claveCompartidaPlan); }
      catch (e) { /* la edición de esta ficha ya quedó guardada; no se revierte por esto */ }
    }
    if (mutation.perfilEliminado) invResult = { ...(invResult || {}), perfilEliminado: mutation.perfilEliminado };
    try {
      await sincronizarEnlacesPublicos(db, {
        clienteId: docRef.id,
        servicios: mutation.serviciosLimpios,
        registro: mutation.accesos.registro
      });
    } catch (e) {
      // El próximo guardado vuelve a intentar el enlace sin revertir la operación.
    }

    if (acc === "no_renovo") {
      // Auditoría — api/renovar.js no dejaba rastro de "eliminar"/"editar"/etc.
      // hoy; esta acción sí queda registrada, tanto si solo se quitó un
      // servicio como si se borró el cliente entero.
      try {
        const servicioArchivado = mutation.servicioNoRenovado || mutation.inventarioPlan?.anterior || {};
        if (noRenovoAuditRef) {
          await noRenovoAuditRef.set({ inventario: invResult || null, archivedAt: isoNow() }, { merge: true });
        }
        await db.collection("historial_clientes").add({
          clientId: docRef.id,
          tipo: "cliente_no_renovo",
          compraId: String(servicioArchivado.compraId || mutation.touchedCompraId || ""),
          descripcion: `No renovó ${servicioArchivado.plataforma || plataforma || "servicio"}`,
          cliente: String(mutation.clienteMeta?.nombre || mutation.nombreTitular || ""),
          telefono: String(mutation.clienteMeta?.telefono || ""),
          plataforma: String(servicioArchivado.plataforma || plataforma || ""),
          precio: Number(servicioArchivado.precio || 0),
          fechaRenovacion: String(servicioArchivado.fechaRenovacion || ""),
          vendedor: String(servicioArchivado.vendedor || mutation.clienteMeta?.vendedor || ""),
          procesadoPor: String(authUser.usuario || authUser.uid || "sublichat"),
          origen: "Sublichat",
          createdAt: admin.firestore.FieldValue.serverTimestamp()
        });
      } catch (e) {
        // La auditoría nunca debe tumbar una baja ya confirmada en Firestore.
      }
    }

    // R196m · Spotify Familiar: quitar Spotify o «No renovó» deja el espacio de la familia en «Retiro en Spotify pendiente»
    // (con fecha y motivo). No libera el cupo: eso se confirma a mano cuando se retira en Spotify. Si falla, se informa
    // «pendiente de revisión» y la baja del servicio (ya confirmada) no se revierte.
    let spotifyRetiro = null;
    const svBaja = (acc === "no_renovo" || acc === "eliminar") ? (mutation.servicioNoRenovado || mutation.inventarioPlan?.anterior) : null;
    if (svBaja && spotifyFam.esPlataformaSpotify(svBaja.plataforma)) {
      const correoBaja = String(svBaja.correo || (Array.isArray(svBaja.perfiles) && svBaja.perfiles[0] && svBaja.perfiles[0].correo) || "");
      try { spotifyRetiro = await spotifyFam.retirarPorBaja(db, { correo: correoBaja, clienteId: docRef.id, compraId: String(svBaja.compraId || mutation.touchedCompraId || ""), motivo: acc === "no_renovo" ? "no_renovo" : "quitar_servicio", usuario: String(authUser?.usuario || authUser?.uid || "") }); }
      catch (e) { spotifyRetiro = { pendienteRevision: true, error: String(e?.message || e).slice(0, 160) }; }
    }

    // Una respuesta de escritura no basta: vuelve a leer el documento y confirma
    // por compraId (el índice puede cambiar si otra sesión da una baja al mismo tiempo).
    const persistedDoc = await docRef.get();
    if (!persistedDoc.exists) return res.status(200).json({ error: "Firebase no devolvió la ficha después de guardarla." });
    const persistedData = persistedDoc.data() || {};
    const persistedServices = Array.isArray(persistedData.servicios) ? persistedData.servicios : [];
    let verified = true;
    if (acc === "renovar") {
      const persisted = mutation.touchedCompraId
        ? persistedServices.find(s => String(s?.compraId || "") === mutation.touchedCompraId)
        : (mutation.touchedIndex == null ? null : persistedServices[mutation.touchedIndex]);
      verified = !!persisted &&
        servicioCoincide(persisted, { plataforma, correo }) &&
        String(persisted.fechaRenovacion || "") === String(mutation.fechaNueva || "");
      if (!verified) return res.status(200).json({
        ok: false,
        verified: false,
        error: "Firebase no confirmó la nueva fecha. Recargue e intente nuevamente.",
        clienteId: docRef.id,
        servicioIndex: mutation.touchedIndex,
        compraId: mutation.touchedCompraId,
        fechaAnterior: mutation.fechaAnterior,
        fechaNueva: mutation.fechaNueva
      });
    }

    let sorteoResult = null;
    if (acc === "renovar" && verified && String(mutation.fechaNueva || "") !== String(mutation.fechaAnterior || "")) {
      const clientePersistido = persistedData || {};
      const compraEvento = mutation.touchedCompraId || `servicio-${mutation.touchedIndex}`;
      const servicioPersistido = mutation.touchedCompraId
        ? persistedServices.find(s => String(s?.compraId || "") === mutation.touchedCompraId)
        : persistedServices[mutation.touchedIndex];
      sorteoResult = await registrarEventoSorteosSeguro({
        tipo: "renovacion", clientId: docRef.id, compraId: compraEvento, fechaEvento: mutation.fechaNueva,
        eventoId: `renov:${compraEvento}:${mutation.fechaNueva}`,
        meses: mesesPagadosEntre(mutation.fechaAnterior, mutation.fechaNueva),
        clienteNombre: clientePersistido.nombrePerfil || clientePersistido.nombre || mutation.nombreTitular || "Cliente",
        telefono: clientePersistido.telefono || "", vendedor: servicioPersistido?.vendedor || clientePersistido.vendedor || body.vendedor || "", origen: "Sublichat"
      });
      try {
        await db.collection("historial_clientes").add({
          clientId: docRef.id,
          tipo: "servicio_renovado",
          compraId: compraEvento,
          servicioIndex: mutation.touchedIndex,
          descripcion: `Renovación confirmada: ${mutation.fechaAnterior || "-"} → ${mutation.fechaNueva || "-"}`,
          plataforma: servicioPersistido?.plataforma || plataforma || "",
          fechaAnterior: mutation.fechaAnterior || "",
          fechaRenovacion: mutation.fechaNueva || "",
          meses: mesesPagadosEntre(mutation.fechaAnterior, mutation.fechaNueva),
          vendedor: servicioPersistido?.vendedor || clientePersistido.vendedor || body.vendedor || "",
          procesadoPor: String(authUser.usuario || authUser.uid || "sublichat"),
          origen: "Sublichat",
          sorteoOk: sorteoResult?.ok !== false,
          boletosCreados: Math.max(0, Number(sorteoResult?.creados) || 0),
          createdAt: admin.firestore.FieldValue.serverTimestamp()
        });
      } catch (_) {}
    } else if (acc === "renovar" && verified) {
      sorteoResult = { ok: true, creados: 0, omitido: "fecha_sin_cambio" };
    }

    const serviciosResumen = persistedServices.map((s, i) => `${i}:${s.plataforma || "?"}=${s.fechaRenovacion || "?"}`);
    return res.status(200).json({
      ok: true,
      verified,
      accion: acc,
      ...(spotifyRetiro ? { spotifyRetiro } : {}),
      ...(mutation.pagoOperacion ? { pagoOperacion: mutation.pagoOperacion } : {}),
      totalServicios: persistedServices.length,
      inventario: invResult,
      clienteId: docRef.id,
      servicioIndex: mutation.touchedIndex,
      compraId: mutation.touchedCompraId,
      fechaAnterior: mutation.fechaAnterior,
      fechaNueva: mutation.fechaNueva,
      sorteos: sorteoResult,
      serviciosResumen
    });
  } catch (e) {
    if (e && e.crmUserMessage) return res.status(200).json({ ok: false, error: e.crmUserMessage, ...(e.conflicto ? { conflicto: e.conflicto } : {}) }); // R198c
    console.error("RENOVAR_ERROR", e);
    return res.status(500).json({ error: "No se pudo guardar el cambio. Intente nuevamente." });
  }
}


// ─────────────────────────────────────────────────────────────────────────────
// R69 · Paquetes E/F/G — auditoría, idempotencia y compatibilidad de versión.
// • La identidad del autor SALE DEL TOKEN verificado (uid/usuario/role), nunca del cuerpo.
// • Mismo operationId + mismo usuario = misma respuesta (no se duplica la mutación).
// • Auditoría sin secretos: solo nombres de campos cambiados, nunca valores de claves/PIN/credenciales.
// • Si la APK es más vieja que MIN_ANDROID_BUILD, se rechaza la escritura con 426 UPDATE_REQUIRED.
const OP_ID_RE = /^[A-Za-z0-9-]{8,80}$/;
const READ_ACTIONS = new Set(["asegurar_enlaces"]);
const SECRET_KEY_RE = /^(clave|claves|password|pass|contrasena|contraseña|pin|pinperfil|maxplayerclave|maxplayerusuario|iptvclave|token|idtoken|refreshtoken|cookie|secret|correo|email)$/i;
function camposModificados(body = {}) {
  const out = new Set();
  const walk = (o, pre = "") => { if (!o || typeof o !== "object" || Array.isArray(o)) return; for (const k of Object.keys(o)) { if (["operationId", "clientMeta", "accion"].includes(k)) continue; const path = pre ? `${pre}.${k}` : k; out.add(SECRET_KEY_RE.test(k) ? `${path}(protegido)` : path); if (pre.split(".").length < 2) walk(o[k], path); } };
  walk(body);
  return [...out].slice(0, 80);
}
// ─────────────────────────────────────────────────────────────────────────────
// R186 · Renovar VARIOS servicios del mismo cliente con UN solo pago (Web, APK y bot).
// Todo en UNA transacción: o se renuevan todos y se registra el pago, o no cambia nada.
// Reintentos: el envoltorio de idempotencia (operationId) devuelve la misma respuesta; además el pago
// usa su propio operationId (venta oper_op_*): si ya existe, no se vuelve a mover ninguna fecha.
// body: { accion:"renovar_lote", clienteId, lineas:[{compraId?, servicioIndex?, plataforma, duracion:{unidad,cantidad}, periodos?, monto}],
//         pago?, ajusteAdministrativo?, motivoAjuste?, confirmarAtraso?, soloVista?, origen, operationId }
// R196n · Precio registrado del servicio para ESTA renovación: el de su ficha × periodos, solo si la duración coincide con
// los meses que ese precio cubre (si no coincide o no hay precio, null → el operador lo escribe; no se inventa).
// R292 · Regla de Sublicuentas: lo que se renueva es el precio que se puso en la ficha (plantilla), salvo descuento.
//   · misma duración que la ficha → su precio · varios periodos completos (3 meses sobre un precio de 1 mes) → precio × 3
//   · la ficha dice más meses de los que se renuevan (p. ej. quedó «2 meses» porque se creó antes) → el precio tal cual
//   · duraciones en días que no son un mes, o sin precio → null (el operador lo escribe; no se inventa)
function precioRegistradoCent(s = {}, l = {}) {
  const p = aCentavos(s.precio); if (!(p > 0)) return null;
  const meses = Number(s.mesesContratados || 1) || 1, d = l.duracion || {};
  const durMeses = d.unidad === "dias" ? (Number(d.cantidad) >= 28 && Number(d.cantidad) <= 31 ? 1 : null) : Number(d.cantidad);
  if (!(durMeses > 0)) return null;
  const k = Number(l.periodos) || 1;
  if (durMeses === meses || durMeses < meses) return p * k;
  if (durMeses % meses === 0) return p * (durMeses / meses) * k;
  return Math.round((p / meses) * durMeses) * k;
}
// R196n · Reparto proporcional exacto en centavos (la suma da EXACTO lo cobrado; el redondeo va al más caro).
export function prorratearCentavos(esperados = [], cobrado = 0) {
  const tot = esperados.reduce((a, c) => a + c, 0); if (!(tot > 0)) return esperados.map(() => 0);
  const out = esperados.map((c) => Math.floor((c * cobrado) / tot));
  let resto = cobrado - out.reduce((a, c) => a + c, 0);
  const orden = esperados.map((c, i) => [c, i]).sort((a, b) => b[0] - a[0] || a[1] - b[1]);
  for (let k = 0; resto > 0; k = (k + 1) % orden.length, resto--) out[orden[k][1]] += 1;
  return out;
}
async function renovarLote(db, authUser, body, res) {
  const exactId = cleanExistingDocId(body.clienteId);
  if (!exactId) return res.status(200).json({ ok: false, error: "Falta el cliente (ID exacto)." });
  const lineasIn = Array.isArray(body.lineas) ? body.lineas.slice(0, 31) : [];
  if (!lineasIn.length) return res.status(200).json({ ok: false, error: "Elija al menos un servicio." });
  if (lineasIn.length > 30) return res.status(200).json({ ok: false, error: "Máximo 30 servicios por operación." });
  const ajuste = body.ajusteAdministrativo === true;
  const motivoAjuste = String(body.motivoAjuste || "").trim().slice(0, 200);
  if (ajuste && motivoAjuste.length < 4) return res.status(200).json({ ok: false, error: "El ajuste de fecha sin pago necesita un motivo." });
  const conPago = !!(body.pago && typeof body.pago === "object");
  // Regla de Finanzas: Sublicuentas/Relojes registran SIEMPRE el pago real (o ajuste con motivo). Los demás usuarios renuevan sin Finanzas.
  if (!ajuste && !body.soloVista && !conPago && esUsuarioLibro(authUser)) return res.status(200).json({ ok: false, error: "Falta el pago de la renovación." });
  const lineas = [];
  for (const l of lineasIn) {
    const dur = l && typeof l.duracion === "object" ? l.duracion : null;
    if (!dur) return res.status(200).json({ ok: false, error: "Cada servicio necesita su duración." });
    const cents = aCentavos(l.monto ?? 0);
    if (!Number.isInteger(cents) || cents < 0) return res.status(200).json({ ok: false, error: `Monto inválido en ${String(l.plataforma || "un servicio")}.` });
    lineas.push({ compraId: String(l.compraId || "").trim().slice(0, 120), servicioIndex: Number.isInteger(l.servicioIndex) ? l.servicioIndex : null, plataforma: String(l.plataforma || "").slice(0, 80), correo: String(l.correo || "").slice(0, 120), duracion: { unidad: String(dur.unidad || "meses"), cantidad: Number(dur.cantidad) }, periodos: Math.max(1, Math.min(24, Math.round(Number(l.periodos) || 1))), montoCentavos: ajuste ? 0 : cents, montoEsperadoIn: aCentavos(l.montoEsperado ?? 0) });
  }
  let totalCentavos = lineas.reduce((a, l) => a + l.montoCentavos, 0);
  const docRef = db.collection("clientes").doc(exactId);
  let prepPago = null, opIdPago = "", ajusteVenta = null;
  const hoy = hoyDMYTegucigalpa();
  const usuario = String(authUser.usuario || authUser.uid || "sublichat");
  const origen = String(body.origen || "").slice(0, 20);

  const calcular = (servicios) => {
    const vistos = new Set();
    return lineas.map((l) => {
      const idx = resolveServicioIndex(servicios, { servicioIndex: l.servicioIndex, plataforma: l.plataforma, correo: l.correo, compraId: l.compraId });
      if (idx === -1) throw crmUserError(`No encontré ${l.plataforma || "ese servicio"} en el cliente. No se renovó nada.`);
      if (vistos.has(idx)) throw crmUserError(`${l.plataforma || "Un servicio"} está repetido en la operación.`);
      vistos.add(idx);
      const s = servicios[idx];
      const anterior = aFechaFB(s.fechaRenovacion || "");
      let fechaBase = parseFechaDMY(anterior) ? anterior : hoy, diaAncla = parseFechaDMY(anterior) ? s.diaAncla : undefined, r = null;
      for (let k = 0; k < l.periodos; k++) { r = sumarPeriodo(fechaBase, { ...l.duracion, diaAncla }); fechaBase = r.fechaNueva; diaAncla = r.diaAncla; }
      return { idx, s, fechaAnterior: anterior, fechaNueva: r.fechaNueva, diaAncla: r.diaAncla, regla: r.regla, sigueVencida: sigueVencida(r.fechaNueva, hoy), baseUsada: parseFechaDMY(anterior) ? "vencimiento" : "hoy", l };
    });
  };

  // Vista previa / confirmación de atraso: no escribe nada.
  const snap0 = await docRef.get();
  if (!snap0.exists) return res.status(200).json({ ok: false, error: "La ficha seleccionada ya no existe. Recargue la lista." });
  const data0 = snap0.data() || {};
  let previa;
  try { previa = calcular(heredarVendedorServicios(data0.servicios || [], data0).map(limpiarServicioCRM)); }
  catch (e) { return res.status(200).json({ ok: false, error: e.crmUserMessage || e.message }); }
  // R196n · precio REGISTRADO en la ficha (no el de lista): la APK cobra UN total y Finanzas reparte con estos precios.
  const vistaLineas = previa.map((x) => { const pr = precioRegistradoCent(x.s, x.l); return { compraId: String(x.s.compraId || x.l.compraId || ""), servicioIndex: x.idx, plataforma: String(x.s.plataforma || x.l.plataforma || ""), fechaAnterior: x.fechaAnterior, fechaNueva: x.fechaNueva, regla: x.regla, periodos: x.l.periodos, sigueVencida: x.sigueVencida, monto: deCentavos(x.l.montoCentavos), precioRegistrado: pr == null ? null : deCentavos(pr) }; });
  if (body.soloVista) return res.status(200).json({ ok: true, vista: true, clienteId: exactId, hoy, lineas: vistaLineas, totalCentavos, total: deCentavos(totalCentavos) });
  if (vistaLineas.some((x) => x.sigueVencida) && body.confirmarAtraso !== true) {
    return res.status(200).json({ ok: false, requiereConfirmacion: true, error: "Hay servicios que siguen vencidos aun después de renovar. Confirme cuántos periodos cobra (no se adelanta al día del pago).", lineas: vistaLineas, hoy });
  }
  // R196n · Cobro con ajuste (Descuento / Cortesía / Otro ajuste): el ingreso es lo COBRADO; la diferencia queda como
  // ajuste con motivo y se reparte PROPORCIONAL al precio registrado de cada servicio (regla aprobada 12/11/2026;
  // los centavos del redondeo van al servicio más caro). No se inventa ingreso ni se crea pendiente.
  if (!ajuste && conPago && body.pago.ajuste && typeof body.pago.ajuste === "object") {
    const tipo = String(body.pago.ajuste.tipo || "");
    if (!["descuento", "cortesia", "otro"].includes(tipo)) return res.status(200).json({ ok: false, error: "Elija el tipo de ajuste: Descuento, Cortesía u Otro ajuste." });
    const motivo = String(body.pago.ajuste.motivo || "").trim().slice(0, 200);
    if (tipo === "otro" && motivo.length < 4) return res.status(200).json({ ok: false, error: "Escriba el motivo del ajuste." });
    const esperados = previa.map((x) => precioRegistradoCent(x.s, x.l) ?? (x.l.montoEsperadoIn > 0 ? x.l.montoEsperadoIn : null));
    if (esperados.some((c) => c == null)) return res.status(200).json({ ok: false, error: "Falta el precio de algún servicio: escríbalo para poder calcular el ajuste." });
    const esperado = esperados.reduce((a, c) => a + c, 0), cobrado = aCentavos(body.pago.recibido);
    if (!(cobrado > 0)) return res.status(200).json({ ok: false, error: "Si no cobró nada, use «Ajuste sin pago» (cortesía completa): no se registra venta." });
    if (!(cobrado < esperado)) return res.status(200).json({ ok: false, error: `El ajuste es para cobrar MENOS que L${deCentavos(esperado)}.` });
    const montos = prorratearCentavos(esperados, cobrado);
    lineas.forEach((l, i) => { l.montoCentavos = montos[i]; l.montoEsperadoCentavos = esperados[i]; });
    ajusteVenta = { tipo, motivo: motivo || (tipo === "cortesia" ? "Cortesía" : "Descuento"), esperadoCentavos: esperado, ajusteCentavos: esperado - cobrado, regla: "proporcional_precio_registrado" };
    body.pago = { ...body.pago, montoTotal: deCentavos(cobrado), recibido: deCentavos(cobrado) };
    totalCentavos = cobrado;
  }
  if (!ajuste && conPago) {
    const totalPago = aCentavos(body.pago.montoTotal);
    if (totalPago !== totalCentavos) return res.status(200).json({ ok: false, error: `La suma por servicio (L${deCentavos(totalCentavos)}) no coincide con el total del pago (L${deCentavos(totalPago)}).` });
  }
  try { prepPago = !ajuste && conPago ? await prepararPago(db, { ...body.pago, montoTotal: deCentavos(totalCentavos) }, authUser, "renovacion") : null; }
  catch (e) { return res.status(200).json({ ok: false, error: e.crmUserMessage || e.message }); }
  opIdPago = prepPago?.opId || "";

  const mutation = await db.runTransaction(async (tx) => {
    const latest = await tx.get(docRef);
    const lecturaPago = await leerPago(tx, db, prepPago);
    if (!latest.exists) throw crmUserError("La ficha seleccionada ya no existe. Recargue la lista.");
    if (lecturaPago?.yaExiste) return { duplicado: true };
    const data = latest.data() || {};
    const servicios = heredarVendedorServicios(data.servicios || [], data).map(limpiarServicioCRM);
    const calc = calcular(servicios);
    const at = isoNow();
    for (const x of calc) {
      servicios[x.idx] = {
        ...x.s,
        fechaRenovacion: x.fechaNueva, diaAncla: x.diaAncla,
        mesesContratados: mesesRenovacionSeguro(x.s.plataforma || x.l.plataforma || "", undefined, x.fechaAnterior, x.fechaNueva),
        ultimaRenovacionProcesadaPor: usuario, ultimaRenovacionProcesadaAt: at,
        ultimaRenovacion: { duracion: { unidad: x.l.duracion.unidad === "dias" ? "dias" : "meses", cantidad: x.l.duracion.cantidad, base: "vencimiento" }, periodos: x.l.periodos, regla: x.regla, fechaBase: x.fechaAnterior, fechaAnterior: x.fechaAnterior, fechaNueva: x.fechaNueva, por: usuario, at, origen, lote: opIdPago || String(body.operationId || ""), montoCentavos: x.l.montoCentavos },
        ...(ajuste ? { ultimoAjusteAdministrativo: { motivo: motivoAjuste, fechaAnterior: x.fechaAnterior, fechaNueva: x.fechaNueva, por: usuario, at, origen } } : {}),
        updatedAt: at,
      };
    }
    const nombreTitular = data.nombrePerfil || data.nombre || "";
    const accesos = prepararAccesosBeneficiarios({ servicios, registroAnterior: data.accesosBeneficiarios, nombreTitular, tokenTitularAnterior: data.tokenAcceso });
    const serviciosLimpios = servicios.map(limpiarServicioCRM);
    tx.set(docRef, { servicios: serviciosLimpios, ...resumenVendedoresCliente(serviciosLimpios, data), tokenAcceso: accesos.tokenTitular, accesosBeneficiarios: accesos.registro, updatedAt: at }, { merge: true });
    const asignaciones = calc.map((x) => ({ compraId: String(x.s.compraId || ""), servicioIndex: x.idx, plataforma: String(x.s.plataforma || x.l.plataforma || ""), montoCentavos: x.l.montoCentavos, periodo: `${x.l.periodos > 1 ? `${x.l.periodos}×` : ""}${x.l.duracion.cantidad} ${x.l.duracion.unidad === "dias" ? "días" : "meses"}`, fechaAnterior: x.fechaAnterior, fechaNueva: x.fechaNueva, ...(x.l.montoEsperadoCentavos != null ? { montoEsperadoCentavos: x.l.montoEsperadoCentavos } : {}) }));
    const pagoOperacion = prepPago ? escribirPago(tx, db, prepPago, lecturaPago, { clienteId: docRef.id, clienteNombre: String(nombreTitular), compraId: asignaciones[0].compraId, plataforma: asignaciones.map((a) => a.plataforma).join(" + ").slice(0, 40), fechaAnterior: asignaciones[0].fechaAnterior, fechaNueva: asignaciones[0].fechaNueva, asignaciones, ...(ajusteVenta ? { ajusteVenta } : {}) }) : null;
    tx.set(db.collection("auditoria_eventos").doc(), { tipo: ajuste ? "renovacion_lote_ajuste" : "renovacion_lote", accion: "renovar_lote", modulo: "renovaciones", clienteId: docRef.id, actorUsuario: usuario, rol: String(authUser.role || ""), origen, operationId: String(body.operationId || ""), pagoOperacionId: opIdPago, servicios: asignaciones.length, totalCentavos, antes: asignaciones.map((a) => `${a.plataforma}:${a.fechaAnterior}`), despues: asignaciones.map((a) => `${a.plataforma}:${a.fechaNueva}`), ...(ajuste ? { motivo: motivoAjuste } : {}), resultado: "ok", createdAt: at });
    return { serviciosLimpios, accesos, asignaciones, pagoOperacion, nombreTitular, data };
  });

  if (mutation.duplicado) {
    const venta = await db.collection("finanzas_movimientos").doc(`${opIdPago}_venta`).get();
    const v = venta.exists ? venta.data() || {} : {};
    return res.status(200).json({ ok: true, verified: true, duplicado: true, accion: "renovar_lote", clienteId: exactId, lineas: (v.asignaciones || []).map((a) => ({ ...a, monto: deCentavos(a.montoCentavos) })), mensaje: "Esta renovación ya estaba registrada: no se cobró ni se movió ninguna fecha otra vez." });
  }
  try { await sincronizarEnlacesPublicos(db, { clienteId: docRef.id, servicios: mutation.serviciosLimpios, registro: mutation.accesos.registro }); } catch (_) {}
  const persisted = (await docRef.get()).data() || {};
  const ps = Array.isArray(persisted.servicios) ? persisted.servicios : [];
  const verified = mutation.asignaciones.every((a) => { const s = a.compraId ? ps.find((x) => String(x?.compraId || "") === a.compraId) : ps[a.servicioIndex]; return s && String(s.fechaRenovacion || "") === a.fechaNueva; });
  for (const a of mutation.asignaciones) {
    if (a.fechaNueva === a.fechaAnterior) continue;
    const compraEvento = a.compraId || `servicio-${a.servicioIndex}`;
    let sorteo = null;
    try { sorteo = await registrarEventoSorteosSeguro({ tipo: "renovacion", clientId: docRef.id, compraId: compraEvento, fechaEvento: a.fechaNueva, eventoId: `renov:${compraEvento}:${a.fechaNueva}`, meses: mesesPagadosEntre(a.fechaAnterior, a.fechaNueva), clienteNombre: persisted.nombrePerfil || persisted.nombre || "Cliente", telefono: persisted.telefono || "", vendedor: persisted.vendedor || "", origen: "Sublichat" }); } catch (_) {}
    try { await db.collection("historial_clientes").add({ clientId: docRef.id, tipo: "servicio_renovado", compraId: compraEvento, servicioIndex: a.servicioIndex, descripcion: `Renovación confirmada (lote): ${a.fechaAnterior || "-"} → ${a.fechaNueva}`, plataforma: a.plataforma, fechaAnterior: a.fechaAnterior, fechaRenovacion: a.fechaNueva, meses: mesesPagadosEntre(a.fechaAnterior, a.fechaNueva), procesadoPor: usuario, origen: "Sublichat", lote: opIdPago, sorteoOk: sorteo?.ok !== false, createdAt: admin.firestore.FieldValue.serverTimestamp() }); } catch (_) {}
  }
  return res.status(200).json({ ok: verified, verified, accion: "renovar_lote", clienteId: exactId, lineas: mutation.asignaciones.map((a) => ({ ...a, monto: deCentavos(a.montoCentavos) })), totalCentavos, total: deCentavos(totalCentavos), ...(mutation.pagoOperacion ? { pagoOperacion: mutation.pagoOperacion } : {}), ...(verified ? {} : { error: "Firebase no confirmó todas las fechas. Recargue y revise." }) });
}
async function verifyForWrapper(req) {
  try { const auth = String(req.headers.authorization || ""); const token = auth.startsWith("Bearer ") ? auth.slice(7).trim() : ""; if (!token) return null; return await admin.auth().verifyIdToken(token); } catch (_) { return null; }
}
// R295 · Número del vendedor desde la ficha (APK o Web). Reglas:
//  - Vendedor registrado SIN número → se le guarda el de la ficha (cualquier usuario del CRM).
//  - Vendedor que no existe en el registro → se crea solo si quien guarda es Sublicuentas/Relojes.
//  - Vendedor con número → no se toca (un número distinto es "soporte" de esa ficha y se respeta allí).
// Devuelve la lista pública del registro cuando hubo cambio (para que Web y APK la apliquen al instante).
export async function registrarTelefonoVendedorFicha(db, { vendedor = "", telefono = "", usuario = "", puedeCrear = false } = {}, reg = vendedoresReg) {
  const nombre = String(vendedor || "").replace(/\s+/g, " ").trim();
  const tel = reg.telValido(telefono);
  if (!nombre || !tel) return null;
  const actual = reg.buscar(await reg.leerRegistro(db, { fresco: true }), nombre);
  if (actual && reg.telValido(actual.telefono)) return null;
  if (!actual && !puedeCrear) return null;
  await reg.guardarVendedor(db, { nombre: actual ? actual.nombre : nombre, telefono: tel, usuario, ...(actual && actual.tipo ? { tipo: actual.tipo } : {}) });
  return reg.registroPublico(await reg.leerRegistro(db, { fresco: true }));
}

export default async function handler(req, res) {
  const body = (req.body && typeof req.body === "object") ? req.body : {};
  const acc = String(body.accion || "renovar");
  const isWrite = req.method === "POST" && !READ_ACTIONS.has(acc) && !(acc === "renovar_lote" && body.soloVista === true); // R186: la vista previa no se guarda
  const meta = body.clientMeta && typeof body.clientMeta === "object" ? body.clientMeta : {};
  const minBuild = Number(process.env.MIN_ANDROID_BUILD || 0) || 0;
  if (isWrite && meta.source === "android" && minBuild && Number(meta.appBuild || 0) < minBuild) {
    return res.status(426).json({ ok: false, code: "UPDATE_REQUIRED", minAppBuild: minBuild, error: `Actualización requerida (build ${minBuild} o superior).` });
  }
  const opId = String(body.operationId || "");
  if (!isWrite) return handlerCore(req, res);
  let db, user;
  try { db = getApp().firestore(); user = await verifyForWrapper(req); } catch (_) { return handlerCore(req, res); }
  if (!user) return handlerCore(req, res); // el núcleo responde 401
  const opRef = OP_ID_RE.test(opId) ? db.collection("operaciones_idempotentes").doc(`${user.uid}_${opId}`) : null;
  if (opRef) {
    try {
      await opRef.create({ estado: "pendiente", accion: acc, uid: user.uid, usuario: String(user.usuario || ""), creadoEn: admin.firestore.FieldValue.serverTimestamp(), expiraEn: new Date(Date.now() + 7 * 864e5) });
    } catch (_) {
      const prev = await opRef.get().catch(() => null);
      const d = prev?.exists ? prev.data() : null;
      if (d?.estado === "hecho") { res.setHeader("X-Idempotent-Replay", "1"); return res.status(Number(d.httpStatus) || 200).json(d.respuesta || { ok: true }); }
      return res.status(409).json({ ok: false, error: "Esta operación ya se está procesando. Espere un momento.", retryable: true, operationId: opId });
    }
  }
  // Captura la respuesta del núcleo para guardarla con el operationId y auditar.
  let httpStatus = 200, payload = null;
  const origStatus = res.status.bind(res), origJson = res.json.bind(res);
  res.status = code => { httpStatus = code; origStatus(code); return res; };
  res.json = data => { payload = data; return origJson(data); };
  try { await handlerCore(req, res); }
  finally {
    const ok = httpStatus < 400 && payload?.ok !== false && !payload?.error;
    try {
      if (opRef) { if (ok) await opRef.set({ estado: "hecho", httpStatus, respuesta: payload || { ok: true }, terminadoEn: admin.firestore.FieldValue.serverTimestamp() }, { merge: true }); else await opRef.delete(); }
      await db.collection("auditoria_eventos").add({
        tipo: "mutacion", accion: acc, resultado: ok ? "ok" : "error", httpStatus,
        uid: user.uid, usuario: String(user.usuario || ""), rol: String(user.role || ""), // del token, nunca del cuerpo
        operationId: opRef ? opId : "", requestId: String(meta.requestId || "").slice(0, 80), origen: String(meta.source || "web").slice(0, 20), appBuild: Number(meta.appBuild || 0) || 0,
        clienteId: String(body.clienteId || payload?.clienteId || "").slice(0, 120), plataforma: String(body.plataforma || body?.servicio?.plataforma || "").slice(0, 60),
        camposModificados: camposModificados(body), error: ok ? "" : String(payload?.error || "").slice(0, 200),
        creadoEn: admin.firestore.FieldValue.serverTimestamp(),
      });
    } catch (_) { /* la auditoría nunca rompe la operación */ }
  }
}
export const __wrapperInternal = { camposModificados, OP_ID_RE };
export const __r186 = { renovarLote, calcularRenovacionPorDuracion }; // pruebas R186
export const __r188 = { buildServicio, validarHboServicio, sincronizarInventarioServicio, validarColaOffline, revisarFechaCola }; // pruebas R188 (dispositivo por servicio, modalidad) · R196v (HBO)
