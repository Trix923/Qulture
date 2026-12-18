// Page Mode : catégorie (films, séries, jeux, animés), popularité, période, genres.
// Le formulaire envoie ses réglages à /jeu dans l'adresse (GET) : /jeu?type=film&niveau=connu&...

import { CATEGORIES_PRESENTES, INDEX } from "../donnees";
import type { Traduire } from "../i18n";
import { NIVEAUX } from "../tirage";
import type { Categorie } from "../types";
import { esc } from "./layout";

// Pour trier sans tenir compte des accents ni des majuscules ("Téléfilm" avant "Thriller")
const cle_tri = (texte: string) => texte.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

export const nom_genre = (t: Traduire, id: number) => {
  const nom = INDEX.genres[id - 1] ?? "";
  const traduit = t("genre." + nom);
  return traduit === "genre." + nom ? nom : traduit;
};

// Réglages propres à une catégorie : seuls ceux de la première (cochée par défaut) sont visibles et envoyés
// au départ. mode.js fait la même chose quand on change de catégorie ; le faire ici évite que les réglages
// de toutes les catégories s'affichent un instant avant que le JavaScript ne les cache.
const cache_si = (type: Categorie) => (type === CATEGORIES_PRESENTES[0] ? "" : " d-none");
const desactive_si = (type: Categorie) => (type === CATEGORIES_PRESENTES[0] ? "" : " disabled");

// Les 4 étapes des réglages (catégorie, popularité, période, genres) : page Mode et salle d'attente multijoueur
export function champs_reglages(t: Traduire): string {
  const niveaux = NIVEAUX.map((cle) => `
          <input type="radio" class="btn-check" name="niveau" id="niveau-${cle}"
                 value="${cle}"${cle === "grand_public" ? " checked" : ""}>
          <label class="btn btn-contour" for="niveau-${cle}" title="${esc(t(`niveau.${cle}.description`))}">
            ${t("niveau." + cle)}
          </label>`).join("");

  const periodes = CATEGORIES_PRESENTES.map((type) => {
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

  // Genres de chaque catégorie, triés par nom traduit (l'ordre alphabétique change selon la langue)
  const genres = CATEGORIES_PRESENTES.map((type) => {
    const liste = [...INDEX.genres_par_categorie[type]]
      .sort((a, b) => cle_tri(nom_genre(t, a)).localeCompare(cle_tri(nom_genre(t, b))));
    const boutons = liste.map((id) => `
          <input type="checkbox" class="btn-check" name="genres[]" id="genre-${type}-${id}" value="${id}"${desactive_si(type)}>
          <label class="btn btn-sm btn-contour" for="genre-${type}-${id}">${esc(nom_genre(t, id))}</label>`).join("");
    return `
        <div class="d-flex flex-wrap gap-2 mb-4${cache_si(type)}" data-pour="${type}">${boutons}
        </div>`;
  }).join("");

  // Une carte par catégorie : 3 ou 4 sur une ligne selon leur nombre
  const colonnes = CATEGORIES_PRESENTES.length === 4 ? "col-sm-6 col-lg-3" : "col-sm-4";
  const carte_type = (type: Categorie, coche: boolean) => `
        <div class="${colonnes}">
          <input type="radio" class="btn-check" name="type" id="type-${type}" value="${type}"${coche ? " checked" : ""}>
          <label class="carte-choix btn btn-contour w-100" for="type-${type}">
            <span class="fs-4 fw-bold d-block">${t("type." + type)}</span>
            <span class="text-body-secondary">${t("mode.type_" + type)}</span>
          </label>
        </div>`;

  const descriptions = Object.fromEntries(NIVEAUX.map((cle) => [cle, t(`niveau.${cle}.description`)]));

  return `
      <!-- 1. Catégorie : films, séries, jeux ou animés -->
      <h2 class="h5 fw-bold mb-3">${t("mode.etape_type")}</h2>
      <div class="row g-3 mb-4">${CATEGORIES_PRESENTES.map((c, n) => carte_type(c, n === 0)).join("")}
      </div>

      <!-- 2. Popularité -->
      <h2 class="h5 fw-bold mb-3">${t("mode.etape_popularite")}</h2>
      <div class="d-flex flex-wrap gap-2 mb-2">${niveaux}
      </div>
      <!-- Description du niveau choisi, écrite par mode.js (descriptions de tous les niveaux dans data-descriptions) -->
      <p class="small text-body-secondary mb-4 niveau-description" data-descriptions="${esc(JSON.stringify(descriptions))}"></p>

      <!-- 3. Période -->
      <h2 class="h5 fw-bold mb-3">${t("mode.etape_periode")}</h2>
      <div class="row g-3 mb-4">${periodes}
      </div>

      <!-- 4. Genres -->
      <h2 class="h5 fw-bold mb-1">${t("mode.etape_genres")}</h2>
      <p class="small text-body-secondary mb-3">${t("mode.genres_aide")}</p>${genres}`;
}

export function page_mode(t: Traduire): string {
  return `
<section class="hero py-5">
  <div class="container mode">
    <div class="text-center mb-4">
      <h1 class="display-6 fw-bold mb-2">${t("mode.titre")}</h1>
      <p class="text-body-secondary mb-2">${t("mode.sous_titre")}</p>
      <a href="/salon" class="small">${t("mode.multijoueur")}</a>
    </div>

    <form action="/jeu" method="get" id="form-mode" class="form-reglages">
      <input type="hidden" name="nouvelle" value="1">
${champs_reglages(t)}

      <button type="submit" class="btn btn-primary btn-lg w-100 btn-brillant"><span class="reflet-zone" aria-hidden="true"><span class="reflet"></span></span>${t("mode.lancer")}</button>
    </form>
  </div>
</section>

`;
}
