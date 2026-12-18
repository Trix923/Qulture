// Écran de fin : score final et récapitulatif des manches.
import type { Traduire } from "../i18n";
import type { Manche } from "../partie";
import type { DetailOeuvre, Langue } from "../types";
import { esc } from "./layout";
import { autres_titres, nom_categorie, nom_createurs, resume_oeuvre, texte_autres_titres } from "./oeuvre";

// Petite image pour la liste : version réduite de l'affiche (TMDB : w185 au lieu de w780 ; IGDB : cover_big
// au lieu de cover_big_2x ; AniList : medium au lieu de large ; MyAnimeList : "1234.jpg" au lieu de "1234l.jpg")
export const miniature = (image: string) => image
  .replace("/w780/", "/w185/")
  .replace("/t_cover_big_2x/", "/t_cover_big/")
  .replace("/cover/large/", "/cover/medium/")
  .replace(/(myanimelist\.net\/images\/anime\/\d+\/\d+)l(\.\w+)$/, "$1$2");

// Couleur des points : dégradé entre plusieurs repères (points => couleur RVB)
//   0 rouge foncé, 300 orange, 500 jaune, 700 vert clair, 1000 vert foncé
const REPERES: [number, number[]][] = [
  [0, [139, 26, 26]], [300, [240, 124, 30]], [500, [242, 194, 48]], [700, [127, 207, 106]], [1000, [31, 122, 58]],
];
function couleur_points(points: number): number[] {
  for (let i = 0; i < REPERES.length - 1; i++) {
    const [a, ca] = REPERES[i];
    const [b, cb] = REPERES[i + 1];
    if (points <= b) {
      const f = (points - a) / (b - a);
      return ca.map((c, k) => Math.round(c + f * (cb[k] - c)));
    }
  }
  return REPERES[REPERES.length - 1][1];
}
// Texte noir sur les couleurs claires, blanc sur les foncées (luminosité perçue)
const couleur_texte = (rvb: number[]) => (0.299 * rvb[0] + 0.587 * rvb[1] + 0.114 * rvb[2] > 150 ? "#000" : "#fff");

interface Fin {
  manches: Manche[];                    // manches terminées
  oeuvres: Map<number, DetailOeuvre>;
  lien_rejouer: string;
}

export function page_fin(t: Traduire, langue: Langue, { manches, oeuvres, lien_rejouer }: Fin): string {
  const score = manches.reduce((total, m) => total + m.points, 0);
  const trouvees = manches.filter((m) => m.issue === "gagne").length;

  const lignes = manches.map((m, numero) => {
    const o = oeuvres.get(m.id);
    if (!o) return "";
    const issue = m.issue === "gagne"
      ? t("fin.trouve_en", { temps: String(m.temps ?? 0).replace(".", t("decimal")) })
      : m.issue === "perdu" ? t("fin.plus_de_vies") : t("fin.temps_ecoule");
    const rvb = couleur_points(m.points);
    const pastille = m.points === 1000
      ? `<span class="recap-points recap-points-parfait">`
      : `<span class="recap-points" style="background-color: rgb(${rvb.join(", ")}); color: ${couleur_texte(rvb)};">`;
    const titres = autres_titres(o);
    const resume = resume_oeuvre(o, langue);
    return `
      <li class="card recap-manche mb-2">
        <button type="button" class="recap-ligne d-flex align-items-center gap-3 p-2 w-100 collapsed"
                data-bs-toggle="collapse" data-bs-target="#detail-${numero}"
                aria-expanded="false" aria-controls="detail-${numero}">
          <span class="recap-numero">${numero + 1}</span>
          <img src="${esc(miniature(o.image))}" alt="" class="recap-image" loading="lazy">
          <div class="flex-grow-1 min-w-0">
            <div class="fw-bold text-truncate">
              ${esc(o.titre)}
              ${o.annee ? `<span class="fw-normal text-body-secondary">(${o.annee})</span>` : ""}
            </div>
            <div class="small text-body-secondary">${nom_categorie(t, o)} · ${issue}</div>
          </div>
          ${pastille}${m.points}</span>
          <span class="recap-fleche" aria-hidden="true"></span>
        </button>

        <!-- Détail de l'œuvre, caché tant qu'on n'a pas cliqué -->
        <div id="detail-${numero}" class="collapse" data-bs-parent="#recap">
          <div class="recap-detail px-3 pb-3 small">
            ${titres.length > 0 ? `<p class="text-body-secondary mb-1">${esc(texte_autres_titres(t, titres))}</p>` : ""}
            ${o.createurs ? `<p class="mb-1">${nom_createurs(t, o)} ${esc(o.createurs)}</p>` : ""}
            <p class="text-body-secondary mb-0">${resume ? esc(resume) : t("fin.pas_de_resume")}</p>
          </div>
        </div>
      </li>`;
  }).join("");

  return `
<section class="hero py-5 page-fin">
  <div class="container jeu">

    <div class="text-center mb-4">
      <h1 class="display-6 fw-bold mb-2">${t("fin.titre")}</h1>
      <p id="score-final" class="display-4 fw-bold stat-valeur mb-1" data-score="${score}">${t("fin.points", { score })}</p>
      <p class="text-body-secondary mb-0">
        ${t(trouvees > 1 ? "fin.trouvees_pluriel" : "fin.trouvees_singulier", { n: trouvees, total: manches.length })}
      </p>
    </div>

    <!-- Récapitulatif des manches : un clic sur une œuvre ouvre son détail
         (data-bs-parent="#recap" : ouvrir un détail referme celui qui était ouvert) -->
    <ol class="list-unstyled recap mb-0" id="recap">${lignes}
    </ol>
  </div>
</section>

<!-- Barre fixée en bas de l'écran : toujours visible -->
<div class="barre-rejouer">
  <div class="container jeu d-flex gap-2 py-3">
    <a href="${esc(lien_rejouer)}" class="btn btn-primary btn-lg flex-grow-1">${t("fin.rejouer")}</a>
    <a href="/mode" class="btn btn-contour btn-lg">${t("bouton.changer_mode")}</a>
  </div>
</div>
`;
}
