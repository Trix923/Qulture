// Details of the works (summary, creators, image...), stored in public/_d/<n>.json (32 works per file)
// and read through the ASSETS binding. Direct access to /_d/ from a browser is blocked in src/index.ts.

import { INDEX } from "./donnees";
import type { DetailOeuvre } from "./types";

export interface Env {
  ASSETS: Fetcher;
  SECRET: string;
}

// Files already read by this worker instance (each file is small and never changes for a data version)
const lots = new Map<number, Promise<DetailOeuvre[]>>();

function lot(env: Env, numero: number): Promise<DetailOeuvre[]> {
  let promesse = lots.get(numero);
  if (!promesse) {
    promesse = env.ASSETS.fetch(`https://assets.local/_d/${numero}.json`).then((r) => {
      if (!r.ok) throw new Error(`Detail file ${numero} missing (run npm run build:data).`);
      return r.json() as Promise<DetailOeuvre[]>;
    });
    promesse.catch(() => lots.delete(numero));   // retried at the next request
    if (lots.size > 200) lots.clear();             // keeps the memory of the instance small
    lots.set(numero, promesse);
  }
  return promesse;
}

export async function details(env: Env, ids: number[]): Promise<Map<number, DetailOeuvre>> {
  const numeros = [...new Set(ids.map((id) => Math.floor((id - 1) / INDEX.taille_lot)))];
  const resultat = new Map<number, DetailOeuvre>();
  for (const liste of await Promise.all(numeros.map((n) => lot(env, n)))) {
    for (const o of liste) if (ids.includes(o.id)) resultat.set(o.id, o);
  }
  return resultat;
}
