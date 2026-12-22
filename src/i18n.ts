// Langue du site : français ou anglais.
//
// Choix de la langue, dans cet ordre :
//   1. ?lang=en ou ?lang=fr dans l'adresse (pastille FR / EN du menu) : retenu dans un cookie pendant un an ;
//   2. sinon le cookie (choix fait lors d'une visite précédente) ;
//   3. sinon la langue du navigateur (en-tête Accept-Language). Ni français ni anglais : anglais.
//
// Chaque texte passe par t("clé") : il est lu dans src/i18n/fr.json ou src/i18n/en.json.
// Les textes sont du HTML écrit par nous (certains contiennent des liens) : ils sont insérés tels quels.

import type { Context } from "hono";
import { getCookie, setCookie } from "hono/cookie";
import type { Langue } from "./types";
import fr from "./i18n/fr.json";
import en from "./i18n/en.json";

const TEXTES: Record<Langue, Record<string, string>> = { fr, en };
export const LANGUES: Langue[] = ["fr", "en"];

function langue_navigateur(entete: string | undefined): Langue {
  for (const morceau of (entete ?? "").toLowerCase().split(",")) {
    const code = morceau.trim().slice(0, 2);   // "fr-FR;q=0.9" -> "fr"
    if (code === "fr" || code === "en") return code;
  }
  return "en";
}

export function choisir_langue(c: Context): Langue {
  const demandee = c.req.query("lang");
  if (demandee === "fr" || demandee === "en") {
    setCookie(c, "langue", demandee, { path: "/", maxAge: 365 * 24 * 3600, sameSite: "Lax" });
    return demandee;
  }
  const cookie = getCookie(c, "langue");
  if (cookie === "fr" || cookie === "en") return cookie;
  return langue_navigateur(c.req.header("Accept-Language"));
}

export type Traduire = (cle: string, valeurs?: Record<string, string | number>) => string;

// Texte de la clé cle dans la langue langue ; un texte oublié en anglais s'affiche en français.
// valeurs remplace les {nom} : t("jeu.manche", { numero: 3, total: 10 }) -> "Manche 3 / 10"
export function traducteur(langue: Langue): Traduire {
  return (cle, valeurs = {}) => {
    let texte = TEXTES[langue][cle] ?? TEXTES.fr[cle] ?? cle;
    for (const [nom, valeur] of Object.entries(valeurs)) texte = texte.replaceAll(`{${nom}}`, String(valeur));
    return texte;
  };
}

// Textes dont le JavaScript a besoin (clés "js.xxx"), sans le "js.", en JSON prêt à écrire dans un <script>
// ("</" ne doit pas y apparaître tel quel). Préparés une seule fois par langue : ils sont dans toutes les pages.
const prepares: Partial<Record<Langue, string>> = {};
export const textes_js = (langue: Langue): string =>
  (prepares[langue] ??= JSON.stringify(choisir_textes_js(langue)).replaceAll("</", "<\\/"));

function choisir_textes_js(langue: Langue): Record<string, string> {
  const js: Record<string, string> = {};
  for (const [cle, texte] of Object.entries({ ...TEXTES.fr, ...TEXTES[langue] })) {
    if (cle.startsWith("js.")) js[cle.slice(3)] = texte;
  }
  return js;
}
