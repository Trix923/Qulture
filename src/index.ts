// Serveur de Qulture : un Worker Cloudflare (framework Hono).
//
//   Pages : /  /faq  /profil
//   Jouer : /salon  /salon/CODE (+ /ws, /image) : une partie se joue dans un salon, seul ou à plusieurs,
//           un Durable Object par salon (voir salon/)
//   Comptes : /connexion  /inscription  /compte... (voir comptes/routes.ts) ; jouer demande un compte
//   Amis : /amis (voir comptes/routes_amis.ts)
//   Les fichiers statiques (public/ : CSS, JS, images, sons) sont servis par Cloudflare avant le worker.

import { Hono } from "hono";
import { afficher } from "./afficher";
import { routes_amis } from "./comptes/routes_amis";
import { routes_comptes } from "./comptes/routes";
import { type Variables, comptes, exiger_compte, meme_origine, session } from "./comptes/session";
import { NONCE, secureHeaders } from "hono/secure-headers";
import type { Env } from "./env";
import { page_accueil } from "./pages/accueil";
import { lire_popularite } from "./popularite";
import { page_erreur } from "./pages/erreur";
import { page_faq } from "./pages/faq";
import { page_credits } from "./pages/layout";
import { page_legal } from "./pages/legal";
import { lignes_parties, page_profil } from "./pages/profil";
import { choisir_langue, traducteur } from "./i18n";
import { lire_image } from "./images";
import { routes_salon } from "./salon/routes";
import { prechauffer } from "./validation/catalogue";

// Les Durable Objects (salons, comptes) doivent être exportés par le worker (voir wrangler.jsonc)
export { SalonDO } from "./salon/objet";
export { ComptesDO } from "./comptes/objet";
export { PresenceDO } from "./presence";

// Les noms de toutes les œuvres sont préparés au démarrage du worker, pas pendant une requête
prechauffer();

const app = new Hono<{ Bindings: Env; Variables: Variables }>();

// En-têtes de sécurité, dont la politique de contenu (CSP) : le navigateur refuse tout script qui ne vient
// pas du site, sauf les scripts écrits dans la page qui portent le nonce (nombre tiré au hasard à chaque
// page). Un texte malveillant glissé dans une page ne pourrait donc pas lancer de JavaScript. Les images
// ne peuvent venir que du site (celles des œuvres sont relayées par le serveur).
app.use(secureHeaders({
  crossOriginEmbedderPolicy: false,
  crossOriginResourcePolicy: false,
  contentSecurityPolicy: {
    defaultSrc: ["'self'"],
    scriptSrc: ["'self'", NONCE],
    styleSrc: ["'self'", "'unsafe-inline'"],   // attributs style="..." (fond animé, cœurs, pastilles de points)
    imgSrc: ["'self'", "data:"],   // toutes les images passent par le site (œuvres relayées, photos de profil)
    mediaSrc: ["'self'"],
    fontSrc: ["'self'"],
    // WebSocket des salons : même site (écrit en entier, certains navigateurs ne comptent pas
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
app.get("/", async (c) => {
  const pop = await lire_popularite(c.env);
  return afficher(c, "accueil", "titre.accueil", (t) => page_accueil(t, pop), ["apercu.js", "appel.js"]);
});
app.get("/faq", (c) => afficher(c, "faq", "titre.faq", page_faq));
app.get("/credits", (c) => afficher(c, "credits", "pied.credits", page_credits));
// Personnes en ligne : le navigateur se signale (identifiant au hasard) et reçoit le nombre ; un joueur
// connecté peut aussi voir la liste des pseudos
const presence = (c: { env: Env }) => c.env.PRESENCE.get(c.env.PRESENCE.idFromName("presence"));
app.post("/en-ligne", async (c) => {
  const id = c.req.query("id") ?? "";
  if (!/^[a-z0-9]{16,40}$/.test(id)) return c.json({ erreur: "id" }, 400);
  c.header("Cache-Control", "no-store");
  // inactif : secondes depuis la dernière fois que la personne a touché au site (statut « absent » de ses amis)
  const inactif = Number(c.req.query("inactif") ?? 0);
  const ms = Number.isFinite(inactif) ? Math.min(Math.max(Math.round(inactif), 0), 86_400) * 1000 : 0;
  const joueur = c.get("joueur") ?? null;
  const { n, nouvelles } = await presence(c).signaler(id, joueur, Date.now(), ms, c.req.query("cache") === "1");
  if (!joueur) return c.json({ n });
  // Joueur connecté : ses notifications d'amis viennent avec (voir notifs-amis.js), mais seulement s'il y a du
  // nouveau depuis la version v que la page connaît : la base des comptes n'est pas interrogée toutes les 5 s
  const v = `${joueur.id}-${nouvelles}`;
  if (c.req.query("v") === v) return c.json({ n, v });
  const notifs = await comptes(c.env).notifications_amis(joueur.id).catch(() => null);
  return c.json(notifs ? { n, v, notifs } : { n, v: "" });   // (base injoignable : redemandé au prochain signal)
});
app.get("/en-ligne/liste", async (c) => {
  c.header("Cache-Control", "no-store");
  if (!c.get("joueur")) return c.json({ erreur: "connexion" }, 401);
  // Celui qui ouvre la liste se signale d'abord : il y figure toujours, même juste après une mise à jour
  // du site (qui vide la liste gardée en mémoire)
  const id = c.req.query("id") ?? "";
  if (/^[a-z0-9]{16,40}$/.test(id)) await presence(c).signaler(id, c.get("joueur") ?? null);
  return c.json(await presence(c).liste());
});
app.get("/legal", (c) => afficher(c, null, "titre.legal", (_t, langue) => page_legal(langue)));
// Profil : les statistiques du compte (enregistrées par le serveur)
app.get("/profil", async (c) => {
  const joueur = c.get("joueur")!;
  const [stats, infos] = await Promise.all([comptes(c.env).stats(joueur.id), comptes(c.env).infos(joueur.id)]);
  return afficher(c, "profil", "titre.profil", (t, langue) => page_profil(t, langue, stats, joueur, infos?.cree ?? null, { reseaux: infos?.fournisseurs ?? [] }),
    ["appel.js", "profil.js"]);
});

// Meilleur score (écran de fin d'une partie en solo : "Ton record", "Nouveau record !")
app.get("/profil/record", async (c) => {
  c.header("Cache-Control", "no-store");
  return c.json({ meilleur: await comptes(c.env).meilleur(c.get("joueur")!.id) });
});

// Profil : 10 parties de plus (bouton sous le tableau des dernières parties)
app.get("/profil/parties", async (c) => {
  c.header("Cache-Control", "no-store");
  const depuis = Number(c.req.query("depuis"));
  if (!Number.isInteger(depuis) || depuis < 0 || depuis > 1_000_000) return c.json({ erreur: "depuis" }, 400);
  const historique = await comptes(c.env).historique(c.get("joueur")!.id, depuis);
  return c.json({ lignes: lignes_parties(choisir_langue(c), historique), n: historique.length });
});

// Historique du profil : le déroulé d'une partie (ses œuvres, le temps et les points du joueur sur chacune),
// déplié sous sa ligne (assets/js/profil.js). Les parties sont visibles comme les profils : par tout joueur connecté.
// Parties enregistrées avant que les albums et les clubs aient un lien : la recherche de Wikipédia
const page_recherche = (o: { titre: string; annee: number | null; categorie: string }) => {
  const q = o.categorie === "album" ? `${o.titre} ${o.annee ?? ""} album` : o.categorie === "club" ? `${o.titre} football club` : null;
  return q ? `https://en.wikipedia.org/wiki/Special:Search?go=Go&search=${encodeURIComponent(q.replace(/\s+/g, " "))}` : null;
};

app.get("/profil/partie/:id", async (c) => {
  const id = Number(c.req.param("id"));
  const d = Number.isInteger(id) && id > 0 ? await comptes(c.env).partie(id) : null;
  if (!d) return c.json({ erreur: "introuvable" }, 404, { "Cache-Control": "no-store" });
  const t = traducteur(choisir_langue(c));
  // Une partie finie ne change plus : le navigateur garde son déroulé une heure (la langue est dans l'adresse)
  c.header("Cache-Control", "private, max-age=3600");
  return c.json({
    rang: d.rang,
    joueurs: d.joueurs,
    oeuvres: d.oeuvres.map((o, i) => ({
      titre: o.titre, annee: o.annee, categorie: t("type." + o.categorie), temps: o.temps, points: o.points,
      page: o.page && /^https:\/\//.test(o.page) ? o.page : page_recherche(o),
      // Vignette relayée par le site (les sites d'images n'acceptent pas toujours d'être affichés ailleurs)
      image: o.image ? `/profil/partie/${id}/vignette/${i + 1}` : null,
    })),
  });
});

app.get("/profil/partie/:id/vignette/:n", async (c) => {
  const id = Number(c.req.param("id")), n = Number(c.req.param("n"));
  const d = Number.isInteger(id) && id > 0 && Number.isInteger(n) && n > 0 ? await comptes(c.env).partie(id) : null;
  const adresse = d?.oeuvres[n - 1]?.image;
  if (!adresse) return c.notFound();
  const image = await lire_image(c.env, adresse, (p) => c.executionCtx.waitUntil(p));
  if (!image) return c.body(null, 502);
  // Toujours la même image à cette adresse : le navigateur peut la garder
  return new Response(image.body, {
    headers: { "Content-Type": image.headers.get("Content-Type") ?? "image/jpeg", "Cache-Control": "private, max-age=604800" },
  });
});

// Profil d'un autre joueur (/joueur/Pseudo) : ses statistiques, ouvertes par-dessus la page (superposition.js)
// depuis un salon, la liste des personnes en ligne ou la discussion
app.get("/joueur/:pseudo", async (c) => {
  // (le paramètre est déjà décodé par Hono : le décoder une 2e fois planterait sur un "%")
  const autre = await comptes(c.env).par_pseudo(c.req.param("pseudo").slice(0, 40));
  if (!autre) return c.notFound();
  if (c.get("joueur")?.id === autre.id) return c.redirect("/profil");
  const [stats, relation, statuts] = await Promise.all([comptes(c.env).stats(autre.id),
    comptes(c.env).relation(c.get("joueur")!.id, autre.id), presence(c).statuts([autre.id])]);
  return afficher(c, null, "titre.profil", (t, langue) => page_profil(t, langue, stats, autre, autre.cree, {
    public: true, adresse_parties: `/joueur/${encodeURIComponent(autre.pseudo)}/parties`, relation,
    statut: statuts[autre.id]?.etat ?? "hors_ligne",
  }), ["appel.js", "profil.js"]);
});
// Statut d'un joueur (point sur son profil, remis à jour par profil.js) : par son numéro, pour ne pas chercher
// son pseudo dans la base des comptes à chaque fois
app.get("/joueur/:id{[0-9]+}/statut", async (c) => {
  c.header("Cache-Control", "no-store");
  const id = Number(c.req.param("id"));
  const statuts = await presence(c).statuts([id]);
  return c.json({ statut: statuts[id]?.etat ?? "hors_ligne" });
});
app.get("/joueur/:pseudo/parties", async (c) => {
  c.header("Cache-Control", "no-store");
  const depuis = Number(c.req.query("depuis"));
  if (!Number.isInteger(depuis) || depuis < 0 || depuis > 1_000_000) return c.json({ erreur: "depuis" }, 400);
  const autre = await comptes(c.env).par_pseudo(c.req.param("pseudo").slice(0, 40));
  if (!autre) return c.json({ erreur: "joueur" }, 404);
  const historique = await comptes(c.env).historique(autre.id, depuis);
  return c.json({ lignes: lignes_parties(choisir_langue(c), historique), n: historique.length });
});

// Anciennes adresses du jeu solo : on joue maintenant dans un salon (seul ou à plusieurs)
for (const ancienne of ["/mode", "/jeu", "/fin"]) app.get(ancienne, (c) => c.redirect("/salon", 301));

// ---------- Amis : liste, demandes, discussion, invitations (voir comptes/routes_amis.ts) ----------
app.route("/amis", routes_amis);

// ---------- Jouer : les salons (voir salon/routes.ts) ----------
app.route("/salon", routes_salon);

// Fichiers de détail des œuvres et images servies par Qulture (drapeaux) : lus par le worker seulement
app.get("/_d/*", (c) => c.notFound());
app.get("/_i/*", (c) => c.notFound());

app.notFound((c) => {
  c.status(404);
  return afficher(c, null, "erreur.titre", (t) => page_erreur(t, "erreur.titre", "erreur.texte"));
});

app.onError((erreur, c) => {
  console.error(erreur);
  c.status(500);
  return afficher(c, null, "erreur.serveur_titre", (t) => page_erreur(t, "erreur.serveur_titre", "erreur.serveur_texte"));
});

export default app;
