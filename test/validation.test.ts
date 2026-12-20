// Validation des réponses : verdicts qui ne doivent pas changer.
// Petit catalogue écrit à la main (indépendant des données, qui changent) avec les cas expliqués dans
// src/validation/validation.ts : titres numérotés, acronymes, fautes de frappe, noms d'autres œuvres...
// La validation a été vérifiée identique à celle de la première version du site (PHP) sur 4 200 réponses.
import { describe, expect, it } from "vitest";
import { est_bonne_reponse, indice_reponse, mots_de, preparer_mots } from "../src/validation/validation";

// Œuvres de chaque catégorie ; "|" sépare les titres alternatifs
const CATALOGUE: Record<string, string[]> = {
  jeux: ["Grand Theft Auto V", "Grand Theft Auto IV", "Grand Theft Auto: San Andreas", "The Elder Scrolls V: Skyrim", "The Elder Scrolls V: Skyrim VR",
    "Rocket League", "Rocketbirds: Hardboiled Chicken", "Titanfall 2", "Team Fortress 2", "Red Dead Redemption", "Red Dead Redemption: Undead Nightmare",
    "Red Dead Redemption 2", "Total War: WARHAMMER III", "Sid Meier's Civilization VI", "Civilization V", "The Witcher 3: Wild Hunt"],
  films: ["Avatar", "Avatar: The Way of Water", "Toy Story", "Toy Story 2", "Toy Story 3", "Avengers: Infinity War", "Alice in Wonderland", "The Matrix",
    "The Matrix Reloaded", "Spirited Away|Le Voyage de Chihiro"],
  animes: ["Fullmetal Alchemist: Brotherhood|Hagane no Renkinjutsushi: Fullmetal Alchemist", "Fullmetal Alchemist", "JoJo's Bizarre Adventure|JoJo",
    "Neon Genesis Evangelion|Evangelion", "Attack on Titan|Shingeki no Kyojin|L'Attaque des Titans"],
};

// [catégorie, œuvre à deviner, réponse, acceptée ?]
const CAS: [string, string, string, boolean][] = [
  ["jeux", "Grand Theft Auto V", "gta", false],
  ["jeux", "Grand Theft Auto V", "gta 5", true],
  ["jeux", "Grand Theft Auto V", "gta v", true],
  ["jeux", "Grand Theft Auto V", "grand theft auto 5", true],
  ["jeux", "Grand Theft Auto V", "grand theft auto", false],
  ["jeux", "Grand Theft Auto V", "grnd theft auto v", true],
  ["jeux", "The Elder Scrolls V: Skyrim", "skyrim", true],
  ["jeux", "The Elder Scrolls V: Skyrim", "tes 5", false],
  ["jeux", "The Elder Scrolls V: Skyrim", "elder scrolls skyrim", true],
  ["jeux", "The Elder Scrolls V: Skyrim", "skyirm", true],
  ["jeux", "Rocket League", "rl", true],
  ["jeux", "Rocket League", "rocket", true],
  ["jeux", "Rocket League", "rocket leage", true],
  ["jeux", "Titanfall 2", "tf2", true],
  ["jeux", "Titanfall 2", "titanfall 2", true],
  ["jeux", "Titanfall 2", "titanfall", true],
  ["jeux", "Red Dead Redemption", "rdr", true],
  ["jeux", "Red Dead Redemption", "red dead", true],
  ["jeux", "Total War: WARHAMMER III", "tw3", true],
  ["jeux", "Total War: WARHAMMER III", "total war warhammer 3", true],
  ["jeux", "Sid Meier's Civilization VI", "civ 6", true],
  ["jeux", "Sid Meier's Civilization VI", "civ6", true],
  ["jeux", "Sid Meier's Civilization VI", "civilization 6", true],
  ["jeux", "Sid Meier's Civilization VI", "civ", false],
  ["jeux", "The Witcher 3: Wild Hunt", "witcher 3", true],
  ["jeux", "The Witcher 3: Wild Hunt", "the witcher", true],
  ["jeux", "The Witcher 3: Wild Hunt", "tw3", true],
  ["films", "Avatar", "avatar", true],
  ["films", "Avatar", "avtar", true],
  ["films", "Avatar", "the way of water", false],
  ["films", "Toy Story 2", "toy story 2", true],
  ["films", "Toy Story 2", "toy story 3", false],
  ["films", "Toy Story 2", "toy story", false],
  ["films", "Avengers: Infinity War", "aiw", true],
  ["films", "Avengers: Infinity War", "infinity war", true],
  ["films", "Avengers: Infinity War", "avengers", true],
  ["films", "Alice in Wonderland", "aiw", true],
  ["films", "Alice in Wonderland", "alice", true],
  ["films", "The Matrix", "matrix", true],
  ["films", "The Matrix", "the matrix", true],
  ["films", "The Matrix", "la matrice", false],
  ["films", "Spirited Away", "le voyage de chihiro", true],
  ["films", "Spirited Away", "chihiro", true],
  ["films", "Spirited Away", "spirited away", true],
  ["animes", "Fullmetal Alchemist: Brotherhood", "fma brotherhood", true],
  ["animes", "Fullmetal Alchemist: Brotherhood", "fmab", true],
  ["animes", "Fullmetal Alchemist: Brotherhood", "brotherhood", true],
  ["animes", "Fullmetal Alchemist: Brotherhood", "fma", false],
  ["animes", "JoJo's Bizarre Adventure", "jojo", true],
  ["animes", "JoJo's Bizarre Adventure", "jojos", true],
  ["animes", "Attack on Titan", "snk", true],
  ["animes", "Attack on Titan", "aot", true],
  ["animes", "Attack on Titan", "l'attaque des titans", true],
  ["animes", "Attack on Titan", "titans", true],
];

const preparer = (titres: string) => titres.split("|").map((n) => preparer_mots(mots_de(n, true)));
const numero = (titres: string) => mots_de(titres.split("|")[0], true).filter((m) => /^[0-9]+$/.test(m)).join(" ");

function verdict(categorie: string, titre: string, reponse: string): boolean {
  const cible = CATALOGUE[categorie].find((t) => t.split("|")[0] === titre)!;
  const autres = CATALOGUE[categorie].filter((t) => t !== cible).map((t) => ({ noms: preparer(t), numero: numero(t) }));
  return est_bonne_reponse(reponse, preparer(cible), numero(cible), autres);
}

describe("validation des réponses", () => {
  for (const [categorie, titre, reponse, attendu] of CAS) {
    it(`${titre} ← "${reponse}" : ${attendu ? "acceptée" : "refusée"}`, () => {
      expect(verdict(categorie, titre, reponse)).toBe(attendu);
    });
  }
});

describe("réponse refusée mais proche (indice)", () => {
  const nom = (t: string) => preparer_mots(mots_de(t, true));
  it("presque : un peu trop de fautes sur le nom complet", () => {
    const cible = [nom("Interstellar")];
    expect(est_bonne_reponse("inntersttellarr", cible, "", [])).toBe(false);
    expect(indice_reponse("inntersttellarr", cible)).toBe("presque");
    expect(indice_reponse("inception", cible)).toBe("fausse");
  });
  it("preciser : un morceau du nom, mais ambigu", () => {
    const cible = [nom("Avatar The Way of Water")];
    const autre = { noms: [nom("Avatar")], numero: "" };
    expect(est_bonne_reponse("avatar", cible, "", [autre])).toBe(false);
    expect(indice_reponse("avatar", cible)).toBe("preciser");
  });
  it("rien pour une réponse trop courte ou vide", () => {
    expect(indice_reponse("ab", [nom("Abba")])).toBe("fausse");
    expect(indice_reponse("", [nom("Abba")])).toBe("fausse");
  });
});
