// Amis (src/comptes/amis.ts), avec une base SQLite de Node à la place de celle du Durable Object.
import { DatabaseSync } from "node:sqlite";
import { beforeEach, describe, expect, it } from "vitest";
import { Amis, INVITATION_DUREE, MESSAGE_AMI_MAX } from "../src/comptes/amis";
import { Comptes } from "../src/comptes/logique";

let comptes: Comptes;
let amis: Amis;
let lea: number, bob: number, zoe: number;
beforeEach(async () => {
  const base = new DatabaseSync(":memory:");
  const sql = (requete: string, ...valeurs: (string | number | null | Uint8Array)[]) => base.prepare(requete).all(...valeurs) as Record<string, unknown>[];
  comptes = new Comptes(sql);
  amis = new Amis(sql, (p) => comptes.par_pseudo(p));
  const id = async (email: string, pseudo: string) => {
    const r = await comptes.inscrire(email, pseudo, "motdepasse1");
    if (!r.ok) throw new Error(r.erreur);
    return r.joueur.id;
  };
  lea = await id("lea@x.fr", "Léa");
  bob = await id("bob@x.fr", "Bob");
  zoe = await id("zoe@x.fr", "Zoé");
});

describe("demandes d'ami", () => {
  it("envoie, accepte, et chacun voit l'autre dans ses amis", () => {
    expect(amis.demander(lea, "bob")).toMatchObject({ ok: true, relation: "envoyee", joueur: { pseudo: "Bob" } });
    expect(amis.relation(lea, bob)).toBe("envoyee");
    expect(amis.relation(bob, lea)).toBe("recue");
    expect(amis.liste(bob).recues.map((j) => j.pseudo)).toEqual(["Léa"]);
    expect(amis.liste(lea).envoyees.map((j) => j.pseudo)).toEqual(["Bob"]);
    expect(amis.notifications(bob).demandes).toBe(1);
    expect(amis.repondre(bob, lea, true)).toEqual({ ok: true });
    expect(amis.liste(lea).amis.map((j) => j.pseudo)).toEqual(["Bob"]);
    expect(amis.liste(bob).amis.map((j) => j.pseudo)).toEqual(["Léa"]);
    expect(amis.notifications(bob).demandes).toBe(0);
  });
  it("deux demandes croisées : amis tout de suite", () => {
    amis.demander(lea, "Bob");
    expect(amis.demander(bob, "lea")).toMatchObject({ ok: true, relation: "ami" });   // accents ignorés
    expect(amis.relation(lea, bob)).toBe("ami");
  });
  it("refuse les demandes impossibles", () => {
    expect(amis.demander(lea, "personne")).toEqual({ ok: false, erreur: "introuvable" });
    expect(amis.demander(lea, "LÉA")).toEqual({ ok: false, erreur: "soi_meme" });
    amis.demander(lea, "Bob");
    expect(amis.demander(lea, "Bob")).toEqual({ ok: false, erreur: "deja_demande" });
    amis.repondre(bob, lea, true);
    expect(amis.demander(bob, "Léa")).toEqual({ ok: false, erreur: "deja_ami" });
    // On ne peut pas accepter sa propre demande
    amis.demander(lea, "Zoé");
    expect(amis.repondre(lea, zoe, true)).toEqual({ ok: false, erreur: "pas_de_demande" });
  });
  it("refuser, annuler, retirer", () => {
    amis.demander(lea, "Bob");
    amis.repondre(bob, lea, false);
    expect(amis.relation(lea, bob)).toBeNull();
    amis.demander(lea, "Zoé");
    expect(amis.retirer(lea, zoe)).toEqual({ ok: true });   // demande annulée
    expect(amis.relation(lea, zoe)).toBeNull();
    amis.demander(lea, "Bob");
    amis.repondre(bob, lea, true);
    amis.envoyer(lea, bob, "salut");
    expect(amis.retirer(bob, lea)).toEqual({ ok: true });
    expect(amis.relation(lea, bob)).toBeNull();
    expect(amis.notifications(bob).non_lus).toBe(0);   // la discussion part avec l'amitié
  });
});

describe("discussion entre amis", () => {
  beforeEach(() => {
    amis.demander(lea, "Bob");
    amis.repondre(bob, lea, true);
  });
  it("envoie, compte les messages pas lus, puis les marque lus à la lecture", () => {
    expect(amis.envoyer(lea, bob, "  coucou  ")).toMatchObject({ ok: true, message: { texte: "coucou", moi: true } });
    amis.envoyer(lea, bob, "ça va ?");
    expect(amis.notifications(bob).non_lus).toBe(2);
    expect(amis.liste(bob).amis[0].non_lus).toBe(2);
    const r = amis.messages(bob, lea);
    expect(r.ok && r.messages.map((m) => [m.texte, m.moi])).toEqual([["coucou", false], ["ça va ?", false]]);
    expect(amis.notifications(bob).non_lus).toBe(0);
    // Seulement les nouveaux après le dernier vu
    const dernier = r.ok ? r.messages[1].id : 0;
    amis.envoyer(bob, lea, "oui");
    const suite = amis.messages(lea, bob, dernier);
    expect(suite.ok && suite.messages.map((m) => m.texte)).toEqual(["oui"]);
  });
  it("refuse les messages vides, coupe les trop longs, et seulement entre amis", () => {
    expect(amis.envoyer(lea, bob, "   ")).toEqual({ ok: false, erreur: "vide" });
    const long = amis.envoyer(lea, bob, "a".repeat(MESSAGE_AMI_MAX + 50));
    expect(long.ok && long.message.texte.length).toBe(MESSAGE_AMI_MAX);
    expect(amis.envoyer(lea, zoe, "salut")).toEqual({ ok: false, erreur: "pas_ami" });
    expect(amis.messages(zoe, lea)).toEqual({ ok: false, erreur: "pas_ami" });
  });
  it("invitation dans un salon : proposée un moment, une seule par salon, puis vue", () => {
    expect(amis.envoyer(lea, bob, "", "ABCD", 1000).ok).toBe(true);
    expect(amis.envoyer(lea, bob, "", "ABCD", 2000).ok).toBe(true);   // remplace la précédente
    const n = amis.notifications(bob, 3000);
    expect(n.invitations.map((i) => [i.de.pseudo, i.salon])).toEqual([["Léa", "ABCD"]]);
    expect(amis.notifications(bob, 2000 + INVITATION_DUREE + 1).invitations).toEqual([]);   // trop ancienne
    amis.messages(bob, lea);   // lire la discussion ne fait pas disparaître l'invitation
    expect(amis.notifications(bob, 3000).invitations).toHaveLength(1);
    amis.marquer_lu(bob, n.invitations[0].id);
    expect(amis.notifications(bob, 3000).invitations).toEqual([]);
    expect(amis.envoyer(lea, bob, "", "pas un code").ok).toBe(false);
  });
  it("compte supprimé : amitiés et discussions effacées", () => {
    amis.envoyer(lea, bob, "salut");
    amis.supprimer(lea);
    comptes.supprimer(lea);
    expect(amis.liste(bob).amis).toEqual([]);
    expect(amis.notifications(bob).non_lus).toBe(0);
  });
});

describe("messages lus", () => {
  it("dit combien de messages viennent d'être lus (une seule fois, et pas ceux qu'on a envoyés)", () => {
    amis.demander(lea, "bob");
    amis.repondre(bob, lea, true);
    amis.envoyer(lea, bob, "salut");
    amis.envoyer(lea, bob, "ça va ?");
    expect(amis.messages(lea, bob)).toMatchObject({ ok: true, lus: 0 });
    expect(amis.messages(bob, lea)).toMatchObject({ ok: true, lus: 2 });
    expect(amis.messages(bob, lea)).toMatchObject({ ok: true, lus: 0 });
  });
});
