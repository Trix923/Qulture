// Données embarquées dans le worker : l'index compact construit par scripts/build-data.ts (npm run build:data).
import type { IndexDonnees } from "./types";
import index from "./generated/index.json";

export const INDEX = index as unknown as IndexDonnees;
export const CATEGORIES = ["film_en", "film_fr", "jeu", "anime"] as const;
