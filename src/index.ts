// Qulture server: a Cloudflare Worker (Hono framework).
//
//   Pages  : /  /mode  /jeu  /fin  /faq  /profil
//   API    : POST /api/manche/debut   the image starts to depixelate (start of the timer)
//            POST /api/verifier       checks an answer -> {"bonne": true, "points": 873, "temps": 4.2}
//            POST /api/resultat       end of the round (won, lost, time out)
//            GET  /api/manche/image   image of the current round
//   Static files (public/) are served by Cloudflare before the worker: CSS, JS, images, sounds.

import { type Context, Hono } from "hono";
import { secureHeaders } from "hono/secure-headers";
import { details, type Env } from "./details";
import { choisir_langue, type Traduire, traducteur } from "./i18n";
import type { Langue } from "./types";
import {
  type Issue, type Partie, NB_MANCHES, T_TOTAL, VIES,
  ecrire_partie, lire_partie, nouvelle_partie, points, score,
} from "./partie";
import { lire_reglages, texte_filtres, tirer_oeuvre } from "./tirage";
import { page_accueil } from "./pages/accueil";
import { page_faq } from "./pages/faq";
import { page_fin } from "./pages/fin";
import { page_aucune_oeuvre, page_jeu } from "./pages/jeu";
import { cadre, type Page } from "./pages/layout";
import { page_mode } from "./pages/mode";
import { page_profil } from "./pages/profil";
import { prechauffer, verifier_reponse } from "./validation/catalogue";

// The names of all the works are prepared when the worker starts, not during a request
prechauffer();

const app = new Hono<{ Bindings: Env }>();

app.use(secureHeaders({ crossOriginEmbedderPolicy: false, crossOriginResourcePolicy: false }));

// Renders a page in the common frame
type Contenu = (t: Traduire, langue: Langue) => string;
function afficher(c: Context, page: Page, cle_titre: string, contenu: Contenu, scripts: string[] = []) {
  const langue = choisir_langue(c);
  const t = traducteur(langue);
  c.header("Cache-Control", "no-store");
  return c.html(cadre({ t, langue, titre: t(cle_titre), page, url: new URL(c.req.url), scripts, contenu: contenu(t, langue) }));
}

// ---------- Simple pages ----------
app.get("/", (c) => afficher(c, "accueil", "titre.accueil", page_accueil, ["apercu.js", "appel.js"]));
app.get("/mode", (c) => afficher(c, "mode", "titre.mode", page_mode, ["mode.js", "appel.js"]));
app.get("/faq", (c) => afficher(c, "faq", "titre.faq", page_faq));
app.get("/profil", (c) => afficher(c, "profil", "titre.profil", page_profil, ["stats.js", "profil.js", "appel.js"]));

// Addresses of the PHP version (old links, bookmarks): same page at its new address
const ANCIENNES: Record<string, string> = {
  "/index.php": "/", "/mode.php": "/mode", "/jeu.php": "/jeu", "/fin.php": "/fin", "/faq.php": "/faq", "/profil.php": "/profil",
};
for (const [ancienne, nouvelle] of Object.entries(ANCIENNES)) {
  app.get(ancienne, (c) => c.redirect(nouvelle + new URL(c.req.url).search, 301));
}

// ---------- Game ----------
app.get("/jeu", async (c) => {
  const params = new URL(c.req.url).searchParams;
  const filtres = texte_filtres(params);
  let partie = await lire_partie(c);
  if (params.has("nouvelle") || !partie || partie.filtres !== filtres) partie = nouvelle_partie(filtres);

  let derniere = partie.manches.at(-1);
  // The 10 rounds are played: to the end screen
  if (partie.manches.length >= NB_MANCHES && derniere?.issue !== null) return c.redirect("/fin");

  if (!derniere || derniere.issue !== null) {
    // New round (a reload keeps the unfinished round)
    const id = tirer_oeuvre(lire_reglages(params), partie.manches.map((m) => m.id));
    if (id === null) {
      // No more works for these settings: the game stops here
      if (partie.manches.length > 0) {
        await ecrire_partie(c, partie);
        return c.redirect("/fin");
      }
      return afficher(c, "mode", "titre.jouer", page_aucune_oeuvre);
    }
    derniere = { id, issue: null, points: 0, temps: null, trouvee: false, cree: Date.now(), debut: null, erreurs: 0 };
    partie.manches.push(derniere);
  }
  await ecrire_partie(c, partie);

  const oeuvre = (await details(c.env, [derniere.id])).get(derniere.id)!;
  const numero = partie.manches.length;
  const lien_suivant = numero >= NB_MANCHES ? "/fin" : "/jeu" + (filtres ? "?" + filtres : "");
  const score_avant = score(partie);
  return afficher(c, "mode", "titre.jouer",
    (t, langue) => page_jeu(t, langue, { oeuvre, numero, score: score_avant, lien_suivant }),
    ["stats.js", "confettis.js", "jeu.js"]);
});

app.get("/fin", async (c) => {
  const partie = await lire_partie(c);
  const manches = (partie?.manches ?? []).filter((m) => m.issue !== null);
  if (!partie || manches.length === 0) return c.redirect("/mode");   // no game: back to the mode choice
  const oeuvres = await details(c.env, manches.map((m) => m.id));
  const lien_rejouer = "/jeu?" + (partie.filtres ? partie.filtres + "&" : "") + "nouvelle=1";
  return afficher(c, "mode", "titre.fin", (t, langue) => page_fin(t, langue, { manches, oeuvres, lien_rejouer }),
    ["stats.js", "fin.js"]);
});

// ---------- Game API (called by assets/js/jeu.js) ----------

// Round in progress (not finished) of the game in the cookie
async function manche_en_cours(c: Context) {
  const partie = await lire_partie(c);
  const manche = partie?.manches.at(-1);
  return partie && manche && manche.issue === null ? { partie, manche } : null;
}

app.post("/api/manche/debut", async (c) => {
  const en_cours = await manche_en_cours(c);
  if (!en_cours) return c.json({ ok: false });
  en_cours.manche.debut ??= Date.now();   // only the first time (a reload does not restart the timer)
  await ecrire_partie(c, en_cours.partie);
  return c.json({ ok: true });
});

app.post("/api/verifier", async (c) => {
  const formulaire = await c.req.parseBody();
  const reponse = String(formulaire.reponse ?? "").trim();
  const en_cours = await manche_en_cours(c);
  if (!en_cours || reponse === "" || reponse.length > 400) return c.json({ bonne: false });
  const { partie, manche } = en_cours;

  // Time of the answer, measured by the server since the start of the round. The time measured by the
  // browser is kept if it is close (the network delay is not counted against the player), never more
  // than 1 s better: sending a false time does not pay.
  const ecoule = (Date.now() - (manche.debut ?? manche.cree)) / 1000;
  if (manche.trouvee || manche.erreurs >= VIES || ecoule > T_TOTAL + 5) return c.json({ bonne: false });
  const temps_client = Number(formulaire.temps);
  const temps = Number.isFinite(temps_client) && temps_client <= ecoule + 1 && temps_client >= ecoule - 1
    ? temps_client : Math.max(0, ecoule - 1);

  const bonne = verifier_reponse(manche.id, reponse);
  if (bonne) {
    manche.trouvee = true;
    manche.temps = Math.round(Math.min(temps, T_TOTAL) * 10) / 10;
    manche.points = points(temps);
  } else {
    manche.erreurs++;
  }
  await ecrire_partie(c, partie);
  return c.json(bonne ? { bonne, points: manche.points, temps: manche.temps } : { bonne });
});

app.post("/api/resultat", async (c) => {
  const formulaire = await c.req.parseBody();
  const en_cours = await manche_en_cours(c);
  if (!en_cours) return c.json({ ok: false, erreur: "No round in progress." });
  const { partie, manche } = en_cours;
  const issue = String(formulaire.issue ?? "") as Issue;
  if (!["gagne", "perdu", "temps"].includes(issue)) return c.json({ ok: false, erreur: "Unknown outcome." });
  // A round is only won if /api/verifier accepted an answer (points and time were set there)
  if (issue === "gagne" && !manche.trouvee) return c.json({ ok: false, erreur: "No right answer checked." });
  manche.issue = issue;
  if (issue !== "gagne") {
    manche.points = 0;
    const temps = Number(formulaire.temps);
    manche.temps = Number.isFinite(temps) ? Math.round(Math.min(Math.max(temps, 0), 600) * 10) / 10 : 0;
  }
  await ecrire_partie(c, partie);
  return c.json({ ok: true });
});

// Image of the current round, relayed by the server: its real address (which gives the title away) is
// never in the page, and the game can read its pixels (same site). Kept in Cloudflare's cache.
app.get("/api/manche/image", async (c) => {
  const partie: Partie | null = await lire_partie(c);
  const manche = partie?.manches.at(-1);
  if (!manche) return c.notFound();
  const oeuvre = (await details(c.env, [manche.id])).get(manche.id);
  if (!oeuvre) return c.notFound();

  const cache = caches.default;
  const cle = new Request(oeuvre.image);
  let image = await cache.match(cle);
  if (!image) {
    const origine = await fetch(oeuvre.image, { headers: { "User-Agent": "Qulture/2.0 (+https://github.com/Trix923/Qulture)" } });
    if (!origine.ok) return c.body(null, 502);
    image = new Response(origine.body, {
      headers: { "Content-Type": origine.headers.get("Content-Type") ?? "image/jpeg", "Cache-Control": "public, max-age=2592000" },
    });
    c.executionCtx.waitUntil(cache.put(cle, image.clone()));
  }
  // The browser must not keep it under this address: it changes at every round
  return new Response(image.body, {
    headers: { "Content-Type": image.headers.get("Content-Type") ?? "image/jpeg", "Cache-Control": "private, no-store" },
  });
});

// Detail files of the works: read by the worker only
app.get("/_d/*", (c) => c.notFound());

app.notFound((c) => {
  c.status(404);
  return afficher(c, null, "erreur.titre", (t) => `
<section class="hero py-5"><div class="container text-center">
  <h1 class="display-6 fw-bold mb-3">${t("erreur.titre")}</h1>
  <p class="text-body-secondary mb-4">${t("erreur.texte")}</p>
  <a href="/" class="btn btn-primary btn-lg">${t("nav.accueil")}</a>
</div></section>`);
});

export default app;
