// Textes sur une œuvre, communs à la page de jeu et à l'écran de fin.
import type { Traduire } from "../i18n";
import type { DetailOeuvre, Langue } from "../types";

export const nom_categorie = (t: Traduire, o: DetailOeuvre) => t("categorie." + o.categorie);
export const nom_createurs = (t: Traduire, o: DetailOeuvre) =>
  t(o.categorie === "film_en" || o.categorie === "film_fr" ? "createurs.film" : "createurs." + o.categorie);

// En anglais, le résumé d'origine (resume_en) s'il existe ; en français, la traduction, ou l'original
// anglais si elle n'a pas encore été faite (voir data/traduire_resumes.py)
const en_anglais = (o: DetailOeuvre, langue: Langue) => Boolean(o.resume_en) && (langue === "en" || !o.resume);
export const resume_oeuvre = (o: DetailOeuvre, langue: Langue) => (en_anglais(o, langue) ? o.resume_en : o.resume);

// Ligne qui indique d'où vient le résumé
export function source_oeuvre(t: Traduire, o: DetailOeuvre, langue: Langue): string {
  if (o.source === "admin") return t("jeu.source_admin");
  const noms: Record<string, string> = { tmdb: "TMDB", steam: "Steam", tgdb: "TheGamesDB", anilist: "AniList", mal: "MyAnimeList" };
  // "Résumé traduit automatiquement de l'anglais" seulement s'il l'a vraiment été
  return t(en_anglais(o, langue) ? "jeu.source_en" : "jeu.source", { source: noms[o.source] ?? o.source });
}

// Autres titres acceptés : on n'affiche que les 2 premiers
export const autres_titres = (o: DetailOeuvre) => (o.titre_alt ?? "").split("|").filter((a) => a !== "").slice(0, 2);

// "Aussi connu sous le titre « A » ou « B »"
export function texte_autres_titres(t: Traduire, titres: string[]): string {
  const cites = titres.map((titre) => t("jeu.titre_cite", { titre }));
  return t("jeu.autres_titres", { titres: cites.join(t("jeu.autres_titres_separateur")) });
}
