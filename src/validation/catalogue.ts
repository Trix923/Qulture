// Noms préparés de toutes les œuvres, rangés par catégorie : une réponse n'est comparée qu'aux œuvres de la
// même catégorie. Construits une seule fois par instance du worker à partir de l'index embarqué, puis
// réutilisés pour chaque réponse.

import { CATEGORIES, INDEX } from "../donnees";
import { type AutreOeuvre, type Indice, type NomPrepare, est_bonne_reponse, indice_reponse, preparer_mots } from "./validation";

interface OeuvrePreparee extends AutreOeuvre {
  id: number;
}

let groupes: OeuvrePreparee[][] | null = null;

function preparer_groupes(): OeuvrePreparee[][] {
  const resultat: OeuvrePreparee[][] = CATEGORIES.map(() => []);
  for (let i = 0; i < INDEX.noms.length; i++) {
    const textes = INDEX.noms[i].split("|");
    const noms: NomPrepare[] = textes.filter((n) => n !== "").map((n) => preparer_mots(n.split(" ")));
    // Numéro du titre principal (toujours en premier) : "5" pour Grand Theft Auto V
    const numero = textes[0].split(" ").filter((m) => /^[0-9]+$/.test(m)).join(" ");
    resultat[INDEX.categorie[i]].push({ id: i + 1, noms, numero, rang: INDEX.rang?.[i] });
  }
  return resultat;
}

// reponse est-elle une bonne réponse pour l'œuvre id ?
export function verifier_reponse(id: number, reponse: string): boolean {
  groupes ??= preparer_groupes();
  const tous = groupes[INDEX.categorie[id - 1]];
  const cible = tous.find((o) => o.id === id);
  if (!cible) return false;
  function* autres() {
    for (const o of tous) if (o.id !== id) yield o;
  }
  return est_bonne_reponse(reponse, cible.noms, cible.numero, autres(), cible.rang);
}

// Réponse refusée pour l'œuvre id : proche ("presque"), ambiguë ("preciser"), ou fausse
export function indice_pour(id: number, reponse: string): Indice {
  groupes ??= preparer_groupes();
  const cible = groupes[INDEX.categorie[id - 1]].find((o) => o.id === id);
  return cible ? indice_reponse(reponse, cible.noms) : "fausse";
}

// Prépare les noms tout de suite (appelé au démarrage, hors de la limite de temps d'une requête)
export function prechauffer() {
  groupes ??= preparer_groupes();
}
