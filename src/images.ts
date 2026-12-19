// Images des œuvres : celles d'autres sites (TMDB, IGDB, MyAnimeList, Rolling Stone, Goodreads, logos des
// clubs...), gardées dans le cache de Cloudflare, et celles que Qulture sert lui-même (drapeaux, dans
// public/_i/, que seul le worker peut lire).

import type { Env } from "./env";

const ENTETES = { "User-Agent": "Qulture/2.0 (+https://github.com/Trix923/Qulture)" };

// L'image à cette adresse, ou null si elle ne répond pas (site injoignable, page d'erreur, pas une image)
export async function lire_image(env: Env, adresse: string, attendre: (p: Promise<unknown>) => void): Promise<Response | null> {
  if (adresse.startsWith("/_i/")) {
    const r = await env.ASSETS.fetch(new Request("https://assets.local" + adresse));
    return r.ok ? r : null;
  }
  const cache = caches.default;
  const cle = new Request(adresse);
  const deja = await cache.match(cle);
  if (deja) return deja;
  let origine: Response;
  try {
    origine = await fetch(adresse, { headers: ENTETES });
  } catch {
    return null;
  }
  const type = origine.headers.get("Content-Type") ?? "image/jpeg";
  if (!origine.ok || !type.startsWith("image/")) return null;
  const image = new Response(origine.body, { headers: { "Content-Type": type, "Cache-Control": "public, max-age=2592000" } });
  attendre(cache.put(cle, image.clone()));
  return image;
}
