// Pages du multijoueur :
//   /salon         créer un salon ou en rejoindre un avec son code
//   /salon/CODE    le salon : salle d'attente, manches, classement final. Tout est mis à jour par
//                  assets/js/salon.js à partir des messages du serveur (WebSocket, voir src/salon/objet.ts).
import type { Traduire } from "../i18n";
import { LONGUEUR_MESSAGE, MAX_JOUEURS } from "../salon/regles";
import { CATEGORIES_PRESENTES, INDEX } from "../donnees";
import { esc } from "./layout";
import { champs_reglages } from "./reglages";

export function page_salons(t: Traduire, erreur: string | null): string {
  return `
<section class="hero py-5">
  <div class="container salons">
    <div class="text-center mb-4">
      <h1 class="display-6 fw-bold mb-2">${t("salons.titre")}</h1>
      <p class="text-body-secondary mb-0">${t("salons.sous_titre", { max: MAX_JOUEURS })}</p>
    </div>
    ${erreur ? `<div class="alert alert-warning text-center" role="alert">${t("salons.erreur_" + erreur)}</div>` : ""}

    <!-- Deux façons de jouer : une partie publique (joueurs au hasard), ou son propre salon (seul ou entre amis) -->
    <div class="row g-4 justify-content-center">
      <div class="col-md-6 col-lg-5">
        <form class="card h-100 carte-salon carte-mode-jeu" action="/salon/public" method="post" id="form-public">
          <div class="card-body d-flex flex-column">
            <h2 class="h4 fw-bold mb-2">${t("salons.public_titre")}</h2>
            <p class="small text-body-secondary mb-3">${t("salons.public_aide", { max: MAX_JOUEURS })}</p>
            <ul class="liste-mode small mb-4">
              <li>${t("salons.public_point1")}</li>
              <li>${t("salons.public_point2")}</li>
              <li>${t("salons.public_point3")}</li>
            </ul>
            <button type="submit" class="btn btn-primary btn-lg w-100 mt-auto btn-brillant"><span class="reflet-zone" aria-hidden="true"><span class="reflet"></span></span>${t("salons.public")}</button>
          </div>
        </form>
      </div>
      <div class="col-md-6 col-lg-5">
        <div class="card h-100 carte-salon carte-mode-jeu">
          <div class="card-body d-flex flex-column">
            <h2 class="h4 fw-bold mb-2">${t("salons.prive_titre")}</h2>
            <p class="small text-body-secondary mb-3">${t("salons.creer_aide")}</p>
            <form action="/salon/creer" method="post" id="form-creer" class="mb-4">
              <button type="submit" class="btn btn-primary btn-lg w-100">${t("salons.creer")}</button>
            </form>
            <form action="/salon/rejoindre" method="get" id="form-rejoindre" class="mt-auto">
              <label class="form-label fw-bold small" for="code-salon">${t("salons.rejoindre_titre")}</label>
              <div class="input-group">
                <input type="text" class="form-control code-saisie" id="code-salon" name="code" placeholder="${t("salons.code")}"
                       maxlength="4" pattern="[A-Za-z]{4}" autocomplete="off" autocapitalize="characters" spellcheck="false" required>
                <button type="submit" class="btn btn-contour">${t("salons.rejoindre")}</button>
              </div>
              <p class="small text-body-secondary mt-2 mb-0">${t("salons.code_aide")}</p>
            </form>
          </div>
        </div>
      </div>
    </div>
  </div>
</section>
`;
}

// Émojis proposés dans la discussion
const EMOJIS = ["😂", "🤣", "😅", "😮", "😱", "🤔", "😎", "🥲", "😭", "😡", "🔥", "👏", "👍", "👎", "💀", "🎉", "🤯", "🙏", "❤️", "🫡", "🧠", "🍿", "🎮", "⚽"];

// Le salon : tous les écrans sont dans la page, salon.js montre celui qui correspond à l'état reçu
// Question de la manche : "Quel est ce pays ?" pour les drapeaux... ("Quel est le nom de cette œuvre ?" sinon)
// Titre des œuvres sur l'écran de fin, selon la catégorie ("Les drapeaux de la partie"...)
const titre_oeuvres = (t: Traduire, c: string) => {
  const propre = t("salon.oeuvres_" + c);
  return propre === "salon.oeuvres_" + c ? t("salon.oeuvres") : propre;
};

const question = (t: Traduire, c: string) => {
  const propre = t("jeu.question_" + c);
  return propre === "jeu.question_" + c ? t("jeu.question") : propre;
};

export function page_salon(t: Traduire, code: string, popularite: Record<string, number> = {}): string {
  const reglages = champs_reglages(t, popularite);
  return `
<section class="hero py-3 py-md-4">
  <div class="container salon" id="salon" data-code="${esc(code)}" data-max="${MAX_JOUEURS}" data-version="${esc(INDEX.version)}"
       data-categories="${esc(JSON.stringify(Object.fromEntries(CATEGORIES_PRESENTES.map((c) => [c, t("type." + c)]))))}"
       data-questions="${esc(JSON.stringify(Object.fromEntries(CATEGORIES_PRESENTES.map((c) => [c, question(t, c)]))))}"
       data-oeuvres="${esc(JSON.stringify(Object.fromEntries(CATEGORIES_PRESENTES.map((c) => [c, titre_oeuvres(t, c)]))))}">

    <!-- Connexion en cours / perdue -->
    <div id="ecran-connexion" class="ecran text-center py-5">
      <div class="spinner-border text-primary mb-3" role="status" aria-hidden="true"></div>
      <p class="text-body-secondary" id="texte-connexion">${t("salon.connexion")}</p>
    </div>

    <!-- Erreur (salon introuvable, plein...) -->
    <div id="ecran-erreur" class="ecran d-none text-center py-5">
      <h1 class="h3 fw-bold mb-3" id="texte-erreur"></h1>
      <a href="/salon" class="btn btn-primary btn-lg">${t("salon.retour_salons")}</a>
    </div>

    <!-- Salle d'attente -->
    <div id="ecran-attente" class="ecran d-none">
      <!-- En-tête : juste une vignette avec le code du salon, et à côté un bouton pour copier le code ou le lien -->
      <div class="d-flex justify-content-center mb-4">
        <div class="vignette-code">
          <!-- Code flouté par défaut (on peut jouer en direct sans le montrer) : un clic l'affiche ou le cache -->
          <h1 class="mb-0"><button type="button" class="code-salon floute" id="code-salon-visible" aria-pressed="false"
              title="${t("salon.code_montrer")}" data-montrer="${t("salon.code_montrer")}" data-cacher="${t("salon.code_cacher")}">
            <span class="visually-hidden">${t("salon.code")} : </span><span class="code-texte">${esc(code)}</span><span class="code-indice" aria-hidden="true">${t("salon.code_indice")}</span></button></h1>
          <div class="dropdown">
            <button class="btn btn-primary bouton-copier dropdown-toggle" type="button" id="bouton-copier"
                    data-bs-toggle="dropdown" aria-expanded="false" data-copie="${esc(t("salon.copie"))}">
              <svg viewBox="0 0 16 16" aria-hidden="true"><rect x="5" y="5" width="9" height="9" rx="1.5"/><path d="M11 3.5V3a1.5 1.5 0 0 0-1.5-1.5h-6A1.5 1.5 0 0 0 2 3v6a1.5 1.5 0 0 0 1.5 1.5H4"/></svg>
              <span class="texte-copier">${t("salon.copier")}</span>
            </button>
            <ul class="dropdown-menu dropdown-menu-end">
              <li><button class="dropdown-item" type="button" data-copier="code">${t("salon.copier_code")}</button></li>
              <li><button class="dropdown-item" type="button" data-copier="lien">${t("salon.copier_lien")}</button></li>
            </ul>
          </div>
          <!-- Inviter des amis : leur liste, un bouton "Inviter" chacun (assets/js/salon.js) -->
          <div class="dropdown">
            <button class="btn btn-primary bouton-inviter dropdown-toggle" type="button" id="bouton-inviter"
                    data-bs-toggle="dropdown" data-bs-auto-close="outside" aria-expanded="false">
              <svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="6" cy="5" r="2.8"/><path d="M1 14c.4-3 2.4-4.6 5-4.6s4.6 1.6 5 4.6zM13 5v5M10.5 7.5h5"/></svg>
              <span>${t("js.amis.inviter")}</span>
            </button>
            <div class="dropdown-menu dropdown-menu-end liste-inviter" id="liste-inviter"></div>
          </div>
        </div>
      </div>
      <div class="row g-4">
        <div class="col-lg-4">
          <div class="d-flex flex-wrap align-items-center justify-content-between gap-2 mb-3">
            <h2 class="h5 fw-bold mb-0">${t("salon.joueurs")} <span id="nombre-joueurs"></span></h2>
            <!-- Verrou du salon : bouton pour l'hôte, simple mention pour les autres -->
            <button type="button" class="btn btn-sm btn-contour d-none" id="bouton-verrou" aria-pressed="false"></button>
            <span class="badge text-bg-primary d-none" id="mention-verrou">${t("salon.verrouille")}</span>
          </div>
          <ul class="list-group liste-joueurs" id="liste-attente"></ul>
          <button type="button" class="btn btn-danger w-100 mt-3 bouton-quitter" data-bs-toggle="modal" data-bs-target="#modale-quitter">${t("salon.quitter")}</button>
          <div class="place-chat" data-ecran="ecran-attente"></div>
        </div>
        <div class="col-lg-8">
          <!-- Salon public : pas de réglages, la partie démarre toute seule (compte à rebours mis à jour par salon.js) -->
          <div class="card carte-public mb-4 d-none" id="carte-public">
            <div class="card-body text-center py-4">
              <h2 class="h3 fw-bold mb-2">${t("salon.public_titre")}</h2>
              <p class="fs-5 fw-bold mb-2" id="texte-public" aria-live="polite"></p>
              <p class="small text-body-secondary mb-0">${t("salon.public_regles")}</p>
            </div>
          </div>
          <form id="form-salon" class="form-reglages">
            <fieldset class="champs-salon">
${reglages.principal}
            </fieldset>
            <!-- Le reste des réglages, replié (chacun l'ouvre chez soi ; les invités y voient aussi les choix de l'hôte) -->
            <button type="button" class="btn btn-contour w-100 mb-4 bouton-plus-reglages collapsed" data-bs-toggle="collapse"
                    data-bs-target="#plus-reglages" aria-expanded="false" aria-controls="plus-reglages">
              <span class="texte-plus">${t("salon.plus_reglages")}</span><span class="texte-moins">${t("salon.moins_reglages")}</span>
              <svg class="fleche-plus" viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 6 8 10.5 12.5 6"/></svg>
            </button>
            <div class="collapse" id="plus-reglages">
              <fieldset class="champs-salon">
${reglages.plus}
              </fieldset>
            </div>
          </form>
          <p class="text-danger small d-none" id="erreur-lancer" role="alert"></p>
          <button type="button" class="btn btn-primary btn-lg w-100 d-none btn-brillant" id="bouton-lancer"><span class="reflet-zone" aria-hidden="true"><span class="reflet"></span></span>${t("salon.lancer")}</button>
        </div>
      </div>
    </div>

    <!-- Manche (et résultat de la manche) -->
    <div id="ecran-jeu" class="ecran d-none">
      <div class="row g-4 justify-content-center">
        <div class="col-lg-8 jeu">
          <div class="text-center mb-3" aria-live="polite">
            <div class="d-flex justify-content-center flex-wrap gap-2 mb-2">
              <span class="badge text-bg-primary" id="numero-manche"></span>
              <span class="badge text-bg-primary" id="categorie-manche"></span>
            </div>
            <h1 class="display-6 fw-bold mb-2" id="titre-manche">${t("jeu.question")}</h1>
            <p class="text-body-secondary mb-0" id="sous-titre-manche"></p>
          </div>
          <figure class="ecran-jeu mb-3">
            <canvas id="canvas-quiz" role="img" aria-label="${t("jeu.image_alt")}"></canvas>
            <div id="compte-rebours" class="ecran-depart d-none"><span class="compte-rebours" id="chiffre-rebours"></span></div>
            <!-- Mauvaises réponses des autres joueurs, affichées quelques secondes sur l'image -->
          </figure>
          <div class="ligne-jeu mb-2">
            <span id="vies" class="d-flex align-items-center gap-1" role="img"></span>
            <div class="timer" id="timer" aria-hidden="true">30 s</div>
            <span class="fw-bold ligne-jeu-score">
              <span class="carte-score">${t("jeu.score")} <span id="score">0</span></span>
              <span id="gain" class="gain" aria-live="polite"></span>
            </span>
          </div>
          <div class="progress mb-3" role="progressbar" aria-label="${t("jeu.temps_restant")}" aria-valuenow="100" aria-valuemin="0" aria-valuemax="100">
            <div id="barre-temps" class="progress-bar barre-temps" style="width: 100%"></div>
          </div>
          <p id="annonce" class="visually-hidden" aria-live="assertive"></p>
          <form id="form-reponse" class="d-flex gap-2">
            <!-- Champ de réponse, avec des suggestions de titres pendant la saisie (assets/js/salon.js) -->
            <div class="champ-reponse flex-grow-1">
              <input type="text" id="input-reponse" class="form-control form-control-lg" placeholder="${t("jeu.placeholder")}"
                     autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" enterkeyhint="send"
                     aria-label="${t("jeu.ta_reponse")}" role="combobox" aria-autocomplete="list" aria-expanded="false"
                     aria-controls="suggestions-reponse" disabled>
              <ul class="suggestions-reponse d-none" id="suggestions-reponse" role="listbox" aria-label="${t("jeu.suggestions")}"></ul>
            </div>
            <button type="submit" class="btn btn-primary btn-lg" data-son="aucun" disabled>${t("jeu.valider")}</button>
          </form>
          <!-- Réponse refusée mais proche : "Presque !" / "Précise..." (quelques secondes, sans perdre de vie) -->
          <p class="indice-reponse" id="indice-reponse" role="status" aria-live="polite"></p>
          <!-- Fin de manche : la réponse, remplie par salon.js -->
          <div id="fin-manche" class="d-none">
            <div class="card fiche-oeuvre mb-3">
              <div class="card-body">
                <div class="mb-2"><span class="badge text-bg-primary" id="fiche-categorie"></span></div>
                <h2 class="h4 fw-bold mb-1"><span id="fiche-titre"></span> <span class="fw-normal text-body-secondary" id="fiche-annee"></span></h2>
                <p class="small text-body-secondary mb-1" id="fiche-autres"></p>
                <p class="small mb-2" id="fiche-createurs"></p>
                <p class="card-text text-body-secondary mb-2" id="fiche-resume"></p>
                <p class="small text-body-secondary fst-italic mb-0" id="fiche-source"></p>
              </div>
            </div>
            <!-- À plusieurs : "Manche suivante dans 5 s" ; seul : le bouton, au milieu (pas d'attente) -->
            <div class="d-flex flex-wrap align-items-center gap-3 pied-resultat" id="pied-resultat">
              <span class="text-body-secondary" id="texte-suivante"></span>
              <button type="button" class="btn btn-primary ms-auto d-none" id="bouton-passer">${t("salon.manche_suivante")}</button>
            </div>
          </div>
        </div>
        <!-- Classement de la manche (caché quand on joue seul) -->
        <div class="col-lg-4" id="colonne-classement">
          <h2 class="h5 fw-bold mb-3">${t("salon.classement")}</h2>
          <ol class="list-group list-group-numbered liste-joueurs" id="classement"></ol>
          <div class="place-chat" data-ecran="ecran-jeu"></div>
        </div>
      </div>
    </div>

    <!-- Classement final -->
    <div id="ecran-fin" class="ecran d-none">
      <div class="text-center mb-4">
        <h1 class="display-6 fw-bold mb-2" id="titre-fin" data-multi="${t("salon.fin_titre")}">${t("salon.fin_titre")}</h1>
        <p class="fs-5 mb-0" id="texte-gagnant"></p>
        <!-- Seul : ton record (meilleur score), et "Nouveau record !" s'il est battu -->
        <p class="mb-0 mt-2 d-none" id="texte-record"></p>
      </div>
      <div class="row g-4">
        <div class="col-lg-5">
          <ol class="list-group list-group-numbered liste-joueurs" id="classement-final"></ol>
          <div class="d-grid gap-2 mt-3">
            <button type="button" class="btn btn-primary btn-lg d-none" id="bouton-rejouer">${t("salon.rejouer")}</button>
            <button type="button" class="btn btn-contour d-none" id="bouton-reglages">${t("salon.modifier")}</button>
            <p class="text-center text-body-secondary d-none" id="attente-hote-fin"></p>
            <button type="button" class="btn btn-danger bouton-quitter" data-bs-toggle="modal" data-bs-target="#modale-quitter">${t("salon.quitter")}</button>
          </div>
          <div class="place-chat" data-ecran="ecran-fin"></div>
        </div>
        <div class="col-lg-7">
          <h2 class="h5 fw-bold mb-3" id="titre-oeuvres">${t("salon.oeuvres")}</h2>
          <div class="row row-cols-2 row-cols-sm-3 row-cols-md-5 g-2" id="recap-oeuvres"></div>
        </div>
      </div>
    </div>

    <!-- Discussion : affichée à plusieurs, déplacée dans l'écran visible (attente, manche, fin) -->
    <div id="bloc-chat" class="d-none">
      <h2 class="h5 fw-bold mt-4 mb-2" id="titre-chat">${t("salon.chat")}</h2>
      <div class="carte-chat">
        <ol class="list-unstyled chat-messages mb-0" id="chat-messages" aria-labelledby="titre-chat" aria-live="polite"></ol>
        <p class="chat-vide small text-body-secondary mb-0" id="chat-vide">${t("salon.chat_vide")}</p>
        <form class="input-group chat-form" id="form-chat" autocomplete="off">
          <!-- Émojis : un bouton ouvre une petite palette ; un clic ajoute l'émoji dans le message -->
          <div class="dropup">
            <button class="btn btn-contour bouton-emojis" type="button" data-bs-toggle="dropdown" data-bs-auto-close="outside"
                    aria-expanded="false" aria-label="${t("salon.emojis")}" title="${t("salon.emojis")}">😀</button>
            <div class="dropdown-menu palette-emojis" role="group" aria-label="${t("salon.emojis")}">${EMOJIS.map((e) => `<button type="button" class="emoji" data-emoji="${e}">${e}</button>`).join("")}</div>
          </div>
          <input type="text" class="form-control" id="champ-chat" maxlength="${LONGUEUR_MESSAGE}" enterkeyhint="send"
            placeholder="${t("salon.chat_ecrire")}" aria-label="${t("salon.chat_ecrire")}">
          <button class="btn btn-primary" type="submit">${t("salon.chat_envoyer")}</button>
        </form>
        <p class="small text-danger mb-0 mt-1 d-none" id="chat-erreur" role="alert"></p>
      </div>
    </div>

    <!-- Quitter le salon : on demande confirmation -->
    <div class="modal fade" id="modale-quitter" tabindex="-1" aria-labelledby="titre-quitter" aria-hidden="true">
      <div class="modal-dialog modal-dialog-centered">
        <div class="modal-content modale-qulture">
          <div class="modal-body text-center p-4">
            <h2 class="h4 fw-bold mb-2" id="titre-quitter">${t("salon.quitter_titre")}</h2>
            <p class="text-body-secondary mb-4">${t("salon.quitter_texte")}</p>
            <div class="d-flex justify-content-center gap-2">
              <button type="button" class="btn btn-contour" data-bs-dismiss="modal">${t("salon.rester")}</button>
              <a href="/salon" class="btn btn-danger" id="confirmer-quitter">${t("salon.quitter_confirmer")}</a>
            </div>
          </div>
        </div>
      </div>
    </div>

  </div>
</section>
`;
}
