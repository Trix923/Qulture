// Fenêtre "Amis" (menu du compte) : ajouter un ami par son pseudo, demandes reçues et envoyées, liste d'amis
// (en ligne, dans un salon) et discussion avec l'un d'eux. Tout est rempli par assets/js/amis.js.

import type { Traduire } from "../i18n";
import { MESSAGE_AMI_MAX } from "../comptes/amis";
import { PSEUDO_MAX } from "../comptes/logique";

// avec : ami dont la discussion s'ouvre tout de suite (/amis?avec=ID, lien "Discuter" d'un profil)
export function page_amis(t: Traduire, avec: number | null = null): string {
  return `<div class="container py-4 page-amis" id="page-amis"${avec ? ` data-avec="${avec}"` : ""}>
  <div class="row g-4">
    <div class="col-md-5 colonne-amis">
      <h2 class="h4 fw-bold mb-3">${t("js.amis.ajouter")}</h2>
      <form class="input-group mb-1" id="form-ajout-ami" autocomplete="off" data-js>
        <input type="text" class="form-control" id="champ-ajout-ami" maxlength="${PSEUDO_MAX}" required
          placeholder="${t("js.amis.pseudo")}" aria-label="${t("js.amis.pseudo")}">
        <button class="btn btn-primary" type="submit">${t("js.amis.envoyer_demande")}</button>
      </form>
      <p class="small mb-3 message-ajout" id="message-ajout" role="status"></p>

      <!-- Demandes et amis : défilent ici, sans descendre plus bas que la discussion à droite -->
      <div class="defile-amis">
      <section class="d-none mt-4" id="bloc-recues">
        <h2 class="h5 fw-bold mb-2">${t("js.amis.recues")}</h2>
        <ul class="list-group liste-joueurs liste-amis" id="liste-recues"></ul>
      </section>

      <h2 class="h5 fw-bold mb-2 mt-4">${t("js.amis.mes_amis")} <span id="nombre-amis"></span></h2>
      <ul class="list-group liste-joueurs liste-amis" id="liste-amis"></ul>
      <p class="small text-body-secondary d-none" id="aucun-ami">${t("js.amis.aucun")}</p>

      <section class="d-none mt-4" id="bloc-envoyees">
        <h2 class="h5 fw-bold mb-2">${t("js.amis.envoyees")}</h2>
        <ul class="list-group liste-joueurs liste-amis" id="liste-envoyees"></ul>
      </section>
      </div>
    </div>

    <div class="col-md-7 colonne-discussion">
      <div class="carte-chat discussion-ami">
        <p class="text-center text-body-secondary my-auto py-5 px-3" id="discussion-vide">${t("js.amis.choisir")}</p>
        <div class="d-none" id="discussion">
          <div class="d-flex align-items-center gap-2 entete-discussion">
            <button type="button" class="btn btn-sm btn-contour d-md-none" id="retour-amis" aria-label="${t("js.amis.retour")}">←</button>
            <span id="discussion-avatar"></span>
            <div class="min-w-0 flex-grow-1">
              <a class="joueur-pseudo lien-profil" id="discussion-pseudo" href="#"></a>
              <div class="small statut-ami" id="discussion-statut"></div>
            </div>
            <a class="btn btn-sm btn-primary d-none" id="discussion-rejoindre" href="#">${t("js.amis.rejoindre")}</a>
          </div>
          <ol class="list-unstyled chat-messages messages-ami mb-0" id="messages-ami" aria-live="polite"></ol>
          <p class="chat-vide small text-body-secondary mb-0" id="messages-vide">${t("js.amis.discussion_vide")}</p>
          <form class="input-group chat-form" id="form-message-ami" autocomplete="off" data-js>
            <input type="text" class="form-control" id="champ-message-ami" maxlength="${MESSAGE_AMI_MAX}" enterkeyhint="send"
              placeholder="${t("salon.chat_ecrire")}" aria-label="${t("salon.chat_ecrire")}">
            <button class="btn btn-primary" type="submit">${t("salon.chat_envoyer")}</button>
          </form>
          <p class="small text-danger mb-0 mt-1 d-none" id="erreur-message-ami" role="alert"></p>
        </div>
      </div>
    </div>
  </div>
  <!-- Confirmation avant de retirer un ami (par-dessus toute la fenêtre) -->
  <div class="confirmer-retrait d-none" id="confirmer-retrait" role="alertdialog" aria-modal="true" aria-labelledby="titre-retrait">
    <div class="carte-retrait">
      <h2 class="h5 fw-bold mb-2" id="titre-retrait"></h2>
      <p class="small text-body-secondary mb-3">${t("js.amis.retirer_texte")}</p>
      <div class="d-flex justify-content-end gap-2">
        <button type="button" class="btn btn-sm btn-contour" id="annuler-retrait">${t("js.amis.annuler")}</button>
        <button type="button" class="btn btn-sm btn-danger" id="valider-retrait">${t("js.amis.retirer")}</button>
      </div>
    </div>
  </div>
</div>`;
}
