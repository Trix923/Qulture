// Types communs au worker et au script de construction des données.

// Catégories du jeu ; "film" regroupe les films et les séries
export type Categorie = "film" | "jeu" | "anime" | "drapeau" | "club" | "album" | "livre" | "esport";
// Sorte d'œuvre : comme la catégorie, mais distingue les séries des films (nom affiché, "Créée par"...)
export type Sorte = Categorie | "serie";
export type Langue = "fr" | "en";

// Détails d'une œuvre (public/_d/<n>.json), lus quand une manche est affichée
export interface DetailOeuvre {
  id: number;
  source: string;           // tmdb, igdb, mal (anciennes données : tgdb, anilist)
  categorie: Categorie;
  sorte: Sorte;
  titre: string;
  titre_alt: string | null; // titres alternatifs séparés par "|"
  annee: number | null;
  resume: string | null;    // résumé en français
  resume_en: string | null; // résumé d'origine en anglais
  createurs: string | null;
  image: string;            // adresse complète de l'image
  genres: number[];
  page?: string | null;     // page de l'œuvre sur le site d'où elle vient (MyAnimeList, TMDB, IGDB...)
}

// Index compact embarqué dans le worker (src/generated/index.json). Les tableaux sont indexés par id - 1.
export interface IndexDonnees {
  version: string;                            // change quand les données changent
  taille_lot: number;                         // œuvres par fichier de détails
  genres: string[];                           // nom français du genre d'id i + 1
  genres_par_categorie: Record<Categorie, number[]>;
  annees: Record<Categorie, [number, number]>;  // première et dernière année de chaque catégorie
  sites_images: string[];                     // sites d'où viennent les images ("https://image.tmdb.org"...)
  categorie: number[];                        // indice dans CATEGORIES (src/donnees.ts)
  palier: number[];                           // 0 top 100, 1 top 250, 2 top 500, 3 au-delà (moitié films, moitié séries)
  palier_sorte: number[];                     // même chose parmi les œuvres de la même sorte seulement (films seuls, séries seules)
  serie: number[];                            // 1 : série (catégorie "film"), 0 : autre
  annee: number[];                            // 0 = inconnue
  genres_oeuvre: number[][];
  plateformes: string[];                      // familles de consoles présentes ("pc", "playstation"...)
  plateformes_toutes: string[];               // toutes les familles, dans l'ordre des bits de plateformes_oeuvre
  plateformes_oeuvre: number[];               // jeux : bit i = sorti sur plateformes_toutes[i] (0 : inconnu)
  noms: string[];                             // noms nettoyés : mots séparés par " ", noms par "|"
  rang: number[];                             // rang de popularité parmi les œuvres de sa sorte (0 = la plus populaire)
}
