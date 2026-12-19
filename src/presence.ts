// Personnes sur le site en ce moment (menu, voir assets/js/en-ligne.js).
// Chaque navigateur a un identifiant au hasard (gardé dans le navigateur) et le signale toutes les 45 s ;
// quelqu'un est compté s'il s'est signalé dans les 2 dernières minutes. Pour un joueur connecté, on garde
// aussi son pseudo et sa photo : les joueurs connectés peuvent voir qui est en ligne (clic sur le compteur).
// Un seul Durable Object, qui garde tout en mémoire : s'il est déchargé, la liste se refait en une minute.

import { DurableObject } from "cloudflare:workers";
import type { Joueur } from "./comptes/logique";
import type { Env } from "./env";

export const PRESENCE_DUREE = 120_000;   // ms
const MAX_VUS = 5000;

interface Vu {
  quand: number;
  joueur: Joueur | null;   // null : visiteur pas connecté
}

export interface ListeEnLigne {
  joueurs: { pseudo: string; photo: string | null }[];   // joueurs connectés (une fois chacun), par pseudo
  visiteurs: number;                                     // personnes pas connectées
}

export class PresenceDO extends DurableObject<Env> {
  private vus = new Map<string, Vu>();   // identifiant du navigateur -> dernier signal

  private oublier(maintenant: number) {
    for (const [id, vu] of this.vus) if (maintenant - vu.quand > PRESENCE_DUREE) this.vus.delete(id);
  }

  // Signale un navigateur et renvoie le nombre de personnes en ligne (un joueur sur deux appareils : une fois)
  signaler(id: string, joueur: Joueur | null, maintenant = Date.now()): number {
    this.oublier(maintenant);
    // Garde-fou : quelqu'un qui enverrait des milliers d'identifiants inventés ne remplit pas la mémoire
    if (this.vus.size < MAX_VUS || this.vus.has(id)) this.vus.set(id, { quand: maintenant, joueur });
    const comptes = new Set<number>();
    let visiteurs = 0;
    for (const vu of this.vus.values()) {
      if (vu.joueur) comptes.add(vu.joueur.id);
      else visiteurs++;
    }
    return comptes.size + visiteurs;
  }

  liste(maintenant = Date.now()): ListeEnLigne {
    this.oublier(maintenant);
    const joueurs = new Map<number, { pseudo: string; photo: string | null }>();
    let visiteurs = 0;
    for (const vu of this.vus.values()) {
      if (vu.joueur) joueurs.set(vu.joueur.id, { pseudo: vu.joueur.pseudo, photo: vu.joueur.photo });
      else visiteurs++;
    }
    return {
      joueurs: [...joueurs.values()].sort((a, b) => a.pseudo.localeCompare(b.pseudo, "fr", { sensitivity: "base" })),
      visiteurs,
    };
  }
}
