// api/acceso.js · VERSION 9 · URL permanente + soporte Stella TV
//
// Endpoint público (sin login) que resuelve un token de entrega (/c/{token})
// a los datos que el cliente debe ver. Es de SOLO LECTURA y agrupa únicamente
// los servicios asignados al mismo beneficiario.
//
// Usa Firebase Admin con una cuenta de servicio, igual que renovar.js.
// Variables en Vercel (ya existentes):
//   FIREBASE_PROJECT_ID / FIREBASE_CLIENT_EMAIL / FIREBASE_PRIVATE_KEY

import admin from "firebase-admin";
import crypto from "node:crypto"; // R294 · código estable por servicio (los datos de acceso se piden por código)
import tvDigital from "./_tv-digital.js";
import entrega from "./_entrega-plataforma.js"; // R188 · avisos centrales, modalidad y dispositivo por servicio
import vendedoresReg from "./_vendedores.js"; // Oct-2026 · número del vendedor siempre el vigente
// URLs vigentes de TV Digital (editables desde Bodega). Se cargan al inicio de cada solicitud (caché 60 s).
let TV_URLS_VIGENTES = null, TV_URLS_CUENTAS = null, VENDEDORES_REG = null;

const accessUsage = new Map();

const LOYALTY_LEVELS = [
  { id:"inicial", nombre:"Inicial", desde:0 }, { id:"bronce", nombre:"Bronce", desde:1 },
  { id:"plata", nombre:"Plata", desde:2 }, { id:"oro", nombre:"Oro", desde:3 },
  { id:"diamante", nombre:"Diamante", desde:4 }, { id:"elite", nombre:"Élite", desde:6 }
];
function loyaltyPublic(cliente = {}) {
  const legacy = String(cliente.nivelCliente || "").toLowerCase() === "oro" ? 3 : 0;
  const cycles = Math.max(legacy, Math.max(0, Math.floor(Number(cliente.fidelidadCiclos) || 0)));
  const level = [...LOYALTY_LEVELS].reverse().find(item => cycles >= item.desde) || LOYALTY_LEVELS[0];
  const next = LOYALTY_LEVELS.find(item => item.desde > cycles) || null;
  return { nivel: level.id, nivelNombre: level.nombre, ciclos: cycles, siguiente: next ? { nombre: next.nombre, faltan: next.desde - cycles } : null };
}

function setPublicSecretHeaders(res) {
  res.setHeader("Cache-Control", "private, no-store, max-age=0, must-revalidate");
  res.setHeader("Surrogate-Control", "no-store");
  res.setHeader("Pragma", "no-cache");
  res.setHeader("Expires", "0");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("X-Robots-Tag", "noindex, nofollow, noarchive, nosnippet");
  res.setHeader("X-Content-Type-Options", "nosniff");
}

function allowRequest(req) {
  const ip = String(req.headers["x-forwarded-for"] || req.headers["x-real-ip"] || req.socket?.remoteAddress || "unknown")
    .split(",")[0].trim().slice(0, 120);
  const now = Date.now();
  const old = accessUsage.get(ip) || { startedAt: now, count: 0 };
  const state = now - old.startedAt >= 60_000 ? { startedAt: now, count: 0 } : old;
  state.count += 1;
  accessUsage.set(ip, state);
  if (accessUsage.size > 1000) {
    for (const [key, value] of accessUsage) if (now - value.startedAt > 120_000) accessUsage.delete(key);
  }
  return state.count <= 120;
}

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

function normPlat(v) {
  return String(v || "").trim().toLowerCase()
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]/g, "");
}

// Convierte también etiquetas antiguas al código real. Así el nombre público
// no depende de si Firestore guardó "disneys", "Disney Premium sin ESPN" o la etiqueta
// completa "Disney Premium sin ESPN".
function canonPlat(v) {
  const p = normPlat(v);
  const aliases = {
    netflixpremium: "netflix", netflixpremiumvip: "vipnetflix", vip: "vipnetflix",
    disneypremium: "disneyp", disneystandard: "disneys", disneystandardsinespn: "disneys",
    hbo: "hbomax", max: "hbomax", prime: "primevideo", paramountplus: "paramount",
    universalplus: "universal", universalp: "universal", rakutenviki: "viki", apple: "appletv", appletvplus: "appletv",
    office365: "office", office2021: "office2021", win10: "windows10", win11: "windows11",
    autodesk: "autocad", autodeskautocad: "autocad", eleven: "elevenreader", // R196u
    adobe: "adobeexpress", esetnod32: "eset", stella: "stellatv", stellatv: "stellatv", evoutouch: "evoutouch1", evoutouch1: "evoutouch1", evoutouch2: "evoutouch2", evoutouch3: "evoutouch3", evoutouch4: "evoutouch1", icomplay: "icomplay1", icomplaymax: "icomplay1"
  };
  if (aliases[p]) return aliases[p];
  if (p.includes("disney") && (p.includes("standard") || p.includes("sinespn"))) return "disneys";
  if (p.includes("disney") && p.includes("premium")) return "disneyp";
  const stella = p.match(/^stella(?:tv)?([123])(?:dispositivos?)?$/);
  if (stella) return `stellatv${stella[1]}`;
  const oleada = p.match(/^oleada(?:tv)?([13])$/);
  if (oleada) return `oleadatv${oleada[1]}`;
  if (/^latintv[1234]$/.test(p) || /^liontv[1235]$/.test(p) || /^evoutouch[1-4]?$/.test(p) || /^iptv[134]$/.test(p)) return /^evoutouch/.test(p) ? (`evoutouch${(p.match(/([123])$/)||[])[1]||"1"}`) : p;
  if (p.startsWith("stellatv") || p.startsWith("stella")) return "stellatv";
  if (p.startsWith("latintv")) return "latintv";
  if (p.startsWith("liontv")) return "liontv";
  if (p.startsWith("evoutouch")) { const m=p.match(/([123])$/); return `evoutouch${m?m[1]:"1"}`; }
  { const ic = p.match(/^icomplay(?:max)?([12357])$/); if (ic) return `icomplay${ic[1]}`; }
  return p;
}

// Mismo criterio que api/renovar.js (mantener sincronizado si cambian las reglas).
function servicioNoUsaPinPerfil(plataforma) {
  const p = canonPlat(plataforma);
  return (
    (p.includes("netflix") && p.includes("vip")) ||
    p.includes("spotify") || p.includes("deezer") || p.includes("youtube") ||
    p.includes("office") || p.includes("paramount") ||
    p.includes("vix") || p.includes("canva") || p.includes("gemini") ||
    p.includes("chatgpt") || p.includes("duolingo") || p.includes("stella") || p.includes("oleada") ||
    p.includes("latintv") || p.includes("liontv") || p.includes("evoutouch") || p.includes("icomplay") || p.includes("iptv") || p.includes("viki") || p.includes("windows") ||
    p.includes("adobe") || p.includes("eset") || p.includes("autocad") || p.includes("eleven") // R196u
  );
}
function servicioNoUsaClave(plataforma, servicio = null) {
  const porModalidad = entrega.claveSegunModalidad(plataforma, servicio || {}); // R188 · ChatGPT con clave; Gemini/Duolingo según modalidad
  if (porModalidad !== null) return !porModalidad;
  const p = canonPlat(plataforma);
  return p.includes("canva") || p.includes("gemini") || p.includes("chatgpt") ||
    p.includes("duolingo") || p.includes("adobeexpress");
}
function servicioEsSerial(plataforma) {
  const p = canonPlat(plataforma);
  return p === "windows10" || p === "windows11" || p === "eset";
}
function servicioRequiereCorreo(plataforma) {
  const p = canonPlat(plataforma);
  return !servicioEsSerial(p);
}
function servicioCredencialesSiempre(plataforma) {
  const p = normPlat(plataforma);
  if (p.includes("netflix") && p.includes("vip")) return true;
  if (p.startsWith("stellatv") || p.startsWith("stella") || p.startsWith("oleada") || p.startsWith("latintv") || p.startsWith("liontv") || p.startsWith("evoutouch") || p.startsWith("icomplay") || p.startsWith("iptv")) return true;
  return ["vipnetflix", "spotify", "youtube", "viki", "deezer", "crunchyroll", "elevenreader"].includes(p); // R196u
}
function servicioUsaSelectorDispositivo(plataforma) {
  const p = normPlat(plataforma);
  if (p.includes("netflix") && !p.includes("vip")) return true;
  return p.includes("disney") || p.includes("hbo") || p === "max" ||
    p.includes("vix") || p.includes("universal") || p.includes("prime");
}
// Regla NUEVA (11-ago-2026): en celular, estas plataformas van SOLO con correo.
function celularSoloCodigo(plataforma) {
  const p = normPlat(plataforma);
  if (p.includes("netflix") && p.includes("vip")) return false;
  return p.includes("disney") || p.includes("hbo") || p === "max" || p.includes("vix") || p.includes("universal") || p.includes("netflix");
}

// Número del vendedor: registro único (api/_vendedores.js). Antes estaba fijo aquí y no cambiaba.
function vendedorTel(v) {
  return VENDEDORES_REG ? vendedoresReg.telefonoVigente(VENDEDORES_REG, v, "") : "";
}

// R200f (22/11/2026) · Perfiles de Netflix Premium, HBO Max, Prime Video, Crunchyroll, Disney Premium, Disney Standard y ViX+:
// las mismas 4 condiciones en URL, Web, APK y fichas. Netflix VIP: su propio texto. Cuenta completa: TERMS_COMPLETA.
// Condiciones que se muestran en la URL pública. Los avisos operativos internos
// de entrega pueden ser más detallados en FICHA_TEMPLATES de index.html.
const TERMS = {
  default: ["No se modifica perfil", "Acceso solo para un dispositivo", "Uso solo en Honduras", "No usar vpn", "Garantía vigente"],
  netflix: ["!Cuenta solo para 1 dispositivo, no se permite acceder en otro.", "No se modifica perfil.", "Conexión válida en Honduras.", "Garantía vigente al cumplir indicaciones."],
  vipnetflix: ["Puede usarla en el dispositivo de su preferencia.", "!No se puede usar en dos dispositivos en simultáneo.", "Garantía vigente al cumplir indicaciones."],
  disneyp: ["!Cuenta solo para 1 dispositivo, no se permite acceder en otro.", "No se modifica perfil.", "Conexión válida en Honduras.", "Garantía vigente al cumplir indicaciones."],
  disneys: ["!Cuenta solo para 1 dispositivo, no se permite acceder en otro.", "No se modifica perfil.", "Conexión válida en Honduras.", "Garantía vigente al cumplir indicaciones."],
  hbomax: ["!Cuenta solo para 1 dispositivo, no se permite acceder en otro.", "No se modifica perfil.", "Conexión válida en Honduras.", "Garantía vigente al cumplir indicaciones."],
  primevideo: ["!Cuenta solo para 1 dispositivo, no se permite acceder en otro.", "No se modifica perfil.", "Conexión válida en Honduras.", "Garantía vigente al cumplir indicaciones.", "Compras y rentas de películas no disponible.", "Acceso exclusivo al catálogo oficial de Prime Video."],
  // "!" al inicio = condición destacada en la URL (recuadro rojo). Crunchyroll: sin restricción de país (oct-2026).
  // 31/10/2026: perfiles de Netflix Premium, Disney, HBO Max, Prime Video, Crunchyroll, ViX y Paramount+ llevan el aviso destacado de 1 dispositivo.
  crunchyroll: ["!Cuenta solo para 1 dispositivo, no se permite acceder en otro.", "No se modifica perfil.", "Conexión válida en Honduras.", "Garantía vigente al cumplir indicaciones."],
  paramount: ["!Cuenta solo para 1 dispositivo, no se permite acceder en otro.", "No se modifica perfil.", "Conexión válida en Honduras.", "No usar VPN.", "Garantía vigente al cumplir indicaciones."],
  universal: ["Válido para 1 dispositivo.", "No se modifica el perfil.", "Conexión válida únicamente para Honduras.", "Garantía vigente durante todo el periodo adquirido."],
  vix: ["!Cuenta solo para 1 dispositivo, no se permite acceder en otro.", "No se modifica perfil.", "Conexión válida en Honduras.", "Garantía vigente al cumplir indicaciones.", "Acceso a Pelis, Series y Novelas.", "Deportes: Liga Española.", "Compatible con TV, Celular, Tablet y Web."],
  spotify: ["Reproduce música sin anuncios ni interrupciones.", "Descargas y reproducción sin conexión.", "Creación de playlists incluida.", "Un dispositivo a la vez por acceso."],
  youtube: ["No cambiar datos de la cuenta", "Uso solo en Honduras", "No usar VPN", "Garantía vigente"],
  deezer: ["No cambiar el correo ni la contraseña.", "Uso exclusivo: solo un dispositivo a la vez, puede usarlo en el de su preferencia."],
  office: ["ESTRICTAMENTE PROHIBIDO: no se debe cambiar la contraseña ni alterar la información de la cuenta.", "Compatible con Windows, Mac, Android e iOS.", "Garantía vigente durante todo el año adquirido, sujeta al cumplimiento de estas normativas."],
  canva: ["Acceso vinculado únicamente al correo indicado.", "Garantía vigente durante todo el periodo adquirido."],
  gemini: ["Acceso vinculado únicamente al correo indicado.", "Recuerde aceptar la invitación de Google en su correo para activar las funciones avanzadas.", "Garantía vigente durante todo el periodo adquirido."],
  chatgpt: ["Acceso únicamente para el correo indicado", "No modificar datos internos", "Garantía vigente durante su tiempo adquirido"],
  duolingo: ["Cada persona debe aceptar la invitación enviada a su correo para activar las funciones Plus.", "La garantía permanece vigente durante el periodo adquirido."],
  stellatv: ["Use únicamente la cantidad de dispositivos contratada.", "Uso solo en Honduras.", "Garantía vigente durante el periodo contratado."],
  oleada: ["No compartir usuario ni clave.", "Garantía vigente durante su tiempo adquirido."],
  iptv: ["Compatible con TV, Celular (iPhone o Android), Smarters Pro y SmartOne.", "Ingrese manualmente la lista, usuario, contraseña y URL proporcionados.", "No comparta sus accesos fuera de los dispositivos contratados."]
};
// Cuenta completa: no lleva las condiciones de perfil (igual que la ficha «cuentaCompleta» de la Web/APK).
const TERMS_COMPLETA = ["Cuenta completa de uso exclusivo.", "No cambiar el correo ni la contraseña de la cuenta.", "No usar VPN.", "Garantía vigente."];
function termsFor(plataforma) {
  const p = canonPlat(plataforma);
  if (p === "netflixpremium") return TERMS.netflix;
  if (p === "vipnetflix" || (p.includes("netflix") && p.includes("vip"))) return TERMS.vipnetflix;
  if (p.startsWith("stellatv")) return TERMS.stellatv;
  if (p.startsWith("latintv") || p.startsWith("liontv") || p.startsWith("evoutouch") || p.startsWith("icomplay") || p.startsWith("iptv")) return TERMS.iptv;
  if (p.startsWith("oleada")) return TERMS.oleada;
  if (p === "office2021") return TERMS.office;
  return TERMS[p] || TERMS.default;
}

const PLAT_LABELS = {
  netflix: "Netflix Premium", vipnetflix: "⭐ Netflix Premium VIP", hbomax: "HBO Max",
  disneyp: "Disney Premium", disneys: "Disney Premium sin ESPN", primevideo: "Prime Video",
  crunchyroll: "Crunchyroll", universal: "Universal+", vix: "ViX+", paramount: "Paramount+",
  spotify: "Spotify Premium", deezer: "Deezer Premium HiFi", youtube: "YouTube Premium",
  canva: "Canva", gemini: "Gemini Pro", chatgpt: "ChatGPT", duolingo: "Duolingo",
  office: "Office 365", office2021: "Office 2021",
  stellatv: "Stella TV", stellatv1: "Stella TV (1 dispositivo)", stellatv2: "Stella TV (2 dispositivos)", stellatv3: "Stella TV (3 dispositivos)",
  oleada: "Oleada TV", oleadatv1: "Oleada TV (1 dispositivo)", oleadatv3: "Oleada TV (3 dispositivos)",
  latintv: "LatinTV", latintv1: "LatinTV (1 dispositivo)", latintv2: "LatinTV (2 dispositivos)", latintv3: "LatinTV (3 dispositivos)", latintv4: "LatinTV (4 dispositivos)",
  liontv: "LionTV", liontv1: "LionTV (1 dispositivo)", liontv2: "LionTV (2 dispositivos)", liontv3: "LionTV (3 dispositivos)", liontv5: "LionTV (5 dispositivos)",
  evoutouch1: "Nanotech (1 dispositivo)", evoutouch2: "Nanotech (2 dispositivos)", evoutouch3: "Nanotech (3 dispositivos)", evoutouch4: "Nanotech (1 dispositivo)", evoutouch: "Nanotech",
  icomplay: "ICOMPLAY", icomplay1: "ICOMPLAY (1 pantalla)", icomplay2: "ICOMPLAY (2 pantallas)", icomplay3: "ICOMPLAY (3 pantallas)", icomplay5: "ICOMPLAY (5 pantallas)", icomplay7: "ICOMPLAY (7 pantallas)",
  iptv: "IPTV anterior", iptv1: "IPTV anterior (1)", iptv3: "IPTV anterior (3)", iptv4: "IPTV anterior (4)", viki: "Viki Rakuten", appletv: "Apple TV",
  windows10: "Windows 10", windows11: "Windows 11", adobeexpress: "Adobe Express", eset: "ESET NOD32",
  autocad: "Autodesk AutoCAD", elevenreader: "Eleven Reader" // R196u
};
function platLabel(plataforma) {
  const p = canonPlat(plataforma);
  return PLAT_LABELS[p] || String(plataforma || "Servicio");
}

// La ficha permanece vinculada al mismo token, pero las credenciales dejan de
// exponerse al día siguiente de la fecha de renovación. La comparación usa la
// fecha local de Honduras para que el cambio no ocurra seis horas antes.
function fechaPartes(value) {
  if (!value) return null;
  if (typeof value.toDate === "function") {
    const d = value.toDate();
    return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate() };
  }
  const s = String(value || "").trim();
  let m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (m) return { y: Number(m[3]), m: Number(m[2]), d: Number(m[1]) };
  m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return { y: Number(m[1]), m: Number(m[2]), d: Number(m[3]) };
  return null;
}

function hoyHonduras() {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Tegucigalpa", year: "numeric", month: "2-digit", day: "2-digit"
  }).formatToParts(new Date());
  const get = type => Number(parts.find(p => p.type === type)?.value || 0);
  return { y: get("year"), m: get("month"), d: get("day") };
}

function fechaClave(p) {
  return p ? (p.y * 10000 + p.m * 100 + p.d) : 0;
}

function servicioVencido(fechaRenovacion) {
  const vence = fechaPartes(fechaRenovacion);
  return !!vence && fechaClave(vence) < fechaClave(hoyHonduras());
}

// 2026-09-17: alineado con normName() de api/renovar.js y normTxt() del bot
// de Telegram — ya no quita puntuación, para que la clave de "tercero" en la
// ficha URL coincida sin importar qué sistema la generó.
function normName(v) {
  return String(v || "").toLowerCase()
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ").trim();
}

function keyBeneficiario(servicio = {}) {
  if (String(servicio.beneficiarioKey || "").trim()) return String(servicio.beneficiarioKey).trim();
  if (String(servicio.beneficiarioTipo || "").toLowerCase() !== "tercero") return "titular";
  const key = normName(servicio.beneficiarioNombre || servicio.beneficiario)
    .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80) || "persona";
  return `tercero-${key}`;
}

function perfilesOperativos(servicio = {}, nombreTitular = "") {
  const lista = Array.isArray(servicio.perfiles) && servicio.perfiles.length
    ? servicio.perfiles
    : [{
        nombre: servicio.nombrePerfil || servicio.perfil || nombreTitular || "Cliente",
        perfil: servicio.perfil || servicio.nombrePerfil || nombreTitular || "",
        correo: servicio.correo || "",
        clave: servicio.clave || servicio.password || servicio.contrasena || "",
        pinPerfil: servicio.pinPerfil || servicio.pin_perfil || servicio.perfilPin || ""
      }];
  const usaDispositivo = servicioUsaSelectorDispositivo(servicio.plataforma);
  return lista.map((p, index) => {
    const dispositivoRaw = p?.dispositivo != null ? p.dispositivo : servicio.dispositivo;
    const dispositivoNormalizado = String(dispositivoRaw || "").trim().toLowerCase();
    const dispositivo = usaDispositivo && ["tv", "cel"].includes(dispositivoNormalizado)
      ? dispositivoNormalizado
      : "";
    const esRokuRaw = p?.esRoku != null ? p.esRoku : servicio.esRoku;
    return {
      nombre: String(p?.nombre || p?.nombrePerfil || p?.cliente || p?.perfil || nombreTitular || `Perfil ${index + 1}`).trim(),
      perfil: String(p?.perfil || p?.nombrePerfil || p?.nombre || "").trim(),
      correo: String(p?.correo ?? servicio.correo ?? "").trim(),
      clave: String(p?.clave ?? p?.password ?? p?.contrasena ?? servicio.clave ?? "").trim(),
      pinPerfil: String(p?.pinPerfil ?? p?.pin_perfil ?? p?.perfilPin ?? (index === 0 ? (servicio.pinPerfil || servicio.pin_perfil || servicio.perfilPin || "") : "")).trim(),
      dispositivo,
      esRoku: dispositivo === "tv" && esRokuRaw === true,
      visibilidadUrl:visibilidadPerfilPublico(p, servicio, index)
    };
  });
}

// R102 · Fichas guardadas desde la APK antes del arreglo: el servicio tiene la visibilidad elegida
// (p. ej. Personalizado: correo + PIN) pero el perfil principal quedó en "Según plataforma".
// En ese caso manda la del servicio, para que la URL nunca enseñe datos que se ocultaron.
function visibilidadPerfilPublico(p, servicio = {}, index = 0) {
  const delServicio = servicio.visibilidadUrl || { modo:"plataforma" };
  if (index !== 0) return p?.visibilidadUrl != null ? p.visibilidadUrl : { modo:"plataforma" };
  if (p?.visibilidadUrl == null) return delServicio;
  const modoPerfil = String((typeof p.visibilidadUrl === "object" ? p.visibilidadUrl?.modo : p.visibilidadUrl) || "plataforma");
  const modoServicio = String((typeof delServicio === "object" ? delServicio?.modo : delServicio) || "plataforma");
  return modoPerfil === "plataforma" && modoServicio !== "plataforma" ? delServicio : p.visibilidadUrl;
}

function resolverModo(servicio = {}) {
  const plataforma = servicio.plataforma || "";
  const dispositivo = servicio.dispositivo || "";
  const esRoku = !!servicio.esRoku;
  const platUsaPin = !servicioNoUsaPinPerfil(plataforma);
  const platUsaClave = !servicioNoUsaClave(plataforma, servicio);
  let mostrarCorreo = servicioRequiereCorreo(plataforma), mostrarClave = platUsaClave, mostrarPin = platUsaPin, modo = "cred";

  // Apple TV · automático («Según plataforma»): el enlace entrega solo el PIN.
  // Si se elige otra cosa en «Datos visibles», manda esa elección (R290).
  if (canonPlat(plataforma) === "appletv") {
    return { modo: "pin", mostrarCorreo: false, mostrarClave: false, mostrarPin: true };
  }

  // Windows y ESET son licencias: nunca se presentan como correo/contraseña.
  if (servicioEsSerial(plataforma)) {
    return { modo: "serial", mostrarCorreo: false, mostrarClave: true, mostrarPin: false };
  }

  // R196u · AutoCAD: invitación al correo; la contraseña solo se muestra si Sublicuentas de verdad la registró.
  if (entrega.claveOpcional(plataforma)) {
    return { modo: "cred", mostrarCorreo: true, mostrarClave: !!String(servicio.clave || "").trim(), mostrarPin: false };
  }

  // Estas plataformas siempre entregan correo/usuario + clave, sin importar
  // si antes quedó guardado por error TV/celular en un registro antiguo.
  if (servicioCredencialesSiempre(plataforma)) {
    return { modo: "cred", mostrarCorreo: true, mostrarClave: true, mostrarPin: platUsaPin };
  }

  // En plataformas cuyo método cambia según TV/celular no se adivina. Las
  // fichas antiguas quedan protegidas hasta que el vendedor elija el destino.
  if (servicioUsaSelectorDispositivo(plataforma) && !dispositivo) {
    return { modo: "pendiente", mostrarCorreo: false, mostrarClave: false, mostrarPin: false };
  }

  if (dispositivo === "tv") {
    if (esRoku) {
      modo = "cred";
    } else {
      modo = "perfil"; mostrarCorreo = false; mostrarClave = false;
    }
  } else if (dispositivo === "cel") {
    if (platUsaClave && celularSoloCodigo(plataforma)) {
      // En celular la contraseña se sustituye por el código temporal, pero el
      // PIN individual del perfil sigue siendo parte obligatoria del acceso.
      modo = "codigo"; mostrarCorreo = true; mostrarClave = false; mostrarPin = platUsaPin;
    } else {
      modo = platUsaClave ? "cred" : "invite";
    }
  } else {
    modo = platUsaClave ? "cred" : (mostrarCorreo ? "invite" : "pin");
  }

  return { modo, mostrarCorreo, mostrarClave, mostrarPin };
}

const VISIBILIDAD_URL_MODOS = new Set(["plataforma", "todos", "correo_clave", "solo_correo", "solo_pin", "personalizado"]);
function aplicarVisibilidadUrl(servicio = {}, camposAutomaticos = {}) {
  const raw = servicio.visibilidadUrl;
  const fuente = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : { modo: raw };
  const modo = VISIBILIDAD_URL_MODOS.has(String(fuente?.modo || "")) ? String(fuente.modo) : "plataforma";

  // R290 · La elección manual manda en TODAS las plataformas (también Apple TV y Disney en TV).
  // Las reglas automáticas de resolverModo() solo aplican con «Según plataforma».
  if (modo === "plataforma") return { ...camposAutomaticos, visibilidadModo: modo };

  let elegidos = { correo: false, clave: false, pin: false };
  if (modo === "todos") elegidos = { correo: true, clave: true, pin: true };
  else if (modo === "correo_clave") elegidos = { correo: true, clave: true, pin: false };
  else if (modo === "solo_correo") elegidos = { correo: true, clave: false, pin: false };
  else if (modo === "solo_pin") elegidos = { correo: false, clave: false, pin: true };
  else if (modo === "personalizado") {
    const c = fuente.campos && typeof fuente.campos === "object" && !Array.isArray(fuente.campos) ? fuente.campos : fuente;
    elegidos = { correo: c.correo === true, clave: c.clave === true, pin: c.pin === true };
  }

  const salida = {
    ...camposAutomaticos,
    mostrarCorreo: servicioRequiereCorreo(servicio.plataforma) && elegidos.correo,
    mostrarClave: !servicioNoUsaClave(servicio.plataforma, servicio) && elegidos.clave,
    mostrarPin: !servicioNoUsaPinPerfil(servicio.plataforma) && elegidos.pin,
    visibilidadModo: modo
  };

  // R290 · La nota del enlace acompaña a lo que de verdad se muestra (p. ej. si se ve la clave, ya no dice
  // «la cuenta ya está vinculada, solo ingrese su PIN»).
  if (salida.modo !== "serial") {
    if (salida.mostrarClave) salida.modo = "cred";
    else if (salida.mostrarCorreo) salida.modo = ["codigo", "invite"].includes(salida.modo) ? salida.modo : "cred";
    else salida.modo = salida.modo === "perfil" && salida.mostrarPin ? "perfil" : "pin";
  }
  return salida;
}

const TV_DIGITAL_URLS = {
  latintv: "http://latgt.com:8080",
  liontv: "http://liontv.es:80",
  evoutouch1: "http://smarterstv99.dyndns.tv:25461/", evoutouch2: "http://smarterstv99.dyndns.tv:25461/", evoutouch3: "http://smarterstv99.dyndns.tv:25461/", evoutouch4: "http://smarterstv99.dyndns.tv:25461/",
  evoutouch: "http://smarterstv99.dyndns.tv:25461/"
};

const TV_DIGITAL_MESES_VALIDOS = Object.freeze({
  latintv:[1,4,8,12],
  liontv:[1,3,5,12],
  stellatv:[1,3,7],
  oleadatv:[1,3,7,14],
  evoutouch:[1,3,6,12],
  icomplay:[1,3,6,12],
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
function normalizarMesesLegacyTvDigital(plataforma="",meses=1){
  const familia=familiaMesesTvDigital(plataforma);
  const n=Math.max(1,Math.min(24,Math.round(Number(meses)||1)));
  const bonus={latintv:{3:4},liontv:{10:12},stellatv:{6:7},oleadatv:{6:7,12:14}};
  return bonus[familia]?.[n]||n;
}
function mesesHastaRenovacion(fechaRenovacion) {
  const fin = fechaPartes(fechaRenovacion);
  const ini = hoyHonduras();
  if (!fin || !ini || fechaClave(fin) <= fechaClave(ini)) return 1;
  let meses = (fin.y - ini.y) * 12 + (fin.m - ini.m);
  if (fin.d > ini.d) meses += 1;
  return Math.max(1, Math.min(24, meses || 1));
}

// R58 · IPTV (LatinTV, LionTV, Nanotech, IPTV): el enlace del cliente muestra por defecto SOLO dispositivos y
// fecha de renovación. Con Max Player muestra el usuario y la contraseña DE MAX PLAYER (no los de la lista).
// Si el vendedor eligió otros datos en "Datos visibles en la ficha URL", se respetan (y entonces sí va la URL).
function esFamiliaIptv(plataforma = "") {
  const p = canonPlat(plataforma || "");
  return p.startsWith("latintv") || p.startsWith("liontv") || p.startsWith("evoutouch") || p.startsWith("icomplay") || p.startsWith("iptv");
}
function iptvModoVisibilidad(servicio = {}) {
  const raw = servicio.visibilidadUrl;
  const fuente = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : { modo: raw };
  return String(fuente?.modo || "plataforma");
}
// true = el vendedor NO eligió mostrar credenciales de la lista (modo por defecto o personalizado sin marcar nada).
function iptvSoloPlan(servicio = {}) {
  if (!esFamiliaIptv(servicio.plataforma)) return false;
  if (servicio.maxPlayer === true) return true;
  const modo = iptvModoVisibilidad(servicio);
  if (modo === "plataforma") return true;
  if (modo !== "personalizado") return false;
  const raw = servicio.visibilidadUrl || {}; const c = raw.campos || raw;
  return !(c.correo === true || c.clave === true);
}
// R83 · TV digital (IPTV): la URL del servidor sale en la ficha URL solo si el vendedor la eligió.
//   Max Player o "solo datos del plan" → nunca · "Usuario, clave y URL" (todos) → sí
//   "Usuario y clave" / "Solo usuario" → no · Personalizado → según la casilla URL
//   (fichas viejas sin esa casilla: se muestra si mostraban usuario o clave, como antes).
function iptvMuestraUrl(servicio = {}) {
  if (!esFamiliaIptv(servicio.plataforma)) return true;
  if (servicio.maxPlayer === true || iptvSoloPlan(servicio)) return false;
  const modo = iptvModoVisibilidad(servicio);
  if (modo === "todos") return true;
  if (modo !== "personalizado") return false;
  const raw = servicio.visibilidadUrl || {}; const c = raw.campos || raw;
  if (typeof c.url === "boolean") return c.url;
  return c.correo === true || c.clave === true;
}
function tvDigitalOcultaServidor(servicio = {}) {
  // La opción personalizada con todas las credenciales desmarcadas significa
  // “no mostrar datos de acceso”. En Nanotech la URL del servidor también es
  // un dato de acceso y no debe filtrarse por separado en “Datos del plan”.
  const p = canonPlat(servicio.plataforma || "");
  if (!p.startsWith("evoutouch")) return false;
  const raw = servicio.visibilidadUrl;
  const fuente = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : { modo: raw };
  if (String(fuente?.modo || "") !== "personalizado") return false;
  const campos = fuente.campos && typeof fuente.campos === "object" && !Array.isArray(fuente.campos) ? fuente.campos : fuente;
  return campos.correo !== true && campos.clave !== true && campos.pin !== true;
}

function tvDigitalInfo(servicio = {}) {
  const p = canonPlat(servicio.plataforma || "");
  const esTv = p.startsWith("stellatv") || p.startsWith("oleada") || p.startsWith("latintv") || p.startsWith("liontv") || p.startsWith("evoutouch") || p.startsWith("icomplay") || p.startsWith("iptv");
  if (!esTv) return { esTvDigital:false, mesesContratados:0, dispositivosContratados:0, urlServidor:"" };
  const guardados = Number(servicio.mesesContratados || 0);
  const meses = guardados > 0
    ? normalizarMesesLegacyTvDigital(p, guardados)
    : mesesHastaRenovacion(servicio.fechaRenovacion);
  let dispositivos = Number(servicio.iptvPantallas || servicio.oleadaDispositivos || servicio.stellaDispositivos || 0) || 0;
  if (!dispositivos) { const m=p.match(/(\d)$/); if(m) dispositivos=Number(m[1]); }
  if (p.startsWith("evoutouch")) dispositivos=Math.max(1,Math.min(3,Number(servicio.iptvPantallas||dispositivos||1)||1));
  // Oct-2026: URL vigente (cuenta → proveedor → respaldo). Antes estaba fija en el código.
  let url = tvDigital.urlTvServicio(servicio, TV_URLS_VIGENTES || undefined, TV_URLS_CUENTAS);
  if (!url) {
    if (p.startsWith("latintv")) url = servicio.iptvProveedor === "latintv2" ? "http://enlatv.com" : TV_DIGITAL_URLS.latintv;
    else if (p.startsWith("liontv")) url = TV_DIGITAL_URLS.liontv;
    else if (p.startsWith("evoutouch")) url = TV_DIGITAL_URLS.evoutouch4;
  }
  return { esTvDigital:true, mesesContratados:meses, dispositivosContratados:dispositivos, urlServidor:url };
}

function servicioPublico(cliente = {}, servicio = {}, { beneficiarioKey = "", beneficiarioNombre = "", limitarPerfil = false } = {}) {
  const plataforma = servicio.plataforma || "";
  const fechaRenovacion = servicio.fechaRenovacion || "";
  const vencido = servicioVencido(fechaRenovacion);
  const titularCliente = cliente.nombrePerfil || cliente.nombre || "Cliente";
  let perfiles = perfilesOperativos(servicio, titularCliente);

  // Cuando el enlace pertenece a un tercero, solo muestra su perfil si el
  // nombre coincide. Si la ficha vieja no tiene esa relación, limita al primer
  // perfil para no exponer los accesos de otras personas por accidente.
  if (limitarPerfil || (beneficiarioKey && beneficiarioKey !== "titular")) {
    const buscado = normName(beneficiarioNombre || servicio.beneficiarioNombre);
    const exactos = buscado ? perfiles.filter(p => normName(p.nombre) === buscado) : [];
    perfiles = exactos.length ? exactos : perfiles.slice(0, 1);
  }

  const perfilesPublicos = perfiles.map(p => {
    const servicioPerfil = {
      ...servicio,
      dispositivo:p.dispositivo,
      esRoku:p.esRoku,
      visibilidadUrl:p.visibilidadUrl!=null?p.visibilidadUrl:(servicio.visibilidadUrl||{modo:"plataforma"})
    };
    const campos = aplicarVisibilidadUrl(
      servicioPerfil,
      resolverModo(servicioPerfil)
    );
    const soloPlan = iptvSoloPlan(servicio);
    // R259 · Netflix VIP no exige PIN, pero si le pusieron uno al perfil, el cliente lo ve en su enlace (Sublicuentas, vendedores y Diana)
    const vipP = canonPlat(servicioPerfil.plataforma || servicio.plataforma);
    // R261 · respeta lo que se eligió en «qué ve el cliente»: con Correo y clave o Solo correo, el PIN no sale
    const visP = (() => { const r = servicioPerfil.visibilidadUrl; const f = r && typeof r === "object" ? r : { modo: r }; const m = String(f.modo || "plataforma"); const c = f.campos && typeof f.campos === "object" ? f.campos : f;
      return m === "plataforma" || m === "todos" || m === "solo_pin" || (m === "personalizado" && c.pin === true); })();
    const pinVip = vipP.includes("netflix") && vipP.includes("vip") && !!String(p.pinPerfil || "").trim() && campos.modo !== "pendiente" && visP;
    const verPin = campos.mostrarPin === true || pinVip;
    return {
      nombre: p.nombre || p.perfil || beneficiarioNombre || titularCliente,
      perfil: p.perfil || p.nombre || "",
      correo: !vencido && !soloPlan && campos.mostrarCorreo ? p.correo : "",
      clave: !vencido && !soloPlan && campos.mostrarClave ? p.clave : "",
      pin: !vencido && verPin ? p.pinPerfil : "",
      usaPin: verPin,
      modo: campos.modo,
      visibilidadModo: campos.visibilidadModo || "plataforma",
      dispositivo: p.dispositivo || "",
      esRoku: p.dispositivo === "tv" && p.esRoku === true
    };
  });
  const principal = perfilesPublicos[0] || {};
  const vendedorRaw = String(servicio.vendedor || cliente.vendedor || "").trim();
  const vendedor = normName(vendedorRaw) === "geissel" ? "Geisell" : vendedorRaw;
  const vendedorNorm = normName(vendedor);
  const clienteVendedorNorm = normName(cliente.vendedor || cliente.vendedor_norm || "");
  const mismoVendedor = ["geissel", "geisell"].includes(vendedorNorm)
    ? ["geissel", "geisell"].includes(clienteVendedorNorm)
    : vendedorNorm === clienteVendedorNorm;
  const telGuardado = String(servicio.vendedorTelefono || (mismoVendedor ? cliente.vendedorTelefono : "") || "").trim();
  const vendedorTelefono = String(
    (VENDEDORES_REG ? vendedoresReg.telefonoVigente(VENDEDORES_REG, vendedor, telGuardado) : telGuardado) ||
    vendedorTel(vendedor) || ""
  ).trim();

  const tvDigital = tvDigitalInfo(servicio);
  return {
    id: codigoServicio(servicio), // R294 · código del servicio: con él (y el enlace) se piden sus datos de acceso
    plataforma,
    plataformaLabel: platLabel(plataforma),
    modo: principal.modo || resolverModo(servicio).modo,
    vencido,
    titular: beneficiarioNombre || servicio.beneficiarioNombre || titularCliente,
    perfil: principal.perfil || principal.nombre || "",
    correo: principal.correo || "",
    clave: principal.clave || "",
    pin: principal.pin || "",
    usaPin: principal.usaPin === true,
    dispositivo: principal.dispositivo || "",
    esRoku: principal.dispositivo === "tv" && principal.esRoku === true,
    visibilidadModo: principal.visibilidadModo || "plataforma",
    perfiles: perfilesPublicos,
    fechaRenovacion,
    mesesContratados: tvDigital.mesesContratados || Math.max(1, Number(servicio.mesesContratados || 1) || 1),
    planDuracion: `${tvDigital.mesesContratados || Math.max(1, Number(servicio.mesesContratados || 1) || 1)} mes${(tvDigital.mesesContratados || Number(servicio.mesesContratados || 1)) === 1 ? "" : "es"}`,
    dispositivosContratados: tvDigital.dispositivosContratados || 0,
    urlServidor: (vencido || tvDigitalOcultaServidor(servicio) || iptvSoloPlan(servicio) || !iptvMuestraUrl(servicio)) ? "" : (tvDigital.urlServidor || ""),
    esIptv: esFamiliaIptv(plataforma),
    iptvLista: esFamiliaIptv(plataforma) && !iptvSoloPlan(servicio) ? String(servicio.iptvLista || "") : "",
    maxPlayer: esFamiliaIptv(plataforma) && servicio.maxPlayer === true,
    iptvHora: esFamiliaIptv(plataforma) ? String(servicio.iptvHora || "").slice(0, 10) : "", // R69: fecha Y hora de renovación en la URL
    maxPlayerUsuario: !vencido && esFamiliaIptv(plataforma) && servicio.maxPlayer === true ? String(servicio.maxPlayerUsuario || "") : "",
    maxPlayerClave: !vencido && esFamiliaIptv(plataforma) && servicio.maxPlayer === true ? String(servicio.maxPlayerClave || "") : "",
    esTvDigital: tvDigital.esTvDigital === true,
    stellaDispositivos: Number(servicio.stellaDispositivos || canonPlat(plataforma).match(/^stellatv([123])$/)?.[1] || 0) || 0,
    // 31/10/2026: el aviso de 1 dispositivo es de PERFILES; una cuenta completa no lo lleva.
    terminos: servicio.tipoVenta === "cuenta_completa" ? TERMS_COMPLETA : termsFor(plataforma), // R200f
    // R188 · lo que se ve en la URL sale del SERVICIO confirmado (nunca del cliente global ni de un valor por defecto).
    dispositivoRegistrado: entrega.etiquetaDispositivo(servicio, perfiles[0] || null),
    avisos: entrega.avisosPara(plataforma),
    avisosVersion: entrega.VERSION,
    modalidadAcceso: entrega.modalidadAcceso(plataforma, servicio),
    fichaVersion: Number(servicio.fichaVersion || 0),
    vendedor,
    vendedorTelefono
  };
}

// ── R294 · Portal 2027: la ficha carga SIN datos de acceso; cada servicio y perfil se abre por su código ──
// Así una ficha con muchas cuentas no trae todas las claves de golpe (y no se satura): el cliente toca «Ver acceso»
// y el servidor revalida el enlace, el titular y la venta antes de entregar SOLO los datos de ese servicio y perfil.
export function codigoServicio(servicio = {}) {
  const base = String(servicio.compraId || "") || `${servicio.plataforma || ""}|${servicio.fechaRenovacion || ""}|${servicio.correo || ""}`;
  return crypto.createHash("sha256").update(base).digest("base64url").slice(0, 12);
}
const PRIVADOS = ["correo", "clave", "pin", "urlServidor", "iptvLista", "maxPlayerUsuario", "maxPlayerClave"];
export function sinCredenciales(s = {}) {
  const perfiles = (Array.isArray(s.perfiles) ? s.perfiles : []).map((p, indice) => ({
    indice, nombre: p.nombre || "", perfil: p.perfil || "", usaPin: p.usaPin === true, modo: p.modo || "", visibilidadModo: p.visibilidadModo || "",
    dispositivo: p.dispositivo || "", esRoku: p.esRoku === true,
    tieneCorreo: !!p.correo, tieneClave: !!p.clave, tienePin: !!p.pin
  }));
  const out = { ...s, perfiles };
  for (const k of PRIVADOS) delete out[k];
  out.tieneServidor = !!s.urlServidor; out.tieneLista = !!s.iptvLista; out.tieneMaxPlayer = !!(s.maxPlayerUsuario || s.maxPlayerClave);
  out.tieneDatos = !s.vencido && (perfiles.some((p) => p.tieneCorreo || p.tieneClave || p.tienePin) || !!s.correo || !!s.clave || out.tieneServidor || out.tieneLista || out.tieneMaxPlayer);
  return out;
}
export function credencialesDe(s = {}, indice = 0) {
  const lista = Array.isArray(s.perfiles) && s.perfiles.length ? s.perfiles : [{ nombre: s.titular, perfil: s.perfil, correo: s.correo, clave: s.clave, pin: s.pin }];
  const i = Math.max(0, Math.min(lista.length - 1, Number(indice) || 0)), p = lista[i] || {};
  if (s.vencido) return { servicio: s.id, perfil: i, vencido: true };
  return { servicio: s.id, perfil: i, nombre: p.nombre || "", perfilNombre: p.perfil || p.nombre || "", correo: p.correo || "", clave: p.clave || "", pin: p.pin || "",
    urlServidor: s.urlServidor || "", iptvLista: s.iptvLista || "", maxPlayerUsuario: s.maxPlayerUsuario || "", maxPlayerClave: s.maxPlayerClave || "" };
}
// Lista → sin datos de acceso. Con ?servicio=código (&perfil=n) → solo ese servicio y perfil, si está dentro del alcance del enlace.
export function salidaPortal(cuerpo = {}, query = {}) {
  const servicios = Array.isArray(cuerpo.servicios) ? cuerpo.servicios : (cuerpo.plataforma ? [cuerpo] : []);
  const pedido = String(query.servicio || "").trim();
  if (pedido) {
    const s = servicios.find((x) => x.id === pedido);
    if (!s) return [404, { ok: false, error: "Este acceso no pertenece a este enlace." }];
    return [200, { ok: true, acceso: credencialesDe(s, query.perfil) }];
  }
  if (Array.isArray(cuerpo.servicios)) return [null, { ...cuerpo, servicios: servicios.map(sinCredenciales) }];
  return [null, cuerpo.plataforma ? sinCredenciales(cuerpo) : cuerpo];
}

function ordenarServiciosPublicos(a, b) {
  if (!!a.vencido !== !!b.vencido) return a.vencido ? 1 : -1;
  const fa = fechaClave(fechaPartes(a.fechaRenovacion)) || Number.MAX_SAFE_INTEGER;
  const fb = fechaClave(fechaPartes(b.fechaRenovacion)) || Number.MAX_SAFE_INTEGER;
  if (fa !== fb) return fa - fb;
  return String(a.plataformaLabel || "").localeCompare(String(b.plataformaLabel || ""), "es");
}

export default async function handler(req, res) {
  setPublicSecretHeaders(res);
  // R298 · El portal pide por POST (enlace, servicio y perfil en el cuerpo, nunca en la URL). GET queda solo por compatibilidad.
  if (req.method === "POST") {
    let b = req.body; if (typeof b === "string") { try { b = JSON.parse(b); } catch (_) { b = {}; } }
    b = b && typeof b === "object" ? b : {};
    req.query = { token: String(b.token || ""), ...(b.servicio != null ? { servicio: String(b.servicio) } : {}), ...(b.perfil != null ? { perfil: String(b.perfil) } : {}) };
  } else if (req.method !== "GET") {
    res.setHeader("Allow", "GET, POST");
    return res.status(405).json({ ok: false, error: "Método no permitido." });
  }
  if (!allowRequest(req)) {
    res.setHeader("Retry-After", "60");
    return res.status(429).json({ ok: false, error: "Demasiadas consultas. Intente nuevamente en un minuto." });
  }

  { // R294 · toda respuesta con fichas pasa por salidaPortal (sin claves en la lista; datos por código)
    const json0 = res.json.bind(res), status0 = res.status.bind(res); let cod = 200;
    res.status = (c) => { cod = c; status0(c); return res; };
    res.json = (b) => { if (!b || (!b.servicios && !b.plataforma)) return json0(b); const [st, out] = salidaPortal(b, req.query || {}); if (st && st !== cod) status0(st); return json0(out); };
  }
  const token = String(req.query.token || "").trim();
  // Admite enlaces históricos y los nuevos tokens criptográficos base64url.
  if (!/^[A-Za-z0-9_-]{8,80}$/.test(token)) {
    return res.status(400).json({ ok: false, error: "Enlace inválido." });
  }

  try {
    const db = getApp().firestore();
    try { TV_URLS_VIGENTES = await tvDigital.leerUrlsTv(db); TV_URLS_CUENTAS = await tvDigital.leerUrlsCuentas(db); } catch (_) {}
    try { VENDEDORES_REG = await vendedoresReg.leerRegistro(db); } catch (_) { VENDEDORES_REG = null; }

    const puntero = await db.collection("enlaces").doc(token).get();
    if (!puntero.exists || puntero.data().activo === false) {
      return res.status(404).json({ ok: false, error: "Este enlace ya no está disponible. Contacte a su vendedor." });
    }
    const enlace = puntero.data() || {};
    const { clienteId, servicioIndex, compraId } = enlace;

    // R220 · Ficha de un cliente de una ALIANZA (Publinexthn): mismo motor (servicioPublico), datos de su colección y su marca.
    if (enlace.coleccion === "alianza_clientes") { const [st, cuerpo] = await fichaAlianza(db, enlace); return res.status(st).json(cuerpo); }

    const clienteDoc = await db.collection("clientes").doc(clienteId).get();
    if (!clienteDoc.exists) return res.status(404).json({ ok: false, error: "No se encontró la cuenta." });
    const cliente = clienteDoc.data() || {};
    const servicios = Array.isArray(cliente.servicios) ? cliente.servicios : [];

    // URL unificada: devuelve todas las plataformas de la misma persona, cada
    // una con su propia vigencia. Los servicios vencidos permanecen visibles
    // como referencia, pero nunca exponen credenciales.
    if (enlace.tipo === "beneficiario") {
      const beneficiarioKey = String(enlace.beneficiarioKey || "titular");
      const registro = cliente.accesosBeneficiarios && typeof cliente.accesosBeneficiarios === "object"
        ? cliente.accesosBeneficiarios : {};
      const beneficiarioNombre = String(
        enlace.beneficiarioNombre || registro[beneficiarioKey]?.nombre ||
        (beneficiarioKey === "titular" ? (cliente.nombrePerfil || cliente.nombre || "Cliente") : "Cliente")
      );
      const filtrados = servicios.filter(s => keyBeneficiario(s) === beneficiarioKey);
      if (!filtrados.length) {
        return res.status(404).json({ ok: false, error: "Esta persona no tiene servicios disponibles en este enlace." });
      }
      const publicos = filtrados
        .map(s => servicioPublico(cliente, s, {
          beneficiarioKey,
          beneficiarioNombre,
          limitarPerfil: beneficiarioKey !== "titular"
        }))
        .sort(ordenarServiciosPublicos);
      const activos = publicos.filter(s => !s.vencido).length;
      const vendedores = [...new Map(publicos.filter(s => s.vendedor).map(s => [normName(s.vendedor), {
        vendedor: s.vendedor,
        vendedorTelefono: s.vendedorTelefono || ""
      }])).values()];
      return res.status(200).json({
        ok: true,
        multi: true,
        titular: beneficiarioNombre,
        comprador: cliente.nombrePerfil || cliente.nombre || beneficiarioNombre,
        servicios: publicos,
        totalServicios: publicos.length,
        totalActivos: activos,
        totalVencidos: publicos.length - activos,
        vendedores,
        clienteCompartido: vendedores.length > 1,
        vendedor: vendedores.length === 1 ? vendedores[0].vendedor : "",
        vendedorTelefono: vendedores.length === 1 ? vendedores[0].vendedorTelefono : "",
        fidelidad: loyaltyPublic(cliente)
      });
    }

    // El índice puede haber cambiado si se agregaron/quitaron servicios; se
    // revalida contra compraId y si no coincide, se busca por compraId.
    let servicio = servicios[servicioIndex];
    if (!servicio || String(servicio.compraId || "") !== String(compraId || "")) {
      servicio = servicios.find(s => String(s?.compraId || "") === String(compraId || ""));
    }
    if (!servicio) return res.status(404).json({ ok: false, error: "Este servicio ya no existe. Contacte a su vendedor." });
    const publico = servicioPublico(cliente, servicio, { limitarPerfil: true });
    if (publico.vencido) {
      return res.status(410).json({
        ok: false,
        ...publico,
        error: "Este servicio está vencido. Renueve con su vendedor para reactivar el mismo enlace."
      });
    }
    return res.status(200).json({ ok: true, ...publico, fidelidad: loyaltyPublic(cliente) });
  } catch (e) {
    console.error("ACCESO_ERROR", e);
    return res.status(500).json({ ok: false, error: "Error del servidor. Intente de nuevo." });
  }
}
async function fichaAlianza(db, enlace) {
  const MARCAS = { publinexthn: { nombre: "Publinexthn", lema: "Tu pantalla, tu mundo", logo: "/assets/alianza/publinexthn-logo.jpg", personaje: "/assets/alianza/publinexthn-personaje.jpg", telefono: "+50494919946", color: "#d10000" } };
  const base = MARCAS[String(enlace.allianceId || "")];
  if (!base) return [404, { ok: false, error: "Este enlace ya no está disponible." }];
  const [cs, as, ms] = await Promise.all([db.collection("alianza_clientes").doc(String(enlace.clienteId || "")).get(), db.collection("alianzas").doc(enlace.allianceId).get(), db.collection("alianza_marcas").doc(enlace.allianceId).get().catch(() => null)]);
  const propia = (ms && ms.exists && ms.data()) || {}, ver = encodeURIComponent(String(propia.actualizadoAt || "")); // R232 · logo y personaje que subió Diana
  const cliente = cs.exists ? cs.data() || {} : null;
  if (!cliente || cliente.allianceId !== enlace.allianceId) return [404, { ok: false, error: "No se encontró la cuenta." }];
  const perfil = ((as.exists && as.data()) || {}).perfil || {};
  const contacto = String(perfil.contacto || "").trim() || String(base.telefono || ""); // R228 · número de Diana por defecto
  const marca = { id: enlace.allianceId, nombre: base.nombre, lema: perfil.lema || base.lema, logo: propia.logo ? `/api/alianza?marca=${enlace.allianceId}&img=logo&v=${ver}` : base.logo, personaje: propia.personaje ? `/api/alianza?marca=${enlace.allianceId}&img=personaje&v=${ver}` : base.personaje, color: base.color, contacto, horario: String(perfil.horario || "") };
  const servicios = (Array.isArray(cliente.servicios) ? cliente.servicios : []).map((s) => ({ ...s, vendedor: "", vendedorTelefono: "" }));
  if (!servicios.length) return [404, { ok: false, error: "Esta ficha todavía no tiene servicios. Contacte a Publinexthn." }];
  const publicos = servicios.map((s) => ({ ...servicioPublico({ nombre: cliente.nombre }, s), plataformaLabel: s.plataformaNombre || platLabel(s.plataforma), vendedor: base.nombre, vendedorTelefono: contacto })).sort(ordenarServiciosPublicos);
  const activos = publicos.filter((x) => !x.vencido).length;
  return [200, { ok: true, multi: true, marca, titular: cliente.nombre || "Cliente", comprador: cliente.nombre || "Cliente", servicios: publicos, totalServicios: publicos.length, totalActivos: activos, totalVencidos: publicos.length - activos,
    vendedores: [{ vendedor: base.nombre, vendedorTelefono: contacto }], clienteCompartido: false, vendedor: base.nombre, vendedorTelefono: contacto, fidelidad: null }];
}
export const __r220 = { fichaAlianza };
export const __r188 = { servicioPublico }; // pruebas R188
