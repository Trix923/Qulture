// Nombre de personnes sur le site en ce moment (affiché dans le menu, voir assets/js/en-ligne.js).
// Chaque navigateur a un identifiant au hasard (gardé dans le navigateur, sans lien avec le compte) et le
// signale toutes les 45 s ; quelqu'un est compté s'il s'est signalé dans les 2 dernières minutes.
// Un seul Durable Object, qui garde tout en mémoire : s'il est déchargé, le compte se refait en une minute.

import { DurableObject } from "cloudflare:workers";
import type { Env } from "./env";

export const PRESENCE_DUREE = 120_000;   // ms

export class PresenceDO extends DurableObject<Env> {
  private vus = new Map<string, number>();   // identifiant -> heure du dernier signal

  // Signale un visiteur et renvoie le nombre de personnes en ligne
  signaler(id: string, maintenant = Date.now()): number {
    this.vus.set(id, maintenant);
    for (const [autre, quand] of this.vus) if (maintenant - quand > PRESENCE_DUREE) this.vus.delete(autre);
    return this.vus.size;
  }
}
