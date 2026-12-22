// Personnes sur le site en ce moment (menu, voir assets/js/en-ligne.js).
// Chaque navigateur a un identifiant au hasard (gardé dans le navigateur) et le signale toutes les 5 s (20 s en arrière-plan) ;
// quelqu'un est compté s'il s'est signalé dans les 15 dernières secondes (90 s si son onglet est caché : le
// navigateur y ralentit les minuteries, jusqu'à une fois par minute). Pour un joueur connecté, on garde
// aussi son pseudo et sa photo : les joueurs connectés peuvent voir qui est en ligne (clic sur le compteur).
// Un seul Durable Object, qui garde tout en mémoire, avec une copie enregistrée (voir COPIE_INTERVALLE) : quand
// l'objet redémarre (déchargé faute de requêtes, nouvelle version du site...), la liste repart de cette copie
// au lieu de repartir de zéro (sinon, seuls ceux qui venaient de se signaler étaient comptés).

import { DurableObject } from "cloudflare:workers";
import type { Joueur } from "./comptes/logique";
import type { Env } from "./env";

export const PRESENCE_DUREE = 15_000;          // ms, onglet affiché (il se signale toutes les 5 s)
export const PRESENCE_DUREE_CACHE = 90_000;     // ms, onglet caché
const MAX_VUS = 5000;

interface Vu {
  quand: number;
  joueur: Joueur | null;   // null : visiteur pas connecté
  actif?: number;          // dernière fois que la personne a touché à la page (souris, clavier, écran)
  cache?: boolean;         // onglet caché quand il s'est signalé : gardé plus longtemps
}
const expire = (vu: Vu, maintenant: number) => maintenant - vu.quand > (vu.cache ? PRESENCE_DUREE_CACHE : PRESENCE_DUREE);

// Absent (point jaune) : la page est ouverte mais personne n'y a touché depuis 15 min
export const ABSENT_APRES = 15 * 60_000;   // ms

export interface StatutAmi { etat: "en_ligne" | "en_partie" | "absent"; salon?: string }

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

// Joueurs connectés à un salon (WebSocket) : chaque salon donne sa liste à chaque changement. Ils comptent
// comme en ligne même si leur page ne se signale plus (téléphone en veille, onglet en arrière-plan : le
// navigateur ralentit ses minuteries, mais la connexion au salon tient). Un salon qui ne s'est pas signalé
// depuis 3 h est oublié (un salon vide se signale vide).
interface JoueurSalon { id: number; pseudo: string; photo: string | null }
const SALON_OUBLI = 3 * 3600_000;

// L'objet peut être déchargé de la mémoire à tout moment (quelques dizaines de secondes sans requête suffisent) :
// les salons sont enregistrés à chaque changement (c'est rare), les pages qui se signalent au plus toutes les
// 15 s (elles se resignalent de toute façon toutes les 5 s)
const COPIE_INTERVALLE = 15_000;
const COPIE_MAX = 2000;   // personnes gardées dans la copie (les plus récentes)

export class PresenceDO extends DurableObject<Env> {
  private vus = new Map<string, Vu>();   // identifiant du navigateur -> dernier signal
  private publics = new Map<string, SalonPublic>();   // code -> état signalé
  private salons = new Map<string, { joueurs: JoueurSalon[]; maj: number }>();   // code -> joueurs connectés
  private copie = 0;   // heure de la dernière copie enregistrée

  // Nouvelles d'amis (message, demande, invitation...) : un numéro par joueur, qui augmente à chaque nouvelle.
  // La page renvoie le dernier numéro qu'elle connaît ; tant qu'il n'a pas changé, inutile d'interroger la base
  // des comptes toutes les 5 s (voir /en-ligne dans index.ts). Seulement en mémoire : si l'objet redémarre, les
  // numéros repartent de l'heure actuelle, et chaque page redemande ses nouvelles une fois.
  private nouvelles = new Map<number, number>();
  private nouvelles_base = Date.now();

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => {
      const copie = await ctx.storage.get<[string, Vu][]>("vus");
      const maintenant = Date.now();
      for (const [id, vu] of copie ?? []) if (!expire(vu, maintenant)) this.vus.set(id, vu);
      const salons = await ctx.storage.get<[string, { joueurs: JoueurSalon[]; maj: number }][]>("salons");
      for (const [code, s] of salons ?? []) if (maintenant - s.maj <= SALON_OUBLI) this.salons.set(code, s);
      const publics = await ctx.storage.get<[string, SalonPublic][]>("publics");
      for (const [code, s] of publics ?? []) if (maintenant - s.maj <= PUBLIC_OUBLI) this.publics.set(code, s);
      this.copie = maintenant;
    });
  }

  private enregistrer(maintenant: number) {
    if (maintenant - this.copie < COPIE_INTERVALLE) return;
    this.copie = maintenant;
    const recents = [...this.vus.entries()].sort((a, b) => b[1].quand - a[1].quand).slice(0, COPIE_MAX);
    this.ctx.storage.put({ vus: recents, salons: [...this.salons.entries()] }).catch(() => {});
  }

  // Un salon donne ses joueurs connectés (à chaque changement) ; un salon vide ou effacé : liste vide
  signaler_salon(code: string, joueurs: JoueurSalon[], maintenant = Date.now()) {
    if (joueurs.length === 0) this.salons.delete(code);
    else this.salons.set(code, { joueurs: joueurs.slice(0, 32), maj: maintenant });
    this.ctx.storage.put("salons", [...this.salons.entries()]).catch(() => {});
  }

  // Joueurs connectés (par compte) : ceux dont la page s'est signalée, et ceux qui sont dans un salon
  private en_ligne(maintenant: number): { joueurs: Map<number, { pseudo: string; photo: string | null }>; visiteurs: number } {
    this.oublier(maintenant);
    const joueurs = new Map<number, { pseudo: string; photo: string | null }>();
    let visiteurs = 0;
    for (const vu of this.vus.values()) {
      if (vu.joueur) joueurs.set(vu.joueur.id, { pseudo: vu.joueur.pseudo, photo: vu.joueur.photo });
      else visiteurs++;
    }
    for (const [code, s] of this.salons) {
      if (maintenant - s.maj > SALON_OUBLI) { this.salons.delete(code); continue; }
      for (const j of s.joueurs) if (!joueurs.has(j.id)) joueurs.set(j.id, { pseudo: j.pseudo, photo: j.photo });
    }
    return { joueurs, visiteurs };
  }

  signaler_public(code: string, joueurs: number, phase: string, ferme = false, maintenant = Date.now()) {
    if (ferme) this.publics.delete(code);
    else this.publics.set(code, { joueurs, phase, maj: maintenant });
    this.enregistrer_publics();
  }

  // Salons publics : enregistrés à chaque changement (l'objet peut être déchargé de la mémoire à tout moment)
  private enregistrer_publics() {
    this.ctx.storage.put("publics", [...this.publics.entries()]).catch(() => {});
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
    this.enregistrer_publics();
    return choix[0];
  }

  private oublier(maintenant: number) {
    for (const [id, vu] of this.vus) if (expire(vu, maintenant)) this.vus.delete(id);
  }

  // Il y a du nouveau pour ces joueurs (appelé APRÈS l'écriture dans la base des comptes)
  noter_nouvelles(joueurs: number[], maintenant = Date.now()) {
    for (const j of joueurs) this.nouvelles.set(j, Math.max(this.version_nouvelles(j) + 1, maintenant));
  }
  private version_nouvelles(joueur: number): number {
    return this.nouvelles.get(joueur) ?? this.nouvelles_base;
  }

  // Signale un navigateur et renvoie le nombre de personnes en ligne (un joueur sur deux appareils : une fois),
  // avec la version des nouvelles d'amis de ce joueur.
  // inactif : depuis combien de ms personne n'a touché à la page (pour le statut « absent »)
  signaler(id: string, joueur: Joueur | null, maintenant = Date.now(), inactif = 0, cache = false): { n: number; nouvelles: number } {
    this.oublier(maintenant);
    // Garde-fou : quelqu'un qui enverrait des milliers d'identifiants inventés ne remplit pas la mémoire
    if (this.vus.size < MAX_VUS || this.vus.has(id)) this.vus.set(id, { quand: maintenant, joueur, actif: maintenant - inactif, ...(cache ? { cache } : {}) });
    this.enregistrer(maintenant);
    const { joueurs, visiteurs } = this.en_ligne(maintenant);
    return { n: joueurs.size + visiteurs, nouvelles: joueur ? this.version_nouvelles(joueur.id) : 0 };
  }

  // Où en sont ces joueurs (les amis d'un joueur, un profil) : dans un salon (avec son code), en ligne, absent
  // (page ouverte mais personne n'y a touché depuis 15 min, sur aucun de ses appareils), ou rien (hors ligne)
  statuts(ids: number[], maintenant = Date.now()): Record<number, StatutAmi> {
    this.oublier(maintenant);
    const res: Record<number, StatutAmi> = {};
    const voulus = new Set(ids);
    const actifs = new Map<number, number>();   // joueur -> dernière activité, tous appareils confondus
    for (const vu of this.vus.values()) {
      if (!vu.joueur || !voulus.has(vu.joueur.id)) continue;
      actifs.set(vu.joueur.id, Math.max(actifs.get(vu.joueur.id) ?? 0, vu.actif ?? vu.quand));
    }
    for (const [joueur, actif] of actifs) res[joueur] = { etat: maintenant - actif > ABSENT_APRES ? "absent" : "en_ligne" };
    for (const [code, s] of this.salons) {
      if (maintenant - s.maj > SALON_OUBLI) continue;
      // Dans un salon : sauf si sa page dit qu'il n'y touche plus depuis 15 min
      for (const j of s.joueurs) if (voulus.has(j.id) && res[j.id]?.etat !== "absent") res[j.id] = { etat: "en_partie", salon: code };
    }
    return res;
  }

  liste(maintenant = Date.now()): ListeEnLigne {
    const { joueurs, visiteurs } = this.en_ligne(maintenant);
    return {
      joueurs: [...joueurs.values()].sort((a, b) => a.pseudo.localeCompare(b.pseudo, "fr", { sensitivity: "base" })),
      visiteurs,
    };
  }
}
