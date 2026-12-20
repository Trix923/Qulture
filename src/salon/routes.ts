// Pages et connexions du multijoueur (montées sur /salon dans index.ts) :
//   GET  /salon              créer ou rejoindre un salon
//   POST /salon/creer        nouveau salon (code au hasard), puis vers sa page
//   POST /salon/public       partie publique : un salon public qui a de la place (ou un nouveau)
//   GET  /salon/rejoindre    formulaire "Rejoindre" (?code=abcd), vers la page du salon
//   GET  /salon/CODE         le salon (salle d'attente, manches, classement)
//   GET  /salon/CODE/ws      connexion WebSocket du joueur, transmise au Durable Object du salon
//   GET  /salon/CODE/image   image de la manche en cours
//   GET  /salon/CODE/vignette?m=N   petite image de la N-ième œuvre (écran de fin)

import { type Context, Hono } from "hono";
import { afficher } from "../afficher";
import type { Variables } from "../comptes/session";
import type { Env } from "../env";
import { lire_image } from "../images";
import { page_salon, page_salons } from "../pages/salon";
import { lire_popularite } from "../popularite";
import { comptes } from "../comptes/session";
import { pionnier } from "../comptes/logique";

export const routes_salon = new Hono<{ Bindings: Env; Variables: Variables }>();

// Code d'un salon : 4 lettres, sans I ni O (qu'on confond avec 1 et 0)
const LETTRES_CODE = "ABCDEFGHJKLMNPQRSTUVWXYZ";
const est_code = (code: string) => code.length === 4 && [...code].every((l) => LETTRES_CODE.includes(l));
const salon = (c: Context<{ Bindings: Env; Variables: Variables }>, code: string) => c.env.SALONS.get(c.env.SALONS.idFromName(code));

routes_salon.get("/", (c) => {
  const erreur = c.req.query("erreur");
  return afficher(c, "salon", "titre.salon", (t) => page_salons(t, erreur === "introuvable" || erreur === "creation" ? erreur : null),
    ["salons.js", "appel.js"]);
});

// Nouveau salon : un code au hasard, en évitant ceux déjà pris
routes_salon.post("/creer", async (c) => {
  for (let essai = 0; essai < 10; essai++) {
    const code = Array.from(crypto.getRandomValues(new Uint8Array(4)), (n) => LETTRES_CODE[n % LETTRES_CODE.length]).join("");
    if (await salon(c, code).creer(code)) return c.redirect(`/salon/${code}`, 303);
  }
  return c.redirect("/salon?erreur=creation", 303);
});

// Partie publique : un salon public qui a de la place, sinon un nouveau
routes_salon.post("/public", async (c) => {
  const presence = c.env.PRESENCE.get(c.env.PRESENCE.idFromName("presence"));
  for (let essai = 0; essai < 3; essai++) {
    const code = await presence.trouver_public();
    if (!code) break;
    if (await salon(c, code).existe()) return c.redirect(`/salon/${code}`, 303);
    await presence.signaler_public(code, 0, "attente", true);   // salon effacé entre-temps : oublié
  }
  for (let essai = 0; essai < 10; essai++) {
    const code = Array.from(crypto.getRandomValues(new Uint8Array(4)), (n) => LETTRES_CODE[n % LETTRES_CODE.length]).join("");
    if (await salon(c, code).creer(code, true)) return c.redirect(`/salon/${code}`, 303);
  }
  return c.redirect("/salon?erreur=creation", 303);
});

routes_salon.get("/rejoindre", (c) => c.redirect(`/salon/${encodeURIComponent((c.req.query("code") ?? "").trim().toUpperCase())}`));

routes_salon.get("/:code", async (c) => {
  const code = c.req.param("code");
  if (code !== code.toUpperCase() && est_code(code.toUpperCase())) return c.redirect(`/salon/${code.toUpperCase()}`);
  if (!est_code(code) || !(await salon(c, code).existe())) return c.redirect("/salon?erreur=introuvable");
  const pop = await lire_popularite(c.env);
  return afficher(c, "salon", "titre.salon", (t) => page_salon(t, code, pop),
    ["nombres.js", "reglages.js", "confettis.js", "manche.js", "salon.js", "appel.js"]);
});

routes_salon.get("/:code/ws", async (c) => {
  const code = c.req.param("code");
  if (c.req.header("Upgrade")?.toLowerCase() !== "websocket") return c.text("WebSocket attendu", 426);
  // Seules les pages du site peuvent se connecter (un autre site ne peut pas jouer à la place du joueur)
  const origine = c.req.header("Origin");
  if (origine && new URL(origine).host !== new URL(c.req.url).host) return c.text("Origine refusée", 403);
  if (!est_code(code)) return c.text("Salon inconnu", 404);
  // Le joueur est celui du compte connecté : son identifiant, son pseudo et sa photo sont donnés par le serveur,
  // jamais par la page
  const joueur = c.get("joueur")!;
  const url = new URL(c.req.url);
  url.searchParams.set("jeton", "compte-" + String(joueur.id).padStart(12, "0"));
  url.searchParams.set("pseudo", joueur.pseudo);
  if (joueur.photo) url.searchParams.set("photo", joueur.photo);
  else url.searchParams.delete("photo");
  // Badges du joueur (affichés à côté de son pseudo dans le salon) : Pionnier pour les comptes de la bêta
  const cree = await comptes(c.env).inscription(joueur.id).catch(() => null);
  url.searchParams.set("badges", cree !== null && pionnier(cree) ? "pionnier" : "");
  const reponse = await salon(c, code).fetch(new Request(url.toString(), c.req.raw));
  // Réponse recopiée : celle du Durable Object ne peut pas être modifiée (en-têtes de sécurité ajoutés ensuite)
  return new Response(null, { status: reponse.status, webSocket: reponse.webSocket, headers: reponse.headers });
});

routes_salon.get("/:code/image", async (c) => {
  const code = c.req.param("code");
  const numero = Number(c.req.query("m"));
  if (!est_code(code) || !Number.isInteger(numero)) return c.notFound();
  const adresse = await salon(c, code).image(numero);
  return adresse ? relayer_image(c, adresse) : c.notFound();
});

routes_salon.get("/:code/vignette", async (c) => {
  const code = c.req.param("code");
  const numero = Number(c.req.query("m"));
  if (!est_code(code) || !Number.isInteger(numero)) return c.notFound();
  const adresse = await salon(c, code).vignette(numero);
  return adresse ? relayer_image(c, adresse) : c.notFound();
});

// Relaie une image (gardée dans le cache de Cloudflare), sous une adresse qui ne dit rien de l'œuvre
async function relayer_image(c: Context, adresse: string): Promise<Response> {
  const image = await lire_image(c.env as Env, adresse, (p) => c.executionCtx.waitUntil(p));
  // Site d'origine injoignable : le jeu réessaie une fois (le salon a déjà remplacé une œuvre sans image)
  if (!image) return c.body(null, 502);
  // Le navigateur ne doit pas la garder sous cette adresse : elle change à chaque manche
  return new Response(image.body, {
    headers: { "Content-Type": image.headers.get("Content-Type") ?? "image/jpeg", "Cache-Control": "private, no-store" },
  });
}
