// Les comptes des joueurs, dans un seul Durable Object ("comptes") et sa base SQLite. Le worker l'appelle
// directement (RPC) : env.COMPTES.get(env.COMPTES.idFromName("comptes")).connecter(...).
// Toutes les règles sont dans logique.ts ; ce fichier ne fait que les exposer.

import { DurableObject } from "cloudflare:workers";
import type { Env } from "../details";
import { Comptes, type Fournisseur } from "./logique";

export class ComptesDO extends DurableObject<Env> {
  private c: Comptes;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    const sql = ctx.storage.sql;
    this.c = new Comptes((requete, ...valeurs) => sql.exec(requete, ...valeurs).toArray() as Record<string, unknown>[]);
  }

  inscrire(email: string, pseudo: string, mdp: string) { return this.c.inscrire(email, pseudo, mdp); }
  connecter(email: string, mdp: string) { return this.c.connecter(email, mdp); }
  par_identite(f: Fournisseur, sujet: string) { return this.c.par_identite(f, sujet); }
  inscrire_identite(f: Fournisseur, sujet: string, pseudo: string) { return this.c.inscrire_identite(f, sujet, pseudo); }
  lier(compte: number, f: Fournisseur, sujet: string) { return this.c.lier(compte, f, sujet); }
  delier(compte: number, f: Fournisseur) { return this.c.delier(compte, f); }
  infos(compte: number) { return this.c.infos(compte); }
  changer_pseudo(compte: number, pseudo: string) { return this.c.changer_pseudo(compte, pseudo); }
  changer_mdp(compte: number, ancien: string | null, nouveau: string, email: string | null) {
    return this.c.changer_mdp(compte, ancien, nouveau, email);
  }
  supprimer(compte: number) { this.c.supprimer(compte); }
  ouvrir_session(compte: number) { return this.c.ouvrir_session(compte); }
  session(jeton: string) { return this.c.session(jeton); }
  fermer_session(jeton: string) { return this.c.fermer_session(jeton); }
  enregistrer_manche(compte: number, categorie: string, trouve: boolean, temps: number | null, points: number, multi: boolean) {
    this.c.enregistrer_manche(compte, categorie, trouve, temps, points, multi);
  }
  enregistrer_partie(compte: number, score: number, trouvees: number, manches: number, multi: boolean) {
    this.c.enregistrer_partie(compte, score, trouvees, manches, multi);
  }
  stats(compte: number) { return this.c.stats(compte); }
  effacer_stats(compte: number) { this.c.effacer_stats(compte); }
}
