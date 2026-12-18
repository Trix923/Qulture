// Partie en cours, gardée dans un cookie chiffré (pas besoin de base de données).
//
// Le cookie est chiffré et signé avec AES-GCM : le joueur ne peut ni le lire (les œuvres à deviner
// restent secrètes) ni le modifier (score, temps...). La clé vient de la variable SECRET
// (wrangler secret put SECRET en ligne ; fichier .dev.vars en local).
//
// Règles du temps : c'est le SERVEUR qui chronomètre. Le navigateur prévient quand l'image commence à
// se dépixelliser (/api/manche/debut) ; les points d'une bonne réponse sont calculés à partir du temps
// mesuré par le serveur. Recharger la page ne remet donc pas le chrono à zéro.

import type { Context } from "hono";
import { getCookie, setCookie } from "hono/cookie";
import { INDEX } from "./donnees";

export const NB_MANCHES = 10;        // une partie = 10 œuvres à deviner
export const T_TOTAL = 30;           // durée d'une manche, en secondes (même valeur que t_total dans jeu.js)
export const VIES = 3;               // mauvaises réponses permises par manche
const GRACE = 2.5;                   // les 2,5 premières secondes rapportent 1000 points (comme dans jeu.js)
const MARGE_RESEAU = 1;              // écart toléré (s) entre le temps du navigateur et celui du serveur

export type Issue = "gagne" | "perdu" | "temps";

export interface Manche {
  id: number;                // œuvre à deviner
  issue: Issue | null;       // null tant que la manche n'est pas finie
  points: number;
  temps: number | null;      // secondes mises (une décimale)
  trouvee: boolean;          // une bonne réponse a été vérifiée par /api/verifier
  cree: number;              // quand la manche a été tirée (ms)
  debut: number | null;      // quand l'image a commencé à se dépixelliser (ms), envoyé par jeu.js
  erreurs: number;           // mauvaises réponses données
}

export interface Partie {
  version: string;           // version des données : une partie commencée avec d'autres données est abandonnée
  compte: number;            // joueur connecté (un autre compte sur le même navigateur ne la reprend pas)
  notee?: boolean;           // déjà comptée dans les statistiques du joueur (écran de fin)
  filtres: string;           // réglages de la partie ("type=film&niveau=connu&..."), pour rejouer avec les mêmes
  manches: Manche[];
}

// ---------- Cookie ----------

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

// Base64 utilisable dans un cookie (- et _ au lieu de + et /, sans =)
const en_base64 = (octets: Uint8Array) =>
  btoa(String.fromCharCode(...octets)).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
const de_base64 = (texte: string) =>
  Uint8Array.from(atob(texte.replaceAll("-", "+").replaceAll("_", "/")), (c) => c.charCodeAt(0));

function secret_de(c: Context): string {
  const secret = (c.env as { SECRET?: string }).SECRET;
  if (!secret || secret.length < 16) {
    throw new Error("Variable SECRET absente ou trop courte (voir le README : wrangler secret put SECRET).");
  }
  return secret;
}

export async function lire_partie(c: Context): Promise<Partie | null> {
  const valeur = getCookie(c, NOM_COOKIE);
  if (!valeur) return null;
  try {
    const [iv, donnees] = valeur.split(".").map(de_base64);
    const clair = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, await cle(secret_de(c)), donnees);
    const partie = JSON.parse(decodeur.decode(clair)) as Partie;
    const joueur = c.get("joueur") as { id: number } | null | undefined;
    return partie.version === INDEX.version && partie.compte === joueur?.id ? partie : null;
  } catch {
    return null;   // cookie modifié, ou chiffré avec une autre clé : pas de partie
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

// ---------- Règles ----------

export function nouvelle_partie(filtres: string, compte: number): Partie {
  return { version: INDEX.version, compte, filtres, manches: [] };
}

export function nouvelle_manche(id: number, maintenant: number): Manche {
  return { id, issue: null, points: 0, temps: null, trouvee: false, cree: maintenant, debut: null, erreurs: 0 };
}

export const score = (partie: Partie) => partie.manches.reduce((total, m) => total + m.points, 0);

// Points pour une bonne réponse au temps t (en secondes) : 1000 jusqu'à 2,5 s, puis baisse linéaire
// jusqu'à 1 point à T_TOTAL. Même formule que points() dans jeu.js.
export function points(t: number): number {
  const avancement = Math.min(Math.max(0, t - GRACE) / (T_TOTAL - GRACE), 1);
  return Math.max(1, Math.round(1000 - 999 * avancement));
}

// Secondes écoulées depuis le début de la manche (depuis le tirage si le navigateur n'a pas prévenu)
export const ecoule = (manche: Manche, maintenant: number) => (maintenant - (manche.debut ?? manche.cree)) / 1000;

// Temps retenu pour une réponse : celui du navigateur s'il est proche de celui du serveur (le délai du
// réseau ne pénalise pas le joueur), jamais plus d'une seconde de mieux (envoyer un faux temps ne paie pas).
export function temps_reponse(manche: Manche, temps_navigateur: number, maintenant: number): number {
  const serveur = ecoule(manche, maintenant);
  const proche = Number.isFinite(temps_navigateur) && Math.abs(temps_navigateur - serveur) <= MARGE_RESEAU;
  return Math.min(T_TOTAL, Math.max(0, proche ? temps_navigateur : serveur - MARGE_RESEAU));
}

// La manche peut-elle encore recevoir des réponses ?
export const ouverte = (manche: Manche, maintenant: number) =>
  manche.issue === null && !manche.trouvee && manche.erreurs < VIES && ecoule(manche, maintenant) <= T_TOTAL + 5;

// Termine une manche que le navigateur n'a pas pu enregistrer (page rechargée ou fermée au mauvais moment) :
// bonne réponse déjà vérifiée -> gagnée ; plus de vies -> perdue ; temps dépassé -> temps écoulé.
// Une manche pas encore commencée (écran "Commencer") ou encore en cours reste ouverte.
export function cloturer_si_finie(manche: Manche, maintenant: number) {
  if (manche.issue !== null) return;
  if (manche.trouvee) {
    manche.issue = "gagne";
  } else if (manche.erreurs >= VIES) {
    manche.issue = "perdu";
  } else if (manche.debut !== null && ecoule(manche, maintenant) >= T_TOTAL) {
    manche.issue = "temps";
    manche.temps = T_TOTAL;
  }
}
