// Pages des comptes : connexion, inscription, choix du pseudo (après Google / Discord / Twitch), Mon compte.
import type { Fournisseur } from "../comptes/logique";
import { FOURNISSEURS, MDP_MIN, PSEUDO_MAX, PSEUDO_MIN } from "../comptes/logique";
import { nom_fournisseur } from "../comptes/oauth";
import type { Traduire } from "../i18n";
import { avatar, esc } from "./layout";

// Case à cocher obligatoire pour créer un compte : mentions légales et confidentialité (page /legal)
const case_conditions = (t: Traduire) => `
          <div class="form-check mb-4">
            <input class="form-check-input" type="checkbox" id="accepte" name="accepte" required>
            <label class="form-check-label" for="accepte">${t("compte.accepte", { lien: `<a href="/legal" target="_blank" rel="noopener">${t("compte.accepte_lien")}</a>` })}</label>
          </div>`;

// Venu par le lien d'un salon (invitation) : on le lui dit, avec le code du salon
const invitation = (t: Traduire, retour: string) => {
  const code = /^\/salon\/([A-Z]{4})$/.exec(retour)?.[1];
  return code ? `<div class="alert alert-info invitation" role="status">${t("compte.invitation", { code })}</div>` : "";
};

const alerte = (t: Traduire, erreur: string | null, type = "warning") =>
  erreur ? `<div class="alert alert-${type}" role="alert">${t("compte.erreur." + erreur)}</div>` : "";

// Champ du pseudo ; etiquette_cachee : quand un titre "Pseudo" est déjà au-dessus (page Mon compte)
const champ_pseudo = (t: Traduire, valeur = "", etiquette_cachee = false) => `
          <label class="form-label fw-bold${etiquette_cachee ? " visually-hidden" : ""}" for="pseudo">${t("compte.pseudo")}</label>
          <input type="text" class="form-control form-control-lg" id="pseudo" name="pseudo" value="${esc(valeur)}"
                 minlength="${PSEUDO_MIN}" maxlength="${PSEUDO_MAX}" autocomplete="nickname" required>
          <p class="etat-pseudo small mb-1" aria-live="polite" data-libre="${esc(t("compte.pseudo_libre"))}"
             data-pris="${esc(t("compte.erreur.pseudo_pris"))}" data-invalide="${esc(t("compte.pseudo_invalide_court"))}"></p>
          <p class="form-text mb-3">${t("compte.pseudo_aide", { min: PSEUDO_MIN, max: PSEUDO_MAX })}</p>`;

// Logos officiels des services (couleurs de chaque marque)
const LOGOS: Record<Fournisseur, string> = {
  google: `<svg class="logo-fournisseur" viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg>`,
  discord: `<svg class="logo-fournisseur" viewBox="0 0 24 24" aria-hidden="true"><path fill="#5865F2" d="M20.317 4.37a19.79 19.79 0 0 0-4.885-1.515.074.074 0 0 0-.079.037c-.21.375-.444.865-.608 1.25a18.27 18.27 0 0 0-5.487 0 12.64 12.64 0 0 0-.617-1.25.077.077 0 0 0-.079-.037A19.74 19.74 0 0 0 3.677 4.37a.07.07 0 0 0-.032.028C.533 9.046-.32 13.58.099 18.058a.082.082 0 0 0 .031.056 19.9 19.9 0 0 0 5.993 3.03.078.078 0 0 0 .084-.028c.462-.63.874-1.295 1.226-1.994a.076.076 0 0 0-.041-.106 13.1 13.1 0 0 1-1.872-.892.077.077 0 0 1-.008-.128c.126-.094.252-.192.372-.291a.074.074 0 0 1 .078-.01c3.928 1.793 8.18 1.793 12.061 0a.074.074 0 0 1 .079.009c.12.099.246.198.373.292a.077.077 0 0 1-.007.128 12.3 12.3 0 0 1-1.873.891.077.077 0 0 0-.041.107c.36.698.772 1.363 1.225 1.993a.076.076 0 0 0 .084.029 19.84 19.84 0 0 0 6.002-3.03.077.077 0 0 0 .032-.054c.5-5.177-.838-9.674-3.549-13.66a.061.061 0 0 0-.031-.03zM8.02 15.331c-1.182 0-2.157-1.086-2.157-2.419 0-1.333.956-2.419 2.157-2.419 1.21 0 2.176 1.095 2.157 2.42 0 1.332-.956 2.418-2.157 2.418zm7.975 0c-1.183 0-2.157-1.086-2.157-2.419 0-1.333.955-2.419 2.157-2.419 1.21 0 2.176 1.095 2.157 2.42 0 1.332-.946 2.418-2.157 2.418z"/></svg>`,
  x: `<svg class="logo-fournisseur logo-x" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M18.901 1.153h3.68l-8.04 9.19L24 22.846h-7.406l-5.8-7.584-6.638 7.584H.474l8.6-9.83L0 1.154h7.594l5.243 6.932ZM17.61 20.644h2.039L6.486 3.24H4.298Z"/></svg>`,
  twitch: `<svg class="logo-fournisseur" viewBox="0 0 24 24" aria-hidden="true"><path fill="#fff" d="M6.857 1.714h13.714v9.429l-3.428 3.428h-3.429l-3 3v-3H6.857z"/><path fill="#9146FF" d="M11.571 4.714h1.715v5.143H11.57zm4.715 0H18v5.143h-1.714zM6 0 1.714 4.286v15.428h5.143V24l4.286-4.286h3.428L22.286 12V0zm14.571 11.143-3.428 3.428h-3.429l-3 3v-3H6.857V1.714h13.714z"/></svg>`,
};

// Boutons "Continuer avec Google / Discord / Twitch" (seulement les services configurés)
function boutons_fournisseurs(t: Traduire, fournisseurs: Fournisseur[], retour: string): string {
  if (fournisseurs.length === 0) return "";
  return `
        <div class="d-grid gap-2 mb-3">${fournisseurs.map((f) => `
          <a class="btn btn-contour btn-lg bouton-fournisseur bouton-${f}" href="/connexion/${f}?retour=${encodeURIComponent(retour)}">
            ${LOGOS[f]}${t("compte.continuer_avec", { service: nom_fournisseur(f) })}
          </a>`).join("")}
        </div>
        <div class="separateur-ou text-body-secondary small mb-3"><span>${t("compte.ou")}</span></div>`;
}

const cadre_carte = (contenu: string) => `
<section class="hero py-5">
  <div class="container">
    <div class="card carte-compte mx-auto">
      <div class="card-body p-4">${contenu}
      </div>
    </div>
  </div>
</section>
`;

export interface InfosConnexion {
  erreur: string | null;
  email: string;
  retour: string;
  fournisseurs: Fournisseur[];
}

export const page_connexion = (t: Traduire, { erreur, email, retour, fournisseurs }: InfosConnexion) => cadre_carte(`
        <h1 class="h3 fw-bold mb-1">${t("compte.connexion_titre")}</h1>
        <p class="text-body-secondary mb-4">${t("compte.connexion_sous_titre")}</p>
        ${invitation(t, retour)}
        ${alerte(t, erreur)}
        ${boutons_fournisseurs(t, fournisseurs, retour)}
        <form method="post" action="/connexion">
          <input type="hidden" name="retour" value="${esc(retour)}">
          <label class="form-label fw-bold" for="email">${t("compte.email")}</label>
          <input type="email" class="form-control form-control-lg mb-3" id="email" name="email" value="${esc(email)}" autocomplete="email" required>
          <label class="form-label fw-bold" for="mdp">${t("compte.mdp")}</label>
          <input type="password" class="form-control form-control-lg mb-2" id="mdp" name="mdp" autocomplete="current-password" required>
          <p class="text-end small mb-4"><a href="/mdp-oublie">${t("compte.mdp_oublie_lien")}</a></p>
          <button type="submit" class="btn btn-primary btn-lg w-100">${t("compte.se_connecter")}</button>
        </form>
        <p class="text-center mt-4 mb-0">${t("compte.pas_de_compte")} <a href="/inscription?retour=${encodeURIComponent(retour)}">${t("compte.creer_compte")}</a></p>`);

// Mot de passe oublié : on donne son adresse, un lien est envoyé par e-mail
export const page_mdp_oublie = (t: Traduire, { email, envoye, erreur }: { email: string; envoye: boolean; erreur: string | null }) => cadre_carte(`
        <h1 class="h3 fw-bold mb-1">${t("compte.mdp_oublie_titre")}</h1>
        <p class="text-body-secondary mb-4">${t("compte.mdp_oublie_texte")}</p>
        ${alerte(t, erreur)}
        ${envoye ? `<div class="alert alert-success" role="status">${t("compte.mdp_oublie_envoye")}</div>` : ""}
        ${erreur === "email_indisponible" ? "" : `
        <form method="post" action="/mdp-oublie">
          <label class="form-label fw-bold" for="email">${t("compte.email")}</label>
          <input type="email" class="form-control form-control-lg mb-4" id="email" name="email" value="${esc(email)}" autocomplete="email" required>
          <!-- Lien envoyé : "Renvoyer un lien" grisé 15 s, avec le décompte (assets/js/code.js) -->
          <button type="submit" class="btn btn-primary btn-lg w-100${envoye ? ` bouton-renvoyer" data-attente="15"
                  data-texte="${esc(t("compte.mdp_oublie_renvoyer"))}" data-decompte="${esc(t("compte.mdp_renvoyer_dans"))}` : ""}">${t(envoye ? "compte.mdp_oublie_renvoyer" : "compte.mdp_oublie_envoyer")}</button>
        </form>`}
        <p class="text-center mt-4 mb-0"><a href="/connexion">${t("compte.retour_connexion")}</a></p>`);

// Lien reçu par e-mail : choisir le nouveau mot de passe
export const page_nouveau_mdp = (t: Traduire, { jeton, erreur }: { jeton: string; erreur: string | null }) => cadre_carte(`
        <h1 class="h3 fw-bold mb-1">${t("compte.nouveau_mdp_titre")}</h1>
        ${alerte(t, erreur)}
        ${erreur === "lien_invalide" ? `<p class="mb-0"><a class="btn btn-primary" href="/mdp-oublie">${t("compte.mdp_oublie_renvoyer")}</a></p>` : `
        <form method="post" action="/mdp-oublie/${esc(jeton)}">
          <label class="form-label fw-bold mt-3" for="mdp">${t("compte.nouveau_mdp")}</label>
          <input type="password" class="form-control form-control-lg" id="mdp" name="mdp" minlength="${MDP_MIN}" autocomplete="new-password" required>
          <p class="form-text mb-4">${t("compte.mdp_aide", { min: MDP_MIN })}</p>
          <button type="submit" class="btn btn-primary btn-lg w-100">${t("compte.enregistrer")}</button>
        </form>`}`);

export const page_inscription = (t: Traduire, { erreur, email, retour, fournisseurs, pseudo }: InfosConnexion & { pseudo: string }) => cadre_carte(`
        <h1 class="h3 fw-bold mb-1">${t("compte.inscription_titre")}</h1>
        <p class="text-body-secondary mb-4">${t("compte.inscription_sous_titre")}</p>
        ${invitation(t, retour)}
        ${alerte(t, erreur)}
        ${boutons_fournisseurs(t, fournisseurs, retour)}
        <form method="post" action="/inscription">
          <input type="hidden" name="retour" value="${esc(retour)}">
          ${champ_pseudo(t, pseudo)}
          <label class="form-label fw-bold" for="email">${t("compte.email")}</label>
          <input type="email" class="form-control form-control-lg mb-3" id="email" name="email" value="${esc(email)}" autocomplete="email" required>
          <label class="form-label fw-bold" for="mdp">${t("compte.mdp")}</label>
          <input type="password" class="form-control form-control-lg" id="mdp" name="mdp" minlength="${MDP_MIN}" autocomplete="new-password" required>
          <p class="form-text mb-3">${t("compte.mdp_aide", { min: MDP_MIN })}</p>
          <p class="small text-body-secondary mb-3">${t("compte.sans_email")}</p>
          ${case_conditions(t)}
          <button type="submit" class="btn btn-primary btn-lg w-100">${t("compte.creer_compte")}</button>
        </form>
        <p class="text-center mt-4 mb-0">${t("compte.deja_compte")} <a href="/connexion?retour=${encodeURIComponent(retour)}">${t("compte.se_connecter")}</a></p>`);

// Première connexion avec Google / Discord / Twitch : il reste à choisir un pseudo
export const page_choix_pseudo = (t: Traduire, { erreur, pseudo, fournisseur }: { erreur: string | null; pseudo: string; fournisseur: Fournisseur }) => cadre_carte(`
        <h1 class="h3 fw-bold mb-1">${t("compte.bienvenue")}</h1>
        <p class="text-body-secondary mb-4">${t("compte.choix_pseudo", { service: nom_fournisseur(fournisseur) })}</p>
        ${alerte(t, erreur)}
        <form method="post" action="/inscription/pseudo">
          ${champ_pseudo(t, pseudo)}
          ${case_conditions(t)}
          <button type="submit" class="btn btn-primary btn-lg w-100">${t("compte.creer_compte")}</button>
        </form>
        <p class="text-center mt-4 mb-0"><a href="/connexion">${t("compte.annuler")}</a></p>`);

export interface InfosCompte {
  pseudo: string;
  email: string | null;
  a_mdp: boolean;
  photo: string | null;
  photos_services: Fournisseur[];   // services liés dont on peut reprendre la photo
  lies: Fournisseur[];
  disponibles: Fournisseur[];       // services configurés sur le site (clés présentes), ou déjà liés
  message: string | null;     // "pseudo", "mdp", "lie", "delie", "photo", "photo_retiree" : action réussie
  attente: "mdp" | "email" | null;   // code de confirmation attendu (envoyé par e-mail)
  erreur: string | null;
}

// Bouton "Renvoyer le code" : grisé pendant 15 secondes, avec le décompte (assets/js/code.js)
const bouton_renvoyer = (t: Traduire, taille = "") => `<button type="submit" class="btn ${taille} btn-contour bouton-renvoyer" data-attente="15"
                  data-texte="${esc(t("compte.renvoyer_code_bouton"))}" data-decompte="${esc(t("compte.renvoyer_dans"))}">${t("compte.renvoyer_code_bouton")}</button>`;

// Champ du code de confirmation (6 chiffres), avec "Renvoyer le code" et "Annuler"
const formulaire_code = (t: Traduire, objet: "mdp" | "email") => `
          <div class="code-attente mb-1">
            <p class="small mb-2">${t(objet === "mdp" ? "compte.code_envoye_mdp" : "compte.code_envoye_email")}</p>
            <form method="post" action="/compte/code" class="d-flex flex-wrap gap-2 align-items-center mb-2">
              <input type="hidden" name="objet" value="${objet}">
              <label class="visually-hidden" for="code-${objet}">${t("compte.code")}</label>
              <input type="text" class="form-control champ-code" id="code-${objet}" name="code" inputmode="numeric"
                     pattern="[0-9 ]{6,7}" maxlength="7" autocomplete="one-time-code" placeholder="000000" required>
              <button type="submit" class="btn btn-primary">${t("compte.valider_code")}</button>
            </form>
            <div class="d-flex flex-wrap gap-2">
              <form method="post" action="/compte/code/renvoyer"><input type="hidden" name="objet" value="${objet}">
                ${bouton_renvoyer(t, "btn-sm")}</form>
              <form method="post" action="/compte/code/annuler"><input type="hidden" name="objet" value="${objet}">
                <button type="submit" class="btn btn-sm btn-danger">${t("compte.annuler")}</button></form>
            </div>
          </div>`;

// Inscription : le code reçu à l'adresse donnée
export const page_code_inscription = (t: Traduire, { email, retour, erreur, renvoye }: { email: string; retour: string; erreur: string | null; renvoye: boolean }) => cadre_carte(`
        <h1 class="h3 fw-bold mb-1">${t("compte.code_titre")}</h1>
        <p class="text-body-secondary mb-4">${t("compte.code_texte", { email: `<b>${esc(email)}</b>` })}</p>
        ${alerte(t, erreur)}
        ${renvoye ? `<div class="alert alert-success" role="status">${t("compte.code_renvoye")}</div>` : ""}
        <form method="post" action="/inscription/code">
          <input type="hidden" name="email" value="${esc(email)}">
          <input type="hidden" name="retour" value="${esc(retour)}">
          <label class="form-label fw-bold" for="code">${t("compte.code")}</label>
          <input type="text" class="form-control form-control-lg mb-4 champ-code" id="code" name="code" inputmode="numeric"
                 pattern="[0-9 ]{6,7}" maxlength="7" autocomplete="one-time-code" placeholder="000000" required autofocus>
          <button type="submit" class="btn btn-primary btn-lg w-100">${t("compte.valider_code")}</button>
        </form>
        <p class="small text-body-secondary text-center mt-4 mb-2">${t("compte.code_pas_recu_court")}</p>
        <div class="d-flex flex-wrap justify-content-center gap-2">
          <form method="post" action="/inscription/renvoyer">
            <input type="hidden" name="email" value="${esc(email)}">
            <input type="hidden" name="retour" value="${esc(retour)}">
            ${bouton_renvoyer(t)}
          </form>
          <a class="btn btn-danger" href="/inscription?retour=${encodeURIComponent(retour)}">${t("compte.annuler")}</a>
        </div>`);

export function page_compte(t: Traduire, i: InfosCompte): string {
  // Les 3 services sont toujours listés ; un service pas encore configuré sur le site est marqué "bientôt"
  const lignes_services = FOURNISSEURS.map((f) => {
    const lie = i.lies.includes(f);
    if (!lie && !i.disponibles.includes(f)) {
      return `
          <li class="list-group-item d-flex align-items-center gap-2">
            <span class="fw-bold d-inline-flex align-items-center">${LOGOS[f]}${nom_fournisseur(f)}</span>
            <span class="small etat-lien non-lie">${t("compte.non_lie")}</span>
            <span class="badge-bientot ms-auto">${t("compte.bientot")}</span>
          </li>`;
    }
    return `
          <li class="list-group-item d-flex align-items-center gap-2">
            <span class="fw-bold d-inline-flex align-items-center">${LOGOS[f]}${nom_fournisseur(f)}</span>
            <span class="small etat-lien ${lie ? "lie" : "non-lie"}">${t(lie ? "compte.lie" : "compte.non_lie")}</span>
            ${lie
              ? `<form method="post" action="/compte/delier/${f}" class="ms-auto"><button type="submit" class="btn btn-sm btn-contour">${t("compte.delier")}</button></form>`
              : `<a class="btn btn-sm btn-contour ms-auto" href="/connexion/${f}?lier=1">${t("compte.lier")}</a>`}
          </li>`;
  }).join("");

  return `
<section class="hero py-5">
  <div class="container compte">
    <h1 class="fw-bold mb-1">${t("compte.titre")}</h1>
    <p class="text-body-secondary mb-4">${t("compte.sous_titre", { pseudo: esc(i.pseudo) })}</p>
    ${i.message ? `<div class="alert alert-success" role="status">${t("compte.ok." + i.message)}</div>` : ""}
    ${alerte(t, i.erreur)}

    <div class="row g-4">
      <div class="col-lg-6">
        <div class="card h-100"><div class="card-body">
          <h2 class="h5 fw-bold mb-3" id="photo">${t("compte.photo")}</h2>
          <div class="d-flex align-items-center gap-3 mb-2">
            <span id="apercu-photo">${avatar(i.photo, 72)}</span>
            <div class="d-flex flex-wrap gap-2">
              <form method="post" action="/compte/photo" enctype="multipart/form-data" id="form-photo">
                <input type="file" class="champ-photo visually-hidden" id="champ-photo" name="photo" accept="image/*" required>
                <label class="btn btn-sm btn-primary mb-0" for="champ-photo">${t(i.photo ? "compte.photo_changer" : "compte.photo_choisir")}</label>
                <noscript><button type="submit" class="btn btn-sm btn-contour">${t("compte.enregistrer")}</button></noscript>
              </form>
              ${i.photo ? `
              <form method="post" action="/compte/photo/retirer">
                <button type="submit" class="btn btn-sm btn-contour">${t("compte.photo_retirer")}</button>
              </form>` : ""}
            </div>
          </div>
          <p class="form-text mb-2" id="aide-photo" data-envoi="${esc(t("compte.photo_envoi"))}" data-erreur="${esc(t("compte.erreur.photo_format"))}">${t("compte.photo_aide")}</p>
          ${i.photos_services.length ? `
          <div class="d-flex flex-wrap gap-2 mb-2">${i.photos_services.map((f) => `
            <form method="post" action="/compte/photo/${f}">
              <button type="submit" class="btn btn-sm btn-contour">${t("compte.photo_service", { service: nom_fournisseur(f) })}</button>
            </form>`).join("")}
          </div>` : ""}

          <h2 class="h5 fw-bold mb-3 mt-4">${t("compte.pseudo")}</h2>
          <form method="post" action="/compte/pseudo">
            ${champ_pseudo(t, i.pseudo, true)}
            <button type="submit" class="btn btn-primary">${t("compte.enregistrer")}</button>
          </form>
        </div></div>
      </div>

      <div class="col-lg-6">
        <div class="card h-100"><div class="card-body d-flex flex-column">
          <h2 class="h5 fw-bold mb-3">${t(i.a_mdp ? "compte.changer_mdp" : "compte.ajouter_mdp")}</h2>
          ${i.email ? "" : `<p class="small text-body-secondary">${t("compte.ajouter_mdp_aide")}</p>`}
          ${i.attente === "mdp" ? formulaire_code(t, "mdp") : `
          <form method="post" action="/compte/mdp">
            ${i.email ? "" : `
            <label class="form-label fw-bold" for="email">${t("compte.email")}</label>
            <input type="email" class="form-control mb-3" id="email" name="email" autocomplete="email" required>`}
            ${i.a_mdp ? `
            <label class="form-label fw-bold" for="ancien">${t("compte.ancien_mdp")}</label>
            <input type="password" class="form-control mb-3" id="ancien" name="ancien" autocomplete="current-password" required>` : ""}
            <label class="form-label fw-bold" for="mdp">${t("compte.nouveau_mdp")}</label>
            <input type="password" class="form-control" id="mdp" name="mdp" minlength="${MDP_MIN}" autocomplete="new-password" required>
            <p class="form-text mb-3">${t("compte.mdp_aide", { min: MDP_MIN })}</p>
            <button type="submit" class="btn btn-primary">${t("compte.enregistrer")}</button>
          </form>`}
          ${i.a_mdp && i.email && i.attente !== "mdp" ? `
          <!-- Mot de passe oublié : en bas du cadre, un lien envoyé à l'adresse du compte -->
          <div class="bloc-mdp-oublie mt-auto">
            <h3 class="h6 fw-bold mb-1">${t("compte.mdp_oublie_titre")}</h3>
            <p class="small text-body-secondary mb-2">${t("compte.mdp_oublie_compte")}</p>
            <form method="post" action="/mdp-oublie">
              <input type="hidden" name="email" value="${esc(i.email)}">
              <button type="submit" class="btn btn-sm btn-contour">${t("compte.mdp_oublie_envoyer")}</button>
            </form>
          </div>` : ""}
        </div></div>
      </div>

      <div class="col-lg-6">
        <div class="card h-100"><div class="card-body">
          <h2 class="h5 fw-bold mb-1">${t("compte.services")}</h2>
          <p class="small text-body-secondary mb-3">${t("compte.services_aide")}</p>
          <ul class="list-group">${lignes_services}
          </ul>
        </div></div>
      </div>

      ${i.a_mdp && i.email ? `
      <div class="col-lg-6">
        <div class="card h-100"><div class="card-body">
          <h2 class="h5 fw-bold mb-3">${t("compte.changer_email")}</h2>
          <p class="small text-body-secondary">${t("compte.ton_email", { email: esc(i.email) })}</p>
          ${i.attente === "email" ? formulaire_code(t, "email") : `
          <form method="post" action="/compte/email">
            <label class="form-label fw-bold" for="nouvel-email">${t("compte.nouvel_email")}</label>
            <input type="email" class="form-control mb-3" id="nouvel-email" name="email" autocomplete="email" required>
            <label class="form-label fw-bold" for="mdp-email">${t("compte.ancien_mdp")}</label>
            <input type="password" class="form-control mb-3" id="mdp-email" name="mdp" autocomplete="current-password" required>
            <button type="submit" class="btn btn-primary">${t("compte.enregistrer")}</button>
          </form>`}
        </div></div>
      </div>` : ""}

      <!-- Dernière ligne : la session à gauche, la suppression du compte à droite (deux cartes) -->
      <div class="col-lg-6">
        <div class="card h-100"><div class="card-body">
          <h2 class="h5 fw-bold mb-2">${t("compte.session")}</h2>
          <p class="small text-body-secondary">${t("compte.session_aide")}</p>
          <div class="d-flex flex-wrap gap-2">
            <form method="post" action="/deconnexion">
              <button type="submit" class="btn btn-contour">${t("compte.se_deconnecter")}</button>
            </form>
            <form method="post" action="/deconnexion/partout">
              <button type="submit" class="btn btn-contour">${t("compte.deconnecter_partout")}</button>
            </form>
          </div>
          <p class="small text-body-secondary mt-3 mb-0">${t("compte.session_partout_aide")}</p>
        </div></div>
      </div>
      <div class="col-lg-6">
        <div class="card h-100"><div class="card-body">
          <h2 class="h5 fw-bold mb-2 text-danger-emphasis">${t("compte.supprimer_titre")}</h2>
          <p class="small text-body-secondary">${t("compte.supprimer_aide")}</p>
          <form method="post" action="/compte/supprimer">
            <div class="form-check mb-2">
              <input class="form-check-input" type="checkbox" id="confirmer" name="confirmer" value="1" required>
              <label class="form-check-label" for="confirmer">${t("compte.supprimer_confirmer")}</label>
            </div>
            <button type="submit" class="btn btn-danger">${t("compte.supprimer")}</button>
          </form>
        </div></div>
      </div>
    </div>
  </div>
</section>
`;
}
