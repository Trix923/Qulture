// Page d'erreur (page introuvable, erreur du serveur)
import type { Traduire } from "../i18n";

export const page_erreur = (t: Traduire, cle_titre: string, cle_texte: string) => `
<section class="hero py-5">
  <div class="container text-center">
    <h1 class="display-6 fw-bold mb-3">${t(cle_titre)}</h1>
    <p class="text-body-secondary mb-4">${t(cle_texte)}</p>
    <a href="/" class="btn btn-primary btn-lg">${t("nav.accueil")}</a>
  </div>
</section>
`;
