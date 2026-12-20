// Textes sur une œuvre, communs à la page de jeu et à l'écran de fin.
import type { Traduire } from "../i18n";
import type { DetailOeuvre, Langue } from "../types";

export const nom_categorie = (t: Traduire, o: DetailOeuvre) => t("categorie." + o.sorte);
export const nom_createurs = (t: Traduire, o: DetailOeuvre) => t("createurs." + o.sorte);

// En anglais, le résumé d'origine (resume_en) s'il existe ; en français, la traduction, ou l'original
// anglais si elle n'a pas encore été faite (voir data/traduire_resumes.py)
const en_anglais = (o: DetailOeuvre, langue: Langue) => Boolean(o.resume_en) && (langue === "en" || !o.resume);
export const resume_oeuvre = (o: DetailOeuvre, langue: Langue) => (en_anglais(o, langue) ? o.resume_en : o.resume);

// Ligne qui indique d'où vient le résumé
export function source_oeuvre(t: Traduire, o: DetailOeuvre, langue: Langue): string {
  if (o.source === "admin") return t("jeu.source_admin");
  if (!resume_oeuvre(o, langue)) return "";   // pas de résumé (livres) : pas de source à citer
  const noms: Record<string, string> = { tmdb: "TMDB", steam: "Steam", tgdb: "TheGamesDB", igdb: "IGDB", anilist: "AniList", mal: "MyAnimeList",
    pays: "world-countries", logo: "football-logos", rollingstone: "Rolling Stone", goodreads: "Goodreads" };
  // "Résumé traduit automatiquement de l'anglais" seulement s'il l'a vraiment été : pas pour le résumé
  // d'origine, ni pour les résumés écrits directement en français (drapeaux, clubs, albums, livres)
  const ecrit_en_francais = ["pays", "logo", "rollingstone", "goodreads"].includes(o.source);
  return t(en_anglais(o, langue) || ecrit_en_francais ? "jeu.source_en" : "jeu.source", { source: noms[o.source] ?? o.source });
}

// Autres titres acceptés : on n'affiche que les 2 premiers
export const autres_titres = (o: DetailOeuvre) => (o.titre_alt ?? "").split("|").filter((a) => a !== "").slice(0, 2);

// "Aussi connu sous le titre « A » ou « B »"
export function texte_autres_titres(t: Traduire, titres: string[]): string {
  const cites = titres.map((titre) => t("jeu.titre_cite", { titre }));
  return t("jeu.autres_titres", { titres: cites.join(t("jeu.autres_titres_separateur")) });
}

// Petite image pour la liste : version réduite de l'affiche (TMDB : w185 au lieu de w780 ; IGDB : cover_big
// au lieu de cover_big_2x ; AniList : medium au lieu de large ; MyAnimeList : "1234.jpg" au lieu de "1234l.jpg" ;
// Wikipédia (logos des clubs) : 120 px au lieu de 500)
export const miniature = (image: string) => image
  .replace("/w780/", "/w185/")
  .replace("/t_cover_big_2x/", "/t_cover_big/")
  .replace("/cover/large/", "/cover/medium/")
  .replace(/(myanimelist\.net\/images\/anime\/\d+\/\d+)l(\.\w+)$/, "$1$2")
  .replace(/(upload\.wikimedia\.org\/.+\/)500px-/, "$1120px-");
