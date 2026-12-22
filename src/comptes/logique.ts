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

export type Valeur = string | number | null | Uint8Array;
export type Sql = (requete: string, ...valeurs: Valeur[]) => Record<string, unknown>[];

export type Fournisseur = "google" | "discord" | "twitch" | "x";
export const FOURNISSEURS: Fournisseur[] = ["google", "discord", "twitch", "x"];

export interface Joueur {
  id: number;
  pseudo: string;
  photo: string | null;   // clé de la photo de profil (/photo/CLE), changée à chaque nouvelle photo
}

export type Resultat<T = object> = ({ ok: true } & T) | { ok: false; erreur: string };

const ITERATIONS = 100_000;
export const DUREE_SESSION = 30 * 24 * 3600_000;   // 30 jours après la dernière visite
const FENETRE_ESSAIS = 15 * 60_000;
const MAX_ESSAIS = 10;
export const PSEUDO_MIN = 3;
export const PSEUDO_MAX = 20;
export const MDP_MIN = 8;
export const PARTIES_PAR_PAGE = 10;   // dernières parties du profil : 10 à la fois
export const DEROULES_GARDES = 200;   // déroulé (œuvres, temps) gardé pour les 200 dernières parties d'un joueur
export const PHOTO_MAX = 512 * 1024;   // octets (la page réduit la photo à 256 x 256 avant l'envoi)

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
  // Photos de profil (une par compte au plus)
  `CREATE TABLE IF NOT EXISTS photos (
     cle TEXT PRIMARY KEY,
     compte INTEGER NOT NULL,
     type TEXT NOT NULL,
     image BLOB NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS photos_compte ON photos (compte)`,
  // Mot de passe oublié : liens envoyés par e-mail (seule l'empreinte du jeton est gardée), valables 1 heure
  // Opérations faites une seule fois sur la base (ex. : déconnecter tout le monde)
  `CREATE TABLE IF NOT EXISTS operations (nom TEXT PRIMARY KEY, quand INTEGER NOT NULL)`,
  // Codes de confirmation envoyés par e-mail (inscription, nouveau mot de passe, nouvelle adresse) : seule
  // l'empreinte du code est gardée, avec ce qu'il confirme (donnees, en JSON)
  `CREATE TABLE IF NOT EXISTS codes (
     cle TEXT PRIMARY KEY,
     empreinte TEXT NOT NULL,
     donnees TEXT NOT NULL,
     expire INTEGER NOT NULL,
     essais INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS reinitialisations (
     empreinte TEXT PRIMARY KEY,
     compte INTEGER NOT NULL,
     expire INTEGER NOT NULL)`,
];

// Colonnes ajoutées après la création des premières tables (ajoutées aux bases existantes au démarrage)
const COLONNES: [string, string, string][] = [
  ["comptes", "photo", "TEXT"],              // clé de la photo de profil
  ["identites", "photo_url", "TEXT"],        // photo du compte Google / Discord / Twitch (dernière connexion)
  ["comptes", "bienvenue", "INTEGER"],       // 1 : l'e-mail de bienvenue est parti
  ["parties", "deroule", "TEXT"],            // déroulé de la partie (JSON, voir Deroule) ; absent pour les anciennes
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

// Pionniers : les comptes créés pendant la bêta du site (avant cette date) ont un badge sur leur profil
export const FIN_BETA = Date.UTC(2027, 0, 1);
export const DUREE_REINITIALISATION = 3600_000;   // un lien "mot de passe oublié" vaut 1 heure
export const DUREE_CODE = 15 * 60_000;            // un code de confirmation vaut 15 minutes
export const ESSAIS_CODE = 5;                     // au plus 5 essais par code   // 1er janvier 2027, 00 h UTC
export const pionnier = (cree: number) => cree < FIN_BETA;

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

// Type d'une image d'après ses premiers octets (pas d'après ce qu'annonce le navigateur) : PNG, JPEG ou WebP
export function type_image(o: Uint8Array): string | null {
  if (o.length >= 8 && o[0] === 0x89 && o[1] === 0x50 && o[2] === 0x4e && o[3] === 0x47 && o[4] === 0x0d && o[5] === 0x0a) return "image/png";
  if (o.length >= 3 && o[0] === 0xff && o[1] === 0xd8 && o[2] === 0xff) return "image/jpeg";
  const ascii = (debut: number, fin: number) => String.fromCharCode(...o.subarray(debut, fin));
  if (o.length >= 12 && ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return "image/webp";
  return null;
}

// ---------- Comptes ----------

export class Comptes {
  constructor(private sql: Sql) {
    for (const requete of SCHEMA) sql(requete);
    for (const [table, colonne, type] of COLONNES) {
      try {
        sql(`ALTER TABLE ${table} ADD COLUMN ${colonne} ${type}`);
      } catch {
        // colonne déjà ajoutée
      }
    }
  }

  // Une seule fois (le nom est retenu dans la base) : tout le monde est déconnecté. Appelé par objet.ts quand
  // les e-mails sont configurés : à la reconnexion, ceux qui ont une adresse reçoivent l'e-mail de bienvenue.
  deconnecter_tout_le_monde_une_fois(nom: string) {
    this.une_fois(nom, () => this.sql("DELETE FROM sessions"));
  }

  private une_fois(nom: string, faire: () => void) {
    if (this.un("SELECT nom FROM operations WHERE nom = ?", nom)) return;
    faire();
    this.sql("INSERT INTO operations (nom, quand) VALUES (?, ?)", nom, Date.now());
  }

  // E-mail de bienvenue pas encore envoyé à ce compte (et il a une adresse) : son adresse et son pseudo, et
  // il est noté comme envoyé (une seule fois, même si deux connexions arrivent en même temps)
  bienvenue_a_envoyer(compte: number): { email: string; pseudo: string } | null {
    const ligne = this.un<{ email: string | null; pseudo: string; bienvenue: number | null }>(
      "SELECT email, pseudo, bienvenue FROM comptes WHERE id = ?", compte);
    if (!ligne || !ligne.email || ligne.bienvenue) return null;
    this.sql("UPDATE comptes SET bienvenue = 1 WHERE id = ?", compte);
    return { email: ligne.email, pseudo: ligne.pseudo };
  }

  private un<T>(requete: string, ...valeurs: Valeur[]): T | undefined {
    return this.sql(requete, ...valeurs)[0] as T | undefined;
  }

  private pseudo_libre(pseudo: string, sauf: number | null = null): boolean {
    const ligne = this.un<{ id: number }>("SELECT id FROM comptes WHERE pseudo_cle = ?", cle_pseudo(pseudo));
    return !ligne || ligne.id === sauf;
  }

  // Pseudo disponible ? (vérification pendant la saisie) ; sauf : le compte connecté (son propre pseudo est libre)
  etat_pseudo(brut: string, sauf: number | null = null): "libre" | "pris" | "invalide" {
    const r = this.verifier_pseudo(brut, sauf);
    return r.ok ? "libre" : r.erreur === "pseudo_pris" ? "pris" : "invalide";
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
    const ligne = this.un<Joueur>("SELECT id, pseudo, photo FROM comptes WHERE id = ?", id);
    return ligne ? { id: ligne.id, pseudo: ligne.pseudo, photo: ligne.photo ?? null } : null;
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
    return { ok: true, joueur: { id, pseudo: p.pseudo, photo: null } };
  }

  // ---------- Codes de confirmation (par e-mail) ----------
  // Un code de 6 chiffres pour une action en attente (cle : "inscription:adresse", "mdp:12", "email:12").
  // Un nouveau code remplace le précédent. Renvoie le code (à envoyer par e-mail).
  private async creer_code(cle: string, donnees: unknown, maintenant: number): Promise<string> {
    const n = crypto.getRandomValues(new Uint32Array(1))[0] % 1_000_000;
    const code = String(n).padStart(6, "0");
    this.sql("DELETE FROM codes WHERE expire < ?", maintenant);
    this.sql("INSERT OR REPLACE INTO codes (cle, empreinte, donnees, expire, essais) VALUES (?, ?, ?, ?, 0)",
      cle, await empreinte(cle + ":" + code), JSON.stringify(donnees), maintenant + DUREE_CODE);
    return code;
  }

  // Nouveau code pour la même action (bouton "Renvoyer le code") : null si plus rien n'est en attente
  // (renvoie aussi l'adresse et le pseudo à qui l'envoyer)
  async renvoyer_code(cle: string, maintenant = Date.now()): Promise<{ code: string; email: string; pseudo: string } | null> {
    const ligne = this.un<{ donnees: string }>("SELECT donnees FROM codes WHERE cle = ? AND expire >= ?", cle, maintenant);
    if (!ligne) return null;
    const donnees = JSON.parse(ligne.donnees) as { email: string; pseudo?: string };
    const compte = /^(mdp|email):(\d+)$/.exec(cle);
    const pseudo = donnees.pseudo ?? (compte ? this.un<{ pseudo: string }>("SELECT pseudo FROM comptes WHERE id = ?", Number(compte[2]))?.pseudo : "") ?? "";
    return { code: await this.creer_code(cle, donnees, maintenant), email: donnees.email, pseudo };
  }

  // Vérifie un code : bon -> l'action en attente (et le code est usé) ; faux -> un essai de moins
  private async verifier_code<T>(cle: string, brut: string, maintenant: number): Promise<Resultat<{ donnees: T }>> {
    const code = brut.replace(/\D/g, "");
    const ligne = this.un<{ empreinte: string; donnees: string; essais: number }>(
      "SELECT empreinte, donnees, essais FROM codes WHERE cle = ? AND expire >= ?", cle, maintenant);
    if (!ligne) return { ok: false, erreur: "code_expire" };
    if (ligne.essais >= ESSAIS_CODE) {
      this.sql("DELETE FROM codes WHERE cle = ?", cle);
      return { ok: false, erreur: "code_trop_essais" };
    }
    if (code.length !== 6 || (await empreinte(cle + ":" + code)) !== ligne.empreinte) {
      this.sql("UPDATE codes SET essais = essais + 1 WHERE cle = ?", cle);
      return { ok: false, erreur: "code_faux" };
    }
    this.sql("DELETE FROM codes WHERE cle = ?", cle);
    return { ok: true, donnees: JSON.parse(ligne.donnees) as T };
  }

  annuler_code(cle: string) {
    this.sql("DELETE FROM codes WHERE cle = ?", cle);
  }

  // Action en attente d'un code pour ce compte ? ("mdp" ou "email" : la page Mon compte affiche le champ du code)
  code_en_attente(cle: string, maintenant = Date.now()): boolean {
    return Boolean(this.un("SELECT cle FROM codes WHERE cle = ? AND expire >= ?", cle, maintenant));
  }

  // Inscription en deux temps : 1. les champs sont vérifiés et un code est créé (le compte n'existe pas encore)
  async preparer_inscription(email_brut: string, pseudo_brut: string, mdp: string, maintenant = Date.now()):
    Promise<Resultat<{ email: string; pseudo: string; code: string }>> {
    const email = nettoyer_email(email_brut);
    if (!email_valide(email)) return { ok: false, erreur: "email_invalide" };
    if (mdp.length < MDP_MIN || mdp.length > 200) return { ok: false, erreur: "mdp_court" };
    const p = this.verifier_pseudo(pseudo_brut);
    if (!p.ok) return p;
    if (this.un("SELECT id FROM comptes WHERE email = ?", email)) return { ok: false, erreur: "email_pris" };
    const hache = await hacher_mdp(mdp);
    const code = await this.creer_code("inscription:" + email, { email, pseudo: p.pseudo, hache }, maintenant);
    return { ok: true, email, pseudo: p.pseudo, code };
  }

  // 2. Le bon code : le compte est créé (pseudo et adresse vérifiés à nouveau : ils ont pu être pris entre-temps)
  async confirmer_inscription(email_brut: string, code: string, maintenant = Date.now()): Promise<Resultat<{ joueur: Joueur }>> {
    const email = nettoyer_email(email_brut);
    const r = await this.verifier_code<{ email: string; pseudo: string; hache: string }>("inscription:" + email, code, maintenant);
    if (!r.ok) return r;
    const p = this.verifier_pseudo(r.donnees.pseudo);
    if (!p.ok) return p;
    if (this.un("SELECT id FROM comptes WHERE email = ?", email)) return { ok: false, erreur: "email_pris" };
    const id = this.creer(p.pseudo, email, r.donnees.hache, maintenant);
    return { ok: true, joueur: { id, pseudo: p.pseudo, photo: null } };
  }

  // Nouveau mot de passe en deux temps : 1. vérifications (comme changer_mdp) et code envoyé à l'adresse du
  // compte (ou à l'adresse ajoutée, pour un compte Google / Discord / Twitch qui n'en avait pas)
  async preparer_mdp(compte: number, ancien: string | null, nouveau: string, email_brut: string | null, maintenant = Date.now()):
    Promise<Resultat<{ email: string; pseudo: string; code: string }>> {
    const ligne = this.un<{ email: string | null; mdp: string | null; pseudo: string }>("SELECT email, mdp, pseudo FROM comptes WHERE id = ?", compte);
    if (!ligne) return { ok: false, erreur: "compte" };
    if (ligne.mdp && !(await verifier_mdp(ancien ?? "", ligne.mdp))) return { ok: false, erreur: "ancien_mdp" };
    if (nouveau.length < MDP_MIN || nouveau.length > 200) return { ok: false, erreur: "mdp_court" };
    let email = ligne.email;
    if (!email) {
      email = nettoyer_email(email_brut ?? "");
      if (!email_valide(email)) return { ok: false, erreur: "email_invalide" };
      if (this.un("SELECT id FROM comptes WHERE email = ?", email)) return { ok: false, erreur: "email_pris" };
    }
    const hache = await hacher_mdp(nouveau);
    const code = await this.creer_code("mdp:" + compte, { email, hache, nouvelle_adresse: !ligne.email }, maintenant);
    return { ok: true, email, pseudo: ligne.pseudo, code };
  }

  // 2. Le bon code : le mot de passe change, les autres appareils sont déconnectés
  async confirmer_mdp(compte: number, code: string, maintenant = Date.now()): Promise<Resultat<{ email: string }>> {
    const r = await this.verifier_code<{ email: string; hache: string; nouvelle_adresse: boolean }>("mdp:" + compte, code, maintenant);
    if (!r.ok) return r;
    if (r.donnees.nouvelle_adresse && this.un("SELECT id FROM comptes WHERE email = ? AND id != ?", r.donnees.email, compte)) {
      return { ok: false, erreur: "email_pris" };
    }
    const actuelle = this.un<{ email: string | null }>("SELECT email FROM comptes WHERE id = ?", compte);
    this.sql("UPDATE comptes SET email = ?, mdp = ? WHERE id = ?", actuelle?.email ?? r.donnees.email, r.donnees.hache, compte);
    this.sql("DELETE FROM sessions WHERE compte = ?", compte);
    return { ok: true, email: actuelle?.email ?? r.donnees.email };
  }

  // Nouvelle adresse en deux temps : 1. vérifications (comme changer_email) et code envoyé à la NOUVELLE adresse
  // (il prouve qu'elle est bien au joueur)
  async preparer_email(compte: number, mdp: string, email_brut: string, maintenant = Date.now()):
    Promise<Resultat<{ email: string; pseudo: string; code: string }>> {
    const ligne = this.un<{ email: string | null; mdp: string | null; pseudo: string }>("SELECT email, mdp, pseudo FROM comptes WHERE id = ?", compte);
    if (!ligne) return { ok: false, erreur: "compte" };
    if (!ligne.mdp) return { ok: false, erreur: "sans_mdp" };
    if (!(await verifier_mdp(mdp, ligne.mdp))) return { ok: false, erreur: "ancien_mdp" };
    const email = nettoyer_email(email_brut);
    if (!email_valide(email)) return { ok: false, erreur: "email_invalide" };
    if (email === ligne.email) return { ok: false, erreur: "email_identique" };
    if (this.un("SELECT id FROM comptes WHERE email = ?", email)) return { ok: false, erreur: "email_pris" };
    const code = await this.creer_code("email:" + compte, { email }, maintenant);
    return { ok: true, email, pseudo: ligne.pseudo, code };
  }

  // 2. Le bon code : l'adresse change (renvoie l'ancienne, pour la prévenir)
  async confirmer_email(compte: number, code: string, maintenant = Date.now()): Promise<Resultat<{ email: string; ancienne: string | null }>> {
    const r = await this.verifier_code<{ email: string }>("email:" + compte, code, maintenant);
    if (!r.ok) return r;
    if (this.un("SELECT id FROM comptes WHERE email = ?", r.donnees.email)) return { ok: false, erreur: "email_pris" };
    const ancienne = this.un<{ email: string | null }>("SELECT email FROM comptes WHERE id = ?", compte)?.email ?? null;
    this.sql("UPDATE comptes SET email = ? WHERE id = ?", r.donnees.email, compte);
    return { ok: true, email: r.donnees.email, ancienne };
  }

  // Limite de fréquence (créations de comptes depuis une même adresse IP...) : true si l'action est permise,
  // et elle est comptée. Au plus max actions par fenêtre (ms) pour une même clé.
  limiter(cle: string, max: number, fenetre: number, maintenant = Date.now()): boolean {
    const essais = this.un<{ nombre: number; debut: number }>("SELECT nombre, debut FROM essais WHERE cle = ?", cle);
    if (essais && maintenant - essais.debut < fenetre) {
      if (essais.nombre >= max) return false;
      this.sql("UPDATE essais SET nombre = nombre + 1 WHERE cle = ?", cle);
    } else {
      this.sql("INSERT OR REPLACE INTO essais (cle, nombre, debut) VALUES (?, 1, ?)", cle, maintenant);
    }
    // Ménage de temps en temps : les compteurs finis depuis longtemps ne servent plus
    if (Math.random() < 0.05) this.sql("DELETE FROM essais WHERE debut < ?", maintenant - 24 * 3600_000);
    return true;
  }

  // Connexion avec une adresse et un mot de passe
  async connecter(email_brut: string, mdp: string, maintenant = Date.now()): Promise<Resultat<{ joueur: Joueur }>> {
    const email = nettoyer_email(email_brut);
    const cle = "email:" + email;
    const essais = this.un<{ nombre: number; debut: number }>("SELECT nombre, debut FROM essais WHERE cle = ?", cle);
    const en_cours = essais && maintenant - essais.debut < FENETRE_ESSAIS;
    if (en_cours && essais.nombre >= MAX_ESSAIS) return { ok: false, erreur: "trop_essais" };

    const compte = this.un<{ id: number; mdp: string | null }>("SELECT id, mdp FROM comptes WHERE email = ?", email);
    leurre ??= hacher_mdp("leurre-" + aleatoire(8));
    const bon = await verifier_mdp(mdp, compte?.mdp ?? await leurre);
    if (!compte || !compte.mdp || !bon) {
      if (en_cours) this.sql("UPDATE essais SET nombre = nombre + 1 WHERE cle = ?", cle);
      else this.sql("INSERT OR REPLACE INTO essais (cle, nombre, debut) VALUES (?, 1, ?)", cle, maintenant);
      return { ok: false, erreur: "identifiants" };
    }
    this.sql("DELETE FROM essais WHERE cle = ?", cle);
    return { ok: true, joueur: this.joueur(compte.id)! };
  }

  // Compte lié à un compte Google / Discord / Twitch (null : personne ne l'a encore utilisé)
  par_identite(fournisseur: Fournisseur, sujet: string): Joueur | null {
    const ligne = this.un<{ compte: number }>("SELECT compte FROM identites WHERE fournisseur = ? AND sujet = ?", fournisseur, sujet);
    return ligne ? this.joueur(ligne.compte) : null;
  }

  // Première connexion avec Google / Discord / Twitch : création du compte avec le pseudo choisi
  inscrire_identite(fournisseur: Fournisseur, sujet: string, pseudo_brut: string, photo_url: string | null = null,
    maintenant = Date.now()): Resultat<{ joueur: Joueur }> {
    if (this.par_identite(fournisseur, sujet)) return { ok: false, erreur: "deja_inscrit" };
    const p = this.verifier_pseudo(pseudo_brut);
    if (!p.ok) return p;
    const id = this.creer(p.pseudo, null, null, maintenant);
    this.sql("INSERT INTO identites (fournisseur, sujet, compte, photo_url) VALUES (?, ?, ?, ?)", fournisseur, sujet, id, photo_url);
    return { ok: true, joueur: { id, pseudo: p.pseudo, photo: null } };
  }

  // Ajoute une façon de se connecter à un compte existant (page Mon compte)
  lier(compte: number, fournisseur: Fournisseur, sujet: string, photo_url: string | null = null): Resultat {
    const deja = this.par_identite(fournisseur, sujet);
    if (deja && deja.id !== compte) return { ok: false, erreur: "identite_prise" };
    this.sql("DELETE FROM identites WHERE compte = ? AND fournisseur = ?", compte, fournisseur);
    this.sql("INSERT INTO identites (fournisseur, sujet, compte, photo_url) VALUES (?, ?, ?, ?)", fournisseur, sujet, compte, photo_url);
    return { ok: true };
  }

  // Photo du compte Google / Discord / Twitch, notée à chaque connexion (proposée dans Mon compte)
  noter_photo_service(fournisseur: Fournisseur, sujet: string, photo_url: string | null) {
    this.sql("UPDATE identites SET photo_url = ? WHERE fournisseur = ? AND sujet = ?", photo_url, fournisseur, sujet);
  }

  photo_service(compte: number, fournisseur: Fournisseur): string | null {
    const ligne = this.un<{ photo_url: string | null }>("SELECT photo_url FROM identites WHERE compte = ? AND fournisseur = ?", compte, fournisseur);
    return ligne?.photo_url ?? null;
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

  infos(compte: number): InfosCompte | null {
    const ligne = this.un<{ pseudo: string; email: string | null; mdp: string | null; photo: string | null; cree: number }>(
      "SELECT pseudo, email, mdp, photo, cree FROM comptes WHERE id = ?", compte);
    if (!ligne) return null;
    const identites = this.sql("SELECT fournisseur, photo_url FROM identites WHERE compte = ? ORDER BY fournisseur", compte);
    return {
      pseudo: ligne.pseudo, email: ligne.email, a_mdp: ligne.mdp !== null, photo: ligne.photo ?? null,
      cree: ligne.cree, pionnier: pionnier(ligne.cree),
      fournisseurs: identites.map((l) => l.fournisseur as Fournisseur),
      photos_services: identites.filter((l) => l.photo_url).map((l) => l.fournisseur as Fournisseur),
    };
  }

  // ---------- Photo de profil ----------

  // Nouvelle photo (PNG, JPEG ou WebP) : elle reçoit une nouvelle clé, l'ancienne est effacée
  changer_photo(compte: number, image: Uint8Array): Resultat<{ photo: string }> {
    if (!this.un("SELECT id FROM comptes WHERE id = ?", compte)) return { ok: false, erreur: "compte" };
    if (image.length > PHOTO_MAX) return { ok: false, erreur: "photo_lourde" };
    const type = type_image(image);
    if (!type) return { ok: false, erreur: "photo_format" };
    const cle = aleatoire(12);
    this.sql("DELETE FROM photos WHERE compte = ?", compte);
    this.sql("INSERT INTO photos (cle, compte, type, image) VALUES (?, ?, ?, ?)", cle, compte, type, image);
    this.sql("UPDATE comptes SET photo = ? WHERE id = ?", cle, compte);
    return { ok: true, photo: cle };
  }

  retirer_photo(compte: number) {
    this.sql("DELETE FROM photos WHERE compte = ?", compte);
    this.sql("UPDATE comptes SET photo = NULL WHERE id = ?", compte);
  }

  photo(cle: string): { type: string; image: Uint8Array } | null {
    if (!/^[0-9a-f]{24}$/.test(cle)) return null;
    const ligne = this.un<{ type: string; image: ArrayBuffer | Uint8Array }>("SELECT type, image FROM photos WHERE cle = ?", cle);
    return ligne ? { type: ligne.type, image: new Uint8Array(ligne.image) } : null;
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

  // Nouvelle adresse e-mail (comptes avec mot de passe : le mot de passe actuel est demandé)
  async changer_email(compte: number, mdp: string, email_brut: string): Promise<Resultat<{ email: string }>> {
    const ligne = this.un<{ email: string | null; mdp: string | null }>("SELECT email, mdp FROM comptes WHERE id = ?", compte);
    if (!ligne) return { ok: false, erreur: "compte" };
    if (!ligne.mdp) return { ok: false, erreur: "sans_mdp" };
    if (!(await verifier_mdp(mdp, ligne.mdp))) return { ok: false, erreur: "ancien_mdp" };
    const email = nettoyer_email(email_brut);
    if (!email_valide(email)) return { ok: false, erreur: "email_invalide" };
    if (email === ligne.email) return { ok: false, erreur: "email_identique" };
    if (this.un("SELECT id FROM comptes WHERE email = ?", email)) return { ok: false, erreur: "email_pris" };
    this.sql("UPDATE comptes SET email = ? WHERE id = ?", email, compte);
    return { ok: true, email };
  }

  // ---------- Mot de passe oublié ----------
  // 1. Demande : si un compte avec mot de passe a cette adresse, un jeton secret (envoyé par e-mail) est créé.
  //    Seule son empreinte est gardée, valable 1 heure ; une nouvelle demande remplace l'ancienne.
  //    Adresse inconnue : null (l'appelant affiche le même message, on ne révèle pas qui a un compte).
  async demander_reinitialisation(email_brut: string, maintenant = Date.now()): Promise<{ jeton: string; pseudo: string } | null> {
    const email = nettoyer_email(email_brut);
    if (!email_valide(email)) return null;
    const ligne = this.un<{ id: number; pseudo: string; mdp: string | null }>("SELECT id, pseudo, mdp FROM comptes WHERE email = ?", email);
    if (!ligne || !ligne.mdp) return null;
    const jeton = aleatoire(32);
    this.sql("DELETE FROM reinitialisations WHERE compte = ? OR expire < ?", ligne.id, maintenant);
    this.sql("INSERT INTO reinitialisations (empreinte, compte, expire) VALUES (?, ?, ?)", await empreinte(jeton), ligne.id, maintenant + DUREE_REINITIALISATION);
    return { jeton, pseudo: ligne.pseudo };
  }

  // Le lien est-il encore valable ?
  async lien_valable(jeton: string, maintenant = Date.now()): Promise<boolean> {
    if (!/^[0-9a-f]{64}$/.test(jeton)) return false;
    return Boolean(this.un("SELECT compte FROM reinitialisations WHERE empreinte = ? AND expire >= ?", await empreinte(jeton), maintenant));
  }

  // 2. Nouveau mot de passe avec le lien : le lien est usé, toutes les sessions sont fermées
  async reinitialiser(jeton: string, nouveau: string, maintenant = Date.now()): Promise<Resultat<{ joueur: Joueur }>> {
    if (!/^[0-9a-f]{64}$/.test(jeton)) return { ok: false, erreur: "lien_invalide" };
    if (nouveau.length < MDP_MIN || nouveau.length > 200) return { ok: false, erreur: "mdp_court" };
    const hache = await hacher_mdp(nouveau);
    const e = await empreinte(jeton);
    const ligne = this.un<{ compte: number }>("SELECT compte FROM reinitialisations WHERE empreinte = ? AND expire >= ?", e, maintenant);
    if (!ligne) return { ok: false, erreur: "lien_invalide" };
    this.sql("DELETE FROM reinitialisations WHERE compte = ?", ligne.compte);
    this.sql("UPDATE comptes SET mdp = ? WHERE id = ?", hache, ligne.compte);
    this.sql("DELETE FROM sessions WHERE compte = ?", ligne.compte);
    const joueur = this.joueur(ligne.compte);
    return joueur ? { ok: true, joueur } : { ok: false, erreur: "compte" };
  }

  // Profil public d'un joueur, retrouvé par son pseudo (majuscules et accents ignorés)
  par_pseudo(pseudo: string): (Joueur & { cree: number }) | null {
    const l = this.un<{ id: number; pseudo: string; photo: string | null; cree: number }>(
      "SELECT id, pseudo, photo, cree FROM comptes WHERE pseudo_cle = ?", cle_pseudo(nettoyer_pseudo(pseudo)));
    return l ? { id: l.id, pseudo: l.pseudo, photo: l.photo ?? null, cree: l.cree } : null;
  }

  // Date d'inscription (profil : "inscrit depuis...")
  inscription(compte: number): number | null {
    return this.un<{ cree: number }>("SELECT cree FROM comptes WHERE id = ?", compte)?.cree ?? null;
  }

  // Popularité des catégories : nombre d'images jouées dans chacune depuis "depuis" (tous les joueurs)
  popularite(depuis: number): Record<string, number> {
    const r: Record<string, number> = {};
    for (const l of this.sql("SELECT categorie, COUNT(*) AS n FROM manches WHERE quand >= ? GROUP BY categorie", depuis)) {
      r[String(l.categorie)] = Number(l.n);
    }
    return r;
  }

  // Suppression du compte et de tout ce qui le concerne
  supprimer(compte: number) {
    for (const table of ["identites", "sessions", "manches", "parties", "photos", "reinitialisations"]) this.sql(`DELETE FROM ${table} WHERE compte = ?`, compte);
    this.sql("DELETE FROM codes WHERE cle IN (?, ?)", "mdp:" + compte, "email:" + compte);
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

  // Déconnexion de tous les appareils du compte
  fermer_toutes_sessions(compte: number) {
    this.sql("DELETE FROM sessions WHERE compte = ?", compte);
  }

  // ---------- Statistiques ----------

  enregistrer_manche(compte: number, categorie: string, trouve: boolean, temps: number | null, points: number, multi: boolean, maintenant = Date.now()) {
    this.sql("INSERT INTO manches (compte, categorie, trouve, temps, points, multi, quand) VALUES (?, ?, ?, ?, ?, ?, ?)",
      compte, categorie, trouve ? 1 : 0, temps, points, multi ? 1 : 0, maintenant);
  }

  // Une manche finie : le résultat de tous ses joueurs d'un coup (un seul appel par manche, voir salon/objet.ts)
  enregistrer_manches(categorie: string, resultats: ResultatManche[], multi: boolean, maintenant = Date.now()) {
    for (const r of resultats) this.enregistrer_manche(r.compte, categorie, r.trouve, r.temps, r.points, multi, maintenant);
  }

  enregistrer_partie(compte: number, score: number, trouvees: number, manches: number, multi: boolean, deroule: string | null = null, maintenant = Date.now()) {
    this.sql("INSERT INTO parties (compte, score, trouvees, manches, multi, quand, deroule) VALUES (?, ?, ?, ?, ?, ?, ?)",
      compte, score, trouvees, manches, multi ? 1 : 0, maintenant, deroule && deroule.length <= 20_000 ? deroule : null);
    // Seul le déroulé des DEROULES_GARDES dernières parties est gardé (les scores, eux, restent)
    this.sql(`UPDATE parties SET deroule = NULL WHERE compte = ? AND deroule IS NOT NULL AND rowid NOT IN
              (SELECT rowid FROM parties WHERE compte = ? ORDER BY quand DESC, rowid DESC LIMIT ?)`, compte, compte, DEROULES_GARDES);
  }

  // Déroulé d'une partie (n° de la partie), s'il a été gardé
  partie(id: number): Deroule | null {
    const l = this.sql("SELECT deroule FROM parties WHERE rowid = ?", id)[0];
    if (!l || typeof l.deroule !== "string") return null;
    try {
      return JSON.parse(l.deroule) as Deroule;
    } catch {
      return null;
    }
  }

  // Parties du compte, de la plus récente à la plus ancienne : PARTIES_PAR_PAGE à partir de la n° "depuis"
  historique(compte: number, depuis = 0): Stats["historique"] {
    return this.sql(`SELECT rowid AS id, score, trouvees, manches, multi, quand, deroule
                      FROM parties WHERE compte = ? ORDER BY quand DESC, rowid DESC LIMIT ? OFFSET ?`,
      compte, PARTIES_PAR_PAGE, Math.max(0, Math.floor(depuis)))
      .map((l) => {
        // Catégories de la partie (celles de ses œuvres, dans l'ordre) et sa sorte (seul, salon privé à plusieurs,
        // partie publique), quand son déroulé est gardé
        let categories: string[] = [];
        let mode: "solo" | "prive" | "public" | null = null;
        let joueurs = 0;
        if (typeof l.deroule === "string") {
          try {
            const d = JSON.parse(l.deroule) as Deroule;
            categories = [...new Set(d.oeuvres.map((o) => o.categorie))];
            joueurs = d.joueurs;
            mode = d.publique ? "public" : d.joueurs > 1 ? "prive" : "solo";
          } catch {
            // déroulé illisible : rien de plus
          }
        }
        return { id: Number(l.id), score: Number(l.score), trouvees: Number(l.trouvees), manches: Number(l.manches), multi: l.multi === 1,
          quand: Number(l.quand), deroule: typeof l.deroule === "string", categories, mode, joueurs };
      });
  }

  // Meilleur score du compte (écran de fin d'une partie en solo)
  meilleur(compte: number): number {
    return this.un<{ m: number | null }>("SELECT MAX(score) AS m FROM parties WHERE compte = ?", compte)?.m ?? 0;
  }

  stats(compte: number): Stats {
    const total = this.un<{ manches: number; trouvees: number | null; temps: number | null; points: number | null }>(
      "SELECT COUNT(*) AS manches, SUM(trouve) AS trouvees, SUM(CASE WHEN trouve = 1 THEN temps END) AS temps, SUM(points) AS points FROM manches WHERE compte = ?", compte)!;
    const parties = this.un<{ parties: number; meilleur: number | null }>(
      "SELECT COUNT(*) AS parties, MAX(score) AS meilleur FROM parties WHERE compte = ?", compte)!;
    const categories: Stats["categories"] = {};
    for (const l of this.sql("SELECT categorie, COUNT(*) AS manches, SUM(trouve) AS trouvees, SUM(points) AS points FROM manches WHERE compte = ? GROUP BY categorie", compte)) {
      categories[String(l.categorie)] = { manches: Number(l.manches), trouvees: Number(l.trouvees ?? 0), points: Number(l.points ?? 0) };
    }
    const historique = this.historique(compte);
    // Place du meilleur score parmi les meilleurs scores de tous les joueurs (ex aequo : même place)
    const meilleur = parties.meilleur ?? 0;
    const classement = parties.parties > 0 ? this.un<{ devant: number; joueurs: number }>(
      `SELECT SUM(m > ?) AS devant, COUNT(*) AS joueurs FROM (SELECT MAX(score) AS m FROM parties GROUP BY compte)`, meilleur)! : null;
    return {
      parties: parties.parties,
      meilleur,
      rang_meilleur: classement ? Number(classement.devant ?? 0) + 1 : null,
      joueurs_classes: classement ? Number(classement.joueurs) : 0,
      manches: total.manches,
      trouvees: total.trouvees ?? 0,
      points: total.points ?? 0,
      temps_moyen: total.trouvees ? (total.temps ?? 0) / total.trouvees : null,
      categories,
      historique,
    };
  }
}

export interface ResultatManche {
  compte: number;
  trouve: boolean;
  temps: number | null;
  points: number;
}

export interface InfosCompte {
  pseudo: string;
  email: string | null;
  a_mdp: boolean;
  photo: string | null;
  cree: number;
  pionnier: boolean;
  fournisseurs: Fournisseur[];
  photos_services: Fournisseur[];   // services liés dont on connaît la photo
}

export interface Stats {
  parties: number;
  meilleur: number;
  rang_meilleur: number | null;   // place du meilleur score parmi tous les joueurs (null : aucune partie)
  joueurs_classes: number;        // joueurs qui ont fini au moins une partie
  manches: number;
  trouvees: number;
  points: number;                 // total des points de ses manches (score moyen par manche : points / manches)
  temps_moyen: number | null;
  categories: Record<string, { manches: number; trouvees: number; points: number }>;
  historique: { id: number; score: number; trouvees: number; manches: number; multi: boolean; quand: number; deroule: boolean; categories: string[]; mode: "solo" | "prive" | "public" | null; joueurs: number }[];
}

// Déroulé d'une partie (historique du profil) : ses œuvres dans l'ordre, et pour ce joueur son temps et ses points
export interface Deroule {
  rang: number;      // sa place (1 : premier)
  joueurs: number;   // nombre de joueurs de la partie
  publique?: boolean; // partie publique (joueurs au hasard)
  oeuvres: { titre: string; annee: number | null; categorie: string; image: string | null; page: string | null; temps: number | null; points: number }[];
}
