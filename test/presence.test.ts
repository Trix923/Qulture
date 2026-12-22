// Personnes en ligne (src/presence.ts), avec un faux Durable Object (stockage en mémoire).
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("cloudflare:workers", () => ({
  DurableObject: class { constructor(protected ctx: unknown, protected env: unknown) {} },
}));
import { ABSENT_APRES, PRESENCE_DUREE, PRESENCE_DUREE_CACHE, PresenceDO } from "../src/presence";

const lea = { id: 1, pseudo: "Léa", photo: null }, bob = { id: 2, pseudo: "Bob", photo: null };
let p: PresenceDO;
let t: number;
beforeEach(() => {
  const ctx = {
    storage: { get: async () => undefined, put: async () => {} },
    blockConcurrencyWhile: (f: () => Promise<void>) => { void f(); },
  };
  p = new PresenceDO(ctx as never, {} as never);
  t = Date.now();
});

describe("compteur et statuts", () => {
  it("compte un joueur une fois (deux appareils), et l'oublie après son départ", () => {
    p.signaler("a", lea, t);
    p.signaler("b", lea, t);
    expect(p.signaler("c", null, t).n).toBe(2);
    expect(p.signaler("c", null, t + PRESENCE_DUREE + 1).n).toBe(1);
  });
  it("garde plus longtemps un onglet en arrière-plan", () => {
    p.signaler("a", lea, t, 0, true);
    expect(p.statuts([1], t + PRESENCE_DUREE + 1)[1]).toEqual({ etat: "en_ligne" });
    expect(p.statuts([1], t + PRESENCE_DUREE_CACHE + 1)[1]).toBeUndefined();
  });
  it("absent après 15 min sans toucher à la page, dans un salon, hors ligne", () => {
    p.signaler("a", lea, t, ABSENT_APRES + 1);
    p.signaler_salon("ABCD", [bob], t);
    expect(p.statuts([1, 2, 3], t)).toEqual({ 1: { etat: "absent" }, 2: { etat: "en_partie", salon: "ABCD" } });
  });
});

describe("nouvelles d'amis", () => {
  it("la version ne change que pour les joueurs concernés, et toujours en augmentant", () => {
    const avant_lea = p.signaler("a", lea, t).nouvelles, avant_bob = p.signaler("b", bob, t).nouvelles;
    expect(p.signaler("a", lea, t + 5000).nouvelles).toBe(avant_lea);
    p.noter_nouvelles([1], avant_lea);   // même milliseconde : augmente quand même
    const apres = p.signaler("a", lea, t + 5000).nouvelles;
    expect(apres).toBeGreaterThan(avant_lea);
    p.noter_nouvelles([1], avant_lea);
    expect(p.signaler("a", lea, t + 5000).nouvelles).toBeGreaterThan(apres);
    expect(p.signaler("b", bob, t + 5000).nouvelles).toBe(avant_bob);
  });
});
