"""
Prépare les films et les séries de Qulture à partir de l'API de TMDB (The Movie Database) :
https://developer.themoviedb.org/reference/intro/getting-started

  - classement : nombre de votes sur TMDB (les œuvres les plus connues de tous les temps) ;
  - sans les œuvres en langue française, ni l'animation japonaise (déjà dans la catégorie Animés) ;
  - séries : fiction seulement (sans télé-réalité, talk-shows, informations, émissions pour enfants,
    documentaires) ;
  - affiche, titres (anglais, français, original, autres titres connus), résumés anglais et français,
    réalisateurs ou créateurs, genres.

Il faut une clé TMDB (gratuite, usage non commercial) : themoviedb.org > Paramètres > API. Le "jeton
d'accès en lecture" (il commence par eyJ) va dans data/cle_tmdb.txt (ignoré par Git), ou dans la variable
d'environnement TMDB_TOKEN. La "clé API" courte (32 caractères) marche aussi.

Utilisation (Python 3 + requests), depuis le dossier data/ :
  python preparer_tmdb.py films      -> films.csv.gz
  python preparer_tmdb.py series     -> series.csv.gz
Les fiches détaillées (une requête par œuvre) sont gardées dans data/tmp/ : si on coupe, relancer reprend.
Les résumés sans traduction française officielle sont ensuite traduits par traduire_resumes.py.
"""
import json
import os
import sys
import time
import pandas as pd
import requests

CIBLE = 1000
URL = "https://api.themoviedb.org/3"
IMAGE = "https://image.tmdb.org/t/p/w780"
PAUSE = 0.05                 # TMDB accepte une quarantaine de requêtes par seconde : on reste très en dessous
PAYS_TITRES = {"US", "GB", "FR", "CA", "AU", "BE"}   # pays dont on garde les titres alternatifs

# Genres TMDB -> genres de Qulture (noms français, traduits par src/i18n)
GENRES = {
    28: ["Action"], 12: ["Aventure"], 16: ["Animation"], 35: ["Comédie"], 80: ["Policier"],
    99: ["Documentaire"], 18: ["Drame"], 10751: ["Familial"], 14: ["Fantastique"], 36: ["Histoire"],
    27: ["Horreur"], 10402: ["Musique"], 9648: ["Mystère"], 10749: ["Romance"], 878: ["Science-fiction"],
    10770: ["Téléfilm"], 53: ["Thriller"], 10752: ["Guerre"], 37: ["Western"],
    # Genres propres aux séries
    10759: ["Action", "Aventure"], 10765: ["Science-fiction", "Fantastique"], 10766: ["Drame"], 10768: ["Guerre"],
}
SERIES_EXCLUES = {10762, 10763, 10764, 10767, 99}    # enfants, informations, télé-réalité, talk-show, documentaire
ANIMATION = 16

TYPES = {
    "films": {"chemin": "movie", "categorie": "film", "fichier": "films.csv.gz",
              "titre": "title", "titre_original": "original_title", "date": "release_date"},
    "series": {"chemin": "tv", "categorie": "serie", "fichier": "series.csv.gz",
               "titre": "name", "titre_original": "original_name", "date": "first_air_date"},
}


def cle_tmdb():
    cle = os.environ.get("TMDB_TOKEN", "").strip()
    if not cle and os.path.exists("cle_tmdb.txt"):
        with open("cle_tmdb.txt", encoding="utf-8-sig") as f:   # utf-8-sig : accepte un fichier du Bloc-notes
            cle = f.read().strip()
    if not cle:
        raise SystemExit("Pas de clé TMDB : mets le jeton d'accès en lecture dans data/cle_tmdb.txt")
    return cle


class Tmdb:
    def __init__(self, cle):
        self.session = requests.Session()
        if len(cle) > 40:                                   # jeton d'accès (v4)
            self.session.headers["Authorization"] = "Bearer " + cle
            self.params = {}
        else:                                               # clé API courte (v3)
            self.params = {"api_key": cle}

    def get(self, chemin, **params):
        """Requête qui réessaie si TMDB demande d'attendre (429), a un souci passager, ou si la connexion coupe."""
        for essai in range(8):
            try:
                r = self.session.get(URL + chemin, params={**self.params, **params}, timeout=30)
            except (requests.exceptions.ConnectionError, requests.exceptions.Timeout):
                time.sleep(5 * 2 ** min(essai, 4))
                continue
            if r.status_code == 429:
                time.sleep(int(r.headers.get("Retry-After", 5)) + 1)
                continue
            if r.status_code == 401:
                raise SystemExit("TMDB refuse la clé : vérifie data/cle_tmdb.txt (jeton d'accès en lecture)")
            if r.status_code == 404:
                return None
            if r.status_code >= 500:
                time.sleep(10)
                continue
            r.raise_for_status()
            time.sleep(PAUSE)
            return r.json()
        raise SystemExit(f"TMDB ne répond pas ({chemin}), réessaie plus tard")


def ecriture_latine(texte):
    return all(ord(c) < 0x250 or c in "’‘“”–—…·" for c in texte)


def a_garder(oeuvre, type_):
    """Ni en français, ni animation japonaise ; pour les séries, fiction seulement ; une affiche."""
    genres = set(oeuvre.get("genre_ids") or [])
    japonais = oeuvre.get("original_language") == "ja" or "JP" in (oeuvre.get("origin_country") or [])
    if oeuvre.get("original_language") == "fr" or not oeuvre.get("poster_path"):
        return False
    if ANIMATION in genres and japonais:
        return False
    if type_ == "series" and genres & SERIES_EXCLUES:
        return False
    return bool(oeuvre.get(TYPES[type_]["date"]))


def classement(tmdb, type_):
    """Les CIBLE œuvres gardées les plus votées (titres et résumés en anglais)."""
    gardees, page = [], 1
    while len(gardees) < CIBLE and page <= 500:
        donnees = tmdb.get(f"/discover/{TYPES[type_]['chemin']}", sort_by="vote_count.desc", include_adult="false",
                           language="en-US", page=page)
        gardees += [o for o in donnees["results"] if a_garder(o, type_)]
        print(f"Classement : page {page}, {min(len(gardees), CIBLE)} / {CIBLE}", flush=True)
        page += 1
    return gardees[:CIBLE]


def fiches(tmdb, type_, oeuvres):
    """Fiche détaillée de chaque œuvre, en français, avec ses autres titres et ses créateurs.
    Gardées au fur et à mesure dans data/tmp/ : relancer reprend où on en était."""
    os.makedirs("tmp", exist_ok=True)
    cache = os.path.join("tmp", f"tmdb_{type_}.json")
    resultat = {}
    if os.path.exists(cache):
        with open(cache, encoding="utf-8") as f:
            resultat = {int(k): v for k, v in json.load(f).items()}
    a_faire = [o["id"] for o in oeuvres if o["id"] not in resultat]
    ajouts = "alternative_titles,credits" if type_ == "films" else "alternative_titles"

    def sauver():
        with open(cache, "w", encoding="utf-8") as f:
            json.dump(resultat, f)

    try:
        for n, id_tmdb in enumerate(a_faire, 1):
            fiche = tmdb.get(f"/{TYPES[type_]['chemin']}/{id_tmdb}", language="fr-FR", append_to_response=ajouts)
            if fiche:
                # On ne garde que l'utile (le fichier de reprise reste petit)
                resultat[id_tmdb] = {
                    "titre_fr": fiche.get(TYPES[type_]["titre"]) or "",
                    "resume_fr": fiche.get("overview") or "",
                    "alternatifs": [t.get("title") or t.get("name") or "" for t in
                                    (fiche.get("alternative_titles") or {}).get("titles"
                                    if type_ == "films" else "results", [])
                                    if t.get("iso_3166_1") in PAYS_TITRES],
                    "createurs": [p["name"] for p in (fiche.get("credits") or {}).get("crew", []) if p.get("job") == "Director"]
                    if type_ == "films" else [p["name"] for p in fiche.get("created_by") or []],
                }
            if n % 50 == 0 or n == len(a_faire):
                print(f"Fiches : {n} / {len(a_faire)}", flush=True)
                sauver()
    finally:
        sauver()
    return resultat


def preparer(type_, oeuvres, details):
    t = TYPES[type_]
    lignes = []
    for o in oeuvres:
        d = details.get(o["id"])
        if not d:
            continue
        titre = o[t["titre"]].strip()
        noms = [d["titre_fr"], o[t["titre_original"]]] + d["alternatifs"]
        autres = [n.strip().replace("|", "/") for n in dict.fromkeys(noms)
                  if n and n.strip() and n.strip() != titre and ecriture_latine(n)]
        genres = [g for i in o.get("genre_ids") or [] for g in GENRES.get(i, [])]
        lignes.append({
            "source": "tmdb",
            "source_id": o["id"],
            "categorie": t["categorie"],
            "titre": titre,
            "titre_alt": "|".join(autres),
            "annee": int(o[t["date"]][:4]),
            "resume": d["resume_fr"],                     # vide si TMDB n'a pas de résumé français : à traduire
            "createurs": ", ".join(d["createurs"][:3]),
            "image": IMAGE + o["poster_path"],
            "popularite": o.get("vote_count", 0),         # nombre de votes sur TMDB
            "note": round(o["vote_average"] * 10) if o.get("vote_average") else "",
            "genres": "|".join(dict.fromkeys(genres)),
            "resume_en": (o.get("overview") or "").strip(),
        })
    return pd.DataFrame(lignes)


if __name__ == "__main__":
    if len(sys.argv) != 2 or sys.argv[1] not in TYPES:
        raise SystemExit("Utilisation : python preparer_tmdb.py films   (ou series)")
    type_ = sys.argv[1]
    tmdb = Tmdb(cle_tmdb())
    oeuvres = classement(tmdb, type_)
    details = fiches(tmdb, type_, oeuvres)
    resultat = preparer(type_, oeuvres, details)
    resultat.to_csv(TYPES[type_]["fichier"], index=False, compression="gzip")
    a_traduire = (resultat["resume"] == "").sum()
    print(f"{len(resultat)} {type_} écrits dans {TYPES[type_]['fichier']} ; {a_traduire} résumés à traduire")
