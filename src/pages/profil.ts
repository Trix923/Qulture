// Page Profil : les statistiques du compte, enregistrées par le serveur
// (src/comptes/logique.ts) : elles suivent le joueur sur tous ses appareils.
import type { Relation } from "../comptes/amis";
import { nom_fournisseur } from "../comptes/oauth";
import type { Fournisseur } from "../comptes/logique";
import { LOGOS } from "./comptes";
import { PARTIES_PAR_PAGE, pionnier, type Joueur, type Stats } from "../comptes/logique";
import { CATEGORIES_PRESENTES } from "../donnees";
import { traducteur, type Traduire } from "../i18n";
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

// Score coloré : du rouge (0) au vert (toutes les manches à 1000 points) ; le score parfait, en arc-en-ciel
const score_colore = (score: number, manches: number) => {
  const max = manches * 1000;
  if (max > 0 && score >= max) return `<span class="score-partie score-parfait">${score}</span>`;
  const teinte = max > 0 ? Math.round(120 * Math.max(0, Math.min(1, score / max))) : 0;
  return `<span class="score-partie" style="--teinte: ${teinte}">${score}</span>`;
};

// Lignes du tableau des dernières parties (aussi envoyées par /profil/parties, 10 de plus à la fois)
export function lignes_parties(langue: Langue, historique: Stats["historique"]): string {
  const t = traducteur(langue);
  const date = new Intl.DateTimeFormat(langue === "en" ? "en-GB" : "fr-FR", {
    day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Paris",
  });
  // Une partie dont le déroulé est gardé se déplie d'un clic (ses œuvres, comme à la fin de la partie)
  return historique.map((p) => `
              <tr${p.deroule ? ` class="ligne-partie" data-partie="${p.id}" tabindex="0" role="button" aria-expanded="false"` : ""}>
                <td>${p.deroule ? `<span class="chevron-partie" aria-hidden="true"></span>` : ""}${p.categories.length
                  ? `<span class="nom-partie">${p.categories.map((c) => t("type." + c)).join(" · ")}</span><span class="date-partie">${
                    p.mode ? `<span class="mode-partie mode-${p.mode}">${t("profil.mode_" + p.mode, { n: p.joueurs })}</span>` : ""}${date.format(new Date(p.quand))}</span>`
                  : date.format(new Date(p.quand))}</td>
                <td>${score_colore(p.score, p.manches)}</td>
              </tr>`).join("");
}

// En-tête : photo, pseudo, date d'inscription ("Inscrit depuis décembre 2026") et badge Pionnier (comptes
// créés pendant la bêta)
// Profil d'un autre joueur : bouton d'ami (ajouter, demande envoyée, accepter, ou déjà amis : discuter) ;
// assets/js/profil.js l'actionne
const bouton_ami = (t: Traduire, joueur: Joueur, relation: Relation) => {
  if (relation === "ami") {
    return `<a class="btn btn-sm btn-contour bouton-ami" href="/amis?avec=${joueur.id}">✓ ${t("js.amis.deja_amis")} · ${t("js.amis.discuter")}</a>`;
  }
  const texte = relation === "envoyee" ? t("js.amis.demande_en_attente") : relation === "recue" ? t("js.amis.accepter_demande") : t("js.amis.ajouter_ami");
  return `<button type="button" class="btn btn-sm btn-primary bouton-ami" data-pseudo="${esc(joueur.pseudo)}"${relation === "envoyee" ? " disabled" : ""}>
          <svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="6" cy="5" r="2.8"/><path d="M1 14c.4-3 2.4-4.6 5-4.6s4.6 1.6 5 4.6zM13 5v5M10.5 7.5h5"/></svg>
          <span>${texte}</span></button>`;
};

// Ton profil : les comptes associés (Google, Discord, Twitch, X), en haut à droite
const reseaux_profil = (t: Traduire, reseaux: Fournisseur[]) => reseaux.length === 0 ? "" : `
    <div class="reseaux-profil ms-md-auto" aria-label="${esc(t("profil.reseaux"))}">
      <span class="small text-body-secondary">${t("profil.reseaux")}</span>
      <div class="d-flex flex-wrap gap-2">${reseaux.map((f) => `
        <span class="reseau" title="${esc(t("profil.reseau_lie", { service: nom_fournisseur(f) }))}">${LOGOS[f]}${nom_fournisseur(f)}</span>`).join("")}
      </div>
    </div>`;

// Point de statut sur la photo d'un autre joueur : vert en ligne (ou dans un salon), jaune absent (rien touché
// depuis 15 min), gris hors ligne ; remis à jour par profil.js
export type StatutProfil = "en_ligne" | "en_partie" | "absent" | "hors_ligne";
const point_profil = (t: Traduire, joueur: Joueur, statut: StatutProfil) => {
  const texte = t(`js.amis.${statut}`);
  return `<span class="point-statut point-profil ${statut === "en_partie" ? "en_ligne" : statut}" id="statut-profil" role="img"
      data-adresse="/joueur/${encodeURIComponent(joueur.pseudo)}/statut" title="${esc(texte)}" aria-label="${esc(texte)}"></span>`;
};

const entete = (t: Traduire, langue: Langue, joueur: Joueur, cree: number | null, relation?: Relation, reseaux: Fournisseur[] = [],
  statut?: StatutProfil) => {
  const mois = cree === null ? "" : new Intl.DateTimeFormat(langue === "en" ? "en-GB" : "fr-FR", {
    month: "long", year: "numeric", timeZone: "Europe/Paris",
  }).format(new Date(cree));
  const jour = cree === null ? "" : new Intl.DateTimeFormat(langue === "en" ? "en-GB" : "fr-FR", {
    day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Paris",
  }).format(new Date(cree));
  return `
  <div class="d-flex flex-wrap align-items-center gap-3 mb-4 entete-profil">
    ${statut ? `<span class="position-relative d-inline-block flex-shrink-0">${avatar(joueur.photo, 80)}${point_profil(t, joueur, statut)}</span>` : avatar(joueur.photo, 80)}
    <div class="min-w-0">
      <div class="d-flex flex-wrap align-items-center gap-2">
        <h1 class="fw-bold mb-0 pseudo-profil">${esc(joueur.pseudo)}</h1>
        ${cree !== null && pionnier(cree) ? `<span class="badge-pionnier" title="${esc(t("profil.pionnier_aide"))}">
          <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 1.5v13M3.6 2.2h8.6l-2 3 2 3H3.6"/></svg>${t("profil.pionnier")}</span>` : ""}
      </div>
      ${relation !== undefined ? `<div class="mt-2">${bouton_ami(t, joueur, relation)}</div>` : ""}
      ${cree !== null ? `<p class="text-body-secondary mb-0 mt-1 inscrit-depuis"><time datetime="${new Date(cree).toISOString()}" title="${esc(jour)}">${t("profil.inscrit_depuis", { date: mois })}</time></p>` : ""}
    </div>${reseaux_profil(t, reseaux)}
  </div>`;
};

// options.public : profil d'un AUTRE joueur (pas de bouton pour lancer une partie) ; options.adresse_parties :
// où charger les parties suivantes du tableau
export function page_profil(t: Traduire, langue: Langue, s: Stats, joueur: Joueur, cree: number | null = null,
  options: { public?: boolean; adresse_parties?: string; relation?: Relation; reseaux?: Fournisseur[]; statut?: StatutProfil } = {}): string {
  if (s.manches === 0 && s.parties === 0) {
    return `<div class="container py-5">
  ${entete(t, langue, joueur, cree, options.relation, options.reseaux, options.statut)}
  <div class="card text-center py-5">
    <div class="card-body">
      <h2 class="h4 mb-3">${t("profil.vide_titre")}</h2>
      <p class="text-body-secondary mb-4">${options.public ? t("profil.vide_autre", { pseudo: esc(joueur.pseudo) }) : t("profil.vide_texte")}</p>
      ${options.public ? "" : `<a href="/salon" class="btn btn-primary btn-lg btn-brillant"><span class="reflet-zone" aria-hidden="true"><span class="reflet"></span></span>${t("bouton.lancer_partie")}</a>`}
    </div>
  </div>
</div>`;
  }

  const decimal = t("js.decimal") === "js.decimal" ? (langue === "fr" ? "," : ".") : t("js.decimal");
  const taux = s.manches > 0 ? Math.round((s.trouvees / s.manches) * 100) : 0;
  // Ce qui compte : le score moyen par manche (sur 1000 : trouver vite rapporte plus ; pas trouvé : 0)
  const moyenne = s.manches > 0 ? Math.round(s.points / s.manches) : 0;
  const temps = s.temps_moyen === null ? "-" : s.temps_moyen.toFixed(1).replace(".", decimal) + " s";

  // Catégories rangées de la plus jouée à la moins jouée par ce joueur (à égalité : l'ordre habituel)
  const joues = (c: string) => s.categories[c]?.manches ?? 0;
  const barres = [...CATEGORIES_PRESENTES].sort((a, b) =>
    joues(b) - joues(a) || CATEGORIES_PRESENTES.indexOf(a) - CATEGORIES_PRESENTES.indexOf(b)).map((c) => {
    const cat = s.categories[c] ?? { manches: 0, trouvees: 0, points: 0 };
    const moy = cat.manches > 0 ? Math.round(cat.points / cat.manches) : 0;
    const pourcent = Math.round(moy / 10);
    return `
        <div class="mb-3">
          <div class="d-flex justify-content-between small mb-1">
            <span>${t("type." + c)}</span><span><strong>${t("profil.moyenne_pts", { n: moy })}</strong> · ${cat.trouvees} / ${cat.manches}</span>
          </div>
          <div class="progress" role="progressbar" aria-label="${t("profil.reussite", { categorie: t("type." + c) })}" aria-valuemin="0" aria-valuemax="1000" aria-valuenow="${moy}">
            <div class="progress-bar barre-categorie" style="width: ${pourcent}%"></div>
          </div>
        </div>`;
  }).join("");

  const lignes = s.historique.length === 0
    ? `<tr><td colspan="3" class="text-body-secondary">${t("js.profil.aucune_partie")}</td></tr>`
    : lignes_parties(langue, s.historique);
  // Tableau à faire défiler : en arrivant en bas, les 10 parties suivantes se chargent (assets/js/profil.js)
  const reste = s.parties > s.historique.length;

  return `<div class="container py-5">
  ${entete(t, langue, joueur, cree, options.relation, options.reseaux, options.statut)}

  <div class="row g-3 mb-5">
    ${carte_stat(t("profil.parties"), String(s.parties))}
    ${carte_stat(t("profil.score_moyen"), String(moyenne), t("profil.bonnes_sur", { taux, n: s.trouvees, total: s.manches }))}
    ${carte_stat(t("profil.meilleur"), String(s.meilleur), s.rang_meilleur && s.joueurs_classes > 1
      ? t(s.rang_meilleur === 1 ? "profil.rang_meilleur_premier" : "profil.rang_meilleur", {
        rang: s.rang_meilleur, joueurs: s.joueurs_classes, top: Math.max(1, Math.ceil((100 * s.rang_meilleur) / s.joueurs_classes)) })
      : "")}
    ${carte_stat(t("profil.temps"), temps)}
  </div>

  <div class="row g-4 g-lg-5">
    <div class="col-lg-5">
      <h2 class="h4 fw-bold mb-3">${t("profil.par_categorie")}</h2>
      <!-- Plus de 6 catégories : la liste défile (6 visibles à la fois) -->
      <div class="${CATEGORIES_PRESENTES.length > 6 ? "defilement-categories" : ""}"${CATEGORIES_PRESENTES.length > 6 ? ` tabindex="0" aria-label="${t("profil.par_categorie")}"` : ""}>${barres}
      </div>
    </div>

    <div class="col-lg-7">
      <h2 class="h4 fw-bold mb-3">${t("profil.dernieres")}</h2>
      <div class="table-responsive defilement-parties" id="zone-parties" tabindex="0" aria-label="${t("profil.dernieres")}"
           data-depuis="${s.historique.length}" data-total="${s.parties}" data-adresse="${esc(options.adresse_parties ?? "/profil/parties")}">
        <table class="table table-hover align-middle">
          <thead>
            <tr>
              <th scope="col">${t("profil.partie")}</th>
              <th scope="col">${t("profil.score")}</th>
            </tr>
          </thead>
          <tbody id="lignes-parties">${lignes}
          </tbody>
        </table>
        ${reste ? `<p class="text-center text-body-secondary small py-2 mb-0" id="suite-parties">${t("profil.chargement")}</p>` : ""}
      </div>
      <!-- (sous le tableau : les deux colonnes de la page gardent le même haut) -->
      <p class="small text-body-secondary mt-2 mb-0">${t("profil.deplier")}</p>
    </div>
  </div>
</div>

`;
}
