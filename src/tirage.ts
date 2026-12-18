// Réglages d'une partie (envoyés par la page Mode dans l'adresse) et tirage au hasard des œuvres.

import { CATEGORIES, INDEX } from "./donnees";
import type { Categorie, TypeJeu } from "./types";

export const NIVEAUX = ["grand_public", "connu", "varie", "tout", "pepites"] as const;
export type Niveau = (typeof NIVEAUX)[number];

export interface Reglages {
  type: TypeJeu;
  categories: Categorie[];
  niveau: Niveau;
  annee_min: number;
  annee_max: number;
  genres: number[];
}

// Chaque valeur est vérifiée : on ne fait jamais confiance à ce qui vient du navigateur.
export function lire_reglages(params: URLSearchParams): Reglages {
  const brut = params.get("type");
  const type: TypeJeu = brut === "jeu" || brut === "anime" ? brut : "film";
  let categories: Categorie[];
  if (type !== "film") {
    categories = [type];
  } else {
    const langue = params.get("langue");
    categories = langue === "en" ? ["film_en"] : langue === "fr" ? ["film_fr"] : ["film_en", "film_fr"];
  }
  const niveau_brut = params.get("niveau") as Niveau;
  const niveau: Niveau = NIVEAUX.includes(niveau_brut) ? niveau_brut : "grand_public";
  const entier = (v: string | null) => {
    const n = parseInt(v ?? "", 10);
    return Number.isFinite(n) ? n : 0;
  };
  let annee_min = entier(params.get("annee_min"));
  let annee_max = entier(params.get("annee_max")) || 9999;
  if (annee_min > annee_max) [annee_min, annee_max] = [annee_max, annee_min];
  const genres = params.getAll("genres[]").map(entier).filter((g) => g > 0);
  return { type, categories, niveau, annee_min, annee_max, genres };
}

// Réglages sous forme de texte, pour reconnaître la même partie et la rejouer ("nouvelle" et "lang" enlevés :
// changer de langue en pleine partie ne la relance pas)
export function texte_filtres(params: URLSearchParams): string {
  const copie = new URLSearchParams();
  for (const [cle, valeur] of params) {
    if (cle !== "nouvelle" && cle !== "lang") copie.append(cle, valeur);
  }
  return copie.toString();
}

// L'œuvre d'indice i fait-elle partie de ce niveau de popularité ?
// palier : 0 top 100, 1 top 250, 2 top 1000, 3 au-delà, dans sa catégorie (voir scripts/build-data.ts)
function dans_niveau(i: number, niveau: Niveau): boolean {
  const palier = INDEX.palier[i];
  switch (niveau) {
    case "grand_public": return palier === 0;
    case "connu": return palier <= 1;
    case "varie": return palier <= 2;
    case "tout": return true;
    case "pepites": return palier === 3 && INDEX.pepites_possibles[CATEGORIES[INDEX.categorie[i]]];
  }
}

// Une œuvre au hasard qui correspond aux réglages et n'a pas encore été jouée ; null s'il n'en reste aucune.
// Les œuvres sans année connue ne sont jamais tirées (comme dans la première version).
export function tirer_oeuvre(reglages: Reglages, deja_jouees: number[]): number | null {
  const categories = reglages.categories.map((c) => CATEGORIES.indexOf(c));
  const exclues = new Set(deja_jouees);
  const candidates: number[] = [];
  for (let i = 0; i < INDEX.categorie.length; i++) {
    if (!categories.includes(INDEX.categorie[i])) continue;
    const annee = INDEX.annee[i];
    if (annee === 0 || annee < reglages.annee_min || annee > reglages.annee_max) continue;
    if (!dans_niveau(i, reglages.niveau)) continue;
    // L'œuvre doit avoir AU MOINS UN des genres cochés (aucun coché : tous les genres)
    if (reglages.genres.length > 0 && !INDEX.genres_oeuvre[i].some((g) => reglages.genres.includes(g))) continue;
    if (exclues.has(i + 1)) continue;   // pas deux fois la même œuvre dans une partie
    candidates.push(i + 1);
  }
  if (candidates.length === 0) return null;
  return candidates[Math.floor(Math.random() * candidates.length)];
}
