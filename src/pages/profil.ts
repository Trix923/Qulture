// Page Profil : les statistiques du joueur, gardées dans son navigateur (localStorage, voir assets/js/stats.js).
import type { Traduire } from "../i18n";

export const page_profil = (t: Traduire) => `<div class="container py-5">
  <h1 class="fw-bold mb-1">${t("profil.titre")}</h1>
  <p class="text-body-secondary mb-4">${t("profil.sous_titre")}</p>

  <noscript>
    <div class="alert alert-secondary">${t("profil.noscript")}</div>
  </noscript>

  <!-- Affiché si le joueur n'a encore rien joué -->
  <div id="profil-vide" class="card text-center py-5 d-none">
    <div class="card-body">
      <h2 class="h4 mb-3">${t("profil.vide_titre")}</h2>
      <p class="text-body-secondary mb-4">${t("profil.vide_texte")}</p>
      <a href="/mode" class="btn btn-primary btn-lg btn-brillant"><span class="reflet-zone" aria-hidden="true"><span class="reflet"></span></span>${t("bouton.lancer_partie")}</a>
    </div>
  </div>

  <!-- Affiché dès qu'il y a des stats -->
  <div id="profil-stats" class="d-none">

    <div class="row g-3 mb-5">
      <div class="col-6 col-lg-3">
        <div class="card h-100 stat">
          <div class="card-body">
            <p class="text-body-secondary small mb-1">${t("profil.parties")}</p>
            <p id="stat-parties" class="stat-valeur mb-0">0</p>
          </div>
        </div>
      </div>
      <div class="col-6 col-lg-3">
        <div class="card h-100 stat">
          <div class="card-body">
            <p class="text-body-secondary small mb-1">${t("profil.bonnes")}</p>
            <p id="stat-taux" class="stat-valeur mb-0">0 %</p>
            <p id="stat-detail" class="small text-body-secondary mb-0"></p>
          </div>
        </div>
      </div>
      <div class="col-6 col-lg-3">
        <div class="card h-100 stat">
          <div class="card-body">
            <p class="text-body-secondary small mb-1">${t("profil.meilleur")}</p>
            <p id="stat-meilleur" class="stat-valeur mb-0">0</p>
          </div>
        </div>
      </div>
      <div class="col-6 col-lg-3">
        <div class="card h-100 stat">
          <div class="card-body">
            <p class="text-body-secondary small mb-1">${t("profil.temps")}</p>
            <p id="stat-temps" class="stat-valeur mb-0">-</p>
          </div>
        </div>
      </div>
    </div>

    <div class="row g-5">
      <div class="col-lg-5">
        <h2 class="h4 fw-bold mb-3">${t("profil.par_categorie")}</h2>

        <div class="mb-3">
          <div class="d-flex justify-content-between small mb-1">
            <span>${t("type.film")}</span><span id="texte-film"></span>
          </div>
          <div class="progress" role="progressbar" aria-label="${t("profil.reussite_films")}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0">
            <div id="barre-film" class="progress-bar" style="width: 0%"></div>
          </div>
        </div>

        <div class="mb-3">
          <div class="d-flex justify-content-between small mb-1">
            <span>${t("type.jeu")}</span><span id="texte-jeu"></span>
          </div>
          <div class="progress" role="progressbar" aria-label="${t("profil.reussite_jeux")}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0">
            <div id="barre-jeu" class="progress-bar" style="width: 0%"></div>
          </div>
        </div>

        <div class="mb-3">
          <div class="d-flex justify-content-between small mb-1">
            <span>${t("type.anime")}</span><span id="texte-anime"></span>
          </div>
          <div class="progress" role="progressbar" aria-label="${t("profil.reussite_animes")}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0">
            <div id="barre-anime" class="progress-bar" style="width: 0%"></div>
          </div>
        </div>

        <!-- Remis à zéro des stats (demande une confirmation, voir la fenêtre plus bas) -->
        <button type="button" class="btn btn-contour btn-sm mt-3" data-bs-toggle="modal" data-bs-target="#modale-effacer">
          ${t("profil.reinitialiser")}
        </button>
      </div>

      <div class="col-lg-7">
        <h2 class="h4 fw-bold mb-3">${t("profil.dernieres")}</h2>
        <div class="table-responsive">
          <table class="table table-hover align-middle">
            <thead>
              <tr>
                <th scope="col">${t("profil.date")}</th>
                <th scope="col">${t("profil.score")}</th>
                <th scope="col">${t("profil.images_trouvees")}</th>
              </tr>
            </thead>
            <tbody id="historique"></tbody>
          </table>
        </div>
      </div>
    </div>

  </div>
</div>

<!-- Fenêtre de confirmation avant d'effacer -->
<div class="modal fade" id="modale-effacer" tabindex="-1" aria-labelledby="titre-modale" aria-hidden="true">
  <div class="modal-dialog modal-dialog-centered">
    <div class="modal-content">
      <div class="modal-header">
        <h2 class="modal-title h5" id="titre-modale">${t("profil.modale_titre")}</h2>
        <button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="${t("bouton.fermer")}"></button>
      </div>
      <div class="modal-body">
        ${t("profil.modale_texte")}
      </div>
      <div class="modal-footer">
        <button type="button" class="btn btn-contour" data-bs-dismiss="modal">${t("bouton.annuler")}</button>
        <button type="button" class="btn btn-primary" id="bouton-effacer">${t("profil.tout_effacer")}</button>
      </div>
    </div>
  </div>
</div>
`;
