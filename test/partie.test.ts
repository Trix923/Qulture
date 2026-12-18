// Règles de la partie (points, temps, fin des manches) et lecture des réglages.
import { describe, expect, it } from "vitest";
import { T_TOTAL, VIES, cloturer_si_finie, nouvelle_manche, ouverte, points, temps_reponse } from "../src/partie";
import { lire_reglages, texte_filtres, tirer_oeuvre } from "../src/tirage";

describe("points", () => {
  it("1000 pendant les 2,5 premières secondes", () => {
    expect(points(0)).toBe(1000);
    expect(points(2.5)).toBe(1000);
  });
  it("baisse jusqu'à 1 point à la fin, jamais moins", () => {
    expect(points(16.25)).toBe(501);   // à mi-chemin : 1000 - 999 / 2, arrondi
    expect(points(T_TOTAL)).toBe(1);
    expect(points(100)).toBe(1);
  });
});

describe("temps d'une réponse", () => {
  const manche = { ...nouvelle_manche(1, 0), debut: 0 };
  it("garde le temps du navigateur s'il est proche de celui du serveur", () => {
    expect(temps_reponse(manche, 4.6, 5000)).toBe(4.6);
  });
  it("refuse un temps trop beau : temps du serveur moins une seconde", () => {
    expect(temps_reponse(manche, 0.5, 10000)).toBe(9);
  });
  it("ne dépasse jamais la durée d'une manche", () => {
    expect(temps_reponse(manche, NaN, 60000)).toBe(T_TOTAL);
  });
});

describe("fin des manches", () => {
  it("une manche pas encore commencée reste ouverte", () => {
    const manche = nouvelle_manche(1, 0);
    cloturer_si_finie(manche, 3600 * 1000);
    expect(manche.issue).toBeNull();
  });
  it("bonne réponse vérifiée -> gagnée ; plus de vies -> perdue ; temps dépassé -> temps", () => {
    const gagnee = { ...nouvelle_manche(1, 0), trouvee: true, points: 800 };
    const perdue = { ...nouvelle_manche(1, 0), erreurs: VIES };
    const finie = { ...nouvelle_manche(1, 0), debut: 0 };
    for (const m of [gagnee, perdue, finie]) cloturer_si_finie(m, (T_TOTAL + 1) * 1000);
    expect([gagnee.issue, perdue.issue, finie.issue]).toEqual(["gagne", "perdu", "temps"]);
    expect(gagnee.points).toBe(800);
  });
  it("plus de réponses après le temps, les vies ou une bonne réponse", () => {
    const manche = { ...nouvelle_manche(1, 0), debut: 0 };
    expect(ouverte(manche, 10_000)).toBe(true);
    expect(ouverte(manche, (T_TOTAL + 6) * 1000)).toBe(false);
    expect(ouverte({ ...manche, erreurs: VIES }, 10_000)).toBe(false);
    expect(ouverte({ ...manche, trouvee: true }, 10_000)).toBe(false);
  });
});

describe("réglages", () => {
  it("valeurs inconnues -> valeurs par défaut", () => {
    const r = lire_reglages(new URLSearchParams("type=xyz&niveau=abc&annee_min=2010&annee_max=1990&genres[]=x"));
    expect(r).toMatchObject({ type: "film", categories: ["film_en", "film_fr"], niveau: "grand_public",
      annee_min: 1990, annee_max: 2010, genres: [] });
  });
  it("changer de langue ou relancer ne change pas les réglages de la partie", () => {
    expect(texte_filtres(new URLSearchParams("type=jeu&nouvelle=1&lang=en"))).toBe("type=jeu");
  });
  it("tire une œuvre du bon type, jamais deux fois la même", () => {
    const reglages = lire_reglages(new URLSearchParams("type=anime&niveau=grand_public"));
    const deja: number[] = [];
    for (let i = 0; i < 10; i++) {
      const id = tirer_oeuvre(reglages, deja);
      expect(id).not.toBeNull();
      expect(deja).not.toContain(id);
      deja.push(id!);
    }
  });
});
