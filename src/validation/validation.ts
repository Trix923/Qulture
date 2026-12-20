// Validation des réponses : décide si ce que le joueur a tapé désigne l'œuvre à deviner.
// Mêmes règles et mêmes poids que la première version du site (PHP), vérifié sur 4 200 réponses.
//
// Une réponse est acceptée dans deux cas :
//
// A. C'est un NOM COMPLET de l'œuvre (titre ou titre alternatif), avec quelques fautes de frappe
//    tolérées. Toujours accepté, même si une autre œuvre porte un nom qui le contient
//    ("avatar" pour le film Avatar, alors qu'il existe aussi "Avatar: The Way of Water").
//
// B. C'est un MORCEAU d'un nom de l'œuvre qui ne désigne qu'ELLE parmi toutes les œuvres de la même
//    catégorie (films, jeux ou animés) : "jojo", "evangelion", "fma brotherhood", "civ 6"...
//    On mesure un ÉCART entre la réponse et chaque nom (plus il est petit, plus la réponse est proche) :
//      - faute de frappe : 8 ;
//      - mot écrit seulement en partie ("rocket" pour "Rocketbirds") : 4 ;
//      - acronyme qui prend une lettre au milieu d'un mot ("tf2" pour "Titanfall 2") : 3 ;
//      - mot du nom sauté AU MILIEU de la réponse ("tw3" pour "Total War: WARHAMMER III") : 4 ;
//      - mot du nom laissé de côté avant ou après la réponse : 1 ("skyrim" est plus proche de
//        "The Elder Scrolls V: Skyrim" que de "The Elder Scrolls V: Skyrim VR").
//    Réponse en mots : l'œuvre doit être STRICTEMENT la plus proche de toutes (sinon c'est ambigu).
//    Réponse avec un acronyme : elle est acceptée sauf si une autre œuvre est nettement plus proche
//    (écart plus petit d'au moins 4) ; deux œuvres presque aussi proches sont donc acceptées toutes
//    les deux ("aiw" : Avengers: Infinity War et Alice in Wonderland).
//    La réponse est découpée en morceaux (séparés par des espaces). Chaque morceau correspond, dans
//    l'ordre, à des mots du nom (on peut sauter des mots du nom entre deux morceaux) :
//      - soit un mot écrit en entier ou en partie, à partir du début : "civ" pour "civilization".
//        À partir de 3 lettres, les fautes de frappe sont tolérées ("cov" pour "civ") ;
//      - soit un acronyme, sans aucune faute : des lettres prises dans des mots qui se suivent,
//        au moins une par mot, la première lettre de chaque mot obligatoirement, les suivantes dans
//        l'ordre du mot ("fma" : F et M de "Fullmetal", A de "Alchemist").
//    Un nombre doit correspondre exactement à un nombre du nom ("toy story 2" n'est jamais "Toy Story 3").
//    Une réponse faite UNIQUEMENT d'acronymes doit avoir au moins 2 lettres ("rl" pour Rocket League).
//    Œuvres numérotées : si le titre a un numéro et que la réponse, sans numéro, correspond aussi à une
//    œuvre de la catégorie qui a un AUTRE numéro, il faut donner le numéro ("gta" refusé pour
//    Grand Theft Auto V, il faut "gta 5" ; "skyrim" reste accepté : Skyrim VR est aussi un "V").
//
// Nettoyage des deux côtés avant de comparer : sans accents, minuscules, sans ponctuation,
// "&" = "and" = "et", chiffres romains -> chiffres ("Rocky II" = "Rocky 2").

// Chiffres romains de II à XX (I, V et X seuls sont ambigus : "I, Robot", "X-Men", "V pour Vendetta" ;
// V et X ne sont convertis qu'en dernier mot)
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
// Lettres accentuées -> lettres simples
const RE_ACCENTS = new RegExp("[" + Object.keys(ACCENTS).join("") + "]", "g");

const est_nombre = (s: string) => /^[0-9]+$/.test(s);
const est_lettres = (s: string) => /^[a-z]+$/.test(s);
// Les mots nettoyés sont faits uniquement de lettres ou uniquement de chiffres (normaliser les sépare) :
// regarder le premier caractère suffit, et c'est bien plus rapide qu'une expression régulière.
const commence_par_lettre = (s: string) => s.charCodeAt(0) >= 97;

export function normaliser(texte: string): string {
  // Seuls A-Z passent en minuscules : tout autre caractère spécial disparaît plus bas
  let t = texte.replace(RE_ACCENTS, (c) => ACCENTS[c]).replace(/[A-Z]/g, (c) => c.toLowerCase());
  t = t.replaceAll("&", " et ");
  t = t.replace(/(\w)['’]s\b/g, "$1s");      // "Meier's" -> "meiers"
  t = t.replace(/[^a-z0-9]+/g, " ");         // tout le reste -> espace
  t = t.replace(/([a-z])(\d)/g, "$1 $2");    // "civ6" -> "civ 6"
  t = t.replace(/(\d)([a-z])/g, "$1 $2");
  return t.trim();
}

// Liste des mots nettoyés. garder_article = false : on enlève l'article du début ("The Matrix" -> "matrix")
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

// Distance de Damerau-Levenshtein (version "inversions de lettres voisines") : nombre minimum d'ajouts,
// suppressions, remplacements ou inversions de deux lettres voisines pour passer de a à b.
// On ne garde que les trois dernières lignes du tableau (tableaux réutilisés : rien à créer à chaque appel).
// max : on veut seulement savoir si la distance est au plus max. Dès que deux lignes de suite dépassent
// max partout, la distance aussi (chaque case vient des deux lignes d'avant) : on s'arrête et on renvoie max + 1.
let rangees = [new Int32Array(64), new Int32Array(64), new Int32Array(64)];
export function distance(a: string, b: string, max = Infinity): number {
  const la = a.length;
  const lb = b.length;
  if (rangees[0].length <= lb) rangees = [new Int32Array(lb + 1), new Int32Array(lb + 1), new Int32Array(lb + 1)];
  let avant = rangees[0];   // ligne i - 2
  let prec = rangees[1];    // ligne i - 1
  let cour = rangees[2];    // ligne i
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

// ---------- Noms préparés ----------
// Le nettoyage d'un nom ne dépend que du nom : il est fait une seule fois, à la construction des données
// (scripts/build-data.ts), et la préparation au démarrage du worker (catalogue.ts).
//   mots    : mots du nom (article gardé), pour les morceaux et les acronymes
//   complet : nom sans article et sans espaces, pour la comparaison du nom complet
//   nombres : ses nombres, qui doivent être identiques à ceux de la réponse
export interface NomPrepare {
  mots: string[];
  complet: string;
  nombres: string;
}

// À partir des mots d'un nom (article gardé, déjà convertis : voir mots_de)
export function preparer_mots(mots: string[]): NomPrepare {
  const sans_article = mots.length > 1 && ARTICLES.has(mots[0]) ? mots.slice(1) : mots;
  return { mots, complet: sans_article.join(""), nombres: nombres(sans_article) };
}

// ---------- A. Nom complet ----------
// Fautes tolérées selon la longueur du nom (espaces ignorés) : 0 jusqu'à 4 lettres, 1 jusqu'à 8,
// 2 jusqu'à 15, 3 au-delà. Les nombres doivent être identiques.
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
  if (Math.abs(a.length - b.length) > fautes) return false;   // trop de lettres d'écart : inutile de calculer
  return distance(a, b, fautes) <= fautes;
}

// ---------- B. Morceau du nom ----------

// Fautes tolérées pour un mot écrit en entier ou en partie : aucune en dessous de 3 lettres
function fautes_mot(longueur: number): number {
  if (longueur < 3) return 0;
  if (longueur < 8) return 1;
  return 2;
}

export const PAS_DE_CORRESPONDANCE = 100000;
const POIDS_FAUTE = 8;
const POIDS_PARTIEL = 4;          // mot écrit en partie
const POIDS_LETTRE_INTERNE = 3;   // acronyme avec une lettre prise au milieu d'un mot
const POIDS_MOT_SAUTE = 4;        // mot du nom sauté au milieu de la réponse
const POIDS_MOT_HORS = 1;         // mot du nom laissé de côté avant ou après la réponse
const TOLERANCE_ACRONYME = 4;      // une autre œuvre doit être plus proche d'au moins ça pour refuser un acronyme
const TOLERANCE_ACRONYME_COURT = 1; // acronyme de 2 caractères ("rl") : refusé dès qu'une autre œuvre est plus proche

// Poids des mots "hors" et "sautés" : les constantes ci-dessus, sauf pendant couverture_complete,
// qui les change pour compter ces mots.
interface Poids {
  hors: number;
  saute: number;
}
const POIDS_NORMAUX: Poids = { hors: POIDS_MOT_HORS, saute: POIDS_MOT_SAUTE };
const POIDS_COUVERTURE: Poids = { hors: 1000, saute: PAS_DE_CORRESPONDANCE };

// Écart pour que le morceau m soit le mot mot, entier ou seulement son début ; PAS_DE_CORRESPONDANCE si
// c'est trop loin. Les mêmes mots reviennent dans des milliers de noms ("the", "of", "war"...) : les
// résultats sont gardés pour la réponse en cours de vérification (memo_mots, vidé par est_bonne_reponse).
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
  if (l < 2) return PAS_DE_CORRESPONDANCE;   // une lettre seule n'abrège pas un mot ("a" pour "amour")
  if (l < mot.length && mot.startsWith(m)) return POIDS_PARTIEL;   // début du mot, sans faute
  const tolere = fautes_mot(l);
  if (tolere === 0) return PAS_DE_CORRESPONDANCE;
  let meilleur = PAS_DE_CORRESPONDANCE;
  if (Math.abs(mot.length - l) <= tolere) {
    const f = distance(m, mot, tolere);               // mot entier avec fautes
    if (f <= tolere) meilleur = POIDS_FAUTE * f;
  }
  if (l < mot.length) {
    const f = distance(m, mot.slice(0, l), tolere);   // début du mot avec fautes
    if (f <= tolere) meilleur = Math.min(meilleur, POIDS_FAUTE * f + POIDS_PARTIEL);
  }
  return meilleur;
}

// Positions où peut se terminer un acronyme commencé à la lettre pos de m, sur le mot mot : la lettre pos
// doit être la 1re lettre du mot, puis 0, 1, 2... lettres suivantes de m trouvées dans l'ordre dans la
// suite du mot. Renvoie les positions de m juste après ce mot.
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

// Même calcul que ecart_morceau_du_nom, en plus rapide, pour une réponse d'UN seul morceau (le cas le
// plus courant : "titan", "evangelion", "jjk") : un mot, ou un acronyme sur des mots qui se suivent.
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
    // États possibles : [position dans m, une lettre prise au milieu d'un mot ?], mot après mot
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
            if (longueur < 2) continue;   // "a" tout seul n'est pas un acronyme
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

// Écart minimum pour que la réponse (liste de morceaux) corresponde à une partie du nom (liste de mots) ;
// PAS_DE_CORRESPONDANCE sinon. acronymes = false : sans aucun acronyme.
// État de la comparaison en cours (variables du module plutôt que des fonctions imbriquées : c'est fait
// pour des milliers de noms à chaque réponse, et créer des fonctions et des tableaux à chaque fois
// coûterait plus que le calcul lui-même).
let dp_morceaux: string[] = [];
let dp_lettres_seules: boolean[] = [];   // morceau fait seulement de lettres (peut être un acronyme)
let dp_mots: string[] = [];
let dp_nb_morceaux = 0;
let dp_nb_mots = 0;
let dp_lettres = 0;
let dp_acronymes = true;
let dp_poids: Poids = POIDS_NORMAUX;
// dp_memo[(i * (nb_mots + 1) + j) * 2 + pas_que_acronymes] : résultat de couvre, -1 = pas encore calculé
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

// i : morceau à placer, j : premier mot encore libre,
// pas_que_acronymes : un morceau a déjà été placé autrement qu'en acronyme sur plusieurs mots
function couvre(i: number, j: number, pas_que_acronymes: boolean): number {
  if (i === dp_nb_morceaux) {
    if (!pas_que_acronymes && dp_lettres < 2) return PAS_DE_CORRESPONDANCE;
    return (dp_nb_mots - j) * dp_poids.hors;   // mots restants : après la réponse
  }
  if (j >= dp_nb_mots) return PAS_DE_CORRESPONDANCE;
  const cle = (i * (dp_nb_mots + 1) + j) * 2 + (pas_que_acronymes ? 1 : 0);
  if (dp_memo[cle] !== -1) return dp_memo[cle];
  // On saute ce mot : avant la réponse, il est "hors" ; au milieu, il est "sauté"
  let meilleur = (i === 0 ? dp_poids.hors : dp_poids.saute) + couvre(i, j + 1, pas_que_acronymes);
  const e = ecart_mot(dp_morceaux[i], dp_mots[j]);   // mot entier ou début
  if (e < meilleur) meilleur = Math.min(meilleur, e + couvre(i + 1, j + 1, true));
  if (dp_acronymes && dp_lettres_seules[i]) {
    meilleur = Math.min(meilleur, acronyme(i, 0, j, 0, false, pas_que_acronymes));
  }
  const resultat = Math.min(meilleur, PAS_DE_CORRESPONDANCE);
  dp_memo[cle] = resultat;
  return resultat;
}

// Acronyme : le morceau i, à partir de sa lettre pos, sur les mots à partir de j (nb : mots déjà pris,
// interne : une lettre a déjà été prise au milieu d'un mot)
function acronyme(i: number, pos: number, j: number, nb: number, interne: boolean, pas_que_acronymes: boolean): number {
  const m = dp_morceaux[i];
  if (pos === m.length) {
    // Un "acronyme" sur un seul mot compte comme une abréviation
    return Math.min(PAS_DE_CORRESPONDANCE,
      (interne ? POIDS_LETTRE_INTERNE : 0) + couvre(i + 1, j, pas_que_acronymes || (nb === 1 && m.length >= 2)));
  }
  if (j >= dp_nb_mots || !commence_par_lettre(dp_mots[j])) return PAS_DE_CORRESPONDANCE;
  // Comme fins_possibles, sans construire la liste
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

// Tri rapide, AVANT la comparaison détaillée (qui est lente) : chaque morceau de la réponse peut-il
// correspondre à un mot du nom ? Même 1re lettre, ou (3 lettres et plus, fautes tolérées) une faute au
// début reste possible. Les nombres : identiques.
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

// Deuxième tri, exact celui-là (il n'écarte que des noms qui ne pourraient pas correspondre de toute
// façon) : chaque morceau doit pouvoir se placer sur au moins un mot, comme mot ou début de mot
// (ecart_mot, gardé en mémoire pour la réponse), ou comme début d'acronyme (même 1re lettre, pas un nombre).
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

// La réponse, nettoyée une seule fois
export interface Reponse {
  morceaux: string[];             // mots, article gardé
  sans_article: string[];         // mots sans l'article du début
  complet: string;                // sans_article sans les espaces
  nombres_sans_article: string;
}

export function preparer_reponse(texte: string): Reponse {
  const morceaux = mots_de(texte, true);
  const sans_article = mots_de(texte, false);
  return { morceaux, sans_article, complet: sans_article.join(""), nombres_sans_article: nombres(sans_article) };
}

// Écart minimum pour que la réponse corresponde à un des noms de l'œuvre :
// -1 si c'est un nom complet (cas A), PAS_DE_CORRESPONDANCE si rien ne correspond.
// tri_rapide : pour les AUTRES œuvres (des milliers de noms à chaque réponse), jamais pour l'œuvre à deviner.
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

// La réponse couvre-t-elle un des noms en entier, ou presque (un seul mot laissé de côté, sur un nom
// d'au moins 4 mots) ? "rl" couvre Rocket League en entier ; "rdr" ne couvre que le début de
// Red Dead Redemption: Undead Nightmare. Avec un poids énorme pour les mots "hors", leur nombre est
// l'écart divisé par ce poids ; un mot sauté au milieu empêche toute correspondance.
function couverture_complete(morceaux: string[], noms: NomPrepare[]): boolean {
  for (const nom of noms) {
    const e = ecart_morceau_du_nom(morceaux, nom.mots, true, POIDS_COUVERTURE);
    if (e >= PAS_DE_CORRESPONDANCE) continue;
    const hors = Math.floor(e / 1000);
    if (hors === 0 || (hors === 1 && nom.mots.length >= 4)) return true;
  }
  return false;
}

// La réponse est-elle exactement un des noms (sans faute) ?
function nom_exact(reponse: Reponse, noms: NomPrepare[]): boolean {
  return noms.some((n) => n.complet === reponse.complet && n.nombres === reponse.nombres_sans_article);
}

// Une autre œuvre de la même catégorie, prête pour est_bonne_reponse
export interface AutreOeuvre {
  noms: NomPrepare[];
  numero: string;   // nombres de son titre principal ("5" pour Grand Theft Auto V)
  rang?: number;    // rang de popularité dans sa sorte (0 = la plus populaire), s'il est connu
}

// Une œuvre BIEN moins connue que celle à deviner ne la "cache" pas : elle ne compte que si la réponse est
// exactement son nom complet ("valhalla" : Assassin's Creed Valhalla, 400e jeu, pas Valhalla Hills, 3000e)
const ECART_POPULARITE = (rang_cible: number) => 3 * rang_cible + 300;
function bien_moins_connue(autre: AutreOeuvre, rang_cible: number | undefined): boolean {
  return rang_cible !== undefined && autre.rang !== undefined && autre.rang > ECART_POPULARITE(rang_cible);
}

// Décision finale. cible : noms de l'œuvre à deviner ; autres : les autres œuvres de la même catégorie.
export function est_bonne_reponse(texte: string, cible: NomPrepare[], numero_cible: string, autres: Iterable<AutreOeuvre>,
  rang_cible?: number): boolean {
  memo_mots = new Map();
  const reponse = preparer_reponse(texte);
  const morceaux = reponse.morceaux;
  if (morceaux.length === 0) return false;
  const ecart = ecart_oeuvre(reponse, cible);
  if (ecart === -1) {
    // Nom complet : accepté, sauf s'il n'y ressemble qu'avec des fautes et que c'est EXACTEMENT le nom d'une
    // autre œuvre ("The Walking Dead: Season Two" n'est pas "Season One" avec 3 fautes)
    if (nom_exact(reponse, cible)) return true;
    for (const autre of autres) if (nom_exact(reponse, autre.noms)) return false;
    return true;
  }
  if (ecart >= PAS_DE_CORRESPONDANCE) return false;
  // La réponse a-t-elle besoin d'un acronyme pour être aussi proche ? Alors on est plus tolérant
  const avec_acronyme = ecart_oeuvre(reponse, cible, false) > ecart;
  const court = morceaux.join("").replaceAll(" ", "").length <= 2;
  const tolerance = avec_acronyme ? (court ? TOLERANCE_ACRONYME_COURT : TOLERANCE_ACRONYME) : 0;
  // Priorité des acronymes : un acronyme qui ne couvre qu'une partie du nom ("rdr" pour Red Dead
  // Redemption: Undead Nightmare) est refusé si une autre œuvre est couverte en entier ou presque
  // ("rdr" = Red Dead Redemption). Calculé seulement si besoin.
  let partiel: boolean | null = null;
  const sans_numero = nombres(morceaux) === "";
  // Noms de l'œuvre à deviner : une autre œuvre qui porte un de ces noms en est une autre édition
  // (The Last of Us / The Last of Us Remastered) et ne la "cache" pas
  const noms_cible = new Set(cible.map((n) => n.complet + "#" + n.nombres));
  for (const autre of autres) {
    const e = ecart_oeuvre(reponse, autre.noms, true, true);
    if (e >= PAS_DE_CORRESPONDANCE) continue;
    // Une autre édition du même jeu (un nom en commun) : la réponse vaut pour les deux
    if (autre.noms.some((n) => noms_cible.has(n.complet + "#" + n.nombres))) continue;
    if (e === -1) return false;                           // c'est le nom complet d'une autre œuvre
    if (bien_moins_connue(autre, rang_cible)) continue;
    if (e + tolerance <= ecart) return false;             // une autre œuvre est (nettement) plus proche
    if (avec_acronyme && e < PAS_DE_CORRESPONDANCE) {
      if (partiel === null) partiel = !couverture_complete(morceaux, cible);
      if (partiel && couverture_complete(morceaux, autre.noms)) return false;
    }
    // Une autre version avec un autre numéro correspond aussi bien (ou mieux) : il fallait préciser le numéro
    // ("gta" : GTA IV autant que GTA V). Une œuvre qui correspond nettement moins bien ne gêne pas
    // ("among thieves" : Uncharted 2: Among Thieves, pas Sly 3: Honor Among Thieves)
    if (numero_cible !== "" && sans_numero && e <= ecart && autre.numero !== numero_cible) return false;
  }
  return true;
}

// ---------- Réponse refusée : était-elle proche ? ----------
// Pour aider le joueur (sans lui coûter de vie, voir salon/regles.ts) :
//   "preciser" : la réponse correspond bien à un morceau d'un nom de l'œuvre, mais elle est ambiguë (d'autres
//                œuvres correspondent aussi, ou mieux) : il faut être plus précis ("avatar" pour Avatar 2) ;
//   "presque"  : la réponse ressemble à un nom complet de l'œuvre, avec un peu trop de fautes ;
//   "fausse"   : rien de tout ça.
export type Indice = "preciser" | "presque" | "fausse";
export function indice_reponse(texte: string, cible: NomPrepare[]): Indice {
  memo_mots = new Map();
  const reponse = preparer_reponse(texte);
  if (reponse.morceaux.length === 0 || reponse.complet.length < 3) return "fausse";
  if (ecart_oeuvre(reponse, cible) < PAS_DE_CORRESPONDANCE) return "preciser";
  const a = reponse.complet;
  for (const nom of cible) {
    const b = nom.complet;
    if (b.length < 5 || reponse.nombres_sans_article !== nom.nombres) continue;
    // Jusqu'à 2 fautes de plus que ce qui est accepté (et pas plus d'un tiers du nom)
    const max = Math.min(fautes_nom_complet(b.length) + 2, Math.floor(b.length / 3));
    if (Math.abs(a.length - b.length) > max) continue;
    if (distance(a, b, max) <= max) return "presque";
  }
  return "fausse";
}
