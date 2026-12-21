// Réglages d'une partie, dans la salle d'attente d'un salon : catégorie (films et séries, jeux, animés),
// popularité, période, genres. L'hôte les change, assets/js/reglages.js et salon.js les envoient au salon.

import { CATEGORIES, CATEGORIES_PRESENTES, INDEX } from "../donnees";
import type { Traduire } from "../i18n";
import { CHOIX_DUREES, CHOIX_MANCHES, CHOIX_VIES, NB_MANCHES, T_TOTAL, VIES } from "../salon/regles";
import { NIVEAUX, SORTES_FILM } from "../tirage";
import type { Categorie } from "../types";
import { par_popularite } from "../popularite";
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

// Une rangée de boutons à choix unique (nombre de manches, durée, vies)
const choix_partie = (nom: string, valeurs: number[], defaut: number, texte: (v: number) => string) => valeurs.map((v) => `
          <input type="radio" class="btn-check" name="${nom}" id="${nom}-${v}" value="${v}"${v === defaut ? " checked" : ""}>
          <label class="btn btn-sm btn-contour" for="${nom}-${v}">${texte(v)}</label>`).join("");

// Nombre d'œuvres de chaque catégorie (pour le bouton "Tout" de la popularité) ; films et séries : aussi
// films seuls et séries seules (reglages.js change le nombre affiché selon le choix)
const TAILLES = Object.fromEntries(CATEGORIES.map((c, i) => [c, INDEX.categorie.filter((x) => x === i).length]));
const i_film = CATEGORIES.indexOf("film");
const TAILLES_FILM = {
  tous: TAILLES.film,
  film: INDEX.categorie.filter((x, i) => x === i_film && INDEX.serie[i] === 0).length,
  serie: INDEX.categorie.filter((x, i) => x === i_film && INDEX.serie[i] === 1).length,
};
const TOPS: Record<string, number> = { grand_public: 100, connu: 250, varie: 500 };

// Réglages qui ne valent que pour certaines catégories : la période (pas pour les drapeaux ni les clubs, qui
// n'ont pas d'année), les genres (pas pour les albums ni les livres), et chaque niveau de popularité (seulement
// s'il ne prend pas déjà toute la catégorie : 197 drapeaux, pas besoin d'un "Top 250").
const AVEC_ANNEES = CATEGORIES_PRESENTES.filter((c) => INDEX.annees[c][1] > 0);
const AVEC_GENRES = CATEGORIES_PRESENTES.filter((c) => INDEX.genres_par_categorie[c].length > 0);
const AVEC_NIVEAU = (cle: string) => CATEGORIES_PRESENTES.filter((c) => !(cle in TOPS) || TAILLES[c] > TOPS[cle]);
// Attributs d'un bloc réservé à ces catégories (reglages.js le cache et le désactive pour les autres ; au
// départ, la première catégorie est choisie)
const pour = (types: Categorie[], classes = "") => {
  const toutes = (classes + (types.includes(CATEGORIES_PRESENTES[0]) ? "" : " d-none")).trim();
  return `${toutes ? ` class="${toutes}"` : ""} data-pour="${types.join(" ")}"`;
};
// Titre d'une étape qui change selon la catégorie ("Popularité des jeux", "Pays" pour les clubs...) : un texte
// par catégorie, seul celui de la catégorie choisie est visible (data-pour). Sans traduction propre à la
// catégorie (cle_type), le texte commun (cle).
const texte_par_categorie = (t: Traduire, cle: string, types: Categorie[] = CATEGORIES_PRESENTES) => types.map((c) => {
  const propre = t(cle + "_" + c);
  return `<span${pour([c])}>${(propre === cle + "_" + c ? t(cle) : propre).replace(/^\d+\.\s*/, "")}</span>`;
}).join("");

// Ordre d'ajout des catégories au site (pour le tri "Les plus récentes" : la dernière ajoutée d'abord)
const ORDRE_AJOUT: Categorie[] = ["film", "jeu", "anime", "drapeau", "club", "album", "livre", "esport"];

// Titre d'une étape (sans numéro)
const titre_etape = (texte: string, marge = "mb-3") =>
  `<h2 class="h5 fw-bold ${marge} titre-etape">${texte.replace(/^\d+\.\s*/, "")}</h2>`;

// Bouton "Tous" d'un groupe de cases (genres, consoles) : enfoncé quand aucune case n'est cochée,
// un clic décoche tout (géré par assets/js/reglages.js)
const bouton_tous = (texte: string, desactive: string) => `
          <button type="button" class="btn btn-sm btn-contour bouton-tous" aria-pressed="true"${desactive}>${texte}</button>`;

// Les réglages : la catégorie (choix principal, toujours visible), puis le reste (popularité, période, genres,
// déroulement de la partie), replié derrière un bouton "Plus de réglages"
export function champs_reglages(t: Traduire, popularite: Record<string, number> = {}): { principal: string; plus: string } {
  // Chaque bouton de popularité dit combien d'œuvres il prend ("Top 100" ; "Tout" : le nombre de la catégorie)
  const sous_niveau = (cle: string) => cle in TOPS
    ? `<span class="sous-bouton">${t("niveau.top").replace("{n}", String(TOPS[cle]))}</span>`
    : CATEGORIES_PRESENTES.map((type) =>
        `<span class="sous-bouton${cache_si(type)}" data-pour="${type}"${type === "film"
          ? ` data-modele="${esc(t("niveau.toutes"))}" data-tailles="${esc(JSON.stringify(TAILLES_FILM))}"` : ""}>${t("niveau.toutes").replace("{n}", String(TAILLES[type]))}</span>`).join("");
  const niveaux = NIVEAUX.map((cle) => `
          <span${pour(AVEC_NIVEAU(cle), "groupe-niveau")}>
            <input type="radio" class="btn-check" name="niveau" id="niveau-${cle}"
                   value="${cle}"${cle === "grand_public" ? " checked" : ""}${AVEC_NIVEAU(cle).includes(CATEGORIES_PRESENTES[0]) ? "" : " disabled"}>
            <label class="btn btn-contour bouton-niveau" for="niveau-${cle}">
              <span class="d-block">${t("niveau." + cle)}</span>${sous_niveau(cle)}
            </label>
          </span>`).join("");

  const periodes = AVEC_ANNEES.map((type) => {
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
  const genres = AVEC_GENRES.map((type) => {
    const liste = [...INDEX.genres_par_categorie[type]]
      .sort((a, b) => cle_tri(nom_genre(t, a)).localeCompare(cle_tri(nom_genre(t, b))));
    const boutons = liste.map((id) => `
          <input type="checkbox" class="btn-check" name="genres[]" id="genre-${type}-${id}" value="${id}"${desactive_si(type)}>
          <label class="btn btn-sm btn-contour" for="genre-${type}-${id}">${esc(nom_genre(t, id))}</label>`).join("");
    // Jeux : filtre par famille de consoles (seulement si les données en ont)
    const consoles = type === "jeu" && INDEX.plateformes.length > 0 ? `
        <div class="mb-4${cache_si(type)}" data-pour="${type}">
          <h3 class="h6 fw-bold mb-3">${t("salon.consoles")}</h3>
          <div class="d-flex flex-wrap gap-2 groupe-tous">${bouton_tous(t("salon.toutes_consoles"), desactive_si(type))}${INDEX.plateformes.map((p) => `
            <input type="checkbox" class="btn-check" name="plateformes[]" id="plateforme-${p}" value="${p}"${desactive_si(type)}>
            <label class="btn btn-sm btn-contour" for="plateforme-${p}" title="${esc(t("salon.consoles_aide"))}">${t("plateforme." + p)}</label>`).join("")}
          </div>
        </div>` : "";
    return `
        <div class="d-flex flex-wrap gap-2 mb-4 groupe-tous${cache_si(type)}" data-pour="${type}">${bouton_tous(t("mode.tous_genres"), desactive_si(type))}${boutons}
        </div>${consoles}`;
  }).join("");

  // Une carte par catégorie, côte à côte, rangées de la plus jouée à la moins jouée (ces 30 derniers jours) ;
  // le bouton "Les plus récentes" les range de la dernière ajoutée au site à la première (assets/js/reglages.js)
  const populaires = par_popularite(popularite);
  const rang = (type: Categorie) => ({
    populaire: populaires.indexOf(type),
    recente: ORDRE_AJOUT.length - 1 - ORDRE_AJOUT.indexOf(type),
  });
  const carte_type = (type: Categorie, coche: boolean) => `
        <div class="col-6 col-lg-3" data-rang-populaire="${rang(type).populaire}" data-rang-recente="${rang(type).recente}">
          <input type="radio" class="btn-check" name="type" id="type-${type}" value="${type}"${coche ? " checked" : ""}>
          <label class="carte-choix btn btn-contour w-100 h-100" for="type-${type}">
            <span class="fs-5 fw-bold d-block">${t("type." + type)}</span>
            <span class="text-body-secondary">${t("mode.type_" + type)}</span>
          </label>
        </div>`;

  const principal = `
      <!-- Catégorie : films, séries, jeux ou animés... Tri des cartes en haut à droite -->
      <div class="d-flex flex-wrap align-items-center justify-content-between gap-2 mb-3">
        ${titre_etape(t("mode.etape_type"), "mb-0")}
        <!-- Filtre de tri : un bouton (icône de filtre + tri choisi) qui ouvre la liste des tris -->
        <div class="dropdown tri-categories">
          <button type="button" class="btn btn-sm btn-contour dropdown-toggle bouton-tri" data-bs-toggle="dropdown"
                  aria-expanded="false" title="${t("mode.trier")}">
            <svg class="icone-filtre" viewBox="0 0 16 16" aria-hidden="true"><path d="M1.8 2.5h12.4L9.4 8.3v4.6l-2.8 1.6V8.3z"/></svg>
            <span class="visually-hidden">${t("mode.trier")} :</span>
            <span class="tri-actuel">${t("mode.tri_populaires")}</span>
          </button>
          <ul class="dropdown-menu dropdown-menu-end">
            <li><button type="button" class="dropdown-item active" data-tri="populaire" aria-current="true">${t("mode.tri_populaires")}</button></li>
            <li><button type="button" class="dropdown-item" data-tri="recente">${t("mode.tri_recentes")}</button></li>
          </ul>
        </div>
      </div>
      <div class="row g-3 mb-3 grille-categories">${populaires.map((c) => carte_type(c, c === CATEGORIES_PRESENTES[0])).join("")}
      </div>`;

  const plus = `${CATEGORIES_PRESENTES.includes("film") ? `
      <!-- Films et séries : les deux, ou une seule des deux -->
      <div class="${cache_si("film").trim()}" data-pour="film">
      ${titre_etape(t("mode.etape_sorte"))}
      <div class="d-flex flex-wrap gap-2 mb-4" role="group" aria-label="${t("mode.etape_sorte")}">${SORTES_FILM.map((s) => `
        <input type="radio" class="btn-check" name="sorte" id="sorte-${s}" value="${s}"${s === "tous" ? " checked" : ""}${desactive_si("film")}>
        <label class="btn btn-sm btn-contour" for="sorte-${s}">${t("mode.sorte_" + s)}</label>`).join("")}
      </div>
      </div>` : ""}
      <!-- Popularité -->
      ${titre_etape(texte_par_categorie(t, "mode.etape_popularite"))}
      <div class="d-flex flex-wrap gap-2 mb-4">${niveaux}
      </div>

      <!-- Période (catégories qui ont des années) -->
      <div${pour(AVEC_ANNEES)}>
      ${titre_etape(texte_par_categorie(t, "mode.etape_periode", AVEC_ANNEES))}
      <div class="row g-3 mb-4">${periodes}
      </div>
      </div>

      <!-- Genres (catégories qui en ont) -->
      <div${pour(AVEC_GENRES)}>
      ${titre_etape(texte_par_categorie(t, "mode.etape_genres", AVEC_GENRES))}${genres}
      </div>

      <!-- Déroulement : nombre de manches, durée d'une manche, vies -->
      ${titre_etape(t("salon.etape_partie"))}
      <div class="reglages-partie mb-4">
        <div class="ligne-choix">
          <span class="nom-choix">${t("salon.manches")}</span>
          <div class="d-flex flex-wrap gap-2">${choix_partie("manches", CHOIX_MANCHES, NB_MANCHES, (v) => String(v))}
          </div>
        </div>
        <div class="ligne-choix">
          <span class="nom-choix">${t("salon.duree")}</span>
          <div class="d-flex flex-wrap gap-2">${choix_partie("duree", CHOIX_DUREES, T_TOTAL, (v) => v + " s")}
          </div>
        </div>
        <div class="ligne-choix">
          <span class="nom-choix">${t("salon.vies")}</span>
          <div class="d-flex flex-wrap gap-2">${choix_partie("vies", CHOIX_VIES, VIES, (v) => (v === 0 ? "∞" : String(v)))}
          </div>
        </div>
      </div>`;
  return { principal, plus };
}
