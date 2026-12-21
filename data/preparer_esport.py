"""Équipes esport : leurs logos, pour la catégorie "Équipes esport" (fichier esport.csv.gz).

Liste des équipes : EQUIPES ci-dessous (organisations connues, avec leurs jeux et leurs sigles). Chaque équipe est
cherchée sur Wikipédia (en anglais) : son article donne le logo (image de l'infobox, en 500 px de large) et son
nombre de lectures sur 12 mois (anglais + français) donne sa popularité. Une équipe sans article ni logo sûr
n'est pas gardée. Les logos ne sont pas copiés dans Qulture : le site les relaie. Ils appartiennent aux équipes.

Les "genres" de la catégorie sont les jeux (League of Legends, Counter-Strike...) : une organisation présente
sur plusieurs jeux apparaît dans chacun.

    python preparer_esport.py      -> esport.csv.gz (dans le dossier de ce script)

Tourne sur GitHub Actions (workflow "Données"), comme les autres catégories.
"""
import csv
import datetime
import gzip
import os
import re
import sys
import time
from urllib.parse import quote

import requests

DOSSIER = os.path.dirname(os.path.abspath(__file__))
SORTIE = os.path.join(DOSSIER, "esport.csv.gz")
ENTETES = {"User-Agent": "Qulture/2.0 (+https://github.com/Trix923/Qulture)"}
LARGEUR = 500   # une des largeurs standard de Wikimédia (les autres sont vite refusées : HTTP 429)

JEUX = {
    "L": "League of Legends", "C": "Counter-Strike", "V": "Valorant", "D": "Dota 2", "O": "Overwatch",
    "K": "Call of Duty", "R": "Rocket League", "S": "Rainbow Six Siege", "F": "Fortnite", "A": "Apex Legends",
}

# (nom affiché, article Wikipédia en anglais ou None pour le chercher, jeux, autres noms acceptés)
EQUIPES = [
    # --- Grandes organisations multi-jeux ---
    ("T1", "T1 (esports)", "LVDF", "SKT|SK Telecom T1|SKT T1"),
    ("G2 Esports", "G2 Esports", "LCVRS", "G2|Gamers2"),
    ("Fnatic", "Fnatic", "LCVRA", "FNC"),
    ("Team Liquid", "Team Liquid", "LCVDRA", "Liquid|TL"),
    ("Cloud9", "Cloud9", "LCVRA", "C9"),
    ("Team Vitality", "Team Vitality", "LCVRF", "Vitality|VIT"),
    ("Natus Vincere", "Natus Vincere", "CVDA", "NaVi|Na'Vi|NAVI"),
    ("FaZe Clan", "FaZe Clan", "CKF", "FaZe"),
    ("100 Thieves", "100 Thieves", "LVKF", "100T"),
    ("Karmine Corp", "Karmine Corp", "LVRF", "KC|Karmine|KCorp"),
    ("Team Secret", "Team Secret", "DV", "Secret"),
    ("OG", "OG (esports)", "DC", ""),
    ("Evil Geniuses", "Evil Geniuses", "LCVD", "EG"),
    ("Sentinels", "Sentinels (esports)", "VA", "SEN"),
    ("Paper Rex", "Paper Rex", "V", "PRX"),
    ("MOUZ", "Mouz", "C", "mousesports"),
    ("Astralis", "Astralis", "LC", "AST"),
    ("Ninjas in Pyjamas", "Ninjas in Pyjamas", "CV", "NiP"),
    ("ENCE", "ENCE", "C", ""),
    ("Heroic", "Heroic (esports)", "CV", ""),
    ("BIG", "BIG (esports)", "C", "Berlin International Gaming"),
    ("Virtus.pro", "Virtus.pro", "CD", "VP|Virtus pro"),
    ("Team Spirit", "Team Spirit", "CD", "Spirit"),
    ("Complexity Gaming", "Complexity Gaming", "C", "Complexity|coL"),
    ("TSM", "TSM (esports)", "LCVA", "Team SoloMid|Team Solo Mid"),
    ("Counter Logic Gaming", "Counter Logic Gaming", "L", "CLG"),
    ("Dignitas", "Dignitas (esports)", "LCR", "DIG|Team Dignitas"),
    ("OpTic Gaming", "OpTic Gaming", "KCV", "OpTic"),
    ("NRG", "NRG Esports", "LVRA", "NRG Esports"),
    ("LOUD", "LOUD (esports)", "VF", ""),
    ("FURIA", "Furia Esports", "LCVR", "Furia Esports"),
    ("MIBR", "MIBR", "CV", "Made in Brazil"),
    ("paiN Gaming", "PaiN Gaming", "LC", "paiN"),
    ("DRX", "DRX (esports)", "LV", "DragonX"),
    ("KT Rolster", "KT Rolster", "LV", "KT"),
    ("Hanwha Life Esports", "Hanwha Life Esports", "L", "HLE|Hanwha"),
    ("Dplus KIA", "Dplus KIA", "L", "DK|DWG KIA|Damwon|DAMWON Gaming"),
    ("Gen.G", "Gen.G", "LV", "GenG|Gen G"),
    ("JD Gaming", "JD Gaming", "L", "JDG"),
    ("Bilibili Gaming", "Bilibili Gaming", "LV", "BLG|Bilibili"),
    ("Top Esports", "Top Esports", "L", "TES"),
    ("Edward Gaming", "Edward Gaming", "LV", "EDG"),
    ("Royal Never Give Up", "Royal Never Give Up", "L", "RNG|Royal Club"),
    ("Invictus Gaming", "Invictus Gaming", "LD", "iG"),
    ("LNG Esports", "LNG Esports", "L", "LNG"),
    ("Weibo Gaming", "Weibo Gaming", "L", "WBG|Weibo"),
    ("FunPlus Phoenix", "FunPlus Phoenix", "LV", "FPX"),
    ("Team BDS", "Team BDS", "LRS", "BDS"),
    ("Team Falcons", "Team Falcons", "CDRA", "Falcons"),
    ("SK Gaming", "SK Gaming", "LC", "SK"),
    ("Excel Esports", "Excel Esports", "L", "XL|Excel"),
    ("Rogue", "Rogue (esports)", "LR", ""),
    ("Team Heretics", "Team Heretics", "LVK", "Heretics|TH"),
    ("Movistar KOI", "KOI (esports)", "LV", "KOI|Movistar Riders"),
    ("Solary", "Solary", "LF", ""),
    ("LDLC OL", "LDLC OL", "LC", "LDLC|Team LDLC"),
    ("Gentle Mates", "Gentle Mates", "VRF", "M8"),
    ("Alliance", "Alliance (esports)", "D", ""),
    ("Tundra Esports", "Tundra Esports", "D", "Tundra"),
    ("Gaimin Gladiators", "Gaimin Gladiators", "DR", "GG|Gladiators"),
    ("BetBoom Team", "BetBoom Team", "DC", "BetBoom|BB Team"),
    ("Xtreme Gaming", "Xtreme Gaming", "D", "XG"),
    ("PSG.LGD", "PSG.LGD", "D", "LGD|LGD Gaming"),
    ("Shopify Rebellion", "Shopify Rebellion", "DV", "Shopify"),
    ("Talon Esports", "Talon Esports", "LVD", "Talon|PSG Talon"),
    ("Global Esports", "Global Esports", "V", "GE"),
    ("Zeta Division", "Zeta Division", "V", "ZETA"),
    ("DetonatioN FocusMe", "DetonatioN FocusMe", "LV", "DFM|DetonatioN"),
    ("Envy", "Envy Gaming", "CKVO", "Team Envy|EnVyUs|Team EnVyUs|nV"),
    ("Spacestation Gaming", "Spacestation Gaming", "RSA", "Spacestation|SSG"),
    ("Version1", "Version1", "RV", "V1"),
    ("Twisted Minds", "Twisted Minds", "RC", ""),
    ("Leviatán", "Leviatán Esports", "VL", "Leviatan|LEV"),
    ("KRÜ Esports", "KRÜ Esports", "V", "KRU|KRÜ"),
    ("The Guard", "The Guard (esports)", "V", "Guard"),
    ("Eternal Fire", "Eternal Fire", "C", "EF"),
    ("Apeks", "Apeks", "CV", ""),
    ("GamerLegion", "GamerLegion", "C", "GL"),
    ("Imperial Esports", "Imperial Esports", "C", "Imperial"),
    ("The MongolZ", "The MongolZ", "C", "MongolZ"),
    ("TYLOO", "TYLOO", "C", ""),
    ("Rex Regum Qeon", "Rex Regum Qeon", "V", "RRQ"),
    ("BOOM Esports", "BOOM Esports", "VD", "BOOM"),
    ("Team Aster", "Team Aster", "D", "Aster"),
    ("Aurora Gaming", "Aurora Gaming", "DC", "Aurora"),
    ("Nigma Galaxy", "Nigma Galaxy", "D", "Nigma|Team Nigma"),
    ("Entity", "Entity (esports)", "D", ""),
    ("Gambit Esports", "Gambit Esports", "CV", "Gambit"),
    ("Immortals", "Immortals (esports)", "LV", "IMT"),
    ("Echo Fox", "Echo Fox", "L", "FOX"),
    ("Splyce", "Splyce", "LO", "SPY"),
    ("Misfits Gaming", "Misfits Gaming", "L", "Misfits|MSF"),
    ("Origen", "Origen (esports)", "L", "OG Origen"),
    ("Unicorns of Love", "Unicorns of Love", "L", "UOL"),
    ("H2k-Gaming", "H2k-Gaming", "L", "H2K"),
    ("Flash Wolves", "Flash Wolves", "L", "FW"),
    ("ahq e-Sports Club", "Ahq e-Sports Club", "L", "AHQ e-Sports"),
    ("Samsung Galaxy", "Samsung Galaxy (esports)", "L", "SSG Galaxy"),
    ("Kingzone DragonX", None, "L", "KZ|Kingzone"),
    ("Afreeca Freecs", "Kwangdong Freecs", "L", "AF|Kwangdong Freecs|KDF"),
    ("Nongshim RedForce", "Nongshim RedForce", "L", "NS|Nongshim"),
    ("OKSavingsBank BRION", "BRION (esports)", "L", "BRO|BRION|Fredit BRION"),
    ("Oh My God", "Oh My God (esports)", "L", "OMG"),
    ("Team WE", "Team WE", "L", "WE"),
    ("Anyone's Legend", "Anyone's Legend", "L", "AL"),
    ("GAM Esports", "GAM Esports", "L", "GAM"),
    ("Vikings Esports", None, "L", ""),
    ("CTBC Flying Oyster", "CTBC Flying Oyster", "L", "CFO|Flying Oyster"),
    ("MAD Lions", "MAD Lions", "L", "MAD|MAD Lions KOI"),
    ("GiantX", "GiantX", "L", "GX|Giants Gaming|Giants"),
    ("Golden Guardians", "Golden Guardians", "LV", "GG Golden Guardians"),
    ("FlyQuest", "FlyQuest", "L", "FLY"),
    ("Clutch Gaming", None, "L", ""),
    ("Dallas Fuel", "Dallas Fuel", "O", ""),
    ("San Francisco Shock", "San Francisco Shock", "O", "SF Shock|Shock"),
    ("Seoul Dynasty", "Seoul Dynasty", "O", ""),
    ("Shanghai Dragons", "Shanghai Dragons", "O", ""),
    ("London Spitfire", "London Spitfire", "O", "Spitfire"),
    ("Atlanta Reign", "Atlanta Reign", "O", ""),
    ("Houston Outlaws", "Houston Outlaws", "O", ""),
    ("Los Angeles Gladiators", "Los Angeles Gladiators", "O", "LA Gladiators"),
    ("Los Angeles Valiant", "Los Angeles Valiant", "O", "LA Valiant"),
    ("Paris Eternal", "Paris Eternal", "O", ""),
    ("Florida Mayhem", "Florida Mayhem", "O", "Mayhem"),
    ("Toronto Defiant", "Toronto Defiant", "O", ""),
    ("Vancouver Titans", "Vancouver Titans", "O", ""),
    ("Washington Justice", "Washington Justice", "O", ""),
    ("Philadelphia Fusion", "Philadelphia Fusion", "O", "Fusion"),
    ("Boston Uprising", "Boston Uprising", "O", ""),
    ("Guangzhou Charge", "Guangzhou Charge", "O", ""),
    ("Hangzhou Spark", "Hangzhou Spark", "O", ""),
    ("Chengdu Hunters", "Chengdu Hunters", "O", ""),
    ("New York Excelsior", "New York Excelsior", "O", "NYXL"),
    ("Atlanta FaZe", "Atlanta FaZe", "K", ""),
    ("OpTic Texas", "OpTic Texas", "K", ""),
    ("Toronto Ultra", "Toronto Ultra", "K", "Ultra"),
    ("Los Angeles Thieves", "Los Angeles Thieves", "K", "LA Thieves"),
    ("New York Subliners", "New York Subliners", "K", "Subliners"),
    ("Seattle Surge", "Seattle Surge", "K", ""),
    ("Boston Breach", "Boston Breach", "K", ""),
    ("Las Vegas Legion", "Las Vegas Legion", "K", ""),
    ("Minnesota Røkkr", "Minnesota Røkkr", "K", "Minnesota Rokkr|ROKKR"),
    ("Carolina Royal Ravens", "Carolina Royal Ravens", "K", "Royal Ravens|London Royal Ravens"),
    ("Miami Heretics", "Miami Heretics", "K", ""),
    ("Paris Legion", None, "K", ""),
    ("Dallas Empire", "Dallas Empire", "K", ""),
    ("Chicago Huntsmen", "Chicago Huntsmen", "K", ""),
    ("Florida Mutineers", "Florida Mutineers", "K", "Mutineers"),
    ("Vegas Falcons", None, "K", ""),
    ("Gamers Origin", "GamersOrigin", "L", "GamersOrigin|GO"),
    ("Mandatory", None, "LV", ""),
    ("Aegis", None, "L", ""),
    ("GameWard", "GameWard", "L", ""),
    ("w7m esports", "W7M Esports", "S", "w7m"),
    ("Wolves Esports", None, "S", "Wolves"),
    ("Oxygen Esports", "Oxygen Esports", "SK", "Oxygen"),
    ("Team Empire", None, "S", ""),
    ("Fluxo", None, "F", ""),
    ("Guild Esports", "Guild Esports", "RF", "Guild"),
    ("Moist Esports", "Moist Esports", "RA", "Moist"),
    ("Pittsburgh Knights", "Pittsburgh Knights", "RL", "Knights"),
    ("Renegades", "Renegades (esports)", "CL", "RNG Renegades"),
    ("Chiefs Esports Club", "Chiefs Esports Club", "RL", "Chiefs"),
    ("XSET", "XSET", "VR", ""),
    ("Bleed Esports", "Bleed Esports", "V", "Bleed"),
    ("Trace Esports", None, "V", "Trace"),
    ("Nova Esports", "Nova Esports", "V", "Nova"),
    ("Dragon Ranger Gaming", None, "V", "DRG"),
    ("Rare Atom", None, "CV", ""),
    ("Lynn Vision Gaming", None, "C", "Lynn Vision|LVG"),
    ("SAW", None, "C", ""),
    ("Monte", None, "C", ""),
    ("9z Team", None, "C", "9z"),
    ("Sharks Esports", None, "C", "Sharks"),
    ("Isurus", None, "LC", ""),
    ("Estral Esports", None, "L", "Estral"),
    ("Rainbow7", None, "L", "R7"),
    ("Vivo Keyd", "Vivo Keyd", "LV", "Keyd|Vivo Keyd Stars"),
    ("INTZ", "INTZ", "L", ""),
    ("Flamengo Esports", None, "L", "Flamengo"),
    ("RED Canids", None, "LV", "RED|Red Canids Kalunga"),
    ("Team Flash", "Team Flash", "L", ""),
    ("Saigon Buffalo", None, "L", "SGB"),
    ("PEACE", None, "L", ""),
]

PAS_LOGO = re.compile(r"\.jpe?g$|stadi|arena|squad|team photo|players|roster|\bkits?\b|crowd|stage|trophy|worlds", re.I)
session = requests.Session()
session.headers.update(ENTETES)


def wiki(url, params):
    """Appel à une API Wikimédia (JSON), en réessayant un peu si elle demande d'attendre."""
    for essai in range(4):
        try:
            r = session.get(url, params={**params, "format": "json", "maxlag": 5}, timeout=30)
            if r.status_code == 200 and "error" not in r.json():
                return r.json()
        except (requests.RequestException, ValueError):
            pass
        time.sleep(2 + 3 * essai)
    return {}


def article_cherche(nom):
    """Article Wikipédia d'une équipe dont l'article n'est pas donné : recherche, puis vérification (catégories esport)."""
    r = wiki("https://en.wikipedia.org/w/api.php", {"action": "query", "list": "search", "srsearch": f"{nom} esports team",
             "srlimit": 3})
    for res in r.get("query", {}).get("search", []):
        titre = res["title"]
        c = wiki("https://en.wikipedia.org/w/api.php", {"action": "query", "prop": "categories", "titles": titre, "cllimit": 50})
        cats = " ".join(x["title"] for p in c.get("query", {}).get("pages", {}).values() for x in p.get("categories", []))
        if re.search(r"esports? (teams|organi[sz]ations|clubs)|esports teams", cats, re.I):
            return titre
    return None


def vues(langue, titre, debut, fin):
    """Lectures de l'article sur 12 mois (0 si inconnu)."""
    adresse = (f"https://wikimedia.org/api/rest_v1/metrics/pageviews/per-article/{langue}.wikipedia/all-access/user/"
               f"{quote(titre.replace(' ', '_'), safe='')}/monthly/{debut}/{fin}")
    for essai in range(3):
        try:
            r = session.get(adresse, timeout=30)
            if r.status_code == 404:
                return 0
            if r.status_code == 200:
                return sum(x.get("views", 0) for x in r.json().get("items", []))
        except (requests.RequestException, ValueError):
            pass
        time.sleep(2 + 3 * essai)
    return 0


def main():
    # 1. Article de chaque équipe (donné, ou cherché)
    titres = {}
    for nom, article, _, _ in EQUIPES:
        titre = article or article_cherche(nom)
        if titre:
            titres[nom] = titre
    # 2. Logo (image principale de l'article, y compris les logos non libres), article final et article français
    infos = {}
    liste = list(dict.fromkeys(titres.values()))
    for i in range(0, len(liste), 50):
        r = wiki("https://en.wikipedia.org/w/api.php", {"action": "query", "prop": "pageimages|langlinks", "piprop": "thumbnail|name",
                 "pilicense": "any", "pithumbsize": LARGEUR, "lllang": "fr", "lllimit": 500,
                 "titles": "|".join(liste[i:i + 50]), "redirects": 1})
        q = r.get("query", {})
        renvois = {x["from"]: x["to"] for x in q.get("normalized", []) + q.get("redirects", [])}
        pages = {p.get("title"): p for p in q.get("pages", {}).values()}
        for titre in liste[i:i + 50]:
            final = titre
            while final in renvois and renvois[final] != final:
                final = renvois[final]
            p = pages.get(final)
            if not p or "missing" in p or not p.get("thumbnail") or PAS_LOGO.search(p.get("pageimage", "")):
                continue
            fr = (p.get("langlinks") or [{}])[0].get("*")
            infos[titre] = {"final": final, "image": p["thumbnail"]["source"], "fr": fr}
    # 3. Popularité : lectures des articles (anglais + français) sur les 12 derniers mois complets
    aujourd_hui = datetime.date.today().replace(day=1)
    fin = (aujourd_hui - datetime.timedelta(days=1)).strftime("%Y%m%d")
    debut = aujourd_hui.replace(year=aujourd_hui.year - 1).strftime("%Y%m01")
    lignes, vus = [], set()
    for nom, _, jeux, autres in EQUIPES:
        info = infos.get(titres.get(nom, ""))
        if not info or info["final"] in vus:
            print(f"  {nom} -> " + ("pas d'article" if nom not in titres else "pas de logo" if not info else "doublon"))
            continue
        vus.add(info["final"])
        populaire = vues("en", info["final"], debut, fin) + (vues("fr", info["fr"], debut, fin) if info["fr"] else 0)
        noms_jeux = [JEUX[j] for j in jeux]
        print(f"  {nom} -> {info['final']} : {info['image'].rsplit('/', 1)[-1][:60]} ({populaire} lectures)")
        lignes.append({
            "source": "logo",
            "source_id": "esport/" + info["final"],
            "categorie": "esport",
            "titre": nom,
            "titre_alt": autres,
            "annee": "",
            "resume": "Équipe esport : " + ", ".join(noms_jeux) + ".",
            "createurs": "",
            "image": info["image"],
            "popularite": populaire,
            "note": "",
            "genres": "|".join(noms_jeux),
            "resume_en": "Esports team: " + ", ".join(noms_jeux) + ".",
            "page": "https://en.wikipedia.org/wiki/" + quote(info["final"].replace(" ", "_")),
        })
        time.sleep(0.1)
    if len(lignes) < 50:
        sys.exit(f"Seulement {len(lignes)} équipes trouvées : esport.csv.gz n'est pas remplacé")
    lignes.sort(key=lambda l: -l["popularite"])
    with gzip.open(SORTIE, "wt", encoding="utf-8", newline="") as f:
        ecrivain = csv.DictWriter(f, fieldnames=list(lignes[0].keys()))
        ecrivain.writeheader()
        ecrivain.writerows(lignes)
    print(f"{len(lignes)} équipes -> {SORTIE}")


if __name__ == "__main__":
    main()
