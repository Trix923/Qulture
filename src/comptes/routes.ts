// Pages et formulaires des comptes :
//   /connexion  /inscription        adresse + mot de passe
//   /connexion/SERVICE              connexion avec Google / Discord / Twitch (aller), puis .../retour
//   /inscription/pseudo             première connexion avec un service : choix du pseudo
//   /compte                         Mon compte (photo, pseudo, mot de passe, services liés, suppression)
//   POST /compte/photo ...          photo de profil : envoyée, retirée, reprise d'un service
//   /photo/CLE                      une photo de profil
//   POST /deconnexion

import { Hono } from "hono";
import { afficher } from "../afficher";
import type { Env } from "../env";
import { page_choix_pseudo, page_code_inscription, page_compte, page_connexion, page_inscription, page_mdp_oublie, page_nouveau_mdp } from "../pages/comptes";
import { choisir_langue } from "../i18n";
import { email_possible, emails, envoyer_email } from "./email";
import { FOURNISSEURS, type Fournisseur, type Joueur, PHOTO_MAX, empreinte } from "./logique";
import { fournisseurs_actifs, nouveau_verifieur, photo_sure, profil_fournisseur, url_autorisation } from "./oauth";
import {
  type Ctx, type Variables, comptes, effacer_cookie, ecrire_signe, fermer_session, lire_signe, maj_session, oublier_compte, ouvrir_session,
  retour_sur,
} from "./session";

export const routes_comptes = new Hono<{ Bindings: Env; Variables: Variables }>();

const texte = (valeur: unknown) => (typeof valeur === "string" ? valeur : "");
const est_fournisseur = (f: string): f is Fournisseur => (FOURNISSEURS as string[]).includes(f);

// Télécharge la photo d'un compte Google / Discord / Twitch et en fait la photo de profil
async function importer_photo(c: Ctx, compte: number, adresse: string | null): Promise<string | null> {
  const url = photo_sure(adresse);
  if (!url) return null;
  try {
    const r = await fetch(url, { redirect: "error" });
    if (!r.ok || Number(r.headers.get("Content-Length") ?? 0) > PHOTO_MAX) return null;
    const image = new Uint8Array(await r.arrayBuffer());
    const resultat = await comptes(c.env).changer_photo(compte, image);
    return resultat.ok ? resultat.photo : null;
  } catch {
    return null;
  }
}

// Au plus 5 comptes créés par heure depuis une même adresse IP (contre les robots). L'adresse n'est pas gardée
// telle quelle : seulement son empreinte, effacée au bout d'un jour.
const CREATIONS_PAR_HEURE = 5;
async function creation_permise(c: Ctx): Promise<boolean> {
  const ip = c.req.header("CF-Connecting-IP") ?? "local";
  return comptes(c.env).limiter("creation:" + (await empreinte(ip)), CREATIONS_PAR_HEURE, 3600_000);
}

// E-mail envoyé après la réponse (la page n'attend pas Brevo)
function avertir(c: Ctx, destinataire: string | null | undefined, pseudo: string, message: (l: ReturnType<typeof choisir_langue>) => Parameters<typeof envoyer_email>[3]) {
  if (!destinataire || !email_possible(c.env)) return;
  c.executionCtx.waitUntil(envoyer_email(c.env, destinataire, pseudo, message(choisir_langue(c)), new URL(c.req.url).origin));
}

async function connecte(c: Ctx, joueur: Joueur, retour: string) {
  await ouvrir_session(c, joueur);
  // Première connexion depuis l'arrivée des e-mails (ou inscription) : e-mail de bienvenue
  if (email_possible(c.env)) {
    const b = await comptes(c.env).bienvenue_a_envoyer(joueur.id);
    if (b) avertir(c, b.email, b.pseudo, (l) => emails.bienvenue(l, b.pseudo, new URL(c.req.url).origin));
  }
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

// Pseudo disponible ? (pendant la saisie, assets/js/pseudo.js). Au plus 60 vérifications par minute et par appareil.
routes_comptes.get("/pseudo-libre", async (c) => {
  const ip = await empreinte(c.req.header("CF-Connecting-IP") ?? "local");
  if (!(await comptes(c.env).limiter("pseudo-libre:" + ip, 60, 60_000))) return c.json({ etat: "inconnu" }, 429);
  const etat = await comptes(c.env).etat_pseudo(texte(c.req.query("p")).slice(0, 60), c.get("joueur")?.id ?? null);
  return c.json({ etat }, 200, { "Cache-Control": "no-store" });
});

// ---------- Mot de passe oublié (lien par e-mail, envoyé par Brevo) ----------

routes_comptes.get("/mdp-oublie", (c) => afficher(c, null, "titre.mdp_oublie", (t) => page_mdp_oublie(t, {
  email: texte(c.req.query("email")), envoye: false, erreur: email_possible(c.env) ? null : "email_indisponible",
})));

routes_comptes.post("/mdp-oublie", async (c) => {
  const email = texte((await c.req.parseBody()).email);
  if (!email_possible(c.env)) return c.redirect("/mdp-oublie", 303);
  // Contre les abus : au plus 5 demandes par heure depuis une même adresse IP, et 3 pour une même adresse e-mail
  const ip = await empreinte(c.req.header("CF-Connecting-IP") ?? "local");
  const stub = comptes(c.env);
  const permis = (await stub.limiter("oubli-ip:" + ip, 5, 3600_000))
    && (await stub.limiter("oubli-email:" + (await empreinte(email.trim().toLowerCase())), 3, 3600_000));
  if (!permis) {
    c.status(429);
    return afficher(c, null, "titre.mdp_oublie", (t) => page_mdp_oublie(t, { email, envoye: false, erreur: "trop_essais" }));
  }
  const demande = await stub.demander_reinitialisation(email);
  if (demande) {
    const lien = new URL("/mdp-oublie/" + demande.jeton, c.req.url).href;
    // Envoi après la réponse : la page répond aussi vite que l'adresse ait un compte ou non
    avertir(c, email.trim(), demande.pseudo, (l) => emails.mdp_oublie(l, demande.pseudo, lien));
  }
  // Même message dans tous les cas : on ne révèle pas quelles adresses ont un compte
  return afficher(c, null, "titre.mdp_oublie", (t) => page_mdp_oublie(t, { email, envoye: true, erreur: null }), ["code.js"]);
});

routes_comptes.get("/mdp-oublie/:jeton", async (c) => {
  const jeton = c.req.param("jeton");
  const valable = await comptes(c.env).lien_valable(jeton);
  return afficher(c, null, "titre.mdp_oublie", (t) => page_nouveau_mdp(t, { jeton, erreur: valable ? null : "lien_invalide" }));
});

routes_comptes.post("/mdp-oublie/:jeton", async (c) => {
  const jeton = c.req.param("jeton");
  const r = await comptes(c.env).reinitialiser(jeton, texte((await c.req.parseBody()).mdp));
  if (!r.ok) {
    c.status(400);
    return afficher(c, null, "titre.mdp_oublie", (t) => page_nouveau_mdp(t, { jeton, erreur: r.erreur }));
  }
  // Mot de passe changé : connecté tout de suite, sur son compte (et averti par e-mail)
  await ouvrir_session(c, r.joueur);
  const infos = await comptes(c.env).infos(r.joueur.id);
  avertir(c, infos?.email, r.joueur.pseudo, (l) => emails.mdp_change(l, r.joueur.pseudo));
  return c.redirect("/compte?ok=mdp_reinitialise", 303);
});

routes_comptes.get("/inscription", (c) => {
  if (c.get("joueur")) return c.redirect(retour_sur(c.req.query("retour")));
  return afficher(c, null, "titre.inscription", (t) => page_inscription(t, {
    erreur: null, email: "", pseudo: "", retour: retour_sur(c.req.query("retour")), fournisseurs: fournisseurs_actifs(c.env),
  }), ["pseudo.js"]);
});

routes_comptes.post("/inscription", async (c) => {
  const f = await c.req.parseBody();
  const email = texte(f.email), pseudo = texte(f.pseudo), retour = retour_sur(texte(f.retour));
  // Mentions légales et confidentialité acceptées (case à cocher obligatoire)
  if (texte(f.accepte) === "on" && email_possible(c.env)) {
    // E-mails disponibles : le compte n'est créé qu'avec le code reçu à l'adresse donnée. Contre les abus
    // (créer des comptes en masse, ou faire envoyer des codes à l'adresse de quelqu'un d'autre) : au plus
    // 5 inscriptions par heure depuis une même adresse IP, et 3 codes par heure pour une même adresse e-mail.
    const permis = (await creation_permise(c))
      && (await comptes(c.env).limiter("code-inscription:" + (await empreinte(email.trim().toLowerCase())), 3, 3600_000));
    if (!permis) {
      c.status(429);
      return afficher(c, null, "titre.inscription", (t) => page_inscription(t, {
        erreur: "trop_creations", email, pseudo, retour, fournisseurs: fournisseurs_actifs(c.env),
      }), ["pseudo.js"]);
    }
    const p = await comptes(c.env).preparer_inscription(email, pseudo, texte(f.mdp));
    if (p.ok) {
      avertir(c, p.email, p.pseudo, (l) => emails.code(l, p.pseudo, p.code, "inscription"));
      return afficher(c, null, "titre.inscription", (t) => page_code_inscription(t, { email: p.email, retour, erreur: null, renvoye: false }), ["code.js"]);
    }
    c.status(400);
    return afficher(c, null, "titre.inscription", (t) => page_inscription(t, {
      erreur: p.erreur, email, pseudo, retour, fournisseurs: fournisseurs_actifs(c.env),
    }), ["pseudo.js"]);
  }
  const r = texte(f.accepte) !== "on" ? { ok: false as const, erreur: "conditions" }
    : !(await creation_permise(c)) ? { ok: false as const, erreur: "trop_creations" }
    : await comptes(c.env).inscrire(email, pseudo, texte(f.mdp));
  if (r.ok) return connecte(c, r.joueur, retour);
  c.status(400);
  return afficher(c, null, "titre.inscription", (t) => page_inscription(t, {
    erreur: r.erreur, email, pseudo, retour, fournisseurs: fournisseurs_actifs(c.env),
  }), ["pseudo.js"]);
});

// Code reçu par e-mail : le compte est créé
routes_comptes.post("/inscription/code", async (c) => {
  const f = await c.req.parseBody();
  const email = texte(f.email), retour = retour_sur(texte(f.retour));
  // (la limite des créations de comptes est comptée quand le code est demandé, pas à chaque essai du code :
  // chaque code n'a de toute façon que 5 essais)
  const r = await comptes(c.env).confirmer_inscription(email, texte(f.code));
  if (r.ok) return connecte(c, r.joueur, retour);
  c.status(400);
  // Pseudo ou adresse pris entre-temps : retour au formulaire d'inscription
  if (r.erreur === "pseudo_pris" || r.erreur === "email_pris" || r.erreur === "code_expire" || r.erreur === "code_trop_essais") {
    return afficher(c, null, "titre.inscription", (t) => page_inscription(t, {
      erreur: r.erreur, email, pseudo: "", retour, fournisseurs: fournisseurs_actifs(c.env),
    }), ["pseudo.js"]);
  }
  return afficher(c, null, "titre.inscription", (t) => page_code_inscription(t, { email, retour, erreur: r.erreur, renvoye: false }), ["code.js"]);
});

// "Renvoyer le code" (au plus 3 fois en 10 minutes pour une même adresse)
routes_comptes.post("/inscription/renvoyer", async (c) => {
  const f = await c.req.parseBody();
  const email = texte(f.email).trim().toLowerCase(), retour = retour_sur(texte(f.retour));
  const stub = comptes(c.env);
  const permis = await stub.limiter("renvoi:" + (await empreinte(email)), 3, 600_000);
  const r = permis ? await stub.renvoyer_code("inscription:" + email) : null;
  if (r) avertir(c, r.email, r.pseudo, (l) => emails.code(l, r.pseudo, r.code, "inscription"));
  return afficher(c, null, "titre.inscription", (t) => page_code_inscription(t, {
    email, retour, erreur: permis ? (r ? null : "code_expire") : "trop_essais", renvoye: Boolean(r),
  }), ["code.js"]);
});

routes_comptes.post("/deconnexion", async (c) => {
  await fermer_session(c);
  return c.redirect("/", 303);
});

// Se déconnecter partout (tous les appareils : téléphone, autre ordinateur...)
routes_comptes.post("/deconnexion/partout", async (c) => {
  const joueur = c.get("joueur");
  if (joueur) {
    await comptes(c.env).fermer_toutes_sessions(joueur.id);
    oublier_compte(joueur.id);
  }
  await fermer_session(c);
  return c.redirect("/", 303);
});

// ---------- Google / Discord / Twitch / X ----------

interface EtatOauth { etat: string; lier: boolean; retour: string; verifieur: string }
interface Attente { f: Fournisseur; sujet: string; nom: string; photo: string | null; retour: string }

routes_comptes.get("/connexion/:f", async (c) => {
  const f = c.req.param("f");
  if (!est_fournisseur(f)) return c.notFound();
  const lier = c.req.query("lier") === "1" && c.get("joueur") !== null;
  const etat = crypto.randomUUID();
  const verifieur = nouveau_verifieur();
  const url = await url_autorisation(c.env, f, new URL(c.req.url).origin, etat, verifieur);
  if (!url) return c.redirect("/connexion?erreur=service_indisponible");
  // Cookie signé : au retour, on vérifie que c'est bien ce navigateur qui a demandé la connexion
  await ecrire_signe(c, "oauth", { etat, lier, retour: lier ? "/compte" : retour_sur(c.req.query("retour")), verifieur } satisfies EtatOauth, 600);
  return c.redirect(url);
});

routes_comptes.get("/connexion/:f/retour", async (c) => {
  const f = c.req.param("f");
  if (!est_fournisseur(f)) return c.notFound();
  const attendu = await lire_signe<EtatOauth>(c, "oauth");
  effacer_cookie(c, "oauth");
  const code = c.req.query("code");
  if (!attendu || attendu.etat !== c.req.query("state") || !code || !attendu.verifieur) {
    return c.redirect(c.req.query("error") ? "/connexion?erreur=annule" : "/connexion?erreur=service");
  }
  const profil = await profil_fournisseur(c.env, f, code, new URL(c.req.url).origin, attendu.verifieur);
  if (!profil) return c.redirect("/connexion?erreur=service");
  const stub = comptes(c.env);

  // Ajout d'un service à son compte (page Mon compte)
  const joueur = c.get("joueur");
  if (attendu.lier && joueur) {
    const r = await stub.lier(joueur.id, f, profil.sujet, profil.photo);
    if (!r.ok) return c.redirect("/compte?erreur=" + r.erreur);
    // Pas encore de photo de profil : celle du service
    if (!joueur.photo) {
      const photo = await importer_photo(c, joueur.id, profil.photo);
      if (photo) maj_session(c, { ...joueur, photo });
    }
    return c.redirect("/compte?ok=lie");
  }
  // Compte déjà existant : connecté (la photo du service est notée, pour la proposer dans Mon compte)
  const existant = await stub.par_identite(f, profil.sujet);
  if (existant) {
    await stub.noter_photo_service(f, profil.sujet, profil.photo);
    return connecte(c, existant, attendu.retour);
  }
  // Première fois : il reste à choisir un pseudo (proposé : le nom du compte, s'il convient)
  await ecrire_signe(c, "inscription", {
    f, sujet: profil.sujet, nom: profil.nom.slice(0, 40), photo: profil.photo, retour: attendu.retour,
  } satisfies Attente, 900);
  return c.redirect("/inscription/pseudo");
});

routes_comptes.get("/inscription/pseudo", async (c) => {
  const attente = await lire_signe<Attente>(c, "inscription");
  if (!attente) return c.redirect("/connexion");
  const propose = attente.nom.replace(/[^\p{L}\p{N} _.-]/gu, "").trim().slice(0, 20);
  return afficher(c, null, "titre.inscription", (t) => page_choix_pseudo(t, { erreur: null, pseudo: propose, fournisseur: attente.f }), ["pseudo.js"]);
});

routes_comptes.post("/inscription/pseudo", async (c) => {
  const attente = await lire_signe<Attente>(c, "inscription");
  if (!attente) return c.redirect("/connexion", 303);
  const f = await c.req.parseBody();
  const pseudo = texte(f.pseudo);
  const stub = comptes(c.env);
  // Mentions légales et confidentialité acceptées (case à cocher obligatoire)
  const r = texte(f.accepte) !== "on" ? { ok: false as const, erreur: "conditions" }
    : !(await creation_permise(c)) ? { ok: false as const, erreur: "trop_creations" }
    : await stub.inscrire_identite(attente.f, attente.sujet, pseudo, photo_sure(attente.photo));
  if (r.ok) {
    effacer_cookie(c, "inscription");
    // La photo du service devient la photo de profil
    const photo = await importer_photo(c, r.joueur.id, attente.photo);
    return connecte(c, { ...r.joueur, photo }, attente.retour);
  }
  // Inscrit entre-temps (double clic) : simplement connecté
  const existant = r.erreur === "deja_inscrit" ? await stub.par_identite(attente.f, attente.sujet) : null;
  if (existant) return connecte(c, existant, attente.retour);
  c.status(400);
  return afficher(c, null, "titre.inscription", (t) => page_choix_pseudo(t, { erreur: r.erreur, pseudo, fournisseur: attente.f }), ["pseudo.js"]);
});

// ---------- Mon compte ----------

routes_comptes.get("/compte", async (c) => {
  const joueur = c.get("joueur")!;
  const infos = await comptes(c.env).infos(joueur.id);
  if (!infos) return c.redirect("/connexion");
  const ok = c.req.query("ok"), erreur = c.req.query("erreur");
  const attente = c.req.query("code") === "mdp" ? "mdp" : c.req.query("code") === "email" ? "email" : null;
  const code_attendu = attente && (await comptes(c.env).code_en_attente(`${attente}:${joueur.id}`)) ? attente : null;
  return afficher(c, null, "titre.compte", (t) => page_compte(t, {
    pseudo: infos.pseudo, email: infos.email, a_mdp: infos.a_mdp, lies: infos.fournisseurs,
    photo: infos.photo, photos_services: infos.photos_services,
    disponibles: [...new Set([...fournisseurs_actifs(c.env), ...infos.fournisseurs])],
    message: ok && /^[a-z_]+$/.test(ok) ? ok : null, erreur: erreur && /^[a-z_]+$/.test(erreur) ? erreur : null,
    // Code de confirmation en attente (nouveau mot de passe ou nouvelle adresse) : son champ est affiché
    attente: code_attendu,
  }), ["photo.js", "pseudo.js", "code.js"]);
});

routes_comptes.post("/compte/pseudo", async (c) => {
  const joueur = c.get("joueur")!;
  const r = await comptes(c.env).changer_pseudo(joueur.id, texte((await c.req.parseBody()).pseudo));
  if (!r.ok) return c.redirect("/compte?erreur=" + r.erreur, 303);
  if (r.pseudo !== joueur.pseudo) {
    const infos = await comptes(c.env).infos(joueur.id);
    avertir(c, infos?.email, r.pseudo, (l) => emails.pseudo_change(l, joueur.pseudo, r.pseudo));
  }
  maj_session(c, { ...joueur, pseudo: r.pseudo });
  return c.redirect("/compte?ok=pseudo", 303);
});

// ---------- Photo de profil ----------

routes_comptes.post("/compte/photo", async (c) => {
  const joueur = c.get("joueur")!;
  const fichier = (await c.req.parseBody()).photo;
  if (!(fichier instanceof File) || fichier.size === 0) return c.redirect("/compte?erreur=photo_format", 303);
  if (fichier.size > PHOTO_MAX) return c.redirect("/compte?erreur=photo_lourde", 303);
  const r = await comptes(c.env).changer_photo(joueur.id, new Uint8Array(await fichier.arrayBuffer()));
  if (!r.ok) return c.redirect("/compte?erreur=" + r.erreur, 303);
  maj_session(c, { ...joueur, photo: r.photo });
  return c.redirect("/compte?ok=photo", 303);
});

routes_comptes.post("/compte/photo/retirer", async (c) => {
  const joueur = c.get("joueur")!;
  await comptes(c.env).retirer_photo(joueur.id);
  maj_session(c, { ...joueur, photo: null });
  return c.redirect("/compte?ok=photo_retiree", 303);
});

routes_comptes.post("/compte/photo/:f", async (c) => {
  const f = c.req.param("f");
  if (!est_fournisseur(f)) return c.notFound();
  const joueur = c.get("joueur")!;
  const photo = await importer_photo(c, joueur.id, await comptes(c.env).photo_service(joueur.id, f));
  if (!photo) return c.redirect("/compte?erreur=photo_service", 303);
  maj_session(c, { ...joueur, photo });
  return c.redirect("/compte?ok=photo", 303);
});

// Une photo de profil : sa clé change à chaque nouvelle photo, elle peut donc rester longtemps en cache
routes_comptes.get("/photo/:cle", async (c) => {
  const photo = await comptes(c.env).photo(c.req.param("cle"));
  if (!photo) return c.notFound();
  return new Response(photo.image, {
    headers: {
      "Content-Type": photo.type,
      "Cache-Control": "public, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox",
    },
  });
});

routes_comptes.post("/compte/mdp", async (c) => {
  const joueur = c.get("joueur")!;
  const f = await c.req.parseBody();
  // Le mot de passe actuel est demandé : au plus 10 essais par quart d'heure (comme pour l'adresse)
  if (!(await comptes(c.env).limiter("mdp:" + joueur.id, 10, 900_000))) return c.redirect("/compte?erreur=trop_essais", 303);
  if (email_possible(c.env)) {
    // Code envoyé par e-mail : le mot de passe ne change qu'avec le bon code (POST /compte/code)
    const p = await comptes(c.env).preparer_mdp(joueur.id, texte(f.ancien) || null, texte(f.mdp), texte(f.email) || null);
    if (!p.ok) return c.redirect("/compte?erreur=" + p.erreur, 303);
    avertir(c, p.email, p.pseudo, (l) => emails.code(l, p.pseudo, p.code, "mdp"));
    return c.redirect("/compte?code=mdp", 303);
  }
  const r = await comptes(c.env).changer_mdp(joueur.id, texte(f.ancien) || null, texte(f.mdp), texte(f.email) || null);
  if (!r.ok) return c.redirect("/compte?erreur=" + r.erreur, 303);
  oublier_compte(joueur.id);
  await ouvrir_session(c, joueur);   // les autres sessions ont été fermées, celle-ci est recréée
  const infos = await comptes(c.env).infos(joueur.id);
  avertir(c, infos?.email, joueur.pseudo, (l) => emails.mdp_change(l, joueur.pseudo));
  return c.redirect("/compte?ok=mdp", 303);
});

routes_comptes.post("/compte/email", async (c) => {
  const joueur = c.get("joueur")!;
  const f = await c.req.parseBody();
  // Le mot de passe est demandé : au plus 10 essais par quart d'heure
  if (!(await comptes(c.env).limiter("email:" + joueur.id, 10, 900_000))) return c.redirect("/compte?erreur=trop_essais", 303);
  if (email_possible(c.env)) {
    // Code envoyé à la NOUVELLE adresse : elle ne remplace l'ancienne qu'avec le bon code (POST /compte/code)
    const p = await comptes(c.env).preparer_email(joueur.id, texte(f.mdp), texte(f.email));
    if (!p.ok) return c.redirect("/compte?erreur=" + p.erreur, 303);
    avertir(c, p.email, p.pseudo, (l) => emails.code(l, p.pseudo, p.code, "email"));
    return c.redirect("/compte?code=email", 303);
  }
  const avant = (await comptes(c.env).infos(joueur.id))?.email;
  const r = await comptes(c.env).changer_email(joueur.id, texte(f.mdp), texte(f.email));
  if (r.ok) {
    // L'ancienne adresse est prévenue (au cas où ce ne serait pas lui), la nouvelle confirmée
    avertir(c, avant, joueur.pseudo, (l) => emails.email_ancien(l, joueur.pseudo, r.email));
    avertir(c, r.email, joueur.pseudo, (l) => emails.email_nouveau(l, joueur.pseudo));
  }
  return c.redirect(r.ok ? "/compte?ok=email" : "/compte?erreur=" + r.erreur, 303);
});

// Code reçu par e-mail pour le nouveau mot de passe ou la nouvelle adresse
routes_comptes.post("/compte/code", async (c) => {
  const joueur = c.get("joueur")!;
  const f = await c.req.parseBody();
  const objet = texte(f.objet) === "email" ? "email" : "mdp";
  if (objet === "mdp") {
    const r = await comptes(c.env).confirmer_mdp(joueur.id, texte(f.code));
    if (!r.ok) return c.redirect(`/compte?code=mdp&erreur=${r.erreur}`, 303);
    oublier_compte(joueur.id);
    await ouvrir_session(c, joueur);   // les autres sessions ont été fermées, celle-ci est recréée
    avertir(c, r.email, joueur.pseudo, (l) => emails.mdp_change(l, joueur.pseudo));
    return c.redirect("/compte?ok=mdp", 303);
  }
  const r = await comptes(c.env).confirmer_email(joueur.id, texte(f.code));
  if (!r.ok) return c.redirect(`/compte?code=email&erreur=${r.erreur}`, 303);
  avertir(c, r.ancienne, joueur.pseudo, (l) => emails.email_ancien(l, joueur.pseudo, r.email));
  avertir(c, r.email, joueur.pseudo, (l) => emails.email_nouveau(l, joueur.pseudo));
  return c.redirect("/compte?ok=email", 303);
});

// "Annuler" : le changement en attente est abandonné (le code ne sert plus)
routes_comptes.post("/compte/code/annuler", async (c) => {
  const objet = texte((await c.req.parseBody()).objet) === "email" ? "email" : "mdp";
  await comptes(c.env).annuler_code(`${objet}:${c.get("joueur")!.id}`);
  return c.redirect("/compte", 303);
});

routes_comptes.post("/compte/code/renvoyer", async (c) => {
  const joueur = c.get("joueur")!;
  const objet = texte((await c.req.parseBody()).objet) === "email" ? "email" : "mdp";
  const stub = comptes(c.env);
  if (!(await stub.limiter(`renvoi:${objet}:${joueur.id}`, 3, 600_000))) return c.redirect(`/compte?code=${objet}&erreur=trop_essais`, 303);
  const r = await stub.renvoyer_code(`${objet}:${joueur.id}`);
  if (!r) return c.redirect(`/compte?erreur=code_expire`, 303);
  avertir(c, r.email, r.pseudo, (l) => emails.code(l, r.pseudo, r.code, objet));
  return c.redirect(`/compte?code=${objet}&ok=code_renvoye`, 303);
});

routes_comptes.post("/compte/delier/:f", async (c) => {
  const f = c.req.param("f");
  if (!est_fournisseur(f)) return c.notFound();
  const r = await comptes(c.env).delier(c.get("joueur")!.id, f);
  return c.redirect(r.ok ? "/compte?ok=delie" : "/compte?erreur=" + r.erreur, 303);
});

routes_comptes.post("/compte/supprimer", async (c) => {
  if ((await c.req.parseBody()).confirmer !== "1") return c.redirect("/compte", 303);
  const joueur = c.get("joueur")!;
  const infos = await comptes(c.env).infos(joueur.id);   // l'adresse, avant qu'elle ne soit effacée
  await comptes(c.env).supprimer(joueur.id);
  avertir(c, infos?.email, joueur.pseudo, (l) => emails.suppression(l, joueur.pseudo));
  await fermer_session(c);
  return c.redirect("/?compte=supprime", 303);
});
