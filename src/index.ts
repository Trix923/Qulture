// Serveur de Qulture : un Worker Cloudflare (framework Hono).
//
//   Pages : /  /mode  /jeu  /fin  /faq  /profil
//   Comptes : /connexion  /inscription  /compte... (voir comptes/routes.ts) ; jouer demande un compte
//   API   : /api/... (voir api.ts)
//   Multijoueur : /salon  /salon/CODE (+ /ws, /image), un Durable Object par salon (voir salon/objet.ts)
//   Les fichiers statiques (public/ : CSS, JS, images, sons) sont servis par Cloudflare avant le worker.

import { type Context, Hono } from "hono";
import { afficher } from "./afficher";
import { routes_comptes } from "./comptes/routes";
import { type Variables, comptes, exiger_compte, meme_origine, session } from "./comptes/session";
import { NONCE, secureHeaders } from "hono/secure-headers";
import { api, relayer_image } from "./api";
import { details, type Env } from "./details";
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
import { page_salon, page_salons } from "./pages/salon";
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

// Adresses de la première version du site (anciens liens, favoris) : même page à sa nouvelle adresse
const ANCIENNES: Record<string, string> = {
  "/index.php": "/", "/mode.php": "/mode", "/jeu.php": "/jeu", "/fin.php": "/fin", "/faq.php": "/faq", "/profil.php": "/profil",
};
for (const [ancienne, nouvelle] of Object.entries(ANCIENNES)) {
  app.get(ancienne, (c) => c.redirect(nouvelle + new URL(c.req.url).search, 301));
}

// ---------- Partie ----------
app.get("/jeu", async (c) => {
  const params = new URL(c.req.url).searchParams;
  const filtres = texte_filtres(params);
  const adresse_partie = "/jeu" + (filtres ? "?" + filtres : "");
  const maintenant = Date.now();

  // Nouvelle partie demandée (bouton "Lancer la partie" ou "Rejouer") : on la crée, puis on redirige vers
  // l'adresse SANS "nouvelle", pour que recharger la page ne relance pas encore une nouvelle partie
  let partie = await lire_partie(c);
  if (params.has("nouvelle") || !partie || partie.filtres !== filtres) {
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

// ---------- Multijoueur ----------
// Code d'un salon : 4 lettres, sans I ni O (qu'on confond avec 1 et 0)
const LETTRES_CODE = "ABCDEFGHJKLMNPQRSTUVWXYZ";
const est_code = (code: string) => code.length === 4 && [...code].every((l) => LETTRES_CODE.includes(l));
const salon = (c: Context<{ Bindings: Env; Variables: Variables }>, code: string) => c.env.SALONS.get(c.env.SALONS.idFromName(code));

app.get("/salon", (c) => {
  const erreur = c.req.query("erreur");
  return afficher(c, "salon", "titre.salon", (t) => page_salons(t, erreur === "introuvable" || erreur === "creation" ? erreur : null),
    ["salons.js", "appel.js"]);
});

// Nouveau salon : un code au hasard, en évitant ceux déjà pris
app.post("/salon/creer", async (c) => {
  for (let essai = 0; essai < 10; essai++) {
    const code = Array.from(crypto.getRandomValues(new Uint8Array(4)), (n) => LETTRES_CODE[n % LETTRES_CODE.length]).join("");
    if (await salon(c, code).creer(code)) return c.redirect(`/salon/${code}`, 303);
  }
  return c.redirect("/salon?erreur=creation", 303);
});

// Formulaire "Rejoindre" (GET ?code=abcd) : vers l'adresse du salon
app.get("/salon/rejoindre", (c) => c.redirect(`/salon/${encodeURIComponent((c.req.query("code") ?? "").trim().toUpperCase())}`));

app.get("/salon/:code", async (c) => {
  const code = c.req.param("code");
  if (code !== code.toUpperCase() && est_code(code.toUpperCase())) return c.redirect(`/salon/${code.toUpperCase()}`);
  if (!est_code(code) || !(await salon(c, code).existe())) return c.redirect("/salon?erreur=introuvable");
  return afficher(c, "salon", "titre.salon", (t) => page_salon(t, code),
    ["nombres.js", "mode.js", "confettis.js", "manche.js", "salon.js"]);
});

// Connexion WebSocket d'un joueur, transmise au Durable Object du salon
app.get("/salon/:code/ws", async (c) => {
  const code = c.req.param("code");
  if (c.req.header("Upgrade")?.toLowerCase() !== "websocket") return c.text("WebSocket attendu", 426);
  // Seules les pages du site peuvent se connecter (un autre site ne peut pas jouer à la place du joueur)
  const origine = c.req.header("Origin");
  if (origine && new URL(origine).host !== new URL(c.req.url).host) return c.text("Origine refusée", 403);
  if (!est_code(code)) return c.text("Salon inconnu", 404);
  // Le joueur est celui du compte connecté : son identifiant et son pseudo sont donnés par le serveur
  const joueur = c.get("joueur")!;
  const url = new URL(c.req.url);
  url.searchParams.set("jeton", "compte-" + String(joueur.id).padStart(12, "0"));
  url.searchParams.set("pseudo", joueur.pseudo);
  const reponse = await salon(c, code).fetch(new Request(url.toString(), c.req.raw));
  // Réponse recopiée : celle du Durable Object ne peut pas être modifiée (en-têtes de sécurité ajoutés ensuite)
  return new Response(null, { status: reponse.status, webSocket: reponse.webSocket, headers: reponse.headers });
});

// Image de la manche en cours d'un salon (relayée : son adresse d'origine n'apparaît pas dans la page)
app.get("/salon/:code/image", async (c) => {
  const code = c.req.param("code");
  const numero = Number(c.req.query("m"));
  if (!est_code(code) || !Number.isInteger(numero)) return c.notFound();
  const adresse = await salon(c, code).image(numero);
  return adresse ? relayer_image(c, adresse) : c.notFound();
});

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
