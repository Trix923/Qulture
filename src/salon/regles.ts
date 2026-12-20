// Règles d'une partie (un « salon » : seul ou jusqu'à 10 joueurs), sans rien de propre à Cloudflare : ce fichier ne fait que
// transformer l'état du salon. Le Durable Object (objet.ts) le garde, reçoit les messages des joueurs et
// envoie à chacun sa vue de l'état. Tout est testé dans test/salon.test.ts.
//
// Déroulement :
//   attente  : les joueurs arrivent avec le code du salon ; le créateur (l'hôte) choisit les réglages et lance.
//   manche   : même image pour tous (départ après un compte à rebours) ; chacun peut trouver et marque selon
//              sa vitesse (3 vies par manche). La manche finit quand tous les joueurs connectés
//              ont trouvé ou perdu leurs vies, ou quand le temps est écoulé.
//   resultat : la réponse et les points de la manche, quelques secondes (l'hôte peut passer), puis la suivante.
//   fin      : classement après les 10 manches ; l'hôte peut relancer une partie avec les mêmes joueurs.
//
// Salon PUBLIC (bouton « Partie publique » de la page Jouer, joueurs au hasard) : pas d'hôte ni de réglages.
// La partie démarre toute seule DEPART_PUBLIC après l'arrivée du 2e joueur, avec une catégorie tirée au sort
// (réglages par défaut) ; à la fin, retour dans la salle d'attente après FIN_PUBLIC, et ça recommence. On peut
// entrer en cours de partie : on joue dès la manche suivante, avec 0 point.

import { CATEGORIES_PRESENTES, INDEX } from "../donnees";
import { lire_reglages, texte_filtres, tirer_oeuvre } from "../tirage";
import { indice_pour, verifier_reponse } from "../validation/catalogue";

// ---------- Règles d'une manche ----------
// Réglages de la partie, choisis par l'hôte (valeurs par défaut : 10 manches de 30 s, 3 vies)
export const NB_MANCHES = 10;        // œuvres à deviner
export const T_TOTAL = 30;           // durée d'une manche, en secondes
export const VIES = 3;               // mauvaises réponses permises par manche (0 = illimité)
export const CHOIX_MANCHES = [5, 10, 15, 20];
export const CHOIX_DUREES = [20, 30, 45];
export const CHOIX_VIES = [1, 3, 5, 0];
const GRACE = 2.5;                   // les 2,5 premières secondes ne font pas baisser les points

export interface Partie {
  manches: number;
  duree: number;
  vies: number;           // 0 = illimité
}

// Réglages de partie lus dans les filtres du salon ("manches=10&duree=30&vies=3"), valeurs permises seulement
export function lire_partie(params: URLSearchParams): Partie {
  const choix = (cle: string, permis: number[], defaut: number) => {
    const brut = params.get(cle);
    const n = brut === null || brut === "" ? NaN : Number(brut);
    return permis.includes(n) ? n : defaut;
  };
  return { manches: choix("manches", CHOIX_MANCHES, NB_MANCHES), duree: choix("duree", CHOIX_DUREES, T_TOTAL), vies: choix("vies", CHOIX_VIES, VIES) };
}

// Points d'une bonne réponse au temps t (en s) : 1000 jusqu'à 2,5 s, puis baisse linéaire jusqu'à 1 point à
// la fin de la manche (même formule que manche.js, qui anime le score)
export function points(t: number, duree = T_TOTAL): number {
  const avancement = Math.min(Math.max(0, t - GRACE) / (duree - GRACE), 1);
  return Math.max(1, Math.round(1000 - 999 * avancement));
}

// ---------- Salon ----------
export const MAX_JOUEURS = 10;
export const DELAI_DEPART = 3_000;           // compte à rebours avant chaque manche (le temps de charger l'image)
export const PAUSE_RESULTAT = 5_000;         // affichage de la réponse avant la manche suivante (5 s)
// Fin automatique d'une manche : une seconde de plus pour les réponses en route
const fin_manche = (duree: number) => DELAI_DEPART + duree * 1000 + 1_000;
export const INDICES_GRATUITS = 3;            // réponses "presque" / "à préciser" qui ne coûtent pas de vie, par manche
const MARGE_RESEAU = 1;                      // écart toléré (s) entre le temps du navigateur et celui du serveur
const ABANDON = 60 * 60_000;                 // salon vide depuis une heure : effacé
export const RETOUR = 10_000;                // un joueur déconnecté en pleine manche (page rechargée, réseau)
                                             // a 10 s pour revenir avant qu'on finisse la manche sans lui
export const LONGUEUR_PSEUDO = 20;
export const LONGUEUR_MESSAGE = 200;        // discussion de la salle d'attente : longueur d'un message
export const MESSAGES_GARDES = 50;
export const LONGUEUR_RATEE = 60;           // mauvaise réponse montrée aux autres : longueur au plus          // derniers messages gardés (montrés à ceux qui arrivent)
const MAX_INSCRITS = 32;
export const DEPART_PUBLIC = 20_000;         // salon public : départ 20 s après l'arrivée du 2e joueur
export const FIN_PUBLIC = 15_000;            // salon public : classement final montré 15 s, puis nouvelle attente                     // joueurs gardés en mémoire (ceux partis en cours de partie compris)

export type Phase = "attente" | "manche" | "resultat" | "fin";

// Badges connus (les autres sont ignorés)
export const BADGES = ["pionnier"];

export interface Joueur {
  jeton: string;          // secret du navigateur du joueur (jamais envoyé aux autres)
  id: string;             // identifiant public (liste des joueurs, hôte)
  pseudo: string;
  photo?: string | null;  // clé de sa photo de profil (/photo/CLE)
  badges?: string[];      // badges du compte ("pionnier"), montrés à côté du pseudo
  score: number;
  connecte: boolean;
  parti: number | null;   // heure de sa déconnexion
  arrive_manche?: number; // salon public : arrivé pendant cette manche (il joue à partir de la suivante)
  attend_fin?: boolean;   // salon privé : arrivé pendant une partie, il la regarde et joue la suivante
}

export interface Essai {
  trouve: boolean;
  temps: number | null;   // secondes mises pour trouver
  points: number;
  erreurs: number;
  ratees?: string[];      // ses mauvaises réponses (montrées aux autres joueurs)
  indices?: number;       // réponses "presque" / "à préciser" déjà accordées sans perdre de vie
}

export interface MancheSalon {
  id: number;             // œuvre à deviner
  debut: number;          // fin du compte à rebours : l'image commence à se dépixelliser (ms)
  essais: Record<string, Essai>;   // par identifiant public de joueur
}

// Un message de la discussion du salon. Pseudo et photo : ceux de l'auteur au moment du message.
export interface MessageChat {
  numero: number;         // croissant : la page n'ajoute que les messages qu'elle n'a pas encore
  joueur: string;         // identifiant public de l'auteur
  pseudo: string;
  photo: string | null;
  texte: string;
  quand: number;
}

export interface EtatSalon {
  version: string;        // version des données : un salon créé avec d'autres données repart de zéro
  code: string;
  phase: Phase;
  hote: string | null;    // identifiant public de l'hôte
  joueurs: Joueur[];
  filtres: string;        // réglages, au format d'une adresse ("type=film&niveau=connu&genres[]=3")
  manches: MancheSalon[];
  echeance: number | null;   // prochaine étape automatique (fin de manche, manche suivante)
  controle: number | null;   // revérifier si tout le monde a fini (après le départ d'un joueur)
  activite: number;       // dernière action d'un joueur
  notees: number;         // manches déjà comptées dans les statistiques des joueurs (voir objet.ts)
  partie_notee: boolean;  // partie déjà comptée
  chat?: MessageChat[];   // discussion du salon (absente des salons créés avant elle)
  partie?: Partie;        // réglages de la partie en cours, fixés au lancement
  admis?: string[] | null; // salon verrouillé : jetons des seuls joueurs qui peuvent (re)venir (null : ouvert)
  exclus?: string[];      // jetons des joueurs exclus par l'hôte (ne peuvent plus revenir)
  publique?: boolean;     // salon public : joueurs au hasard, sans hôte, départ automatique
}

export type Resultat<T = object> = ({ ok: true } & T) | { ok: false; erreur: string };

export function creer_salon(code: string, maintenant: number, publique = false): EtatSalon {
  return {
    version: INDEX.version, code, phase: "attente", hote: null, joueurs: [], filtres: `type=${CATEGORIES_PRESENTES[0]}&niveau=grand_public`,
    manches: [], echeance: null, controle: null, activite: maintenant, notees: 0, partie_notee: false,
    ...(publique ? { publique: true } : {}),
  };
}

const connectes = (etat: EtatSalon) => etat.joueurs.filter((j) => j.connecte).length;

// Salon public, dans la salle d'attente : compte à rebours lancé dès 2 joueurs, arrêté s'il en reste moins
function maj_depart_public(etat: EtatSalon, maintenant: number) {
  if (!etat.publique || etat.phase !== "attente") return;
  if (connectes(etat) >= 2) etat.echeance ??= maintenant + DEPART_PUBLIC;
  else etat.echeance = null;
}

// Salon public : la partie démarre, avec une catégorie tirée au sort et les réglages par défaut
function demarrer_public(etat: EtatSalon, maintenant: number) {
  revenir_attente(etat);
  const categorie = CATEGORIES_PRESENTES[Math.floor(Math.random() * CATEGORIES_PRESENTES.length)];
  etat.filtres = `type=${categorie}&niveau=grand_public&manches=${NB_MANCHES}&duree=${T_TOTAL}&vies=${VIES}`;
  etat.partie = lire_partie(new URLSearchParams(etat.filtres));
  if (!nouvelle_manche(etat, maintenant)) maj_depart_public(etat, maintenant);
  etat.activite = maintenant;
}

// Données changées depuis la création du salon (nouvelle version du site) : les œuvres n'ont plus les mêmes
// numéros, la partie en cours est abandonnée et tout le monde revient dans la salle d'attente.
export function mettre_a_jour(etat: EtatSalon) {
  if (etat.version === INDEX.version) return;
  etat.version = INDEX.version;
  revenir_attente(etat);
}

function revenir_attente(etat: EtatSalon) {
  etat.phase = "attente";
  etat.manches = [];
  etat.echeance = null;
  etat.controle = null;
  etat.notees = 0;
  etat.partie_notee = false;
  for (const j of etat.joueurs) {
    j.score = 0;
    delete j.arrive_manche;
    delete j.attend_fin;
  }
  etat.joueurs = etat.joueurs.filter((j) => j.connecte);
  choisir_hote(etat);
}

// Pseudo affichable : sans caractères de contrôle ni espaces en trop, 20 caractères au plus
export function nettoyer_pseudo(brut: string): string {
  return [...brut.replace(/[\p{C}]/gu, "").replace(/\s+/g, " ").trim()].slice(0, LONGUEUR_PSEUDO).join("").trim();
}

const nouvel_id = () => crypto.randomUUID().slice(0, 8);
const joueur_de = (etat: EtatSalon, jeton: string) => etat.joueurs.find((j) => j.jeton === jeton);
export const est_hote = (etat: EtatSalon, jeton: string) => joueur_de(etat, jeton)?.id === etat.hote && etat.hote !== null;

// L'hôte reste le même tant qu'il est connecté ; sinon, le joueur connecté arrivé le plus tôt
function choisir_hote(etat: EtatSalon) {
  if (etat.publique) {   // salon public : personne ne le dirige
    etat.hote = null;
    return;
  }
  const actuel = etat.joueurs.find((j) => j.id === etat.hote);
  if (actuel?.connecte) return;
  etat.hote = etat.joueurs.find((j) => j.connecte)?.id ?? null;
}

// Un joueur arrive (ou revient : même jeton, il retrouve son score)
export function arriver(etat: EtatSalon, jeton: string, pseudo_brut: string, maintenant: number,
  photo: string | null = null, badges: string[] = []): Resultat<{ joueur: Joueur }> {
  const pseudo = nettoyer_pseudo(pseudo_brut);
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(jeton)) return { ok: false, erreur: "jeton" };
  if (pseudo === "") return { ok: false, erreur: "pseudo" };
  if (etat.exclus?.includes(jeton)) return { ok: false, erreur: "exclu" };
  if (etat.admis && !etat.admis.includes(jeton)) return { ok: false, erreur: "verrouille" };
  let joueur = joueur_de(etat, jeton);
  if (!joueur) {
    // Les joueurs partis pendant l'attente ne gardent pas de place
    if (etat.phase === "attente") etat.joueurs = etat.joueurs.filter((j) => j.connecte);
    if (etat.joueurs.filter((j) => j.connecte).length >= MAX_JOUEURS || etat.joueurs.length >= MAX_INSCRITS) {
      return { ok: false, erreur: "plein" };
    }
    joueur = { jeton, id: nouvel_id(), pseudo: "", score: 0, connecte: true, parti: null };
    // Salon public en pleine manche : il la regarde, et joue à partir de la suivante.
    // Salon privé pendant une partie : il la regarde, et entre vraiment à l'écran de fin (récapitulatif)
    if (etat.publique && etat.phase === "manche") joueur.arrive_manche = etat.manches.length;
    if (!etat.publique && (etat.phase === "manche" || etat.phase === "resultat")) joueur.attend_fin = true;
    etat.joueurs.push(joueur);
  }
  joueur.connecte = true;
  joueur.parti = null;
  joueur.pseudo = pseudo_unique(etat, joueur, pseudo);
  joueur.photo = photo && /^[0-9a-f]{24}$/.test(photo) ? photo : null;
  joueur.badges = badges.filter((b) => BADGES.includes(b));
  etat.activite = maintenant;
  choisir_hote(etat);
  maj_depart_public(etat, maintenant);
  // Plus seul pendant que la réponse est affichée : la manche suivante repart toute seule
  if (etat.phase === "resultat" && etat.echeance === null && !seul(etat)) etat.echeance = maintenant + PAUSE_RESULTAT;
  return { ok: true, joueur };
}

// Deux joueurs ne peuvent pas avoir le même pseudo : "Léa", "Léa 2"...
function pseudo_unique(etat: EtatSalon, joueur: Joueur, pseudo: string): string {
  const pris = new Set(etat.joueurs.filter((j) => j !== joueur).map((j) => j.pseudo.toLowerCase()));
  if (!pris.has(pseudo.toLowerCase())) return pseudo;
  for (let n = 2; ; n++) {
    const essai = [...pseudo].slice(0, LONGUEUR_PSEUDO - String(n).length - 1).join("") + " " + n;
    if (!pris.has(essai.toLowerCase())) return essai;
  }
}

// Le joueur a fermé sa page ou perdu la connexion
export function partir(etat: EtatSalon, jeton: string, maintenant: number) {
  const joueur = joueur_de(etat, jeton);
  if (!joueur) return;
  joueur.connecte = false;
  joueur.parti = maintenant;
  if (etat.phase === "attente") etat.joueurs = etat.joueurs.filter((j) => j !== joueur);
  // Salon public vidé en pleine partie : elle s'arrête (le prochain arrivé attend dans la salle d'attente)
  if (etat.publique && etat.phase !== "attente" && connectes(etat) === 0) revenir_attente(etat);
  choisir_hote(etat);
  maj_depart_public(etat, maintenant);
  etat.activite = maintenant;
  // S'il ne revient pas, ceux qui restent ont peut-être tous fini la manche : on regarde dans 10 s
  if (etat.phase === "manche") etat.controle = maintenant + RETOUR;
}

// ---------- Pouvoirs de l'hôte ----------

// Exclut un joueur (dans la salle d'attente) : il quitte le salon et ne peut plus y revenir. Renvoie son jeton (pour couper sa connexion).
export function exclure(etat: EtatSalon, jeton: string, id: string, maintenant: number): Resultat<{ jeton: string }> {
  if (!est_hote(etat, jeton)) return { ok: false, erreur: "pas_hote" };
  if (etat.phase !== "attente") return { ok: false, erreur: "phase" };   // pas pendant une partie
  const cible = etat.joueurs.find((j) => j.id === id);
  if (!cible || cible.jeton === jeton) return { ok: false, erreur: "joueur" };
  etat.joueurs = etat.joueurs.filter((j) => j !== cible);
  (etat.exclus ??= []).push(cible.jeton);
  if (etat.admis) etat.admis = etat.admis.filter((a) => a !== cible.jeton);
  etat.activite = maintenant;
  return { ok: true, jeton: cible.jeton };
}

// Donne le rôle d'hôte à un autre joueur (connecté)
export function nommer_hote(etat: EtatSalon, jeton: string, id: string): Resultat {
  if (!est_hote(etat, jeton)) return { ok: false, erreur: "pas_hote" };
  if (etat.phase !== "attente") return { ok: false, erreur: "phase" };   // pas pendant une partie
  const cible = etat.joueurs.find((j) => j.id === id && j.connecte);
  if (!cible) return { ok: false, erreur: "joueur" };
  etat.hote = cible.id;
  return { ok: true };
}

// Verrouille le salon (seuls les joueurs déjà là peuvent revenir, par exemple après avoir rechargé la page)
// ou le rouvre
export function verrouiller(etat: EtatSalon, jeton: string, ferme: boolean): Resultat {
  if (!est_hote(etat, jeton)) return { ok: false, erreur: "pas_hote" };
  etat.admis = ferme ? etat.joueurs.map((j) => j.jeton) : null;
  return { ok: true };
}

// Salon verrouillé : l'hôte qui invite un ami lui ouvre la porte (son jeton rejoint ceux qui peuvent entrer)
export function admettre(etat: EtatSalon, jeton_hote: string, jeton: string): Resultat {
  if (!est_hote(etat, jeton_hote)) return { ok: false, erreur: "pas_hote" };
  if (etat.admis && !etat.admis.includes(jeton)) etat.admis.push(jeton);
  return { ok: true };
}

// L'hôte change les réglages pendant l'attente (vérifiés par lire_reglages)
export function changer_reglages(etat: EtatSalon, jeton: string, filtres: string): Resultat {
  if (!est_hote(etat, jeton)) return { ok: false, erreur: "pas_hote" };
  if (etat.phase !== "attente" && etat.phase !== "fin") return { ok: false, erreur: "phase" };
  if (filtres.length > 2000) return { ok: false, erreur: "reglages" };
  const params = new URLSearchParams(filtres);
  const r = lire_reglages(params);
  // On ne garde que des valeurs vérifiées
  const propres = new URLSearchParams({ type: r.categorie, niveau: r.niveau });
  if (params.get("annee_min")) propres.set("annee_min", String(r.annee_min));
  if (params.get("annee_max")) propres.set("annee_max", String(r.annee_max));
  for (const g of new Set(r.genres)) {
    if (INDEX.genres_par_categorie[r.categorie].includes(g)) propres.append("genres[]", String(g));
  }
  if (r.categorie === "film" && r.sorte !== "tous") propres.set("sorte", r.sorte);
  if (r.categorie === "jeu") {
    for (const p of INDEX.plateformes_toutes) if (r.plateformes & (1 << INDEX.plateformes_toutes.indexOf(p))) propres.append("plateformes[]", p);
  }
  const partie = lire_partie(params);
  propres.set("manches", String(partie.manches));
  propres.set("duree", String(partie.duree));
  propres.set("vies", String(partie.vies));
  etat.filtres = texte_filtres(propres);
  return { ok: true };
}

export function lancer(etat: EtatSalon, jeton: string, maintenant: number): Resultat {
  if (!est_hote(etat, jeton)) return { ok: false, erreur: "pas_hote" };
  if (etat.phase !== "attente" && etat.phase !== "fin") return { ok: false, erreur: "phase" };
  revenir_attente(etat);
  etat.partie = lire_partie(new URLSearchParams(etat.filtres));
  if (!nouvelle_manche(etat, maintenant)) return { ok: false, erreur: "aucune_oeuvre" };
  etat.activite = maintenant;
  return { ok: true };
}

// Tire l'œuvre de la manche suivante ; false s'il n'en reste plus pour ces réglages
function nouvelle_manche(etat: EtatSalon, maintenant: number): boolean {
  const id = tirer_oeuvre(lire_reglages(new URLSearchParams(etat.filtres)), etat.manches.map((m) => m.id));
  if (id === null) return false;
  etat.manches.push({ id, debut: maintenant + DELAI_DEPART, essais: {} });
  etat.phase = "manche";
  etat.echeance = maintenant + fin_manche(partie_de(etat).duree);
  return true;
}

// L'image de l'œuvre de la manche ne répond pas : une autre œuvre à la place (pas une de la partie, ni une
// dont l'image est déjà en panne), et la manche repart de zéro (compte à rebours compris). Seulement pendant
// le compte à rebours : une manche commencée n'est jamais changée. false s'il n'y a pas d'autre œuvre.
export function remplacer_oeuvre(etat: EtatSalon, en_panne: number[], maintenant: number): boolean {
  const manche = manche_actuelle(etat);
  if (etat.phase !== "manche" || !manche || maintenant >= manche.debut) return false;
  const id = tirer_oeuvre(lire_reglages(new URLSearchParams(etat.filtres)), [...etat.manches.map((m) => m.id), ...en_panne]);
  if (id === null) return false;
  manche.id = id;
  manche.debut = maintenant + DELAI_DEPART;
  etat.echeance = maintenant + fin_manche(partie_de(etat).duree);
  return true;
}

// Réglages de la partie en cours (un salon lancé avant les réglages de partie : valeurs par défaut)
export const partie_de = (etat: EtatSalon): Partie => etat.partie ?? { manches: NB_MANCHES, duree: T_TOTAL, vies: VIES };
const perdu = (essai: Essai | undefined, vies: number) => Boolean(essai && vies > 0 && essai.erreurs >= vies);

export const manche_actuelle = (etat: EtatSalon) => etat.manches.at(-1);

function essai_de(manche: MancheSalon, id: string): Essai {
  return (manche.essais[id] ??= { trouve: false, temps: null, points: 0, erreurs: 0 });
}

// Arrivé pendant la manche en cours d'un salon public, ou pendant la partie d'un salon privé : il regarde seulement
const spectateur = (etat: EtatSalon, j: Joueur) =>
  (j.arrive_manche !== undefined && j.arrive_manche === etat.manches.length)
  || (Boolean(j.attend_fin) && (etat.phase === "manche" || etat.phase === "resultat"));

// A-t-il joué la manche numero (1 = la première) ? Pour les statistiques : pas s'il ne faisait que regarder
export const a_participe = (j: Joueur, numero: number) => !j.attend_fin && j.arrive_manche !== numero;

const a_fini = (essai: Essai | undefined, vies: number) => Boolean(essai && (essai.trouve || perdu(essai, vies)));
// Tous les joueurs de la manche (connectés, ou partis depuis moins de 10 s) ont-ils trouvé ou perdu ?
function tous_ont_fini(etat: EtatSalon, maintenant: number): boolean {
  const manche = manche_actuelle(etat);
  const en_jeu = etat.joueurs.filter((j) => (j.connecte || (j.parti !== null && maintenant - j.parti < RETOUR))
    && !spectateur(etat, j));
  const { vies } = partie_de(etat);
  return Boolean(manche) && en_jeu.length > 0 && en_jeu.every((j) => a_fini(manche!.essais[j.id], vies));
}

export interface Verdict {
  bonne: boolean;
  points: number;
  temps: number | null;
  vies: number | null;    // vies restantes (null : illimitées)
  // Réponse refusée mais proche : "presque" (un peu trop de fautes) ou "preciser" (ambiguë). Elle ne coûte
  // pas de vie (au plus INDICES_GRATUITS fois par manche) et n'est pas montrée aux autres.
  indice?: "presque" | "preciser";
}

// Réponse d'un joueur. temps_navigateur : secondes écoulées selon son navigateur (gardées si elles sont
// proches de celles du serveur : le délai du réseau ne le pénalise pas ; jamais plus d'une seconde de mieux).
export function repondre(etat: EtatSalon, jeton: string, texte: string, temps_navigateur: number, maintenant: number): Resultat<{ verdict: Verdict }> {
  const joueur = joueur_de(etat, jeton);
  const manche = manche_actuelle(etat);
  const reponse = texte.trim();
  if (!joueur || !manche || etat.phase !== "manche") return { ok: false, erreur: "phase" };
  if (spectateur(etat, joueur)) return { ok: false, erreur: joueur.attend_fin ? "partie_suivante" : "manche_suivante" };
  if (maintenant < manche.debut - 500) return { ok: false, erreur: "pas_commence" };
  if (reponse === "" || reponse.length > 400) return { ok: false, erreur: "reponse" };
  const essai = essai_de(manche, joueur.id);
  const partie = partie_de(etat);
  if (a_fini(essai, partie.vies)) return { ok: false, erreur: "fini" };

  const serveur = Math.max(0, (maintenant - manche.debut) / 1000);
  const bonne = verifier_reponse(manche.id, reponse);
  if (bonne) {
    const proche = Number.isFinite(temps_navigateur) && Math.abs(temps_navigateur - serveur) <= MARGE_RESEAU;
    const temps = Math.min(partie.duree, Math.max(0, proche ? temps_navigateur : serveur - MARGE_RESEAU));
    essai.trouve = true;
    essai.temps = Math.round(temps * 10) / 10;
    essai.points = points(temps, partie.duree);
    joueur.score += essai.points;
  } else {
    const indice = (essai.indices ?? 0) < INDICES_GRATUITS ? indice_pour(manche.id, reponse) : "fausse";
    if (indice !== "fausse") {
      essai.indices = (essai.indices ?? 0) + 1;
      etat.activite = maintenant;
      return { ok: true, verdict: { bonne: false, points: 0, temps: null, vies: partie.vies > 0 ? partie.vies - essai.erreurs : null, indice } };
    }
    essai.erreurs++;
    const texte = Array.from(nettoyer_message(reponse)).slice(0, LONGUEUR_RATEE).join("");
    (essai.ratees ??= []).push(texte || "?");
  }
  etat.activite = maintenant;
  if (tous_ont_fini(etat, maintenant)) finir_manche(etat, maintenant);
  return { ok: true, verdict: { bonne, points: essai.points, temps: essai.temps, vies: partie.vies > 0 ? partie.vies - essai.erreurs : null } };
}

// Fin de manche : à plusieurs, la réponse reste affichée PAUSE_RESULTAT ; seul, on passe quand on veut
// (bouton "Manche suivante")
function finir_manche(etat: EtatSalon, maintenant: number) {
  etat.phase = "resultat";
  etat.controle = null;
  etat.echeance = seul(etat) && !etat.publique ? null : maintenant + PAUSE_RESULTAT;
}

function manche_suivante(etat: EtatSalon, maintenant: number) {
  if (etat.manches.length >= partie_de(etat).manches || !nouvelle_manche(etat, maintenant)) {
    etat.phase = "fin";
    // Salon public : le classement reste affiché un moment, puis retour dans la salle d'attente
    etat.echeance = etat.publique ? maintenant + FIN_PUBLIC : null;
  }
}

// Seul joueur connecté : c'est lui qui passe à la manche suivante (à plusieurs, chacun a le temps de lire la réponse)
export const seul = (etat: EtatSalon) => etat.joueurs.filter((j) => j.connecte).length <= 1;

export function passer(etat: EtatSalon, jeton: string, maintenant: number): Resultat {
  if (!est_hote(etat, jeton)) return { ok: false, erreur: "pas_hote" };
  if (!seul(etat)) return { ok: false, erreur: "pas_seul" };
  if (etat.phase !== "resultat") return { ok: false, erreur: "phase" };
  manche_suivante(etat, maintenant);
  return { ok: true };
}

// L'hôte ramène tout le monde dans la salle d'attente (après la fin, ou pour arrêter la partie)
export function retour_attente(etat: EtatSalon, jeton: string): Resultat {
  if (!est_hote(etat, jeton)) return { ok: false, erreur: "pas_hote" };
  revenir_attente(etat);
  return { ok: true };
}

// Étapes automatiques arrivées à échéance (appelé par l'alarme du Durable Object) ; renvoie true si l'état
// a changé
// ---------- Discussion (salle d'attente, et pendant la partie à plusieurs) ----------

// Texte d'un message : sans caractères de contrôle ni espaces en trop, 200 caractères au plus
export function nettoyer_message(brut: string): string {
  const propre = brut
    .replace(/[\u200B\u202A-\u202E\u2066-\u2069\uFEFF]/g, "")   // espaces invisibles, inversions du sens d'écriture
    .replace(/[\p{Cc}\u2028\u2029]/gu, " ").replace(/\s+/g, " ").trim();
  return Array.from(propre).slice(0, LONGUEUR_MESSAGE).join("").trim();
}

export function ecrire(etat: EtatSalon, jeton: string, brut: string, maintenant: number): Resultat<{ message: MessageChat }> {
  const joueur = joueur_de(etat, jeton);
  if (!joueur || !joueur.connecte) return { ok: false, erreur: "jeton" };
  const texte = nettoyer_message(brut);
  if (!texte) return { ok: false, erreur: "message_vide" };
  // Pendant une manche, pas de bonne réponse dans la discussion (on ne souffle pas aux autres)
  const manche = manche_actuelle(etat);
  if (etat.phase === "manche" && manche && verifier_reponse(manche.id, texte)) return { ok: false, erreur: "reponse_chat" };
  const chat = (etat.chat ??= []);
  const message: MessageChat = {
    numero: (chat.at(-1)?.numero ?? 0) + 1, joueur: joueur.id, pseudo: joueur.pseudo, photo: joueur.photo ?? null, texte, quand: maintenant,
  };
  chat.push(message);
  if (chat.length > MESSAGES_GARDES) chat.splice(0, chat.length - MESSAGES_GARDES);
  etat.activite = maintenant;
  return { ok: true, message };
}

export function avancer(etat: EtatSalon, maintenant: number): boolean {
  if (etat.controle !== null && maintenant >= etat.controle) {
    etat.controle = null;
    if (etat.phase === "manche" && tous_ont_fini(etat, maintenant)) finir_manche(etat, maintenant);
    return true;
  }
  if (etat.echeance === null || maintenant < etat.echeance) return false;
  if (etat.phase === "manche") finir_manche(etat, maintenant);
  else if (etat.phase === "resultat") manche_suivante(etat, maintenant);
  else if (etat.publique && etat.phase === "attente") {
    if (connectes(etat) >= 2) demarrer_public(etat, maintenant);
    else etat.echeance = null;
  } else if (etat.publique && etat.phase === "fin") {
    revenir_attente(etat);
    maj_depart_public(etat, maintenant);
  } else etat.echeance = null;
  return true;
}

// Le salon peut-il être effacé ? (plus personne depuis une heure)
export const abandonne = (etat: EtatSalon, maintenant: number) =>
  etat.joueurs.every((j) => !j.connecte) && maintenant - etat.activite >= ABANDON;

// Quand réveiller le salon : prochaine étape, sinon moment où il pourra être effacé
export const prochain_reveil = (etat: EtatSalon) =>
  Math.min(etat.controle ?? Infinity, etat.echeance ?? Infinity, etat.echeance === null && etat.controle === null ? etat.activite + ABANDON : Infinity);

// ---------- Ce que voit chaque joueur ----------

export interface JoueurVu {
  id: string;
  pseudo: string;
  photo: string | null;
  badges: string[];
  score: number;
  connecte: boolean;
  statut: "cherche" | "trouve" | "perdu" | null;   // pendant et après une manche
  points: number;                                  // points de la manche en cours
  temps: number | null;
  ratees: string[];                                // ses mauvaises réponses dans la manche en cours
}

export interface VueSalon {
  code: string;
  phase: Phase;
  toi: string | null;         // ton identifiant public
  hote: string | null;
  joueurs: JoueurVu[];        // classés par score (puis ordre d'arrivée)
  filtres: string;
  numero: number;             // numéro de la manche (0 avant la première)
  total: number;
  debut: number | null;       // début de la manche en cours (heure du serveur, ms)
  fin: number | null;         // fin automatique de l'étape en cours (heure du serveur, ms)
  vies: number | null;        // tes vies dans la manche en cours (null : illimitées)
  vies_max: number;           // vies par manche (0 : illimitées)
  duree: number;              // durée d'une manche (s)
  oeuvre: number | null;      // œuvre de la manche, seulement une fois la manche finie
  oeuvres: number[];          // œuvres déjà révélées (écran de fin)
  mes_temps: (number | null)[]; // pour chacune : ton temps si tu l'as trouvée, sinon null
  chat: MessageChat[];        // discussion du salon
  verrouille: boolean;        // personne de nouveau ne peut entrer
  publique: boolean;          // salon public (joueurs au hasard, départ automatique)
  spectateur: boolean;        // tu regardes : arrivé pendant cette manche (salon public) ou cette partie (salon privé)
  attend_fin: boolean;        // salon privé : tu es arrivé pendant la partie, tu joueras la suivante
}

export function vue(etat: EtatSalon, jeton: string | null): VueSalon {
  const manche = manche_actuelle(etat);
  // Pendant l'attente : les réglages choisis pour la prochaine partie ; ensuite, ceux de la partie lancée
  const partie = etat.phase === "attente" ? lire_partie(new URLSearchParams(etat.filtres)) : partie_de(etat);
  const moi = jeton ? joueur_de(etat, jeton) : undefined;
  const revelee = etat.phase === "resultat" || etat.phase === "fin";
  const joueurs = etat.joueurs
    .map((j, rang) => {
      const essai = manche?.essais[j.id];
      const statut: JoueurVu["statut"] = !manche || etat.phase === "attente" || spectateur(etat, j) ? null
        : essai?.trouve ? "trouve" : perdu(essai, partie.vies) ? "perdu" : "cherche";
      return { rang, vu: { id: j.id, pseudo: j.pseudo, photo: j.photo ?? null, badges: j.badges ?? [], score: j.score, connecte: j.connecte, statut,
        points: essai?.points ?? 0, temps: essai?.temps ?? null,
        ratees: etat.phase === "attente" ? [] : essai?.ratees ?? [] } };
    })
    // Pendant l'attente, les joueurs partis n'apparaissent plus ; ensuite, ils gardent leur place au classement
    .filter(({ vu }) => vu.connecte || etat.phase !== "attente")
    .sort((a, b) => b.vu.score - a.vu.score || a.rang - b.rang)
    .map(({ vu }) => vu);
  const essai = manche && moi ? manche.essais[moi.id] : undefined;
  return {
    code: etat.code,
    phase: etat.phase,
    toi: moi?.id ?? null,
    hote: etat.hote,
    joueurs,
    filtres: etat.filtres,
    numero: etat.phase === "attente" ? 0 : etat.manches.length,
    total: partie.manches,
    debut: etat.phase === "attente" ? null : manche?.debut ?? null,
    fin: etat.echeance,
    vies: partie.vies > 0 ? partie.vies - (essai?.erreurs ?? 0) : null,
    vies_max: partie.vies,
    duree: partie.duree,
    oeuvre: revelee && manche ? manche.id : null,
    oeuvres: etat.phase === "fin" ? etat.manches.map((m) => m.id) : [],
    mes_temps: etat.phase === "fin" ? etat.manches.map((m) => {
      const e = moi ? m.essais[moi.id] : undefined;
      return e?.trouve ? e.temps : null;
    }) : [],
    chat: etat.chat ?? [],
    verrouille: Boolean(etat.admis),
    publique: Boolean(etat.publique),
    spectateur: Boolean(moi && spectateur(etat, moi)),
    attend_fin: Boolean(moi?.attend_fin),
  };
}
