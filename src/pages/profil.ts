// Page Profil : les statistiques du compte, enregistrées par le serveur
// (src/comptes/logique.ts) : elles suivent le joueur sur tous ses appareils.
import type { Joueur, Stats } from "../comptes/logique";
import { CATEGORIES_PRESENTES } from "../donnees";
import type { Traduire } from "../i18n";
import type { Langue } from "../types";
import { avatar, esc } from "./layout";

const carte_stat = (libelle: string, valeur: string, detail = "") => `
      <div class="col-6 col-lg-3">
        <div class="card h-100 stat">
          <div class="card-body">
            <p class="text-body-secondary small mb-1">${libelle}</p>
            <p class="stat-valeur mb-0">${valeur}</p>
            ${detail ? `<p class="small text-body-secondary mb-0">${detail}</p>` : ""}
          </div>
        </div>
      </div>`;

// En-tête : photo, pseudo, lien vers Mon compte (pour changer la photo ou le pseudo)
const entete = (t: Traduire, joueur: Joueur) => `
  <div class="d-flex align-items-center gap-3 mb-4 entete-profil">
    ${avatar(joueur.photo, 80)}
    <div class="min-w-0">
      <h1 class="fw-bold mb-1 pseudo-profil">${esc(joueur.pseudo)}</h1>
      <p class="text-body-secondary mb-0">${t("profil.sous_titre")} · <a href="/compte#photo">${t("profil.modifier")}</a></p>
    </div>
  </div>`;

export function page_profil(t: Traduire, langue: Langue, s: Stats, joueur: Joueur): string {
  if (s.manches === 0 && s.parties === 0) {
    return `<div class="container py-5">
  ${entete(t, joueur)}
  <div class="card text-center py-5">
    <div class="card-body">
      <h2 class="h4 mb-3">${t("profil.vide_titre")}</h2>
      <p class="text-body-secondary mb-4">${t("profil.vide_texte")}</p>
      <a href="/salon" class="btn btn-primary btn-lg btn-brillant"><span class="reflet-zone" aria-hidden="true"><span class="reflet"></span></span>${t("bouton.lancer_partie")}</a>
    </div>
  </div>
</div>`;
  }

  const decimal = t("js.decimal") === "js.decimal" ? (langue === "fr" ? "," : ".") : t("js.decimal");
  const taux = s.manches > 0 ? Math.round((s.trouvees / s.manches) * 100) : 0;
  const temps = s.temps_moyen === null ? "-" : s.temps_moyen.toFixed(1).replace(".", decimal) + " s";
  const date = new Intl.DateTimeFormat(langue === "en" ? "en-GB" : "fr-FR", {
    day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Paris",
  });

  const barres = CATEGORIES_PRESENTES.map((c) => {
    const cat = s.categories[c] ?? { manches: 0, trouvees: 0 };
    const pourcent = cat.manches > 0 ? Math.round((cat.trouvees / cat.manches) * 100) : 0;
    return `
        <div class="mb-3">
          <div class="d-flex justify-content-between small mb-1">
            <span>${t("type." + c)}</span><span>${cat.trouvees} / ${cat.manches} (${pourcent} %)</span>
          </div>
          <div class="progress" role="progressbar" aria-label="${t("profil.reussite", { categorie: t("type." + c) })}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pourcent}">
            <div class="progress-bar barre-categorie" style="width: ${pourcent}%"></div>
          </div>
        </div>`;
  }).join("");

  const lignes = s.historique.length === 0
    ? `<tr><td colspan="3" class="text-body-secondary">${t("js.profil.aucune_partie")}</td></tr>`
    : s.historique.map((p) => `
              <tr>
                <td>${date.format(new Date(p.quand))}</td>
                <td>${p.score}</td>
                <td>${p.trouvees} / ${p.manches}</td>
              </tr>`).join("");

  return `<div class="container py-5">
  ${entete(t, joueur)}

  <div class="row g-3 mb-5">
    ${carte_stat(t("profil.parties"), String(s.parties))}
    ${carte_stat(t("profil.bonnes"), taux + " %", t("js.profil.trouvees_sur", { n: s.trouvees, total: s.manches }))}
    ${carte_stat(t("profil.meilleur"), String(s.meilleur))}
    ${carte_stat(t("profil.temps"), temps)}
  </div>

  <div class="row g-4 g-lg-5">
    <div class="col-lg-5">
      <h2 class="h4 fw-bold mb-3">${t("profil.par_categorie")}</h2>
${barres}
      <!-- Remise à zéro des stats (demande une confirmation, voir la fenêtre plus bas) -->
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
          <tbody>${lignes}
          </tbody>
        </table>
      </div>
    </div>
  </div>
</div>

<!-- Fenêtre de confirmation avant d'effacer -->
<div class="modal fade" id="modale-effacer" tabindex="-1" aria-labelledby="titre-modale" aria-hidden="true">
  <div class="modal-dialog modal-dialog-centered">
    <form class="modal-content" method="post" action="/profil/effacer">
      <div class="modal-header">
        <h2 class="modal-title h5" id="titre-modale">${t("profil.modale_titre")}</h2>
        <button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="${t("bouton.fermer")}"></button>
      </div>
      <div class="modal-body">
        ${t("profil.modale_texte")}
      </div>
      <div class="modal-footer">
        <button type="button" class="btn btn-contour" data-bs-dismiss="modal">${t("bouton.annuler")}</button>
        <button type="submit" class="btn btn-primary">${t("profil.tout_effacer")}</button>
      </div>
    </form>
  </div>
</div>
`;
}
