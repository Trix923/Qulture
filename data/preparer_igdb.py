"""
Prépare les jeux vidéo de Qulture à partir de l'API d'IGDB (Internet Game Database) : https://api-docs.igdb.com/

  - classement : nombre de joueurs qui ont mis le jeu dans leur liste « Played » sur IGDB (PopScore d'IGDB,
    le plus proche du classement « populaires » de Backloggd, qui tire toutes ses données d'IGDB : mêmes
    jaquettes) ; s'il n'est pas disponible, le nombre total de notes ;
  - jeux complets seulement : jeux, remakes, remasters et extensions autonomes (chacun compte comme un jeu
    à part) ; pas de DLC, extensions, compilations, portages ni éditions (GOTY, Deluxe...) ;
  - sans les jeux pour adultes (thème « Erotic ») ;
  - jaquette, titres (anglais + autres titres connus : français, abréviations...), résumé anglais,
    développeurs, genres.

IGDB appartient à Twitch : il faut un compte Twitch développeur (gratuit) et une application sur
https://dev.twitch.tv/console/apps. Son "Client ID" et son "Client Secret" vont dans data/cle_igdb.txt
(ignoré par Git), le Client ID sur la première ligne, le Client Secret sur la deuxième. Ou dans les
variables d'environnement IGDB_CLIENT_ID et IGDB_CLIENT_SECRET.

Utilisation (Python 3 + pandas + requests), depuis le dossier data/ :
  python preparer_igdb.py          -> jeux.csv.gz (une minute environ)
Puis traduire_resumes.py pour les résumés en français (python maj_igdb.py fait tout).
"""
import os
import re
import time
from datetime import datetime, timezone
import pandas as pd
import requests

CIBLE = 1000
FICHIER = "jeux.csv.gz"
URL = "https://api.igdb.com/v4"
IMAGE = "https://images.igdb.com/igdb/image/upload/t_cover_big_2x/{}.jpg"   # jaquette 528 x 748
PAUSE = 0.3                 # IGDB accepte 4 requêtes par seconde

# Types de jeux gardés (endpoint game_types d'IGDB) ; les autres sont des morceaux ou des versions d'un jeu
TYPES_GARDES = {"main game", "standalone expansion", "remake", "remaster"}

# Genres, thèmes et modes IGDB -> genres de Qulture (noms français, traduits par src/i18n)
GENRES = {
    "Fighting": "Combat", "Shooter": "Tir", "Music": "Musique", "Platform": "Plateforme", "Puzzle": "Réflexion",
    "Racing": "Course", "Real Time Strategy (RTS)": "Stratégie", "Role-playing (RPG)": "RPG",
    "Simulator": "Simulation", "Sport": "Sport", "Strategy": "Stratégie", "Turn-based strategy (TBS)": "Stratégie",
    "Tactical": "Stratégie", "MOBA": "Stratégie", "Hack and slash/Beat 'em up": "Action", "Arcade": "Action",
    "Adventure": "Aventure", "Point-and-click": "Aventure", "Visual Novel": "Aventure",
    "Quiz/Trivia": "Réflexion", "Card & Board Game": "Réflexion",
}
THEMES = {
    "Action": "Action", "Horror": "Horreur", "Fantasy": "Fantastique", "Science fiction": "Science-fiction",
    "Comedy": "Comédie", "Historical": "Histoire", "Warfare": "Guerre", "Mystery": "Mystère",
    "Thriller": "Thriller", "Romance": "Romance",
}
MODES = {"Massively Multiplayer Online (MMO)": "Massivement multijoueur"}

# Plateformes IGDB -> familles de consoles du filtre de Qulture (clés : voir PLATEFORMES dans scripts/build-data.ts)
FAMILLES = {"PlayStation": "playstation", "Xbox": "xbox", "Nintendo": "nintendo", "Sega": "retro"}
PLATEFORMES_PC = {"PC (Microsoft Windows)", "Mac", "Linux", "DOS", "PC DOS", "Windows Mobile"}
PLATEFORMES_MOBILE = {"iOS", "Android"}


def familles(plateformes):
    """Familles de consoles d'un jeu (dans un ordre fixe, sans doublon)."""
    trouvees = set()
    for p in plateformes or []:
        nom = p.get("name", "")
        famille = (p.get("platform_family") or {}).get("name", "")
        if famille in FAMILLES:
            trouvees.add(FAMILLES[famille])
        elif nom in PLATEFORMES_PC:
            trouvees.add("pc")
        elif nom in PLATEFORMES_MOBILE:
            trouvees.add("mobile")
        elif nom:
            trouvees.add("retro")   # Atari, arcade, NEC, SNK, 3DO... et toutes les autres
    return [f for f in ["pc", "playstation", "xbox", "nintendo", "mobile", "retro"] if f in trouvees]
THEME_EXCLU = "Erotic"

CHAMPS = ("name,first_release_date,total_rating,total_rating_count,summary,cover.image_id,"
          "genres.name,themes.name,game_modes.name,involved_companies.company.name,involved_companies.developer,"
          "alternative_names.name,alternative_names.comment,game_localizations.name,"
          "platforms.name,platforms.platform_family.name,url")


def cles():
    client_id = os.environ.get("IGDB_CLIENT_ID", "").strip()
    secret = os.environ.get("IGDB_CLIENT_SECRET", "").strip()
    if not (client_id and secret) and os.path.exists("cle_igdb.txt"):
        with open("cle_igdb.txt", encoding="utf-8-sig") as f:
            lignes = [l.strip() for l in f if l.strip()]
        if len(lignes) >= 2:
            client_id, secret = lignes[0], lignes[1]
    if not (client_id and secret):
        raise SystemExit("Pas de clés IGDB : mets le Client ID (ligne 1) et le Client Secret (ligne 2) "
                         "de ton application Twitch dans data/cle_igdb.txt")
    return client_id, secret


class Igdb:
    def __init__(self, client_id, secret):
        r = requests.post("https://id.twitch.tv/oauth2/token", timeout=30, params={
            "client_id": client_id, "client_secret": secret, "grant_type": "client_credentials"})
        if r.status_code != 200:
            raise SystemExit(f"Twitch refuse les clés ({r.status_code}) : vérifie le Client ID et le Client Secret "
                             "dans data/cle_igdb.txt")
        self.session = requests.Session()
        self.session.headers.update({"Client-ID": client_id, "Authorization": "Bearer " + r.json()["access_token"]})

    def requete(self, endpoint, corps):
        """Requête qui réessaie si IGDB demande d'attendre (429), a un souci passager, ou si la connexion coupe."""
        for essai in range(8):
            try:
                r = self.session.post(f"{URL}/{endpoint}", data=corps.encode("utf-8"), timeout=60)
            except (requests.exceptions.ConnectionError, requests.exceptions.Timeout):
                time.sleep(5 * 2 ** min(essai, 4))
                continue
            if r.status_code == 429 or r.status_code >= 500:
                time.sleep(2 + 3 * essai)
                continue
            if r.status_code != 200:
                raise SystemExit(f"IGDB a refusé la requête {endpoint} ({r.status_code}) : {r.text[:300]}")
            time.sleep(PAUSE)
            return r.json()
        raise SystemExit("IGDB ne répond pas, réessaie plus tard")


def ecriture_latine(texte):
    return all(ord(c) < 0x250 or c in "’‘“”–—…·" for c in texte)


def types_gardes(igdb):
    types = igdb.requete("game_types", "fields type; limit 50;")
    ids = [t["id"] for t in types if t.get("type", "").strip().lower() in TYPES_GARDES]
    if not ids:
        raise SystemExit(f"Types de jeux IGDB inattendus : {[t.get('type') for t in types]}")
    return ids


POPULARITE_JOUE = 4   # PopScore d'IGDB : ajouts aux listes « Played » des joueurs


def classement_joue(igdb, types):
    """Les CIBLE jeux gardés les plus « joués » (listes Played d'IGDB), du plus au moins joué, avec leur score.
    Les PopScore comptent aussi les DLC, éditions, portages... : on en lit bien plus que CIBLE, puis on ne garde
    que les jeux complets (mêmes règles que le classement par notes)."""
    scores = {}
    for offset in range(0, 6000, 500):
        page = igdb.requete("popularity_primitives", f"fields game_id,value; where popularity_type = {POPULARITE_JOUE}; "
                                                     f"sort value desc; limit 500; offset {offset};")
        for p in page:
            scores.setdefault(p["game_id"], p["value"])
        if len(page) < 500:
            break
    ordre = sorted(scores, key=lambda i: -scores[i])
    print(f"IGDB : {len(ordre)} jeux classés par « Played »", flush=True)
    filtre = (f"version_parent = null & cover != null & first_release_date != null"
              f" & game_type = ({','.join(map(str, types))})")
    jeux = []
    for debut in range(0, len(ordre), 500):
        ids = ordre[debut:debut + 500]
        page = igdb.requete("games", f"fields {CHAMPS}; where id = ({','.join(map(str, ids))}) & {filtre}; limit 500;")
        par_id = {j["id"]: j for j in page if THEME_EXCLU not in {t.get("name") for t in j.get("themes") or []}}
        for i in ids:
            if i in par_id:
                par_id[i]["popularite"] = scores[i]
                jeux.append(par_id[i])
        print(f"IGDB : {min(len(jeux), CIBLE)} / {CIBLE} jeux", flush=True)
        if len(jeux) >= CIBLE:
            break
    return jeux[:CIBLE]


def classement(igdb):
    """Les CIBLE jeux gardés les plus joués ; à défaut, ceux qui ont le plus de notes (on en lit un peu plus pour
    compenser ceux écartés ici)."""
    types = types_gardes(igdb)
    joues = classement_joue(igdb, types)
    if len(joues) >= CIBLE // 2:
        return joues
    print("Classement « Played » indisponible : classement par nombre de notes", flush=True)
    filtre = (f"where total_rating_count != null & version_parent = null & cover != null & first_release_date != null"
              f" & game_type = ({','.join(map(str, types))});")
    jeux = []
    for offset in range(0, CIBLE + 500, 500):
        page = igdb.requete("games", f"fields {CHAMPS}; {filtre} sort total_rating_count desc; "
                                     f"limit 500; offset {offset};")
        jeux += [j for j in page if THEME_EXCLU not in {t.get("name") for t in j.get("themes") or []}]
        print(f"IGDB : {min(len(jeux), CIBLE)} / {CIBLE} jeux", flush=True)
        if len(jeux) >= CIBLE:
            break
    return jeux[:CIBLE]


# Noms alternatifs qu'aucun joueur ne taperait : fichiers du jeu ("hl2.exe"), chemins, noms de travail ou de code
COMMENTAIRES_EXCLUS = ("executable", "exe name", "working title", "code name", "codename", "internal", "development",
                       "dev title", "project name", "launcher", "steam app")
def nom_utile(alt):
    nom = (alt.get("name") or "").strip()
    commentaire = (alt.get("comment") or "").lower()
    if not nom or re.search(r"\.(exe|app|bin|bat|sh)$|[\\/]", nom, re.I):
        return False
    return not any(c in commentaire for c in COMMENTAIRES_EXCLUS)


def preparer(jeux):
    lignes = []
    for j in jeux:
        titre = j["name"].strip()
        # Autres titres : noms alternatifs (titre français, abréviation...) et noms régionaux
        noms = [a.get("name", "") for a in j.get("alternative_names") or [] if nom_utile(a)]
        noms += [l.get("name", "") for l in j.get("game_localizations") or []]
        autres = [n.strip().replace("|", "/") for n in dict.fromkeys(noms)
                  if n and n.strip() and n.strip() != titre and ecriture_latine(n)]
        developpeurs = [c["company"]["name"] for c in j.get("involved_companies") or []
                        if c.get("developer") and c.get("company")]
        genres = [GENRES[g["name"]] for g in j.get("genres") or [] if g.get("name") in GENRES]
        genres += [THEMES[t["name"]] for t in j.get("themes") or [] if t.get("name") in THEMES]
        genres += [MODES[m["name"]] for m in j.get("game_modes") or [] if m.get("name") in MODES]
        lignes.append({
            "source": "igdb",
            "source_id": j["id"],
            "categorie": "jeu",
            "titre": titre,
            "titre_alt": "|".join(autres),
            "annee": datetime.fromtimestamp(j["first_release_date"], timezone.utc).year,
            "resume": "",                                      # rempli par traduire_resumes.py
            "createurs": ", ".join(list(dict.fromkeys(developpeurs))[:3]),
            "image": IMAGE.format(j["cover"]["image_id"]),
            "popularite": j.get("popularite", j.get("total_rating_count") or 0),   # score « Played » (ou nombre de notes)
            "note": round(j["total_rating"]) if j.get("total_rating") else "",
            "genres": "|".join(dict.fromkeys(genres)),
            "plateformes": "|".join(familles(j.get("platforms"))),
            "page": j.get("url", ""),                          # page du jeu sur IGDB
            "resume_en": " ".join((j.get("summary") or "").split()),
        })
    return pd.DataFrame(lignes)


if __name__ == "__main__":
    os.chdir(os.path.dirname(os.path.abspath(__file__)))
    igdb = Igdb(*cles())
    resultat = preparer(classement(igdb))
    resultat.to_csv(FICHIER, index=False, compression="gzip")
    print(f"{len(resultat)} jeux écrits dans {FICHIER} ; {(resultat['resume'] == '').sum()} résumés à traduire")
