// Pages et formulaires des comptes :
//   /connexion  /inscription        adresse + mot de passe
//   /connexion/SERVICE              connexion avec Google / Discord / Twitch (aller), puis .../retour
//   /inscription/pseudo             première connexion avec un service : choix du pseudo
//   /compte                         Mon compte (pseudo, mot de passe, services liés, suppression)
//   POST /deconnexion

import { Hono } from "hono";
import { afficher } from "../afficher";
import type { Env } from "../details";
import { page_choix_pseudo, page_compte, page_connexion, page_inscription } from "../pages/comptes";
import { FOURNISSEURS, type Fournisseur, type Joueur } from "./logique";
import { fournisseurs_actifs, profil_fournisseur, url_autorisation } from "./oauth";
import {
  type Ctx, type Variables, comptes, effacer_cookie, ecrire_signe, fermer_session, lire_signe, maj_session, ouvrir_session, retour_sur,
} from "./session";

export const routes_comptes = new Hono<{ Bindings: Env; Variables: Variables }>();

const texte = (valeur: unknown) => (typeof valeur === "string" ? valeur : "");
const est_fournisseur = (f: string): f is Fournisseur => (FOURNISSEURS as string[]).includes(f);

async function connecte(c: Ctx, joueur: Joueur, retour: string) {
  await ouvrir_session(c, joueur);
  return c.redirect(retour_sur(retour), 303);
}

// ---------- Adresse + mot de passe ----------

routes_comptes.get("/connexion", (c) => {
  if (c.get("joueur")) return c.redirect(retour_sur(c.req.query("retour")));
  const erreur = c.req.query("erreur");
  return afficher(c, null, "titre.connexion", (t) => page_connexion(t, {
    erreur: erreur && /^[a-z_]+$/.test(erreur) ? erreur : null, email: "", retour: retour_sur(c.req.query("retour")),
    fournisseurs: fournisseurs_actifs(c.env),
  }));
});

routes_comptes.post("/connexion", async (c) => {
  const f = await c.req.parseBody();
  const email = texte(f.email), retour = retour_sur(texte(f.retour));
  const r = await comptes(c.env).connecter(email, texte(f.mdp));
  if (r.ok) return connecte(c, r.joueur, retour);
  c.status(400);
  return afficher(c, null, "titre.connexion", (t) => page_connexion(t, { erreur: r.erreur, email, retour, fournisseurs: fournisseurs_actifs(c.env) }));
});

routes_comptes.get("/inscription", (c) => {
  if (c.get("joueur")) return c.redirect(retour_sur(c.req.query("retour")));
  return afficher(c, null, "titre.inscription", (t) => page_inscription(t, {
    erreur: null, email: "", pseudo: "", retour: retour_sur(c.req.query("retour")), fournisseurs: fournisseurs_actifs(c.env),
  }));
});

routes_comptes.post("/inscription", async (c) => {
  const f = await c.req.parseBody();
  const email = texte(f.email), pseudo = texte(f.pseudo), retour = retour_sur(texte(f.retour));
  const r = texte(f.mdp) !== texte(f.mdp2)
    ? { ok: false as const, erreur: "mdp_differents" }
    : await comptes(c.env).inscrire(email, pseudo, texte(f.mdp));
  if (r.ok) return connecte(c, r.joueur, retour);
  c.status(400);
  return afficher(c, null, "titre.inscription", (t) => page_inscription(t, {
    erreur: r.erreur, email, pseudo, retour, fournisseurs: fournisseurs_actifs(c.env),
  }));
});

routes_comptes.post("/deconnexion", async (c) => {
  await fermer_session(c);
  return c.redirect("/", 303);
});

// ---------- Google / Discord / Twitch ----------

interface EtatOauth { etat: string; lier: boolean; retour: string }
interface Attente { f: Fournisseur; sujet: string; nom: string; retour: string }

routes_comptes.get("/connexion/:f", async (c) => {
  const f = c.req.param("f");
  if (!est_fournisseur(f)) return c.notFound();
  const lier = c.req.query("lier") === "1" && c.get("joueur") !== null;
  const etat = crypto.randomUUID();
  const url = url_autorisation(c.env, f, new URL(c.req.url).origin, etat);
  if (!url) return c.redirect("/connexion?erreur=service_indisponible");
  // Cookie signé : au retour, on vérifie que c'est bien ce navigateur qui a demandé la connexion
  await ecrire_signe(c, "oauth", { etat, lier, retour: lier ? "/compte" : retour_sur(c.req.query("retour")) } satisfies EtatOauth, 600);
  return c.redirect(url);
});

routes_comptes.get("/connexion/:f/retour", async (c) => {
  const f = c.req.param("f");
  if (!est_fournisseur(f)) return c.notFound();
  const attendu = await lire_signe<EtatOauth>(c, "oauth");
  effacer_cookie(c, "oauth");
  const code = c.req.query("code");
  if (!attendu || attendu.etat !== c.req.query("state") || !code) {
    return c.redirect(c.req.query("error") ? "/connexion?erreur=annule" : "/connexion?erreur=service");
  }
  const profil = await profil_fournisseur(c.env, f, code, new URL(c.req.url).origin);
  if (!profil) return c.redirect("/connexion?erreur=service");
  const stub = comptes(c.env);

  // Ajout d'un service à son compte (page Mon compte)
  const joueur = c.get("joueur");
  if (attendu.lier && joueur) {
    const r = await stub.lier(joueur.id, f, profil.sujet);
    return c.redirect(r.ok ? "/compte?ok=lie" : "/compte?erreur=" + r.erreur);
  }
  // Compte déjà existant : connecté
  const existant = await stub.par_identite(f, profil.sujet);
  if (existant) return connecte(c, existant, attendu.retour);
  // Première fois : il reste à choisir un pseudo (proposé : le nom du compte, s'il convient)
  await ecrire_signe(c, "inscription", { f, sujet: profil.sujet, nom: profil.nom.slice(0, 40), retour: attendu.retour } satisfies Attente, 900);
  return c.redirect("/inscription/pseudo");
});

routes_comptes.get("/inscription/pseudo", async (c) => {
  const attente = await lire_signe<Attente>(c, "inscription");
  if (!attente) return c.redirect("/connexion");
  const propose = attente.nom.replace(/[^\p{L}\p{N} _.-]/gu, "").trim().slice(0, 20);
  return afficher(c, null, "titre.inscription", (t) => page_choix_pseudo(t, { erreur: null, pseudo: propose, fournisseur: attente.f }));
});

routes_comptes.post("/inscription/pseudo", async (c) => {
  const attente = await lire_signe<Attente>(c, "inscription");
  if (!attente) return c.redirect("/connexion", 303);
  const pseudo = texte((await c.req.parseBody()).pseudo);
  const stub = comptes(c.env);
  const r = await stub.inscrire_identite(attente.f, attente.sujet, pseudo);
  if (r.ok) {
    effacer_cookie(c, "inscription");
    return connecte(c, r.joueur, attente.retour);
  }
  // Inscrit entre-temps (double clic) : simplement connecté
  const existant = r.erreur === "deja_inscrit" ? await stub.par_identite(attente.f, attente.sujet) : null;
  if (existant) return connecte(c, existant, attente.retour);
  c.status(400);
  return afficher(c, null, "titre.inscription", (t) => page_choix_pseudo(t, { erreur: r.erreur, pseudo, fournisseur: attente.f }));
});

// ---------- Mon compte ----------

routes_comptes.get("/compte", async (c) => {
  const joueur = c.get("joueur")!;
  const infos = await comptes(c.env).infos(joueur.id);
  if (!infos) return c.redirect("/connexion");
  const ok = c.req.query("ok"), erreur = c.req.query("erreur");
  return afficher(c, null, "titre.compte", (t) => page_compte(t, {
    pseudo: infos.pseudo, email: infos.email, a_mdp: infos.a_mdp, lies: infos.fournisseurs,
    disponibles: [...new Set([...fournisseurs_actifs(c.env), ...infos.fournisseurs])],
    message: ok && /^[a-z]+$/.test(ok) ? ok : null, erreur: erreur && /^[a-z_]+$/.test(erreur) ? erreur : null,
  }));
});

routes_comptes.post("/compte/pseudo", async (c) => {
  const joueur = c.get("joueur")!;
  const r = await comptes(c.env).changer_pseudo(joueur.id, texte((await c.req.parseBody()).pseudo));
  if (!r.ok) return c.redirect("/compte?erreur=" + r.erreur, 303);
  maj_session(c, { id: joueur.id, pseudo: r.pseudo });
  return c.redirect("/compte?ok=pseudo", 303);
});

routes_comptes.post("/compte/mdp", async (c) => {
  const joueur = c.get("joueur")!;
  const f = await c.req.parseBody();
  const r = await comptes(c.env).changer_mdp(joueur.id, texte(f.ancien) || null, texte(f.mdp), texte(f.email) || null);
  if (!r.ok) return c.redirect("/compte?erreur=" + r.erreur, 303);
  await ouvrir_session(c, joueur);   // les autres sessions ont été fermées, celle-ci est recréée
  return c.redirect("/compte?ok=mdp", 303);
});

routes_comptes.post("/compte/delier/:f", async (c) => {
  const f = c.req.param("f");
  if (!est_fournisseur(f)) return c.notFound();
  const r = await comptes(c.env).delier(c.get("joueur")!.id, f);
  return c.redirect(r.ok ? "/compte?ok=delie" : "/compte?erreur=" + r.erreur, 303);
});

routes_comptes.post("/compte/supprimer", async (c) => {
  if ((await c.req.parseBody()).confirmer !== "1") return c.redirect("/compte", 303);
  await comptes(c.env).supprimer(c.get("joueur")!.id);
  await fermer_session(c);
  return c.redirect("/?compte=supprime", 303);
});
