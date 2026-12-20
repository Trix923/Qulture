// Page Profil : les statistiques du compte, enregistrées par le serveur
// (src/comptes/logique.ts) : elles suivent le joueur sur tous ses appareils.
import { PARTIES_PAR_PAGE, pionnier, type Joueur, type Stats } from "../comptes/logique";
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

// Lignes du tableau des dernières parties (aussi envoyées par /profil/parties, 10 de plus à la fois)
export function lignes_parties(langue: Langue, historique: Stats["historique"]): string {
  const date = new Intl.DateTimeFormat(langue === "en" ? "en-GB" : "fr-FR", {
    day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Paris",
  });
  return historique.map((p) => `
              <tr>
                <td>${date.format(new Date(p.quand))}</td>
                <td>${p.score}</td>
                <td>${p.trouvees} / ${p.manches}</td>
              </tr>`).join("");
}

// En-tête : photo, pseudo, date d'inscription ("Inscrit depuis décembre 2026") et badge Pionnier (comptes
// créés pendant la bêta)
const entete = (t: Traduire, langue: Langue, joueur: Joueur, cree: number | null) => {
  const mois = cree === null ? "" : new Intl.DateTimeFormat(langue === "en" ? "en-GB" : "fr-FR", {
    month: "long", year: "numeric", timeZone: "Europe/Paris",
  }).format(new Date(cree));
  const jour = cree === null ? "" : new Intl.DateTimeFormat(langue === "en" ? "en-GB" : "fr-FR", {
    day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Paris",
  }).format(new Date(cree));
  return `
  <div class="d-flex align-items-center gap-3 mb-4 entete-profil">
    ${avatar(joueur.photo, 80)}
    <div class="min-w-0">
      <div class="d-flex flex-wrap align-items-center gap-2">
        <h1 class="fw-bold mb-0 pseudo-profil">${esc(joueur.pseudo)}</h1>
        ${cree !== null && pionnier(cree) ? `<span class="badge-pionnier" title="${esc(t("profil.pionnier_aide"))}">
          <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 1.5v13M3.6 2.2h8.6l-2 3 2 3H3.6"/></svg>${t("profil.pionnier")}</span>` : ""}
      </div>
      ${cree !== null ? `<p class="text-body-secondary mb-0 mt-1 inscrit-depuis"><time datetime="${new Date(cree).toISOString()}" title="${esc(jour)}">${t("profil.inscrit_depuis", { date: mois })}</time></p>` : ""}
    </div>
  </div>`;
};

export function page_profil(t: Traduire, langue: Langue, s: Stats, joueur: Joueur, cree: number | null = null): string {
  if (s.manches === 0 && s.parties === 0) {
    return `<div class="container py-5">
  ${entete(t, langue, joueur, cree)}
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
    : lignes_parties(langue, s.historique);
  // Bouton "10 de plus" (assets/js/profil.js) tant qu'il reste des parties à afficher
  const plus = s.parties > s.historique.length ? `
      <button type="button" class="btn btn-contour mt-1" id="plus-parties" data-depuis="${s.historique.length}" data-total="${s.parties}">
        ${t("profil.plus_parties", { n: PARTIES_PAR_PAGE })}
      </button>` : "";

  return `<div class="container py-5">
  ${entete(t, langue, joueur, cree)}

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
          <tbody id="lignes-parties">${lignes}
          </tbody>
        </table>
      </div>${plus}
    </div>
  </div>
</div>

`;
}
