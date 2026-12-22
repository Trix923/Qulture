// Allège le CSS et le JavaScript du site juste avant la mise en ligne : commentaires et espaces retirés, noms
// internes raccourcis (deux fois moins à télécharger). Le code du dépôt, lui, reste lisible et commenté.
//
// Les fichiers de public/assets/ sont réécrits SUR PLACE : seulement pour GitHub Actions (voir
// .github/workflows/deploy.yml), qui travaille sur une copie du dépôt jetée ensuite.
//
// Lancement : npx tsx scripts/alleger.ts

import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { transformSync } from "esbuild";

if (!process.env.CI) {
  console.error("Seulement pour la mise en ligne (GitHub Actions) : ce script remplace les fichiers de public/assets/.");
  process.exit(1);
}

const assets = join(dirname(fileURLToPath(import.meta.url)), "..", "public", "assets");
let avant = 0, apres = 0;
for (const type of ["css", "js"] as const) {
  for (const nom of readdirSync(join(assets, type)).filter((f) => f.endsWith("." + type))) {
    const chemin = join(assets, type, nom);
    const source = readFileSync(chemin, "utf8");
    // Pas de "format" : les noms déclarés à la racine d'un fichier (QultureSons, T...) sont gardés, les autres
    // fichiers s'en servent. charset utf8 : les accents restent tels quels.
    const { code } = transformSync(source, { loader: type, minify: true, charset: "utf8", legalComments: "none" });
    writeFileSync(chemin, code);
    avant += Buffer.byteLength(source);
    apres += Buffer.byteLength(code);
  }
}
console.log(`CSS et JavaScript : ${Math.round(avant / 1024)} Ko -> ${Math.round(apres / 1024)} Ko`);
