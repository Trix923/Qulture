// Détails des œuvres (résumé, créateurs, image...), rangés dans public/_d/<n>.json (32 œuvres par fichier)
// et lus grâce au binding ASSETS. Un navigateur ne peut pas les lire directement (/_d/ bloqué dans index.ts).

import { INDEX } from "./donnees";
import type { DetailOeuvre } from "./types";

// Variables et bindings du worker (wrangler.jsonc, .dev.vars, wrangler secret put)
export interface Env {
  ASSETS: Fetcher;
  SECRET: string;
  SALONS: DurableObjectNamespace<import("./salon/objet").SalonDO>;   // un Durable Object par salon multijoueur
  COMPTES: DurableObjectNamespace<import("./comptes/objet").ComptesDO>;   // les comptes (un seul objet)
  // Connexion avec Google / Discord / Twitch (facultatif : un service sans clés n'est pas proposé)
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  DISCORD_CLIENT_ID?: string;
  DISCORD_CLIENT_SECRET?: string;
  TWITCH_CLIENT_ID?: string;
  TWITCH_CLIENT_SECRET?: string;
}

// Fichiers déjà lus par cette instance du worker (chaque fichier est petit et ne change pas pour une
// version des données)
const MAX_LOTS = 100;
const lots = new Map<number, Promise<DetailOeuvre[]>>();

function lot(env: Env, numero: number): Promise<DetailOeuvre[]> {
  let promesse = lots.get(numero);
  if (!promesse) {
    promesse = env.ASSETS.fetch(`https://assets.local/_d/${numero}.json`).then((r) => {
      if (!r.ok) throw new Error(`Fichier de détails ${numero} absent (lancer npm run build:data).`);
      return r.json() as Promise<DetailOeuvre[]>;
    });
    promesse.catch(() => lots.delete(numero));   // réessayé à la requête suivante
    if (lots.size >= MAX_LOTS) lots.clear();       // garde la mémoire de l'instance petite
    lots.set(numero, promesse);
  }
  return promesse;
}

export async function details(env: Env, ids: number[]): Promise<Map<number, DetailOeuvre>> {
  const numeros = [...new Set(ids.map((id) => Math.floor((id - 1) / INDEX.taille_lot)))];
  const voulus = new Set(ids);
  const resultat = new Map<number, DetailOeuvre>();
  for (const liste of await Promise.all(numeros.map((n) => lot(env, n)))) {
    for (const o of liste) if (voulus.has(o.id)) resultat.set(o.id, o);
  }
  return resultat;
}
