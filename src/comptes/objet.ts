// Les comptes des joueurs, dans un seul Durable Object ("comptes") et sa base SQLite. Le worker l'appelle
// directement (RPC) : env.COMPTES.get(env.COMPTES.idFromName("comptes")).connecter(...).
// Toutes les règles sont dans logique.ts ; ce fichier ne fait que les exposer.

import { DurableObject } from "cloudflare:workers";
import type { Env } from "../env";
import { Amis } from "./amis";
import { Comptes, type Fournisseur, type ResultatManche, type Valeur } from "./logique";

export class ComptesDO extends DurableObject<Env> {
  private c: Comptes;
  private a: Amis;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    const sql = ctx.storage.sql;
    // Les images sont passées à SQLite en ArrayBuffer (BLOB)
    const brut = (v: Valeur) => (v instanceof Uint8Array ? v.slice().buffer : v);
    const executer = (requete: string, ...valeurs: Valeur[]) => sql.exec(requete, ...valeurs.map(brut)).toArray() as Record<string, unknown>[];
    this.c = new Comptes(executer);
    this.a = new Amis(executer, (pseudo) => this.c.par_pseudo(pseudo));
    // Arrivée des e-mails (dès que Brevo est configuré) : tout le monde est déconnecté une fois, pour recevoir
    // l'e-mail de bienvenue à la reconnexion
    if (env.BREVO_CLE && env.BREVO_EXPEDITEUR) this.c.deconnecter_tout_le_monde_une_fois("deconnexion-emails-2026-12");
  }

  inscrire(email: string, pseudo: string, mdp: string) { return this.c.inscrire(email, pseudo, mdp); }
  connecter(email: string, mdp: string) { return this.c.connecter(email, mdp); }
  par_identite(f: Fournisseur, sujet: string) { return this.c.par_identite(f, sujet); }
  inscrire_identite(f: Fournisseur, sujet: string, pseudo: string, photo_url: string | null) {
    return this.c.inscrire_identite(f, sujet, pseudo, photo_url);
  }
  lier(compte: number, f: Fournisseur, sujet: string, photo_url: string | null) { return this.c.lier(compte, f, sujet, photo_url); }
  noter_photo_service(f: Fournisseur, sujet: string, photo_url: string | null) { this.c.noter_photo_service(f, sujet, photo_url); }
  photo_service(compte: number, f: Fournisseur) { return this.c.photo_service(compte, f); }
  changer_photo(compte: number, image: Uint8Array) { return this.c.changer_photo(compte, image); }
  limiter(cle: string, max: number, fenetre: number) { return this.c.limiter(cle, max, fenetre); }
  retirer_photo(compte: number) { this.c.retirer_photo(compte); }
  photo(cle: string) { return this.c.photo(cle); }
  delier(compte: number, f: Fournisseur) { return this.c.delier(compte, f); }
  infos(compte: number) { return this.c.infos(compte); }
  changer_pseudo(compte: number, pseudo: string) { return this.c.changer_pseudo(compte, pseudo); }
  changer_mdp(compte: number, ancien: string | null, nouveau: string, email: string | null) {
    return this.c.changer_mdp(compte, ancien, nouveau, email);
  }
  changer_email(compte: number, mdp: string, email: string) { return this.c.changer_email(compte, mdp, email); }
  inscription(compte: number) { return this.c.inscription(compte); }
  par_pseudo(pseudo: string) { return this.c.par_pseudo(pseudo); }
  etat_pseudo(pseudo: string, sauf: number | null) { return this.c.etat_pseudo(pseudo, sauf); }
  renvoyer_code(cle: string) { return this.c.renvoyer_code(cle); }
  annuler_code(cle: string) { this.c.annuler_code(cle); }
  code_en_attente(cle: string) { return this.c.code_en_attente(cle); }
  preparer_inscription(email: string, pseudo: string, mdp: string) { return this.c.preparer_inscription(email, pseudo, mdp); }
  confirmer_inscription(email: string, code: string) { return this.c.confirmer_inscription(email, code); }
  preparer_mdp(compte: number, ancien: string | null, nouveau: string, email: string | null) { return this.c.preparer_mdp(compte, ancien, nouveau, email); }
  confirmer_mdp(compte: number, code: string) { return this.c.confirmer_mdp(compte, code); }
  preparer_email(compte: number, mdp: string, email: string) { return this.c.preparer_email(compte, mdp, email); }
  confirmer_email(compte: number, code: string) { return this.c.confirmer_email(compte, code); }
  bienvenue_a_envoyer(compte: number) { return this.c.bienvenue_a_envoyer(compte); }
  demander_reinitialisation(email: string) { return this.c.demander_reinitialisation(email); }
  lien_valable(jeton: string) { return this.c.lien_valable(jeton); }
  reinitialiser(jeton: string, mdp: string) { return this.c.reinitialiser(jeton, mdp); }
  popularite(depuis: number) { return this.c.popularite(depuis); }
  supprimer(compte: number) { this.a.supprimer(compte); this.c.supprimer(compte); }
  ouvrir_session(compte: number) { return this.c.ouvrir_session(compte); }
  session(jeton: string) { return this.c.session(jeton); }
  fermer_session(jeton: string) { return this.c.fermer_session(jeton); }
  fermer_toutes_sessions(compte: number) { this.c.fermer_toutes_sessions(compte); }
  enregistrer_manches(categorie: string, resultats: ResultatManche[], multi: boolean) { this.c.enregistrer_manches(categorie, resultats, multi); }
  enregistrer_partie(compte: number, score: number, trouvees: number, manches: number, multi: boolean, deroule: string | null = null) {
    this.c.enregistrer_partie(compte, score, trouvees, manches, multi, deroule);
  }
  meilleur(compte: number) { return this.c.meilleur(compte); }
  stats(compte: number) { return this.c.stats(compte); }
  historique(compte: number, depuis: number) { return this.c.historique(compte, depuis); }
  partie(id: number) { return this.c.partie(id); }

  // Amis (voir amis.ts)
  relation(moi: number, autre: number) { return this.a.relation(moi, autre); }
  demander_ami(moi: number, pseudo: string) { return this.a.demander(moi, pseudo); }
  repondre_ami(moi: number, autre: number, accepter: boolean) { return this.a.repondre(moi, autre, accepter); }
  retirer_ami(moi: number, autre: number) { return this.a.retirer(moi, autre); }
  amis(moi: number) { return this.a.liste(moi); }
  envoyer_ami(moi: number, autre: number, texte: string, salon: string | null) { return this.a.envoyer(moi, autre, texte, salon); }
  messages_ami(moi: number, autre: number, apres: number) { return this.a.messages(moi, autre, apres); }
  invitation_vue(moi: number, id: number) { this.a.marquer_lu(moi, id); }
  notifications_amis(moi: number) { return this.a.notifications(moi); }
}
