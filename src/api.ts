// API du jeu, appelée par assets/js/jeu.js pendant une manche :
//   POST /api/manche/debut   l'image commence à se dépixelliser (départ du chrono)
//   POST /api/verifier       vérifie une réponse -> {"bonne": true, "points": 873, "temps": 4.2}
//   POST /api/resultat       fin de la manche (gagnée, perdue, temps écoulé)
//   GET  /api/manche/image   image de la manche en cours (solo)

import { type Context, Hono } from "hono";
import { type Variables, comptes } from "./comptes/session";
import { details } from "./details";
import type { Env } from "./env";
import { CATEGORIES, INDEX } from "./donnees";
import { type Issue, ecrire_partie, lire_partie, ouverte, points, temps_reponse } from "./partie";
import { verifier_reponse } from "./validation/catalogue";

export const api = new Hono<{ Bindings: Env; Variables: Variables }>();

const ISSUES: Issue[] = ["gagne", "perdu", "temps"];
const arrondi = (secondes: number) => Math.round(secondes * 10) / 10;

// Manche en cours (pas encore terminée) de la partie du cookie
async function manche_en_cours(c: Context) {
  const partie = await lire_partie(c);
  const manche = partie?.manches.at(-1);
  return partie && manche && manche.issue === null ? { partie, manche } : null;
}

api.post("/manche/debut", async (c) => {
  const en_cours = await manche_en_cours(c);
  if (!en_cours) return c.json({ ok: false });
  if (en_cours.manche.debut === null) {   // seulement la première fois : recharger ne relance pas le chrono
    en_cours.manche.debut = Date.now();
    await ecrire_partie(c, en_cours.partie);
  }
  return c.json({ ok: true });
});

api.post("/verifier", async (c) => {
  const formulaire = await c.req.parseBody();
  const reponse = String(formulaire.reponse ?? "").trim();
  const en_cours = await manche_en_cours(c);
  const maintenant = Date.now();
  if (!en_cours || !ouverte(en_cours.manche, maintenant) || reponse === "" || reponse.length > 400) {
    return c.json({ bonne: false });
  }
  const { partie, manche } = en_cours;

  const bonne = verifier_reponse(manche.id, reponse);
  if (bonne) {
    const temps = temps_reponse(manche, Number(formulaire.temps), maintenant);
    manche.trouvee = true;
    manche.temps = arrondi(temps);
    manche.points = points(temps);
  } else {
    manche.erreurs++;
  }
  await ecrire_partie(c, partie);
  return c.json(bonne ? { bonne, points: manche.points, temps: manche.temps } : { bonne });
});

api.post("/resultat", async (c) => {
  const formulaire = await c.req.parseBody();
  const en_cours = await manche_en_cours(c);
  if (!en_cours) return c.json({ ok: false, erreur: "Aucune manche en cours." });
  const { partie, manche } = en_cours;
  const issue = String(formulaire.issue ?? "") as Issue;
  if (!ISSUES.includes(issue)) return c.json({ ok: false, erreur: "Issue inconnue." });
  // Une manche n'est gagnée que si /api/verifier a accepté une réponse (les points et le temps y sont fixés)
  if (issue === "gagne" && !manche.trouvee) return c.json({ ok: false, erreur: "Aucune bonne réponse vérifiée." });
  manche.issue = issue;
  if (issue !== "gagne") {
    const temps = Number(formulaire.temps);
    manche.points = 0;
    manche.temps = Number.isFinite(temps) ? arrondi(Math.min(Math.max(temps, 0), 600)) : 0;
  }
  await ecrire_partie(c, partie);
  // Statistiques du joueur (page Profil)
  await comptes(c.env).enregistrer_manche(partie.compte, CATEGORIES[INDEX.categorie[manche.id - 1]], issue === "gagne",
    issue === "gagne" ? manche.temps : null, manche.points, false);
  return c.json({ ok: true });
});

// Image de la manche en cours, relayée par le serveur : son adresse d'origine (qui donnerait le titre)
// n'apparaît jamais dans la page, et le jeu peut lire ses pixels (même site). Gardée dans le cache de Cloudflare.
api.get("/manche/image", async (c) => {
  const partie = await lire_partie(c);
  const manche = partie?.manches.at(-1);
  if (!manche) return c.notFound();
  const oeuvre = (await details(c.env, [manche.id])).get(manche.id);
  if (!oeuvre) return c.notFound();
  return relayer_image(c, oeuvre.image);
});

// Relaie une image (gardée dans le cache de Cloudflare), sous une adresse qui ne dit rien de l'œuvre.
// Aussi utilisé pour les manches multijoueur (index.ts).
export async function relayer_image(c: Context, adresse: string): Promise<Response> {
  const cache = caches.default;
  const cle = new Request(adresse);
  let image = await cache.match(cle);
  if (!image) {
    let origine: Response;
    try {
      origine = await fetch(adresse, { headers: { "User-Agent": "Qulture/2.0 (+https://github.com/Trix923/Qulture)" } });
    } catch {
      return c.body(null, 502);   // site d'origine injoignable : le jeu réessaie une fois, puis passe la manche
    }
    if (!origine.ok) return c.body(null, 502);
    image = new Response(origine.body, {
      headers: { "Content-Type": origine.headers.get("Content-Type") ?? "image/jpeg", "Cache-Control": "public, max-age=2592000" },
    });
    c.executionCtx.waitUntil(cache.put(cle, image.clone()));
  }
  // Le navigateur ne doit pas la garder sous cette adresse : elle change à chaque manche
  return new Response(image.body, {
    headers: { "Content-Type": image.headers.get("Content-Type") ?? "image/jpeg", "Cache-Control": "private, no-store" },
  });
}
