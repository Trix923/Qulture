// Pieces of text about a work, shared by the game page and the end page.
import type { Traduire } from "../i18n";
import type { DetailOeuvre, Langue } from "../types";

export const nom_categorie = (t: Traduire, o: DetailOeuvre) => t("categorie." + o.categorie);
export const nom_createurs = (t: Traduire, o: DetailOeuvre) =>
  t(o.categorie === "film_en" || o.categorie === "film_fr" ? "createurs.film" : "createurs." + o.categorie);

// In English, the original summary (resume_en) if there is one
export const resume_oeuvre = (o: DetailOeuvre, langue: Langue) =>
  langue === "en" && o.resume_en ? o.resume_en : o.resume;

// Line telling where the summary comes from
export function source_oeuvre(t: Traduire, o: DetailOeuvre, langue: Langue): string {
  if (o.source === "admin") return t("jeu.source_admin");
  const noms: Record<string, string> = { tmdb: "TMDB", steam: "Steam", tgdb: "TheGamesDB", anilist: "AniList", mal: "MyAnimeList" };
  return t(langue === "en" ? "jeu.source_en" : "jeu.source", { source: noms[o.source] ?? o.source });
}

// Other accepted titles: only the first 2 are shown
export const autres_titres = (o: DetailOeuvre) => (o.titre_alt ?? "").split("|").filter((a) => a !== "").slice(0, 2);

// "Also known as « A » or « B »"
export function texte_autres_titres(t: Traduire, titres: string[]): string {
  const cites = titres.map((titre) => t("jeu.titre_cite", { titre }));
  return t("jeu.autres_titres", { titres: cites.join(t("jeu.autres_titres_separateur")) });
}
