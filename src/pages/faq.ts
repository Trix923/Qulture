// Page FAQ : questions et réponses dans src/i18n (faq.q1, faq.r1...).
import type { Traduire } from "../i18n";
import type { Langue } from "../types";
import { esc } from "./layout";

export function page_faq(t: Traduire, langue: Langue): string {
  // En anglais, les résumés ne sont pas traduits : la dernière question n'a pas lieu d'être
  const nombre = langue === "fr" ? 13 : 12;
  const questions = Array.from({ length: nombre }, (_, i) => i + 1).map((n) => `
          <div class="accordion-item">
            <h2 class="accordion-header">
              <button class="accordion-button collapsed" type="button" data-bs-toggle="collapse"
                      data-bs-target="#reponse${n}" aria-expanded="false" aria-controls="reponse${n}">
                ${esc(t("faq.q" + n))}
              </button>
            </h2>
            <div id="reponse${n}" class="accordion-collapse collapse" data-bs-parent="#faq">
              <div class="accordion-body text-body-secondary">
                ${esc(t("faq.r" + n))}
              </div>
            </div>
          </div>`).join("");

  return `
<div class="container py-5">
  <div class="row justify-content-center">
    <div class="col-lg-8">
      <h1 class="fw-bold mb-1">${t("faq.titre")}</h1>
      <p class="text-body-secondary mb-4">${t("faq.sous_titre")}</p>

      <div class="accordion" id="faq">${questions}
      </div>
    </div>
  </div>
</div>
`;
}
