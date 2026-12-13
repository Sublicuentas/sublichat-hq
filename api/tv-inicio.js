// api/tv-inicio.js · Dic-2026 · Tendencias del día para el Inicio de la app "Sublicuentas TV 2.0".
//
//   GET https://sublichat.capuchino.lat/api/tv-inicio
//   Header: X-App-Key: <clave de la app>  (la misma de api/iptv-dns.js)
//
// Responde:
//   { ok:true, actualizado:"ISO", peliculas:[...20], series:[...20] }
//   cada item: { tmdb, titulo, original, anio, generos:[..], puntuacion, sinopsis, poster, fondo }
// La app cruza estos títulos con el catálogo de la lista IPTV (por id de TMDB o por título)
// y solo muestra los que el cliente puede reproducir.
//
// Usa la misma variable de Vercel que api/tmdb.js: TMDB_API_KEY (API Key v3).
// La llave de TMDB nunca va dentro de la APK.

const APP_KEY_DEFAULT = "SUBLITV-HN-2026-DNS";
const IMG = "https://image.tmdb.org/t/p/";
let cache = { at: 0, data: null };
const uso = new Map();

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function tmdb(path, KEY) {
  const url = `https://api.themoviedb.org/3${path}${path.includes("?") ? "&" : "?"}api_key=${encodeURIComponent(KEY)}`;
  let ultimo = null;
  for (let i = 0; i < 4; i++) {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 8000);
    try {
      const r = await fetch(url, { signal: ctrl.signal });
      const data = await r.json().catch(() => null);
      if (r.ok && data && !data.status_code) return data;
      ultimo = new Error((data && data.status_message) || "HTTP " + r.status);
    } catch (e) {
      ultimo = e;
    } finally {
      clearTimeout(t);
    }
    await sleep(400 + i * 500);
  }
  throw ultimo || new Error("TMDB no respondió");
}

function permitido(ip) {
  const ahora = Date.now();
  const st = uso.get(ip) || { desde: ahora, n: 0 };
  if (ahora - st.desde > 60_000) { st.desde = ahora; st.n = 0; }
  st.n += 1;
  uso.set(ip, st);
  if (uso.size > 2000) for (const [k, v] of uso) if (ahora - v.desde > 120_000) uso.delete(k);
  return st.n <= 30;
}

function mapear(lista, generos, tipo) {
  return (lista || [])
    .filter((x) => x && (x.backdrop_path || x.poster_path))
    .slice(0, 20)
    .map((x) => {
      const fecha = tipo === "tv" ? x.first_air_date : x.release_date;
      return {
        tmdb: x.id,
        titulo: (tipo === "tv" ? x.name : x.title) || "",
        original: (tipo === "tv" ? x.original_name : x.original_title) || "",
        anio: fecha ? String(fecha).slice(0, 4) : "",
        generos: (x.genre_ids || []).map((g) => generos[g]).filter(Boolean).slice(0, 2),
        puntuacion: Math.round((Number(x.vote_average) || 0) * 10) / 10,
        sinopsis: x.overview || "",
        poster: x.poster_path ? IMG + "w342" + x.poster_path : "",
        fondo: x.backdrop_path ? IMG + "w1280" + x.backdrop_path : (x.poster_path ? IMG + "w780" + x.poster_path : ""),
      };
    });
}

async function armar(KEY) {
  const [pel, ser, gp, gs] = await Promise.all([
    tmdb("/trending/movie/day?language=es-MX", KEY),
    tmdb("/trending/tv/day?language=es-MX", KEY),
    tmdb("/genre/movie/list?language=es-MX", KEY).catch(() => ({ genres: [] })),
    tmdb("/genre/tv/list?language=es-MX", KEY).catch(() => ({ genres: [] })),
  ]);
  const g = {};
  for (const x of [...(gp.genres || []), ...(gs.genres || [])]) g[x.id] = x.name;
  return {
    ok: true,
    actualizado: new Date().toISOString(),
    peliculas: mapear(pel.results, g, "movie"),
    series: mapear(ser.results, g, "tv"),
  };
}

export default async function handler(req, res) {
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Robots-Tag", "noindex, nofollow");
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ ok: false });
  }
  const clave = String(req.headers["x-app-key"] || "");
  const esperada = process.env.SUBLI_TV_APP_KEY || APP_KEY_DEFAULT;
  if (!clave || clave !== esperada) return res.status(403).json({ ok: false });
  const ip = String(req.headers["x-forwarded-for"] || req.socket?.remoteAddress || "").split(",")[0].trim();
  if (!permitido(ip)) return res.status(429).json({ ok: false });

  const KEY = (process.env.TMDB_API_KEY || "").trim();
  if (!KEY) return res.status(200).json({ ok: false, error: "Falta TMDB_API_KEY en Vercel", peliculas: [], series: [] });

  try {
    if (!cache.data || Date.now() - cache.at > 30 * 60 * 1000) {
      cache = { at: Date.now(), data: await armar(KEY) };
    }
    res.setHeader("Cache-Control", "public, max-age=0, s-maxage=1800, stale-while-revalidate=3600");
    return res.status(200).json(cache.data);
  } catch (e) {
    if (cache.data) return res.status(200).json(cache.data);
    return res.status(200).json({ ok: false, error: "TMDB: " + ((e && e.message) || "sin respuesta"), peliculas: [], series: [] });
  }
}
