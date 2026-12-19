"""Clubs de foot : les logos des clubs des 25 meilleurs championnats européens (saison 2026-2027).

Source : dépôt GitHub luukhopman/football-logos (PNG transparents, 139 x 181). Les logos ne sont pas copiés
dans Qulture : le site les relaie depuis ce dépôt, à une version fixe (le dépôt change à chaque saison, une
version fixe garde les adresses valables). Les logos appartiennent à leurs clubs.

Popularité : les grands championnats d'abord (classement UEFA des pays), et dans chacun les clubs les plus
connus en premier ("Grand public" : surtout les clubs des 5 grands championnats).

    pip install requests
    python preparer_clubs.py           -> clubs.csv.gz (quelques secondes)
    python preparer_clubs.py <dossier> -> pareil, depuis une copie locale du dépôt (git clone), sans l'API GitHub
"""

import csv
import gzip
import os
import subprocess
import sys
from urllib.parse import quote

import requests

ICI = os.path.dirname(os.path.abspath(__file__))
FICHIER = os.path.join(ICI, "clubs.csv.gz")
DEPOT = "luukhopman/football-logos"

# Championnats, du plus fort au plus faible (coefficients UEFA) ; nom du pays en français
CHAMPIONNATS = [
    ("England - Premier League", "Angleterre", "Premier League"), ("Spain - LaLiga", "Espagne", "LaLiga"),
    ("Italy - Serie A", "Italie", "Serie A"), ("Germany - Bundesliga", "Allemagne", "Bundesliga"),
    ("France - Ligue 1", "France", "Ligue 1"), ("Portugal - Liga Portugal", "Portugal", "Liga Portugal"),
    ("Netherlands - Eredivisie", "Pays-Bas", "Eredivisie"), ("Belgium - Jupiler Pro League", "Belgique", "Pro League"),
    ("Türkiye - Süper Lig", "Turquie", "Süper Lig"), ("Scotland - Scottish Premiership", "Écosse", "Premiership"),
    ("Austria - Bundesliga", "Autriche", "Bundesliga"), ("Switzerland - Super League", "Suisse", "Super League"),
    ("Greece - Super League 1", "Grèce", "Super League"), ("Czech Republic - Chance Liga", "Tchéquie", "Chance Liga"),
    ("Norway - Eliteserien", "Norvège", "Eliteserien"), ("Denmark - Superliga", "Danemark", "Superliga"),
    ("Poland - PKO BP Ekstraklasa", "Pologne", "Ekstraklasa"), ("Croatia - SuperSport HNL", "Croatie", "HNL"),
    ("Serbia - Super liga Srbije", "Serbie", "SuperLiga"), ("Israel - Ligat ha'Al", "Israël", "Ligat ha'Al"),
    ("Ukraine - Premier Liga", "Ukraine", "Premier Liga"), ("Sweden - Allsvenskan", "Suède", "Allsvenskan"),
    ("Romania - SuperLiga", "Roumanie", "SuperLiga"), ("Bulgaria - efbet Liga", "Bulgarie", "efbet Liga"),
    ("Russia - Premier Liga", "Russie", "Premier Liga"),
]

# Clubs très connus : en tête de leur championnat. Et les noms que les supporters utilisent.
CELEBRES = {
    "Real Madrid", "FC Barcelona", "Atlético de Madrid", "Manchester United", "Manchester City", "Liverpool FC",
    "Arsenal FC", "Chelsea FC", "Tottenham Hotspur", "Bayern Munich", "Borussia Dortmund", "Juventus FC", "AC Milan",
    "Inter Milan", "AS Roma", "SSC Napoli", "Paris Saint-Germain", "Olympique Marseille", "Olympique Lyon",
    "Ajax Amsterdam", "PSV Eindhoven", "Feyenoord Rotterdam", "FC Porto", "SL Benfica", "Sporting CP", "Celtic FC",
    "Rangers FC", "Galatasaray", "Fenerbahce", "Besiktas JK", "Bayer 04 Leverkusen", "RB Leipzig", "Sevilla FC",
    "Valencia CF", "Newcastle United", "Aston Villa", "SS Lazio", "ACF Fiorentina", "LOSC Lille", "AS Monaco",
    "Club Brugge KV", "RSC Anderlecht", "Olympiacos Piraeus", "Panathinaikos", "GNK Dinamo Zagreb", "Red Star Belgrade",
    "Shakhtar Donetsk", "Dynamo Kyiv", "FC Basel 1893", "Red Bull Salzburg", "Athletic Bilbao", "Real Sociedad",
    "Everton FC", "FC Schalke 04", "Hamburger SV",
}
SURNOMS = {
    "Paris Saint-Germain": ["Paris SG", "Paris"], "Olympique Marseille": ["OM", "Olympique de Marseille", "Marseille"],
    "Olympique Lyon": ["OL", "Olympique lyonnais", "Lyon"], "LOSC Lille": ["Lille", "LOSC"],
    "Manchester United": ["Man United", "Man Utd", "Manchester U"], "Manchester City": ["Man City"],
    "Tottenham Hotspur": ["Tottenham", "Spurs"], "Bayern Munich": ["Bayern", "Bayern Munchen", "FC Bayern"],
    "Borussia Dortmund": ["Dortmund", "BVB"], "Juventus FC": ["Juventus", "Juve"], "AC Milan": ["Milan AC", "Milan"],
    "Inter Milan": ["Inter", "Internazionale", "Inter de Milan"], "Atlético de Madrid": ["Atletico Madrid", "Atlético", "Atletico"],
    "FC Barcelona": ["Barcelone", "Barca", "FC Barcelone"], "Real Madrid": ["Real"], "SSC Napoli": ["Naples", "Napoli"],
    "AS Roma": ["Roma", "AS Rome"], "SS Lazio": ["Lazio", "Lazio Rome"], "Bayer 04 Leverkusen": ["Leverkusen", "Bayer Leverkusen"],
    "Ajax Amsterdam": ["Ajax"], "SL Benfica": ["Benfica"], "Sporting CP": ["Sporting Portugal", "Sporting Lisbonne", "Sporting"],
    "Stade Rennais FC": ["Rennes", "Stade rennais"], "RC Strasbourg Alsace": ["Strasbourg", "RC Strasbourg"],
    "AS Monaco": ["Monaco"], "OGC Nice": ["Nice"], "RC Lens": ["Lens"],
    "Red Star Belgrade": ["Étoile rouge de Belgrade", "Crvena Zvezda"], "Celtic FC": ["Celtic Glasgow", "Celtic"],
    "Rangers FC": ["Glasgow Rangers", "Rangers"], "GNK Dinamo Zagreb": ["Dinamo Zagreb"], "Club Brugge KV": ["Club Bruges", "FC Bruges"],
    "Olympiacos Piraeus": ["Olympiakos", "Olympiacos"]
}


def fichiers_du_depot(version):
    """Chemins des logos de la saison en cours (dossier logos/), à une version donnée du dépôt."""
    arbre = requests.get(f"https://api.github.com/repos/{DEPOT}/git/trees/{version}?recursive=1", timeout=60).json()
    return [f["path"] for f in arbre["tree"] if f["type"] == "blob" and f["path"].startswith("logos/") and f["path"].endswith(".png")]


def fichiers_locaux(dossier):
    """Même chose depuis une copie locale du dépôt : sa version et ses logos."""
    version = subprocess.run(["git", "-C", dossier, "rev-parse", "HEAD"], capture_output=True, text=True, check=True).stdout.strip()
    chemins = [f"logos/{championnat}/{f}" for championnat in sorted(os.listdir(os.path.join(dossier, "logos")))
               for f in sorted(os.listdir(os.path.join(dossier, "logos", championnat))) if f.endswith(".png")]
    return version, chemins


def main():
    if len(sys.argv) > 1:
        version, chemins = fichiers_locaux(sys.argv[1])
    else:
        version = requests.get(f"https://api.github.com/repos/{DEPOT}/commits/HEAD", timeout=30).json()["sha"]
        chemins = fichiers_du_depot(version)
    rang = {dossier: i for i, (dossier, _, _) in enumerate(CHAMPIONNATS)}
    infos = {dossier: (pays, nom) for dossier, pays, nom in CHAMPIONNATS}
    lignes = []
    for chemin in chemins:
        _, dossier, fichier = chemin.split("/")
        if dossier not in rang:
            print("Championnat inconnu, ignoré :", dossier)
            continue
        club = fichier[:-4]
        pays, championnat = infos[dossier]
        popularite = (len(CHAMPIONNATS) - rang[dossier]) * 1000 + (100_000 if club in CELEBRES else 0)
        lignes.append({
            "source": "logo", "source_id": f"{dossier}/{club}", "categorie": "club",
            "titre": club, "titre_alt": "|".join(SURNOMS.get(club, [])), "annee": "",
            "resume": f"Club de {championnat} ({pays}), saison 2026-2027.", "createurs": "",
            "image": f"https://raw.githubusercontent.com/{DEPOT}/{version}/{quote(chemin)}",
            "popularite": popularite, "note": "", "genres": pays,
            "resume_en": f"{championnat} club ({dossier.split(' - ')[0]}), 2026-2027 season.", "page": "",
        })
    lignes.sort(key=lambda l: (-l["popularite"], l["titre"]))
    with gzip.open(FICHIER, "wt", encoding="utf-8", newline="") as f:
        ecrivain = csv.DictWriter(f, fieldnames=list(lignes[0].keys()))
        ecrivain.writeheader()
        ecrivain.writerows(lignes)
    print(f"{len(lignes)} clubs -> {FICHIER} (logos de {DEPOT} @ {version[:7]})")


if __name__ == "__main__":
    main()
