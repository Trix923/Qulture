// Construit les données du jeu à partir de data/*.csv.gz :
//   - src/generated/index.json  : index compact embarqué dans le worker (tirage + validation des réponses)
//   - src/generated/assets.json : version des fichiers de public/assets (ajoutée à leurs adresses : les
//                                 navigateurs prennent la nouvelle version dès qu'un fichier change)
//   - public/_d/<n>.json        : détails des œuvres (résumé, créateurs, image...), 32 œuvres par fichier,
//                                 lus par le worker seulement (accès direct bloqué, voir src/index.ts)
//
// Mêmes règles que l'import de la première version du site (PHP) :
//   - les ids suivent l'ordre des fichiers (films, séries, jeux, animés), à partir de 1 ;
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
import type { Categorie, DetailOeuvre, IndexDonnees, Sorte } from "../src/types.ts";

// Fichiers de données, dans l'ordre des catégories ; un fichier absent est ignoré
const FICHIERS = ["films.csv.gz", "series.csv.gz", "jeux.csv.gz", "animes.csv.gz", "drapeaux.csv.gz", "clubs.csv.gz", "albums.csv.gz", "livres.csv.gz", "esport.csv.gz"];
const CATEGORIES: Categorie[] = ["film", "jeu", "anime", "drapeau", "club", "album", "livre", "esport"];   // même ordre que src/donnees.ts
// Colonne "categorie" des fichiers -> sorte d'œuvre (film_en / film_fr : anciens fichiers de films)
const SORTES: Record<string, Sorte> = { film: "film", film_en: "film", film_fr: "film", serie: "serie", jeu: "jeu", anime: "anime",
  drapeau: "drapeau", club: "club", album: "album", livre: "livre", esport: "esport" };
const categorie_de = (sorte: Sorte): Categorie => (sorte === "serie" ? "film" : sorte);
const TAILLE_LOT = 32;

// Niveaux de popularité (voir src/tirage.ts) : rangs limites dans une catégorie (partagés entre ses sortes,
// par exemple top 100 = 50 films + 50 séries)
const RANGS = [100, 250, 500];

// Dossier du projet, avec un séparateur à la fin (fileURLToPath : juste aussi sous Windows, "C:\\..." et pas "/C:/...")
const racine = join(dirname(fileURLToPath(import.meta.url)), "..") + sep;
// Version des données : empreinte des fichiers et de FORMAT (à augmenter quand ce script change la façon de
// numéroter ou de classer les œuvres : les parties en cours, gardées dans un cookie, sont alors abandonnées)
const FORMAT = 7;   // 4 : page de l'œuvre (lien des vignettes) ; 5 : films ou séries seulement ; 6 : nouvelles catégories ; 7 : liens Wikipédia (albums, clubs)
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
  plateformes?: string;   // jeux : familles de consoles ("pc|playstation"), voir PLATEFORMES
  page?: string;          // adresse de la page de l'œuvre, si la source la donne (IGDB)
}

// Page de l'œuvre sur le site d'où elle vient (lien des vignettes de l'écran de fin)
function page_source(l: Ligne, sorte: string): string | null {
  if (l.page && /^https:\/\//.test(l.page)) return l.page;
  const id = encodeURIComponent(l.source_id);
  if (!id) return null;
  if (l.source === "mal") return `https://myanimelist.net/anime/${id}`;
  if (l.source === "tmdb") return `https://www.themoviedb.org/${sorte === "serie" ? "tv" : "movie"}/${id}`;
  if (l.source === "tgdb") return `https://thegamesdb.net/game.php?id=${id}`;
  if (l.source === "anilist") return `https://anilist.co/anime/${id}`;
  // Sans page connue (albums, anciens clubs) : la recherche de Wikipédia, qui ouvre directement l'article
  // quand il n'y en a qu'un qui correspond
  const recherche = (q: string) => `https://en.wikipedia.org/wiki/Special:Search?go=Go&search=${encodeURIComponent(q)}`;
  if (l.source === "rollingstone") return recherche(`${l.titre} ${l.createurs} album`);
  if (l.source === "logo" && l.categorie === "club") return recherche(`${l.titre} football club`);
  return null;
}

// Familles de consoles des jeux (filtre "Consoles") : l'œuvre garde un nombre dont le bit i dit si elle est
// sortie sur PLATEFORMES[i] (0 : inconnu). L'ordre ne doit pas changer (les bits seraient décalés).
const PLATEFORMES = ["pc", "playstation", "xbox", "nintendo", "mobile", "retro"];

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
const plateformes_oeuvre: number[] = [];

for (const fichier of FICHIERS) {
  if (!existsSync(racine + "data/" + fichier)) continue;
  const brut = readFileSync(racine + "data/" + fichier);
  hash.update(brut);
  const lignes: Ligne[] = parse(gunzipSync(brut), { columns: true, relax_column_count: true });
  for (const l of lignes) {
    const sorte = SORTES[l.categorie];
    if (!sorte) throw new Error(`${fichier} : catégorie inconnue ${l.categorie}`);
    const categorie = categorie_de(sorte);
    const ids_genres: number[] = [];
    for (const nom of new Set(l.genres.split("|").filter((g) => g !== ""))) {
      if (!genres.has(nom)) genres.set(nom, genres.size + 1);
      ids_genres.push(genres.get(nom)!);
    }
    oeuvres.push({
      id: oeuvres.length + 1,
      source: l.source,
      categorie,
      sorte,
      titre: decodeHTML(l.titre),
      titre_alt: texte(l.titre_alt),
      annee: l.annee === "" ? null : Number(l.annee),
      resume: texte(l.resume),
      resume_en: texte(l.resume_en),
      createurs: texte(l.createurs),
      image: adresse_image(l.image),
      genres: ids_genres,
      page: page_source(l, sorte),
      popularite: Number(l.popularite) || 0,
    });
    let masque = 0;
    for (const p of (l.plateformes ?? "").split("|")) {
      const i = PLATEFORMES.indexOf(p.trim());
      if (i !== -1) masque |= 1 << i;
    }
    plateformes_oeuvre.push(masque);
  }
}

// Palier de chaque œuvre dans sa catégorie : 0 = top 100, 1 = top 250, 2 = top 500, 3 = au-delà.
// Chaque sorte d'une catégorie a sa part égale de chaque niveau, classée à part : les séries ont bien moins de
// votes que les films sur TMDB, un seul classement ne garderait presque que des films dans les premiers niveaux.
// (une œuvre est dans un niveau si sa popularité atteint celle de la N-ième œuvre de sa sorte)
const palier = new Array<number>(oeuvres.length).fill(3);
for (const categorie of CATEGORIES) {
  const sortes = [...new Set(oeuvres.filter((o) => o.categorie === categorie).map((o) => o.sorte))];
  for (const sorte of sortes) {
    const de_la_sorte = oeuvres.filter((o) => o.sorte === sorte);
    const pops = de_la_sorte.map((o) => o.popularite).sort((a, b) => b - a);
    const seuils = RANGS.map((r) => Math.round(r / sortes.length)).map((rang) => (pops.length >= rang ? pops[rang - 1] : 0));
    for (const o of de_la_sorte) {
      const p = seuils.findIndex((seuil) => o.popularite >= seuil);
      palier[o.id - 1] = p === -1 ? 3 : p;
    }
  }
}

// Même chose quand on ne joue qu'une sorte (films seuls ou séries seules) : le top 100 des films, etc.
const palier_sorte = new Array<number>(oeuvres.length).fill(3);
for (const sorte of new Set(oeuvres.map((o) => o.sorte))) {
  const de_la_sorte = oeuvres.filter((o) => o.sorte === sorte);
  const pops = de_la_sorte.map((o) => o.popularite).sort((a, b) => b - a);
  const seuils = RANGS.map((rang) => (pops.length >= rang ? pops[rang - 1] : 0));
  for (const o of de_la_sorte) {
    const p = seuils.findIndex((seuil) => o.popularite >= seuil);
    palier_sorte[o.id - 1] = p === -1 ? 3 : p;
  }
}

// Rang de popularité de chaque œuvre parmi celles de sa sorte (0 = la plus populaire). La validation s'en sert :
// une réponse qui désigne une œuvre connue n'est pas refusée à cause d'une œuvre bien moins connue qui lui
// ressemble ("valhalla" : Assassin's Creed Valhalla, pas Valhalla Hills)
const rang = new Array<number>(oeuvres.length).fill(0);
for (const sorte of new Set(oeuvres.map((o) => o.sorte))) {
  oeuvres.filter((o) => o.sorte === sorte).sort((a, b) => b.popularite - a.popularite).forEach((o, i) => { rang[o.id - 1] = i; });
}

// Éditions d'un jeu ("Remastered", "Definitive Edition", "Deluxe"...) : le nom sans l'édition est aussi
// accepté ("BioShock" pour BioShock Remastered, "Mario Kart 8" pour Mario Kart 8 Deluxe)
const EDITION = new RegExp("^(.+?)[\\s:–—-]*\\(?(?:the\\s+)?\\b(remastered|remaster|hd remaster|hd remastered|hd|remake|redux|deluxe|anniversary|" +
  "anniversary edition|definitive edition|deathinitive edition|complete edition|enhanced edition|ultimate edition|" +
  "game of the year edition|goty edition|goty|special edition|legendary edition|royal edition|director'?s cut|" +
  "final cut|gold edition|collector'?s edition|digital deluxe edition|deluxe edition|campaign remastered)\\)?$", "i");
function sans_edition(titre: string): string | null {
  const m = EDITION.exec(titre.trim());
  return m && m[1].trim().length >= 3 ? m[1].trim() : null;
}

// Noms pour la validation : chaque nom sous forme de mots nettoyés (article gardé), noms séparés par "|"
const noms = oeuvres.map((o) => {
  const liste = [o.titre, ...(o.titre_alt ?? "").split("|").filter((a) => a.trim() !== "")];
  const base = o.sorte === "jeu" ? sans_edition(o.titre) : null;   // jeux seulement ("Love Deluxe" est un album)
  if (base) liste.push(base);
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
// (les images servies par Qulture lui-même, en /_i/..., n'en font pas partie)
const sites_images = [...new Set(oeuvres.filter((o) => /^https?:/.test(o.image)).map((o) => new URL(o.image).origin))].sort();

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
  palier_sorte,
  serie: oeuvres.map((o) => (o.sorte === "serie" ? 1 : 0)),
  annee: oeuvres.map((o) => o.annee ?? 0),
  genres_oeuvre: oeuvres.map((o) => o.genres),
  // Familles de consoles présentes dans les données (aucune avec les anciennes données de jeux : pas de filtre)
  plateformes: PLATEFORMES.filter((_, i) => plateformes_oeuvre.some((m) => m & (1 << i))),
  plateformes_toutes: PLATEFORMES,
  plateformes_oeuvre,
  noms,
  rang,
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
// Titres de chaque catégorie, du plus populaire au moins populaire, pour les suggestions pendant la saisie
// d'une réponse (public/assets/titres/<catégorie>.json : [titre, "autre nom|autre nom"]). Ce ne sont que des
// noms : rien n'indique quelle œuvre est à deviner.
mkdirSync(racine + "public/assets/titres", { recursive: true });
for (const c of CATEGORIES) {
  const liste = oeuvres.filter((o) => o.categorie === c).sort((a, b) => b.popularite - a.popularite)
    .map((o) => {
      // 3 autres noms au plus (les animés en ont parfois des dizaines) : assez pour les suggestions
      const alts = [...new Set((o.titre_alt ?? "").split("|").map((a) => a.trim()).filter((a) => a && a !== o.titre))].slice(0, 3);
      return alts.length ? [o.titre, alts.join("|")] : [o.titre];
    });
  writeFileSync(`${racine}public/assets/titres/${c}.json`, JSON.stringify(liste));
}

writeFileSync(racine + "src/generated/assets.json", JSON.stringify({ version: empreinte_assets.digest("hex").slice(0, 10) }));

const sortes_presentes = [...new Set(oeuvres.map((o) => o.sorte))];
const parCategorie = sortes_presentes.map((s) => `${s} ${oeuvres.filter((o) => o.sorte === s).length}`).join(", ");
console.log(`${oeuvres.length} œuvres (${parCategorie}), ${genres.size} genres, ` +
  `${Math.ceil(oeuvres.length / TAILLE_LOT)} fichiers de détails, version des données ${version}.`);
