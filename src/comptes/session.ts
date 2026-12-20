// Côté worker : qui est connecté (cookie "session"), accès réservé aux comptes, cookies signés.

import type { Context, MiddlewareHandler } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import type { Env } from "../env";
import type { Joueur } from "./logique";

export type Variables = { joueur: Joueur | null };
export type Ctx = Context<{ Bindings: Env; Variables: Variables }>;

export const comptes = (env: Env) => env.COMPTES.get(env.COMPTES.idFromName("comptes"));

const COOKIE = "session";
const DUREE = 30 * 24 * 3600;
const securise = (c: Context) => new URL(c.req.url).protocol === "https:";

// Sessions déjà vérifiées par cette instance du worker, gardées 30 s (évite d'interroger les comptes à
// chaque page)
const CACHE_MS = 30_000;
const cache = new Map<string, { joueur: Joueur | null; jusqua: number }>();

export const session: MiddlewareHandler<{ Bindings: Env; Variables: Variables }> = async (c, next) => {
  const jeton = getCookie(c, COOKIE);
  let joueur: Joueur | null = null;
  if (jeton) {
    const connu = cache.get(jeton);
    if (connu && connu.jusqua > Date.now()) {
      joueur = connu.joueur;
    } else {
      joueur = await comptes(c.env).session(jeton);
      if (cache.size > 1000) cache.clear();
      cache.set(jeton, { joueur, jusqua: Date.now() + CACHE_MS });
      // Le cookie est prolongé comme la session (30 jours après la dernière visite)
      if (joueur) poser_cookie(c, jeton);
      else deleteCookie(c, COOKIE, { path: "/", secure: securise(c) });
    }
  }
  c.set("joueur", joueur);
  await next();
};

const poser_cookie = (c: Context, jeton: string) =>
  setCookie(c, COOKIE, jeton, { path: "/", httpOnly: true, secure: securise(c), sameSite: "Lax", maxAge: DUREE });

export async function ouvrir_session(c: Ctx, joueur: Joueur) {
  const jeton = await comptes(c.env).ouvrir_session(joueur.id);
  cache.set(jeton, { joueur, jusqua: Date.now() + CACHE_MS });
  poser_cookie(c, jeton);
}

export async function fermer_session(c: Ctx) {
  const jeton = getCookie(c, COOKIE);
  if (jeton) {
    cache.delete(jeton);
    await comptes(c.env).fermer_session(jeton);
  }
  deleteCookie(c, COOKIE, { path: "/", secure: securise(c) });
}

// Toutes les sessions d'un compte fermées (déconnexion partout, nouveau mot de passe) : on les oublie aussi
// dans le cache de cette instance (les autres instances les oublient au plus tard 30 s après)
export function oublier_compte(compte: number) {
  for (const [jeton, s] of cache) if (s.joueur?.id === compte) cache.delete(jeton);
}

// Le pseudo a changé : la session en cache aussi
export function maj_session(c: Ctx, joueur: Joueur) {
  const jeton = getCookie(c, COOKIE);
  if (jeton) cache.set(jeton, { joueur, jusqua: Date.now() + CACHE_MS });
}

// Adresse de retour après connexion : seulement une page de ce site ("/salon", jamais "//autre-site.com")
export function retour_sur(brut: string | undefined | null): string {
  return brut && brut.startsWith("/") && !brut.startsWith("//") && !brut.startsWith("/\\") ? brut : "/salon";
}

// Pages et API réservées aux joueurs connectés (les profils des autres joueurs aussi : seuls les joueurs les voient)
const RESERVEES = [/^\/profil/, /^\/compte/, /^\/amis/, /^\/salon/, /^\/joueur\//];

export const exiger_compte: MiddlewareHandler<{ Bindings: Env; Variables: Variables }> = async (c, next) => {
  const chemin = c.req.path;
  if (c.get("joueur") || !RESERVEES.some((r) => r.test(chemin))) return next();
  if (chemin.endsWith("/ws") || chemin.endsWith("/image") || (chemin.startsWith("/amis/") && chemin !== "/amis/")) {
    return c.json({ ok: false, erreur: "connexion" }, 401);
  }
  const url = new URL(c.req.url);
  return c.redirect("/connexion?retour=" + encodeURIComponent(url.pathname + url.search));
};

// Formulaires (POST) : seulement depuis les pages du site. Les cookies sont déjà en SameSite=Lax ; on refuse
// en plus toute requête dont l'origine annoncée est un autre site.
export const meme_origine: MiddlewareHandler = async (c, next) => {
  if (c.req.method === "POST") {
    const origine = c.req.header("Origin");
    const site = c.req.header("Sec-Fetch-Site");
    if ((origine && origine !== "null" && new URL(origine).host !== new URL(c.req.url).host) || site === "cross-site") {
      return c.text("Requête refusée", 403);
    }
  }
  return next();
};

// ---------- Cookies signés (HMAC-SHA256 avec la clé SECRET) ----------
// Pour ce qui doit survivre à un aller-retour chez Google / Discord / Twitch sans base de données :
// l'état de la connexion en cours, l'inscription en attente du choix du pseudo.

const encodeur = new TextEncoder();
const b64 = (octets: Uint8Array) => btoa(String.fromCharCode(...octets)).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
const de_b64 = (texte: string) => Uint8Array.from(atob(texte.replaceAll("-", "+").replaceAll("_", "/")), (c) => c.charCodeAt(0));

async function cle_hmac(env: Env) {
  if (!env.SECRET || env.SECRET.length < 16) throw new Error("Variable SECRET absente ou trop courte.");
  return crypto.subtle.importKey("raw", encodeur.encode("cookies-signes:" + env.SECRET), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
}

export async function ecrire_signe(c: Ctx, nom: string, valeur: object, secondes: number) {
  const contenu = b64(encodeur.encode(JSON.stringify({ ...valeur, exp: Date.now() + secondes * 1000 })));
  const signature = b64(new Uint8Array(await crypto.subtle.sign("HMAC", await cle_hmac(c.env), encodeur.encode(nom + "." + contenu))));
  setCookie(c, nom, contenu + "." + signature, { path: "/", httpOnly: true, secure: securise(c), sameSite: "Lax", maxAge: secondes });
}

export async function lire_signe<T>(c: Ctx, nom: string): Promise<T | null> {
  const brut = getCookie(c, nom);
  if (!brut) return null;
  try {
    const [contenu, signature] = brut.split(".");
    const bon = await crypto.subtle.verify("HMAC", await cle_hmac(c.env), de_b64(signature), encodeur.encode(nom + "." + contenu));
    if (!bon) return null;
    const valeur = JSON.parse(new TextDecoder().decode(de_b64(contenu)));
    return valeur.exp > Date.now() ? (valeur as T) : null;
  } catch {
    return null;
  }
}

export const effacer_cookie = (c: Ctx, nom: string) => deleteCookie(c, nom, { path: "/", secure: securise(c) });
