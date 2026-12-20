"""
Explique pourquoi un jeu n'est pas dans jeux.csv.gz (outil de vérification, ne change rien).

Pour chaque nom : les jeux IGDB qui portent ce nom, leur type (jeu, remake, portage, édition...), s'ils sont
une version d'un autre jeu, leur rang dans le classement « Played », et s'ils sont dans le fichier.

Utilisation, depuis le dossier du projet (clés IGDB comme pour preparer_igdb.py) :
  python data/pourquoi_absent_jeu.py "Mario Kart 8 Deluxe" "Hades"
Aussi lancé par le workflow « Mise à jour des données » (choix « vérifier des jeux »).
"""
import os
import sys

os.chdir(os.path.dirname(os.path.abspath(__file__)))
import pandas as pd
import preparer_igdb as pi

if len(sys.argv) < 2:
    raise SystemExit('Utilisation : python data/pourquoi_absent_jeu.py "nom du jeu" ["autre jeu"...]')

igdb = pi.Igdb(*pi.cles())
types = {t["id"]: t.get("type", "?") for t in igdb.requete("game_types", "fields type; limit 50;")}
gardes = set(pi.types_gardes(igdb))
dans_fichier = set(pd.read_csv(pi.FICHIER)["source_id"].astype(int)) if os.path.exists(pi.FICHIER) else set()

# Classement « Played » (les 6000 premiers, comme preparer_igdb.py)
scores = {}
for offset in range(0, 6000, 500):
    page = igdb.requete("popularity_primitives", f"fields game_id,value; where popularity_type = {pi.POPULARITE_JOUE}; "
                                                 f"sort value desc; limit 500; offset {offset};")
    for p in page:
        scores.setdefault(p["game_id"], p["value"])
    if len(page) < 500:
        break
rang = {g: i + 1 for i, g in enumerate(sorted(scores, key=lambda g: -scores[g]))}

for nom in sys.argv[1:]:
    nom_propre = nom.replace('"', "")
    jeux = igdb.requete("games", f'search "{nom_propre}"; fields name,game_type,version_parent.name,parent_game.name,'
                                 f"cover,first_release_date,themes.name,total_rating_count; limit 6;")
    print(f"\n=== {nom}")
    if not jeux:
        print("  aucun jeu de ce nom sur IGDB")
    for j in jeux:
        raisons = []
        if j.get("game_type") not in gardes:
            raisons.append(f"type « {types.get(j.get('game_type'), '?')} » écarté (DLC, portage, édition...)")
        if j.get("version_parent"):
            raisons.append(f"version de « {j['version_parent'].get('name')} »")
        if not j.get("cover"):
            raisons.append("pas de jaquette")
        if not j.get("first_release_date"):
            raisons.append("pas de date de sortie")
        if pi.THEME_EXCLU in {t.get("name") for t in j.get("themes") or []}:
            raisons.append("jeu pour adultes")
        r = rang.get(j["id"])
        if r is None:
            raisons.append("hors des 6000 premiers « Played »")
        print(f"  {j['name']} (IGDB {j['id']}) : {'DANS LE FICHIER' if j['id'] in dans_fichier else 'absent'}"
              f" ; rang « Played » {r or '-'} ; {', '.join(raisons) or 'gardable (au-delà des 1000 premiers jeux gardés ?)'}")
