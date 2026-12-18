// Types shared by the worker and the data build script.

export type Categorie = "film_en" | "film_fr" | "jeu" | "anime";
export type TypeJeu = "film" | "jeu" | "anime";
export type Langue = "fr" | "en";

// Details of a work (public/_d/<n>.json), read when a round is shown
export interface DetailOeuvre {
  id: number;
  source: string;          // tmdb, tgdb, anilist...
  categorie: Categorie;
  titre: string;
  titre_alt: string | null; // alternative titles separated by "|"
  annee: number | null;
  resume: string | null;    // French summary
  resume_en: string | null; // original English summary
  createurs: string | null;
  image: string;            // full image address
  genres: number[];
}

// Compact index embedded in the worker (src/generated/index.json). Arrays are indexed by id - 1.
export interface IndexDonnees {
  version: string;                          // changes when the data changes
  taille_lot: number;                       // works per detail file
  genres: string[];                         // French name of genre id i + 1
  genres_par_type: Record<TypeJeu, number[]>;
  annees: Record<TypeJeu, [number, number]>;
  pepites_possibles: Record<string, boolean>; // category has more than 1000 works
  categorie: number[];                      // index in ["film_en", "film_fr", "jeu", "anime"]
  palier: number[];                         // 0 top 100, 1 top 250, 2 top 1000, 3 beyond
  annee: number[];                          // 0 = unknown
  genres_oeuvre: number[][];
  noms: string[];                           // cleaned names, words separated by " ", names by "|"
}
