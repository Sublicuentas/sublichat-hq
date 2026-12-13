// api/iptv-dns.js · Dic-2026 · Lista de DNS para la app Android "Sublicuentas TV".
//
// La app pide esta URL cada vez que abre y cada vez que carga el catálogo:
//   GET https://sublichat.capuchino.lat/api/iptv-dns?id=<deviceId>
//   Header: X-App-Key: <clave de la app>
// Responde un arreglo JSON de URLs, por ejemplo:
//   ["http://latgt.com:8080","http://liontv.es:80","http://latinostream.xyz:80"]
// La app prueba cada servidor con el usuario y la contraseña del cliente y se queda con el que responde.
//
// Fuente: las MISMAS URLs de Sublichat Web (Bodega → URLs TV Digital), que viven en
// Firestore configuracion_tv_digital/urls. Al cambiar una URL ahí, la app la toma sola
// (caché de 60 s en el servidor; no hay que recompilar la APK).
//
// Opcional en Firestore: configuracion_tv_digital/app_sublicuentas_tv
//   { dnsExtra: ["http://otro-servidor.com:8080"], ocultar: ["liontv"] }
//   · dnsExtra → servidores que solo usa la app (van al final de la lista).
//   · ocultar  → claves de proveedor que NO se mandan a la app.
//
// Variables en Vercel (ya existentes): FIREBASE_PROJECT_ID / FIREBASE_CLIENT_EMAIL / FIREBASE_PRIVATE_KEY
// Opcional: SUBLI_TV_APP_KEY (si no existe se usa la clave que trae la APK 1.0).

import admin from "firebase-admin";
import tvDigital from "./_tv-digital.js";

const APP_KEY_DEFAULT = "SUBLITV-HN-2026-DNS";
const APP_DOC = "app_sublicuentas_tv";
const uso = new Map();

function getApp() {
  if (admin.apps.length) return admin.app();
  const projectId = process.env.FIREBASE_PROJECT_ID;
  const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
  let privateKey = process.env.FIREBASE_PRIVATE_KEY || "";
  privateKey = privateKey.replace(/\\n/g, "\n");
  return admin.initializeApp({ credential: admin.credential.cert({ projectId, clientEmail, privateKey }) });
}

function permitido(ip) {
  const ahora = Date.now();
  const st = uso.get(ip) || { desde: ahora, n: 0 };
  if (ahora - st.desde > 60_000) { st.desde = ahora; st.n = 0; }
  st.n += 1;
  uso.set(ip, st);
  if (uso.size > 2000) for (const [k, v] of uso) if (ahora - v.desde > 120_000) uso.delete(k);
  return st.n <= 60;
}

function limpiar(url) {
  const ok = tvDigital.validarUrlTv(url);
  return ok ? ok.replace(/\/+$/, "") : "";
}

function respaldo() {
  return Object.values(tvDigital.URLS_POR_DEFECTO).map((v) => limpiar(v.url)).filter(Boolean);
}

export default async function handler(req, res) {
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Robots-Tag", "noindex, nofollow");

  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).send("[]");
  }
  const clave = String(req.headers["x-app-key"] || "");
  const esperada = process.env.SUBLI_TV_APP_KEY || APP_KEY_DEFAULT;
  if (!clave || clave !== esperada) return res.status(403).send("[]");

  const ip = String(req.headers["x-forwarded-for"] || req.socket?.remoteAddress || "").split(",")[0].trim();
  if (!permitido(ip)) return res.status(429).send("[]");

  let lista = [];
  try {
    const db = getApp().firestore();
    const urls = await tvDigital.leerUrlsTv(db);
    let extra = [], ocultar = [];
    try {
      const snap = await db.collection("configuracion_tv_digital").doc(APP_DOC).get();
      if (snap.exists) {
        const d = snap.data() || {};
        extra = Array.isArray(d.dnsExtra) ? d.dnsExtra : [];
        ocultar = Array.isArray(d.ocultar) ? d.ocultar.map((x) => String(x).toLowerCase()) : [];
      }
    } catch (_) { /* sin documento opcional */ }
    for (const [prov, v] of Object.entries(urls || {})) {
      if (!v || v.activo === false || ocultar.includes(prov)) continue;
      const u = limpiar(v.url);
      if (u) lista.push(u);
    }
    for (const e of extra) { const u = limpiar(e); if (u) lista.push(u); }
  } catch (_) {
    lista = respaldo();
  }
  lista = [...new Set(lista)];
  if (!lista.length) lista = respaldo();

  res.setHeader("Cache-Control", "public, max-age=0, s-maxage=60, stale-while-revalidate=300");
  return res.status(200).send(JSON.stringify(lista));
}
