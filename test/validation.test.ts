// Validation des réponses : verdicts qui ne doivent pas changer.
// Les verdicts attendus viennent de la première version du site (PHP), lancée sur les mêmes données :
//   - "exemples" : cas expliqués dans src/validation/validation.ts (titres numérotés, acronymes...) ;
//   - "aleatoires" : 250 réponses tirées au hasard (titres, fautes, morceaux, acronymes, autres œuvres).
// Il faut l'index généré : npm run build:data (fait par npm test).
import { describe, expect, it } from "vitest";
import { CATEGORIES, INDEX } from "../src/donnees";
import { verifier_reponse } from "../src/validation/catalogue";
import { mots_de } from "../src/validation/validation";
import cas from "./reponses.json";

// Id de l'œuvre qui a ce titre dans cette catégorie
function id_de(titre: string, categorie: string): number {
  const nom = mots_de(titre, true).join(" ");
  const i = INDEX.noms.findIndex((n, k) => n.split("|")[0] === nom && CATEGORIES[INDEX.categorie[k]] === categorie);
  if (i === -1) throw new Error(`Work not found: ${titre}`);
  return i + 1;
}

describe("answer validation", () => {
  for (const groupe of ["exemples", "aleatoires"] as const) {
    describe(groupe, () => {
      for (const c of cas[groupe]) {
        it(`${c.titre} ← "${c.reponse}" : ${c.attendu ? "accepted" : "refused"}`, () => {
          expect(verifier_reponse(id_de(c.titre, c.categorie), c.reponse)).toBe(c.attendu);
        });
      }
    });
  }
});
