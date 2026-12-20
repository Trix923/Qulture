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

describe("réponses plus tolérantes (jeux)", () => {
  const noms = (t: string) => t.split("|").map((n) => preparer_mots(mots_de(n, true)));
  const num = (t: string) => mots_de(t.split("|")[0], true).filter((m) => /^[0-9]+$/.test(m)).join(" ");
  const oeuvre = (t: string, rang?: number) => ({ noms: noms(t), numero: num(t), rang });
  it("un sous-titre qui ne désigne qu'un jeu numéroté : accepté sans le numéro", () => {
    const cible = "Uncharted 2: Among Thieves";
    expect(est_bonne_reponse("among thieves", noms(cible), num(cible), [oeuvre("Sly 3: Honor Among Thieves")])).toBe(true);
  });
  it("une série numérotée sans numéro reste refusée", () => {
    const cible = "Grand Theft Auto V";
    expect(est_bonne_reponse("gta", noms(cible), num(cible), [oeuvre("Grand Theft Auto IV")])).toBe(false);
  });
  it("une œuvre bien moins connue ne cache pas la plus connue", () => {
    const cible = "Assassin's Creed Valhalla";
    expect(est_bonne_reponse("valhalla", noms(cible), "", [oeuvre("Valhalla Hills", 2947)], 394)).toBe(true);
    expect(est_bonne_reponse("valhalla", noms(cible), "", [oeuvre("Valhalla Hills", 600)], 394)).toBe(false);
    // ... sauf si la réponse est exactement son nom
    expect(est_bonne_reponse("valhalla hills", noms(cible), "", [oeuvre("Valhalla Hills", 2947)], 394)).toBe(false);
  });
  it("une autre édition du même jeu ne le cache pas", () => {
    const cible = "The Last of Us";
    const remaster = oeuvre("The Last of Us Remastered|The Last of Us");
    expect(est_bonne_reponse("last of us", noms(cible), "", [remaster])).toBe(true);
    expect(est_bonne_reponse("last of us", noms("The Last of Us Remastered|The Last of Us"), "", [oeuvre(cible)])).toBe(true);
  });
});

describe("éditions d'un même jeu", () => {
  const noms = (t: string) => t.split("|").map((n) => preparer_mots(mots_de(n, true)));
  it("le surnom d'une édition vaut aussi pour l'autre", () => {
    const se = "The Elder Scrolls V: Skyrim - Special Edition|The Elder Scrolls V: Skyrim";
    const autre = { noms: noms("The Elder Scrolls V: Skyrim|Skyrim"), numero: "5" };
    expect(est_bonne_reponse("skyrim", noms(se), "5", [autre])).toBe(true);
  });
});

describe("nom exact d'une autre œuvre", () => {
  const noms = (t: string) => t.split("|").map((n) => preparer_mots(mots_de(n, true)));
  it("refusé même s'il ressemble au nom de l'œuvre avec quelques fautes", () => {
    const cible = noms("The Walking Dead|The Walking Dead: Season One");
    const autre = { noms: noms("The Walking Dead: Season Two"), numero: "" };
    expect(est_bonne_reponse("the walking dead season two", cible, "", [autre])).toBe(false);
    expect(est_bonne_reponse("the walking dead season one", cible, "", [autre])).toBe(true);
    expect(est_bonne_reponse("the walking ded season one", cible, "", [autre])).toBe(true);
  });
});
