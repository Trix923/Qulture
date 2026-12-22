// Amis (voir amis.ts) : la fenêtre "Amis" (menu du compte, ouverte par-dessus la page), et son API.
//
//   GET  /amis                    la fenêtre : liste d'amis, demandes, discussion (assets/js/amis.js)
//   GET  /amis/liste              amis (avec où ils en sont : en ligne, dans un salon), demandes reçues et envoyées
//   GET  /amis/notifs             pastille du menu et invitations à proposer (assets/js/notifs-amis.js)
//   POST /amis/demander           {pseudo}       demande d'ami (ou acceptation, si l'autre l'avait déjà demandé)
//   POST /amis/repondre           {id, accepter} réponse à une demande reçue
//   POST /amis/retirer            {id}           retirer un ami, annuler une demande envoyée
//   GET  /amis/messages?avec=ID&apres=N          discussion avec un ami
//   POST /amis/envoyer            {avec, texte}  message à un ami
//   POST /amis/inviter            {avec, salon}  invitation dans un salon
//   POST /amis/vu                 {id}           invitation vue (rejointe ou ignorée)

import { Hono, type Context } from "hono";
import { afficher } from "../afficher";
import type { Env } from "../env";
import { page_amis } from "../pages/amis";
import type { StatutAmi } from "../presence";
import { comptes, type Variables } from "./session";

type Ctx = Context<{ Bindings: Env; Variables: Variables }>;
export const routes_amis = new Hono<{ Bindings: Env; Variables: Variables }>();

const presence = (c: Ctx) => c.env.PRESENCE.get(c.env.PRESENCE.idFromName("presence"));
const moi = (c: Ctx) => c.get("joueur")!.id;
// Du nouveau pour ces joueurs : leurs pages redemandent leurs notifications au prochain signal (src/presence.ts)
const prevenir = (c: Ctx, ...joueurs: number[]) => c.executionCtx.waitUntil(presence(c).noter_nouvelles(joueurs).catch(() => {}));
const entier = (v: unknown) => (typeof v === "number" && Number.isInteger(v) && v > 0 && v < 2 ** 31 ? v : null);

async function corps(c: Ctx): Promise<Record<string, unknown>> {
  try {
    const d = await c.req.json();
    return d && typeof d === "object" ? (d as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

// Réponses de l'API : jamais gardées en cache
routes_amis.use("/*", async (c, next) => {
  await next();
  c.header("Cache-Control", "no-store");
});

routes_amis.get("/", (c) => {
  const avec = Number(c.req.query("avec"));
  return afficher(c, "amis", "titre.amis", (t) => page_amis(t, entier(avec)), ["amis.js"]);
});

routes_amis.get("/liste", async (c) => {
  const liste = await comptes(c.env).amis(moi(c));
  const statuts: Record<number, StatutAmi> = liste.amis.length ? await presence(c).statuts(liste.amis.map((a) => a.id)) : {};
  return c.json({
    amis: liste.amis.map((a) => ({ ...a, statut: statuts[a.id]?.etat ?? null, salon: statuts[a.id]?.salon ?? null })),
    recues: liste.recues,
    envoyees: liste.envoyees,
  });
});

routes_amis.get("/notifs", async (c) => c.json(await comptes(c.env).notifications_amis(moi(c))));

routes_amis.post("/demander", async (c) => {
  const pseudo = (await corps(c)).pseudo;
  if (typeof pseudo !== "string" || pseudo.length > 40) return c.json({ ok: false, erreur: "introuvable" }, 400);
  if (!(await comptes(c.env).limiter("amis-demande:" + moi(c), 30, 3600_000))) return c.json({ ok: false, erreur: "trop_vite" }, 429);
  const r = await comptes(c.env).demander_ami(moi(c), pseudo);
  if (r.ok) prevenir(c, moi(c), r.joueur.id);
  return c.json(r);
});

routes_amis.post("/repondre", async (c) => {
  const d = await corps(c);
  const id = entier(d.id);
  if (!id) return c.json({ ok: false, erreur: "id" }, 400);
  const r = await comptes(c.env).repondre_ami(moi(c), id, d.accepter === true);
  if (r.ok) prevenir(c, moi(c));
  return c.json(r);
});

routes_amis.post("/retirer", async (c) => {
  const id = entier((await corps(c)).id);
  if (!id) return c.json({ ok: false, erreur: "id" }, 400);
  const r = await comptes(c.env).retirer_ami(moi(c), id);
  if (r.ok) prevenir(c, moi(c), id);   // (une demande annulée, des messages effacés : leur nombre change)
  return c.json(r);
});

routes_amis.get("/messages", async (c) => {
  const avec = Number(c.req.query("avec"));
  const apres = Number(c.req.query("apres") ?? 0);
  if (!entier(avec) || !Number.isInteger(apres) || apres < 0) return c.json({ ok: false, erreur: "id" }, 400);
  const r = await comptes(c.env).messages_ami(moi(c), avec, apres);
  if (r.ok && r.lus > 0) prevenir(c, moi(c));
  return c.json(r);
});

routes_amis.post("/envoyer", async (c) => {
  const d = await corps(c);
  const avec = entier(d.avec);
  if (!avec || typeof d.texte !== "string") return c.json({ ok: false, erreur: "id" }, 400);
  if (!(await comptes(c.env).limiter("amis-message:" + moi(c), 30, 60_000))) return c.json({ ok: false, erreur: "trop_vite" }, 429);
  const r = await comptes(c.env).envoyer_ami(moi(c), avec, d.texte, null);
  if (r.ok) prevenir(c, avec);
  return c.json(r);
});

// Invitation : seulement dans un salon qui existe
routes_amis.post("/inviter", async (c) => {
  const d = await corps(c);
  const avec = entier(d.avec);
  const salon = typeof d.salon === "string" ? d.salon : "";
  if (!avec || !/^[A-Z]{4}$/.test(salon)) return c.json({ ok: false, erreur: "id" }, 400);
  if (!(await comptes(c.env).limiter("amis-invitation:" + moi(c), 30, 600_000))) return c.json({ ok: false, erreur: "trop_vite" }, 429);
  const objet = c.env.SALONS.get(c.env.SALONS.idFromName(salon));
  if (!(await objet.existe())) return c.json({ ok: false, erreur: "salon" }, 404);
  const r = await comptes(c.env).envoyer_ami(moi(c), avec, "", salon);
  // Salon verrouillé par celui qui invite (l'hôte) : l'ami invité peut quand même entrer
  // (jeton d'un joueur dans un salon : "compte-<numéro>", voir salon/routes.ts)
  const jeton = (id: number) => "compte-" + String(id).padStart(12, "0");
  if (r.ok) {
    await objet.admettre(jeton(moi(c)), jeton(avec));
    prevenir(c, avec);
  }
  return c.json(r);
});

routes_amis.post("/vu", async (c) => {
  const id = entier((await corps(c)).id);
  if (id) {
    await comptes(c.env).invitation_vue(moi(c), id);
    prevenir(c, moi(c));
  }
  return c.json({ ok: true });
});
