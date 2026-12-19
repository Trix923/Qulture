// Réglages d'une partie (envoyés par la page Mode dans l'adresse) et tirage au hasard des œuvres.

import { CATEGORIES, CATEGORIES_PRESENTES, INDEX } from "./donnees";
import type { Categorie } from "./types";

// Niveaux de popularité : rang dans la catégorie (voir dans_niveau)
export const NIVEAUX = ["grand_public", "connu", "varie", "tout"] as const;
export type Niveau = (typeof NIVEAUX)[number];

// Films et séries : les deux, ou une seule des deux
export const SORTES_FILM = ["tous", "film", "serie"] as const;
export type SorteFilm = (typeof SORTES_FILM)[number];

export interface Reglages {
  categorie: Categorie;
  sorte: SorteFilm;       // catégorie "film" : films et séries, films seuls ou séries seules
  niveau: Niveau;
  annee_min: number;
  annee_max: number;
  genres: number[];
  plateformes: number;    // jeux : familles de consoles cochées (bits, voir INDEX.plateformes_toutes) ; 0 = toutes
}

// Chaque valeur est vérifiée : on ne fait jamais confiance à ce qui vient du navigateur.
export function lire_reglages(params: URLSearchParams): Reglages {
  const brut = params.get("type") as Categorie;
  const categorie: Categorie = CATEGORIES_PRESENTES.includes(brut) ? brut : CATEGORIES_PRESENTES[0];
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
  let plateformes = 0;
  for (const p of params.getAll("plateformes[]")) {
    if (INDEX.plateformes.includes(p)) plateformes |= 1 << INDEX.plateformes_toutes.indexOf(p);
  }
  const sorte_brute = params.get("sorte") as SorteFilm;
  const sorte: SorteFilm = categorie === "film" && SORTES_FILM.includes(sorte_brute) ? sorte_brute : "tous";
  return { categorie, sorte, niveau, annee_min, annee_max, genres, plateformes };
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
// palier : 0 top 100, 1 top 250, 2 top 500, 3 au-delà, dans sa catégorie (voir scripts/build-data.ts)
const PALIER_MAX: Record<Niveau, number> = { grand_public: 0, connu: 1, varie: 2, tout: 3 };
// Une seule sorte (films seuls ou séries seules) : son propre classement (le top 100 des films...)
const dans_niveau = (i: number, niveau: Niveau, une_sorte: boolean) =>
  (une_sorte ? INDEX.palier_sorte[i] : INDEX.palier[i]) <= PALIER_MAX[niveau];

// Une œuvre au hasard qui correspond aux réglages et n'a pas encore été jouée ; null s'il n'en reste aucune.
// Les œuvres sans année connue (drapeaux, clubs...) ne sont tirées que si la période n'est pas réduite.
export function tirer_oeuvre(reglages: Reglages, deja_jouees: number[]): number | null {
  const categorie = CATEGORIES.indexOf(reglages.categorie);
  const exclues = new Set(deja_jouees);
  const [premiere, derniere] = INDEX.annees[reglages.categorie];
  const periode_reduite = reglages.annee_min > premiere || reglages.annee_max < derniere;
  const candidates: number[] = [];
  for (let i = 0; i < INDEX.categorie.length; i++) {
    if (INDEX.categorie[i] !== categorie) continue;
    const annee = INDEX.annee[i];
    if (annee === 0 ? periode_reduite : annee < reglages.annee_min || annee > reglages.annee_max) continue;
    if (reglages.sorte !== "tous" && INDEX.serie[i] !== (reglages.sorte === "serie" ? 1 : 0)) continue;
    if (!dans_niveau(i, reglages.niveau, reglages.sorte !== "tous")) continue;
    // L'œuvre doit avoir AU MOINS UN des genres cochés (aucun coché : tous les genres)
    if (reglages.genres.length > 0 && !INDEX.genres_oeuvre[i].some((g) => reglages.genres.includes(g))) continue;
    // Consoles : le jeu doit être sorti sur TOUTES les familles cochées (aucune cochée : toutes les consoles)
    if (reglages.plateformes !== 0 && (INDEX.plateformes_oeuvre[i] & reglages.plateformes) !== reglages.plateformes) continue;
    if (exclues.has(i + 1)) continue;   // pas deux fois la même œuvre dans une partie
    candidates.push(i + 1);
  }
  if (candidates.length === 0) return null;
  return candidates[Math.floor(Math.random() * candidates.length)];
}
