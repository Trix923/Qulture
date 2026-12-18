// Types communs au worker et au script de construction des données.

export type Categorie = "film_en" | "film_fr" | "jeu" | "anime";
export type TypeJeu = "film" | "jeu" | "anime";
export type Langue = "fr" | "en";

// Détails d'une œuvre (public/_d/<n>.json), lus quand une manche est affichée
export interface DetailOeuvre {
  id: number;
  source: string;           // tmdb, tgdb, anilist...
  categorie: Categorie;
  titre: string;
  titre_alt: string | null; // titres alternatifs séparés par "|"
  annee: number | null;
  resume: string | null;    // résumé en français
  resume_en: string | null; // résumé d'origine en anglais
  createurs: string | null;
  image: string;            // adresse complète de l'image
  genres: number[];
}

// Index compact embarqué dans le worker (src/generated/index.json). Les tableaux sont indexés par id - 1.
export interface IndexDonnees {
  version: string;                            // change quand les données changent
  taille_lot: number;                         // œuvres par fichier de détails
  genres: string[];                           // nom français du genre d'id i + 1
  genres_par_type: Record<TypeJeu, number[]>;
  annees: Record<TypeJeu, [number, number]>;
  pepites_possibles: Record<string, boolean>; // la catégorie a plus de 1000 œuvres
  sites_images: string[];                     // sites d'où viennent les images ("https://image.tmdb.org"...)
  categorie: number[];                        // indice dans ["film_en", "film_fr", "jeu", "anime"]
  palier: number[];                           // 0 top 100, 1 top 250, 2 top 1000, 3 au-delà
  annee: number[];                            // 0 = inconnue
  genres_oeuvre: number[][];
  noms: string[];                             // noms nettoyés : mots séparés par " ", noms par "|"
}
