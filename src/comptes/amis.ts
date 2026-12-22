// Amis : demandes d'ami, liste d'amis, discussion entre deux amis et invitations dans un salon.
//
// Dans la base des comptes (même Durable Object, voir objet.ts). Comme logique.ts, ce fichier ne dépend pas
// de Cloudflare : les tests lui donnent une base SQLite de Node (test/amis.test.ts).
//
//   amis : une ligne par paire (a a fait la demande à b) ; statut "demande" puis "ami" quand b accepte
//   messages_amis : la discussion de deux amis ; une invitation est un message qui porte un code de salon

import type { Joueur, Resultat, Sql } from "./logique";

export const AMIS_MAX = 200;
export const MESSAGE_AMI_MAX = 500;          // caractères
const MESSAGES_GARDES = 300;                  // par discussion (les plus anciens sont effacés)
const MESSAGES_PAR_PAGE = 50;
export const INVITATION_DUREE = 15 * 60_000;  // une invitation est proposée pendant 15 min

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS amis (
     a INTEGER NOT NULL,
     b INTEGER NOT NULL,
     statut TEXT NOT NULL,
     quand INTEGER NOT NULL,
     PRIMARY KEY (a, b))`,
  `CREATE INDEX IF NOT EXISTS amis_b ON amis (b)`,
  `CREATE TABLE IF NOT EXISTS messages_amis (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     de INTEGER NOT NULL,
     a INTEGER NOT NULL,
     texte TEXT NOT NULL,
     salon TEXT,
     quand INTEGER NOT NULL,
     lu INTEGER NOT NULL DEFAULT 0)`,
  `CREATE INDEX IF NOT EXISTS messages_amis_paire ON messages_amis (de, a, id)`,
  `CREATE INDEX IF NOT EXISTS messages_amis_non_lus ON messages_amis (a, lu)`,
];

export type Relation = "ami" | "envoyee" | "recue" | null;

export interface AmiVu extends Joueur {
  non_lus: number;
  dernier: number;   // heure du dernier message (ou de l'amitié) : les discussions récentes en premier
}

export interface ListeAmis {
  amis: AmiVu[];
  recues: (Joueur & { quand: number })[];     // demandes reçues, en attente
  envoyees: (Joueur & { quand: number })[];   // demandes envoyées, en attente
}

export interface MessageAmi {
  id: number;
  moi: boolean;            // envoyé par moi
  texte: string;
  salon: string | null;    // invitation dans ce salon
  quand: number;
}

export interface NotificationsAmis {
  non_lus: number;   // messages pas encore lus
  demandes: number;  // demandes d'ami reçues
  invitations: { id: number; de: Joueur; salon: string; quand: number }[];   // pas lues, récentes
}

export class Amis {
  constructor(private sql: Sql, private par_pseudo: (pseudo: string) => Joueur | null) {
    for (const requete of SCHEMA) sql(requete);
  }

  private joueur(id: number): Joueur | null {
    const l = this.sql("SELECT id, pseudo, photo FROM comptes WHERE id = ?", id)[0];
    return l ? { id: Number(l.id), pseudo: String(l.pseudo), photo: (l.photo as string | null) ?? null } : null;
  }

  // Relation entre moi et un autre joueur
  relation(moi: number, autre: number): Relation {
    const l = this.sql("SELECT a, statut FROM amis WHERE (a = ? AND b = ?) OR (a = ? AND b = ?)", moi, autre, autre, moi)[0];
    if (!l) return null;
    if (l.statut === "ami") return "ami";
    return Number(l.a) === moi ? "envoyee" : "recue";
  }

  private nombre_amis(compte: number): number {
    return Number(this.sql("SELECT COUNT(*) AS n FROM amis WHERE a = ? OR b = ?", compte, compte)[0].n);
  }

  // Demande d'ami (par pseudo). Si l'autre m'avait déjà fait une demande : nous voilà amis.
  demander(moi: number, pseudo: string, maintenant = Date.now()): Resultat<{ relation: Relation; joueur: Joueur }> {
    const autre = this.par_pseudo(pseudo);
    if (!autre) return { ok: false, erreur: "introuvable" };
    if (autre.id === moi) return { ok: false, erreur: "soi_meme" };
    const r = this.relation(moi, autre.id);
    if (r === "ami") return { ok: false, erreur: "deja_ami" };
    if (r === "envoyee") return { ok: false, erreur: "deja_demande" };
    if (r === "recue") {
      this.sql("UPDATE amis SET statut = 'ami', quand = ? WHERE a = ? AND b = ?", maintenant, autre.id, moi);
      return { ok: true, relation: "ami", joueur: autre };
    }
    if (this.nombre_amis(moi) >= AMIS_MAX || this.nombre_amis(autre.id) >= AMIS_MAX) return { ok: false, erreur: "trop" };
    this.sql("INSERT INTO amis (a, b, statut, quand) VALUES (?, ?, 'demande', ?)", moi, autre.id, maintenant);
    return { ok: true, relation: "envoyee", joueur: autre };
  }

  // Réponse à une demande reçue
  repondre(moi: number, autre: number, accepter: boolean, maintenant = Date.now()): Resultat {
    if (this.relation(moi, autre) !== "recue") return { ok: false, erreur: "pas_de_demande" };
    if (accepter) this.sql("UPDATE amis SET statut = 'ami', quand = ? WHERE a = ? AND b = ?", maintenant, autre, moi);
    else this.sql("DELETE FROM amis WHERE a = ? AND b = ?", autre, moi);
    return { ok: true };
  }

  // Retirer un ami, ou annuler une demande envoyée (la discussion est effacée avec l'amitié)
  retirer(moi: number, autre: number): Resultat {
    const r = this.relation(moi, autre);
    if (r === null || r === "recue") return { ok: false, erreur: "pas_ami" };
    this.sql("DELETE FROM amis WHERE (a = ? AND b = ?) OR (a = ? AND b = ?)", moi, autre, autre, moi);
    this.sql("DELETE FROM messages_amis WHERE (de = ? AND a = ?) OR (de = ? AND a = ?)", moi, autre, autre, moi);
    return { ok: true };
  }

  liste(moi: number): ListeAmis {
    const lignes = this.sql(
      `SELECT c.id, c.pseudo, c.photo, x.statut, x.a, x.quand,
              (SELECT COUNT(*) FROM messages_amis m WHERE m.de = c.id AND m.a = ? AND m.lu = 0) AS non_lus,
              (SELECT MAX(m.quand) FROM messages_amis m WHERE (m.de = c.id AND m.a = ?) OR (m.de = ? AND m.a = c.id)) AS dernier
       FROM amis x JOIN comptes c ON c.id = CASE WHEN x.a = ? THEN x.b ELSE x.a END
       WHERE x.a = ? OR x.b = ?`, moi, moi, moi, moi, moi, moi);
    const res: ListeAmis = { amis: [], recues: [], envoyees: [] };
    for (const l of lignes) {
      const j = { id: Number(l.id), pseudo: String(l.pseudo), photo: (l.photo as string | null) ?? null };
      if (l.statut === "ami") res.amis.push({ ...j, non_lus: Number(l.non_lus), dernier: Number(l.dernier ?? l.quand) });
      else if (Number(l.a) === moi) res.envoyees.push({ ...j, quand: Number(l.quand) });
      else res.recues.push({ ...j, quand: Number(l.quand) });
    }
    const par_pseudo = (x: Joueur, y: Joueur) => x.pseudo.localeCompare(y.pseudo, "fr", { sensitivity: "base" });
    res.amis.sort((x, y) => y.non_lus - x.non_lus || y.dernier - x.dernier || par_pseudo(x, y));
    res.recues.sort((x, y) => y.quand - x.quand);
    res.envoyees.sort(par_pseudo);
    return res;
  }

  // Message (ou invitation dans un salon) à un ami
  envoyer(moi: number, autre: number, brut: string, salon: string | null = null, maintenant = Date.now()): Resultat<{ message: MessageAmi }> {
    if (this.relation(moi, autre) !== "ami") return { ok: false, erreur: "pas_ami" };
    const texte = brut.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, "").trim().slice(0, MESSAGE_AMI_MAX);
    if (!texte && !salon) return { ok: false, erreur: "vide" };
    if (salon !== null && !/^[A-Z0-9]{4,8}$/.test(salon)) return { ok: false, erreur: "salon" };
    // Une seule invitation à la fois dans un salon donné : la précédente (pas encore vue) est remplacée
    if (salon) this.sql("DELETE FROM messages_amis WHERE de = ? AND a = ? AND salon = ? AND lu = 0", moi, autre, salon);
    this.sql("INSERT INTO messages_amis (de, a, texte, salon, quand) VALUES (?, ?, ?, ?, ?)", moi, autre, texte, salon, maintenant);
    const id = Number(this.sql("SELECT last_insert_rowid() AS id")[0].id);
    // Seuls les derniers messages de la discussion sont gardés
    const limite = this.sql(
      "SELECT id FROM messages_amis WHERE (de = ? AND a = ?) OR (de = ? AND a = ?) ORDER BY id DESC LIMIT 1 OFFSET ?",
      moi, autre, autre, moi, MESSAGES_GARDES)[0];
    if (limite) this.sql("DELETE FROM messages_amis WHERE ((de = ? AND a = ?) OR (de = ? AND a = ?)) AND id <= ?", moi, autre, autre, moi, Number(limite.id));
    return { ok: true, message: { id, moi: true, texte, salon, quand: maintenant } };
  }

  // Discussion avec un ami : les messages après "apres" (0 : les derniers) ; ceux qu'il m'a envoyés sont lus
  // (lus : combien viennent de l'être ; la pastille de mes autres onglets doit alors changer)
  messages(moi: number, autre: number, apres = 0): Resultat<{ messages: MessageAmi[]; lus: number }> {
    if (this.relation(moi, autre) !== "ami") return { ok: false, erreur: "pas_ami" };
    const lignes = this.sql(
      `SELECT id, de, texte, salon, quand FROM messages_amis
       WHERE ((de = ? AND a = ?) OR (de = ? AND a = ?)) AND id > ? ORDER BY id DESC LIMIT ?`,
      moi, autre, autre, moi, apres, MESSAGES_PAR_PAGE);
    // (les invitations restent "pas vues" : la fenêtre "Rejoindre" s'affiche quand même, jusqu'à ce qu'on y réponde)
    const lus = this.sql("UPDATE messages_amis SET lu = 1 WHERE de = ? AND a = ? AND lu = 0 AND salon IS NULL RETURNING id", autre, moi).length;
    return {
      ok: true,
      lus,
      messages: lignes.reverse().map((l) => ({
        id: Number(l.id), moi: Number(l.de) === moi, texte: String(l.texte), salon: (l.salon as string | null) ?? null, quand: Number(l.quand),
      })),
    };
  }

  // Invitation vue (rejoint ou ignorée)
  marquer_lu(moi: number, id: number) {
    this.sql("UPDATE messages_amis SET lu = 1 WHERE id = ? AND a = ?", id, moi);
  }

  // Pastille du menu et invitations à proposer
  notifications(moi: number, maintenant = Date.now()): NotificationsAmis {
    const non_lus = Number(this.sql("SELECT COUNT(*) AS n FROM messages_amis WHERE a = ? AND lu = 0", moi)[0].n);
    const demandes = Number(this.sql("SELECT COUNT(*) AS n FROM amis WHERE b = ? AND statut = 'demande'", moi)[0].n);
    const invitations = this.sql(
      "SELECT id, de, salon, quand FROM messages_amis WHERE a = ? AND lu = 0 AND salon IS NOT NULL AND quand > ? ORDER BY id DESC LIMIT 5",
      moi, maintenant - INVITATION_DUREE).flatMap((l) => {
      const de = this.joueur(Number(l.de));
      return de ? [{ id: Number(l.id), de, salon: String(l.salon), quand: Number(l.quand) }] : [];
    });
    return { non_lus, demandes, invitations };
  }

  // Compte supprimé : ses amitiés et ses discussions aussi
  supprimer(compte: number) {
    this.sql("DELETE FROM amis WHERE a = ? OR b = ?", compte, compte);
    this.sql("DELETE FROM messages_amis WHERE de = ? OR a = ?", compte, compte);
  }
}
