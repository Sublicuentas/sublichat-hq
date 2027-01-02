// api/inventario.js  ·  VERSION 7  ·  Sacar seguro + claves enlazadas a clientes
//
// Usa la misma cuenta de servicio que renovar.js (mismas env vars en Vercel):
//   FIREBASE_PROJECT_ID, FIREBASE_CLIENT_EMAIL, FIREBASE_PRIVATE_KEY

import admin from "firebase-admin";
import tvDigital from "./_tv-digital.js";
import baulApks from "./_baul-apks.js"; // R187 · Baúl de APKs (fuente única Web/APK/bot)
import planesTv from "./_planes-tv.js"; // R187 · catálogo central de planes (ICOMPLAY)
import spotifyFam from "./_spotify-familias.js"; // R188 · Spotify Familiar (fuente única Web/APK/bot)
import bodegaVip from "./_bodega-vip.js"; // R196u · Bodega Netflix VIP (fuente única Web/APK/bot)
import netflixHogar from "./_netflix-hogar.js"; // R196u · Hogar de Netflix Premium (un Hogar por madre)
import hboPlanes from "./_hbo-planes.js";
import disneyTipo from "./_disney-tipo.js"; // R206 · Disney con ESPN ↔ sin ESPN por cuenta // R196u · HBO Platinum 5 / Standard 3 por cuenta
import perfilesInv from "./_perfiles-inventario.js"; // R199e · un perfil = una fila en Bodega (misma regla que el bot)
import push from "./_push.js"; // Fase 2 · aviso push de cambios importantes (sin datos de la cuenta)
import cruce from "./_cruce-correos.js"; // R300 · Auditoría › cruce de correos (Excel) contra fichas, alianzas, bot y Bodega
import PERMISOS from "./_permisos.js"; // R162 · módulos por usuario que define Sublicuentas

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
    return await admin.auth().verifyIdToken(token);
  } catch (_) {
    res.status(401).json({ ok: false, error: "Sesión inválida o vencida." });
    return null;
  }
}

function isAdminUser(user) {
  const role = String(user && user.role || "").toLowerCase();
  const name = String(user && user.usuario || "").toLowerCase();
  return ["admin", "administrador", "sublicuentas", "owner", "geisell_admin", "control_admin"].includes(role) ||
    ["naara", "sublicuentas", "geisell", "geissel"].includes(name);
}

function normText(value) {
  return String(value == null ? "" : value).trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}

function normEmail(value) {
  return String(value == null ? "" : value).trim().toLowerCase().replace(/\s+/g, "");
}

function canonPlatform(value) {
  const key = normText(value).replace(/[^a-z0-9]/g, "");
  const aliases = {
    netflix:"netflix",netflixpremium:"netflix",vipnetflix:"vipnetflix",netflixvip:"vipnetflix",vip:"vipnetflix",
    disneyp:"disney",disneypremium:"disney",disneys:"disney",disneystandard:"disney",disney:"disney",
    hbomax:"hbomax",hbo:"hbomax",max:"hbomax",prime:"primevideo",primevideo:"primevideo",
    paramount:"paramount",paramountp:"paramount",crunchy:"crunchyroll",crunchyroll:"crunchyroll",
    vix:"vix",viki:"viki",universal:"universal",universalp:"universal",spotify:"spotify",youtube:"youtube",
    canva:"canva",gemini:"gemini",chatgpt:"chatgpt",duolingo:"duolingo",office:"office",office2021:"office2021",microsoft:"office",
    stellatv:"stellatv",stella:"stellatv"
  };
  if (aliases[key]) return aliases[key];
  const stella = key.match(/^stella(?:tv)?([123])(?:dispositivos?)?$/);
  if (stella) return `stellatv${stella[1]}`;
  const oleada = key.match(/^oleada(?:tv)?([13])$/);
  if (oleada) return `oleadatv${oleada[1]}`;
  if (/^latintv[1234]$/.test(key) || /^liontv[1235]$/.test(key) || /^iptv[134]$/.test(key)) return key;
  if (key.startsWith("stellatv") || key.startsWith("stella")) return "stellatv";
  if (key.startsWith("oleada")) return "oleada";
  if (key.startsWith("latintv")) return "latintv";
  if (key.startsWith("liontv")) return "liontv";
  if (key.startsWith("iptv")) return "iptv";
  return key;
}

function plainClientValue(value) {
  if (value == null) return "";
  if (typeof value !== "object") return String(value).trim();
  for (const key of ["perfil","slot","nombre","name","label","value","numero","index","id"]) {
    if (value[key] != null && typeof value[key] !== "object") return String(value[key]).trim();
  }
  return "";
}

function findInventoryClientIndex(clients, clientIndex, nombreCliente, slot) {
  const rows = Array.isArray(clients) ? clients : [];
  const wantedName = normText(nombreCliente);
  const wantedSlot = normText(plainClientValue(slot));
  const requested = Number(clientIndex);
  const validRequested = Number.isInteger(requested) && requested >= 0 && requested < rows.length;
  const sameName = client => !!wantedName && normText(client && client.nombre) === wantedName;
  const sameSlot = client => !!wantedSlot && normText(plainClientValue(client && client.slot)) === wantedSlot;
  const exact = client => {
    if (!wantedName && !wantedSlot) return false;
    return (!wantedName || sameName(client)) && (!wantedSlot || sameSlot(client));
  };

  // El índice proviene de la misma lectura de Bodega. Si además coincide toda
  // la identidad disponible, es la opción más precisa incluso si hay nombres
  // de perfil repetidos dentro de la cuenta.
  if (validRequested && (!wantedName && !wantedSlot || exact(rows[requested]))) return requested;

  const exactIndexes = rows.map((client, index) => exact(client) ? index : -1).filter(index => index >= 0);
  if (exactIndexes.length === 1) return exactIndexes[0];

  // Algunas cuentas antiguas guardaron slot como objeto y la pantalla lo leyó
  // como texto. En ese caso basta una coincidencia única de nombre o de slot;
  // nunca se elimina si ambos datos apuntan a personas diferentes.
  const nameIndexes = wantedName ? rows.map((client, index) => sameName(client) ? index : -1).filter(index => index >= 0) : [];
  const slotIndexes = wantedSlot ? rows.map((client, index) => sameSlot(client) ? index : -1).filter(index => index >= 0) : [];
  if (wantedName && wantedSlot && nameIndexes.length === 1 && slotIndexes.length === 1 && nameIndexes[0] !== slotIndexes[0]) return -1;
  if (validRequested && ((nameIndexes.length === 1 && nameIndexes[0] === requested) || (slotIndexes.length === 1 && slotIndexes[0] === requested))) return requested;
  const uniqueFallbacks = new Set([
    ...(nameIndexes.length === 1 ? nameIndexes : []),
    ...(slotIndexes.length === 1 ? slotIndexes : [])
  ]);
  return uniqueFallbacks.size === 1 ? [...uniqueFallbacks][0] : -1;
}

// Sin un límite total: tanto la reparación como las claves deben incluir toda
// la cartera. Se pagina por ID para no cargar una sola respuesta enorme.
async function* clientPages(db) {
  let cursor = "";
  for (;;) {
    let query = db.collection("clientes").orderBy("__name__").limit(500);
    if (cursor) query = query.startAfter(cursor);
    const snap = await query.get();
    if (!snap.docs.length) return;
    yield snap.docs;
    cursor = snap.docs[snap.docs.length - 1].id;
    if (snap.docs.length < 500) return;
  }
}

function accountKey(platform, email) {
  return `${canonPlatform(platform)}|${normEmail(email)}`;
}

function renameInventoryLink(link, platform, oldEmail, newEmail) {
  try {
    const value = JSON.parse(link);
    const identity = JSON.parse(value[0]);
    if (identity[1] !== accountKey(platform, oldEmail)) return link;
    identity[1] = accountKey(platform, newEmail);
    return JSON.stringify([JSON.stringify(identity), value[1]]);
  } catch (_) { return link; }
}

// Repara únicamente cuentas ya existentes. Los cupos manuales se conservan;
// las fichas consolidadas son alias y no generan ocupaciones adicionales.
export async function reconciliarInventario(db, accounts = [], opciones = {}) {
  if (!accounts.length) return [];
  const wanted = new Map(accounts.map(a => [accountKey(a.plataforma, a.correo), []]));
  // accountId inmutable → filas de esa cuenta. Un perfil enlazado por inventarioId pertenece a su
  // cuenta aunque el correo guardado en la ficha esté desactualizado (cambio de correo a medias).
  const porId = new Map(accounts.filter(a => a.id).map(a => [String(a.id), wanted.get(accountKey(a.plataforma, a.correo))]));
  const familiaDe = new Map(accounts.filter(a => a.id).map(a => [String(a.id), canonPlatform(a.plataforma)]));
  for await (const docs of clientPages(db)) {
    for (const doc of docs) {
      const client = doc.data() || {};
      if (String(client.consolidadoEn || "").trim()) continue;
      const titular = String(client.nombrePerfil || client.nombre || "").trim();
      const services = Array.isArray(client.servicios) ? client.servicios : [];
      const occurrences = new Map();
      services.forEach((service) => {
        const profiles = Array.isArray(service?.perfiles) && service.perfiles.length ? service.perfiles : [service];
        profiles.forEach((p, profileIndex) => {
          const correo = p?.correo || service?.correo || "";
          const enlace = String(p?.inventarioId || service?.inventarioId || "");
          let rows = enlace && porId.has(enlace) && familiaDe.get(enlace) === canonPlatform(service?.plataforma) ? porId.get(enlace) : null;
          if (!rows) {
            if (!normEmail(correo)) return;
            rows = wanted.get(accountKey(service?.plataforma, correo));
          }
          if (!rows) return;
          const tercero = service.beneficiarioTipo === "tercero" ? String(service.beneficiarioNombre || service.beneficiario || "").trim() : "";
          const nombre = plainClientValue(p?.nombre || p?.nombrePerfil || p?.perfil || "") || titular || "Cliente";
          // Sin IDs, el vínculo depende del contenido y no de la posición del
          // servicio: borrar otra compra no desplaza ni duplica este perfil.
          const profileId = p?.perfilId || p?.id || "";
          const identity = JSON.stringify([doc.id, service.compraId || (profileId ? canonPlatform(service.plataforma) : accountKey(service.plataforma, correo)), profileId || normText(nombre)]);
          const occurrence = occurrences.get(identity) || 0;
          occurrences.set(identity, occurrence + 1);
          rows.push({ clienteId:doc.id, compraId:String(service.compraId || ""), perfilId:String(p?.perfilId || p?.id || ""),
            vinculoInventario:JSON.stringify([identity, occurrence]),
            nombre:tercero && (profiles.length === 1 || normText(nombre) === normText(titular)) ? tercero : nombre,
            pin:plainClientValue(p?.pinPerfil || p?.pin_perfil || p?.perfilPin || (p !== service ? p?.pin : "") || ""),
            telefono:String(client.telefono || ""), ...(titular && normText(titular) !== normText(nombre) ? { pagadoPor:titular } : {}),
            ...(canonPlatform(service?.plataforma) === "hbomax" && service?.tipoVenta === "cuenta_completa" ? { cuentaCompleta:true } : {}) }); // R196v
        });
      });
    }
  }
  const merge = (account, rows) => {
    const exclusions = new Set(Array.isArray(account.exclusionesSincronizacion) ? account.exclusionesSincronizacion : []);
    rows = rows.filter(row => !exclusions.has(row.vinculoInventario));
    const active = new Set(rows.map(row => row.vinculoInventario));
    // Solo se retiran vínculos administrados por esta reparación que ya no
    // existen en las fichas. Las asignaciones manuales nunca se purgan.
    const clients = (Array.isArray(account.clientes) ? account.clientes : [])
      .filter(c => !c.vinculoInventario || active.has(c.vinculoInventario)).map(c => ({...c}));
    const used = new Set();
    for (const row of rows) {
      let index = clients.findIndex((c,i) => !used.has(i) && (
        c.vinculoInventario === row.vinculoInventario ||
        row.perfilId && String(c.perfilId || "") === row.perfilId && (!c.clienteId || c.clienteId === row.clienteId)
      ));
      if (index < 0) {
        const legacy = clients.map((c,i) => ({c,i})).filter(({c,i}) => !used.has(i) &&
          !c.vinculoInventario && !c.perfilId && (!c.clienteId || c.clienteId === row.clienteId) &&
          (!c.compraId || c.compraId === row.compraId) && normText(c.nombre) === normText(row.nombre) &&
          (!c.pin || !row.pin || plainClientValue(c.pin) === row.pin));
        if (legacy.length === 1) index = legacy[0].i;
      }
      if (index < 0) {
        // R199e · fila del MISMO perfil que quedó con un perfilId viejo/ajeno (guardada por el bot o por otra versión):
        // se adopta por cliente + compra + nombre + PIN en vez de agregar otra fila. Nunca la de un perfil hermano.
        const hermanos = rows.filter(r => r.clienteId === row.clienteId && r.compraId === row.compraId).map(r => r.perfilId);
        const vista = clients.map((c, i) => used.has(i) || c.vinculoInventario ? { nombre: "" } : c);
        index = perfilesInv.buscarFilaDePerfil(vista, { perfilId: row.perfilId, compraId: row.compraId, clienteId: row.clienteId, nombre: row.nombre, pin: row.pin },
          { perfilIdsCompra: hermanos, nombresAlternos: row.pagadoPor ? [row.pagadoPor] : [] });
      }
      if (index < 0) {
        const slots = new Set(clients.map(c => Number(plainClientValue(c.slot))));
        let slot = 1; while (slots.has(slot)) slot++;
        index = clients.length; clients.push({ slot });
      }
      used.add(index);
      const old = clients[index];
      clients[index] = {...old, ...row, pin:row.pin || old.pin || ""};
      if (!row.cuentaCompleta) delete clients[index].cuentaCompleta; // R196v · la venta dejó de ser completa
      if (old.edicionManualInventario) for (const field of ["nombre", "pin", "telefono"]) {
        if (old[field] != null) clients[index][field] = old[field];
      }
    }
    // R199e · copias del mismo perfil (mismo perfilId, o misma compra + nombre + PIN de más según la ficha) → una.
    const fichaCuenta = new Map();
    for (const r of rows) {
      if (!r.clienteId || !r.compraId) continue;
      const k = perfilesInv.claveCompra(r.clienteId, r.compraId);
      if (!fichaCuenta.has(k)) fichaCuenta.set(k, []);
      fichaCuenta.get(k).push({ perfilId: r.perfilId, nombre: r.nombre, pin: r.pin });
    }
    const colapso = perfilesInv.colapsarPerfilesRepetidos(clients, { perfilesPorCompra: fichaCuenta });
    if (colapso.quitadas.length) clients.splice(0, clients.length, ...colapso.filas);
    const capacidad = Number(account.capacidad) || 0;
    const disponibles = hboPlanes.vendidaCompleta({ ...account, clientes: clients }) ? 0 : Math.max(0, capacidad - clients.length); // R198j · cuenta completa (marca de cliente o de cuenta, cualquier plataforma) // R196v
    return { clientes:clients, ocupados:clients.length, disponibles, ...(account.disp != null ? {disp:disponibles} : {}),
      ...(account.id ? { accountId:String(account.id) } : {}), sobreasignada: capacidad > 0 && clients.length > capacidad };
  };
  // Solo se escriben diferencias y se relee la cuenta dentro de una transacción,
  // para conservar ediciones simultáneas. No se trunca al llegar a capacidad:
  // una sobreasignación real debe seguir siendo visible, con cero libres.
  if (opciones.soloDiagnostico) {
    return accounts.map(account => {
      const rows = wanted.get(accountKey(account.plataforma, account.correo)) || [];
      const patch = merge(account, rows);
      const antes = Array.isArray(account.clientes) ? account.clientes : [];
      const clave = c => c.vinculoInventario || `${c.clienteId || ""}|${c.perfilId || ""}|${normText(c.nombre)}`;
      const antesSet = new Set(antes.map(clave)), despuesSet = new Set(patch.clientes.map(clave));
      return {
        id: account.id, plataforma: account.plataforma || "", correo: account.correo || "",
        capacidad: Number(account.capacidad) || 0,
        ocupadosGuardados: Number.isFinite(Number(account.ocupados)) ? Number(account.ocupados) : antes.length,
        ocupadosReales: patch.clientes.length,
        agregados: patch.clientes.filter(c => !antesSet.has(clave(c))).length,
        retirados: antes.filter(c => !despuesSet.has(clave(c))).length,
        sobreasignada: patch.sobreasignada,
        cambios: !Object.keys(patch).every(key => JSON.stringify(account[key]) === JSON.stringify(patch[key]))
      };
    });
  }
  return Promise.all(accounts.map(async account => {
    const rows = wanted.get(accountKey(account.plataforma, account.correo)) || [];
    const patch = merge(account, rows);
    if (Object.keys(patch).every(key => JSON.stringify(account[key]) === JSON.stringify(patch[key]))) return account;
    return db.runTransaction(async tx => {
      const ref = db.collection("inventario").doc(account.id);
      const snap = await tx.get(ref);
      if (!snap.exists) return account;
      const current = snap.data() || {};
      if (accountKey(current.plataforma, current.correo) !== accountKey(account.plataforma, account.correo)) return {...current, id:account.id};
      const update = merge({...current, id:account.id}, rows);
      tx.update(ref, {...update, updatedAt:new Date().toISOString()});
      return {...current, ...update, id:account.id};
    });
  }));
}

// ===== Sincronización total · diagnóstico y reparación idempotente (oct-2026) =====
// accountId = ID del documento de Bodega. Nunca cambia aunque cambie el correo/usuario.
// Diagnóstico: solo lee. Reparación: enlaza perfiles por accountId, corrige correos/claves de perfiles
// enlazados a una cuenta cuyo correo cambió, recalcula ocupados reales y marca accountId.
// Correrlo dos veces seguidas debe dar 0 cambios la segunda vez (salvo datos nuevos).
function transformarEnlacesCliente(client, ctx) {
  const stats = { perfiles: 0, sinEnlace: 0, enlazados: 0, correoActualizado: 0, enlacesRotos: 0, huerfanos: [] };
  const servicios = Array.isArray(client.servicios) ? client.servicios : [];
  let changed = false;
  const next = servicios.map((s) => {
    if (!s || typeof s !== "object") return s;
    const plat = canonPlatform(s.plataforma);
    if (!ctx.plataformasConBodega.has(plat)) return s;
    const perfiles = Array.isArray(s.perfiles) && s.perfiles.length ? s.perfiles : null;
    const lista = perfiles || [s];
    let local = false;
    const nuevos = lista.map((p) => {
      const correo = String(p?.correo || s.correo || "");
      if (!normEmail(correo)) return p;
      stats.perfiles++;
      const actual = String(p?.inventarioId || (perfiles ? "" : s.inventarioId) || "").trim();
      const enlazada = actual ? ctx.cuentaPorId.get(actual) : null;
      if (actual && !enlazada) stats.enlacesRotos++;
      const porCorreo = ctx.cuentaPorClave.get(accountKey(s.plataforma, correo));
      if (enlazada && canonPlatform(enlazada.plataforma) === plat && (!porCorreo || porCorreo.id === enlazada.id)) {
        if (normEmail(enlazada.correo) === normEmail(correo)) return p;
        // Enlazado por ID pero con el correo viejo (y ese correo ya no es de otra cuenta): la cuenta manda.
        stats.correoActualizado++; local = true;
        const copia = { ...p, correo: String(enlazada.correo || "").trim() };
        if (enlazada.clave != null && String(enlazada.clave).trim() && !s.sinClave && s.maxPlayer !== true) copia.clave = String(enlazada.clave).trim();
        return copia;
      }
      const esperada = porCorreo;
      if (!esperada) {
        if (!actual) stats.sinEnlace++;
        stats.huerfanos.push({ plataforma: String(s.plataforma || ""), correo, cliente: String(client.nombrePerfil || client.nombre || "") });
        return p;
      }
      if (!actual) stats.sinEnlace++;
      stats.enlazados++; local = true;
      return { ...p, inventarioId: esperada.id };
    });
    if (!local) return s;
    changed = true;
    if (perfiles) {
      const principal = nuevos[0] || {};
      return { ...s, perfiles: nuevos, inventarioId: principal.inventarioId || s.inventarioId || "",
        correo: principal.correo || s.correo || "", ...(principal.clave != null ? { clave: principal.clave } : {}) };
    }
    return { ...s, ...nuevos[0] };
  });
  return { changed, servicios: next, stats };
}

export async function auditarInventario(db, { aplicar = false, usuario = "" } = {}) {
  const invSnap = await db.collection("inventario").get();
  const cuentas = invSnap.docs.map((d) => ({ ...(d.data() || {}), id: d.id }));
  const porClave = new Map();
  cuentas.forEach((c) => {
    if (!normEmail(c.correo)) return;
    const k = accountKey(c.plataforma, c.correo);
    if (!porClave.has(k)) porClave.set(k, []);
    porClave.get(k).push(c.id);
  });
  const duplicados = [...porClave.entries()].filter(([, ids]) => ids.length > 1).map(([clave, ids]) => ({ clave, ids }));
  const idsDuplicados = new Set(duplicados.flatMap((d) => d.ids));
  const ctx = {
    cuentaPorId: new Map(cuentas.map((c) => [c.id, c])),
    cuentaPorClave: new Map(cuentas.filter((c) => normEmail(c.correo) && !idsDuplicados.has(c.id)).map((c) => [accountKey(c.plataforma, c.correo), c])),
    plataformasConBodega: new Set(cuentas.map((c) => canonPlatform(c.plataforma)).filter(Boolean))
  };
  const total = { perfiles: 0, sinEnlace: 0, enlazados: 0, correoActualizado: 0, enlacesRotos: 0, huerfanos: 0 };
  const ejemplosHuerfanos = [];
  const fichasACorregir = [];
  for await (const docs of clientPages(db)) for (const doc of docs) {
    const client = doc.data() || {};
    if (String(client.consolidadoEn || "").trim()) continue;
    const r = transformarEnlacesCliente(client, ctx);
    for (const k of ["perfiles", "sinEnlace", "enlazados", "correoActualizado", "enlacesRotos"]) total[k] += r.stats[k];
    total.huerfanos += r.stats.huerfanos.length;
    for (const h of r.stats.huerfanos) if (ejemplosHuerfanos.length < 30) ejemplosHuerfanos.push({ clienteId: doc.id, ...h });
    if (r.changed) fichasACorregir.push(doc.ref);
  }
  let fichasCorregidas = 0;
  if (aplicar) {
    for (const ref of fichasACorregir) {
      const ok = await db.runTransaction(async (tx) => {
        const snap = await tx.get(ref);
        if (!snap.exists) return false;
        const r = transformarEnlacesCliente(snap.data() || {}, ctx);
        if (!r.changed) return false;
        tx.update(ref, { servicios: r.servicios, updatedAt: new Date().toISOString() });
        return true;
      });
      if (ok) fichasCorregidas++;
    }
  }
  // Recalcular cupos (después de enlazar, para que el conteo use los enlaces nuevos).
  const cuentasConciliables = cuentas.filter((c) => normEmail(c.correo) && !idsDuplicados.has(c.id));
  const diag = await reconciliarInventario(db, cuentasConciliables, { soloDiagnostico: true });
  const cuentasConCambios = diag.filter((d) => d.cambios);
  let cuentasCorregidas = 0;
  if (aplicar && cuentasConCambios.length) {
    const ids = new Set(cuentasConCambios.map((d) => d.id));
    const res = await reconciliarInventario(db, cuentasConciliables.filter((c) => ids.has(c.id)));
    cuentasCorregidas = res.length;
  }
  const resumen = {
    modo: aplicar ? "reparacion" : "diagnostico",
    cuentas: cuentas.length,
    cuentasSinAccountId: cuentas.filter((c) => c.accountId !== c.id).length,
    cuentasDuplicadas: duplicados,
    capacidadIncoherente: cuentas.filter((c) => !(Number(c.capacidad) > 0)).map((c) => ({ id: c.id, plataforma: c.plataforma || "", correo: c.correo || "" })),
    sobreasignadas: diag.filter((d) => d.sobreasignada).map((d) => ({ id: d.id, plataforma: d.plataforma, correo: d.correo, ocupados: d.ocupadosReales, capacidad: d.capacidad })),
    cuentasConConteoIncorrecto: cuentasConCambios.length,
    perfilesFaltantesEnBodega: diag.reduce((s, d) => s + d.agregados, 0),
    perfilesSobrantesEnBodega: diag.reduce((s, d) => s + d.retirados, 0),
    perfilesEnFichas: total.perfiles,
    perfilesSinAccountId: total.sinEnlace,
    perfilesAEnlazar: total.enlazados,
    perfilesConCorreoViejo: total.correoActualizado,
    enlacesRotos: total.enlacesRotos,
    clientesHuerfanos: total.huerfanos,
    ejemplosHuerfanos,
    ejemplos: cuentasConCambios.slice(0, 30),
    fichasCorregidas, cuentasCorregidas
  };
  if (aplicar) {
    await db.collection("auditoria_eventos").add({ tipo: "inventario_reparado", usuario: String(usuario || "sublicuentas"),
      resumen: { fichasCorregidas, cuentasCorregidas, perfilesAEnlazar: total.enlazados, perfilesConCorreoViejo: total.correoActualizado,
        cuentasDuplicadas: duplicados.length, clientesHuerfanos: total.huerfanos }, createdAt: new Date().toISOString() });
  }
  return resumen;
}

function refreshAccountFicha(service) {
  if (!service.fichaTexto) return service;
  const profiles = Array.isArray(service.perfiles) && service.perfiles.length ? service.perfiles : [service];
  let text = String(service.fichaTexto);
  const replace = (labels, field) => {
    const regex = new RegExp(`^([ \\t]*\\*?[^\\p{L}\\p{N}\\n]{0,8}(?:${labels})[ \\t]*:[ \\t]*)([^*\\n]*?)([ \\t]*\\*?[ \\t]*)$`, "gimu");
    if ([...text.matchAll(regex)].length !== profiles.length) return;
    let index = 0;
    text = text.replace(regex, (match, start, old, end) => {
      const p = profiles[index++];
      const value = p[field] ?? service[field];
      if (value == null || /[\r\n*]/.test(String(value))) return match;
      return `${start}${value}${end}`;
    });
  };
  replace("Correo|Usuario", "correo");
  if (!service.sinClave && service.maxPlayer !== true) replace("Contraseña|Contrasena|Clave", "clave");
  return {...service, fichaTexto:text};
}

async function inspectOrUpdateAccountServices(db, options = {}) {
  const platform = canonPlatform(options.platform);
  const oldEmail = normEmail(options.oldEmail);
  if (!platform || !oldEmail) return { references: 0, documents: 0, updated: 0 };
  if (!options.countOnly && !options.emailProvided && !options.passwordProvided) return { references: 0, documents: 0, updated: 0 };
  const assignments = (Array.isArray(options.assignments) ? options.assignments : []).map((item) => ({
    clientId: String(item?.clienteId || item?.clientId || "").trim(),
    compraId: String(item?.compraId || "").trim(),
    perfilId: String(item?.perfilId || "").trim()
  })).filter((item) => item.clientId || item.compraId || item.perfilId);
  let references = 0, documents = 0, updated = 0;
  const transform = (data, clientId) => {
    let localReferences = 0, localUpdated = 0;
    const services = Array.isArray(data.servicios) ? data.servicios : [];
    const linkedToClient = assignments.filter((item) => !item.clientId || item.clientId === clientId);
    let changed = false;
    const next = services.map((service) => {
      if (canonPlatform(service && service.plataforma) !== platform) return service;
      const perfiles = Array.isArray(service?.perfiles) ? service.perfiles : [];
      const compraId = String(service?.compraId || "").trim();
      const serviceLinked = linkedToClient.some((item) =>
        (item.compraId && compraId && item.compraId === compraId) ||
        (item.perfilId && perfiles.some((perfil) => String(perfil?.perfilId || perfil?.id || "").trim() === item.perfilId))
      );
      if (perfiles.length) {
        let profileChanged = false;
        const nextProfiles = perfiles.map((perfil) => {
          // En fichas antiguas `perfil.correo` suele existir como cadena vacía.
          // Con `??` esa cadena impedía heredar `service.correo`, por lo que la
          // clave cambiaba en Bodega pero nunca llegaba a la URL del cliente.
          const inheritedEmail = perfil?.correo || service?.correo || "";
          const perfilId = String(perfil?.perfilId || perfil?.id || "").trim();
          // Una compra puede incluir varios correos. Su ID NO identifica la
          // cuenta de todos los perfiles. Un correo explícito distinto manda.
          const profileLinked = linkedToClient.some((item) => item.perfilId && perfilId && item.perfilId === perfilId);
          const accountLinked = options.accountId && perfil?.inventarioId === options.accountId &&
            normEmail(inheritedEmail) === normEmail(options.emailProvided ? options.newEmail : options.oldEmail);
          if (!accountLinked && normEmail(inheritedEmail) !== oldEmail && !(profileLinked && !normEmail(inheritedEmail))) return perfil;
          localReferences++;
          if (options.countOnly) return perfil;
          const copy = { ...(perfil || {}) };
          if (options.accountId) copy.inventarioId = options.accountId;
          if (options.emailProvided) copy.correo = String(options.newEmail || "").trim();
          if (options.passwordProvided) copy.clave = String(options.newPassword == null ? "" : options.newPassword).trim();
          profileChanged = true;localUpdated++;
          return copy;
        });
        if (!profileChanged) return service;
        const copy = { ...service, perfiles: nextProfiles, updatedAt: new Date().toISOString() };
        const principal = nextProfiles[0] || {};
        copy.correo = principal.correo || copy.correo || "";
        copy.clave = principal.clave != null ? String(principal.clave) : String(copy.clave || "");
        changed = true;
        return refreshAccountFicha(copy);
      }
      const alreadyUpdated = options.accountId && service?.inventarioId === options.accountId &&
        normEmail(service?.correo) === normEmail(options.emailProvided ? options.newEmail : options.oldEmail);
      const matches = alreadyUpdated || normEmail(service && service.correo) === oldEmail || (serviceLinked && !normEmail(service?.correo));
      if (!matches) return service;
      localReferences++;
      if (options.countOnly) return service;
      const copy = { ...service };
      if (options.accountId) copy.inventarioId = options.accountId;
      if (options.emailProvided) copy.correo = String(options.newEmail || "").trim();
      if (options.passwordProvided) copy.clave = String(options.newPassword == null ? "" : options.newPassword).trim();
      copy.updatedAt = new Date().toISOString();
      changed = true;localUpdated++;
      return refreshAccountFicha(copy);
    });
    return { references:localReferences, updated:localUpdated, documents:changed ? 1 : 0, servicios:next };
  };
  for await (const docs of clientPages(db)) for (const doc of docs) {
    const preview = transform(doc.data() || {}, doc.id);
    const result = !preview.documents ? preview : await db.runTransaction(async tx => {
      const latest = await tx.get(doc.ref);
      const current = transform(latest.data() || {}, doc.id);
      if (current.documents) tx.update(doc.ref, {servicios:current.servicios, updatedAt:new Date().toISOString()});
      return current;
    });
    references += result.references; updated += result.updated; documents += result.documents;
  }
  return { references, documents, updated };
}

export default async function handler(req, res) {
  if (req.method !== "POST")
    return res.status(200).json({ ok: true, version: 7, msg: "inventario v7 activo (Sacar seguro + claves enlazadas a fichas + Stella TV). Usá POST." });

  const { accion, docId, correo, clave, plataforma, capacidad, clienteIndex, nombreCliente, slot, confirmarCorreo, nuevoNombre, nuevoPin, nuevoTelefono, url, tipoEntrega } = req.body || {};

  try {
    const db = getApp().firestore();
    const authUser = await requireFirebaseUser(req, res);
    if (!authUser) return;
    // Lectura de URLs de TV Digital: cualquier usuario con sesión (las entregas las necesitan).
    if (accion === "tvUrls") {
      return res.status(200).json({ ok: true, urls: await tvDigital.leerUrlsTv(db) });
    }
    // R187 · Catálogo de planes de TV Digital: lo leen todos los que venden (Web, APK y bot ven las mismas tarifas).
    if (accion === "planesTv") return res.status(200).json({ ok: true, planes: await planesTv.leerPlanesTv(db) });
    const usrTv = String(authUser.usuario || "").toLowerCase();
    const rolTv = String(authUser.role || "").toLowerCase();
    const editorTv = ["admin", "administrador", "sublicuentas", "owner"].includes(rolTv) || ["sublicuentas", "naara", "relojes", "libni"].includes(usrTv); // R187: editan tarifas, Baúl y URLs
    if (["guardarPrecioPlanTv", "baulGuardarEnlace", "baulActivarEnlace", "baulEliminarEnlace", "activarTvUrl", "eliminarTvUrl"].includes(accion) && !editorTv)
      return res.status(403).json({ ok: false, error: "Solo Sublicuentas o Relojes pueden editar tarifas, el Baúl y las URLs de TV Digital." });
    try {
      if (accion === "guardarPrecioPlanTv") return res.status(200).json({ ok: true, ...(await planesTv.guardarPrecioPlan(db, { plataforma: "icomplay", pantallas: req.body.pantallas, meses: req.body.meses, precio: req.body.precio, usuario: usrTv })), planes: await planesTv.leerPlanesTv(db, { fresco: true }) });
      if (accion === "baulGuardarEnlace") { const r = await baulApks.guardarEnlace(db, req.body.enlace || {}, usrTv); return res.status(200).json({ ...r, baul: await baulApks.leerBaul(db, { fresco: true }) }); }
      if (accion === "baulActivarEnlace") { const r = await baulApks.activarEnlace(db, String(req.body.id || ""), req.body.activo === true, usrTv); return res.status(200).json({ ...r, baul: await baulApks.leerBaul(db, { fresco: true }) }); }
      if (accion === "baulEliminarEnlace") { const r = await baulApks.eliminarEnlace(db, String(req.body.id || ""), usrTv); return res.status(200).json({ ...r, baul: await baulApks.leerBaul(db, { fresco: true }) }); }
      if (accion === "activarTvUrl") return res.status(200).json({ ok: true, ...(await tvDigital.activarUrlTv(db, { proveedor: req.body.proveedor, activo: req.body.activo === true, usuario: usrTv })), urls: await tvDigital.leerUrlsTv(db, { fresco: true }) });
      if (accion === "eliminarTvUrl") return res.status(200).json({ ok: true, ...(await tvDigital.eliminarUrlTv(db, { proveedor: req.body.proveedor, usuario: usrTv })), urls: await tvDigital.leerUrlsTv(db, { fresco: true }) });
    } catch (e) { return res.status(200).json({ ok: false, error: e.message }); }

    // R162: Control Maestro / Bodega según lo que Sublicuentas active o desactive a cada usuario.
    const permisosCtx = await PERMISOS.contexto(db, authUser);
    // R300 · Cruce de correos: ¿qué correos de la lista tienen clientes conectados y de quién son? Solo lectura, sin claves.
    if (accion === "cruceCorreos") {
      const porDef = (PERMISOS.porDefecto && PERMISOS.porDefecto(authUser)) || {};
      const puede = editorTv || rolTv === "auditor" || /magdiel|geisell/.test(usrTv) || PERMISOS.aplicar(permisosCtx, "auditoria", !!porDef.auditoria);
      if (!puede) return res.status(403).json({ ok: false, error: "No tiene acceso a Auditoría." });
      try { return res.status(200).json(await cruce.cruceCorreos(db, req.body.correos || req.body.texto || "")); }
      catch (e) { return res.status(200).json({ ok: false, error: String(e?.message || e).slice(0, 200) }); }
    }
    // R187 · Baúl de APKs: módulo propio (lo activa Sublicuentas por usuario). Solo lectura aquí.
    if (accion === "baulApks" || accion === "tvUrlsHistorial") {
      if (!(editorTv || PERMISOS.aplicar(permisosCtx, "baul-apks", !!(PERMISOS.porDefecto && PERMISOS.porDefecto(authUser) || {})["baul-apks"]))) return res.status(403).json({ ok: false, error: "No tiene acceso al Baúl de APKs." });
      if (accion === "tvUrlsHistorial") return res.status(200).json({ ok: true, urls: await tvDigital.leerUrlsTv(db), historial: editorTv ? await tvDigital.historialUrlsTv(db) : [] });
      const baul = await baulApks.leerBaul(db);
      return res.status(200).json({ ok: true, editor: editorTv, version: baul.version, plataformas: baulApks.PLATAFORMAS, dispositivos: baulApks.DISPOSITIVOS, metodos: baulApks.METODOS, apps: baul.apps,
        vistas: baulApks.PLATAFORMAS.map((p) => baulApks.vistaPlataforma(baul, p.id, { incluirInactivos: editorTv })), ...(editorTv ? { enlaces: baul.enlaces } : {}), aviso: baulApks.AVISO_INSTALACION });
    }
    // R188 · Spotify Familiar: solo personal con permiso (editores o módulo «spotify-familias»). Todo se valida y audita aquí.
    if (/^spotify[A-Z]/.test(accion)) {
      if (!(editorTv || PERMISOS.aplicar(permisosCtx, "spotify-familias", !!(PERMISOS.porDefecto && PERMISOS.porDefecto(authUser) || {})["spotify-familias"]))) return res.status(403).json({ ok: false, error: "No tiene acceso a Spotify Familiar." });
      const u = String(authUser.usuario || authUser.uid || "");
      const adminMadres = spotifyFam.esAdministradorMadres(authUser); // R196o · crear/administrar madres: solo Sublicuentas
      if (accion === "spotifyCrear" && !adminMadres) return res.status(403).json({ ok: false, error: "Solo Sublicuentas puede crear cuentas madre de Spotify." });
      if (accion === "spotifyEliminarCuenta" && !adminMadres) return res.status(403).json({ ok: false, error: "Solo Sublicuentas puede eliminar cuentas madre de Spotify." }); // R260
      if (accion === "spotifyEliminarCorreo" && !adminMadres) return res.status(403).json({ ok: false, error: "Solo Sublicuentas puede eliminar correos de Spotify Familiar." }); // R196p
      // R196o · Sin «Mover» ni «Desvincular»: el espacio se libera solo con «No renovó» o al quitar el servicio en la ficha.
      if (accion === "spotifyMover" || accion === "spotifyDesvincular") return res.status(410).json({ ok: false, error: "Ya no se usa: el espacio se libera solo con «No renovó» o al quitar el servicio en la ficha." });
      try {
        if (accion === "spotifyFamilias") return res.status(200).json({ ok: true, puedeAdministrar: adminMadres, capacidad: spotifyFam.CAPACIDAD, familias: (await spotifyFam.listarFamilias(db)).filter((f) => f.estado !== "inactiva") });
        if (accion === "spotifyResolver") return res.status(200).json({ ok: true, familia: await spotifyFam.resolverCorreo(db, req.body.correo) });
        if (accion === "spotifyBuscar") return res.status(200).json({ ok: true, servicios: await spotifyFam.buscarServiciosSpotify(db, String(req.body.q || "")) });
        if (accion === "spotifyCrear") return res.status(200).json({ ok: true, familia: await spotifyFam.crearFamilia(db, { madreCorreo: req.body.madreCorreo, nota: req.body.nota, usuario: u }) });
        if (accion === "spotifyVincular") return res.status(200).json({ ok: true, familia: await spotifyFam.vincularInvitado(db, { familiaId: req.body.familiaId, correo: req.body.correo, clienteId: req.body.clienteId, compraId: req.body.compraId, usuario: u }) });
        // R196 · Control Maestro › Spotify Premium Familiar (5 espacios por correo; cliente y vencimiento leídos de la ficha)
        // R196r · Control Maestro › Spotify Familiar: verificar por correo, revisar/incidencia y re-sincronizar Bodega (solo lectura de membresías).
        if (accion === "spotifyVerificar") return res.status(200).json({ ok: true, verificacion: await spotifyFam.verificarFamilia(db, req.body.familiaId) });
        if (accion === "spotifyRevisarFamilia") return res.status(200).json({ ok: true, ...(await spotifyFam.guardarRevisionFamilia(db, { familiaId: req.body.familiaId, resultado: req.body.resultado, nota: req.body.nota, huella: req.body.huella, usuario: u })) });
        if (accion === "spotifyResincronizar") { await spotifyFam.sincronizarBodega(db, String(req.body.familiaId || "")); return res.status(200).json({ ok: true, verificacion: await spotifyFam.verificarFamilia(db, req.body.familiaId) }); }
        if (accion === "spotifyPanel") { try { await spotifyFam.sincronizarTodo(db); } catch (_) {} /* R196g · Bodega al día */ const hoy = new Date(Date.now() - 6 * 3600000).toISOString().slice(0, 10); return res.status(200).json({ ok: true, hoy, puedeAdministrar: adminMadres, capacidad: spotifyFam.CAPACIDAD, familias: await spotifyFam.panelFamilias(db, { hoy }) }); }
        if (accion === "spotifyVincularEspacio") return res.status(200).json({ ok: true, familia: await spotifyFam.vincularInvitado(db, { familiaId: req.body.familiaId, correo: req.body.correo, clienteId: req.body.clienteId, compraId: req.body.compraId, pendiente: req.body.pendiente === true, posicion: Number(req.body.posicion) || 0, usuario: u }) });
        // R196m · Alta directa por correo dentro de la cuenta madre (1 correo + Agregar, sin listas de cuentas).
        if (accion === "spotifyAgregarCorreo") return res.status(200).json({ ok: true, ...(await spotifyFam.agregarPorCorreo(db, { familiaId: req.body.familiaId, correo: req.body.correo, posicion: Number(req.body.posicion) || 0, clienteId: String(req.body.clienteId || ""), compraId: String(req.body.compraId || ""), usuario: u })) });
        if (accion === "spotifyCambiarCorreo") return res.status(200).json({ ok: true, ...(await spotifyFam.cambiarCorreo(db, { correoActual: req.body.correoActual, correoNuevo: req.body.correoNuevo, usuario: u })) });
        if (accion === "spotifyVincularFicha") return res.status(200).json({ ok: true, ...(await spotifyFam.vincularFicha(db, { correo: req.body.correo, clienteId: req.body.clienteId, compraId: req.body.compraId, usuario: u })) });
        if (accion === "spotifyMarcar") return res.status(200).json({ ok: true, ...(await spotifyFam.marcarMiembro(db, { correo: req.body.correo, estadoInvitacion: req.body.estadoInvitacion, retiroPendiente: req.body.retiroPendiente === false ? false : undefined /* R196o · no hay marca manual de retiro */, usuario: u })) });
        if (accion === "spotifyEliminarCorreo") return res.status(200).json({ ok: true, ...(await spotifyFam.eliminarCorreo(db, { familiaId: req.body.familiaId, correo: req.body.correo, usuario: u, motivo: "manual" })) }); // R196p
        if (accion === "spotifyEliminarCuenta") { const r = await spotifyFam.eliminarCuenta(db, { familiaId: req.body.familiaId, usuario: u, confirmo: req.body.confirmo === true }); try { await spotifyFam.sincronizarBodega(db, String(req.body.familiaId || "")); } catch (_) {} return res.status(200).json({ ok: true, ...r }); } // R260 · solo cuenta vacía
        if (accion === "spotifyConfirmarRetiro") return res.status(200).json({ ok: true, ...(await spotifyFam.confirmarRetiroExterno(db, { familiaId: req.body.familiaId, correo: req.body.correo, usuario: u })) }); // R196o
        if (accion === "spotifyLiberar") return res.status(200).json({ ok: true, ...(await spotifyFam.liberarEspacio(db, { correo: req.body.correo, confirmoRetiro: req.body.confirmoRetiro === true, usuario: u })) });
      } catch (e) { return res.status(200).json({ ok: false, error: String(e?.message || e) }); }
      return res.status(400).json({ ok: false, error: "Acción de Spotify desconocida." });
    }
    const puedeInventario = PERMISOS.aplicar(permisosCtx, "control-maestro", isAdminUser(authUser)) || permisosCtx.overrides?.bodega === true;
    if (!puedeInventario) {
      return res.status(403).json({ ok: false, error: "No tiene permiso para modificar el inventario." });
    }

    // R196u · HBO Platinum 5 / Standard 3 (PDF v2.0 · 06): ver = quien puede inventario; cambiar plan = Sublicuentas o permiso «hbo-planes».
    if (/^hbo[A-Z]/.test(accion)) {
      const usr = String(authUser.usuario || authUser.uid || "");
      const adminHbo = spotifyFam.esAdministradorMadres(authUser) || permisosCtx.overrides?.["hbo-planes"] === true;
      try {
        if (accion === "hboResumen") return res.status(200).json({ ok: true, puedeEditar: adminHbo, planes: hboPlanes.PLANES, ...(await hboPlanes.resumenHbo(db)) });
        if (accion === "hboDiagnostico") { if (!adminHbo) return res.status(403).json({ ok: false, error: "Solo Sublicuentas ve el diagnóstico HBO." }); return res.status(200).json(await hboPlanes.diagnosticoHbo(db)); } // R196v · solo lectura
        if (accion === "hboPlan" || accion === "hboCapacidad") { // R196z3 · plan y/o capacidad por cuenta (excepción confirmada por el administrador)
          if (!adminHbo) return res.status(403).json({ ok: false, error: "Solo Sublicuentas (o un perfil autorizado) cambia el plan o la capacidad HBO." });
          const args = { inventarioId: docId, capacidad: req.body.capacidad ?? null, autorizarExcepcion: req.body.autorizarExcepcion === true, motivo: String(req.body.motivo || "").slice(0, 160), usuario: usr, origen: String(req.body.origen || "web").slice(0, 10) };
          if (accion === "hboCapacidad") return res.status(200).json(await hboPlanes.editarCapacidad(db, args));
          const rp = await hboPlanes.cambiarPlan(db, { ...args, plan: req.body.plan });
          if (rp.ok && !rp.yaEstaba) { try { rp.ventasSincronizadas = (await hboPlanes.sincronizarPlanVentas(db, { inventarioId: docId, usuario: usr, origen: args.origen })).ventas; } catch (e) { rp.avisoVentas = "El plan quedó guardado en la cuenta; las ventas ligadas se sincronizarán al reintentar."; } } // R196z4
          return res.status(200).json(rp);
        }
      } catch (e) { return res.status(200).json({ ok: false, error: String(e?.message || e).slice(0, 300), code: e?.code || "", capacidadSugerida: e?.capacidadSugerida ?? null, plan: e?.plan || "" }); }
      return res.status(200).json({ ok: false, error: "Acción HBO desconocida." });
    }

    // R208 · Netflix Premium: correos de los miembros extra (VIP propios) de esta cuenta madre y a quién están asignados.
    // Solo lectura y SIN costos (lo financiero se ve en Finanzas).
    if (accion === "extrasDeMadre") {
      try {
        const m = await db.collection("inventario").doc(String(docId || "")).get(); if (!m.exists) return res.status(200).json({ ok: true, extras: [] });
        const correoM = String((m.data() || {}).correo || "").trim().toLowerCase();
        const nc = (v) => String(v || "").replace(/\s+/g, "").toLowerCase();
        const fin = (await db.collection("fin_vip_extras").get()).docs.map((x) => ({ id: x.id, ...(x.data() || {}) }))
          .filter((x) => !["reemplazado", "vinculado", "baja"].includes(String(x.estadoSeguimiento || "")) && (x.madreId === m.id || (correoM && nc(x.madreCorreo) === correoM)));
        const vip = (await db.collection("inventario").where("plataforma", "==", "vipnetflix").get()).docs.map((x) => ({ id: x.id, ...(x.data() || {}) }))
          .filter((u) => correoM && nc(u.cuentaMadre || u.madre || u.correoMadre || u.madreCorreo) === correoM);
        const out = new Map();
        for (const x of fin) out.set(nc(x.correo), { correo: nc(x.correo), cliente: (x.asignacionesTelegram || []).map((t) => t.nombre).filter(Boolean).join(", "), enBodega: !x.sinInventario });
        for (const u of vip) { const cl = (Array.isArray(u.clientes) ? u.clientes : []).map((c) => c && c.nombre).filter(Boolean).join(", "); out.set(nc(u.correo), { correo: nc(u.correo), cliente: cl || (out.get(nc(u.correo)) || {}).cliente || "", enBodega: true }); }
        for (const x of fin) { const u = vip.find((y) => nc(y.correo) === nc(x.correo)); if (!u && x.cmId) { const s2 = await db.collection("inventario").doc(x.cmId).get(); if (s2.exists) { const cl = ((s2.data() || {}).clientes || []).map((c) => c && c.nombre).filter(Boolean).join(", "); const e = out.get(nc(x.correo)); if (e && cl) e.cliente = cl; } } }
        return res.status(200).json({ ok: true, extras: [...out.values()].sort((a, b) => a.correo.localeCompare(b.correo)) });
      } catch (e) { return res.status(200).json({ ok: false, error: String(e?.message || e).slice(0, 200) }); }
    }

    // R206 · Disney Premium con ESPN ↔ sin ESPN (misma cuenta, mismo id). Mismo permiso que el plan HBO.
    if (accion === "disneyTipo") {
      const usr = String(authUser.usuario || authUser.uid || "");
      const adminTipo = spotifyFam.esAdministradorMadres(authUser) || permisosCtx.overrides?.["hbo-planes"] === true || permisosCtx.overrides?.["tipo-cuenta"] === true;
      if (!adminTipo) return res.status(403).json({ ok: false, error: "Solo Sublicuentas (o un perfil autorizado) cambia el tipo de cuenta." });
      try {
        const origen = String(req.body.origen || "web").slice(0, 10);
        const r = await disneyTipo.cambiarTipo(db, { inventarioId: docId, tipo: req.body.tipo, autorizarExcepcion: req.body.autorizarExcepcion === true, motivo: String(req.body.motivo || "").slice(0, 160), usuario: usr, origen });
        if (r.ok && !r.yaEstaba) { try { r.ventasSincronizadas = (await disneyTipo.sincronizarVentas(db, { inventarioId: docId, usuario: usr, origen })).ventas; } catch (e) { r.avisoVentas = "El tipo quedó guardado en la cuenta; las ventas ligadas se sincronizan al reintentar."; } }
        return res.status(200).json(r);
      } catch (e) { return res.status(200).json({ ok: false, error: String(e?.message || e).slice(0, 300), code: e?.code || "", capacidadSugerida: e?.capacidadSugerida ?? null, tipo: e?.tipo || "" }); }
    }

    // R196u · Hogar de Netflix Premium (PDF v2.0 · 03): ver = quien puede inventario; asignar/quitar = Sublicuentas o permiso «hogar-netflix».
    if (/^hogar[A-Z]/.test(accion)) {
      const usr = String(authUser.usuario || authUser.uid || "");
      const adminHogar = spotifyFam.esAdministradorMadres(authUser) || permisosCtx.overrides?.["hogar-netflix"] === true;
      try {
        if (accion === "hogarVer") return res.status(200).json({ ...(await netflixHogar.consultaHogar(db, { inventarioId: docId })), puedeEditar: adminHogar }); // R196v · misma consulta que APK y Telegram
        if (accion === "hogarDiagnostico") { if (!adminHogar) return res.status(403).json({ ok: false, error: "Solo Sublicuentas ve el diagnóstico de Hogar." }); return res.status(200).json(await netflixHogar.diagnosticoHogar(db)); } // R196v · solo lectura
        if (accion === "hogarPendientes") return res.status(200).json({ ok: true, pendientes: await netflixHogar.hogaresPendientes(db) });
        if (!adminHogar) return res.status(403).json({ ok: false, error: "Solo Sublicuentas (o un perfil autorizado) asigna el Hogar." });
        if (accion === "hogarAsignar") return res.status(200).json(await netflixHogar.asignarHogar(db, { inventarioId: docId, clienteId: req.body.clienteId, compraId: req.body.compraId, perfilId: req.body.perfilId, confirmarReemplazo: req.body.confirmarReemplazo === true, usuario: usr, origen: String(req.body.origen || "web").slice(0, 10) }));
        if (accion === "hogarQuitar") return res.status(200).json(await netflixHogar.quitarHogar(db, { inventarioId: docId, usuario: usr }));
      } catch (e) { return res.status(200).json({ ok: false, error: String(e?.message || e).slice(0, 220), code: e?.code || "" }); }
      return res.status(200).json({ ok: false, error: "Acción de Hogar desconocida." });
    }

    // R196u · Bodega Netflix VIP (PDF v2.0 · 01/02). Lotes y estados: solo Sublicuentas o quien tenga el permiso explícito
    // «bodega-vip»; listar/asignar: quien ya puede modificar inventario. Nunca se devuelven claves.
    if (/^vip[A-Z]/.test(accion)) {
      const usr = String(authUser.usuario || authUser.uid || "");
      const adminVip = spotifyFam.esAdministradorMadres(authUser) || permisosCtx.overrides?.["bodega-vip"] === true;
      if (["vipPrevisualizar", "vipImportar", "vipEstado", "vipPin"].includes(accion) && !adminVip) return res.status(403).json({ ok: false, error: "Solo Sublicuentas (o un perfil autorizado) carga lotes VIP." });
      try {
        if (accion === "vipListar") return res.status(200).json({ ok: true, puedeCargar: adminVip, proveedores: bodegaVip.PROVEEDORES, ...(await bodegaVip.listar(db, { estado: String(req.body.estado || "") })) });
        if (accion === "vipPrevisualizar") return res.status(200).json({ ok: true, ...(await bodegaVip.previsualizar(db, String(req.body.texto || ""))) });
        if (accion === "vipImportar") return res.status(200).json({ ok: true, ...(await bodegaVip.importar(db, { texto: String(req.body.texto || ""), proveedor: req.body.proveedor, lote: req.body.lote, costoUsdt: req.body.costoUsdt, vencimientoProveedor: req.body.vencimientoProveedor, usuario: usr, origen: "web" })) });
        if (accion === "vipAsignar") return res.status(200).json(await bodegaVip.asignar(db, { inventarioId: req.body.inventarioId, clienteId: req.body.clienteId, compraId: req.body.compraId, nombre: req.body.nombre, usuario: usr, origen: String(req.body.origen || "web").slice(0, 10) }));
        if (accion === "vipPin") return res.status(200).json(await bodegaVip.guardarPin(db, { inventarioId: req.body.inventarioId, pin: req.body.pin, usuario: usr, origen: String(req.body.origen || "web").slice(0, 10) })); // R196u · PIN opcional (no se devuelve el valor)
        if (accion === "vipEstado") return res.status(200).json(await bodegaVip.marcarEstado(db, { inventarioId: req.body.inventarioId, estado: req.body.estado, nota: req.body.nota, usuario: usr }));
      } catch (e) { return res.status(200).json({ ok: false, error: String(e?.message || e).slice(0, 200) }); }
      return res.status(200).json({ ok: false, error: "Acción VIP desconocida." });
    }

    // R196n · Cuentas de Bodega dadas de baja (hoy: desde el bot de Telegram, que las pasa a la Papelera de Integridad aunque
    // tengan clientes vinculados). Es el MISMO registro compartido (papelera_operaciones · kind inventario_cuenta · status
    // deleted), identificado por el ID interno estable de la cuenta. Control Maestro lo usa para no volver a mostrarla como
    // activa a partir de los servicios de los clientes. Restaurar desde la Papelera la devuelve sola (status «restored»).
    if (accion === "cuentasBaja") {
      const snap = await db.collection("papelera_operaciones").where("kind", "==", "inventario_cuenta").limit(3000).get();
      const ms = (v) => (v && typeof v.toMillis === "function" ? v.toMillis() : Date.parse(v || "") || 0);
      const cuentas = snap.docs.map((d) => ({ id: d.id, ...(d.data() || {}) }))
        .filter((x) => x.status === "deleted" && x.source && x.source.collection === "inventario" && x.source.id)
        .map((x) => ({ inventarioId: String(x.source.id), plataforma: String((x.snapshot || {}).plataforma || ""), correo: String((x.snapshot || {}).correo || "").trim().toLowerCase(),
          eliminadoAtMs: ms(x.deletedAt) || Number(x.deletedAtMs || 0) || 0, por: String((x.actor || {}).name || (x.actor || {}).userId || "").slice(0, 60), origen: String((x.actor || {}).source || "").slice(0, 30) }));
      return res.status(200).json({ ok: true, cuentas });
    }
    const usuarioAccion = String(authUser.usuario || authUser.uid || "sublicuentas");

    // Diagnóstico (solo lee) y reparación idempotente de Bodega ↔ fichas.
    if (accion === "diagnosticarInventario" || accion === "repararInventario") {
      const resumen = await auditarInventario(db, { aplicar: accion === "repararInventario", usuario: usuarioAccion });
      return res.status(200).json({ ok: true, resumen });
    }
    // URLs de TV Digital editables (proveedor). La APK y el portal las leen al momento de entregar.
    if (accion === "guardarTvUrl") {
      try {
        const out = await tvDigital.guardarUrlTv(db, { proveedor: req.body.proveedor, url, nombre: req.body.nombre, usuario: usuarioAccion });
        return res.status(200).json({ ok: true, ...out });
      } catch (e) { return res.status(200).json({ error: e.message }); }
    }

    if (accion === "crearCuenta") {
      if (!plataforma) return res.status(200).json({ error: "Falta la plataforma." });
      if (/^spotify\s*famil/i.test(String(plataforma))) return res.status(200).json({ error: "Las cuentas de Spotify Familiar se crean en /spotifyf o en Control Maestro › Spotify Familiar; Bodega las refleja sola." }); // R196f
      if (!correo) return res.status(200).json({ error: "Falta el correo." });
      // No crear una cuenta paralela: misma plataforma + mismo correo/usuario = misma cuenta.
      const dupSnap = await db.collection("inventario").where("plataforma", "==", String(plataforma).toLowerCase().trim()).get();
      if (dupSnap.docs.some(d => normEmail(d.data()?.correo) === normEmail(correo)))
        return res.status(200).json({ error: "Ya existe esa cuenta en Bodega para esa plataforma." });
      const urlCuenta = url != null && String(url).trim() ? tvDigital.validarUrlTv(url) : "";
      if (urlCuenta === null) return res.status(200).json({ error: "URL inválida. Use http:// o https://." });
      const cap = Math.max(1, Number(capacidad) || 1);
      const nuevaCuenta = {
        ...(urlCuenta ? { url: urlCuenta } : {}),
        ...(tipoEntrega ? { tipoEntrega: String(tipoEntrega).slice(0, 20) } : {}),
        plataforma: String(plataforma).toLowerCase().trim(),
        correo: String(correo).trim(),
        clave: clave != null ? String(clave).trim() : "",
        capacidad: cap,
        disponibles: cap,
        ocupados: 0,
        clientes: [],
        estado: "activa",
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      };
      if (nuevaCuenta.plataforma === hboPlanes.PLAT_HBO && hboPlanes.planPorCapacidad(cap)) nuevaCuenta.planHbo = hboPlanes.planPorCapacidad(cap); // R196u · 5 = Platinum, 3 = Standard
      const ref = db.collection("inventario").doc();
      await ref.set({ ...nuevaCuenta, accountId: ref.id });
      await db.collection("auditoria_eventos").add({tipo:"inventario_cuenta_creada",inventarioId:ref.id,plataforma:nuevaCuenta.plataforma,correo:nuevaCuenta.correo,capacidad:cap,usuario:usuarioAccion,createdAt:new Date().toISOString()});
      return res.status(200).json({ ok: true, id: ref.id });
    }

    if (!docId) return res.status(200).json({ error: "Falta el ID de la cuenta." });
    const ref = db.collection("inventario").doc(docId);
    const snap = await ref.get();
    if (!snap.exists) return res.status(200).json({ error: "No encontré esa cuenta." });
    const current = snap.data() || {};
    if (current.origen === "spotify_familia") return res.status(200).json({ error: "Esta cuenta es de Spotify Familiar: edítela en /spotifyf o en Control Maestro › Spotify Familiar (Bodega se actualiza sola)." }); // R196f

    if (accion === "editarCuenta") {
      const update = { updatedAt: new Date().toISOString() };
      const clients = Array.isArray(current.clientes) ? current.clientes : [];
      if (correo != null) {
        const cleanEmail = String(correo || "").trim();
        if (!cleanEmail) return res.status(200).json({ error: "El correo no puede quedar vacío." });
        update.correo = cleanEmail;
      }
      if (clave != null) update.clave = String(clave).trim();
      if (url != null) {
        const limpia = String(url).trim() ? tvDigital.validarUrlTv(url) : "";
        if (limpia === null) return res.status(200).json({ error: "URL inválida. Use http:// o https:// (ejemplo: http://latinostream.xyz:80)." });
        update.url = limpia;
      }
      update.accountId = docId;
      if (capacidad != null) {
        const cap = Math.max(1, Math.round(Number(capacidad) || 0));
        if (cap < clients.length) return res.status(200).json({ error: `La capacidad no puede ser menor que los ${clients.length} clientes asignados.` });
        { const pl = hboPlanes.planDeCuenta(current); if (pl && cap !== pl.capacidad && cap !== hboPlanes.capacidadEfectiva(current)) return res.status(200).json({ error: `Esta cuenta es ${pl.nombre} (${pl.capacidad} perfiles por defecto): use «Editar capacidad» del Plan HBO para una capacidad personalizada.` }); } // R196u · R196z3: guardar la capacidad que ya tiene no es un cambio
        update.capacidad = cap;
        { const pl = hboPlanes.planDeCuenta(current); if (pl && cap === pl.capacidad) { update.capacidadPersonalizada = false; update.capacidadExcepcion = null; } } // R196z3 · vuelve al predeterminado
        update.ocupados = clients.length;
        update.disponibles = hboPlanes.vendidaCompleta({ ...current, clientes: clients }) ? 0 : Math.max(0, cap - clients.length); // R198j
      }
      const sync = await inspectOrUpdateAccountServices(db, {
        platform: current.plataforma,
        oldEmail: current.correo,
        accountId: docId,
        assignments: clients,
        emailProvided: correo != null,
        newEmail: correo,
        passwordProvided: clave != null,
        newPassword: clave
      });
      // La cuenta se guarda al terminar la réplica. Si falla a mitad, conserva
      // el correo anterior y repetir Guardar vuelve a encontrar los pendientes.
      await db.runTransaction(async tx => {
        const latest = await tx.get(ref);
        const account = latest.data() || {};
        const patch = {...update};
        if (update.correo && normEmail(update.correo) !== normEmail(current.correo)) {
          const rename = link => renameInventoryLink(link, current.plataforma, current.correo, update.correo);
          // Mantiene retiros y ediciones incluso en compras legacy sin IDs,
          // cuyo vínculo depende del correo. Se relee para conservar cambios
          // simultáneos del inventario durante la réplica de fichas.
          patch.clientes = (Array.isArray(account.clientes) ? account.clientes : []).map(c =>
            c.vinculoInventario ? {...c, vinculoInventario:rename(c.vinculoInventario)} : c);
          if (Array.isArray(account.exclusionesSincronizacion)) patch.exclusionesSincronizacion = account.exclusionesSincronizacion.map(rename);
        }
        tx.update(ref, patch);
      });
      await db.collection("auditoria_eventos").add({tipo:"inventario_cuenta_editada",inventarioId:docId,plataforma:current.plataforma||"",correoAnterior:current.correo||"",correoNuevo:update.correo||current.correo||"",
        ...(update.capacidad != null ? {capacidadAnterior:Number(current.capacidad)||0,capacidadNueva:update.capacidad} : {}),
        ...(update.url != null ? {urlAnterior:String(current.url||""),urlNueva:update.url} : {}),
        claveCambiada: clave != null,serviciosActualizados:sync.updated,usuario:usuarioAccion,createdAt:new Date().toISOString()});
      const cambioCorreo = update.correo && normEmail(update.correo) !== normEmail(current.correo);
      if (clave != null || cambioCorreo) {
        // Fase 2 · el resto del equipo se entera de que la ficha cambió (el aviso NO trae correo ni clave).
        await push.avisar(db, admin, { todos: true, excluir: usuarioAccion,
          titulo: `🔑 Cuenta ${String(current.plataforma || "").toUpperCase()} actualizada`,
          cuerpo: `${cambioCorreo && clave != null ? "Cambió correo y clave" : cambioCorreo ? "Cambió el correo" : "Cambió la clave"} · ${sync.updated} ficha(s) ya actualizadas.`,
          data: { tipo: "cuenta", ir: "clientes" } });
      }
      return res.status(200).json({ ok: true, serviciosActualizados: sync.updated, documentosActualizados: sync.documents });
    }

    if (accion === "quitarCliente") {
      const [linked] = await reconciliarInventario(db, [{...current, id:docId}]);
      const clients = Array.isArray(linked.clientes) ? linked.clientes : [];
      const index = findInventoryClientIndex(clients, clienteIndex, nombreCliente, slot);
      if (index < 0) return res.status(200).json({ error: "No encontré ese cliente dentro de la cuenta." });
      const removed = clients[index] || {};
      const next = clients.filter((_, i) => i !== index);
      const cap = Math.max(next.length, Number(current.capacidad) || clients.length || 1);
      const exclusions = Array.isArray(linked.exclusionesSincronizacion) ? linked.exclusionesSincronizacion : [];
      if (removed.vinculoInventario && !exclusions.includes(removed.vinculoInventario)) exclusions.push(removed.vinculoInventario);
      const dispNext=hboPlanes.vendidaCompleta({...current,clientes:next})?0:Math.max(0,cap-next.length); // R198j
      await ref.update({clientes:next,exclusionesSincronizacion:exclusions,ocupados:next.length,disponibles:dispNext,updatedAt:new Date().toISOString()});
      await db.collection("auditoria_eventos").add({tipo:"inventario_cliente_retirado",inventarioId:docId,plataforma:current.plataforma||"",correo:current.correo||"",cliente:String(removed.nombre||nombreCliente||""),slot:plainClientValue(removed.slot),usuario:String(authUser.usuario||authUser.uid||"sublicuentas"),createdAt:new Date().toISOString()});
      return res.status(200).json({ok:true,retirado:{nombre:String(removed.nombre||""),slot:plainClientValue(removed.slot)},ocupados:next.length,disponibles:dispNext});
    }

    if (accion === "editarCliente") {
      const clients = Array.isArray(current.clientes) ? current.clientes : [];
      const wantedName = normText(nombreCliente);
      const wantedSlot = normText(plainClientValue(slot));
      let index = Number.isInteger(Number(clienteIndex)) ? Number(clienteIndex) : -1;
      const matches = (client) => {
        if (wantedName && normText(client && client.nombre) !== wantedName) return false;
        if (wantedSlot && normText(plainClientValue(client && client.slot)) !== wantedSlot) return false;
        return !!(wantedName || wantedSlot);
      };
      if (index < 0 || index >= clients.length || !matches(clients[index])) index = clients.findIndex(matches);
      if (index < 0) return res.status(200).json({ error: "No encontré ese cliente dentro de la cuenta." });
      const before = { ...(clients[index] || {}) };
      const next = clients.slice();
      const updated = { ...next[index] };
      updated.edicionManualInventario = true;
      if (nuevoNombre != null) {
        const cleanName = String(nuevoNombre).trim();
        if (!cleanName) return res.status(200).json({ error: "El nombre no puede quedar vacío." });
        updated.nombre = cleanName;
      }
      if (nuevoPin != null) updated.pin = String(nuevoPin).trim();
      if (nuevoTelefono != null) updated.telefono = String(nuevoTelefono).trim();
      next[index] = updated;
      await ref.update({ clientes: next, updatedAt: new Date().toISOString() });
      await db.collection("auditoria_eventos").add({tipo:"inventario_cliente_editado",inventarioId:docId,plataforma:current.plataforma||"",correo:current.correo||"",antes:{nombre:before.nombre||"",pin:plainClientValue(before.pin),telefono:before.telefono||""},despues:{nombre:updated.nombre||"",pin:plainClientValue(updated.pin),telefono:updated.telefono||""},usuario:String(authUser.usuario||authUser.uid||"sublicuentas"),createdAt:new Date().toISOString()});
      return res.status(200).json({ok:true,cliente:{nombre:updated.nombre||"",pin:plainClientValue(updated.pin),telefono:updated.telefono||""}});
    }

    if (accion === "eliminarCuenta") {
      if (normEmail(confirmarCorreo) !== normEmail(current.correo)) return res.status(200).json({ error: "La confirmación del correo no coincide." });
      const clients = Array.isArray(current.clientes) ? current.clientes : [];
      if (clients.length) return res.status(200).json({ error: `La cuenta todavía tiene ${clients.length} cliente${clients.length===1?"":"s"} asignado${clients.length===1?"":"s"}. Sáquelos primero.` });
      const refs = await inspectOrUpdateAccountServices(db,{platform:current.plataforma,oldEmail:current.correo,countOnly:true});
      if (refs.references) return res.status(200).json({ error: `La cuenta todavía está vinculada a ${refs.references} servicio${refs.references===1?"":"s"} en Clientes. Elimínelos o muévalos primero.` });
      await ref.delete();
      await db.collection("auditoria_eventos").add({tipo:"inventario_cuenta_eliminada",inventarioId:docId,plataforma:current.plataforma||"",correo:current.correo||"",usuario:String(authUser.usuario||authUser.uid||"sublicuentas"),createdAt:new Date().toISOString()});
      return res.status(200).json({ok:true,eliminada:true,id:docId});
    }

    return res.status(200).json({ error: "Acción no reconocida." });
  } catch (e) {
    console.error(e);
    return res.status(200).json({ error: "Error: " + (e.message || "") });
  }
}
