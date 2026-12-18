// Site language: French or English.
//
// Choice of the language, in this order:
//   1. ?lang=en or ?lang=fr in the address (FR / EN switch of the menu): remembered in a cookie for a year;
//   2. otherwise the cookie (choice made during a previous visit);
//   3. otherwise the browser language (Accept-Language header). Neither French nor English: English.
//
// Every text goes through t("key"): it is read from src/i18n/fr.json or src/i18n/en.json.
// Texts are trusted HTML written by us (some contain links): they are inserted as is.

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

// Text of key cle in language langue; a text missing in English falls back to French.
// valeurs replaces the {name}: t("jeu.manche", { numero: 3, total: 10 }) -> "Manche 3 / 10"
export function traducteur(langue: Langue): Traduire {
  return (cle, valeurs = {}) => {
    let texte = TEXTES[langue][cle] ?? TEXTES.fr[cle] ?? cle;
    for (const [nom, valeur] of Object.entries(valeurs)) texte = texte.replaceAll(`{${nom}}`, String(valeur));
    return texte;
  };
}

// Texts the JavaScript needs (keys "js.xxx"), without the "js."
export function textes_js(langue: Langue): Record<string, string> {
  const js: Record<string, string> = {};
  for (const [cle, texte] of Object.entries({ ...TEXTES.fr, ...TEXTES[langue] })) {
    if (cle.startsWith("js.")) js[cle.slice(3)] = texte;
  }
  return js;
}
