// api/mobile-core.js
// Core mínimo para la APK Sublicuentas: login CORS + lecturas operativas autenticadas.
const admin = require('firebase-admin');
const loginHandler = require('./login');
const tvDigital = require('./_tv-digital.js');
const planesTv = require('./_planes-tv.js'); // R187
const vendedoresReg = require('./_vendedores.js'); // Oct-2026 · registro único de vendedores/socios
const push = require('./_push.js'); // Fase 2 · notificaciones push
const netflixHogar = require('./_netflix-hogar.js'); // R196v · Hogar: misma consulta que Web y Telegram
const hboPlanes = require('./_hbo-planes.js'); // R196z3 · HBO plan y capacidad por cuenta (misma regla que Web y Telegram)

const ALLOWED_ORIGINS = new Set([
  'https://localhost',
  'http://localhost',
  'capacitor://localhost',
]);

function getApp() {
  if (admin.apps.length) return admin.app();
  const projectId = process.env.FIREBASE_PROJECT_ID;
  const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
  const privateKey = String(process.env.FIREBASE_PRIVATE_KEY || '').replace(/\\n/g, '\n');
  if (!projectId || !clientEmail || !privateKey) throw new Error('AUTH_CONFIG');
  return admin.initializeApp({ credential: admin.credential.cert({ projectId, clientEmail, privateKey }) });
}

async function requireFirebaseUser(req, res) {
  const auth = String(req.headers.authorization || '');
  const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
  if (!token) {
    res.status(401).json({ ok:false, error:'Sesión requerida.' });
    return null;
  }
  try {
    getApp();
    return await admin.auth().verifyIdToken(token, true);
  } catch (_) {
    res.status(401).json({ ok:false, error:'Sesión inválida o vencida.' });
    return null;
  }
}

function norm(value) {
  return String(value || '').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

function accessFor(user) {
  const usuario = norm(user?.usuario || String(user?.uid || '').replace(/^asesor-/, ''));
  const role = norm(user?.role).replace(/\s+/g, '_');
  const sublicuentas = ['sublicuentas','naara'].includes(usuario) || ['admin','administrador','sublicuentas','owner'].includes(role);
  const relojes = ['relojes','libni','daniela','finanzas'].includes(usuario) || ['relojes','finanzas'].includes(role);
  const geisell = ['geisell','geissel'].includes(usuario) || ['geisell_admin','control_admin'].includes(role);
  return { usuario, role, sublicuentas, relojes, geisell };
}

function canRead(resource, user) {
  const a = accessFor(user);
  if (resource === 'clientes') return a.sublicuentas || a.relojes || a.geisell;
  if (resource === 'inventario') return a.sublicuentas || a.geisell || a.relojes; // Relojes y Geisell ven Inventario en la app (pedido del dueño)
  // `finanzas` = histórico; `finanzas_movimientos` = movimientos actuales. Control financiero (web y app) une las dos.
  if (resource === 'finanzas_movimientos' || resource === 'finanzas') return a.sublicuentas || a.relojes;
  return false;
}

function applyCors(req, res) {
  const origin = String(req.headers?.origin || '');
  const allowed = ALLOWED_ORIGINS.has(origin);
  if (origin) {
    res.setHeader('Vary', 'Origin');
    if (allowed) res.setHeader('Access-Control-Allow-Origin', origin);
  }
  return { origin, allowed };
}

// Compatibilidad con APK ya instalada: la web reconstruye el pie de la ficha
// (teléfono del CLIENTE + vendedor) al abrir una cuenta, pero versiones actuales
// de la APK muestran fichaTexto tal como llega de Firestore. Si una ficha antigua
// quedó guardada sin ese pie, el número desaparece solo en la APK.
//
// Este hotfix NO modifica Firestore ni requiere actualizar la APK: únicamente
// completa fichaTexto en la respuesta /api/mobile-core para el recurso clientes.
function sellerIconForFicha(seller = '') {
  const n = norm(seller).replace(/\s+/g, ' ');
  if (n === 'relojes') return '⌚';
  if (n === 'sublicuentas') return '💻';
  return '🌟';
}

function phoneDigits(value = '') {
  return String(value || '').replace(/\D/g, '');
}

function ensureMobileFichaFooter(text = '', telefono = '', vendedor = '') {
  const raw = String(text || '').replace(/\r\n/g, '\n').trimEnd();
  if (!raw.trim()) return raw;

  const lines = raw.split('\n');
  const trimBlanks = () => { while (lines.length && !String(lines[lines.length - 1] || '').trim()) lines.pop(); };
  const isSellerLine = line => /^(?:⌚|💻|🌟)?\s*Vendedor\b/i.test(String(line || '').trim());
  const isPhoneLine = line => /^\+?\d[\d\s().-]{5,}$/.test(String(line || '').trim());

  trimBlanks();

  // Quite únicamente el pie estructurado anterior; no toque el cuerpo de la ficha.
  if (lines.length && isSellerLine(lines[lines.length - 1])) {
    lines.pop();
    trimBlanks();
    if (lines.length && isPhoneLine(lines[lines.length - 1])) {
      lines.pop();
      trimBlanks();
    }
  } else {
    // Si una versión antigua dejó solo el teléfono al final, reemplácelo únicamente
    // cuando coincide exactamente con el teléfono actual del cliente.
    const wanted = phoneDigits(telefono);
    const last = lines.length ? phoneDigits(lines[lines.length - 1]) : '';
    if (wanted && last === wanted && isPhoneLine(lines[lines.length - 1])) {
      lines.pop();
      trimBlanks();
    }
  }

  const base = lines.join('\n').trimEnd();
  const footer = [];
  const phone = String(telefono || '').trim();
  const seller = String(vendedor || '').trim();
  if (phone) footer.push(phone);
  if (seller) footer.push(`${sellerIconForFicha(seller)} Vendedor ${seller}`);
  if (!footer.length) return base;
  return `${base}\n\n${footer.join('\n')}`.trim();
}

// La APK muestra fichaTexto tal como está guardada. Ese texto es una FOTO del
// momento en que se creó la ficha: al renovar (web, bot o APK) o al cambiar
// correo/clave/PIN desde el bot, la fecha y los datos del servicio sí cambian,
// pero el texto viejo seguía mostrando lo anterior ("no me actualiza la ficha").
// Aquí se refrescan SOLO las líneas estructuradas de la plantilla, con los datos
// actuales del servicio. No modifica Firestore. Si una etiqueta aparece más de
// una vez (fichas multiperfil) no se toca, para no mezclar perfiles.
function perfilPrincipalMovil(service = {}) {
  const perfiles = Array.isArray(service.perfiles) ? service.perfiles.filter(p => p && typeof p === 'object') : [];
  return perfiles[0] || {};
}
function reemplazarValorEtiqueta(lines, regex, valor) {
  const v = String(valor ?? '').trim();
  if (!v) return;
  const idx = [];
  lines.forEach((line, i) => { if (regex.test(line)) idx.push(i); });
  if (idx.length !== 1) return;
  const i = idx[0];
  lines[i] = lines[i].replace(/(:\s*)(.*?)(\*?\s*)$/, (_m, sep, _old, tail) => `${sep}${v}${tail}`);
}
function refrescarFichaTextoMovil(texto = '', service = {}, urlTv = '') {
  const raw = String(texto || '');
  if (!raw.trim()) return raw;
  const principal = perfilPrincipalMovil(service);
  const lines = raw.replace(/\r\n/g, '\n').split('\n');
  const fecha = String(service.fechaRenovacion || '').trim();
  if (/^\d{1,2}\/\d{1,2}\/\d{4}$/.test(fecha)) {
    reemplazarValorEtiqueta(lines, /📅\s*Renovaci[oó]n\s*:/i, fecha);
    reemplazarValorEtiqueta(lines, /(📅|⏳)\s*Pr[oó]ximo pago\s*:/i, fecha);
  }
  reemplazarValorEtiqueta(lines, /(📧|📩|📨|✉️?)\s*Correo\s*:/i, principal.correo || service.correo);
  // R143: Netflix VIP y otras plantillas dicen "🔑 Contraseña:" (antes solo se refrescaba "🔑 Clave:").
  if (service.maxPlayer !== true) reemplazarValorEtiqueta(lines, /(🔑|🔒)\s*(Clave|Contrase[ñn]a)\s*:/i, principal.clave || service.clave);
  reemplazarValorEtiqueta(lines, /📎\s*Pin\s*:/i, principal.pinPerfil || principal.pin || service.pinPerfil || service.pin);
  // Oct-2026: la URL de TV Digital es editable; la ficha muestra siempre la URL vigente.
  if (urlTv) reemplazarValorEtiqueta(lines, /🧾\s*URL\s*:/i, urlTv);
  return lines.join('\n');
}

// La APK solo entiende fechas exactas DD/MM/AAAA. La web también acepta
// AAAA-MM-DD, Timestamp de Firebase o "DD/MM/AAAA hora". Un servicio con otro
// formato contaba en la web pero en la APK quedaba "sin fecha" (fuera de
// Vigentes). Se entrega normalizado a la APK sin tocar Firestore.
function fechaDMYMovil(v) {
  if (v == null || v === '') return '';
  const pad = n => String(n).padStart(2, '0');
  const fmt = d => (d instanceof Date && !isNaN(d)) ? `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}` : '';
  if (typeof v === 'object') {
    const sec = v.seconds ?? v._seconds;
    if (sec != null) {
      const d = new Date(Number(sec) * 1000);
      const p = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Tegucigalpa', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(d);
      const g = t => p.find(x => x.type === t)?.value || '';
      return `${g('day')}/${g('month')}/${g('year')}`;
    }
    if (typeof v.toDate === 'function') return fmt(v.toDate());
    return '';
  }
  const s = String(v).trim();
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[3]}/${m[2]}/${m[1]}`;
  m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (m) return `${pad(m[1])}/${pad(m[2])}/${m[3]}`;
  return s;
}

function prepareClientForMobile(client = {}, tv = null, reg = null) {
  const out = { ...(client || {}) };
  const telefono = String(out.telefono || '').trim();
  const clientSeller = String(out.vendedor || '').trim();
  // Número del vendedor siempre el vigente (si Relojes cambia de número, todas sus fichas muestran el nuevo).
  if (reg && clientSeller) out.vendedorTelefono = vendedoresReg.telefonoVigente(reg, clientSeller, out.vendedorTelefono);
  if (!Array.isArray(out.servicios)) return out;

  out.servicios = out.servicios.map(service => {
    if (!service || typeof service !== 'object') return service;
    const copy = { ...service };
    if (reg && (copy.vendedor || clientSeller)) copy.vendedorTelefono = vendedoresReg.telefonoVigente(reg, copy.vendedor || clientSeller, copy.vendedorTelefono);
    if (copy.fechaRenovacion != null && copy.fechaRenovacion !== '') copy.fechaRenovacion = fechaDMYMovil(copy.fechaRenovacion);
    const urlTv = tv ? tvDigital.urlTvServicio(copy, tv.urls, tv.cuentas) : '';
    if (urlTv) copy.urlServidorTv = urlTv;
    const fichaTexto = refrescarFichaTextoMovil(String(copy.fichaTexto || ''), copy, urlTv);
    if (!fichaTexto.trim()) return copy;
    const vendedor = String(copy.vendedor || clientSeller || '').trim();
    copy.fichaTexto = ensureMobileFichaFooter(fichaTexto, telefono, vendedor);
    return copy;
  });
  return out;
}

// R235 · memoria corta para las páginas de finanzas (ver listResource)
const CACHE_FIN = new Map();
const CACHE_FIN_MS = 10 * 60 * 1000;

async function listResource(req, res) {
  const user = await requireFirebaseUser(req, res);
  if (!user) return;
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const resource = String(body.resource || '').trim();
  if (!['clientes','inventario','finanzas_movimientos','finanzas'].includes(resource)) {
    return res.status(400).json({ ok:false, error:'Recurso no válido.' });
  }
  if (!canRead(resource, user)) {
    return res.status(403).json({ ok:false, error:'No tiene permiso para consultar este recurso.' });
  }

  // R230 · Páginas más grandes: finanzas hasta 1000 (movimientos chicos) y clientes hasta 500 (fichas con servicios; se
  // cuida el límite de 4.5 MB por respuesta). Menos idas y vueltas = la APK actualiza mucho más rápido.
  // Inventario sigue en 300 (cada página se reconcilia). Una APK vieja que pide 250 recibe 250 como siempre.
  const tope = resource === 'inventario' ? 300 : resource === 'clientes' ? 500 : 1000;
  const limit = Math.max(25, Math.min(tope, Number(body.limit) || 250));
  const cursor = String(body.cursor || '').trim();
  // R235 · La APK descargaba TODO finanzas (~9.000 documentos) cada vez que se abría y agotó la cuota diaria de Firestore.
  // Las páginas de finanzas se guardan 10 minutos en la memoria del servidor: abrir la app varias veces seguidas ya no
  // vuelve a leer los mismos miles de documentos. Clientes e inventario siguen siempre frescos.
  const cacheable = resource === 'finanzas_movimientos' || resource === 'finanzas';
  const ck = cacheable ? `${resource}|${limit}|${cursor}` : '';
  if (cacheable) {
    const hit = CACHE_FIN.get(ck);
    if (hit && Date.now() - hit.at < CACHE_FIN_MS) {
      console.log(JSON.stringify({ evt:'fs_read_cache', src:'mobile-core', resource, docs:0, page:cursor ? 'next' : 'first', uid:String(user.uid || '').slice(0, 8) }));
      return res.status(200).json({ ok:true, items: hit.items, nextCursor: hit.nextCursor });
    }
  }
  const db = getApp().firestore();
  const ref = db.collection(resource);
  let query = ref.orderBy(admin.firestore.FieldPath.documentId()).limit(limit);
  if (cursor) {
    const cursorSnap = await ref.doc(cursor).get();
    if (cursorSnap.exists) query = query.startAfter(cursorSnap);
  }
  const snap = await query.get();
  const [tvUrls, tvCuentas, reg] = resource === 'clientes' ? await Promise.all([tvDigital.leerUrlsTv(db), tvDigital.leerUrlsCuentas(db), vendedoresReg.leerRegistro(db).catch(() => null)]) : [null, null, null]; // R230 · en paralelo
  const tv = resource === 'clientes' ? { urls: tvUrls, cuentas: tvCuentas } : null;
  // Las fichas unidas por la consolidación quedan como alias (consolidadoEn)
  // y la web no las muestra; la APK tampoco debe contarlas. El cursor sigue
  // usando el último documento leído, así la paginación no se altera.
  let items = snap.docs
    .filter(doc => resource !== 'clientes' || !String(doc.get('consolidadoEn') || '').trim())
    .map(doc => {
      const item = { ...(doc.data() || {}), id:doc.id };
      return resource === 'clientes' ? prepareClientForMobile(item, tv, reg) : item;
    });
  if (resource === 'inventario' && items.length) {
    // La APK instalada ya usa esta lectura al sincronizar. Se conserva el
    // formato y cursor; solo se reparan cupos faltantes y sus contadores.
    const { reconciliarInventario } = await import('./inventario.js');
    items = await reconciliarInventario(db, items);
  }
  const nextCursor = snap.docs.length === limit ? snap.docs[snap.docs.length - 1].id : '';
  if (cacheable) { if (CACHE_FIN.size > 60) CACHE_FIN.clear(); CACHE_FIN.set(ck, { at: Date.now(), items, nextCursor }); }
  // Monitoreo de lecturas (Vercel → Logs, buscar "fs_read"): quién descarga qué y cuántos documentos.
  console.log(JSON.stringify({ evt:'fs_read', src:'mobile-core', resource, docs:snap.size, page:cursor ? 'next' : 'first', uid:String(user.uid || '').slice(0, 8) }));
  return res.status(200).json({ ok:true, items, nextCursor });
}

// R268 · CAMBIOS EN VIVO para la APK: en vez de bajar TODOS los clientes cada vez, la APK pregunta cada 20 s
// «¿qué cambió desde X?» y recibe solo esas fichas (lo que se editó en la web, el bot o el Panel de Socios).
// Los sistemas guardan la marca de cambio de tres formas (Timestamp de Firestore, texto ISO o número): se consultan las
// tres en updatedAt y actualizadoAt. Si cambió demasiado (más de 300), la APK hace la descarga completa de siempre.
// También acepta ids: [...] para traer fichas puntuales (p. ej. la que se acaba de guardar).
const CAMBIOS_TOPE = 300;
async function cambiosResource(req, res) {
  const user = await requireFirebaseUser(req, res);
  if (!user) return;
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const resource = String(body.resource || '').trim();
  if (!['clientes', 'inventario'].includes(resource)) return res.status(400).json({ ok:false, error:'Recurso no válido.' });
  if (!canRead(resource, user)) return res.status(403).json({ ok:false, error:'No tiene permiso para consultar este recurso.' });
  const db = getApp().firestore(), ref = db.collection(resource), ahora = Date.now();
  const docs = new Map();
  const ids = Array.isArray(body.ids) ? [...new Set(body.ids.map((x) => String(x || '').replace(/\//g, '').slice(0, 200)).filter(Boolean))].slice(0, 30) : [];
  if (ids.length) { const snaps = await db.getAll(...ids.map((id) => ref.doc(id))); snaps.forEach((d) => { if (d.exists) docs.set(d.id, d); }); }
  else {
    const since = Number(body.since) || 0;
    if (!(since > 0) || ahora - since > 3 * 86400000) return res.status(200).json({ ok:true, completo:true, serverNow:ahora, items:[] });
    const desde = since - 90000; // 90 s de margen por relojes distintos
    const iso = new Date(desde).toISOString(), ts = admin.firestore.Timestamp.fromMillis(desde);
    const qs = [];
    for (const campo of ['updatedAt', 'actualizadoAt']) {
      qs.push(ref.where(campo, '>=', ts).limit(CAMBIOS_TOPE + 1).get());
      qs.push(ref.where(campo, '>=', iso).where(campo, '<', '2100').limit(CAMBIOS_TOPE + 1).get());
      qs.push(ref.where(campo, '>=', desde).limit(CAMBIOS_TOPE + 1).get());
    }
    const rs = await Promise.allSettled(qs);
    for (const r of rs) { if (r.status !== 'fulfilled') continue; r.value.docs.forEach((d) => docs.set(d.id, d)); }
    if (docs.size > CAMBIOS_TOPE) return res.status(200).json({ ok:true, completo:true, serverNow:ahora, items:[] });
  }
  const [tvUrls, tvCuentas, reg] = resource === 'clientes' && docs.size ? await Promise.all([tvDigital.leerUrlsTv(db), tvDigital.leerUrlsCuentas(db), vendedoresReg.leerRegistro(db).catch(() => null)]) : [null, null, null];
  const tv = { urls: tvUrls, cuentas: tvCuentas };
  let items = [...docs.values()].map((d) => { const item = { ...(d.data() || {}), id: d.id }; return resource === 'clientes' ? prepareClientForMobile(item, tv, reg) : item; });
  const unidos = resource === 'clientes' ? items.filter((x) => String(x.consolidadoEn || '').trim()).map((x) => x.id) : [];
  items = items.filter((x) => !unidos.includes(x.id));
  console.log(JSON.stringify({ evt:'fs_read', src:'mobile-core', resource, modo: ids.length ? 'ids' : 'cambios', docs:items.length, uid:String(user.uid || '').slice(0, 8) }));
  return res.status(200).json({ ok:true, serverNow:ahora, items, quitar: unidos });
}

// R293 · APK EN VIVO como la web: la APK escucha en Firestore SOLO «qué fichas cambiaron» (al segundo) y luego pide esas
// fichas a 'cambios' con ids (mismo armado del servidor). Para escuchar necesita entrar a Firebase con el SDK, que solo
// acepta un token personalizado: se emite para el MISMO usuario y rol de la sesión ya verificada (no da más permisos).
async function tokenVivo(req, res) {
  const user = await requireFirebaseUser(req, res);
  if (!user) return;
  if (!user.uid || String(user.role || '').toLowerCase().startsWith('alianza')) return res.status(403).json({ ok:false, error:'Sin acceso en vivo.' });
  const claims = {}; if (user.usuario) claims.usuario = String(user.usuario); if (user.role) claims.role = String(user.role);
  const token = await admin.auth().createCustomToken(String(user.uid), claims);
  return res.status(200).json({ ok:true, token });
}

// R196v · Hogar de Netflix Premium leído EN VIVO desde la cuenta madre (no desde la copia guardada en el teléfono).
// Solo consulta: quien puede ver Inventario en la app lo ve. Asignar/quitar sigue en Web y Telegram con su permiso.
async function hogarAccion(req, res) {
  const user = await requireFirebaseUser(req, res);
  if (!user) return;
  if (!canRead('inventario', user)) return res.status(403).json({ ok:false, error:'No tiene permiso para consultar el inventario.' });
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  try {
    const r = await netflixHogar.consultaHogar(getApp().firestore(), { inventarioId: String(body.inventarioId || '').slice(0, 200) });
    console.log(JSON.stringify({ evt:'hogar_consulta', src:'mobile-core', inventarioId:String(body.inventarioId || '').slice(0, 80), estado:r.hogar?.estado || '', copias:(r.copias || []).length, uid:String(user.uid || '').slice(0, 8) }));
    return res.status(200).json(r);
  } catch (e) {
    return res.status(400).json({ ok:false, error:String(e && e.message || e).slice(0, 200) });
  }
}

// R196z3 · HBO Standard/Platinum en la APK: ver plan y capacidad (quien ve inventario) y cambiarlos (solo Sublicuentas).
async function hboPlanAccion(req, res) {
  const user = await requireFirebaseUser(req, res);
  if (!user) return;
  if (!canRead('inventario', user)) return res.status(403).json({ ok:false, error:'No tiene permiso para consultar el inventario.' });
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const db = getApp().firestore(); const id = String(body.inventarioId || '').slice(0, 200);
  try {
    if (!body.modo || body.modo === 'ver') { const s = await db.collection('inventario').doc(id).get(); if (!s.exists) return res.status(404).json({ ok:false, error:'Esa cuenta ya no existe.' }); return res.status(200).json({ ok:true, puedeEditar: accessFor(user).sublicuentas, ...hboPlanes.resumenCuenta(s.data() || {}) }); }
    if (!accessFor(user).sublicuentas) return res.status(403).json({ ok:false, error:'Solo Sublicuentas cambia el plan o la capacidad HBO.' });
    const args = { inventarioId: id, capacidad: body.capacidad ?? null, autorizarExcepcion: body.autorizarExcepcion === true, motivo: String(body.motivo || '').slice(0, 160), usuario: String(user.usuario || user.uid || '').slice(0, 60), origen: 'apk' };
    const r = body.modo === 'capacidad' ? await hboPlanes.editarCapacidad(db, args) : await hboPlanes.cambiarPlan(db, { ...args, plan: body.plan });
    if (body.modo !== 'capacidad' && r.ok && !r.yaEstaba) { try { r.ventasSincronizadas = (await hboPlanes.sincronizarPlanVentas(db, { inventarioId: id, usuario: args.usuario, origen: 'apk' })).ventas; } catch (_) { r.avisoVentas = 'El plan quedó guardado; las ventas ligadas se sincronizarán al reintentar.'; } } // R196z4
    return res.status(200).json(r);
  } catch (e) {
    return res.status(200).json({ ok:false, error:String(e && e.message || e).slice(0, 300), code:e && e.code || '', capacidadSugerida: e && e.capacidadSugerida != null ? e.capacidadSugerida : null, plan: e && e.plan || '' });
  }
}

// R69 · Paquete G — configuración remota NO sensible para la APK (sin secretos).
// Fuente: documento Firestore `configuracion_app/android` (editable) sobre valores por defecto; MIN_ANDROID_BUILD por entorno.
const CONFIG_DEFAULTS = Object.freeze({
  configVersion: 1, apiVersion: 2, minAppBuild: 0, syncStaleSeconds: 300, // Auditoría Firestore: antes 15 s → cada vuelta a la app releía TODO
  sellerPhones: { relojes: '32126332', sublicuentas: '89464277', 'sublicuentas 2': '89464328', yami: '96877246', jimena: '88501036', heber: '32174922', abner: '94306551', manuel: '87989267' },
  calculatorBasePrices: {}, tvDigitalRules: {}, featureFlags: {},
});
const CONFIG_ALLOWED = ['configVersion', 'apiVersion', 'minAppBuild', 'syncStaleSeconds', 'sellerPhones', 'calculatorBasePrices', 'tvDigitalRules', 'featureFlags'];
// tvDigitalUrls no es un secreto (la URL la ve el cliente final); se agrega aparte de CONFIG_ALLOWED.
// Fase 2 · Push: el teléfono registra su token después del login; baja al cerrar sesión; "probar" se manda a sí mismo.
async function pushAccion(req, res) {
  const user = await requireFirebaseUser(req, res);
  if (!user) return;
  const acc = accessFor(user);
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const op = String(body.op || '').trim();
  const db = getApp().firestore();
  const grupo = acc.sublicuentas ? 'sublicuentas' : acc.relojes ? 'relojes' : acc.geisell ? 'geisell' : acc.usuario;
  try {
    if (op === 'registrar') return res.status(200).json(await push.registrarToken(db, { token: body.token, usuario: acc.usuario || grupo, role: acc.role, grupo, appBuild: body.appBuild, cobros: body.cobros !== false }));
    if (op === 'preferencias') return res.status(200).json(await push.preferenciasToken(db, { token: body.token, usuario: acc.usuario || grupo, cobros: body.cobros !== false }));
    if (op === 'baja') return res.status(200).json(await push.bajaToken(db, { token: body.token, usuario: acc.usuario || grupo }));
    if (op === 'probar') {
      const r = await push.enviarPush(db, admin, { usuarios: [acc.usuario || grupo], titulo: '✅ Prueba de Sublichat', cuerpo: 'Las notificaciones push funcionan en este teléfono.', data: { tipo: 'prueba', ir: 'inicio' } });
      return res.status(200).json({ ok: true, ...r });
    }
    return res.status(400).json({ ok: false, error: 'Operación no válida.' });
  } catch (e) {
    return res.status(400).json({ ok: false, error: String(e && e.message || e).slice(0, 200) });
  }
}

// Vendedores: registro único (api/_vendedores.js), el mismo que usan la Web y el Bot.
// Lo guardado manda sobre la lista base; eliminados no vuelven; números viejos → número vigente.
async function vendedoresParaApp(db) {
  return vendedoresReg.registroPublico(await vendedoresReg.leerRegistro(db));
}
// Añadir / editar / eliminar vendedor o socio desde Sublichat Web (y la APK si algún día se habilita).
async function vendedoresAccion(req, res) {
  const user = await requireFirebaseUser(req, res);
  if (!user) return;
  const acc = accessFor(user);
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const op = String(body.op || 'listar').trim();
  const db = getApp().firestore();
  try {
    if (op === 'listar') return res.status(200).json({ ok: true, ...vendedoresReg.registroPublico(await vendedoresReg.leerRegistro(db, { fresco: true })) });
    if (!acc.sublicuentas && !acc.relojes) return res.status(403).json({ ok: false, error: 'Solo Sublicuentas o Relojes pueden cambiar vendedores.' });
    const usuario = acc.usuario || acc.role || '';
    if (op === 'guardar') {
      const v = await vendedoresReg.guardarVendedor(db, { nombre: body.nombre, telefono: body.telefono, nombreAnterior: body.nombreAnterior || '', usuario });
      return res.status(200).json({ ok: true, vendedor: v, ...vendedoresReg.registroPublico(await vendedoresReg.leerRegistro(db)) });
    }
    if (op === 'eliminar') {
      const v = await vendedoresReg.eliminarVendedor(db, { nombre: body.nombre, usuario });
      return res.status(200).json({ ok: true, eliminado: v, ...vendedoresReg.registroPublico(await vendedoresReg.leerRegistro(db)) });
    }
    return res.status(400).json({ ok: false, error: 'Operación no válida.' });
  } catch (e) {
    return res.status(400).json({ ok: false, error: String(e && e.message || e).slice(0, 300) });
  }
}
async function getConfig(req, res) {
  const user = await requireFirebaseUser(req, res);
  if (!user) return;
  let doc = {};
  try { const snap = await getApp().firestore().collection('configuracion_app').doc('android').get(); if (snap.exists) doc = snap.data() || {}; } catch (_) { doc = {}; }
  const config = {};
  for (const k of CONFIG_ALLOWED) config[k] = doc[k] !== undefined ? doc[k] : CONFIG_DEFAULTS[k];
  const envMin = Number(process.env.MIN_ANDROID_BUILD || 0) || 0;
  config.minAppBuild = Math.max(Number(config.minAppBuild) || 0, envMin);
  // Auditoría Firestore (oct-2026): la APK descarga clientes/inventario/finanzas COMPLETOS cada vez que vuelve
  // al frente (WhatsApp ↔ app) si el último refresco tiene más de syncStaleSeconds. Con 15 s eso eran cientos de
  // descargas completas al día por vendedor. Piso de 5 min (los cambios propios se ven al instante igual).
  config.syncStaleSeconds = Math.max(300, Number(config.syncStaleSeconds) || 300);
  try {
    const urls = await tvDigital.leerUrlsTv(getApp().firestore());
    config.tvDigitalUrls = Object.fromEntries(Object.entries(urls).map(([k, v]) => [k, v.url]));
    config.tvDigitalUrlsActivas = Object.fromEntries(Object.entries(urls).map(([k, v]) => [k, v.activo !== false])); // R187
  } catch (_) { /* la APK conserva sus URLs guardadas */ }
  try { const pl = await planesTv.leerPlanesTv(getApp().firestore()); config.planesTv = { icomplay: pl.icomplay.precios, version: pl.version }; } catch (_) { /* R187: la APK usa su tabla interna */ }
  // Vendedores: lista fija del equipo + revendedores activos de Firestore (los mismos que ven la web y el bot).
  // La APK los usa en el selector "Vendedor responsable"; si esto falla, se queda con su lista interna.
  try {
    const vend = await vendedoresParaApp(getApp().firestore());
    config.sellers = vend.sellers;
    // El registro manda sobre configuracion_app/android (antes ese número fijo ganaba y no cambiaba nunca).
    config.sellerPhones = vend.sellerPhones;
    config.sellerPhonesKnown = vend.sellerPhonesKnown;
    config.sellerAliases = vend.sellerAliases;
    config.sellersDetail = vend.sellersDetail;
  } catch (e) { console.error('APP_SELLERS_ERROR', e && e.message || e); }
  if (/token|secret|password|private_key/i.test(JSON.stringify(config))) return res.status(500).json({ ok: false, error: 'Configuración inválida.' });
  return res.status(200).json({ ok: true, config });
}

module.exports = async function mobileCore(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  const { origin, allowed } = applyCors(req, res);

  if (req.method === 'OPTIONS') {
    if (!allowed) return res.status(403).end();
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Accept, Authorization');
    res.setHeader('Access-Control-Max-Age', '600');
    return res.status(204).end();
  }
  if (req.method !== 'POST') return res.status(405).json({ ok:false, error:'Método no permitido.' });

  const action = String(req.query?.action || req.body?.action || '').trim().toLowerCase();
  if (action === 'login') {
    if (origin && !allowed) return res.status(403).json({ error:'Origen no autorizado' });
    return loginHandler(req, res);
  }
  if (action === 'list') return listResource(req, res);
  if (action === 'cambios') return cambiosResource(req, res); // R268 · solo lo que cambió (APK en vivo)
  if (action === 'token_vivo') return tokenVivo(req, res); // R293 · escucha en vivo (Firestore) desde la APK
  if (action === 'config') return getConfig(req, res);
  if (action === 'vendedores') return vendedoresAccion(req, res);
  if (action === 'push') return pushAccion(req, res);
  if (action === 'hogar') return hogarAccion(req, res); // R196v
  if (action === 'hboPlan') return hboPlanAccion(req, res); // R196z3
  return res.status(400).json({ ok:false, error:'Acción no válida.' });
};
module.exports.__pruebas = { refrescarFichaTextoMovil, prepareClientForMobile }; // R143
