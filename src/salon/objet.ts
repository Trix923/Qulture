// Un salon multijoueur = un Durable Object Cloudflare : une petite instance unique par code de salon, qui garde
// l'état de la partie (dans son stockage) et les connexions WebSocket des joueurs.
//
// Les connexions utilisent l'« hibernation » : entre deux messages, l'objet peut être déchargé de la mémoire
// sans couper les joueurs (et sans rien coûter) ; il est rechargé au message suivant ou à son alarme
// (fin de manche, manche suivante, effacement d'un salon abandonné).
//
// Messages des joueurs (JSON) :
//   {type: "reglages", filtres}   l'hôte change les réglages ("type=film&niveau=connu&...")
//   {type: "lancer"}              l'hôte lance la partie
//   {type: "reponse", texte, temps}
//   {type: "passer"}              l'hôte passe l'écran de résultat
//   {type: "attente"}             l'hôte ramène tout le monde dans la salle d'attente
//   {type: "chat", texte}         un message dans la discussion de la salle d'attente
//   {type: "exclure", joueur}     l'hôte exclut un joueur (identifiant public)
//   {type: "hote", joueur}        l'hôte donne son rôle à un autre joueur
//   {type: "verrou", ferme}       l'hôte verrouille (true) ou rouvre (false) le salon
// Messages envoyés :
//   {type: "etat", salon, maintenant, oeuvre?, oeuvres?}   à chaque changement, la vue de chaque joueur
//   {type: "verdict", bonne, points, temps, vies}          réponse à {type: "reponse"}
//   {type: "chat", message}                               un nouveau message de la discussion, à tous
//   {type: "erreur", erreur}

import { DurableObject } from "cloudflare:workers";
import { details } from "../details";
import type { Env } from "../env";
import { lire_image } from "../images";
import { traducteur } from "../i18n";
import { autres_titres, miniature, nom_categorie, nom_createurs, resume_oeuvre, source_oeuvre, texte_autres_titres } from "../pages/oeuvre";
import { CATEGORIES, INDEX } from "../donnees";
import type { ResultatManche } from "../comptes/logique";
import type { DetailOeuvre, Langue } from "../types";
import {
  type EtatSalon, a_participe, abandonne, admettre, arriver, avancer, changer_reglages, creer_salon, ecrire, exclure, lancer, nommer_hote, verrouiller, manche_actuelle, mettre_a_jour,
  partir, passer, prochain_reveil, remplacer_oeuvre, repondre, retour_attente, vue,
} from "./regles";

interface Attache {
  jeton: string;
  langue: Langue;
}

const TAILLE_MAX_MESSAGE = 4000;
const INTERVALLE_REPONSES = 100;   // ms minimum entre deux réponses d'un même joueur (on peut enchaîner)
const CHAT_RAFALE = 5;             // discussion : 5 messages au plus...
const CHAT_PERIODE = 10_000;       // ... par tranche de 10 secondes, pour chaque joueur

export class SalonDO extends DurableObject<Env> {
  private etat: EtatSalon | null = null;
  private derniere_reponse = new Map<string, number>();
  private image_verifiee = "";       // "numéro:œuvre" de la dernière manche dont l'image a été vérifiée
  private en_panne: number[] = [];   // œuvres dont l'image n'a pas répondu (pour ne pas les retirer)
  private remplacements = new Map<number, number>();   // numéro de manche -> œuvres déjà remplacées
  private envois_chat = new Map<string, number[]>();

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => {
      this.etat = (await ctx.storage.get<EtatSalon>("etat")) ?? null;
      if (this.etat) mettre_a_jour(this.etat);
    });
    // Les "ping" des navigateurs (toutes les 30 s, pour garder la connexion ouverte) reçoivent leur "pong"
    // sans réveiller l'objet
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('{"type":"ping"}', '{"type":"pong"}'));
  }

  // ---------- Appelé par le worker ----------

  // Crée le salon ; false si ce code est déjà pris par un salon encore utilisé
  async creer(code: string, publique = false): Promise<boolean> {
    const maintenant = Date.now();
    if (this.etat && !abandonne(this.etat, maintenant)) return false;
    this.etat = creer_salon(code, maintenant, publique);
    await this.sauver();
    if (publique) this.signaler_public();
    return true;
  }

  // Salon public : son nombre de joueurs et sa phase, pour la recherche de partie (src/presence.ts) ; envoyés
  // seulement quand ils changent (pas à chaque réponse d'un joueur)
  private public_signale = "";
  private signaler_public(ferme = false) {
    const etat = this.etat;
    if (!etat?.publique) return;
    const joueurs = etat.joueurs.filter((j) => j.connecte).length;
    const cle = `${joueurs} ${etat.phase} ${etat.manches.length} ${ferme}`;
    if (cle === this.public_signale) return;
    this.public_signale = cle;
    const stub = this.env.PRESENCE.get(this.env.PRESENCE.idFromName("presence"));
    this.ctx.waitUntil(stub.signaler_public(etat.code, joueurs, etat.phase, ferme).catch(() => {}));
  }

  // Joueurs connectés au salon, pour le compteur « en ligne » (src/presence.ts) : envoyés seulement quand la
  // liste change. Le jeton d'un joueur est "compte-<numéro du compte>".
  private liste_signalee = "";
  private signaler_presence(ferme = false) {
    const etat = this.etat;
    if (!etat) return;
    const joueurs = ferme ? [] : etat.joueurs.filter((j) => j.connecte).map((j) => ({
      id: Number(/^compte-(\d+)$/.exec(j.jeton)?.[1] ?? NaN), pseudo: j.pseudo, photo: j.photo ?? null,
    })).filter((j) => Number.isFinite(j.id));
    const cle = JSON.stringify(joueurs);
    if (cle === this.liste_signalee) return;
    this.liste_signalee = cle;
    const stub = this.env.PRESENCE.get(this.env.PRESENCE.idFromName("presence"));
    this.ctx.waitUntil(stub.signaler_salon(etat.code, joueurs).catch(() => {}));
  }

  async existe(): Promise<boolean> {
    return this.etat !== null && !abandonne(this.etat, Date.now());
  }

  // Invitation d'un ami (src/comptes/routes_amis.ts) : si l'hôte invite dans son salon verrouillé, l'ami peut entrer
  async admettre(jeton_hote: string, jeton: string): Promise<void> {
    if (!this.etat || !this.etat.admis || admettre(this.etat, jeton_hote, jeton).ok === false) return;
    await this.sauver();
  }

  // Adresse d'origine de l'image de la manche numero (relayée par le worker, jamais donnée au navigateur)
  async image(numero: number): Promise<string | null> {
    const etat = this.etat;
    if (!etat || etat.phase === "attente" || etat.manches.length !== numero) return null;
    const oeuvre = (await details(this.env, [manche_actuelle(etat)!.id])).get(manche_actuelle(etat)!.id);
    return oeuvre?.image ?? null;
  }

  // Vignette d'une œuvre déjà révélée (écran de fin) : adresse de sa petite image
  async vignette(numero: number): Promise<string | null> {
    const etat = this.etat;
    if (!etat || etat.phase !== "fin" || numero < 1 || numero > etat.manches.length) return null;
    const id = etat.manches[numero - 1].id;
    const oeuvre = (await details(this.env, [id])).get(id);
    return oeuvre ? miniature(oeuvre.image) : null;
  }

  // Connexion d'un joueur (WebSocket) : /salon/CODE/ws?jeton=...&pseudo=...&photo=...&lang=fr
  async fetch(requete: Request): Promise<Response> {
    const url = new URL(requete.url);
    const jeton = url.searchParams.get("jeton") ?? "";
    const pseudo = url.searchParams.get("pseudo") ?? "";
    const photo = url.searchParams.get("photo");
    const badges = (url.searchParams.get("badges") ?? "").split(",").filter(Boolean);
    const langue: Langue = url.searchParams.get("lang") === "en" ? "en" : "fr";
    const [client, serveur] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(serveur);
    serveur.serializeAttachment({ jeton, langue } satisfies Attache);

    const etat = this.etat;
    const resultat = etat ? arriver(etat, jeton, pseudo, Date.now(), photo, badges) : { ok: false as const, erreur: "introuvable" };
    if (!resultat.ok) {
      serveur.serializeAttachment(null);
      serveur.send(JSON.stringify({ type: "erreur", erreur: resultat.erreur }));
      serveur.close(4000, resultat.erreur);
    } else {
      // Le même joueur dans un autre onglet : l'ancienne connexion est fermée
      for (const ws of this.ctx.getWebSockets()) {
        if (ws !== serveur && (ws.deserializeAttachment() as Attache | null)?.jeton === jeton) {
          ws.send(JSON.stringify({ type: "erreur", erreur: "autre_onglet" }));
          ws.serializeAttachment(null);
          ws.close(4001, "autre_onglet");
        }
      }
      await this.apres_changement();
    }
    return new Response(null, { status: 101, webSocket: client });
  }

  // ---------- Messages des joueurs ----------

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer) {
    const attache = ws.deserializeAttachment() as Attache | null;
    const etat = this.etat;
    if (!attache || !etat || typeof message !== "string" || message.length > TAILLE_MAX_MESSAGE) return;
    let donnees: Record<string, unknown>;
    try {
      donnees = JSON.parse(message);
    } catch {
      return;
    }
    const maintenant = Date.now();
    // Retour sur l'onglet : le navigateur redemande l'heure du serveur (son horloge a pu changer entre-temps)
    if (donnees.type === "heure") {
      ws.send(JSON.stringify({ type: "heure", maintenant }));
      return;
    }
    const { jeton } = attache;
    let resultat: { ok: boolean; erreur?: string };

    switch (donnees.type) {
      case "reglages":
        resultat = changer_reglages(etat, jeton, String(donnees.filtres ?? ""));
        break;
      case "lancer":
        resultat = lancer(etat, jeton, maintenant);
        break;
      case "passer":
        resultat = passer(etat, jeton, maintenant);
        break;
      case "attente":
        resultat = retour_attente(etat, jeton);
        break;
      case "reponse": {
        // Pas plus de 4 réponses par seconde (on ne devine pas en essayant des milliers de titres)
        if (maintenant - (this.derniere_reponse.get(jeton) ?? 0) < INTERVALLE_REPONSES) return;
        this.derniere_reponse.set(jeton, maintenant);
        const r = repondre(etat, jeton, String(donnees.texte ?? ""), Number(donnees.temps), maintenant);
        if (r.ok) ws.send(JSON.stringify({ type: "verdict", ...r.verdict }));
        resultat = r;
        break;
      }
      case "exclure": {
        const r = exclure(etat, jeton, String(donnees.joueur ?? ""), maintenant);
        if (r.ok) {
          // Sa connexion est coupée, avec un message qui lui explique pourquoi
          for (const autre of this.ctx.getWebSockets()) {
            if ((autre.deserializeAttachment() as Attache | null)?.jeton !== r.jeton) continue;
            autre.send(JSON.stringify({ type: "erreur", erreur: "exclu" }));
            autre.serializeAttachment(null);
            autre.close(4002, "exclu");
          }
        }
        resultat = r;
        break;
      }
      case "hote":
        resultat = nommer_hote(etat, jeton, String(donnees.joueur ?? ""));
        break;
      case "verrou":
        resultat = verrouiller(etat, jeton, donnees.ferme === true);
        break;
      case "chat": {
        const recents = (this.envois_chat.get(jeton) ?? []).filter((t) => maintenant - t < CHAT_PERIODE);
        if (recents.length >= CHAT_RAFALE) {
          ws.send(JSON.stringify({ type: "erreur", erreur: "trop_vite" }));
          return;
        }
        const r = ecrire(etat, jeton, String(donnees.texte ?? ""), maintenant);
        if (!r.ok) {
          ws.send(JSON.stringify({ type: "erreur", erreur: r.erreur }));
          return;
        }
        recents.push(maintenant);
        this.envois_chat.set(jeton, recents);
        // Seul le nouveau message est envoyé (pas tout l'état : rien d'autre n'a changé)
        await this.sauver();
        this.a_tous({ type: "chat", message: r.message });
        return;
      }
      default:
        return;
    }
    if (!resultat.ok) {
      ws.send(JSON.stringify({ type: "erreur", erreur: resultat.erreur }));
      return;
    }
    await this.apres_changement();
  }

  async webSocketClose(ws: WebSocket) {
    await this.deconnexion(ws);
  }

  async webSocketError(ws: WebSocket) {
    await this.deconnexion(ws);
  }

  private async deconnexion(ws: WebSocket) {
    const attache = ws.deserializeAttachment() as Attache | null;
    ws.serializeAttachment(null);
    try {
      ws.close(1000, "");
    } catch {
      // déjà fermée
    }
    const etat = this.etat;
    if (!attache || !etat) return;
    // Encore connecté dans un autre onglet : il ne part pas
    const encore = this.ctx.getWebSockets().some((autre) => autre !== ws
      && (autre.deserializeAttachment() as Attache | null)?.jeton === attache.jeton);
    if (encore) return;
    partir(etat, attache.jeton, Date.now());
    await this.apres_changement();
  }

  // ---------- Alarme : étapes automatiques et ménage ----------

  async alarm() {
    const etat = this.etat;
    if (!etat) return;
    const maintenant = Date.now();
    if (abandonne(etat, maintenant)) {
      this.signaler_public(true);
      this.signaler_presence(true);
      this.etat = null;
      await this.ctx.storage.deleteAll();
      return;
    }
    avancer(etat, maintenant);
    await this.apres_changement();
  }

  // ---------- Sauvegarde et envoi de l'état ----------

  private async sauver() {
    if (!this.etat) return;
    await this.ctx.storage.put("etat", this.etat);
    await this.ctx.storage.setAlarm(prochain_reveil(this.etat));
  }

  private async apres_changement() {
    this.noter_stats();
    this.signaler_public();
    this.signaler_presence();
    await this.sauver();
    await this.diffuser();
    await this.verifier_image();
  }

  // Nouvelle manche : on vérifie, pendant le compte à rebours, que l'image de l'œuvre répond (elle est alors
  // aussi gardée dans le cache, prête pour les joueurs). Sinon une autre œuvre la remplace : une image en
  // panne sur le site d'origine ne laisse jamais une manche sans image.
  private async verifier_image() {
    const etat = this.etat;
    const manche = etat && etat.phase === "manche" ? manche_actuelle(etat) : undefined;
    if (!etat || !manche) return;
    const cle = `${etat.manches.length}:${manche.id}`;
    if (cle === this.image_verifiee) return;
    this.image_verifiee = cle;
    const adresse = (await details(this.env, [manche.id])).get(manche.id)?.image;
    if (!adresse) return;
    const image = await lire_image(this.env, adresse, (p) => this.ctx.waitUntil(p));
    if (image) {
      await image.body?.cancel();
      return;
    }
    this.en_panne.push(manche.id);
    // Au plus 3 remplacements par manche : si le site des images est en panne pour tout le monde, inutile
    // d'en essayer des dizaines (la manche se joue alors sans image, comme avant)
    const deja = (this.remplacements.get(etat.manches.length) ?? 0) + 1;
    this.remplacements.set(etat.manches.length, deja);
    if (deja <= 3 && remplacer_oeuvre(etat, this.en_panne, Date.now())) await this.apres_changement();
  }

  // Statistiques des joueurs (page Profil) : chaque manche finie, puis la partie finie, une seule fois.
  // Le jeton d'un joueur est "compte-<numéro du compte>" (donné par le worker, voir index.ts).
  private noter_stats() {
    const etat = this.etat;
    if (!etat || (etat.phase !== "resultat" && etat.phase !== "fin")) return;
    const stub = this.env.COMPTES.get(this.env.COMPTES.idFromName("comptes"));
    const compte = (jeton: string) => Number(/^compte-(\d+)$/.exec(jeton)?.[1] ?? NaN);
    const a_joue = (id: string, m: { essais: Record<string, unknown> }) => id in m.essais;
    while (etat.notees < etat.manches.length) {
      const m = etat.manches[etat.notees];
      const categorie = CATEGORIES[INDEX.categorie[m.id - 1]];
      const resultats: ResultatManche[] = [];
      for (const j of etat.joueurs) {
        // Compte pour ceux qui étaient là (connectés, ou qui ont répondu)
        if (!Number.isFinite(compte(j.jeton)) || !((j.connecte && a_participe(j, etat.notees + 1)) || a_joue(j.id, m))) continue;
        const e = m.essais[j.id];
        resultats.push({ compte: compte(j.jeton), trouve: Boolean(e?.trouve), temps: e?.trouve ? e.temps : null, points: e?.points ?? 0 });
      }
      if (resultats.length > 0) this.ctx.waitUntil(stub.enregistrer_manches(categorie, resultats, true));
      etat.notees++;
    }
    if (etat.phase === "fin" && !etat.partie_notee) {
      etat.partie_notee = true;
      const joueurs = etat.joueurs.filter((j) => Number.isFinite(compte(j.jeton))
        && etat.manches.some((m, k) => a_joue(j.id, m) || (j.connecte && a_participe(j, k + 1))));
      const manches = etat.manches.map((m) => ({ id: m.id, essais: m.essais }));
      const scores = etat.joueurs.map((j) => j.score);
      // Le déroulé de la partie (pour l'historique du profil) : les œuvres, et pour chacun son temps et ses points
      this.ctx.waitUntil(details(this.env, manches.map((m) => m.id)).then((fiches) => Promise.all(joueurs.map((j) => {
        const deroule = {
          rang: 1 + scores.filter((s) => s > j.score).length,
          joueurs: scores.length,
          publique: etat.publique,
          oeuvres: manches.map((m) => {
            const o = fiches.get(m.id);
            const e = m.essais[j.id];
            return {
              titre: o?.titre ?? "?", annee: o?.annee ?? null, categorie: CATEGORIES[INDEX.categorie[m.id - 1]],
              image: o ? miniature(o.image) : null, page: o?.page ?? null,
              temps: e?.trouve ? e.temps : null, points: e?.points ?? 0,
            };
          }),
        };
        const trouvees = manches.filter((m) => m.essais[j.id]?.trouve).length;
        return stub.enregistrer_partie(compte(j.jeton), j.score, trouvees, manches.length, scores.length > 1, JSON.stringify(deroule));
      }))).catch(() => {}));
    }
  }

  private a_tous(message: object) {
    const texte = JSON.stringify(message);
    for (const ws of this.ctx.getWebSockets()) {
      if (!ws.deserializeAttachment()) continue;
      try {
        ws.send(texte);
      } catch {
        // connexion en train de se fermer
      }
    }
  }

  // Envoie à chaque joueur connecté sa vue du salon (avec la fiche de l'œuvre une fois la manche finie)
  private async diffuser() {
    const etat = this.etat;
    if (!etat) return;
    const v = vue(etat, null);
    const ids = v.oeuvre !== null ? [v.oeuvre, ...v.oeuvres] : v.oeuvres;
    const oeuvres = ids.length > 0 ? await details(this.env, ids) : new Map<number, DetailOeuvre>();
    const textes = new Map<Langue, { oeuvre?: object; oeuvres?: object[] }>();
    // (seulement dans les langues des joueurs connectés)
    const langues = new Set(this.ctx.getWebSockets().flatMap((ws) => (ws.deserializeAttachment() as Attache | null)?.langue ?? []));
    for (const langue of langues) {
      const t = traducteur(langue);
      const o = v.oeuvre !== null ? oeuvres.get(v.oeuvre) : undefined;
      textes.set(langue, {
        oeuvre: o && {
          titre: o.titre,
          annee: o.annee,
          categorie: nom_categorie(t, o),
          autres: autres_titres(o).length > 0 ? texte_autres_titres(t, autres_titres(o)) : null,
          createurs: o.createurs ? `${nom_createurs(t, o)} ${o.createurs}` : null,
          resume: resume_oeuvre(o, langue),
          source: source_oeuvre(t, o, langue),
        },
        oeuvres: v.oeuvres.map((id) => {
          const r = oeuvres.get(id);
          // Vignette relayée par le site (les sites d'images n'acceptent pas toujours d'être affichés ailleurs)
          // (l'heure de début de la manche rend l'adresse unique : sinon, à la partie suivante, le navigateur
          // remontrerait les images de la partie d'avant, gardées en mémoire sous la même adresse)
          const numero = etat.manches.findIndex((m) => m.id === id) + 1;
          const debut = numero > 0 ? etat.manches[numero - 1].debut : 0;
          return { titre: r?.titre ?? "?", annee: r?.annee ?? null, image: r && numero > 0 ? `/salon/${etat.code}/vignette?m=${numero}&d=${debut}` : null,
            page: r?.page ?? null };
        }),
      });
    }
    const maintenant = Date.now();
    for (const ws of this.ctx.getWebSockets()) {
      const attache = ws.deserializeAttachment() as Attache | null;
      if (!attache) continue;
      try {
        ws.send(JSON.stringify({ type: "etat", salon: vue(etat, attache.jeton), maintenant, ...textes.get(attache.langue) }));
      } catch {
        // connexion en train de se fermer
      }
    }
  }
}
