// Serveur de Qulture : un Worker Cloudflare (framework Hono).
//
//   Pages : /  /mode  /jeu  /fin  /faq  /profil
//   Comptes : /connexion  /inscription  /compte... (voir comptes/routes.ts) ; jouer demande un compte
//   API   : /api/... (voir api.ts)
//   Multijoueur : /salon  /salon/CODE (+ /ws, /image), un Durable Object par salon (voir salon/objet.ts)
//   Les fichiers statiques (public/ : CSS, JS, images, sons) sont servis par Cloudflare avant le worker.

import { Hono } from "hono";
import { afficher } from "./afficher";
import { routes_comptes } from "./comptes/routes";
import { type Variables, comptes, exiger_compte, meme_origine, session } from "./comptes/session";
import { NONCE, secureHeaders } from "hono/secure-headers";
import { api } from "./api";
import { details } from "./details";
import type { Env } from "./env";
import { INDEX } from "./donnees";
import {
  NB_MANCHES, VIES, cloturer_si_finie, ecoule, ecrire_partie, lire_partie, nouvelle_manche, nouvelle_partie, score,
} from "./partie";
import { lire_reglages, texte_filtres, tirer_oeuvre } from "./tirage";
import { page_accueil } from "./pages/accueil";
import { page_erreur } from "./pages/erreur";
import { page_faq } from "./pages/faq";
import { page_fin } from "./pages/fin";
import { page_aucune_oeuvre, page_jeu } from "./pages/jeu";
import { page_mode } from "./pages/mode";
import { page_profil } from "./pages/profil";
import { routes_salon } from "./salon/routes";
import { prechauffer } from "./validation/catalogue";

// Les Durable Objects (salons multijoueur, comptes) doivent être exportés par le worker (voir wrangler.jsonc)
export { SalonDO } from "./salon/objet";
export { ComptesDO } from "./comptes/objet";

// Les noms de toutes les œuvres sont préparés au démarrage du worker, pas pendant une requête
prechauffer();

const app = new Hono<{ Bindings: Env; Variables: Variables }>();

// En-têtes de sécurité, dont la politique de contenu (CSP) : le navigateur refuse tout script qui ne vient
// pas du site, sauf les scripts écrits dans la page qui portent le nonce (nombre tiré au hasard à chaque
// page). Un texte malveillant glissé dans une page ne pourrait donc pas lancer de JavaScript. Les images
// ne peuvent venir que du site et des sites des données.
app.use(secureHeaders({
  crossOriginEmbedderPolicy: false,
  crossOriginResourcePolicy: false,
  contentSecurityPolicy: {
    defaultSrc: ["'self'"],
    scriptSrc: ["'self'", NONCE],
    styleSrc: ["'self'", "'unsafe-inline'"],   // attributs style="..." (fond animé, cœurs, pastilles de points)
    imgSrc: ["'self'", "data:", ...INDEX.sites_images],   // images des œuvres (écran de fin), d'après les données
    mediaSrc: ["'self'"],
    fontSrc: ["'self'"],
    // WebSocket des salons multijoueur : même site (écrit en entier, certains navigateurs ne comptent pas
    // wss:// dans 'self')
    connectSrc: ["'self'", (c) => { const u = new URL(c.req.url); return (u.protocol === "https:" ? "wss://" : "ws://") + u.host; }],
    objectSrc: ["'none'"],
    baseUri: ["'self'"],
    formAction: ["'self'"],
    frameAncestors: ["'self'"],
  },
}));

// Comptes : qui est connecté (cookie de session), formulaires venant seulement du site, et pages réservées
// aux joueurs connectés (jouer demande un compte : voir session.ts)
app.use(session);
app.use(meme_origine);
app.use(exiger_compte);
app.route("/", routes_comptes);

// ---------- Pages simples ----------
app.get("/", (c) => afficher(c, "accueil", "titre.accueil", page_accueil, ["apercu.js", "appel.js"]));
app.get("/mode", (c) => afficher(c, "mode", "titre.mode", page_mode, ["nombres.js", "mode.js", "appel.js"]));
app.get("/faq", (c) => afficher(c, "faq", "titre.faq", page_faq));
// Profil : les statistiques du compte (parties solo et multijoueur, enregistrées par le serveur)
app.get("/profil", async (c) => {
  const stats = await comptes(c.env).stats(c.get("joueur")!.id);
  return afficher(c, "profil", "titre.profil", (t, langue) => page_profil(t, langue, stats), ["appel.js"]);
});
app.post("/profil/effacer", async (c) => {
  await comptes(c.env).effacer_stats(c.get("joueur")!.id);
  return c.redirect("/profil", 303);
});

// ---------- Partie ----------
app.get("/jeu", async (c) => {
  const params = new URL(c.req.url).searchParams;
  const filtres = texte_filtres(params);
  const adresse_partie = "/jeu" + (filtres ? "?" + filtres : "");
  const maintenant = Date.now();

  // Nouvelle partie demandée (bouton "Lancer la partie" ou "Rejouer") : on la crée, puis on redirige vers
  // l'adresse SANS "nouvelle", pour que recharger la page ne relance pas encore une nouvelle partie
  let partie = await lire_partie(c);
  // (une partie déjà terminée, passée par l'écran de fin, n'est pas reprise non plus)
  if (params.has("nouvelle") || !partie || partie.filtres !== filtres || partie.notee) {
    partie = nouvelle_partie(filtres, c.get("joueur")!.id);
    if (params.has("nouvelle")) {
      await ecrire_partie(c, partie);
      return c.redirect(adresse_partie);
    }
  }

  let manche = partie.manches.at(-1);
  if (manche) cloturer_si_finie(manche, maintenant);   // manche que le navigateur n'a pas pu enregistrer
  // Les 10 manches sont jouées : direction l'écran de fin
  if (partie.manches.length >= NB_MANCHES && manche?.issue !== null) {
    await ecrire_partie(c, partie);
    return c.redirect("/fin");
  }

  if (!manche || manche.issue !== null) {
    // Nouvelle manche (une manche pas finie est gardée : recharger la page la reprend où elle en était)
    const id = tirer_oeuvre(lire_reglages(params), partie.manches.map((m) => m.id));
    if (id === null) {
      // Plus assez d'œuvres pour ces réglages : la partie s'arrête là
      if (partie.manches.length > 0) {
        await ecrire_partie(c, partie);
        return c.redirect("/fin");
      }
      return afficher(c, "mode", "titre.jouer", page_aucune_oeuvre);
    }
    manche = nouvelle_manche(id, maintenant);
    partie.manches.push(manche);
  }
  await ecrire_partie(c, partie);

  const oeuvre = (await details(c.env, [manche.id])).get(manche.id)!;
  const numero = partie.manches.length;
  const infos = {
    oeuvre,
    numero,
    score: score(partie),
    lien_suivant: numero >= NB_MANCHES ? "/fin" : adresse_partie,
    deja_ecoule: manche.debut === null ? 0 : Math.round(ecoule(manche, maintenant) * 1000) / 1000,
    vies: VIES - manche.erreurs,
  };
  return afficher(c, "mode", "titre.jouer", (t, langue) => page_jeu(t, langue, infos),
    ["confettis.js", "manche.js", "jeu.js"]);
});

app.get("/fin", async (c) => {
  const partie = await lire_partie(c);
  const manches = (partie?.manches ?? []).filter((m) => m.issue !== null);
  if (!partie || manches.length === 0) return c.redirect("/mode");   // pas de partie : retour au choix du mode
  // La partie compte dans les statistiques du joueur (une seule fois, même si on recharge la page)
  if (!partie.notee) {
    partie.notee = true;
    await comptes(c.env).enregistrer_partie(partie.compte, score(partie), manches.filter((m) => m.issue === "gagne").length, manches.length, false);
    await ecrire_partie(c, partie);
  }
  const oeuvres = await details(c.env, manches.map((m) => m.id));
  const lien_rejouer = "/jeu?" + (partie.filtres ? partie.filtres + "&" : "") + "nouvelle=1";
  return afficher(c, "mode", "titre.fin", (t, langue) => page_fin(t, langue, { manches, oeuvres, lien_rejouer }));
});

// ---------- Multijoueur (voir salon/routes.ts) ----------
app.route("/salon", routes_salon);

app.route("/api", api);

// Fichiers de détail des œuvres : lus par le worker seulement
app.get("/_d/*", (c) => c.notFound());

app.notFound((c) => {
  if (c.req.path.startsWith("/api/")) return c.json({ ok: false, erreur: "Adresse inconnue." }, 404);
  c.status(404);
  return afficher(c, null, "erreur.titre", (t) => page_erreur(t, "erreur.titre", "erreur.texte"));
});

app.onError((erreur, c) => {
  console.error(erreur);
  if (c.req.path.startsWith("/api/")) return c.json({ ok: false, erreur: "Erreur du serveur." }, 500);
  c.status(500);
  return afficher(c, null, "erreur.serveur_titre", (t) => page_erreur(t, "erreur.serveur_titre", "erreur.serveur_texte"));
});

export default app;
