// Page d'accueil.
import { par_popularite } from "../popularite";
import type { Traduire } from "../i18n";
import type { Categorie } from "../types";
import { v } from "./layout";

const hasard = (min: number, max: number) => min + Math.floor(Math.random() * (max - min + 1));

// Fond animé : de gros "pixels" qui montent doucement et s'effacent (style.css, .pixels-fond).
// Position, taille, durée et départ tirés au hasard à chaque chargement. Purement décoratif.
function pixels_fond(): string {
  let html = "";
  for (let i = 0; i < 20; i++) {
    html += `<span style="--x: ${hasard(0, 96)}%; --taille: ${hasard(10, 34)}px; --duree: ${hasard(16, 30)}s; ` +
      `--depart: -${hasard(0, 30)}s; --opacite: ${hasard(15, 35) / 100};"></span>\n    `;
  }
  return html;
}

// Texte de présentation de chaque catégorie (clés de src/i18n)
const TEXTES_CATEGORIES: Record<Categorie, string> = {
  film: "accueil.films", jeu: "accueil.jeux", anime: "accueil.animes",
  drapeau: "accueil.drapeaux", club: "accueil.clubs", album: "accueil.albums", livre: "accueil.livres",
};
const carte_categorie = (titre: string, texte: string) => `
      <div class="col-md-4">
        <div class="card h-100 carte-accueil categorie">
          <div class="card-body">
            <h3 class="h5 card-title">${titre}</h3>
            <p class="card-text text-body-secondary">${texte}</p>
          </div>
        </div>
      </div>`;

const carte_etape = (numero: number, texte: string) => `
      <div class="col-md-4">
        <div class="card h-100 carte-accueil">
          <div class="card-body d-flex gap-3 align-items-center">
            <span class="etape">${numero}</span>
            <p class="card-text mb-0">${texte}</p>
          </div>
        </div>
      </div>`;

// Accueil : seulement les 3 catégories les plus jouées ces 30 derniers jours
export const page_accueil = (t: Traduire, popularite: Record<string, number> = {}) => `
<!-- Bandeau principal -->
<section class="hero hero-accueil py-5">
  <div class="pixels-fond" aria-hidden="true">
    ${pixels_fond()}
  </div>
  <div class="container py-lg-4">
    <div class="row align-items-center g-4 g-lg-5">

      <div class="col-lg-6">
        <span class="badge text-bg-primary mb-3">${t("accueil.badge")}</span>
        <h1 class="display-5 fw-bold mb-3">${t("accueil.titre")}</h1>
        <p class="lead text-body-secondary mb-4">
          ${t("accueil.intro")}
        </p>
        <div class="d-flex flex-wrap gap-2">
          <a href="/salon" class="btn btn-primary btn-lg btn-brillant"><span class="reflet-zone" aria-hidden="true"><span class="reflet"></span></span>${t("bouton.lancer_partie")}</a>
          <a href="#regles" class="btn btn-contour btn-lg">${t("accueil.comment_jouer")}</a>
        </div>
      </div>

      <div class="col-lg-6">
        <figure class="apercu mb-0">
          <canvas id="apercu" width="640" height="360" data-src="${v("img/apercu.jpg")}"
                  role="img" aria-label="${t("accueil.apercu_alt")}"></canvas>
          <figcaption class="d-flex justify-content-between align-items-center mt-2 small text-body-secondary">
            <span>${t("accueil.apercu")}</span>
            <span id="apercu-reponse" class="badge text-bg-primary invisible">Grand Theft Auto VI</span>
          </figcaption>
        </figure>
      </div>

    </div>
  </div>
</section>

<!-- Les trois catégories -->
<section class="pt-5">
  <div class="container">
    <h2 class="h3 fw-bold mb-4">${t("accueil.univers")}</h2>
    <div class="row g-4">${par_popularite(popularite).slice(0, 3).map((c) => carte_categorie(t("type." + c), t(TEXTES_CATEGORIES[c]))).join("")}
    </div>
  </div>
</section>

<!-- Règles : mêmes cartes que les catégories, pour que toute la page ait le même style -->
<section id="regles" class="py-5">
  <div class="container">
    <h2 class="h3 fw-bold mb-4">${t("accueil.comment_jouer")}</h2>
    <div class="row g-4">${carte_etape(1, t("accueil.etape1"))}${carte_etape(2, t("accueil.etape2"))}${carte_etape(3, t("accueil.etape3"))}
    </div>
  </div>
</section>

<!-- Appel à jouer -->
<section class="py-5 text-center">
  <div class="container">
    <h2 class="h3 fw-bold mb-4">${t("accueil.appel")}</h2>
    <a href="/salon" class="btn btn-primary btn-lg btn-brillant btn-appel">
      <span class="reflet-zone" aria-hidden="true"><span class="reflet"></span></span>
      ${t("bouton.commencer")}
    </a>
  </div>
</section>
`;
