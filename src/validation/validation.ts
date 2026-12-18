// Answer validation: decides whether what the player typed names the work to guess.
// Faithful port of the first version of the site (PHP): same rules, same weights.
//
// An answer is accepted in two cases:
//
// A. It is a FULL NAME of the work (title or alternative title), with a few typos tolerated.
//    Always accepted, even if another work has a name that contains it
//    ("avatar" for the movie Avatar, although "Avatar: The Way of Water" also exists).
//
// B. It is a PIECE of a name of the work that points to it ALONE among all works of the same
//    category (movies, games or anime): "jojo", "evangelion", "fma brotherhood", "civ 6"...
//    We measure a DISTANCE between the answer and each name (smaller = closer):
//      - typo: 8;
//      - word written only partly ("rocket" for "Rocketbirds"): 4;
//      - acronym taking a letter from the middle of a word ("tf2" for "Titanfall 2"): 3;
//      - word of the name skipped IN THE MIDDLE of the answer ("tw3" for "Total War: WARHAMMER III"): 4;
//      - word of the name left out before or after the answer: 1 ("skyrim" is closer to
//        "The Elder Scrolls V: Skyrim" than to "The Elder Scrolls V: Skyrim VR").
//    Answer made of words: the work must be STRICTLY the closest of all (otherwise it is ambiguous).
//    Answer using an acronym: accepted unless another work is clearly closer (distance smaller by at
//    least 4); two works almost as close are therefore both accepted ("aiw": Avengers: Infinity War
//    and Alice in Wonderland).
//    The answer is split into pieces (separated by spaces). Each piece matches, in order, words of
//    the name (words of the name can be skipped between two pieces):
//      - either a word written fully or partly, from its start: "civ" for "civilization".
//        From 3 letters on, typos are tolerated ("cov" for "civ");
//      - or an acronym, without any typo: letters taken from consecutive words, at least one per
//        word, the first letter of each word mandatory, the next ones in the order of the word
//        ("fma": F and M from "Fullmetal", A from "Alchemist").
//    A number must match a number of the name exactly ("toy story 2" is never "Toy Story 3").
//    An answer made ONLY of acronyms must have at least 2 letters ("rl" for Rocket League).
//    Numbered works: if the title has a number and the answer, without a number, also matches a
//    work of the category with ANOTHER number, the number is required ("gta" refused for
//    Grand Theft Auto V, "gta 5" needed; "skyrim" stays accepted: Skyrim VR is also a "V").
//
// Both sides are cleaned before comparing: no accents, lowercase, no punctuation,
// "&" = "and" = "et", roman numerals -> digits ("Rocky II" = "Rocky 2").

// Roman numerals II to XX (I, V and X alone are ambiguous: "I, Robot", "X-Men", "V for Vendetta";
// V and X are only converted as the last word)
const ROMAINS: Record<string, number> = {
  ii: 2, iii: 3, iv: 4, vi: 6, vii: 7, viii: 8, ix: 9, xi: 11, xii: 12, xiii: 13, xiv: 14,
  xv: 15, xvi: 16, xvii: 17, xviii: 18, xix: 19, xx: 20,
};
const ARTICLES = new Set(["the", "a", "an", "le", "la", "les", "l", "un", "une"]);

const ACCENTS: Record<string, string> = {
  "à": "a", "á": "a", "â": "a", "ã": "a", "ä": "a", "å": "a", "ā": "a",
  "À": "a", "Á": "a", "Â": "a", "Ã": "a", "Ä": "a", "Å": "a", "Ā": "a",
  "ç": "c", "Ç": "c", "è": "e", "é": "e", "ê": "e", "ë": "e", "ē": "e",
  "È": "e", "É": "e", "Ê": "e", "Ë": "e", "Ē": "e",
  "ì": "i", "í": "i", "î": "i", "ï": "i", "ī": "i", "Ì": "i", "Í": "i", "Î": "i", "Ï": "i", "Ī": "i",
  "ñ": "n", "Ñ": "n", "ò": "o", "ó": "o", "ô": "o", "õ": "o", "ö": "o", "ø": "o", "ō": "o",
  "Ò": "o", "Ó": "o", "Ô": "o", "Õ": "o", "Ö": "o", "Ø": "o", "Ō": "o",
  "ù": "u", "ú": "u", "û": "u", "ü": "u", "ū": "u", "Ù": "u", "Ú": "u", "Û": "u", "Ü": "u", "Ū": "u",
  "ý": "y", "ÿ": "y", "Ý": "y", "œ": "oe", "Œ": "oe", "æ": "ae", "Æ": "ae", "ß": "ss",
  "’": "'", "‘": "'",
};
const RE_ACCENTS = new RegExp("[" + Object.keys(ACCENTS).join("") + "]", "g");

const est_nombre = (s: string) => /^[0-9]+$/.test(s);
const est_lettres = (s: string) => /^[a-z]+$/.test(s);
// Cleaned words are made of letters only or digits only (normaliser separates them): looking at the
// first character is enough, and much faster than a regular expression.
const commence_par_lettre = (s: string) => s.charCodeAt(0) >= 97;

export function normaliser(texte: string): string {
  // Only A-Z are lowercased (like PHP's strtolower): any other character disappears below
  let t = texte.replace(RE_ACCENTS, (c) => ACCENTS[c]).replace(/[A-Z]/g, (c) => c.toLowerCase());
  t = t.replaceAll("&", " et ");
  t = t.replace(/(\w)['’]s\b/g, "$1s");      // "Meier's" -> "meiers"
  t = t.replace(/[^a-z0-9]+/g, " ");         // everything else -> space
  t = t.replace(/([a-z])(\d)/g, "$1 $2");    // "civ6" -> "civ 6"
  t = t.replace(/(\d)([a-z])/g, "$1 $2");
  return t.trim();
}

// Cleaned words. keepArticle = false: the leading article is removed ("The Matrix" -> "matrix")
export function mots_de(texte: string, garder_article = true): string[] {
  const mots = normaliser(texte).split(" ").filter((m) => m.length > 0);
  return convertir_mots(mots, garder_article);
}

function convertir_mots(mots: string[], garder_article: boolean): string[] {
  const n = mots.length;
  const resultat = mots.map((mot, i) => {
    if (mot === "and") return "et";
    if (mot in ROMAINS) return String(ROMAINS[mot]);
    if (i === n - 1 && i > 0 && (mot === "v" || mot === "x")) return mot === "v" ? "5" : "10";
    return mot;
  });
  if (!garder_article && n > 1 && ARTICLES.has(resultat[0])) resultat.shift();
  return resultat;
}

// Damerau-Levenshtein distance (adjacent transpositions version): minimum number of insertions,
// deletions, substitutions or swaps of two neighbour letters to go from a to b.
// Only the last three rows of the table are kept (reused buffers: no allocation per call).
// max: we only want to know if the distance is at most max. As soon as two rows in a row are all above
// max, the distance is too (every cell comes from the two previous rows): we stop and return max + 1.
let rangees = [new Int32Array(64), new Int32Array(64), new Int32Array(64)];
export function distance(a: string, b: string, max = Infinity): number {
  const la = a.length;
  const lb = b.length;
  if (rangees[0].length <= lb) rangees = [new Int32Array(lb + 1), new Int32Array(lb + 1), new Int32Array(lb + 1)];
  let avant = rangees[0];   // row i - 2
  let prec = rangees[1];    // row i - 1
  let cour = rangees[2];    // row i
  for (let j = 0; j <= lb; j++) prec[j] = j;
  let min_prec = 0;
  for (let i = 1; i <= la; i++) {
    cour[0] = i;
    let min_cour = i;
    const ca = a.charCodeAt(i - 1);
    for (let j = 1; j <= lb; j++) {
      const cb = b.charCodeAt(j - 1);
      let v = Math.min(prec[j] + 1, cour[j - 1] + 1, prec[j - 1] + (ca === cb ? 0 : 1));
      if (i > 1 && j > 1 && ca === b.charCodeAt(j - 2) && a.charCodeAt(i - 2) === cb) {
        v = Math.min(v, avant[j - 2] + 1);
      }
      cour[j] = v;
      if (v < min_cour) min_cour = v;
    }
    if (min_cour > max && min_prec > max) return max + 1;
    min_prec = min_cour;
    const libre = avant;
    avant = prec;
    prec = cour;
    cour = libre;
  }
  return prec[lb];
}

function nombres(mots: string[]): string {
  return mots.filter(est_nombre).join(" ");
}

// ---------- Prepared names ----------
// Cleaning a name only depends on the name: it is done once, at build time, for every work.
//   mots:    words of the name (article kept), for pieces and acronyms
//   complet: name without article and without spaces, for the full-name comparison
//   nombres: its numbers, which must be identical to the answer's
export interface NomPrepare {
  mots: string[];
  complet: string;
  nombres: string;
}

// From the words of a name (article kept, already converted): see mots_de
export function preparer_mots(mots: string[]): NomPrepare {
  const sans_article = mots.length > 1 && ARTICLES.has(mots[0]) ? mots.slice(1) : mots;
  return { mots, complet: sans_article.join(""), nombres: nombres(sans_article) };
}

export function preparer_nom(nom: string): NomPrepare {
  return preparer_mots(mots_de(nom, true));
}

// Names of a work: title + alternative titles (separated by "|")
export function noms_oeuvre(titre: string, titre_alt: string | null): string[] {
  const noms = [titre];
  for (const alt of (titre_alt ?? "").split("|")) {
    if (alt.trim() !== "") noms.push(alt);
  }
  return noms;
}

// ---------- A. Full name ----------
// Typos tolerated by name length (spaces ignored): 0 up to 4 letters, 1 up to 8, 2 up to 15,
// 3 beyond. Numbers must be identical.
function fautes_nom_complet(longueur: number): number {
  if (longueur <= 4) return 0;
  if (longueur <= 8) return 1;
  if (longueur <= 15) return 2;
  return 3;
}

function est_nom_complet(reponse: Reponse, nom: NomPrepare): boolean {
  if (reponse.sans_article.length === 0 || reponse.nombres_sans_article !== nom.nombres) return false;
  const a = reponse.complet;
  const b = nom.complet;
  if (a === b) return true;
  const fautes = fautes_nom_complet(b.length);
  if (Math.abs(a.length - b.length) > fautes) return false;
  return distance(a, b, fautes) <= fautes;
}

// ---------- B. Piece of the name ----------

// Typos tolerated for a word written fully or partly: none under 3 letters
function fautes_mot(longueur: number): number {
  if (longueur < 3) return 0;
  if (longueur < 8) return 1;
  return 2;
}

export const PAS_DE_CORRESPONDANCE = 100000;
const POIDS_FAUTE = 8;
const POIDS_PARTIEL = 4;          // word written partly
const POIDS_LETTRE_INTERNE = 3;   // acronym with a letter from the middle of a word
const POIDS_MOT_SAUTE = 4;        // word of the name skipped in the middle of the answer
const POIDS_MOT_HORS = 1;         // word of the name left out before or after the answer
const TOLERANCE_ACRONYME = 4;      // another work must be closer by at least this to refuse an acronym
const TOLERANCE_ACRONYME_COURT = 1; // 2-character acronym ("rl"): refused as soon as another work is closer

// Weights for words "outside" and "skipped": the constants above, except during
// couverture_complete, which changes them to count those words.
interface Poids {
  hors: number;
  saute: number;
}
const POIDS_NORMAUX: Poids = { hors: POIDS_MOT_HORS, saute: POIDS_MOT_SAUTE };
const POIDS_COUVERTURE: Poids = { hors: 1000, saute: PAS_DE_CORRESPONDANCE };

// Distance for piece m to be word mot, fully or only its start; PAS_DE_CORRESPONDANCE if too far.
// The same words come back in thousands of names ("the", "of", "war"...): results are kept for the
// answer being checked (memo_mots, emptied by est_bonne_reponse).
let memo_mots = new Map<string, Map<string, number>>();
function ecart_mot(m: string, mot: string): number {
  let memo = memo_mots.get(m);
  if (memo === undefined) {
    memo = new Map();
    memo_mots.set(m, memo);
  }
  let e = memo.get(mot);
  if (e === undefined) {
    e = calculer_ecart_mot(m, mot);
    memo.set(mot, e);
  }
  return e;
}

function calculer_ecart_mot(m: string, mot: string): number {
  if (est_nombre(m) || est_nombre(mot)) return m === mot ? 0 : PAS_DE_CORRESPONDANCE;
  if (m === mot) return 0;
  const l = m.length;
  if (l < 2) return PAS_DE_CORRESPONDANCE;   // a single letter does not abbreviate a word
  if (l < mot.length && mot.startsWith(m)) return POIDS_PARTIEL;
  const tolere = fautes_mot(l);
  if (tolere === 0) return PAS_DE_CORRESPONDANCE;
  let meilleur = PAS_DE_CORRESPONDANCE;
  if (Math.abs(mot.length - l) <= tolere) {
    const f = distance(m, mot, tolere);               // whole word with typos
    if (f <= tolere) meilleur = POIDS_FAUTE * f;
  }
  if (l < mot.length) {
    const f = distance(m, mot.slice(0, l), tolere);   // start of the word with typos
    if (f <= tolere) meilleur = Math.min(meilleur, POIDS_FAUTE * f + POIDS_PARTIEL);
  }
  return meilleur;
}

// Positions where an acronym started at letter pos of m can end, on word mot: letter pos must be
// the 1st letter of the word, then 0, 1, 2... following letters of m found in order in the rest of
// the word. Returns the positions of m right after this word.
function fins_possibles(m: string, pos: number, mot: string): number[] {
  if (m[pos] !== mot[0]) return [];
  const fins = [pos + 1];
  let k = 1;
  for (let p = pos + 1; p < m.length; p++) {
    const trouve = mot.indexOf(m[p], k);
    if (trouve === -1) break;
    k = trouve + 1;
    fins.push(p + 1);
  }
  return fins;
}

// Same as ecart_morceau_du_nom, faster, for a ONE-piece answer (the most common case)
function ecart_un_morceau(m: string, mots: string[], acronymes: boolean, poids: Poids): number {
  const nb_mots = mots.length;
  let meilleur = PAS_DE_CORRESPONDANCE;
  for (const mot of mots) {
    meilleur = Math.min(meilleur, ecart_mot(m, mot) + (nb_mots - 1) * poids.hors);
  }
  if (!acronymes || !est_lettres(m) || meilleur === (nb_mots - 1) * poids.hors) return meilleur;
  const longueur = m.length;
  for (let j = 0; j < nb_mots; j++) {
    if (mots[j][0] !== m[0]) continue;
    // Possible states: [position in m, a letter taken from the middle of a word?], word after word
    let etats: [number, boolean][] = [[0, false]];
    for (let k = j; k < nb_mots && etats.length > 0; k++) {
      if (est_nombre(mots[k])) break;
      const suivants = new Map<string, [number, boolean]>();
      for (const [pos, interne] of etats) {
        if (pos >= longueur) continue;
        for (const fin of fins_possibles(m, pos, mots[k])) {
          const etat: [number, boolean] = [fin, interne || fin > pos + 1];
          if (fin === longueur) {
            const nb = k - j + 1;
            if (longueur < 2) continue;
            meilleur = Math.min(meilleur, (etat[1] ? POIDS_LETTRE_INTERNE : 0) + (nb_mots - nb) * poids.hors);
          } else {
            suivants.set(fin + (etat[1] ? "i" : ""), etat);
          }
        }
      }
      etats = [...suivants.values()];
    }
  }
  return meilleur;
}

// Minimum distance for the answer (list of pieces) to match a part of the name (list of words);
// PAS_DE_CORRESPONDANCE if it does not. acronymes = false: no acronym at all.
// State of the comparison in progress (module variables rather than closures: this runs for thousands
// of names per answer, and creating functions and arrays each time costs more than the work itself).
let dp_morceaux: string[] = [];
let dp_lettres_seules: boolean[] = [];   // piece made of letters only (could be an acronym)
let dp_mots: string[] = [];
let dp_nb_morceaux = 0;
let dp_nb_mots = 0;
let dp_lettres = 0;
let dp_acronymes = true;
let dp_poids: Poids = POIDS_NORMAUX;
// dp_memo[(i * (nb_mots + 1) + j) * 2 + pas_que_acronymes] : result of couvre, -1 = not computed yet
let dp_memo = new Int32Array(256);

function ecart_morceau_du_nom(morceaux: string[], mots: string[], acronymes: boolean, poids: Poids): number {
  if (morceaux.length === 1) return ecart_un_morceau(morceaux[0], mots, acronymes, poids);
  dp_morceaux = morceaux;
  dp_lettres_seules = morceaux.map(commence_par_lettre);
  dp_mots = mots;
  dp_nb_morceaux = morceaux.length;
  dp_nb_mots = mots.length;
  dp_lettres = morceaux.join("").length;
  dp_acronymes = acronymes;
  dp_poids = poids;
  const taille = (dp_nb_morceaux + 1) * (dp_nb_mots + 1) * 2;
  if (dp_memo.length < taille) dp_memo = new Int32Array(taille * 2);
  dp_memo.fill(-1, 0, taille);
  return couvre(0, 0, false);
}

// i: piece to place, j: first free word,
// pas_que_acronymes: a piece was already placed otherwise than as a multi-word acronym
function couvre(i: number, j: number, pas_que_acronymes: boolean): number {
  if (i === dp_nb_morceaux) {
    if (!pas_que_acronymes && dp_lettres < 2) return PAS_DE_CORRESPONDANCE;
    return (dp_nb_mots - j) * dp_poids.hors;
  }
  if (j >= dp_nb_mots) return PAS_DE_CORRESPONDANCE;
  const cle = (i * (dp_nb_mots + 1) + j) * 2 + (pas_que_acronymes ? 1 : 0);
  if (dp_memo[cle] !== -1) return dp_memo[cle];
  // Skip this word: before the answer it is "outside"; in the middle it is "skipped"
  let meilleur = (i === 0 ? dp_poids.hors : dp_poids.saute) + couvre(i, j + 1, pas_que_acronymes);
  const e = ecart_mot(dp_morceaux[i], dp_mots[j]);
  if (e < meilleur) meilleur = Math.min(meilleur, e + couvre(i + 1, j + 1, true));
  if (dp_acronymes && dp_lettres_seules[i]) {
    meilleur = Math.min(meilleur, acronyme(i, 0, j, 0, false, pas_que_acronymes));
  }
  const resultat = Math.min(meilleur, PAS_DE_CORRESPONDANCE);
  dp_memo[cle] = resultat;
  return resultat;
}

// Acronym: piece i, from its letter pos, on words from j (nb: words already taken,
// interne: a letter was already taken from the middle of a word)
function acronyme(i: number, pos: number, j: number, nb: number, interne: boolean, pas_que_acronymes: boolean): number {
  const m = dp_morceaux[i];
  if (pos === m.length) {
    // An "acronym" on a single word counts as an abbreviation
    return Math.min(PAS_DE_CORRESPONDANCE,
      (interne ? POIDS_LETTRE_INTERNE : 0) + couvre(i + 1, j, pas_que_acronymes || (nb === 1 && m.length >= 2)));
  }
  if (j >= dp_nb_mots || !commence_par_lettre(dp_mots[j])) return PAS_DE_CORRESPONDANCE;
  // Same as fins_possibles, without building the list
  const mot = dp_mots[j];
  if (m.charCodeAt(pos) !== mot.charCodeAt(0)) return PAS_DE_CORRESPONDANCE;
  let meilleur = acronyme(i, pos + 1, j + 1, nb + 1, interne, pas_que_acronymes);
  let k = 1;
  for (let p = pos + 1; p < m.length; p++) {
    const trouve = mot.indexOf(m[p], k);
    if (trouve === -1) break;
    k = trouve + 1;
    meilleur = Math.min(meilleur, acronyme(i, p + 1, j + 1, nb + 1, true, pas_que_acronymes));
  }
  return meilleur;
}

// Quick filter, BEFORE the detailed (slow) comparison: can each piece of the answer match a word
// of the name? Same first letter, or (3+ letters, typos tolerated) a typo at the start still possible.
function peut_correspondre(morceaux: string[], mots: string[]): boolean {
  for (const m of morceaux) {
    let trouve = false;
    for (const mot of mots) {
      if (est_nombre(m)) {
        trouve = m === mot;
      } else {
        trouve = m[0] === mot[0]
          || (m.length >= 3 && mot.length >= 2 && (m[1] === mot[1] || m[0] === mot[1] || m[1] === mot[0]));
      }
      if (trouve) break;
    }
    if (!trouve) return false;
  }
  return true;
}

// Second filter, exact this time (it only removes names that could not match anyway): each piece
// must be placeable on at least one word, as a word or its start (ecart_mot, kept in memory for the
// answer), or as the start of an acronym (same first letter, not a number).
function chaque_morceau_placable(morceaux: string[], mots: string[], acronymes: boolean): boolean {
  for (const m of morceaux) {
    const acronyme_possible = acronymes && est_lettres(m);
    let place = false;
    for (const mot of mots) {
      if ((acronyme_possible && mot[0] === m[0] && !est_nombre(mot)) || ecart_mot(m, mot) < PAS_DE_CORRESPONDANCE) {
        place = true;
        break;
      }
    }
    if (!place) return false;
  }
  return true;
}

// The answer, cleaned once
export interface Reponse {
  morceaux: string[];             // words, article kept
  sans_article: string[];         // words without the leading article
  complet: string;                // sans_article without spaces
  nombres_sans_article: string;
}

export function preparer_reponse(texte: string): Reponse {
  const morceaux = mots_de(texte, true);
  const sans_article = mots_de(texte, false);
  return { morceaux, sans_article, complet: sans_article.join(""), nombres_sans_article: nombres(sans_article) };
}

// Minimum distance for the answer to match one of the names of the work:
// -1 if it is a full name (case A), PAS_DE_CORRESPONDANCE if nothing matches.
function ecart_oeuvre(reponse: Reponse, noms: NomPrepare[], acronymes = true, tri_rapide = false): number {
  for (const nom of noms) {
    if (est_nom_complet(reponse, nom)) return -1;
  }
  let meilleur = PAS_DE_CORRESPONDANCE;
  for (const nom of noms) {
    if (tri_rapide && !peut_correspondre(reponse.morceaux, nom.mots)) continue;
    if (!chaque_morceau_placable(reponse.morceaux, nom.mots, acronymes)) continue;
    meilleur = Math.min(meilleur, ecart_morceau_du_nom(reponse.morceaux, nom.mots, acronymes, POIDS_NORMAUX));
  }
  return meilleur;
}

// Does the answer cover one of the names entirely, or almost (one word left out, on a name of at
// least 4 words)? "rl" covers Rocket League; "rdr" only covers the start of
// Red Dead Redemption: Undead Nightmare.
function couverture_complete(morceaux: string[], noms: NomPrepare[]): boolean {
  for (const nom of noms) {
    const e = ecart_morceau_du_nom(morceaux, nom.mots, true, POIDS_COUVERTURE);
    if (e >= PAS_DE_CORRESPONDANCE) continue;
    const hors = Math.floor(e / 1000);
    if (hors === 0 || (hors === 1 && nom.mots.length >= 4)) return true;
  }
  return false;
}

// Another work of the same category, ready for est_bonne_reponse
export interface AutreOeuvre {
  noms: NomPrepare[];
  numero: string;   // numbers of its main title ("5" for Grand Theft Auto V)
}

// Final decision. cible: names of the work to guess (main title first); autres: the other works
// of the same category.
export function est_bonne_reponse(texte: string, cible: NomPrepare[], numero_cible: string, autres: Iterable<AutreOeuvre>): boolean {
  memo_mots = new Map();
  const reponse = preparer_reponse(texte);
  const morceaux = reponse.morceaux;
  if (morceaux.length === 0) return false;
  const ecart = ecart_oeuvre(reponse, cible);
  if (ecart === -1) return true;                          // full name: always accepted
  if (ecart >= PAS_DE_CORRESPONDANCE) return false;
  // Does the answer need an acronym to be this close? Then we are more tolerant
  const avec_acronyme = ecart_oeuvre(reponse, cible, false) > ecart;
  const court = morceaux.join("").replaceAll(" ", "").length <= 2;
  const tolerance = avec_acronyme ? (court ? TOLERANCE_ACRONYME_COURT : TOLERANCE_ACRONYME) : 0;
  // Acronym priority: an acronym that only covers part of the name is refused if another work is
  // covered entirely or almost. Computed only when needed.
  let partiel: boolean | null = null;
  const sans_numero = nombres(morceaux) === "";
  for (const autre of autres) {
    const e = ecart_oeuvre(reponse, autre.noms, true, true);
    if (e === -1) return false;                           // it is the full name of another work
    if (e + tolerance <= ecart) return false;             // another work is (clearly) closer
    if (avec_acronyme && e < PAS_DE_CORRESPONDANCE) {
      if (partiel === null) partiel = !couverture_complete(morceaux, cible);
      if (partiel && couverture_complete(morceaux, autre.noms)) return false;
    }
    // Another version with another number also matches: the number was needed
    if (numero_cible !== "" && sans_numero && e < PAS_DE_CORRESPONDANCE && autre.numero !== numero_cible) return false;
  }
  return true;
}

// Numbers of a title, as used for numero_cible / AutreOeuvre.numero
export function numero_titre(titre: string): string {
  return nombres(mots_de(titre, true));
}
