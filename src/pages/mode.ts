// Page Mode : type (films, jeux, animés), langue des films, popularité, période, genres.
// Le formulaire envoie ses réglages à /jeu dans l'adresse (GET) : /jeu?type=film&langue=fr&niveau=...

import { INDEX } from "../donnees";
import type { Traduire } from "../i18n";
import { NIVEAUX } from "../tirage";
import type { TypeJeu } from "../types";
import { esc } from "./layout";

// Pour trier sans tenir compte des accents ni des majuscules ("Téléfilm" avant "Thriller")
const cle_tri = (texte: string) => texte.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

export const nom_genre = (t: Traduire, id: number) => {
  const nom = INDEX.genres[id - 1] ?? "";
  const traduit = t("genre." + nom);
  return traduit === "genre." + nom ? nom : traduit;
};

const TYPES: TypeJeu[] = ["film", "jeu", "anime"];

// Réglages propres à un type : seuls ceux des films (type coché par défaut) sont visibles et envoyés au
// départ. mode.js fait la même chose quand on change de type ; le faire ici évite que les réglages des
// trois types s'affichent un instant avant que le JavaScript ne les cache.
const cache_si = (type: TypeJeu) => (type === "film" ? "" : " d-none");
const desactive_si = (type: TypeJeu) => (type === "film" ? "" : " disabled");

export function page_mode(t: Traduire): string {
  const niveaux = NIVEAUX.map((cle) => `
          <input type="radio" class="btn-check" name="niveau" id="niveau-${cle}"
                 value="${cle}"${cle === "grand_public" ? " checked" : ""}>
          <label class="btn btn-contour" for="niveau-${cle}" title="${esc(t(`niveau.${cle}.description`))}">
            ${t("niveau." + cle)}
          </label>`).join("");

  const periodes = TYPES.map((type) => {
    const [min, max] = INDEX.annees[type];
    return `
          <div class="col-12${cache_si(type)}" data-pour="${type}">
            <div class="d-flex align-items-center gap-2 periode">
              <label class="text-body-secondary" for="annee-min-${type}">${t("mode.de")}</label>
              <input type="number" class="form-control" name="annee_min" id="annee-min-${type}"
                     min="${min}" max="${max}" value="${min}"${desactive_si(type)}>
              <label class="text-body-secondary" for="annee-max-${type}">${t("mode.a")}</label>
              <input type="number" class="form-control" name="annee_max" id="annee-max-${type}"
                     min="${min}" max="${max}" value="${max}"${desactive_si(type)}>
            </div>
          </div>`;
  }).join("");

  // Genres de chaque type, triés par nom traduit (l'ordre alphabétique change selon la langue)
  const genres = TYPES.map((type) => {
    const liste = [...INDEX.genres_par_type[type]]
      .sort((a, b) => cle_tri(nom_genre(t, a)).localeCompare(cle_tri(nom_genre(t, b))));
    const boutons = liste.map((id) => `
          <input type="checkbox" class="btn-check" name="genres[]" id="genre-${type}-${id}" value="${id}"${desactive_si(type)}>
          <label class="btn btn-sm btn-contour" for="genre-${type}-${id}">${esc(nom_genre(t, id))}</label>`).join("");
    return `
        <div class="d-flex flex-wrap gap-2 mb-4${cache_si(type)}" data-pour="${type}">${boutons}
        </div>`;
  }).join("");

  const carte_type = (type: TypeJeu, coche: boolean) => `
        <div class="col-sm-4">
          <input type="radio" class="btn-check" name="type" id="type-${type}" value="${type}"${coche ? " checked" : ""}>
          <label class="carte-choix btn btn-contour w-100" for="type-${type}">
            <span class="fs-4 fw-bold d-block">${t("type." + type)}</span>
            <span class="text-body-secondary">${t("mode.type_" + type)}</span>
          </label>
        </div>`;

  const descriptions = Object.fromEntries(NIVEAUX.map((cle) => [cle, t(`niveau.${cle}.description`)]));

  return `
<section class="hero py-5">
  <div class="container mode">
    <div class="text-center mb-4">
      <h1 class="display-6 fw-bold mb-2">${t("mode.titre")}</h1>
      <p class="text-body-secondary mb-0">${t("mode.sous_titre")}</p>
    </div>

    <form action="/jeu" method="get" id="form-mode">
      <input type="hidden" name="nouvelle" value="1">

      <!-- 1. Films, jeux ou animés -->
      <h2 class="h5 fw-bold mb-3">${t("mode.etape_type")}</h2>
      <div class="row g-3 mb-4">${carte_type("film", true)}${carte_type("jeu", false)}${carte_type("anime", false)}
      </div>

      <!-- 1 bis. Langue (films seulement : caché par mode.js pour les jeux) -->
      <div class="mb-4" data-pour="film">
        <h2 class="h5 fw-bold mb-3">${t("mode.langue_films")}</h2>
        <div class="d-flex flex-wrap gap-2">
          <input type="radio" class="btn-check" name="langue" id="langue-tous" value="tous" checked>
          <label class="btn btn-contour" for="langue-tous">${t("mode.langue_tous")}</label>
          <input type="radio" class="btn-check" name="langue" id="langue-en" value="en">
          <label class="btn btn-contour" for="langue-en">${t("mode.langue_en")}</label>
          <input type="radio" class="btn-check" name="langue" id="langue-fr" value="fr">
          <label class="btn btn-contour" for="langue-fr">${t("mode.langue_fr")}</label>
        </div>
      </div>

      <!-- 2. Popularité -->
      <h2 class="h5 fw-bold mb-3">${t("mode.etape_popularite")}</h2>
      <div class="d-flex flex-wrap gap-2 mb-2">${niveaux}
      </div>
      <!-- Description du niveau choisi, écrite par mode.js (descriptions de tous les niveaux dans data-descriptions) -->
      <p class="small text-body-secondary mb-4" id="niveau-description" data-descriptions="${esc(JSON.stringify(descriptions))}"></p>

      <!-- 3. Période -->
      <h2 class="h5 fw-bold mb-3">${t("mode.etape_periode")}</h2>
      <div class="row g-3 mb-4">${periodes}
      </div>

      <!-- 4. Genres -->
      <h2 class="h5 fw-bold mb-1">${t("mode.etape_genres")}</h2>
      <p class="small text-body-secondary mb-3">${t("mode.genres_aide")}</p>${genres}

      <button type="submit" class="btn btn-primary btn-lg w-100 btn-brillant"><span class="reflet-zone" aria-hidden="true"><span class="reflet"></span></span>${t("mode.lancer")}</button>
    </form>
  </div>
</section>

`;
}
