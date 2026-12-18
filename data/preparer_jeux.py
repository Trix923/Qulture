"""
Jeux vidéo : fiches et jaquettes de TheGamesDB, popularité de RAWG (toutes plateformes, Nintendo compris).

TheGamesDB publie toute sa base dans un seul fichier, sans clé :
  https://cdn.thegamesdb.net/json/database-latest.json   (~150 Mo, une ligne par jeu ET par plateforme)
RAWG (rawg.io) donne pour chaque jeu "added" : le nombre de joueurs qui l'ont mis dans leur
bibliothèque. C'est notre indice de popularité (stable dans le temps, pas d'effet de mode).
La clé RAWG (gratuite) va dans data/cle_rawg.txt, qui n'est PAS versionné (.gitignore).
Wikidata donne les développeurs et les titres français (recherche par titre exact).

Utilisation (Python 3 + pandas + requests) :
  python preparer_jeux.py database-latest.json
    -> écrit jeux.csv.gz (résumés en anglais : traduire ensuite avec traduire_resumes.py,
       puis regrouper_editions.py). Les étapes longues sont gardées dans data/tmp/ : on peut relancer.
"""
import html
import io
import json
import os
import pickle
import re
import sys
import time
import unicodedata
import pandas as pd
import requests

NB_JEUX = 10000
# Les jaquettes passent par notre relais image.php (TheGamesDB n'autorise pas la lecture des pixels)
IMAGES = "image.php?u="
NB_PAGES_RAWG = 400        # 40 jeux par page : les 16 000 jeux les plus ajoutés sur RAWG
CLE_RAWG = os.path.join(os.path.dirname(os.path.abspath(__file__)), "cle_rawg.txt")
WIKIDATA = "https://query.wikidata.org/sparql"
ENTETES = {"Accept": "text/csv", "User-Agent": "QultureStudentProject/1.0 (projet etudiant)"}
DOSSIER = os.path.join(os.path.dirname(os.path.abspath(__file__)), "tmp")   # fichiers de travail, ignorés par Git

# Genres TheGamesDB (identifiants) -> genres du site (mêmes noms que pour les films quand ils existent)
GENRES = {1: "Action", 2: "Aventure", 3: "Simulation", 4: "RPG", 5: "Réflexion", 6: "Stratégie",
          7: "Course", 8: "Tir", 9: "Simulation", 10: "Combat", 11: "Sport", 13: "Simulation",
          14: "Massivement multijoueur", 15: "Plateforme", 16: "Action", 17: "Musique", 18: "Horreur",
          19: "Simulation", 20: "Occasionnel", 22: "Occasionnel", 23: "Occasionnel", 25: "Occasionnel"}


def cle(titre):
    """Titre simplifié pour comparer : minuscules, sans accents, ponctuation ni précision entre parenthèses."""
    titre = re.sub(r"\s*\((?:[^)]*video game|[^)]*game|\d{4})\)\s*$", "", str(titre), flags=re.I)
    titre = unicodedata.normalize("NFD", titre.lower().replace("&", " and "))
    titre = "".join(c for c in titre if unicodedata.category(c) != "Mn")
    return re.sub(r"[^a-z0-9]+", " ", titre).strip()


def debut_resume(texte, longueur=320):
    """Les premières phrases du résumé, sans dépasser ~longueur caractères (les fiches TheGamesDB sont
    souvent très longues : la fiche du jeu reste lisible, et la traduction est bien plus rapide)."""
    texte = re.sub(r"\s+", " ", texte).strip()
    if len(texte) <= longueur:
        return texte
    phrases = re.split(r"(?<=[.!?])\s+", texte)
    debut = phrases[0]
    for phrase in phrases[1:]:
        if len(debut) + 1 + len(phrase) > longueur:
            break
        debut += " " + phrase
    return debut if len(debut) <= longueur * 1.5 else debut[:longueur].rsplit(" ", 1)[0] + "…"


def annee(date):
    return int(date[:4]) if isinstance(date, str) and date[:4].isdigit() else None


def sparql(requete):
    for essai in range(5):
        try:
            r = requests.post(WIKIDATA, data={"query": requete}, headers=ENTETES, timeout=120)
            if r.status_code == 200 and not r.text.startswith("SPARQL"):
                return pd.read_csv(io.StringIO(r.text))
        except requests.RequestException:
            pass
        time.sleep(10)
    raise SystemExit("Wikidata ne répond pas, réessayer plus tard")


def infos_wikidata(titres):
    """Jeux Wikidata portant exactement ces titres (en anglais), avec année, développeurs et titre français.
    Par paquets de 200 titres : recherche par étiquette, rapide (pas besoin de parcourir tous les jeux).
    Il manque parfois les développeurs ou le titre français : la fiche reste utilisable sans."""
    morceaux = []
    titres = sorted(set(titres))
    for i in range(0, len(titres), 200):
        valeurs = " ".join('"' + t.replace("\\", "").replace('"', '\\"') + '"@en' for t in titres[i:i + 200])
        morceaux.append(sparql(f"""
            SELECT ?lab ?g (MIN(YEAR(?d)) AS ?an) (GROUP_CONCAT(DISTINCT ?dev; separator=", ") AS ?devs)
                   (SAMPLE(?lfr) AS ?titre_fr) WHERE {{
              VALUES ?lab {{ {valeurs} }}
              ?g rdfs:label ?lab ; wdt:P31/wdt:P279* wd:Q7889 .
              OPTIONAL {{ ?g wdt:P577 ?d }}
              OPTIONAL {{ ?g wdt:P178 ?dv . ?dv rdfs:label ?dev . FILTER(LANG(?dev) = "en") }}
              OPTIONAL {{ ?g rdfs:label ?lfr . FILTER(LANG(?lfr) = "fr") }}
            }} GROUP BY ?lab ?g"""))
        print(f"  Wikidata {min(i + 200, len(titres))}/{len(titres)}", flush=True)
        time.sleep(1)
    return pd.concat(morceaux)


def jeux_rawg():
    """Les jeux les plus ajoutés sur RAWG (gardés dans data/tmp/rawg.json, la reprise est possible)."""
    fichier = f"{DOSSIER}/rawg.json"
    pages = json.load(open(fichier, encoding="utf-8")) if os.path.exists(fichier) else {}
    cle_api = open(CLE_RAWG, encoding="utf-8").read().strip()
    for page in range(1, NB_PAGES_RAWG + 1):
        if str(page) in pages:
            continue
        for essai in range(5):
            try:
                r = requests.get("https://api.rawg.io/api/games", timeout=30, headers=ENTETES,
                                 params={"key": cle_api, "ordering": "-added", "page_size": 40, "page": page})
                if r.status_code == 200:
                    break
            except requests.RequestException:
                pass
            time.sleep(5)
        else:
            raise SystemExit(f"RAWG ne répond pas (page {page}), relancer plus tard")
        pages[str(page)] = [{"name": j["name"], "released": j["released"], "added": j["added"]}
                            for j in r.json()["results"]]
        if page % 25 == 0:
            json.dump(pages, open(fichier, "w", encoding="utf-8"))
            print(f"  RAWG page {page}/{NB_PAGES_RAWG}", flush=True)
        time.sleep(0.3)
    json.dump(pages, open(fichier, "w", encoding="utf-8"))
    return [j for p in sorted(pages, key=int) for j in pages[p]]


def jeux_tgdb(fichier_tgdb):
    """Une ligne par jeu TheGamesDB (toutes plateformes regroupées par titre), avec jaquette."""
    base = json.load(open(fichier_tgdb, encoding="utf-8"))
    boxarts = base["include"]["boxart"]["data"]
    groupes = {}
    for jeu in base["data"]["games"]:
        k = cle(jeu["game_title"])
        if k:
            groupes.setdefault(k, []).append(jeu)
    lignes = []
    for k, sorties in groupes.items():
        sorties.sort(key=lambda j: j["release_date"] or "9999")
        # Jaquette : celle de la première sortie qui en a une (plateforme d'origine)
        image, principal = None, sorties[0]
        for jeu in sorties:
            faces = [b for b in boxarts.get(str(jeu["id"]), []) if b["type"] == "boxart" and b["side"] == "front"]
            if faces:
                image, principal = IMAGES + faces[0]["filename"], jeu
                break
        if not image:
            continue
        # Résumé : celui de la sortie d'origine ; s'il est vide ou très court, le plus long des autres
        # (ceux des rééditions parlent souvent de la plateforme plutôt que du jeu)
        resume = html.unescape(principal["overview"] or "")
        if len(resume) < 80:
            resume = max((html.unescape(j["overview"] or "") for j in sorties), key=len)
        genres = sorted({GENRES[g] for j in sorties for g in (j["genres"] or []) if g in GENRES})
        lignes.append({"cle": k, "tgdb": principal["id"], "titre": html.unescape(principal["game_title"]),
                       "annee": annee(sorties[0]["release_date"]), "image": image, "resume": debut_resume(resume),
                       "genres": "|".join(genres),
                       "titres": "|".join(dict.fromkeys(html.unescape(j["game_title"]) for j in sorties))})
    print(f"{len(lignes)} jeux TheGamesDB avec jaquette", flush=True)
    return lignes


def le_plus_proche(possibles, an):
    """Parmi des candidats (avec .an ou ["annee"]), celui de l'année la plus proche (±2 ans max)."""
    def annee_de(p):
        return p["annee"] if isinstance(p, dict) else p.an
    if an:
        possibles = [p for p in possibles if annee_de(p) is None or abs(annee_de(p) - an) <= 2]
    if not possibles:
        return None
    return min(possibles, key=lambda p: abs((annee_de(p) or an or 0) - (an or annee_de(p) or 0)))


def preparer(fichier_tgdb):
    os.makedirs(DOSSIER, exist_ok=True)
    rawg = jeux_rawg()
    tgdb = jeux_tgdb(fichier_tgdb)
    index = {}
    for jeu in tgdb:
        index.setdefault(jeu["cle"], []).append(jeu)

    # 1. Chaque jeu RAWG (du plus ajouté au moins ajouté) -> fiche TheGamesDB de même titre et même époque
    choisis, deja = [], set()
    for j in rawg:
        jeu = le_plus_proche(index.get(cle(j["name"]), []), annee(j["released"]))
        if jeu and jeu["tgdb"] not in deja:
            deja.add(jeu["tgdb"])
            choisis.append(dict(jeu, popularite=j["added"]))
        if len(choisis) == NB_JEUX:
            break
    jeux = pd.DataFrame(choisis)
    print(f"{len(jeux)} jeux RAWG retrouvés dans TheGamesDB", flush=True)

    # 2. Wikidata (même titre, même époque) -> développeurs et titre français
    fichier_wd = f"{DOSSIER}/wikidata_jeux.pkl"
    if os.path.exists(fichier_wd):
        wd = pd.read_pickle(fichier_wd)
    else:
        wd = infos_wikidata(jeux["titre"])
        wd.to_pickle(fichier_wd)
    par_titre = {}
    for ligne in wd.itertuples():
        par_titre.setdefault(ligne.lab, []).append(
            {"annee": None if pd.isna(ligne.an) else int(ligne.an), "devs": ligne.devs, "titre_fr": ligne.titre_fr})
    trouves = [le_plus_proche(par_titre.get(j.titre, []), j.annee) or {} for j in jeux.itertuples()]
    jeux["devs"] = [t.get("devs") for t in trouves]
    jeux["titre_fr"] = [t.get("titre_fr") for t in trouves]
    print(f"{sum(1 for t in trouves if t)} jeux trouvés dans Wikidata", flush=True)

    sortie = []
    for jeu in jeux.itertuples():
        noms = jeu.titres.split("|") + ([jeu.titre_fr] if isinstance(jeu.titre_fr, str) else [])
        sortie.append({
            "source": "tgdb", "source_id": int(jeu.tgdb), "categorie": "jeu", "titre": jeu.titre,
            "titre_alt": "|".join(n for n in dict.fromkeys(noms) if n and n != jeu.titre),
            "annee": jeu.annee, "resume": jeu.resume, "createurs": jeu.devs if isinstance(jeu.devs, str) else "",
            "image": jeu.image, "popularite": int(jeu.popularite), "note": "", "genres": jeu.genres,
        })
    pd.DataFrame(sortie).to_csv(os.path.join(os.path.dirname(os.path.abspath(__file__)), "jeux.csv.gz"), index=False, compression="gzip")
    print(f"jeux.csv.gz : {len(sortie)} jeux", flush=True)


if __name__ == "__main__":
    preparer(sys.argv[1])
