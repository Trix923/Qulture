// Connexion avec Google, Discord ou Twitch (OAuth 2, "authorization code").
//
// Chaque service n'est proposé que si ses clés sont configurées (secrets du worker, voir le README) :
//   GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET, DISCORD_CLIENT_ID / DISCORD_CLIENT_SECRET,
//   TWITCH_CLIENT_ID / TWITCH_CLIENT_SECRET.
// Adresse de retour à déclarer chez chacun : https://<site>/connexion/<service>/retour
// On ne demande que l'identifiant du compte et son nom (pas l'adresse e-mail).

import type { Env } from "../details";
import type { Fournisseur } from "./logique";

interface Config {
  nom: string;
  autorisation: string;
  jeton: string;
  portee: string;
  profil: (acces: string, client_id: string) => Promise<{ sujet: string; nom: string } | null>;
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
      return p?.sub ? { sujet: String(p.sub), nom: String(p.given_name ?? p.name ?? "") } : null;
    },
  },
  discord: {
    nom: "Discord",
    autorisation: "https://discord.com/oauth2/authorize",
    jeton: "https://discord.com/api/oauth2/token",
    portee: "identify",
    profil: async (acces) => {
      const p = await json("https://discord.com/api/users/@me", { Authorization: "Bearer " + acces });
      return p?.id ? { sujet: String(p.id), nom: String(p.global_name ?? p.username ?? "") } : null;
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
      return u?.id ? { sujet: String(u.id), nom: String(u.display_name ?? u.login ?? "") } : null;
    },
  },
};

export const nom_fournisseur = (f: Fournisseur) => CONFIGS[f].nom;

function cles(env: Env, f: Fournisseur): { id: string; secret: string } | null {
  const e = env as unknown as Record<string, string | undefined>;
  const id = e[f.toUpperCase() + "_CLIENT_ID"];
  const secret = e[f.toUpperCase() + "_CLIENT_SECRET"];
  return id && secret ? { id, secret } : null;
}

// Services configurés, dans l'ordre d'affichage
export const fournisseurs_actifs = (env: Env): Fournisseur[] =>
  (["google", "discord", "twitch"] as Fournisseur[]).filter((f) => cles(env, f) !== null);

const adresse_retour = (origine: string, f: Fournisseur) => `${origine}/connexion/${f}/retour`;

export function url_autorisation(env: Env, f: Fournisseur, origine: string, etat: string): string | null {
  const k = cles(env, f);
  if (!k) return null;
  const params = new URLSearchParams({
    client_id: k.id, redirect_uri: adresse_retour(origine, f), response_type: "code", state: etat, scope: CONFIGS[f].portee,
  });
  if (f === "google") params.set("prompt", "select_account");
  return CONFIGS[f].autorisation + "?" + params.toString();
}

// Échange le code reçu contre un jeton d'accès, puis lit l'identifiant et le nom du compte
export async function profil_fournisseur(env: Env, f: Fournisseur, code: string, origine: string) {
  const k = cles(env, f);
  if (!k) return null;
  const r = await fetch(CONFIGS[f].jeton, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body: new URLSearchParams({
      client_id: k.id, client_secret: k.secret, code, grant_type: "authorization_code", redirect_uri: adresse_retour(origine, f),
    }),
  });
  if (!r.ok) return null;
  const jeton = (await r.json()) as { access_token?: string };
  return jeton.access_token ? CONFIGS[f].profil(jeton.access_token, k.id) : null;
}
