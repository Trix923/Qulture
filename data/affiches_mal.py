"""
Animés : remplace les images AniList par les affiches officielles de MyAnimeList.

Les couvertures d'AniList sont des visuels officiels mais SANS le logo ni le titre ; MyAnimeList garde
l'affiche complète. Pour chaque animé de data/animes.csv.gz :
  1. AniList (sans clé) donne l'identifiant MyAnimeList de l'animé ;
  2. l'API officielle de MyAnimeList donne l'adresse de son affiche (main_picture).
Si un animé n'a pas d'affiche MAL, on garde l'image AniList.

Il faut un "Client ID" MyAnimeList (gratuit) : https://myanimelist.net/apiconfig > Create ID.
Il ne doit PAS être dans le dépôt Git : mettez-le dans la variable d'environnement MAL_CLIENT_ID,
ou dans le fichier data/cle_mal.txt (ignoré par Git, voir .gitignore).

Utilisation (Python 3 + pandas + requests), après preparer_animes.py, traduire_resumes.py et ajouter_alias.py :
  python affiches_mal.py
Puis relancer npm run build:data. Environ 10 minutes (une requête MAL toutes les 0,4 s).
"""
import os
import time
import pandas as pd
import requests

FICHIER = "animes.csv.gz"
URL_ANILIST = "https://graphql.anilist.co"
URL_MAL = "https://api.myanimelist.net/v2/anime/{}?fields=main_picture"
PAUSE_MAL = 0.4        # secondes entre deux requêtes MAL, pour ne pas surcharger leur API


def cle_mal():
    cle = os.environ.get("MAL_CLIENT_ID", "").strip()
    if not cle and os.path.exists("cle_mal.txt"):
        with open("cle_mal.txt", encoding="utf-8") as f:
            cle = f.read().strip()
    if not cle:
        raise SystemExit("Pas de Client ID MyAnimeList : variable MAL_CLIENT_ID ou fichier data/cle_mal.txt")
    return cle


def ids_mal(ids_anilist):
    """Identifiant MyAnimeList de chaque animé (par paquets de 50 pour AniList)."""
    requete = "query ($ids: [Int]) { Page(perPage: 50) { media(id_in: $ids, type: ANIME) { id idMal } } }"
    resultat = {}
    for debut in range(0, len(ids_anilist), 50):
        paquet = ids_anilist[debut:debut + 50]
        for essai in range(5):
            r = requests.post(URL_ANILIST, json={"query": requete, "variables": {"ids": paquet}}, timeout=60)
            if r.status_code == 429:               # trop de requêtes : AniList demande d'attendre
                time.sleep(int(r.headers.get("Retry-After", 60)))
                continue
            r.raise_for_status()
            break
        for media in r.json()["data"]["Page"]["media"]:
            if media["idMal"]:
                resultat[media["id"]] = media["idMal"]
        time.sleep(1)
    return resultat


def affiche_mal(id_mal, cle):
    for essai in range(3):
        r = requests.get(URL_MAL.format(id_mal), headers={"X-MAL-CLIENT-ID": cle}, timeout=30)
        if r.status_code == 404:
            return None
        if r.status_code in (429, 500, 502, 503, 504):
            time.sleep(10)
            continue
        r.raise_for_status()
        image = r.json().get("main_picture") or {}
        return image.get("large") or image.get("medium")
    return None


def main():
    cle = cle_mal()
    animes = pd.read_csv(FICHIER)
    correspondance = ids_mal([int(i) for i in animes["source_id"]])
    print(f"{len(correspondance)} / {len(animes)} animés ont un identifiant MyAnimeList")
    remplacees = 0
    images = []
    for n, anime in enumerate(animes.itertuples(), 1):
        image = anime.image
        if anime.source_id in correspondance:
            nouvelle = affiche_mal(correspondance[anime.source_id], cle)
            if nouvelle:
                image = nouvelle
                remplacees += 1
            time.sleep(PAUSE_MAL)
        images.append(image)
        if n % 100 == 0:
            print(f"  {n} / {len(animes)}")
    animes["image"] = images
    animes.to_csv(FICHIER, index=False, compression="gzip")
    print(f"{remplacees} affiches MyAnimeList ; les autres gardent l'image AniList")


if __name__ == "__main__":
    main()
