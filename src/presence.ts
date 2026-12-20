// Personnes sur le site en ce moment (menu, voir assets/js/en-ligne.js).
// Chaque navigateur a un identifiant au hasard (gardé dans le navigateur) et le signale toutes les 45 s ;
// quelqu'un est compté s'il s'est signalé dans les 2 dernières minutes. Pour un joueur connecté, on garde
// aussi son pseudo et sa photo : les joueurs connectés peuvent voir qui est en ligne (clic sur le compteur).
// Un seul Durable Object, qui garde tout en mémoire. Une copie est enregistrée au plus une fois par minute :
// quand l'objet redémarre (nouvelle version du site, par exemple), la liste repart de cette copie au lieu de
// repartir de zéro (sinon, pendant 45 s, seuls ceux qui viennent de se signaler étaient comptés).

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

// Salons publics (bouton « Partie publique ») : chaque salon public signale ici son nombre de joueurs et sa
// phase à chaque changement ; trouver_public() choisit celui où envoyer un nouveau joueur.
interface SalonPublic {
  joueurs: number;
  phase: string;
  maj: number;
}
// Un salon se signale à chaque changement (arrivée, départ, manche...) ; une salle d'attente où un joueur
// patiente seul ne change pas : elle reste connue jusqu'à 90 min (un salon vide est effacé au bout d'une heure,
// et le dit ici ; un salon introuvable est aussi oublié par le worker)
const PUBLIC_OUBLI = 90 * 60_000;
const PUBLIC_PLACES = 10;          // joueurs au plus (MAX_JOUEURS du salon)

const COPIE_INTERVALLE = 60_000;
const COPIE_MAX = 2000;   // personnes gardées dans la copie (les plus récentes)

export class PresenceDO extends DurableObject<Env> {
  private vus = new Map<string, Vu>();   // identifiant du navigateur -> dernier signal
  private publics = new Map<string, SalonPublic>();   // code -> état signalé
  private copie = 0;   // heure de la dernière copie enregistrée

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => {
      const copie = await ctx.storage.get<[string, Vu][]>("vus");
      const maintenant = Date.now();
      for (const [id, vu] of copie ?? []) if (maintenant - vu.quand <= PRESENCE_DUREE) this.vus.set(id, vu);
      this.copie = maintenant;
    });
  }

  private enregistrer(maintenant: number) {
    if (maintenant - this.copie < COPIE_INTERVALLE) return;
    this.copie = maintenant;
    const recents = [...this.vus.entries()].sort((a, b) => b[1].quand - a[1].quand).slice(0, COPIE_MAX);
    this.ctx.storage.put("vus", recents).catch(() => {});
  }

  signaler_public(code: string, joueurs: number, phase: string, ferme = false, maintenant = Date.now()) {
    if (ferme) this.publics.delete(code);
    else this.publics.set(code, { joueurs, phase, maj: maintenant });
  }

  // Salon public où envoyer un nouveau joueur : d'abord une salle d'attente qui a déjà du monde (la partie va
  // démarrer), sinon une partie en cours (il joue dès la manche suivante), sinon une salle d'attente vide ;
  // null s'il n'y en a aucun (le worker en crée un). La place est comptée tout de suite.
  trouver_public(maintenant = Date.now()): string | null {
    for (const [code, s] of this.publics) if (maintenant - s.maj > PUBLIC_OUBLI) this.publics.delete(code);
    const libres = [...this.publics.entries()].filter(([, s]) => s.joueurs < PUBLIC_PLACES);
    const score = (s: SalonPublic) => (s.phase === "attente" && s.joueurs > 0 ? 2000 : s.phase !== "attente" ? 1000 : 0) + s.joueurs;
    libres.sort((a, b) => score(b[1]) - score(a[1]));
    const choix = libres[0];
    if (!choix) return null;
    choix[1].joueurs++;
    return choix[0];
  }

  private oublier(maintenant: number) {
    for (const [id, vu] of this.vus) if (maintenant - vu.quand > PRESENCE_DUREE) this.vus.delete(id);
  }

  // Signale un navigateur et renvoie le nombre de personnes en ligne (un joueur sur deux appareils : une fois)
  signaler(id: string, joueur: Joueur | null, maintenant = Date.now()): number {
    this.oublier(maintenant);
    // Garde-fou : quelqu'un qui enverrait des milliers d'identifiants inventés ne remplit pas la mémoire
    if (this.vus.size < MAX_VUS || this.vus.has(id)) this.vus.set(id, { quand: maintenant, joueur });
    this.enregistrer(maintenant);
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
