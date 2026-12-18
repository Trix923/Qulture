// Comptes des joueurs : inscription, connexion, sessions, comptes Google / Discord / Twitch liés, statistiques.
//
// Tout est gardé dans une base SQLite, celle du Durable Object des comptes (objet.ts). Ce fichier ne dépend
// pas de Cloudflare : il reçoit la base sous forme d'une fonction "sql" (les tests lui donnent une base SQLite
// de Node, voir test/comptes.test.ts).
//
// Sécurité :
//   - mots de passe : PBKDF2-SHA256, 100 000 itérations, sel aléatoire (jamais gardés en clair) ;
//   - sessions : jeton aléatoire de 32 octets dans un cookie ; la base ne garde que son empreinte SHA-256
//     (une fuite de la base ne permettrait pas d'usurper une session) ;
//   - 10 mauvais mots de passe pour une adresse en 15 minutes : connexion bloquée un moment ;
//   - réponses identiques pour "adresse inconnue" et "mauvais mot de passe".

export type Sql = (requete: string, ...valeurs: (string | number | null)[]) => Record<string, unknown>[];

export type Fournisseur = "google" | "discord" | "twitch";
export const FOURNISSEURS: Fournisseur[] = ["google", "discord", "twitch"];

export interface Joueur {
  id: number;
  pseudo: string;
}

export type Resultat<T = object> = ({ ok: true } & T) | { ok: false; erreur: string };

const ITERATIONS = 100_000;
export const DUREE_SESSION = 30 * 24 * 3600_000;   // 30 jours après la dernière visite
const FENETRE_ESSAIS = 15 * 60_000;
const MAX_ESSAIS = 10;
export const PSEUDO_MIN = 3;
export const PSEUDO_MAX = 20;
export const MDP_MIN = 8;

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS comptes (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     pseudo TEXT NOT NULL,
     pseudo_cle TEXT NOT NULL UNIQUE,
     email TEXT UNIQUE,
     mdp TEXT,
     cree INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS identites (
     fournisseur TEXT NOT NULL,
     sujet TEXT NOT NULL,
     compte INTEGER NOT NULL,
     PRIMARY KEY (fournisseur, sujet))`,
  `CREATE INDEX IF NOT EXISTS identites_compte ON identites (compte)`,
  `CREATE TABLE IF NOT EXISTS sessions (
     empreinte TEXT PRIMARY KEY,
     compte INTEGER NOT NULL,
     expire INTEGER NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS sessions_compte ON sessions (compte)`,
  `CREATE TABLE IF NOT EXISTS essais (
     cle TEXT PRIMARY KEY,
     nombre INTEGER NOT NULL,
     debut INTEGER NOT NULL)`,
  // Statistiques : une ligne par image jouée, une par partie terminée
  `CREATE TABLE IF NOT EXISTS manches (
     compte INTEGER NOT NULL,
     categorie TEXT NOT NULL,
     trouve INTEGER NOT NULL,
     temps REAL,
     points INTEGER NOT NULL,
     multi INTEGER NOT NULL,
     quand INTEGER NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS manches_compte ON manches (compte)`,
  `CREATE TABLE IF NOT EXISTS parties (
     compte INTEGER NOT NULL,
     score INTEGER NOT NULL,
     trouvees INTEGER NOT NULL,
     manches INTEGER NOT NULL,
     multi INTEGER NOT NULL,
     quand INTEGER NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS parties_compte ON parties (compte, quand)`,
];

// ---------- Outils ----------

const encodeur = new TextEncoder();
const hex = (octets: ArrayBuffer | Uint8Array) =>
  Array.from(octets instanceof Uint8Array ? octets : new Uint8Array(octets), (o) => o.toString(16).padStart(2, "0")).join("");
const depuis_hex = (texte: string) => Uint8Array.from(texte.match(/../g) ?? [], (o) => parseInt(o, 16));
export const aleatoire = (taille: number) => hex(crypto.getRandomValues(new Uint8Array(taille)));
export const empreinte = async (texte: string) => hex(await crypto.subtle.digest("SHA-256", encodeur.encode(texte)));

async function pbkdf2(mdp: string, sel: Uint8Array, iterations: number): Promise<string> {
  const cle = await crypto.subtle.importKey("raw", encodeur.encode(mdp), "PBKDF2", false, ["deriveBits"]);
  return hex(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: sel, iterations }, cle, 256));
}
async function hacher_mdp(mdp: string): Promise<string> {
  const sel = crypto.getRandomValues(new Uint8Array(16));
  return `pbkdf2$${ITERATIONS}$${hex(sel)}$${await pbkdf2(mdp, sel, ITERATIONS)}`;
}
async function verifier_mdp(mdp: string, stocke: string): Promise<boolean> {
  const [nom, iterations, sel, attendu] = stocke.split("$");
  if (nom !== "pbkdf2") return false;
  const obtenu = await pbkdf2(mdp, depuis_hex(sel), Number(iterations));
  // Comparaison en temps constant
  let difference = obtenu.length ^ attendu.length;
  for (let i = 0; i < Math.min(obtenu.length, attendu.length); i++) difference |= obtenu.charCodeAt(i) ^ attendu.charCodeAt(i);
  return difference === 0;
}
// Empreinte d'un mot de passe qui n'existe pas : vérifiée quand l'adresse est inconnue, pour que la réponse
// prenne autant de temps (on ne peut pas deviner quelles adresses ont un compte en chronométrant)
let leurre: Promise<string> | null = null;

// Pseudo : 3 à 20 lettres, chiffres, espaces, - _ . ; unique sans tenir compte des majuscules ni des accents
export function nettoyer_pseudo(brut: string): string {
  return brut.normalize("NFC").replace(/\s+/g, " ").trim();
}
export function pseudo_valide(pseudo: string): boolean {
  const n = [...pseudo].length;
  return n >= PSEUDO_MIN && n <= PSEUDO_MAX && /^[\p{L}\p{N}][\p{L}\p{N} _.-]*$/u.test(pseudo);
}
const cle_pseudo = (pseudo: string) => pseudo.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
export const nettoyer_email = (brut: string) => brut.trim().toLowerCase();
export const email_valide = (email: string) => email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);

// ---------- Comptes ----------

export class Comptes {
  constructor(private sql: Sql) {
    for (const requete of SCHEMA) sql(requete);
  }

  private un<T>(requete: string, ...valeurs: (string | number | null)[]): T | undefined {
    return this.sql(requete, ...valeurs)[0] as T | undefined;
  }

  private pseudo_libre(pseudo: string, sauf: number | null = null): boolean {
    const ligne = this.un<{ id: number }>("SELECT id FROM comptes WHERE pseudo_cle = ?", cle_pseudo(pseudo));
    return !ligne || ligne.id === sauf;
  }

  private verifier_pseudo(brut: string, sauf: number | null = null): Resultat<{ pseudo: string }> {
    const pseudo = nettoyer_pseudo(brut);
    if (!pseudo_valide(pseudo)) return { ok: false, erreur: "pseudo_invalide" };
    if (!this.pseudo_libre(pseudo, sauf)) return { ok: false, erreur: "pseudo_pris" };
    return { ok: true, pseudo };
  }

  private creer(pseudo: string, email: string | null, mdp: string | null, maintenant: number): number {
    this.sql("INSERT INTO comptes (pseudo, pseudo_cle, email, mdp, cree) VALUES (?, ?, ?, ?, ?)",
      pseudo, cle_pseudo(pseudo), email, mdp, maintenant);
    return this.un<{ id: number }>("SELECT last_insert_rowid() AS id")!.id;
  }

  joueur(id: number): Joueur | null {
    const ligne = this.un<Joueur>("SELECT id, pseudo FROM comptes WHERE id = ?", id);
    return ligne ? { id: ligne.id, pseudo: ligne.pseudo } : null;
  }

  // Inscription avec une adresse et un mot de passe
  async inscrire(email_brut: string, pseudo_brut: string, mdp: string, maintenant = Date.now()): Promise<Resultat<{ joueur: Joueur }>> {
    const email = nettoyer_email(email_brut);
    if (!email_valide(email)) return { ok: false, erreur: "email_invalide" };
    if (mdp.length < MDP_MIN || mdp.length > 200) return { ok: false, erreur: "mdp_court" };
    if (!pseudo_valide(nettoyer_pseudo(pseudo_brut))) return { ok: false, erreur: "pseudo_invalide" };
    // Le calcul de l'empreinte attend : on le fait AVANT les vérifications et l'écriture, qui s'enchaînent
    // ensuite sans attente (deux inscriptions simultanées ne peuvent pas prendre la même adresse)
    const hache = await hacher_mdp(mdp);
    const p = this.verifier_pseudo(pseudo_brut);
    if (!p.ok) return p;
    if (this.un("SELECT id FROM comptes WHERE email = ?", email)) return { ok: false, erreur: "email_pris" };
    const id = this.creer(p.pseudo, email, hache, maintenant);
    return { ok: true, joueur: { id, pseudo: p.pseudo } };
  }

  // Connexion avec une adresse et un mot de passe
  async connecter(email_brut: string, mdp: string, maintenant = Date.now()): Promise<Resultat<{ joueur: Joueur }>> {
    const email = nettoyer_email(email_brut);
    const cle = "email:" + email;
    const essais = this.un<{ nombre: number; debut: number }>("SELECT nombre, debut FROM essais WHERE cle = ?", cle);
    const en_cours = essais && maintenant - essais.debut < FENETRE_ESSAIS;
    if (en_cours && essais.nombre >= MAX_ESSAIS) return { ok: false, erreur: "trop_essais" };

    const compte = this.un<{ id: number; pseudo: string; mdp: string | null }>("SELECT id, pseudo, mdp FROM comptes WHERE email = ?", email);
    leurre ??= hacher_mdp("leurre-" + aleatoire(8));
    const bon = await verifier_mdp(mdp, compte?.mdp ?? await leurre);
    if (!compte || !compte.mdp || !bon) {
      if (en_cours) this.sql("UPDATE essais SET nombre = nombre + 1 WHERE cle = ?", cle);
      else this.sql("INSERT OR REPLACE INTO essais (cle, nombre, debut) VALUES (?, 1, ?)", cle, maintenant);
      return { ok: false, erreur: "identifiants" };
    }
    this.sql("DELETE FROM essais WHERE cle = ?", cle);
    return { ok: true, joueur: { id: compte.id, pseudo: compte.pseudo } };
  }

  // Compte lié à un compte Google / Discord / Twitch (null : personne ne l'a encore utilisé)
  par_identite(fournisseur: Fournisseur, sujet: string): Joueur | null {
    const ligne = this.un<{ compte: number }>("SELECT compte FROM identites WHERE fournisseur = ? AND sujet = ?", fournisseur, sujet);
    return ligne ? this.joueur(ligne.compte) : null;
  }

  // Première connexion avec Google / Discord / Twitch : création du compte avec le pseudo choisi
  inscrire_identite(fournisseur: Fournisseur, sujet: string, pseudo_brut: string, maintenant = Date.now()): Resultat<{ joueur: Joueur }> {
    if (this.par_identite(fournisseur, sujet)) return { ok: false, erreur: "deja_inscrit" };
    const p = this.verifier_pseudo(pseudo_brut);
    if (!p.ok) return p;
    const id = this.creer(p.pseudo, null, null, maintenant);
    this.sql("INSERT INTO identites (fournisseur, sujet, compte) VALUES (?, ?, ?)", fournisseur, sujet, id);
    return { ok: true, joueur: { id, pseudo: p.pseudo } };
  }

  // Ajoute une façon de se connecter à un compte existant (page Mon compte)
  lier(compte: number, fournisseur: Fournisseur, sujet: string): Resultat {
    const deja = this.par_identite(fournisseur, sujet);
    if (deja) return deja.id === compte ? { ok: true } : { ok: false, erreur: "identite_prise" };
    this.sql("DELETE FROM identites WHERE compte = ? AND fournisseur = ?", compte, fournisseur);
    this.sql("INSERT INTO identites (fournisseur, sujet, compte) VALUES (?, ?, ?)", fournisseur, sujet, compte);
    return { ok: true };
  }

  // Retire une façon de se connecter, s'il en reste une autre
  delier(compte: number, fournisseur: Fournisseur): Resultat {
    const infos = this.infos(compte);
    if (!infos) return { ok: false, erreur: "compte" };
    const restantes = infos.fournisseurs.filter((f) => f !== fournisseur).length + (infos.email && infos.a_mdp ? 1 : 0);
    if (restantes === 0) return { ok: false, erreur: "derniere_connexion" };
    this.sql("DELETE FROM identites WHERE compte = ? AND fournisseur = ?", compte, fournisseur);
    return { ok: true };
  }

  infos(compte: number): { pseudo: string; email: string | null; a_mdp: boolean; fournisseurs: Fournisseur[] } | null {
    const ligne = this.un<{ pseudo: string; email: string | null; mdp: string | null }>("SELECT pseudo, email, mdp FROM comptes WHERE id = ?", compte);
    if (!ligne) return null;
    const fournisseurs = this.sql("SELECT fournisseur FROM identites WHERE compte = ? ORDER BY fournisseur", compte)
      .map((l) => l.fournisseur as Fournisseur);
    return { pseudo: ligne.pseudo, email: ligne.email, a_mdp: ligne.mdp !== null, fournisseurs };
  }

  changer_pseudo(compte: number, pseudo_brut: string): Resultat<{ pseudo: string }> {
    const p = this.verifier_pseudo(pseudo_brut, compte);
    if (!p.ok) return p;
    this.sql("UPDATE comptes SET pseudo = ?, pseudo_cle = ? WHERE id = ?", p.pseudo, cle_pseudo(p.pseudo), compte);
    return p;
  }

  // Nouveau mot de passe (l'ancien est demandé s'il y en a un) ; un compte créé avec Google / Discord /
  // Twitch peut ainsi ajouter une adresse et un mot de passe
  async changer_mdp(compte: number, ancien: string | null, nouveau: string, email_brut: string | null): Promise<Resultat> {
    const ligne = this.un<{ email: string | null; mdp: string | null }>("SELECT email, mdp FROM comptes WHERE id = ?", compte);
    if (!ligne) return { ok: false, erreur: "compte" };
    if (ligne.mdp && !(await verifier_mdp(ancien ?? "", ligne.mdp))) return { ok: false, erreur: "ancien_mdp" };
    if (nouveau.length < MDP_MIN || nouveau.length > 200) return { ok: false, erreur: "mdp_court" };
    const hache = await hacher_mdp(nouveau);   // avant les vérifications (voir inscrire)
    let email = ligne.email;
    if (!email) {
      email = nettoyer_email(email_brut ?? "");
      if (!email_valide(email)) return { ok: false, erreur: "email_invalide" };
      if (this.un("SELECT id FROM comptes WHERE email = ?", email)) return { ok: false, erreur: "email_pris" };
    }
    this.sql("UPDATE comptes SET email = ?, mdp = ? WHERE id = ?", email, hache, compte);
    // Les autres appareils sont déconnectés (la session de ce navigateur est recréée par l'appelant)
    this.sql("DELETE FROM sessions WHERE compte = ?", compte);
    return { ok: true };
  }

  // Suppression du compte et de tout ce qui le concerne
  supprimer(compte: number) {
    for (const table of ["identites", "sessions", "manches", "parties"]) this.sql(`DELETE FROM ${table} WHERE compte = ?`, compte);
    this.sql("DELETE FROM comptes WHERE id = ?", compte);
  }

  // ---------- Sessions ----------

  async ouvrir_session(compte: number, maintenant = Date.now()): Promise<string> {
    const jeton = aleatoire(32);
    this.sql("INSERT INTO sessions (empreinte, compte, expire) VALUES (?, ?, ?)", await empreinte(jeton), compte, maintenant + DUREE_SESSION);
    // Ménage des sessions expirées, de temps en temps
    if (Math.random() < 0.05) this.sql("DELETE FROM sessions WHERE expire < ?", maintenant);
    return jeton;
  }

  // Joueur de cette session ; une session utilisée est prolongée (30 jours après la dernière visite,
  // au plus une écriture par jour)
  async session(jeton: string, maintenant = Date.now()): Promise<Joueur | null> {
    if (!/^[0-9a-f]{64}$/.test(jeton)) return null;
    const cle = await empreinte(jeton);
    const ligne = this.un<{ compte: number; expire: number }>("SELECT compte, expire FROM sessions WHERE empreinte = ?", cle);
    if (!ligne || ligne.expire < maintenant) return null;
    if (ligne.expire < maintenant + DUREE_SESSION - 24 * 3600_000) {
      this.sql("UPDATE sessions SET expire = ? WHERE empreinte = ?", maintenant + DUREE_SESSION, cle);
    }
    return this.joueur(ligne.compte);
  }

  async fermer_session(jeton: string) {
    this.sql("DELETE FROM sessions WHERE empreinte = ?", await empreinte(jeton));
  }

  // ---------- Statistiques ----------

  enregistrer_manche(compte: number, categorie: string, trouve: boolean, temps: number | null, points: number, multi: boolean, maintenant = Date.now()) {
    this.sql("INSERT INTO manches (compte, categorie, trouve, temps, points, multi, quand) VALUES (?, ?, ?, ?, ?, ?, ?)",
      compte, categorie, trouve ? 1 : 0, temps, points, multi ? 1 : 0, maintenant);
  }

  enregistrer_partie(compte: number, score: number, trouvees: number, manches: number, multi: boolean, maintenant = Date.now()) {
    this.sql("INSERT INTO parties (compte, score, trouvees, manches, multi, quand) VALUES (?, ?, ?, ?, ?, ?)",
      compte, score, trouvees, manches, multi ? 1 : 0, maintenant);
  }

  stats(compte: number): Stats {
    const total = this.un<{ manches: number; trouvees: number | null; temps: number | null }>(
      "SELECT COUNT(*) AS manches, SUM(trouve) AS trouvees, SUM(CASE WHEN trouve = 1 THEN temps END) AS temps FROM manches WHERE compte = ?", compte)!;
    const parties = this.un<{ parties: number; meilleur: number | null }>(
      "SELECT COUNT(*) AS parties, MAX(score) AS meilleur FROM parties WHERE compte = ?", compte)!;
    const categories: Stats["categories"] = {};
    for (const l of this.sql("SELECT categorie, COUNT(*) AS manches, SUM(trouve) AS trouvees FROM manches WHERE compte = ? GROUP BY categorie", compte)) {
      categories[String(l.categorie)] = { manches: Number(l.manches), trouvees: Number(l.trouvees ?? 0) };
    }
    const historique = this.sql("SELECT score, trouvees, manches, multi, quand FROM parties WHERE compte = ? ORDER BY quand DESC LIMIT 10", compte)
      .map((l) => ({ score: Number(l.score), trouvees: Number(l.trouvees), manches: Number(l.manches), multi: l.multi === 1, quand: Number(l.quand) }));
    return {
      parties: parties.parties,
      meilleur: parties.meilleur ?? 0,
      manches: total.manches,
      trouvees: total.trouvees ?? 0,
      temps_moyen: total.trouvees ? (total.temps ?? 0) / total.trouvees : null,
      categories,
      historique,
    };
  }

  effacer_stats(compte: number) {
    this.sql("DELETE FROM manches WHERE compte = ?", compte);
    this.sql("DELETE FROM parties WHERE compte = ?", compte);
  }
}

export interface Stats {
  parties: number;
  meilleur: number;
  manches: number;
  trouvees: number;
  temps_moyen: number | null;
  categories: Record<string, { manches: number; trouvees: number }>;
  historique: { score: number; trouvees: number; manches: number; multi: boolean; quand: number }[];
}
