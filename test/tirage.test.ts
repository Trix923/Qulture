// Filtre des consoles (jeux) : on simule des familles de consoles sur quelques jeux, l'index en mémoire est
// remis comme avant à la fin (les données actuelles des jeux n'ont pas encore de consoles).
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { CATEGORIES, INDEX } from "../src/donnees";
import { lire_reglages, tirer_oeuvre } from "../src/tirage";

const jeux = INDEX.categorie.map((c, i) => (CATEGORIES[c] === "jeu" && INDEX.palier[i] === 0 && INDEX.annee[i] > 0 ? i : -1)).filter((i) => i >= 0);
const avant = { plateformes: INDEX.plateformes, oeuvre: INDEX.plateformes_oeuvre };
const PC = 1, PS = 2, XBOX = 4;   // bits de "pc", "playstation", "xbox"

beforeAll(() => {
  INDEX.plateformes = ["pc", "playstation", "xbox"];
  INDEX.plateformes_oeuvre = INDEX.categorie.map(() => 0);
  INDEX.plateformes_oeuvre[jeux[0]] = PC | PS | XBOX;
  INDEX.plateformes_oeuvre[jeux[1]] = PC | PS;
  INDEX.plateformes_oeuvre[jeux[2]] = PS;
});
afterAll(() => {
  INDEX.plateformes = avant.plateformes;
  INDEX.plateformes_oeuvre = avant.oeuvre;
});

const tous = (filtres: string) => {
  const r = lire_reglages(new URLSearchParams(filtres));
  const tires: number[] = [];
  for (let id = tirer_oeuvre(r, tires); id !== null; id = tirer_oeuvre(r, tires)) tires.push(id);
  return tires.map((id) => id - 1).sort((a, b) => a - b);
};

describe("filtre des consoles", () => {
  it("garde les jeux sortis sur TOUTES les consoles cochées", () => {
    expect(tous("type=jeu&plateformes[]=playstation")).toEqual([jeux[0], jeux[1], jeux[2]]);
    expect(tous("type=jeu&plateformes[]=playstation&plateformes[]=pc")).toEqual([jeux[0], jeux[1]]);
    expect(tous("type=jeu&plateformes[]=xbox&plateformes[]=pc")).toEqual([jeux[0]]);
  });
  it("aucune console cochée, ou une console inconnue : tous les jeux", () => {
    expect(tous("type=jeu").length).toBeGreaterThan(3);
    expect(tous("type=jeu&plateformes[]=amiga").length).toBeGreaterThan(3);
  });
});
