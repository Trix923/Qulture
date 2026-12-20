// Popularité des catégories : nombre d'images jouées ces 30 derniers jours (tous les joueurs). Sert à ranger
// les cartes des réglages et à choisir les 3 catégories de l'accueil. Gardée 10 minutes en mémoire, pour ne
// pas interroger la base des comptes à chaque page.
import { comptes } from "./comptes/session";
import { CATEGORIES_PRESENTES } from "./donnees";
import type { Env } from "./env";
import type { Categorie } from "./types";

let memoire: { quand: number; valeurs: Record<string, number> } | null = null;

export async function lire_popularite(env: Env): Promise<Record<string, number>> {
  if (memoire && Date.now() - memoire.quand < 600_000) return memoire.valeurs;
  try {
    memoire = { quand: Date.now(), valeurs: await comptes(env).popularite(Date.now() - 30 * 86400_000) };
  } catch {
    memoire = { quand: Date.now(), valeurs: memoire?.valeurs ?? {} };
  }
  return memoire.valeurs;
}

// Catégories de la plus jouée à la moins jouée (à égalité : l'ordre habituel)
export const par_popularite = (pop: Record<string, number>): Categorie[] => [...CATEGORIES_PRESENTES].sort((a, b) =>
  (pop[b] ?? 0) - (pop[a] ?? 0) || CATEGORIES_PRESENTES.indexOf(a) - CATEGORIES_PRESENTES.indexOf(b));
