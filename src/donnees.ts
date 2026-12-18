// Données embarquées dans le worker : l'index compact construit par scripts/build-data.ts (npm run build:data).
import type { Categorie, IndexDonnees } from "./types";
import index from "./generated/index.json";

export const INDEX = index as unknown as IndexDonnees;

// Catégories du jeu, dans l'ordre d'affichage (INDEX.categorie donne l'indice dans cette liste)
export const CATEGORIES: Categorie[] = ["film", "serie", "jeu", "anime"];

// Catégories qui ont des œuvres dans les données (les séries n'apparaissent qu'une fois data/series.csv.gz créé)
export const CATEGORIES_PRESENTES = CATEGORIES.filter((_, i) => INDEX.categorie.includes(i));
