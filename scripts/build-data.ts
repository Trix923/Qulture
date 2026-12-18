// Construit les données du jeu à partir de data/*.csv.gz :
//   - src/generated/index.json  : index compact embarqué dans le worker (tirage + validation des réponses)
//   - src/generated/assets.json : version des fichiers de public/assets (ajoutée à leurs adresses : les
//                                 navigateurs prennent la nouvelle version dès qu'un fichier change)
//   - public/_d/<n>.json        : détails des œuvres (résumé, créateurs, image...), 32 œuvres par fichier,
//                                 lus par le worker seulement (accès direct bloqué, voir src/index.ts)
//
// Mêmes règles que l'import de la première version du site (PHP) :
//   - les ids suivent l'ordre des fichiers (films, jeux, animés), à partir de 1 ;
//   - les ids des genres suivent leur ordre d'apparition ;
//   - les entités HTML des textes sont décodées, les valeurs vides deviennent null.
//
// Lancement : npm run build:data   (fait aussi par npm run dev, npm test et npm run deploy)

import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";
import { parse } from "csv-parse/sync";
import { decodeHTML } from "entities";
import { mots_de } from "../src/validation/validation.ts";
import type { Categorie, DetailOeuvre, IndexDonnees } from "../src/types.ts";

// Fichiers de données, dans l'ordre des catégories ; un fichier absent est ignoré (séries pas encore créées)
const FICHIERS = ["films.csv.gz", "series.csv.gz", "jeux.csv.gz", "animes.csv.gz"];
const CATEGORIES: Categorie[] = ["film", "serie", "jeu", "anime"];   // même ordre que src/donnees.ts
// Anciennes catégories (première version : films anglais et français séparés)
const ANCIENNES: Record<string, Categorie> = { film_en: "film", film_fr: "film" };
const TAILLE_LOT = 32;

// Niveaux de popularité (voir src/tirage.ts) : rangs limites dans une catégorie
const RANGS = [100, 250, 500];

// Dossier du projet, avec un séparateur à la fin (fileURLToPath : juste aussi sous Windows, "C:\\..." et pas "/C:/...")
const racine = join(dirname(fileURLToPath(import.meta.url)), "..") + sep;
// Version des données : empreinte des fichiers et de FORMAT (à augmenter quand ce script change la façon de
// numéroter ou de classer les œuvres : les parties en cours, gardées dans un cookie, sont alors abandonnées)
const FORMAT = 2;
const hash = createHash("sha256").update(`format ${FORMAT}`);

interface Ligne {
  source: string;
  source_id: string;
  categorie: string;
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

// Les jaquettes TheGamesDB passaient par l'ancien relais image.php : on garde l'adresse d'origine
function adresse_image(image: string): string {
  const m = image.match(/^image\.php\?u=(boxart\/front\/[0-9]+-[0-9]+\.(?:jpg|jpeg|png))$/);
  return m ? "https://cdn.thegamesdb.net/images/medium/" + m[1] : image;
}

const genres = new Map<string, number>();   // nom français -> id
const oeuvres: (DetailOeuvre & { popularite: number })[] = [];

for (const fichier of FICHIERS) {
  if (!existsSync(racine + "data/" + fichier)) continue;
  const brut = readFileSync(racine + "data/" + fichier);
  hash.update(brut);
  const lignes: Ligne[] = parse(gunzipSync(brut), { columns: true, relax_column_count: true });
  for (const l of lignes) {
    const categorie = ANCIENNES[l.categorie] ?? (l.categorie as Categorie);
    if (!CATEGORIES.includes(categorie)) throw new Error(`${fichier} : catégorie inconnue ${l.categorie}`);
    const ids_genres: number[] = [];
    for (const nom of new Set(l.genres.split("|").filter((g) => g !== ""))) {
      if (!genres.has(nom)) genres.set(nom, genres.size + 1);
      ids_genres.push(genres.get(nom)!);
    }
    oeuvres.push({
      id: oeuvres.length + 1,
      source: l.source,
      categorie,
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

// Palier de chaque œuvre dans sa catégorie : 0 = top 100, 1 = top 250, 2 = top 500, 3 = au-delà
// (une œuvre est dans un niveau si sa popularité atteint celle de la N-ième œuvre)
const palier = new Array<number>(oeuvres.length).fill(3);
for (const categorie of CATEGORIES) {
  const de_la_categorie = oeuvres.filter((o) => o.categorie === categorie);
  const pops = de_la_categorie.map((o) => o.popularite).sort((a, b) => b - a);
  const seuils = RANGS.map((rang) => (pops.length >= rang ? pops[rang - 1] : 0));
  for (const o of de_la_categorie) {
    const p = seuils.findIndex((seuil) => o.popularite >= seuil);
    palier[o.id - 1] = p === -1 ? 3 : p;
  }
}

// Noms pour la validation : chaque nom sous forme de mots nettoyés (article gardé), noms séparés par "|"
const noms = oeuvres.map((o) => {
  const liste = [o.titre, ...(o.titre_alt ?? "").split("|").filter((a) => a.trim() !== "")];
  // Le titre principal reste en premier même s'il n'en reste rien (son numéro sert, voir catalogue.ts)
  // Les noms en double (titre alternatif identique au titre une fois nettoyé) ne servent à rien : enlevés
  const [titre, ...alts] = liste.map((n) => mots_de(n, true).join(" "));
  const autres = [...new Set(alts)].filter((n) => n !== "" && n !== titre);
  return [titre, ...autres].join("|");
});

// Genres et années disponibles pour chaque catégorie (choix de la page Mode)
const genres_par_categorie = Object.fromEntries(CATEGORIES.map((c) => [c, [] as number[]])) as Record<Categorie, number[]>;
const annees = Object.fromEntries(CATEGORIES.map((c) => [c, [9999, 0]])) as Record<Categorie, [number, number]>;
for (const o of oeuvres) {
  for (const g of o.genres) if (!genres_par_categorie[o.categorie].includes(g)) genres_par_categorie[o.categorie].push(g);
  if (o.annee !== null) {
    annees[o.categorie][0] = Math.min(annees[o.categorie][0], o.annee);
    annees[o.categorie][1] = Math.max(annees[o.categorie][1], o.annee);
  }
}

// Sites d'où viennent les images (pour la politique de sécurité des pages, voir src/index.ts)
const sites_images = [...new Set(oeuvres.map((o) => new URL(o.image).origin))].sort();

const version = hash.digest("hex").slice(0, 12);
const index: IndexDonnees = {
  version,
  taille_lot: TAILLE_LOT,
  genres: [...genres.keys()],
  genres_par_categorie,
  annees,
  sites_images,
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

// Version des fichiers statiques (CSS, JS, images, sons)
const empreinte_assets = createHash("sha256");
const fichiers_assets = readdirSync(racine + "public/assets", { recursive: true, withFileTypes: true })
  .filter((f) => f.isFile())
  .map((f) => join(f.parentPath, f.name))
  .sort();
for (const chemin of fichiers_assets) {
  // Chemin avec des "/" quel que soit le système : la version est la même sous Windows et Linux
  empreinte_assets.update(relative(racine, chemin).split(sep).join("/")).update(readFileSync(chemin));
}
writeFileSync(racine + "src/generated/assets.json", JSON.stringify({ version: empreinte_assets.digest("hex").slice(0, 10) }));

const parCategorie = CATEGORIES.map((c) => `${c} ${oeuvres.filter((o) => o.categorie === c).length}`).join(", ");
console.log(`${oeuvres.length} œuvres (${parCategorie}), ${genres.size} genres, ` +
  `${Math.ceil(oeuvres.length / TAILLE_LOT)} fichiers de détails, version des données ${version}.`);
