// Comptes (src/comptes/logique.ts), avec une base SQLite de Node à la place de celle du Durable Object.
import { DatabaseSync } from "node:sqlite";
import { beforeEach, describe, expect, it } from "vitest";
import { Comptes } from "../src/comptes/logique";

let comptes: Comptes;
beforeEach(() => {
  const base = new DatabaseSync(":memory:");
  comptes = new Comptes((requete, ...valeurs) => base.prepare(requete).all(...valeurs) as Record<string, unknown>[]);
});

describe("inscription et connexion par adresse", () => {
  it("inscrit, puis connecte avec le bon mot de passe seulement", async () => {
    const r = await comptes.inscrire(" Lea@Exemple.FR ", "Léa", "motdepasse1");
    expect(r).toMatchObject({ ok: true, joueur: { pseudo: "Léa" } });
    expect(await comptes.connecter("lea@exemple.fr", "motdepasse1")).toMatchObject({ ok: true, joueur: { pseudo: "Léa" } });
    expect(await comptes.connecter("lea@exemple.fr", "mauvais!!")).toEqual({ ok: false, erreur: "identifiants" });
    // Adresse inconnue : même réponse (on ne révèle pas qui a un compte)
    expect(await comptes.connecter("personne@exemple.fr", "motdepasse1")).toEqual({ ok: false, erreur: "identifiants" });
  });
  it("refuse les adresses, pseudos et mots de passe invalides ou déjà pris", async () => {
    await comptes.inscrire("a@b.fr", "Léa", "motdepasse1");
    expect(await comptes.inscrire("pas-une-adresse", "Bob", "motdepasse1")).toEqual({ ok: false, erreur: "email_invalide" });
    expect(await comptes.inscrire("c@d.fr", "Bob", "court")).toEqual({ ok: false, erreur: "mdp_court" });
    expect(await comptes.inscrire("c@d.fr", "B", "motdepasse1")).toEqual({ ok: false, erreur: "pseudo_invalide" });
    expect(await comptes.inscrire("c@d.fr", "<script>", "motdepasse1")).toEqual({ ok: false, erreur: "pseudo_invalide" });
    expect(await comptes.inscrire("c@d.fr", "LEA", "motdepasse1")).toEqual({ ok: false, erreur: "pseudo_pris" });   // ni majuscules
    expect(await comptes.inscrire("c@d.fr", "lea", "motdepasse1")).toEqual({ ok: false, erreur: "pseudo_pris" });   // ni accents
    expect(await comptes.inscrire("A@B.fr", "Bob", "motdepasse1")).toEqual({ ok: false, erreur: "email_pris" });
  });
  it("bloque après 10 mauvais mots de passe, puis débloque au bout de 15 minutes", async () => {
    await comptes.inscrire("a@b.fr", "Léa", "motdepasse1");
    for (let i = 0; i < 10; i++) await comptes.connecter("a@b.fr", "mauvais" + i, 1000);
    expect(await comptes.connecter("a@b.fr", "motdepasse1", 2000)).toEqual({ ok: false, erreur: "trop_essais" });
    expect((await comptes.connecter("a@b.fr", "motdepasse1", 1000 + 15 * 60_000)).ok).toBe(true);
  });
});

describe("Google / Discord / Twitch", () => {
  it("première connexion : compte créé avec le pseudo choisi ; ensuite, retrouvé", () => {
    expect(comptes.par_identite("discord", "123")).toBeNull();
    const r = comptes.inscrire_identite("discord", "123", "Zed");
    expect(r.ok).toBe(true);
    expect(comptes.par_identite("discord", "123")).toMatchObject({ pseudo: "Zed" });
    expect(comptes.par_identite("google", "123")).toBeNull();
  });
  it("lier et délier, jamais la dernière façon de se connecter", async () => {
    const r = comptes.inscrire_identite("google", "g1", "Zed");
    if (!r.ok) throw new Error();
    const id = r.joueur.id;
    expect(comptes.lier(id, "twitch", "t1").ok).toBe(true);
    expect(comptes.infos(id)!.fournisseurs).toEqual(["google", "twitch"]);
    expect(comptes.delier(id, "google").ok).toBe(true);
    expect(comptes.delier(id, "twitch")).toEqual({ ok: false, erreur: "derniere_connexion" });
    // Un autre compte ne peut pas prendre ce compte Twitch
    const autre = comptes.inscrire_identite("discord", "d1", "Bob");
    if (!autre.ok) throw new Error();
    expect(comptes.lier(autre.joueur.id, "twitch", "t1")).toEqual({ ok: false, erreur: "identite_prise" });
    // Ajouter une adresse et un mot de passe à un compte Twitch
    expect((await comptes.changer_mdp(id, null, "nouveaumdp", "zed@b.fr")).ok).toBe(true);
    expect((await comptes.connecter("zed@b.fr", "nouveaumdp")).ok).toBe(true);
    expect(comptes.delier(id, "twitch").ok).toBe(true);
  });
});

describe("sessions", () => {
  it("ouvrir, retrouver, fermer ; expiration 30 jours après la dernière visite", async () => {
    const r = await comptes.inscrire("a@b.fr", "Léa", "motdepasse1");
    if (!r.ok) throw new Error();
    const jour = 24 * 3600_000;
    const jeton = await comptes.ouvrir_session(r.joueur.id, 0);
    expect(await comptes.session(jeton, 1000)).toMatchObject({ pseudo: "Léa" });
    expect(await comptes.session(jeton, 20 * jour)).not.toBeNull();   // visite au 20e jour : prolongée
    expect(await comptes.session(jeton, 45 * jour)).not.toBeNull();
    expect(await comptes.session(jeton, 76 * jour)).toBeNull();       // plus de 30 jours sans visite
    expect(await comptes.session("f".repeat(64), 1000)).toBeNull();
    await comptes.fermer_session(jeton);
    expect(await comptes.session(jeton, 1000)).toBeNull();
  });
  it("changer de mot de passe déconnecte les autres appareils", async () => {
    const r = await comptes.inscrire("a@b.fr", "Léa", "motdepasse1");
    if (!r.ok) throw new Error();
    const jeton = await comptes.ouvrir_session(r.joueur.id);
    expect((await comptes.changer_mdp(r.joueur.id, "faux", "nouveaumdp", null))).toEqual({ ok: false, erreur: "ancien_mdp" });
    expect((await comptes.changer_mdp(r.joueur.id, "motdepasse1", "nouveaumdp", null)).ok).toBe(true);
    expect(await comptes.session(jeton)).toBeNull();
  });
});

describe("pseudo, statistiques, suppression", () => {
  it("change de pseudo (unique) ; statistiques ; suppression complète", async () => {
    const a = await comptes.inscrire("a@b.fr", "Léa", "motdepasse1");
    const b = await comptes.inscrire("c@d.fr", "Bob", "motdepasse1");
    if (!a.ok || !b.ok) throw new Error();
    expect(comptes.changer_pseudo(a.joueur.id, "bob")).toEqual({ ok: false, erreur: "pseudo_pris" });
    expect(comptes.changer_pseudo(a.joueur.id, "LÉA")).toMatchObject({ ok: true, pseudo: "LÉA" });   // le sien, autrement écrit

    comptes.enregistrer_manche(a.joueur.id, "film", true, 4, 900, false);
    comptes.enregistrer_manche(a.joueur.id, "film", false, null, 0, false);
    comptes.enregistrer_manche(a.joueur.id, "anime", true, 2, 1000, true);
    comptes.enregistrer_partie(a.joueur.id, 1900, 2, 3, false, 10);
    comptes.enregistrer_partie(a.joueur.id, 1000, 1, 1, true, 20);
    const s = comptes.stats(a.joueur.id);
    expect(s).toMatchObject({ parties: 2, meilleur: 1900, manches: 3, trouvees: 2, temps_moyen: 3,
      categories: { film: { manches: 2, trouvees: 1 }, anime: { manches: 1, trouvees: 1 } } });
    expect(s.historique.map((p) => p.score)).toEqual([1000, 1900]);   // la plus récente d'abord
    expect(comptes.stats(b.joueur.id)).toMatchObject({ parties: 0, manches: 0, temps_moyen: null });

    comptes.supprimer(a.joueur.id);
    expect(comptes.joueur(a.joueur.id)).toBeNull();
    expect(comptes.stats(a.joueur.id).manches).toBe(0);
    expect((await comptes.connecter("a@b.fr", "motdepasse1")).ok).toBe(false);
  });
});
