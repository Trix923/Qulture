// Connexion avec Google, Discord, Twitch ou X (OAuth 2, "authorization code", avec PKCE).
//
// Chaque service n'est proposé que si ses clés sont configurées (secrets du worker, voir le README) :
//   GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET, DISCORD_CLIENT_ID / DISCORD_CLIENT_SECRET,
//   TWITCH_CLIENT_ID / TWITCH_CLIENT_SECRET, X_CLIENT_ID / X_CLIENT_SECRET.
// Adresse de retour à déclarer chez chacun : https://<site>/connexion/<service>/retour
// On ne demande que l'identifiant du compte, son nom et sa photo (pas l'adresse e-mail).

import type { Env } from "../env";
import type { Fournisseur } from "./logique";
import { FOURNISSEURS } from "./logique";

export interface Profil {
  sujet: string;
  nom: string;
  photo: string | null;   // adresse de la photo du compte (vérifiée par photo_sure)
}

// Sites des photos de profil des services : seules ces adresses sont téléchargées par le serveur
const SITES_PHOTOS = [/^lh\d\.googleusercontent\.com$/, /^cdn\.discordapp\.com$/, /^static-cdn\.jtvnw\.net$/, /^pbs\.twimg\.com$/];
export function photo_sure(brut: unknown): string | null {
  if (typeof brut !== "string" || brut.length > 500) return null;
  try {
    const url = new URL(brut);
    return url.protocol === "https:" && SITES_PHOTOS.some((r) => r.test(url.hostname)) ? url.toString() : null;
  } catch {
    return null;
  }
}

interface Config {
  nom: string;
  autorisation: string;
  jeton: string;
  portee: string;
  basic?: boolean;   // clés envoyées dans l'en-tête Authorization (X) plutôt que dans le corps
  pkce?: boolean;    // PKCE obligatoire (X) ; les autres services restent comme avant
  profil: (acces: string, client_id: string) => Promise<Profil | null>;
}

async function json(url: string, entetes: Record<string, string>) {
  const r = await fetch(url, { headers: { Accept: "application/json", ...entetes } });
  return r.ok ? (r.json() as Promise<Record<string, unknown>>) : null;
}

const CONFIGS: Record<Fournisseur, Config> = {
  google: {
    nom: "Google",
    autorisation: "https://accounts.google.com/o/oauth2/v2/auth",
    jeton: "https://oauth2.googleapis.com/token",
    portee: "openid profile",
    profil: async (acces) => {
      const p = await json("https://openidconnect.googleapis.com/v1/userinfo", { Authorization: "Bearer " + acces });
      // Photo en 256 x 256 (Google l'envoie en 96 x 96 par défaut)
      const photo = typeof p?.picture === "string" ? p.picture.replace(/=s\d+(-c)?$/, "") + "=s256-c" : null;
      return p?.sub ? { sujet: String(p.sub), nom: String(p.given_name ?? p.name ?? ""), photo: photo_sure(photo) } : null;
    },
  },
  discord: {
    nom: "Discord",
    autorisation: "https://discord.com/oauth2/authorize",
    jeton: "https://discord.com/api/oauth2/token",
    portee: "identify",
    profil: async (acces) => {
      const p = await json("https://discord.com/api/users/@me", { Authorization: "Bearer " + acces });
      // Pas de photo choisie (avatar par défaut de Discord) : rien
      const photo = typeof p?.avatar === "string" && /^(a_)?[0-9a-f]+$/.test(p.avatar)
        ? `https://cdn.discordapp.com/avatars/${p.id}/${p.avatar}.png?size=256` : null;
      return p?.id ? { sujet: String(p.id), nom: String(p.global_name ?? p.username ?? ""), photo: photo_sure(photo) } : null;
    },
  },
  twitch: {
    nom: "Twitch",
    autorisation: "https://id.twitch.tv/oauth2/authorize",
    jeton: "https://id.twitch.tv/oauth2/token",
    portee: "",
    profil: async (acces, client_id) => {
      const p = await json("https://api.twitch.tv/helix/users", { Authorization: "Bearer " + acces, "Client-Id": client_id });
      const u = (p?.data as Record<string, unknown>[] | undefined)?.[0];
      return u?.id ? { sujet: String(u.id), nom: String(u.display_name ?? u.login ?? ""), photo: photo_sure(String(u.profile_image_url ?? "").includes("user-default-pictures") ? null : u.profile_image_url) } : null;
    },
  },
  x: {
    nom: "X",
    autorisation: "https://x.com/i/oauth2/authorize",
    jeton: "https://api.x.com/2/oauth2/token",
    portee: "users.read tweet.read",
    basic: true,
    pkce: true,
    profil: async (acces) => {
      const p = await json("https://api.x.com/2/users/me?user.fields=profile_image_url", { Authorization: "Bearer " + acces });
      const u = p?.data as Record<string, unknown> | undefined;
      // Photo en 400 x 400 (X l'envoie en 48 x 48 : "_normal") ; pas de photo choisie : rien
      const brute = typeof u?.profile_image_url === "string" && !u.profile_image_url.includes("default_profile_images")
        ? u.profile_image_url.replace("_normal.", "_400x400.") : null;
      return u?.id ? { sujet: String(u.id), nom: String(u.name ?? u.username ?? ""), photo: photo_sure(brute) } : null;
    },
  },
};

// PKCE : un "vérifieur" au hasard reste dans le cookie signé du navigateur, seule son empreinte part chez le service
export const nouveau_verifieur = () => (crypto.randomUUID() + crypto.randomUUID()).replaceAll("-", "");
async function defi(verifieur: string): Promise<string> {
  const h = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifieur)));
  return btoa(String.fromCharCode(...h)).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

export const nom_fournisseur = (f: Fournisseur) => CONFIGS[f].nom;

function cles(env: Env, f: Fournisseur): { id: string; secret: string } | null {
  const e = env as unknown as Record<string, string | undefined>;
  const id = e[f.toUpperCase() + "_CLIENT_ID"];
  const secret = e[f.toUpperCase() + "_CLIENT_SECRET"];
  return id && secret ? { id, secret } : null;
}

// Services configurés, dans l'ordre d'affichage
export const fournisseurs_actifs = (env: Env): Fournisseur[] =>
  FOURNISSEURS.filter((f) => cles(env, f) !== null);

const adresse_retour = (origine: string, f: Fournisseur) => `${origine}/connexion/${f}/retour`;

export async function url_autorisation(env: Env, f: Fournisseur, origine: string, etat: string, verifieur: string): Promise<string | null> {
  const k = cles(env, f);
  if (!k) return null;
  const params = new URLSearchParams({
    client_id: k.id, redirect_uri: adresse_retour(origine, f), response_type: "code", state: etat, scope: CONFIGS[f].portee,
  });
  if (CONFIGS[f].pkce) {
    params.set("code_challenge", await defi(verifieur));
    params.set("code_challenge_method", "S256");
  }
  if (f === "google") params.set("prompt", "select_account");
  return CONFIGS[f].autorisation + "?" + params.toString();
}

// Échange le code reçu contre un jeton d'accès, puis lit l'identifiant et le nom du compte
export async function profil_fournisseur(env: Env, f: Fournisseur, code: string, origine: string, verifieur: string): Promise<Profil | null> {
  const k = cles(env, f);
  if (!k) return null;
  const r = await fetch(CONFIGS[f].jeton, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json",
      ...(CONFIGS[f].basic ? { Authorization: "Basic " + btoa(k.id + ":" + k.secret) } : {}),
    },
    body: new URLSearchParams({
      client_id: k.id, ...(CONFIGS[f].basic ? {} : { client_secret: k.secret }), code, grant_type: "authorization_code",
      redirect_uri: adresse_retour(origine, f), ...(CONFIGS[f].pkce ? { code_verifier: verifieur } : {}),
    }),
  });
  if (!r.ok) return null;
  const jeton = (await r.json()) as { access_token?: string };
  return jeton.access_token ? CONFIGS[f].profil(jeton.access_token, k.id) : null;
}
