// Prepared names of every work, grouped like in v1: movies (English and French together), games, anime.
// Built once per worker instance from the embedded index, then reused by every answer check.

import { INDEX } from "../donnees";
import { type AutreOeuvre, type NomPrepare, est_bonne_reponse, preparer_mots } from "./validation";

interface OeuvrePreparee extends AutreOeuvre {
  id: number;
}

// Group of a category index (0 film_en, 1 film_fr, 2 jeu, 3 anime)
const groupe = (categorie: number) => (categorie <= 1 ? 0 : categorie - 1);

let groupes: OeuvrePreparee[][] | null = null;

function preparer_groupes(): OeuvrePreparee[][] {
  const resultat: OeuvrePreparee[][] = [[], [], []];
  for (let i = 0; i < INDEX.noms.length; i++) {
    const textes = INDEX.noms[i].split("|");
    const noms: NomPrepare[] = textes.filter((n) => n !== "").map((n) => preparer_mots(n.split(" ")));
    // Number of the main title (always first): "5" for Grand Theft Auto V
    const numero = textes[0].split(" ").filter((m) => /^[0-9]+$/.test(m)).join(" ");
    resultat[groupe(INDEX.categorie[i])].push({ id: i + 1, noms, numero });
  }
  return resultat;
}

// Is reponse a right answer for work id?
export function verifier_reponse(id: number, reponse: string): boolean {
  groupes ??= preparer_groupes();
  const tous = groupes[groupe(INDEX.categorie[id - 1])];
  const cible = tous.find((o) => o.id === id);
  if (!cible) return false;
  function* autres() {
    for (const o of tous) if (o.id !== id) yield o;
  }
  return est_bonne_reponse(reponse, cible.noms, cible.numero, autres());
}

// Prepares the names now (called at startup, outside the time limit of a request)
export function prechauffer() {
  groupes ??= preparer_groupes();
}
