// Builds the game data from data/*.csv.gz:
//   - src/generated/index.json : compact index embedded in the worker (drawing + answer validation)
//   - src/generated/assets.json : version of the files of public/assets (added to their addresses, so
//                                 browsers take the new version as soon as a file changes)
//   - public/_d/<n>.json        : details of the works (summary, creators, image...), 32 works per file,
//                                 read by the worker only (direct access is blocked, see src/index.ts)
//
// Same rules as the importer of the first version of the site (PHP):
//   - ids follow the order of the files (films, games, anime), starting at 1;
//   - genre ids follow their order of first appearance;
//   - HTML entities of text fields are decoded, empty values become null.
//
// Run: npm run build:data   (also done by npm run dev and npm run deploy)

import { createHash } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";
import { parse } from "csv-parse/sync";
import { decodeHTML } from "entities";
import { mots_de } from "../src/validation/validation.ts";
import type { Categorie, DetailOeuvre, IndexDonnees, TypeJeu } from "../src/types.ts";

const FICHIERS = ["films.csv.gz", "jeux.csv.gz", "animes.csv.gz"];
const CATEGORIES: Categorie[] = ["film_en", "film_fr", "jeu", "anime"];
export const TAILLE_LOT = 32;

// Popularity levels (see src/niveaux.ts): rank thresholds inside a category
const RANGS = [100, 250, 1000];

// Project folder, with a separator at the end (fileURLToPath: right on Windows too, "C:\\..." and not "/C:/...")
const racine = fileURLToPath(new URL("..", import.meta.url));
const hash = createHash("sha256");

interface Ligne {
  source: string;
  source_id: string;
  categorie: Categorie;
  titre: string;
  titre_alt: string;
  annee: string;
  resume: string;
  resume_en?: string;
  createurs: string;
  image: string;
  popularite: string;
  genres: string;
}

const texte = (v: string | undefined) => {
  const t = decodeHTML(v ?? "");
  return t === "" ? null : t;
};

// TheGamesDB covers were served by the old relay image.php: we keep the real address
function adresse_image(image: string): string {
  const m = image.match(/^image\.php\?u=(boxart\/front\/[0-9]+-[0-9]+\.(?:jpg|jpeg|png))$/);
  return m ? "https://cdn.thegamesdb.net/images/medium/" + m[1] : image;
}

const genres = new Map<string, number>();   // French name -> id
const oeuvres: (DetailOeuvre & { popularite: number })[] = [];

for (const fichier of FICHIERS) {
  const brut = readFileSync(racine + "data/" + fichier);
  hash.update(brut);
  const lignes: Ligne[] = parse(gunzipSync(brut), { columns: true, relax_column_count: true });
  for (const l of lignes) {
    if (!CATEGORIES.includes(l.categorie)) throw new Error(`${fichier}: unknown category ${l.categorie}`);
    const ids_genres: number[] = [];
    for (const nom of new Set(l.genres.split("|").filter((g) => g !== ""))) {
      if (!genres.has(nom)) genres.set(nom, genres.size + 1);
      ids_genres.push(genres.get(nom)!);
    }
    oeuvres.push({
      id: oeuvres.length + 1,
      source: l.source,
      categorie: l.categorie,
      titre: decodeHTML(l.titre),
      titre_alt: texte(l.titre_alt),
      annee: l.annee === "" ? null : Number(l.annee),
      resume: texte(l.resume),
      resume_en: texte(l.resume_en),
      createurs: texte(l.createurs),
      image: adresse_image(l.image),
      genres: ids_genres,
      popularite: Number(l.popularite) || 0,
    });
  }
}

// Level of each work in its category: 0 = top 100, 1 = top 250, 2 = top 1000, 3 = beyond
// (a work is in a level if its popularity reaches the popularity of the N-th work, like in v1)
const palier = new Array<number>(oeuvres.length).fill(3);
const pepites_possibles: Record<string, boolean> = {};
for (const categorie of CATEGORIES) {
  const de_la_categorie = oeuvres.filter((o) => o.categorie === categorie);
  const pops = de_la_categorie.map((o) => o.popularite).sort((a, b) => b - a);
  const seuils = RANGS.map((rang) => (pops.length >= rang ? pops[rang - 1] : 0));
  pepites_possibles[categorie] = pops.length >= RANGS[2];
  for (const o of de_la_categorie) {
    const p = seuils.findIndex((seuil) => o.popularite >= seuil);
    palier[o.id - 1] = p === -1 ? 3 : p;
  }
}

// Names for validation: each name as its cleaned words (article kept), names separated by "|"
const noms = oeuvres.map((o) => {
  const liste = [o.titre, ...(o.titre_alt ?? "").split("|").filter((a) => a.trim() !== "")];
  // The main title stays first even if nothing is left of it (its number is used, see catalogue.ts)
  const [titre, ...alts] = liste.map((n) => mots_de(n, true).join(" "));
  return [titre, ...alts.filter((n) => n !== "")].join("|");
});

// Genres and years available for each game type (choices of the mode page)
const type_de = (c: Categorie): TypeJeu => (c === "jeu" || c === "anime" ? c : "film");
const genres_par_type: Record<TypeJeu, number[]> = { film: [], jeu: [], anime: [] };
const annees: Record<TypeJeu, [number, number]> = { film: [9999, 0], jeu: [9999, 0], anime: [9999, 0] };
for (const o of oeuvres) {
  const type = type_de(o.categorie);
  for (const g of o.genres) if (!genres_par_type[type].includes(g)) genres_par_type[type].push(g);
  if (o.annee !== null) {
    annees[type][0] = Math.min(annees[type][0], o.annee);
    annees[type][1] = Math.max(annees[type][1], o.annee);
  }
}

const version = hash.digest("hex").slice(0, 12);
const index: IndexDonnees = {
  version,
  taille_lot: TAILLE_LOT,
  genres: [...genres.keys()],
  genres_par_type,
  annees,
  pepites_possibles,
  categorie: oeuvres.map((o) => CATEGORIES.indexOf(o.categorie)),
  palier,
  annee: oeuvres.map((o) => o.annee ?? 0),
  genres_oeuvre: oeuvres.map((o) => o.genres),
  noms,
};

mkdirSync(racine + "src/generated", { recursive: true });
writeFileSync(racine + "src/generated/index.json", JSON.stringify(index));

rmSync(racine + "public/_d", { recursive: true, force: true });
mkdirSync(racine + "public/_d", { recursive: true });
for (let debut = 0; debut < oeuvres.length; debut += TAILLE_LOT) {
  const lot = oeuvres.slice(debut, debut + TAILLE_LOT).map(({ popularite, ...detail }) => detail);
  writeFileSync(`${racine}public/_d/${debut / TAILLE_LOT}.json`, JSON.stringify(lot));
}

// Version of the static files (CSS, JS, images, sounds)
const empreinte_assets = createHash("sha256");
const fichiers_assets = readdirSync(racine + "public/assets", { recursive: true, withFileTypes: true })
  .filter((f) => f.isFile())
  .map((f) => join(f.parentPath, f.name))
  .sort();
for (const chemin of fichiers_assets) {
  // Path with "/" whatever the system, so the version is the same on Windows and Linux
  empreinte_assets.update(relative(racine, chemin).split(sep).join("/")).update(readFileSync(chemin));
}
writeFileSync(racine + "src/generated/assets.json", JSON.stringify({ version: empreinte_assets.digest("hex").slice(0, 10) }));

const parCategorie = CATEGORIES.map((c) => `${c} ${oeuvres.filter((o) => o.categorie === c).length}`).join(", ");
console.log(`${oeuvres.length} works (${parCategorie}), ${genres.size} genres, ` +
  `${Math.ceil(oeuvres.length / TAILLE_LOT)} detail files, data version ${version}.`);
