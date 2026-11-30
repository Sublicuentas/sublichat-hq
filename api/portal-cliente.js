// api/portal-cliente.js · Portal público complementario para las URL de acceso
//
// Este endpoint NO modifica clientes, servicios, fichas, enlaces ni inventario.
// Administra promociones y métodos de pago, y publica qué secciones puede ver
// cada cliente. Los terceros de Relojes también pueden consultar Sorteos.

const admin = require('firebase-admin');
const PERMISOS = require('./_permisos.js'); // R162 · módulos por usuario que define Sublicuentas

const PROMOS_COLLECTION = 'portal_promociones';
const CONFIG_COLLECTION = 'portal_cliente';
const CONFIG_DOC = 'configuracion';
const MAX_PROMO_IMAGE = 620000;
const MAX_PAYMENT_LOGO = 90000;
const MAX_PAYMENT_LOGOS_TOTAL = 750000;

const LOGO_KEYS = new Set([
  'tigo', 'atlantida', 'bac', 'ficohsa', 'davivienda', 'banpais', 'tengo', 'occidente', 'custom'
]);
const PAYMENT_VENDOR_KEYS = new Set(['relojes', 'sublicuentas']);

const DEFAULT_PAYMENT_METHODS = [
  { id: 'tigo-money', nombre: 'Tigo Money', titular: 'LIBNI DANIELA VELÁSQUEZ BLANCO', cuenta: '98982678', nota: '+6.5% comisión', logoKey: 'tigo', activo: true },
  { id: 'banco-atlantida', nombre: 'Banco Atlántida', titular: 'GEISELL ANABEL VALLE GARCIA', cuenta: '2020602550', nota: '', logoKey: 'atlantida', activo: true },
  { id: 'bac-credomatic', nombre: 'BAC Credomatic', titular: 'NAARA BETZABÉ VELÁSQUEZ BLANCO', cuenta: '724942021', nota: '', logoKey: 'bac', activo: true },
  { id: 'ficohsa', nombre: 'Ficohsa', titular: 'LIBNI DANIELA VELÁSQUEZ BLANCO', cuenta: '200013608678', nota: '', logoKey: 'ficohsa', activo: true },
  { id: 'davivienda', nombre: 'Davivienda', titular: 'LIBNI DANIELA VELÁSQUEZ BLANCO', cuenta: '1061186537', nota: '', logoKey: 'davivienda', activo: true },
  { id: 'banpais', nombre: 'Banpaís', titular: 'LIBNI DANIELA VELÁSQUEZ BLANCO', cuenta: '01-900-030022-6', nota: 'Cuenta de cheques', logoKey: 'banpais', activo: true },
  { id: 'tengo', nombre: 'Tengo', titular: 'NAARA BETZABÉ VELÁSQUEZ BLANCO', cuenta: '32063988', nota: 'Billetera digital móvil', logoKey: 'tengo', activo: true },
  { id: 'banco-occidente', nombre: 'Banco de Occidente', titular: 'LIBNI DANIELA VELÁSQUEZ BLANCO', cuenta: '214430125472', nota: '', logoKey: 'occidente', activo: true }
];

function getApp() {
  if (admin.apps.length) return admin.app();
  const projectId = process.env.FIREBASE_PROJECT_ID;
  const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
  let privateKey = process.env.FIREBASE_PRIVATE_KEY || '';
  privateKey = privateKey.replace(/\\n/g, '\n');
  if (!projectId || !clientEmail || !privateKey) throw new Error('Faltan variables de Firebase.');
  return admin.initializeApp({
    credential: admin.credential.cert({ projectId, clientEmail, privateKey })
  });
}

function clean(value, max = 500) {
  return String(value == null ? '' : value)
    .replace(/[\u0000-\u001F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

function norm(value) {
  return clean(value, 180).toLowerCase().normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ');
}

function directVendorGroup(value) {
  const valueNorm = norm(value);
  if (['relojes', 'reloj', 'libni'].includes(valueNorm)) return 'relojes';
  // 2026-09-17 FIX (pedido explícito: solo Elizabeth, nadie más del equipo):
  // "los terceros de Relojes y el vendedor Elizabeth" no veían los métodos
  // de pago vigentes. Relojes ya estaba cubierto arriba; a Elizabeth le
  // faltaba su propio nombre en esta lista, porque su vendedor/vendedor_norm
  // guarda literalmente "elizabeth", no "sublicuentas". El resto del equipo
  // (Abner, Geissel, Heber, Jimena, Lucy, Magdiel, Manuel, Wolfteam) se deja
  // exactamente como estaba, sin tocar.
  if (['sublicuentas', 'sublicuenta', 'naara', 'elizabeth'].includes(valueNorm)) return 'sublicuentas';
  if (/^sublicuentas? ?\d{1,2}$/.test(valueNorm)) return 'sublicuentas'; // R228 · «Sublicuentas 1» y «Sublicuentas 2» (sus 3 números) ven Métodos de pago y Sorteos
  return valueNorm;
}

function safeId(value) {
  return clean(value, 120).replace(/[^a-zA-Z0-9_-]/g, '');
}

function uniqueStrings(values, maxItems = 500, maxLen = 160) {
  const out = [];
  const seen = new Set();
  for (const raw of Array.isArray(values) ? values : []) {
    const value = clean(raw, maxLen);
    if (!value || seen.has(value)) continue;
    seen.add(value);
    out.push(value);
    if (out.length >= maxItems) break;
  }
  return out;
}

function editorKind(user) {
  const usuario = norm(user && (user.usuario || user.name || ''));
  if (['sublicuentas', 'naara'].includes(usuario)) return 'admin';
  if (['relojes', 'libni'].includes(usuario)) return 'relojes';
  return '';
}

function vendorCanUsePayments(value) {
  return PAYMENT_VENDOR_KEYS.has(directVendorGroup(value));
}

async function requirePortalEditor(req, res) {
  const auth = clean(req.headers.authorization || '', 4000);
  const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
  if (!token) {
    res.status(401).json({ ok: false, error: 'Sesión requerida.' });
    return null;
  }
  try {
    const user = await admin.auth().verifyIdToken(token);
    // R162: si Sublicuentas se lo activa a otro usuario, entra con el alcance de Relojes; si se lo desactiva, 403.
    const kind0 = editorKind(user);
    const kind = PERMISOS.aplicar(await PERMISOS.contexto(admin.firestore(), user), 'portal-cliente', !!kind0) ? (kind0 || 'relojes') : '';
    if (!kind) {
      res.status(403).json({ ok: false, error: 'Este módulo no está disponible para este usuario.' });
      return null;
    }
    return { user, kind, usuario: norm(user.usuario || user.name || '') };
  } catch (_) {
    res.status(401).json({ ok: false, error: 'Sesión inválida o vencida.' });
    return null;
  }
}

function normalizeDate(value) {
  const date = clean(value, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : '';
}

function todayHonduras() {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Tegucigalpa', year: 'numeric', month: '2-digit', day: '2-digit'
  }).formatToParts(new Date());
  const get = type => parts.find(part => part.type === type)?.value || '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

function normalizeImage(value) {
  const image = String(value == null ? '' : value).trim();
  if (!image) return '';
  if (image.startsWith('data:image/')) {
    if (image.length > MAX_PROMO_IMAGE) throw new Error('La imagen de la promoción pesa demasiado.');
    return image;
  }
  if (/^https:\/\//i.test(image) && image.length <= 2200) return image;
  throw new Error('La imagen de la promoción no es válida.');
}

function normalizePaymentLogo(value, index = 0) {
  const logo = String(value == null ? '' : value).trim();
  if (!logo) return '';
  if (/^data:image\/(?:png|webp);base64,/i.test(logo)) {
    if (logo.length > MAX_PAYMENT_LOGO) throw new Error(`El logo del método ${index + 1} pesa demasiado.`);
    return logo;
  }
  if (/^https:\/\//i.test(logo) && logo.length <= 2200) return logo;
  throw new Error(`El logo del método ${index + 1} debe ser PNG, WebP o usar una dirección https.`);
}

function clampInteger(value, min, max, fallback) {
  const number = Number(value);
  return Number.isFinite(number) ? Math.max(min, Math.min(max, Math.round(number))) : fallback;
}

function normalizeTarget(raw = {}) {
  const type = ['todos', 'vendedores', 'clientes'].includes(clean(raw.tipo, 20))
    ? clean(raw.tipo, 20) : 'todos';
  return {
    tipo: type,
    vendedores: type === 'vendedores' ? uniqueStrings(raw.vendedores, 80).map(norm).filter(Boolean) : [],
    clientes: type === 'clientes' ? uniqueStrings(raw.clientes, 1500) : []
  };
}

function normalizePromotion(raw = {}, previous = {}) {
  const alcance = normalizeTarget(raw.alcance || previous.alcance || {});
  if (alcance.tipo === 'vendedores' && !alcance.vendedores.length) throw new Error('Seleccione al menos un vendedor.');
  if (alcance.tipo === 'clientes' && !alcance.clientes.length) throw new Error('Seleccione al menos un cliente.');
  const titulo = clean(raw.titulo, 100);
  if (!titulo) throw new Error('Escriba el título de la promoción.');
  return {
    titulo,
    descripcion: clean(raw.descripcion, 500),
    etiqueta: clean(raw.etiqueta, 40) || 'PROMOCIÓN',
    precio: clean(raw.precio, 60),
    precioAnterior: clean(raw.precioAnterior, 60),
    imagen: normalizeImage(raw.imagen != null ? raw.imagen : previous.imagen),
    imagenModo: clean(raw.imagenModo != null ? raw.imagenModo : previous.imagenModo, 10) === 'contain' ? 'contain' : 'cover',
    imagenZoom: clampInteger(raw.imagenZoom != null ? raw.imagenZoom : previous.imagenZoom, 100, 250, 100),
    imagenX: clampInteger(raw.imagenX != null ? raw.imagenX : previous.imagenX, 0, 100, 50),
    imagenY: clampInteger(raw.imagenY != null ? raw.imagenY : previous.imagenY, 0, 100, 50),
    color: /^#[0-9a-fA-F]{6}$/.test(clean(raw.color, 7)) ? clean(raw.color, 7) : '#E2231A',
    tituloEstilo: ['clasico', 'degradado', 'brillo', 'deslizante'].includes(clean(raw.tituloEstilo != null ? raw.tituloEstilo : previous.tituloEstilo, 20)) ? clean(raw.tituloEstilo != null ? raw.tituloEstilo : previous.tituloEstilo, 20) : 'clasico',
    ctaTexto: clean(raw.ctaTexto, 50) || 'Solicitar promoción',
    ctaMensaje: clean(raw.ctaMensaje, 300) || `Hola, deseo información sobre la promoción ${titulo}.`,
    fechaInicio: normalizeDate(raw.fechaInicio),
    fechaFin: normalizeDate(raw.fechaFin),
    activa: raw.activa !== false,
    orden: Math.max(0, Math.min(9999, Number(raw.orden) || 0)),
    alcance
  };
}

function normalizePaymentMethod(raw = {}, index = 0) {
  const nombre = clean(raw.nombre, 80);
  const cuenta = clean(raw.cuenta, 100);
  if (!nombre || !cuenta) throw new Error(`Complete el nombre y número del método ${index + 1}.`);
  const logoKey = LOGO_KEYS.has(clean(raw.logoKey, 30)) ? clean(raw.logoKey, 30) : 'custom';
  const logoUrl = normalizePaymentLogo(raw.logoUrl, index);
  return {
    id: safeId(raw.id) || `pago-${Date.now()}-${index + 1}`,
    nombre,
    titular: clean(raw.titular, 130),
    cuenta,
    nota: clean(raw.nota, 120),
    logoKey,
    logoUrl,
    logoZoom: clampInteger(raw.logoZoom, 60, 250, 100),
    logoX: clampInteger(raw.logoX, -50, 50, 0),
    logoY: clampInteger(raw.logoY, -50, 50, 0),
    activo: raw.activo !== false,
    orden: index
  };
}

function paymentConfig(data = {}) {
  const methods = Array.isArray(data.metodos) && data.metodos.length
    ? data.metodos.map((item, index) => normalizePaymentMethod(item, index))
    : DEFAULT_PAYMENT_METHODS.map((item, index) => ({ ...item, orden: index }));
  return {
    metodos: methods,
    avisoPago: clean(data.avisoPago, 220) || '¡No escribir en detalle o asunto!',
    updatedAt: data.updatedAt || ''
  };
}

function clientVendors(client = {}, services = null) {
  const rows = Array.isArray(services) ? services : (Array.isArray(client.servicios) ? client.servicios : []);
  const map = new Map();
  rows.forEach(service => {
    const nombreRaw = clean(service?.vendedor || client.vendedor, 80);
    const idRaw = norm(service?.vendedor_norm || nombreRaw || client.vendedor_norm || client.vendedor || '');
    const id = idRaw === 'geissel' ? 'geisell' : idRaw;
    const nombre = id === 'geisell' ? 'Geisell' : nombreRaw;
    if (id && !map.has(id)) map.set(id, nombre || id);
  });
  if (!map.size) {
    const idRaw = norm(client.vendedor_norm || client.vendedor || '');
    const id = idRaw === 'geissel' ? 'geisell' : idRaw;
    if (id) map.set(id, id === 'geisell' ? 'Geisell' : (clean(client.vendedor, 80) || id));
  }
  return [...map.entries()].map(([id, nombre]) => ({ id, nombre }));
}

function serviceBeneficiaryKey(service = {}) {
  const saved = clean(service?.beneficiarioKey || '', 160);
  if (saved) return saved;
  if (norm(service?.beneficiarioTipo) !== 'tercero') return 'titular';
  const nameKey = norm(service?.beneficiarioNombre || service?.beneficiario)
    .replace(/[^a-z0-9\s]/g, '').replace(/\s+/g, ' ')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80) || 'persona';
  return `tercero-${nameKey}`;
}

function portalRelevantServices(client = {}, pointerData = {}) {
  const services = Array.isArray(client.servicios) ? client.servicios : [];
  const savedKey = clean(pointerData.beneficiarioKey || '', 160);
  if (pointerData.tipo === 'beneficiario' || savedKey) {
    const targetKey = savedKey || 'titular';
    return services.filter(service => serviceBeneficiaryKey(service) === targetKey);
  }

  // Compatibilidad con las URL individuales antiguas: se revalida el índice
  // con compraId igual que /api/acceso para identificar al verdadero usuario.
  const requestedIndex = Number(pointerData.servicioIndex);
  let service = Number.isInteger(requestedIndex) && requestedIndex >= 0 ? services[requestedIndex] : null;
  const purchaseId = clean(pointerData.compraId || '', 180);
  if (!service || purchaseId && clean(service?.compraId || '', 180) !== purchaseId) {
    service = purchaseId ? services.find(item => clean(item?.compraId || '', 180) === purchaseId) : null;
  }
  return service ? [service] : services;
}

function portalIsThirdParty(pointerData = {}, relevantServices = []) {
  const savedKey = clean(pointerData.beneficiarioKey || '', 160);
  if (pointerData.tipo === 'beneficiario' || savedKey) return (savedKey || 'titular') !== 'titular';
  return relevantServices.length === 1 && norm(relevantServices[0]?.beneficiarioTipo) === 'tercero';
}

function promotionMatches(promo, clientId, vendorNorms, today) {
  if (!promo || promo.activa === false) return false;
  if (promo.fechaInicio && promo.fechaInicio > today) return false;
  if (promo.fechaFin && promo.fechaFin < today) return false;
  const target = normalizeTarget(promo.alcance || {});
  if (target.tipo === 'clientes') return target.clientes.includes(clientId);
  if (target.tipo === 'vendedores') return (Array.isArray(vendorNorms) ? vendorNorms : [vendorNorms]).some(v => target.vendedores.includes(v));
  return true;
}

async function publicPortal(db, req, res) {
  const token = clean(req.query && req.query.token, 90);
  if (!/^[A-Za-z0-9_-]{8,80}$/.test(token)) {
    return res.status(400).json({ ok: false, error: 'Enlace inválido.' });
  }
  const pointer = await db.collection('enlaces').doc(token).get();
  if (!pointer.exists || (pointer.data() || {}).activo === false) {
    return res.status(404).json({ ok: false, error: 'Este enlace ya no está disponible.' });
  }
  // R220 · Ficha de alianza (Publinexthn): solo SUS medios de pago (si Diana los autorizó); sin promociones ni sorteos de Sublicuentas.
  if ((pointer.data() || {}).coleccion === 'alianza_clientes') {
    const pd = pointer.data() || {};
    const [cs, as] = await Promise.all([db.collection('alianza_clientes').doc(clean(pd.clienteId, 150)).get(), db.collection('alianzas').doc(clean(pd.allianceId, 60)).get()]);
    if (!cs.exists || (cs.data() || {}).allianceId !== pd.allianceId) return res.status(404).json({ ok: false, error: 'No se encontró el cliente.' });
    const mp = ((as.exists && as.data()) || {}).mediosPago || {};
    const metodos = mp.autorizado ? (mp.lista || []).map(m => ({ nombre: clean(m.nombre, 60), titular: clean(m.titular, 80), cuenta: clean(m.cuenta, 40), nota: clean(m.nota, 120), logoKey: LOGO_KEYS.has(clean(m.logoKey, 30)) ? clean(m.logoKey, 30) : 'custom', activo: true })) : []; // R229 · logo de la biblioteca
    const hoyS = todayHonduras();
    const sor = await db.collection('alianza_sorteos').where('allianceId', '==', pd.allianceId).get();
    const hayS = sor.docs.some(d => { const x = d.data() || {}; return x.allianceId === pd.allianceId && ['activo', 'sorteado'].includes(x.estado) && String(x.fechaInicio || '') <= hoyS; }); // R221
    return res.status(200).json({ ok: true, marca: pd.allianceId, promociones: [], metodosPago: metodos, avisoPago: '', secciones: { promociones: false, pagos: metodos.length > 0, sorteos: hayS } });
  }
  const clientId = clean((pointer.data() || {}).clienteId, 150);
  if (!clientId) return res.status(404).json({ ok: false, error: 'No se encontró el cliente.' });
  const [clientSnap, promoSnap, configSnap] = await Promise.all([
    db.collection('clientes').doc(clientId).get(),
    db.collection(PROMOS_COLLECTION).limit(100).get(),
    db.collection(CONFIG_COLLECTION).doc(CONFIG_DOC).get()
  ]);
  if (!clientSnap.exists) return res.status(404).json({ ok: false, error: 'No se encontró el cliente.' });
  const client = clientSnap.data() || {};
  const pointerData = pointer.data() || {};
  const relevantServices = portalRelevantServices(client, pointerData);
  const vendorNorms = clientVendors(client, relevantServices).map(v => v.id);
  const paymentAccess = vendorNorms.some(vendorCanUsePayments);
  const thirdParty = portalIsThirdParty(pointerData, relevantServices);
  const rafflesAccess = paymentAccess && (!thirdParty || vendorNorms.some(vendor => directVendorGroup(vendor) === 'relojes'));
  const today = todayHonduras();
  const promociones = promoSnap.docs
    .map(doc => ({ id: doc.id, ...(doc.data() || {}) }))
    .filter(promo => promotionMatches(promo, clientId, vendorNorms, today))
    .sort((a, b) => (Number(a.orden) || 0) - (Number(b.orden) || 0) || String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')))
    .slice(0, 20)
    .map(promo => ({
      id: promo.id,
      titulo: clean(promo.titulo, 100), descripcion: clean(promo.descripcion, 500),
      etiqueta: clean(promo.etiqueta, 40), precio: clean(promo.precio, 60),
      precioAnterior: clean(promo.precioAnterior, 60), imagen: String(promo.imagen || ''),
      imagenModo: promo.imagenModo === 'contain' ? 'contain' : 'cover',
      imagenZoom: clampInteger(promo.imagenZoom, 100, 250, 100),
      imagenX: clampInteger(promo.imagenX, 0, 100, 50), imagenY: clampInteger(promo.imagenY, 0, 100, 50),
      color: /^#[0-9a-fA-F]{6}$/.test(String(promo.color || '')) ? promo.color : '#E2231A',
      tituloEstilo: ['clasico', 'degradado', 'brillo', 'deslizante'].includes(clean(promo.tituloEstilo, 20)) ? clean(promo.tituloEstilo, 20) : 'clasico',
      ctaTexto: clean(promo.ctaTexto, 50), ctaMensaje: clean(promo.ctaMensaje, 300),
      fechaFin: normalizeDate(promo.fechaFin)
    }));
  const config = paymentConfig(configSnap.exists ? configSnap.data() : {});
  return res.status(200).json({
    ok: true,
    promociones,
    metodosPago: paymentAccess ? config.metodos.filter(item => item.activo !== false) : [],
    avisoPago: paymentAccess ? config.avisoPago : '',
    secciones: { promociones: true, pagos: paymentAccess, sorteos: rafflesAccess }
  });
}

async function loadAdmin(db, editor) {
  const [promoSnap, configSnap, clientsSnap] = await Promise.all([
    db.collection(PROMOS_COLLECTION).limit(100).get(),
    db.collection(CONFIG_COLLECTION).doc(CONFIG_DOC).get(),
    db.collection('clientes').limit(5000).get()
  ]);
  const restricted = editor && editor.kind === 'relojes';
  const allClients = clientsSnap.docs.map(doc => {
    const data = doc.data() || {};
    const vendedores = clientVendors(data);
    return {
      id: doc.id,
      nombre: clean(data.nombrePerfil || data.nombre || 'Cliente', 100),
      telefono: clean(data.telefono, 40),
      vendedor: vendedores.map(v => v.nombre).join(' + '),
      vendedorNorm: vendedores[0]?.id || '',
      vendedores,
      clienteCompartido: vendedores.length > 1
    };
  });
  const clientes = allClients
    .filter(client => !restricted || client.vendedores.some(v => v.id === 'relojes'))
    .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
  let promociones = promoSnap.docs
    .map(doc => ({ id: doc.id, ...(doc.data() || {}) }));
  if (restricted) promociones = promociones.filter(promo => norm(promo.ownerVendor || '') === 'relojes');
  promociones.sort((a, b) => (Number(a.orden) || 0) - (Number(b.orden) || 0) || String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
  const vendorMap = new Map();
  clientes.forEach(client => {
    client.vendedores.forEach(vendedor => {
      if (!vendorMap.has(vendedor.id)) vendorMap.set(vendedor.id, vendedor.nombre || vendedor.id);
    });
  });
  const config = paymentConfig(configSnap.exists ? configSnap.data() : {});
  return {
    ok: true,
    promociones,
    metodosPago: restricted ? [] : config.metodos,
    avisoPago: restricted ? '' : config.avisoPago,
    clientes,
    vendedores: [...vendorMap.entries()].map(([id, nombre]) => ({ id, nombre })).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es')),
    permisos: { promociones: true, metodosPago: !restricted, soloClientesPropios: restricted, vendedor: restricted ? 'relojes' : '' }
  };
}

async function relojesClientIds(db) {
  const snap = await db.collection('clientes').limit(5000).get();
  return new Set(snap.docs.filter(doc => {
    const d = doc.data() || {};
    return clientVendors(d).some(v => v.id === 'relojes');
  }).map(doc => doc.id));
}

module.exports = async function handler(req, res) {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'private, no-store, max-age=0, must-revalidate');
  res.setHeader('Surrogate-Control', 'no-store');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  if (req.method === 'OPTIONS') return res.status(200).json({ ok: true });
  try {
    const db = getApp().firestore();
    if (req.method === 'GET') return publicPortal(db, req, res);
    if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'Método no permitido.' });
    const editor = await requirePortalEditor(req, res);
    if (!editor) return;
    const user = editor.user;
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const action = clean(body.accion || 'cargar', 40).toLowerCase();
    if (action === 'cargar') return res.status(200).json(await loadAdmin(db, editor));

    if (action === 'guardar_promocion') {
      const id = safeId(body.id);
      const ref = id ? db.collection(PROMOS_COLLECTION).doc(id) : db.collection(PROMOS_COLLECTION).doc();
      const previousSnap = id ? await ref.get() : null;
      const previous = previousSnap && previousSnap.exists ? previousSnap.data() || {} : {};
      if (editor.kind === 'relojes' && id && norm(previous.ownerVendor || '') !== 'relojes') {
        return res.status(403).json({ ok: false, error: 'Relojes solo puede editar sus propias promociones.' });
      }
      let rawPromotion = body.promocion || {};
      if (editor.kind === 'relojes') {
        const allowed = await relojesClientIds(db);
        const requested = uniqueStrings(rawPromotion?.alcance?.clientes, 1500).filter(clientId => allowed.has(clientId));
        if (!requested.length) return res.status(400).json({ ok: false, error: 'Seleccione al menos un cliente de Relojes.' });
        rawPromotion = { ...rawPromotion, alcance: { tipo: 'clientes', vendedores: [], clientes: requested } };
      }
      const now = new Date().toISOString();
      const promotion = normalizePromotion(rawPromotion, previous);
      await ref.set({
        ...promotion,
        ownerVendor: editor.kind === 'relojes' ? 'relojes' : clean(previous.ownerVendor || '', 80),
        createdAt: previous.createdAt || now,
        updatedAt: now,
        updatedBy: clean(user.usuario || user.uid || 'sublicuentas', 80)
      }, { merge: false });
      return res.status(200).json({ ok: true, id: ref.id, promocion: { id: ref.id, ...promotion } });
    }

    if (action === 'eliminar_promocion') {
      const id = safeId(body.id);
      if (!id) return res.status(400).json({ ok: false, error: 'Promoción inválida.' });
      if (editor.kind === 'relojes') {
        const snap = await db.collection(PROMOS_COLLECTION).doc(id).get();
        if (!snap.exists || norm((snap.data() || {}).ownerVendor || '') !== 'relojes') {
          return res.status(403).json({ ok: false, error: 'Relojes solo puede eliminar sus propias promociones.' });
        }
      }
      await db.collection(PROMOS_COLLECTION).doc(id).delete();
      return res.status(200).json({ ok: true, eliminada: id });
    }

    if (action === 'guardar_metodos') {
      if (editor.kind !== 'admin') return res.status(403).json({ ok: false, error: 'Métodos de pago es exclusivo de Sublicuentas.' });
      const rawMethods = Array.isArray(body.metodosPago) ? body.metodosPago : [];
      if (!rawMethods.length) return res.status(400).json({ ok: false, error: 'Agregue al menos un método de pago.' });
      if (rawMethods.length > 30) return res.status(400).json({ ok: false, error: 'El máximo es de 30 métodos de pago.' });
      const methods = rawMethods.map(normalizePaymentMethod);
      if (methods.reduce((total, method) => total + method.logoUrl.length, 0) > MAX_PAYMENT_LOGOS_TOTAL) {
        return res.status(400).json({ ok: false, error: 'Los logos juntos pesan demasiado. Use imágenes PNG más pequeñas.' });
      }
      const now = new Date().toISOString();
      await db.collection(CONFIG_COLLECTION).doc(CONFIG_DOC).set({
        metodos: methods,
        avisoPago: clean(body.avisoPago, 220) || '¡No escribir en detalle o asunto!',
        updatedAt: now,
        updatedBy: clean(user.usuario || user.uid || 'sublicuentas', 80)
      }, { merge: true });
      return res.status(200).json({ ok: true, metodosPago: methods, updatedAt: now });
    }

    return res.status(400).json({ ok: false, error: 'Acción no soportada.' });
  } catch (error) {
    console.error('PORTAL_CLIENTE_ERROR', error);
    return res.status(500).json({ ok: false, error: error && error.message ? error.message : 'No se pudo completar la operación.' });
  }
};
