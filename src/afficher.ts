// Affiche une page dans le cadre commun (menu, pied de page, scripts), dans la langue du visiteur.
import type { Context } from "hono";
import type { Joueur } from "./comptes/logique";
import { choisir_langue, type Traduire, traducteur } from "./i18n";
import { cadre, type Page } from "./pages/layout";
import type { Langue } from "./types";

export type Contenu = (t: Traduire, langue: Langue) => string;

export function afficher(c: Context, page: Page, cle_titre: string, contenu: Contenu, scripts: string[] = []) {
  const langue = choisir_langue(c);
  const t = traducteur(langue);
  c.header("Cache-Control", "no-store");
  const nonce = c.get("secureHeadersNonce") ?? "";
  const joueur = (c.get("joueur") as Joueur | null | undefined) ?? null;
  return c.html(cadre({ t, langue, titre: t(cle_titre), page, url: new URL(c.req.url), scripts, nonce, joueur, contenu: contenu(t, langue) }));
}
