"""Vérifie que les images des œuvres répondent bien (pour les catégories dont le site relaie les images
d'un autre site : une image qui ne répond plus laisserait une manche sans image).

    python verifier_images.py albums.csv.gz livres.csv.gz      -> liste des images en panne, par fichier
    python verifier_images.py --retirer albums.csv.gz          -> pareil, et les retire du fichier

Les images servies par Qulture lui-même (adresses en /_i/...) ne sont pas vérifiées ici. En jeu, le salon
vérifie aussi l'image de chaque manche pendant le compte à rebours, et change d'œuvre si elle ne répond pas.
"""

import csv
import gzip
import os
import sys
import time
from concurrent.futures import ThreadPoolExecutor

import requests

ENTETES = {"User-Agent": "Qulture/2.0 (+https://github.com/Trix923/Qulture)"}


def verifier(adresse):
    """None si l'image répond, sinon la raison. Un site qui demande de ralentir (HTTP 429) n'est pas une panne :
    on réessaie un peu plus tard, et s'il refuse encore, l'image est gardée (en jeu, le salon vérifie aussi)."""
    for essai in range(5):
        try:
            r = requests.get(adresse, headers=ENTETES, timeout=30)
        except requests.RequestException as e:
            return type(e).__name__
        if r.status_code != 429:
            break
        time.sleep(5 * (essai + 1))
    else:
        return None
    if r.status_code != 200:
        return f"HTTP {r.status_code}"
    if not r.headers.get("Content-Type", "").startswith("image/"):
        return "pas une image : " + r.headers.get("Content-Type", "?")
    if len(r.content) < 2000:
        return f"trop petite ({len(r.content)} octets)"
    return None


def main():
    retirer = "--retirer" in sys.argv
    fichiers = [f for f in sys.argv[1:] if f != "--retirer"]
    for fichier in fichiers:
        with gzip.open(fichier, "rt", encoding="utf-8", newline="") as f:
            lecteur = csv.DictReader(f)
            colonnes, lignes = lecteur.fieldnames, list(lecteur)
        # Images de Wikimédia (logos des clubs) : leurs adresses viennent de l'API de Wikipédia, elles existent ;
        # les vérifier une par une fait vite refuser les requêtes (HTTP 429) et prend plus d'une heure
        a_verifier = [l for l in lignes if l["image"].startswith("http") and "upload.wikimedia.org" not in l["image"]]
        with ThreadPoolExecutor(max_workers=16) as groupe:
            raisons = list(groupe.map(lambda l: verifier(l["image"]), a_verifier))
        en_panne = {l["source_id"]: r for l, r in zip(a_verifier, raisons) if r}
        print(f"{os.path.basename(fichier)} : {len(a_verifier) - len(en_panne)} / {len(a_verifier)} images répondent")
        for l in a_verifier:
            if l["source_id"] in en_panne:
                print(f"  EN PANNE {l['source_id']} | {l['titre']} | {en_panne[l['source_id']]} | {l['image']}")
        if retirer and en_panne:
            garder = [l for l in lignes if l["source_id"] not in en_panne]
            with gzip.open(fichier, "wt", encoding="utf-8", newline="") as f:
                ecrivain = csv.DictWriter(f, fieldnames=colonnes)
                ecrivain.writeheader()
                ecrivain.writerows(garder)
            print(f"  {len(en_panne)} retirées de {fichier}")


if __name__ == "__main__":
    main()
