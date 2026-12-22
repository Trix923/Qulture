// Comptes (src/comptes/logique.ts), avec une base SQLite de Node à la place de celle du Durable Object.
import { DatabaseSync } from "node:sqlite";
import { beforeEach, describe, expect, it } from "vitest";
import { Comptes, DUREE_CODE, DUREE_REINITIALISATION, ESSAIS_CODE, FIN_BETA, PHOTO_MAX, pionnier, type_image } from "../src/comptes/logique";
import { photo_sure } from "../src/comptes/oauth";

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

describe("adresse e-mail, inscription, popularité", () => {
  it("change d'adresse avec le bon mot de passe, vers une adresse libre", async () => {
    const a = await comptes.inscrire("a@b.fr", "Léa", "motdepasse1");
    await comptes.inscrire("c@d.fr", "Bob", "motdepasse1");
    if (!a.ok) throw new Error();
    const id = a.joueur.id;
    expect(await comptes.changer_email(id, "faux", "e@f.fr")).toEqual({ ok: false, erreur: "ancien_mdp" });
    expect(await comptes.changer_email(id, "motdepasse1", "pas-une-adresse")).toEqual({ ok: false, erreur: "email_invalide" });
    expect(await comptes.changer_email(id, "motdepasse1", "C@D.fr")).toEqual({ ok: false, erreur: "email_pris" });
    expect(await comptes.changer_email(id, "motdepasse1", "a@b.fr")).toEqual({ ok: false, erreur: "email_identique" });
    expect(await comptes.changer_email(id, "motdepasse1", " E@F.fr ")).toEqual({ ok: true, email: "e@f.fr" });
    expect((await comptes.connecter("e@f.fr", "motdepasse1")).ok).toBe(true);
    expect((await comptes.connecter("a@b.fr", "motdepasse1")).ok).toBe(false);
    // Compte sans mot de passe (Google, Discord, Twitch) : il ajoute d'abord un mot de passe
    const t = comptes.inscrire_identite("twitch", "t9", "Zed");
    if (!t.ok) throw new Error();
    expect(await comptes.changer_email(t.joueur.id, "", "z@z.fr")).toEqual({ ok: false, erreur: "sans_mdp" });
  });
  it("date d'inscription, badge pionnier, catégories les plus jouées", async () => {
    const a = await comptes.inscrire("a@b.fr", "Léa", "motdepasse1", 1_000);
    if (!a.ok) throw new Error();
    expect(comptes.inscription(a.joueur.id)).toBe(1_000);
    expect(comptes.infos(a.joueur.id)).toMatchObject({ cree: 1_000, pionnier: true });
    expect(pionnier(FIN_BETA - 1)).toBe(true);
    expect(pionnier(FIN_BETA)).toBe(false);
    comptes.enregistrer_manche(a.joueur.id, "jeu", true, 3, 900, false, 5_000);
    comptes.enregistrer_manche(a.joueur.id, "jeu", false, null, 0, false, 6_000);
    comptes.enregistrer_manche(a.joueur.id, "film", true, 3, 900, false, 6_000);
    comptes.enregistrer_manche(a.joueur.id, "club", true, 3, 900, false, 100);   // trop ancienne
    expect(comptes.popularite(1_000)).toEqual({ jeu: 2, film: 1 });
  });
});

describe("résultats d'une manche, meilleur score", () => {
  it("enregistre tous les joueurs d'une manche d'un coup", async () => {
    const a = await comptes.inscrire("a@b.fr", "Léa", "motdepasse1");
    const b = await comptes.inscrire("b@b.fr", "Bob", "motdepasse1");
    if (!a.ok || !b.ok) throw new Error();
    comptes.enregistrer_manches("jeu", [
      { compte: a.joueur.id, trouve: true, temps: 4, points: 800 },
      { compte: b.joueur.id, trouve: false, temps: null, points: 0 },
    ], true);
    expect(comptes.stats(a.joueur.id)).toMatchObject({ manches: 1, trouvees: 1, points: 800, temps_moyen: 4 });
    expect(comptes.stats(b.joueur.id)).toMatchObject({ manches: 1, trouvees: 0, points: 0, temps_moyen: null });
  });
  it("meilleur score : 0 sans partie, sinon le même que dans le profil", async () => {
    const a = await comptes.inscrire("a@b.fr", "Léa", "motdepasse1");
    if (!a.ok) throw new Error();
    expect(comptes.meilleur(a.joueur.id)).toBe(0);
    comptes.enregistrer_partie(a.joueur.id, 1200, 2, 5, false);
    comptes.enregistrer_partie(a.joueur.id, 900, 1, 5, false);
    expect(comptes.meilleur(a.joueur.id)).toBe(1200);
    expect(comptes.stats(a.joueur.id).meilleur).toBe(1200);
  });
});

describe("e-mails : bienvenue, déconnexion de tout le monde", () => {
  it("bienvenue une seule fois ; tout le monde déconnecté une seule fois", async () => {
    const a = await comptes.inscrire("a@b.fr", "Léa", "motdepasse1");
    if (!a.ok) throw new Error();
    expect(comptes.bienvenue_a_envoyer(a.joueur.id)).toEqual({ email: "a@b.fr", pseudo: "Léa" });
    expect(comptes.bienvenue_a_envoyer(a.joueur.id)).toBeNull();
    const t = comptes.inscrire_identite("twitch", "t3", "Zed");   // sans adresse : pas d'e-mail
    if (!t.ok) throw new Error();
    expect(comptes.bienvenue_a_envoyer(t.joueur.id)).toBeNull();
    const s1 = await comptes.ouvrir_session(a.joueur.id);
    comptes.deconnecter_tout_le_monde_une_fois("test");
    expect(await comptes.session(s1)).toBeNull();
    const s2 = await comptes.ouvrir_session(a.joueur.id);
    comptes.deconnecter_tout_le_monde_une_fois("test");   // déjà fait : rien
    expect(await comptes.session(s2)).toMatchObject({ pseudo: "Léa" });
  });
});

describe("codes de confirmation par e-mail", () => {
  it("inscription : le compte n'existe qu'avec le bon code", async () => {
    const p = await comptes.preparer_inscription("A@b.fr", "Léa", "motdepasse1", 1_000);
    if (!p.ok) throw new Error();
    expect(p.code).toMatch(/^\d{6}$/);
    expect((await comptes.connecter("a@b.fr", "motdepasse1")).ok).toBe(false);   // pas encore de compte
    const faux = p.code === "000000" ? "111111" : "000000";
    expect(await comptes.confirmer_inscription("a@b.fr", faux, 2_000)).toEqual({ ok: false, erreur: "code_faux" });
    expect(await comptes.confirmer_inscription("a@b.fr", p.code, 2_000)).toMatchObject({ ok: true, joueur: { pseudo: "Léa" } });
    expect(await comptes.confirmer_inscription("a@b.fr", p.code, 3_000)).toEqual({ ok: false, erreur: "code_expire" });   // déjà servi
    expect((await comptes.connecter("a@b.fr", "motdepasse1")).ok).toBe(true);
    // Pseudo et adresse déjà pris : refusés dès la demande
    expect(await comptes.preparer_inscription("c@d.fr", "LEA", "motdepasse1")).toEqual({ ok: false, erreur: "pseudo_pris" });
    expect(await comptes.preparer_inscription("a@b.fr", "Bob", "motdepasse1")).toEqual({ ok: false, erreur: "email_pris" });
  });
  it("code : 15 minutes, 5 essais au plus, renvoi possible", async () => {
    const p = await comptes.preparer_inscription("a@b.fr", "Léa", "motdepasse1", 0);
    if (!p.ok) throw new Error();
    expect(await comptes.confirmer_inscription("a@b.fr", p.code, DUREE_CODE + 1)).toEqual({ ok: false, erreur: "code_expire" });
    const q = await comptes.preparer_inscription("a@b.fr", "Léa", "motdepasse1", 0);
    if (!q.ok) throw new Error();
    const faux = q.code === "000000" ? "111111" : "000000";
    for (let i = 0; i < ESSAIS_CODE; i++) await comptes.confirmer_inscription("a@b.fr", faux, 10);
    expect(await comptes.confirmer_inscription("a@b.fr", q.code, 10)).toEqual({ ok: false, erreur: "code_trop_essais" });
    const r = await comptes.preparer_inscription("a@b.fr", "Léa", "motdepasse1", 0);
    if (!r.ok) throw new Error();
    const renvoi = await comptes.renvoyer_code("inscription:a@b.fr", 100);
    expect(renvoi).toMatchObject({ email: "a@b.fr", pseudo: "Léa" });
    expect(await comptes.confirmer_inscription("a@b.fr", renvoi!.code, 200)).toMatchObject({ ok: true });
  });
  it("mot de passe et adresse : changés seulement avec le bon code", async () => {
    const a = await comptes.inscrire("a@b.fr", "Léa", "motdepasse1");
    if (!a.ok) throw new Error();
    const id = a.joueur.id;
    expect(await comptes.preparer_mdp(id, "faux", "nouveaumdp", null)).toEqual({ ok: false, erreur: "ancien_mdp" });
    const m = await comptes.preparer_mdp(id, "motdepasse1", "nouveaumdp", null);
    if (!m.ok) throw new Error();
    expect(m.email).toBe("a@b.fr");
    expect((await comptes.connecter("a@b.fr", "nouveaumdp")).ok).toBe(false);   // pas encore
    expect(comptes.code_en_attente("mdp:" + id)).toBe(true);
    expect(await comptes.confirmer_mdp(id, m.code)).toEqual({ ok: true, email: "a@b.fr" });
    expect((await comptes.connecter("a@b.fr", "nouveaumdp")).ok).toBe(true);
    const e = await comptes.preparer_email(id, "nouveaumdp", "nouvelle@b.fr");
    if (!e.ok) throw new Error();
    expect(e.email).toBe("nouvelle@b.fr");   // le code part à la nouvelle adresse
    expect(await comptes.confirmer_email(id, e.code)).toEqual({ ok: true, email: "nouvelle@b.fr", ancienne: "a@b.fr" });
    expect((await comptes.connecter("nouvelle@b.fr", "nouveaumdp")).ok).toBe(true);
  });
});

describe("mot de passe oublié", () => {
  it("un lien par e-mail, valable 1 heure, utilisable une seule fois", async () => {
    const a = await comptes.inscrire("a@b.fr", "Léa", "motdepasse1");
    if (!a.ok) throw new Error();
    const jeton_session = await comptes.ouvrir_session(a.joueur.id);
    expect(await comptes.demander_reinitialisation("inconnu@b.fr")).toBeNull();
    const d = await comptes.demander_reinitialisation(" A@B.fr ", 1_000);
    expect(d).toMatchObject({ pseudo: "Léa" });
    const jeton = d!.jeton;
    expect(await comptes.lien_valable(jeton, 2_000)).toBe(true);
    expect(await comptes.lien_valable(jeton, 1_000 + DUREE_REINITIALISATION + 1)).toBe(false);   // trop tard
    expect(await comptes.reinitialiser(jeton, "court", 2_000)).toEqual({ ok: false, erreur: "mdp_court" });
    expect(await comptes.reinitialiser("0".repeat(64), "nouveaumdp", 2_000)).toEqual({ ok: false, erreur: "lien_invalide" });
    expect(await comptes.reinitialiser(jeton, "nouveaumdp", 2_000)).toMatchObject({ ok: true, joueur: { pseudo: "Léa" } });
    expect(await comptes.reinitialiser(jeton, "autremdp1", 3_000)).toEqual({ ok: false, erreur: "lien_invalide" });   // déjà servi
    expect((await comptes.connecter("a@b.fr", "nouveaumdp")).ok).toBe(true);
    expect(await comptes.session(jeton_session)).toBeNull();   // les autres sessions sont fermées
    // Une nouvelle demande remplace l'ancienne
    const d1 = await comptes.demander_reinitialisation("a@b.fr", 10_000);
    const d2 = await comptes.demander_reinitialisation("a@b.fr", 11_000);
    expect(await comptes.lien_valable(d1!.jeton, 12_000)).toBe(false);
    expect(await comptes.lien_valable(d2!.jeton, 12_000)).toBe(true);
    // Compte sans mot de passe (Google, Discord, Twitch) : pas de lien
    const t = comptes.inscrire_identite("twitch", "t2", "Zed");
    if (!t.ok) throw new Error();
    expect(await comptes.demander_reinitialisation("z@z.fr")).toBeNull();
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
    comptes.enregistrer_partie(a.joueur.id, 1900, 2, 3, false, null, 10);
    comptes.enregistrer_partie(a.joueur.id, 1000, 1, 1, true, JSON.stringify(DEROULE), 20);
    const s = comptes.stats(a.joueur.id);
    expect(s).toMatchObject({ parties: 2, meilleur: 1900, manches: 3, trouvees: 2, temps_moyen: 3,
      categories: { film: { manches: 2, trouvees: 1 }, anime: { manches: 1, trouvees: 1 } } });
    expect(s.historique.map((p) => p.score)).toEqual([1000, 1900]);   // la plus récente d'abord
    // Déroulé de la partie (historique du profil) : gardé, lisible par son numéro
    expect(s.historique.map((p) => p.deroule)).toEqual([true, false]);
    expect(comptes.partie(s.historique[0].id)).toEqual(DEROULE);
    expect(comptes.partie(s.historique[1].id)).toBeNull();
    expect(comptes.stats(b.joueur.id)).toMatchObject({ parties: 0, manches: 0, temps_moyen: null, rang_meilleur: null });
    expect(s).toMatchObject({ rang_meilleur: 1, joueurs_classes: 1 });
    // Dernières parties : 10 à la fois, de la plus récente à la plus ancienne
    for (let i = 1; i <= 23; i++) comptes.enregistrer_partie(b.joueur.id, i, 0, 10, false, null, 100 + i);
    expect(comptes.stats(b.joueur.id).historique.map((p) => p.score)).toEqual([23, 22, 21, 20, 19, 18, 17, 16, 15, 14]);
    expect(comptes.historique(b.joueur.id, 10).map((p) => p.score)).toEqual([13, 12, 11, 10, 9, 8, 7, 6, 5, 4]);
    expect(comptes.historique(b.joueur.id, 20).map((p) => p.score)).toEqual([3, 2, 1]);
    expect(comptes.historique(b.joueur.id, 30)).toEqual([]);
    // Place du meilleur score parmi tous les joueurs : Léa (1900) devant Bob (23)
    expect(comptes.stats(a.joueur.id)).toMatchObject({ rang_meilleur: 1, joueurs_classes: 2 });
    expect(comptes.stats(b.joueur.id)).toMatchObject({ rang_meilleur: 2, joueurs_classes: 2 });

    comptes.supprimer(a.joueur.id);
    expect(comptes.joueur(a.joueur.id)).toBeNull();
    expect(comptes.stats(a.joueur.id).manches).toBe(0);
    expect((await comptes.connecter("a@b.fr", "motdepasse1")).ok).toBe(false);
  });
});

const DEROULE = { rang: 1, joueurs: 2, oeuvres: [{ titre: "Akira", annee: 1988, categorie: "anime", image: null, page: null, temps: 2, points: 1000 }] };

describe("photo de profil", () => {
  const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
  const JPEG = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 9, 9]);
  const WEBP = new TextEncoder().encode("RIFF\0\0\0\0WEBPVP8 ");

  it("reconnaît PNG, JPEG et WebP par leur contenu, refuse le reste", () => {
    expect(type_image(PNG)).toBe("image/png");
    expect(type_image(JPEG)).toBe("image/jpeg");
    expect(type_image(WEBP)).toBe("image/webp");
    expect(type_image(new TextEncoder().encode("<svg onload=alert(1)>"))).toBeNull();
    expect(type_image(new TextEncoder().encode("GIF89a"))).toBeNull();
  });

  it("enregistre, remplace (nouvelle clé, ancienne effacée) et retire la photo", async () => {
    const r = await comptes.inscrire("a@b.fr", "Léa", "motdepasse1");
    if (!r.ok) throw new Error();
    const id = r.joueur.id;
    expect(comptes.joueur(id)!.photo).toBeNull();

    const p1 = comptes.changer_photo(id, PNG);
    if (!p1.ok) throw new Error();
    expect(comptes.joueur(id)!.photo).toBe(p1.photo);
    expect(comptes.photo(p1.photo)).toEqual({ type: "image/png", image: PNG });
    expect((await comptes.connecter("a@b.fr", "motdepasse1"))).toMatchObject({ ok: true, joueur: { photo: p1.photo } });

    const p2 = comptes.changer_photo(id, JPEG);
    if (!p2.ok) throw new Error();
    expect(p2.photo).not.toBe(p1.photo);
    expect(comptes.photo(p1.photo)).toBeNull();
    expect(comptes.photo(p2.photo)?.type).toBe("image/jpeg");

    comptes.retirer_photo(id);
    expect(comptes.joueur(id)!.photo).toBeNull();
    expect(comptes.photo(p2.photo)).toBeNull();
  });

  it("refuse les fichiers qui ne sont pas des images ou trop lourds", async () => {
    const r = await comptes.inscrire("a@b.fr", "Léa", "motdepasse1");
    if (!r.ok) throw new Error();
    expect(comptes.changer_photo(r.joueur.id, new TextEncoder().encode("<html>"))).toEqual({ ok: false, erreur: "photo_format" });
    const lourde = new Uint8Array(PHOTO_MAX + 1);
    lourde.set(PNG);
    expect(comptes.changer_photo(r.joueur.id, lourde)).toEqual({ ok: false, erreur: "photo_lourde" });
    expect(comptes.changer_photo(999, PNG)).toEqual({ ok: false, erreur: "compte" });
    expect(comptes.photo("../../etc/passwd")).toBeNull();
  });

  it("garde l'adresse de la photo des services, et efface la photo avec le compte", async () => {
    const r = comptes.inscrire_identite("discord", "d1", "Zed", "https://cdn.discordapp.com/avatars/d1/abc.png?size=256");
    if (!r.ok) throw new Error();
    const id = r.joueur.id;
    expect(comptes.photo_service(id, "discord")).toBe("https://cdn.discordapp.com/avatars/d1/abc.png?size=256");
    expect(comptes.infos(id)).toMatchObject({ photo: null, photos_services: ["discord"] });
    comptes.noter_photo_service("discord", "d1", null);
    expect(comptes.infos(id)!.photos_services).toEqual([]);
    const p = comptes.changer_photo(id, PNG);
    if (!p.ok) throw new Error();
    comptes.supprimer(id);
    expect(comptes.photo(p.photo)).toBeNull();
  });
});

describe("adresses des photos des services", () => {
  it("n'accepte que les sites de photos de Google, Discord et Twitch, en https", () => {
    expect(photo_sure("https://lh3.googleusercontent.com/a/xyz=s256-c")).not.toBeNull();
    expect(photo_sure("https://cdn.discordapp.com/avatars/1/a.png?size=256")).not.toBeNull();
    expect(photo_sure("https://static-cdn.jtvnw.net/jtv_user_pictures/x.png")).not.toBeNull();
    expect(photo_sure("http://cdn.discordapp.com/avatars/1/a.png")).toBeNull();
    expect(photo_sure("https://cdn.discordapp.com.evil.fr/a.png")).toBeNull();
    expect(photo_sure("https://169.254.169.254/latest")).toBeNull();
    expect(photo_sure(42)).toBeNull();
  });
});

describe("base existante", () => {
  it("redémarre sur une base déjà créée (colonnes ajoutées une seule fois)", async () => {
    const base = new DatabaseSync(":memory:");
    const sql = (requete: string, ...valeurs: (string | number | null | Uint8Array)[]) =>
      base.prepare(requete).all(...valeurs) as Record<string, unknown>[];
    const premier = new Comptes(sql);
    const r = await premier.inscrire("a@b.fr", "Léa", "motdepasse1");
    if (!r.ok) throw new Error();
    const second = new Comptes(sql);
    expect(second.joueur(r.joueur.id)).toEqual({ id: r.joueur.id, pseudo: "Léa", photo: null });
  });
});

describe("limite de fréquence", () => {
  it("permet max actions par fenêtre, puis de nouveau après", () => {
    for (let i = 0; i < 5; i++) expect(comptes.limiter("creation:abc", 5, 3600_000, 1000 + i)).toBe(true);
    expect(comptes.limiter("creation:abc", 5, 3600_000, 2000)).toBe(false);
    expect(comptes.limiter("creation:autre", 5, 3600_000, 2000)).toBe(true);
    expect(comptes.limiter("creation:abc", 5, 3600_000, 1000 + 3600_000)).toBe(true);
  });
});
