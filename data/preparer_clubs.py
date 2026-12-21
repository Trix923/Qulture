"""Clubs de foot : les logos des clubs des 25 meilleurs championnats européens (saison 2026-2027).

Liste des clubs : dépôt GitHub luukhopman/football-logos (version fixe). Ses logos sont petits (139 x 181) :
chaque club est donc cherché sur Wikidata (club de foot, du bon pays), et son logo pris sur Wikipédia en
grand (500 px de large, dessiné depuis le SVG le plus souvent). Si rien de sûr n'est trouvé, le logo du dépôt
reste. Les logos ne sont pas copiés dans Qulture : le site les relaie. Ils appartiennent à leurs clubs.

Popularité : les grands championnats d'abord (classement UEFA des pays), et dans chacun les clubs les plus
connus en premier ("Grand public" : surtout les clubs des 5 grands championnats).

    pip install requests
    python preparer_clubs.py           -> clubs.csv.gz (quelques secondes)
    python preparer_clubs.py <dossier> -> pareil, depuis une copie locale du dépôt (git clone), sans l'API GitHub
    --sans-wikipedia                   -> garder les petits logos du dépôt
"""

import csv
import gzip
import os
import re
import subprocess
import sys
import time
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


# --- Logos en grand, depuis Wikipédia ---

ENTETES = {"User-Agent": "Qulture/2.0 (+https://github.com/Trix923/Qulture)"}
LARGEUR = 500  # une des largeurs standard de Wikimedia (les autres sont vite refusées : HTTP 429)
# Pays Wikidata de chaque championnat (Royaume-Uni en plus pour l'Angleterre et l'Écosse)
PAYS_WIKIDATA = {
    "England": {"Q21", "Q145"}, "Spain": {"Q29"}, "Italy": {"Q38"}, "Germany": {"Q183"}, "France": {"Q142"},
    "Portugal": {"Q45"}, "Netherlands": {"Q55"}, "Belgium": {"Q31"}, "Türkiye": {"Q43"}, "Scotland": {"Q22", "Q145"},
    "Austria": {"Q40"}, "Switzerland": {"Q39"}, "Greece": {"Q41"}, "Czech Republic": {"Q213"}, "Norway": {"Q20"},
    "Denmark": {"Q35"}, "Poland": {"Q36"}, "Croatia": {"Q224"}, "Serbia": {"Q403"}, "Israel": {"Q801"},
    "Ukraine": {"Q212"}, "Sweden": {"Q34"}, "Romania": {"Q218"}, "Bulgaria": {"Q219"}, "Russia": {"Q159"},
}
# Nature (P31) acceptée : club / équipe de football, club sportif
CLUB = {"Q476028", "Q15944511", "Q847017", "Q12973014", "Q103229495", "Q1194951"}
PAS_CLUB_PRO = re.compile(r"women|femin|féminin|frauen|reserve|\bB\b|\bII\b|U-?\d\d|under-\d\d|youth|academy|futsal|basket|hockey|handball|volley", re.I)
PAS_LOGO = re.compile(r"\.jpe?g$|stadi|estadio|park|arena|ground|squad|team photo|players|\bkits?\b", re.I)
session = requests.Session()
session.headers.update(ENTETES)


def wiki(url, params):
    """Appel à une API Wikimedia (JSON), en réessayant un peu si elle demande d'attendre."""
    for essai in range(4):
        try:
            r = session.get(url, params={**params, "format": "json", "maxlag": 5}, timeout=30)
            if r.status_code == 200 and "error" not in r.json():
                return r.json()
        except (requests.RequestException, ValueError):
            pass
        time.sleep(2 + 3 * essai)
    return {}


def entite_du_club(club, pays):
    """L'élément Wikidata du club (club de foot du bon pays, avec un article Wikipédia), ou None."""
    noms = [club] + [re.sub(r"^(FC|AS|AC|SC|SV|SK|FK|NK|GNK|HNK|KV|KRC|RSC|SL|CF|CD|SD|UD|RC|OGC|LOSC|PFC)\s+|\s+(FC|CF|SC|SV|KV|JK|AS|FK|SK)$", "", club)]
    vus = []
    for nom in dict.fromkeys(noms):
        for langue in ("en", "fr"):
            r = wiki("https://www.wikidata.org/w/api.php", {"action": "wbsearchentities", "search": nom,
                     "language": langue, "type": "item", "limit": 10})
            vus += [e["id"] for e in r.get("search", []) if e["id"] not in vus]
    if not vus:
        return None
    r = wiki("https://www.wikidata.org/w/api.php", {"action": "wbgetentities", "ids": "|".join(vus[:50]), "props": "claims|sitelinks"})
    entites = r.get("entities", {})
    for qid in vus:
        e = entites.get(qid, {})
        valeurs = lambda p: {c["mainsnak"].get("datavalue", {}).get("value", {}).get("id") for c in e.get("claims", {}).get(p, [])
                             if c["mainsnak"].get("datavalue", {}).get("type") == "wikibase-entityid"}
        titre_en = e.get("sitelinks", {}).get("enwiki", {}).get("title")
        if not (valeurs("P31") & CLUB) or not (valeurs("P17") & pays) or not titre_en or PAS_CLUB_PRO.search(titre_en):
            continue
        logo = [c["mainsnak"]["datavalue"]["value"] for c in e.get("claims", {}).get("P154", []) if "datavalue" in c["mainsnak"]]
        return {"qid": qid, "titre": titre_en, "logo_commons": logo[0] if logo else None}
    return None


def logos_wikipedia(clubs):
    """{club: adresse du logo en grand} pour les clubs trouvés (clubs : [(club, dossier du championnat)])."""
    trouves = {}
    for i, (club, dossier) in enumerate(clubs):
        e = entite_du_club(club, PAYS_WIKIDATA.get(dossier.split(" - ")[0], set()))
        if e:
            trouves[club] = e
        if i % 50 == 49:
            print(f"  Wikidata : {i + 1}/{len(clubs)} clubs cherchés, {len(trouves)} trouvés", flush=True)
    # Image principale de l'article (le logo, dans l'infobox), y compris les logos non libres
    par_titre = {e["titre"]: c for c, e in trouves.items()}
    titres = list(par_titre)
    adresses = {}
    for i in range(0, len(titres), 50):
        r = wiki("https://en.wikipedia.org/w/api.php", {"action": "query", "prop": "pageimages", "piprop": "thumbnail|name",
                 "pilicense": "any", "pithumbsize": LARGEUR, "titles": "|".join(titres[i:i + 50]), "redirects": 1})
        renvois = {x["to"]: x["from"] for x in r.get("query", {}).get("redirects", [])}
        for page in r.get("query", {}).get("pages", {}).values():
            club = par_titre.get(renvois.get(page.get("title"), page.get("title")))
            if club and page.get("thumbnail") and not PAS_LOGO.search(page.get("pageimage", "")):
                adresses[club] = page["thumbnail"]["source"]
    # Sinon : le logo indiqué sur Wikidata (fichier de Wikimedia Commons)
    reste = {e["logo_commons"]: c for c, e in trouves.items() if c not in adresses and e["logo_commons"]}
    fichiers = list(reste)
    for i in range(0, len(fichiers), 50):
        r = wiki("https://commons.wikimedia.org/w/api.php", {"action": "query", "prop": "imageinfo", "iiprop": "url",
                 "iiurlwidth": LARGEUR, "titles": "|".join("File:" + f for f in fichiers[i:i + 50])})
        normal = {x["to"]: x["from"] for x in r.get("query", {}).get("normalized", [])}
        for page in r.get("query", {}).get("pages", {}).values():
            info = (page.get("imageinfo") or [{}])[0]
            nom = normal.get(page.get("title"), page.get("title", ""))
            club = reste.get(nom.removeprefix("File:"))
            if club and (info.get("thumburl") or info.get("url")):
                adresses[club] = info.get("thumburl") or info["url"]
    for club, dossier in clubs:
        print(f"  {club} ({dossier.split(' - ')[0]}) -> " + (f"{trouves[club]['titre']} : {adresses[club].rsplit('/', 1)[-1]}"
              if club in adresses else "logo du dépôt (" + ("pas trouvé sur Wikidata" if club not in trouves else "pas d'image") + ")"))
    print(f"Logos en grand : {len(adresses)}/{len(clubs)} clubs (les autres gardent le logo du dépôt)")
    # Page Wikipédia de chaque club trouvé (lien des vignettes de fin de partie)
    pages = {c: "https://en.wikipedia.org/wiki/" + quote(e["titre"].replace(" ", "_")) for c, e in trouves.items()}
    return adresses, pages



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
    dossiers = [a for a in sys.argv[1:] if not a.startswith("--")]
    if dossiers:
        version, chemins = fichiers_locaux(dossiers[0])
    else:
        version = requests.get(f"https://api.github.com/repos/{DEPOT}/commits/HEAD", timeout=30).json()["sha"]
        chemins = fichiers_du_depot(version)
    rang = {dossier: i for i, (dossier, _, _) in enumerate(CHAMPIONNATS)}
    infos = {dossier: (pays, nom) for dossier, pays, nom in CHAMPIONNATS}
    grands, pages = ({}, {}) if "--sans-wikipedia" in sys.argv else logos_wikipedia(
        [(c.split("/")[2][:-4], c.split("/")[1]) for c in chemins if c.split("/")[1] in rang])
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
            "image": grands.get(club) or f"https://raw.githubusercontent.com/{DEPOT}/{version}/{quote(chemin)}",
            "popularite": popularite, "note": "", "genres": pays,
            "resume_en": f"{championnat} club ({dossier.split(' - ')[0]}), 2026-2027 season.", "page": pages.get(club, ""),
        })
    lignes.sort(key=lambda l: (-l["popularite"], l["titre"]))
    with gzip.open(FICHIER, "wt", encoding="utf-8", newline="") as f:
        ecrivain = csv.DictWriter(f, fieldnames=list(lignes[0].keys()))
        ecrivain.writeheader()
        ecrivain.writerows(lignes)
    print(f"{len(lignes)} clubs -> {FICHIER} (logos de {DEPOT} @ {version[:7]})")


if __name__ == "__main__":
    main()
