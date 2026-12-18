// Noms préparés de toutes les œuvres, rangés comme dans la première version : films (anglais et français
// ensemble), jeux, animés. Construits une seule fois par instance du worker à partir de l'index embarqué,
// puis réutilisés pour chaque réponse.

import { INDEX } from "../donnees";
import { type AutreOeuvre, type NomPrepare, est_bonne_reponse, preparer_mots } from "./validation";

interface OeuvrePreparee extends AutreOeuvre {
  id: number;
}

// Groupe d'une catégorie (0 film_en, 1 film_fr, 2 jeu, 3 anime) : les films sont comparés ensemble
const groupe = (categorie: number) => (categorie <= 1 ? 0 : categorie - 1);

let groupes: OeuvrePreparee[][] | null = null;

function preparer_groupes(): OeuvrePreparee[][] {
  const resultat: OeuvrePreparee[][] = [[], [], []];
  for (let i = 0; i < INDEX.noms.length; i++) {
    const textes = INDEX.noms[i].split("|");
    const noms: NomPrepare[] = textes.filter((n) => n !== "").map((n) => preparer_mots(n.split(" ")));
    // Numéro du titre principal (toujours en premier) : "5" pour Grand Theft Auto V
    const numero = textes[0].split(" ").filter((m) => /^[0-9]+$/.test(m)).join(" ");
    resultat[groupe(INDEX.categorie[i])].push({ id: i + 1, noms, numero });
  }
  return resultat;
}

// reponse est-elle une bonne réponse pour l'œuvre id ?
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

// Prépare les noms tout de suite (appelé au démarrage, hors de la limite de temps d'une requête)
export function prechauffer() {
  groupes ??= preparer_groupes();
}
