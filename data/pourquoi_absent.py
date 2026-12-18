"""
Explique pourquoi un animé n'est pas dans animes.csv.gz (outil de vérification, ne change rien).

Utilisation, depuis le dossier du projet :
  python data/pourquoi_absent.py "Suzume"
"""
import json
import os
import sys

os.chdir(os.path.dirname(os.path.abspath(__file__)))
import pandas as pd
import preparer_animes as pa

if len(sys.argv) != 2:
    raise SystemExit('Utilisation : python data/pourquoi_absent.py "nom de l\'animé"')
cle = pa.cle_mal()
resultats = pa.requete("GET", "https://api.myanimelist.net/v2/anime", headers={"X-MAL-CLIENT-ID": cle},
                       params={"q": sys.argv[1], "limit": 5, "nsfw": "true", "fields": pa.CHAMPS_MAL + ",main_picture"})
donnees = pd.read_csv(pa.FICHIER)
membres = {int(i) for liste in donnees["membres"].astype(str) for i in liste.split("|") if i.isdigit()}
liens = {}
if os.path.exists(pa.CACHE_LIENS):
    with open(pa.CACHE_LIENS, encoding="utf-8") as f:
        liens = {int(k): v for k, v in json.load(f).items()}

for r in resultats.get("data", []):
    a = r["node"]
    print(f"\n{pa.titre_de(a)} (MyAnimeList {a['id']}) : {a.get('num_list_users')} membres")
    print(f"  dans le fichier : {'oui' if a['id'] in membres else 'non'}")
    print(f"  type {a.get('media_type')}, nsfw {a.get('nsfw')}, classification {a.get('rating')}, "
          f"genres {sorted(pa.genres_mal(a))}, affiche {'oui' if a.get('main_picture') else 'non'}, "
          f"date {a.get('start_date')}")
    print(f"  gardable : {'oui' if pa.est_gardable(a) else 'NON'}")
    print(f"  liens : {liens.get(a['id'], 'pas dans le cache (hors des entrées récupérées ?)')}")
