"""Albums : les 500 meilleurs albums de tous les temps selon Rolling Stone (liste de 2023).

Sources : la liste et l'adresse de chaque pochette (sur le site de Rolling Stone) viennent du dépôt GitHub
AlexJHayward/500-greatest-albums-json ; les années de sortie, du dépôt eriksandall/Rolling-Stone-500-Greatest-Albums
(liste de 2020 ; les albums qui n'y sont pas sont complétés à la main, ANNEES_EN_PLUS). Les textes
de Rolling Stone ne sont pas repris. Les pochettes appartiennent à leurs auteurs ; le site les relaie.

Popularité : le rang dans la liste (n° 1 = le plus "connu").

    pip install requests
    python preparer_albums.py          -> albums.csv.gz (quelques secondes)
"""

import csv
import gzip
import io
import os
import re
import unicodedata

import requests
from ftfy import fix_text

ICI = os.path.dirname(os.path.abspath(__file__))
FICHIER = os.path.join(ICI, "albums.csv.gz")
LISTE = "https://raw.githubusercontent.com/AlexJHayward/500-greatest-albums-json/master/greatest_500_albums.json"
ANNEES = "https://raw.githubusercontent.com/eriksandall/Rolling-Stone-500-Greatest-Albums/master/albumlist.csv"


def reparer(texte):
    """Texte UTF-8 lu comme du Latin-1 par l'outil qui a fait la liste ("BjÃ¶rk" -> "Björk")."""
    return fix_text(texte).replace("\ufeff", "")


# Années des albums absents de la liste de 2020 (par rang dans la liste de 2023)
ANNEES_EN_PLUS = {
    499: 1977, 496: 1998, 493: 1978, 491: 2022, 481: 1996, 467: 2009, 457: 1990, 437: 2005, 435: 1987, 434: 1994,
    430: 2022, 420: 1975, 414: 1979, 409: 1970, 397: 2019, 388: 1972, 381: 1973, 363: 1975, 358: 2021, 351: 2022,
    345: 1973, 330: 2019, 329: 1996, 313: 2000, 291: 1999, 271: 1992, 262: 1983, 240: 1985, 227: 1957, 220: 1970,
    187: 1990, 184: 1983, 170: 2020, 168: 1972, 121: 1978, 115: 2012, 82: 1971, 81: 2013, 80: 1977, 71: 2022, 24: 1967,
}


def cle(texte):
    texte = unicodedata.normalize("NFD", texte.lower())
    return re.sub(r"[^a-z0-9]", "", "".join(c for c in texte if unicodedata.category(c) != "Mn"))


def main():
    liste = requests.get(LISTE, timeout=60).json()
    annees = {}
    for l in csv.DictReader(io.StringIO(requests.get(ANNEES, timeout=60).content.decode("utf-8-sig"))):
        if l["YEAR"].strip().isdigit():
            annees[cle(l["ALBUM"])] = (int(l["YEAR"]), l["ARTIST"], l["ALBUM"])
    lignes, sans_annee = [], []
    for a in liste:
        artiste = reparer(a["artist"]).strip()
        titre = reparer(a["title"])
        # "Chaka Khan, ‘Ask Rufus’" : le titre est entre guillemets, le reste appartient au nom de l'artiste
        m = re.search(r"[‘'’]\s*(.+?)\s*[’']\s*$", titre)
        if m:
            avant = titre[:m.start()].strip(" ,")
            if avant:
                artiste = f"{artiste}, {avant}"
            titre = m.group(1)
        titre = titre.replace("\ufeff", "").replace("ï»¿", "").strip(" ‘’'")
        if not titre:   # titre resté dans le nom de l'artiste : "Burna Boy, 'African Giant'"
            m = re.search(r"^(.*?),\s*[‘'’](.+?)[’']\s*$", artiste)
            if m:
                artiste, titre = m.group(1), m.group(2)
        connu = annees.get(cle(titre))
        annee = connu[0] if connu else ANNEES_EN_PLUS.get(int(a["rank"]), "")
        # Coquille dans la liste des années ("19755" pour Another Green World, 1975) : année impossible
        # -> les 4 premiers chiffres
        if annee and not 1900 <= int(annee) <= 2030:
            annee = str(annee)[:4]
        if annee == "":
            sans_annee.append(f"{a['rank']}. {titre} ({artiste})")
        lignes.append({
            "source": "rollingstone", "source_id": str(a["rank"]), "categorie": "album",
            "titre": titre, "titre_alt": "", "annee": annee,
            "resume": f"Album n° {a['rank']} des 500 meilleurs albums de tous les temps selon Rolling Stone (2023).",
            "createurs": artiste, "image": a["coverUrl"].split("?")[0] + "?w=600",
            "popularite": 501 - int(a["rank"]), "note": "", "genres": "",
            "resume_en": f"No. {a['rank']} of Rolling Stone's 500 greatest albums of all time (2023).", "page": "",
        })
    lignes.sort(key=lambda l: -l["popularite"])
    with gzip.open(FICHIER, "wt", encoding="utf-8", newline="") as f:
        ecrivain = csv.DictWriter(f, fieldnames=list(lignes[0].keys()))
        ecrivain.writeheader()
        ecrivain.writerows(lignes)
    print(f"{len(lignes)} albums -> {FICHIER}")
    if sans_annee:
        print(f"{len(sans_annee)} sans année :", "; ".join(sans_annee))


if __name__ == "__main__":
    main()
