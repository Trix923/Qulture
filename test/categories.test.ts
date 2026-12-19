// Nouvelles catégories (drapeaux, clubs, albums, livres) : réponses acceptées ou refusées sur les vraies données
import { describe, expect, it } from "vitest";
import { CATEGORIES, INDEX } from "../src/donnees";
import { verifier_reponse } from "../src/validation/catalogue";

// Indice (id) de l'œuvre de cette catégorie dont le premier nom est ce titre
function id_de(categorie: string, titre: string): number {
  const c = CATEGORIES.indexOf(categorie as never);
  const i = INDEX.noms.findIndex((n, j) => INDEX.categorie[j] === c && n.split("|")[0] === titre);
  if (i === -1) throw new Error(`${categorie} : ${titre} introuvable`);
  return i + 1;
}

const CAS: [string, string, string, boolean][] = [
  ["drapeau", "france", "France", true],
  ["drapeau", "france", "republique francaise", true],
  ["drapeau", "royaume uni", "royaume-uni", true],
  ["drapeau", "royaume uni", "united kingdom", true],
  ["drapeau", "etats unis", "usa", true],
  ["drapeau", "etats unis", "etats unis", true],
  ["drapeau", "guinee", "guinee", true],
  ["drapeau", "guinee bissau", "guinee", false],
  ["drapeau", "guinee bissau", "guinee bissau", true],
  ["club", "paris saint germain", "psg", true],
  ["club", "olympique marseille", "om", true],
  ["club", "olympique marseille", "marseille", true],
  ["club", "real madrid", "real madrid", true],
  ["club", "real madrid", "madrid", false],
  ["club", "fc barcelona", "barca", true],
  ["album", "abbey road", "abbey road", true],
  ["album", "nevermind", "nevermind", true],
  ["livre", "harry potter a l ecole des sorciers", "harry potter a l'ecole des sorciers", true],
  ["livre", "harry potter a l ecole des sorciers", "harry potter and the philosopher's stone", true],
  ["livre", "harry potter a l ecole des sorciers", "harry potter", false],
  ["livre", "le petit prince", "the little prince", true],
];

describe("nouvelles catégories", () => {
  it.each(CAS)("%s « %s » : « %s » -> %s", (categorie, titre, reponse, acceptee) => {
    expect(verifier_reponse(id_de(categorie, titre), reponse)).toBe(acceptee);
  });
});
