// Page de jeu : une manche (image à deviner, vies, chrono, réponse, puis la fiche de l'œuvre).
import { INDEX } from "../donnees";
import type { Traduire } from "../i18n";
import { NB_MANCHES } from "../partie";
import type { DetailOeuvre, Langue } from "../types";
import { esc } from "./layout";
import { nom_genre } from "./mode";
import { autres_titres, nom_categorie, nom_createurs, resume_oeuvre, source_oeuvre, texte_autres_titres } from "./oeuvre";

export const page_aucune_oeuvre = (t: Traduire) => `
<section class="hero py-3 py-md-4">
  <div class="container jeu">
    <div class="text-center">
      <h1 class="display-6 fw-bold mb-3">${t("jeu.aucune")}</h1>
      <p class="text-body-secondary mb-4">${t("jeu.aucune_aide")}</p>
      <a href="/mode" class="btn btn-primary btn-lg">${t("bouton.changer_mode")}</a>
    </div>
  </div>
</section>
`;

interface Manche {
  oeuvre: DetailOeuvre;
  numero: number;         // de 1 à NB_MANCHES
  score: number;          // score de la partie avant cette manche
  lien_suivant: string;
  deja_ecoule: number;    // secondes déjà écoulées (page rechargée pendant la manche), 0 sinon
  vies: number;           // vies restantes
}

export function page_jeu(t: Traduire, langue: Langue, { oeuvre: o, numero, score, lien_suivant, deja_ecoule, vies }: Manche): string {
  const derniere = numero >= NB_MANCHES;
  const genres = [...o.genres].sort((a, b) => INDEX.genres[a - 1].localeCompare(INDEX.genres[b - 1]))
    .map((id) => `<span class="badge text-bg-secondary">${esc(nom_genre(t, id))}</span>`).join("\n            ");
  const titres = autres_titres(o);
  const resume = resume_oeuvre(o, langue);
  const type = o.categorie === "jeu" || o.categorie === "anime" ? o.categorie : "film";

  return `
<!-- Marges réduites (py-3) : la place gagnée va à l'image (voir ajuster_hauteur dans jeu.js) -->
<section class="hero py-3 py-md-4">
  <div class="container jeu">

    <!-- Titre de la manche (le JS le change à la fin : "Bien joué !", "Perdu !"...)
         aria-live : les lecteurs d'écran annoncent le titre quand le JS le change -->
    <div class="text-center mb-3" aria-live="polite">
      <span class="badge text-bg-primary mb-2">${t("jeu.manche", { numero, total: NB_MANCHES })}</span>
      <h1 class="display-6 fw-bold mb-2" id="titre-manche">${t("jeu.question")}</h1>
      <p class="text-body-secondary mb-0" id="sous-titre-manche">${t("jeu.sous_titre")}</p>
    </div>

    <!-- L'image à deviner : assets/js/jeu.js la charge depuis data-src et la dépixellise dans ce canvas.
         Ni le titre ni l'adresse d'origine de l'image ne sont dans la page : le serveur vérifie les réponses. -->
    <figure class="ecran-jeu mb-3">
      <canvas id="canvas-quiz" data-src="/api/manche/image?manche=${numero}"
              data-categorie="${type}" data-manche="${numero}" data-ecoule="${deja_ecoule}" data-vies="${vies}"
              role="img" aria-label="${t("jeu.image_alt")}"></canvas>
${numero === 1 && deja_ecoule === 0 ? `
      <!-- Écran de départ, seulement à la 1re manche : la partie commence au clic (les navigateurs
           bloquent le son tant qu'on n'a pas cliqué sur la page). Aux manches suivantes, on vient de
           cliquer sur "Manche suivante" : la manche démarre seule. -->
      <div id="ecran-depart" class="ecran-depart">
        <p class="mb-3">${t("jeu.depart")}</p>
        <button id="bouton-jouer" type="button" class="btn btn-primary btn-lg" data-son="aucun" disabled>${t("bouton.commencer")}</button>
      </div>` : ""}
    </figure>

    <!-- Sous l'image : vies à gauche, temps restant au centre, score à droite (mis à jour par le JS) -->
    <div class="ligne-jeu mb-2">
      <span id="vies" class="d-flex align-items-center gap-1" role="img"></span>
      <div class="timer" id="timer" aria-hidden="true">30 s</div>
      <span class="fs-5 fw-bold ligne-jeu-score">
        ${t("jeu.score")} <span id="score">${score}</span>
        <span id="gain" class="gain" aria-live="polite"></span>
      </span>
    </div>
    <div class="progress mb-3" role="progressbar" aria-label="${t("jeu.temps_restant")}" aria-valuenow="100" aria-valuemin="0" aria-valuemax="100">
      <div id="barre-temps" class="progress-bar barre-temps" style="width: 100%"></div>
    </div>

    <!-- Annonces pour les lecteurs d'écran (mauvaise réponse...), remplie par assets/js/jeu.js -->
    <p id="annonce" class="visually-hidden" aria-live="assertive"></p>

    <!-- Zone de réponse (cachée en fin de manche) -->
    <form id="form-reponse" class="d-flex gap-2">
      <input type="text" id="input-reponse" class="form-control form-control-lg" placeholder="${t("jeu.placeholder")}"
             autocomplete="off" aria-label="${t("jeu.ta_reponse")}" disabled>
      <button type="submit" class="btn btn-primary btn-lg" data-son="aucun" disabled>${t("jeu.valider")}</button>
    </form>

    <!-- Fin de manche : la réponse (cachée avec d-none tant que la manche n'est pas finie) -->
    <div id="fin-manche" class="d-none">
      <div class="card fiche-oeuvre mb-3">
        <div class="card-body">
          <div class="d-flex flex-wrap gap-1 mb-2">
            <span class="badge text-bg-primary">${nom_categorie(t, o)}</span>
            ${genres}
          </div>
          <h2 class="h4 fw-bold mb-1">
            ${esc(o.titre)}
            ${o.annee ? `<span class="fw-normal text-body-secondary">(${o.annee})</span>` : ""}
          </h2>
          ${titres.length > 0 ? `<p class="small text-body-secondary mb-1">${esc(texte_autres_titres(t, titres))}</p>` : ""}
          ${o.createurs ? `<p class="small mb-2">${nom_createurs(t, o)} ${esc(o.createurs)}</p>` : ""}
          ${resume ? `<p class="card-text text-body-secondary mb-2">${esc(resume)}</p>` : ""}
          <p class="small text-body-secondary fst-italic mb-0">${esc(source_oeuvre(t, o, langue))}</p>
        </div>
      </div>
      <!-- Désactivé jusqu'à ce que le résultat de la manche soit enregistré (voir assets/js/jeu.js) -->
      <a href="${esc(lien_suivant)}" id="lien-suivant" class="btn btn-primary btn-lg w-100 disabled" aria-disabled="true">
        ${derniere ? t("jeu.voir_resultat") : t("jeu.manche_suivante")}
      </a>
    </div>

  </div>
</section>
`;
}
