// Answer validation: verdicts that must not change.
// The expected verdicts come from the first version of the site (PHP), run on the same data:
//   - "exemples": cases explained in src/validation/validation.ts (numbered titles, acronyms...);
//   - "aleatoires": 250 answers drawn at random (titles, typos, pieces, acronyms, other works).
// Needs the generated index: npm run build:data (done by npm test).
import { describe, expect, it } from "vitest";
import { CATEGORIES, INDEX } from "../src/donnees";
import { verifier_reponse } from "../src/validation/catalogue";
import { mots_de } from "../src/validation/validation";
import cas from "./reponses.json";

// Id of the work with this title in this category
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
