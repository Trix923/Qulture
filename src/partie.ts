// Game in progress, kept in an encrypted cookie (no database needed).
//
// The cookie is encrypted and signed with AES-GCM: the player can neither read it (the works to guess
// stay secret) nor change it (score, time...). The key comes from the SECRET variable
// (wrangler secret put SECRET; .dev.vars locally).

import type { Context } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { INDEX } from "./donnees";

export const NB_MANCHES = 10;        // a game = 10 works to guess
export const T_TOTAL = 30;           // duration of a round, in seconds (same as t_total in jeu.js)
export const VIES = 3;               // wrong answers allowed per round

export type Issue = "gagne" | "perdu" | "temps";

export interface Manche {
  id: number;                // work to guess
  issue: Issue | null;       // null while the round is not over
  points: number;
  temps: number | null;      // seconds taken (one decimal)
  trouvee: boolean;          // a right answer was checked by /api/verifier
  cree: number;              // when the round was drawn (ms)
  debut: number | null;      // when the image started to depixelate (ms, sent by jeu.js)
  erreurs: number;           // wrong answers so far
}

export interface Partie {
  version: string;           // data version: a game started with other data is dropped
  filtres: string;           // settings of the game ("type=film&niveau=connu&..."), to replay with the same
  manches: Manche[];
}

const NOM_COOKIE = "partie";
const encodeur = new TextEncoder();
const decodeur = new TextDecoder();
let cle_cache: { secret: string; cle: CryptoKey } | null = null;

async function cle(secret: string): Promise<CryptoKey> {
  if (cle_cache?.secret !== secret) {
    const empreinte = await crypto.subtle.digest("SHA-256", encodeur.encode(secret));
    cle_cache = { secret, cle: await crypto.subtle.importKey("raw", empreinte, "AES-GCM", false, ["encrypt", "decrypt"]) };
  }
  return cle_cache.cle;
}

const en_base64 = (octets: Uint8Array) =>
  btoa(String.fromCharCode(...octets)).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
const de_base64 = (texte: string) =>
  Uint8Array.from(atob(texte.replaceAll("-", "+").replaceAll("_", "/")), (c) => c.charCodeAt(0));

function secret_de(c: Context): string {
  const secret = (c.env as { SECRET?: string }).SECRET;
  if (!secret || secret.length < 16) throw new Error("The SECRET variable is missing (see README: wrangler secret put SECRET).");
  return secret;
}

export async function lire_partie(c: Context): Promise<Partie | null> {
  const valeur = getCookie(c, NOM_COOKIE);
  if (!valeur) return null;
  try {
    const [iv, donnees] = valeur.split(".").map(de_base64);
    const clair = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, await cle(secret_de(c)), donnees);
    const partie = JSON.parse(decodeur.decode(clair)) as Partie;
    return partie.version === INDEX.version ? partie : null;
  } catch {
    return null;   // altered cookie, or encrypted with another key: no game
  }
}

export async function ecrire_partie(c: Context, partie: Partie) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const chiffre = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await cle(secret_de(c)),
    encodeur.encode(JSON.stringify(partie)));
  setCookie(c, NOM_COOKIE, en_base64(iv) + "." + en_base64(new Uint8Array(chiffre)), {
    path: "/", httpOnly: true, sameSite: "Lax", secure: new URL(c.req.url).protocol === "https:", maxAge: 24 * 3600,
  });
}

export function effacer_partie(c: Context) {
  deleteCookie(c, NOM_COOKIE, { path: "/" });
}

export function nouvelle_partie(filtres: string): Partie {
  return { version: INDEX.version, filtres, manches: [] };
}

export const score = (partie: Partie) => partie.manches.reduce((total, m) => total + m.points, 0);

// Points for finding at time t (in seconds): 1000 until 2.5 s, then down linearly to 1 point at T_TOTAL.
// Same formula as points() in jeu.js.
export function points(t: number): number {
  const GRACE = 2.5;
  const avancement = Math.min(Math.max(0, t - GRACE) / (T_TOTAL - GRACE), 1);
  return Math.max(1, Math.round(1000 - 999 * avancement));
}
