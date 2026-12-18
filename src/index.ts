// Serveur de Qulture : un Worker Cloudflare (framework Hono).
//
//   Pages : /  /mode  /jeu  /fin  /faq  /profil
//   API   : /api/... (voir api.ts)
//   Les fichiers statiques (public/ : CSS, JS, images, sons) sont servis par Cloudflare avant le worker.

import { type Context, Hono } from "hono";
import { NONCE, secureHeaders } from "hono/secure-headers";
import { api } from "./api";
import { details, type Env } from "./details";
import { choisir_langue, type Traduire, traducteur } from "./i18n";
import {
  NB_MANCHES, VIES, cloturer_si_finie, ecoule, ecrire_partie, lire_partie, nouvelle_manche, nouvelle_partie, score,
} from "./partie";
import { lire_reglages, texte_filtres, tirer_oeuvre } from "./tirage";
import type { Langue } from "./types";
import { page_accueil } from "./pages/accueil";
import { page_erreur } from "./pages/erreur";
import { page_faq } from "./pages/faq";
import { page_fin } from "./pages/fin";
import { page_aucune_oeuvre, page_jeu } from "./pages/jeu";
import { cadre, type Page } from "./pages/layout";
import { page_mode } from "./pages/mode";
import { page_profil } from "./pages/profil";
import { prechauffer } from "./validation/catalogue";

// Les noms de toutes les œuvres sont préparés au démarrage du worker, pas pendant une requête
prechauffer();

const app = new Hono<{ Bindings: Env }>();

// Sites d'où viennent les images des œuvres (affichées sur l'écran de fin) : TMDB, TheGamesDB, AniList.
// À compléter si les données (data/) utilisent un jour d'autres sites.
const SITES_IMAGES = ["https://image.tmdb.org", "https://cdn.thegamesdb.net", "https://s4.anilist.co"];

// En-têtes de sécurité, dont la politique de contenu (CSP) : le navigateur refuse tout script qui ne vient
// pas du site, sauf les scripts écrits dans la page qui portent le nonce (nombre tiré au hasard à chaque
// page). Un texte malveillant glissé dans une page ne pourrait donc pas lancer de JavaScript.
app.use(secureHeaders({
  crossOriginEmbedderPolicy: false,
  crossOriginResourcePolicy: false,
  contentSecurityPolicy: {
    defaultSrc: ["'self'"],
    scriptSrc: ["'self'", NONCE],
    styleSrc: ["'self'", "'unsafe-inline'"],   // attributs style="..." (fond animé, cœurs, pastilles de points)
    imgSrc: ["'self'", "data:", ...SITES_IMAGES],
    mediaSrc: ["'self'"],
    fontSrc: ["'self'"],
    connectSrc: ["'self'"],
    objectSrc: ["'none'"],
    baseUri: ["'self'"],
    formAction: ["'self'"],
    frameAncestors: ["'self'"],
  },
}));

// Affiche une page dans le cadre commun (menu, pied de page, scripts)
type Contenu = (t: Traduire, langue: Langue) => string;
function afficher(c: Context, page: Page, cle_titre: string, contenu: Contenu, scripts: string[] = []) {
  const langue = choisir_langue(c);
  const t = traducteur(langue);
  c.header("Cache-Control", "no-store");
  const nonce = c.get("secureHeadersNonce") ?? "";
  return c.html(cadre({ t, langue, titre: t(cle_titre), page, url: new URL(c.req.url), scripts, nonce, contenu: contenu(t, langue) }));
}

// ---------- Pages simples ----------
app.get("/", (c) => afficher(c, "accueil", "titre.accueil", page_accueil, ["apercu.js", "appel.js"]));
app.get("/mode", (c) => afficher(c, "mode", "titre.mode", page_mode, ["nombres.js", "mode.js", "appel.js"]));
app.get("/faq", (c) => afficher(c, "faq", "titre.faq", page_faq));
app.get("/profil", (c) => afficher(c, "profil", "titre.profil", page_profil, ["stats.js", "profil.js", "appel.js"]));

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
    partie = nouvelle_partie(filtres);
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
    ["stats.js", "confettis.js", "jeu.js"]);
});

app.get("/fin", async (c) => {
  const partie = await lire_partie(c);
  const manches = (partie?.manches ?? []).filter((m) => m.issue !== null);
  if (!partie || manches.length === 0) return c.redirect("/mode");   // pas de partie : retour au choix du mode
  const oeuvres = await details(c.env, manches.map((m) => m.id));
  const lien_rejouer = "/jeu?" + (partie.filtres ? partie.filtres + "&" : "") + "nouvelle=1";
  return afficher(c, "mode", "titre.fin", (t, langue) => page_fin(t, langue, { manches, oeuvres, lien_rejouer }),
    ["stats.js", "fin.js"]);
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
