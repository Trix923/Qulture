"""
Prépare les animés de Qulture à partir de l'API d'AniList (gratuite, sans clé ni compte) :
https://anilist.gitbook.io/anilist-apiv2-docs

Écrit data/animes.csv.gz, au même format que films.csv.gz et jeux.csv.gz.
Étape suivante : traduire_resumes.py traduit les résumés en français.

Utilisation (Python 3 + pandas + requests) :
  python preparer_animes.py
"""
import re
import time
import pandas as pd
import requests

POPULARITE_MIN = 30000   # nombre d'utilisateurs AniList qui suivent l'animé
URL = "https://graphql.anilist.co"

# GraphQL : on demande exactement les champs voulus, 50 animés par page, du plus au moins populaire
REQUETE = """
query ($page: Int) {
  Page(page: $page, perPage: 50) {
    pageInfo { hasNextPage }
    media(type: ANIME, sort: POPULARITY_DESC, isAdult: false) {
      id
      format
      title { romaji english }
      synonyms
      popularity
      averageScore
      genres
      description(asHtml: false)
      startDate { year }
      coverImage { extraLarge }
      studios(isMain: true) { nodes { name } }
      relations { edges { relationType node { id popularity } } }
    }
  }
}
"""

GENRES = {
    "Action": "Action", "Adventure": "Aventure", "Comedy": "Comédie", "Drama": "Drame",
    "Fantasy": "Fantastique", "Horror": "Horreur", "Mahou Shoujo": "Magical girl", "Mecha": "Mecha",
    "Music": "Musique", "Mystery": "Mystère", "Psychological": "Psychologique", "Romance": "Romance",
    "Sci-Fi": "Science-fiction", "Slice of Life": "Tranche de vie", "Sports": "Sport",
    "Supernatural": "Surnaturel", "Thriller": "Thriller",
}
GENRES_EXCLUS = {"Ecchi", "Hentai"}
FORMATS = {"TV", "MOVIE", "ONA", "TV_SHORT"}
FORMATS_SERIE = {"TV", "ONA", "TV_SHORT"}
# Liens AniList qui relient les morceaux d'une même série : saisons, suites, films et épisodes spéciaux
# rattachés, résumés, et versions alternatives (remakes : Fullmetal Alchemist et Brotherhood, Hunter x
# Hunter 1999 et 2011…). On ne suit pas SPIN_OFF (série dérivée avec ses propres personnages).
LIENS_SERIE = {"PREQUEL", "SEQUEL", "PARENT", "SIDE_STORY", "SUMMARY", "ALTERNATIVE"}
# Le lien OTHER relie aussi bien "Code Geass" à "Code Geass: Akito the Exiled" que "Your Name." à
# "Weathering With You" (même réalisateur). On ne le suit que si les deux titres se ressemblent.
# Enfin, quelques séries qu'AniList ne relie pas entre elles dans notre sélection :
REGROUPEMENTS_MANUELS = [
    ("YuruYuri", "YuruYuri Season 3"),
    ("Free! -Iwatobi Swim Club-", "Free! -Dive to the Future-"),
    ("ARIA The ANIMATION", "ARIA The ORIGINATION"),
    ("Danganronpa: The Animation", "Danganronpa 3: The End of Hope’s Peak High School - Future Arc"),
    ("Pokémon", "Pokémon the Series: XY"),
    ("Macross", "Macross Frontier"),
]


def ecriture_latine(texte):
    """True si le texte n'utilise que l'alphabet latin (on écarte les titres en hébreu, chinois...)."""
    return all(ord(c) < 0x250 or c in "’‘“”–—…" for c in texte)


def nettoyer_resume(texte):
    texte = re.sub(r"<[^>]+>", " ", texte or "")                    # balises HTML
    texte = re.sub(r"\((Source|source)[^)]*\)", " ", texte)           # "(Source: Crunchyroll)"
    texte = re.split(r"\n\s*(Note|Notes|\[Note)", texte)[0]           # notes en fin de résumé
    texte = re.sub(r"\s+", " ", texte).strip()
    if len(texte) > 700:                                              # on coupe après une phrase
        coupe = texte[:700].rfind(". ")
        texte = texte[:coupe + 1] if coupe > 200 else texte[:700] + "…"
    return texte


def recuperer():
    animes, page = [], 1
    while True:
        rep = requests.post(URL, json={"query": REQUETE, "variables": {"page": page}}, timeout=30)
        if rep.status_code == 429:                                    # trop de requêtes : on attend
            time.sleep(int(rep.headers.get("Retry-After", 60)) + 1)
            continue
        rep.raise_for_status()
        donnees = rep.json()["data"]["Page"]
        animes += donnees["media"]
        print("page", page, "popularité", donnees["media"][-1]["popularity"])
        if not donnees["pageInfo"]["hasNextPage"] or donnees["media"][-1]["popularity"] < POPULARITE_MIN:
            return animes
        page += 1
        time.sleep(2.1)                                               # limite : 30 requêtes par minute


def mots(titre):
    """Mots d'un titre, en minuscules, sans "the" au début."""
    m = re.findall(r"[a-z0-9]+", titre.lower())
    return m[1:] if m and m[0] == "the" else m


def meme_nom(a, b):
    """True si deux titres se ressemblent assez pour être la même série : même premier mot (4 lettres ou
    plus) ou l'un contenu dans l'autre ("Slam Dunk" / "The First Slam Dunk"), mais pas "Persona 3" et
    "Persona 4" (numéros différents)."""
    x, y = mots(a), mots(b)
    if not x or not y:
        return False
    if len(x) > 1 and len(y) > 1 and x[1].isdigit() and y[1].isdigit() and x[1] != y[1]:
        return False
    court, long_ = (x, y) if len(x) <= len(y) else (y, x)
    contenu = any(long_[i:i + len(court)] == court for i in range(len(long_) - len(court) + 1))
    return (x[0] == y[0] and len(x[0]) >= 4) or (contenu and max(map(len, court)) >= 4)


def series(animes):
    """Regroupe les animés reliés (saisons, suites, films d'une même série) : union-find sur les liens."""
    parent = {}
    par_id = {a["id"]: a for a in animes}

    def racine(x):
        parent.setdefault(x, x)
        while parent[x] != x:
            parent[x] = parent[parent[x]]
            x = parent[x]
        return x

    for a in animes:
        for e in a["relations"]["edges"]:
            autre = par_id.get(e["node"]["id"])
            if e["relationType"] in LIENS_SERIE or (
                    e["relationType"] == "OTHER" and autre and meme_nom(titre_de(a), titre_de(autre))):
                parent[racine(a["id"])] = racine(e["node"]["id"])
    par_titre = {titre_de(a): a["id"] for a in animes}
    for t1, t2 in REGROUPEMENTS_MANUELS:
        if t1 in par_titre and t2 in par_titre:
            parent[racine(par_titre[t1])] = racine(par_titre[t2])
    groupes = {}
    for a in animes:
        groupes.setdefault(racine(a["id"]), []).append(a)
    return groupes.values()


def titre_de(a):
    titre = a["title"]["english"] or a["title"]["romaji"]
    return re.sub(r"\s*\(TV\)$", "", titre)


def noms_de(a):
    return [t for t in [a["title"]["romaji"], a["title"]["english"]] + a["synonyms"] if t and ecriture_latine(t)]


def est_gardable(a):
    return (a["popularity"] >= POPULARITE_MIN and a["format"] in FORMATS
            and not set(a["genres"]) & GENRES_EXCLUS
            and a["coverImage"]["extraLarge"] and a["startDate"]["year"])


def preparer(animes):
    """Une seule ligne par série : son entrée principale (la plus populaire, de préférence une série TV
    sans "Season 2" dans le titre), avec comme titres acceptés les titres de toutes ses saisons et suites."""
    lignes = []
    for groupe in series(animes):
        candidats = [a for a in groupe if est_gardable(a)]
        plus_connu = max(groupe, key=lambda c: c["popularity"])
        if not candidats or set(plus_connu["genres"]) & GENRES_EXCLUS:
            continue   # série écartée si son entrée principale l'est (sinon on garderait une saison 5 seule)
        saison = re.compile(r"\b(season|part \d|\d+(st|nd|rd|th) season)\b", re.I)
        a = min(candidats, key=lambda c: (c["format"] not in FORMATS_SERIE, bool(saison.search(titre_de(c))),
                                          -c["popularity"]))
        titre = re.sub(r" Season 1$", "", titre_de(a))
        # Toutes les autres façons de l'appeler, séparées par "|" : ses titres et synonymes, puis ceux
        # des autres morceaux de la série (du plus au moins populaire)
        autres = noms_de(a)
        # Titre principal (avant ":"), ex. "Demon Slayer" pour "Demon Slayer: Kimetsu no Yaiba"
        principal = re.split(r":| - | – ", titre)[0].strip()
        if principal != titre and len(principal.split()) >= 2:
            autres.insert(0, principal)
        membres = sorted(groupe, key=lambda c: -c["popularity"])
        for m in membres:
            if m is not a:
                autres += [titre_de(m)] + noms_de(m)
        autres = [t for t in dict.fromkeys(autres) if t != titre]
        lignes.append({
            "source": "anilist",
            "source_id": a["id"],
            "categorie": "anime",
            "titre": titre,
            "titre_alt": "|".join(autres),
            "annee": a["startDate"]["year"],
            "resume": nettoyer_resume(a["description"]),
            "createurs": ", ".join(s["name"] for s in a["studios"]["nodes"]),
            "image": a["coverImage"]["extraLarge"],
            "popularite": a["popularity"],
            "note": a["averageScore"] or "",
            "genres": "|".join(GENRES[g] for g in a["genres"] if g in GENRES),
            "membres": "|".join(str(m["id"]) for m in membres),   # pour ajouter_alias.py
        })
    return pd.DataFrame(lignes)


if __name__ == "__main__":
    animes = preparer(recuperer())
    animes.to_csv("animes.csv.gz", index=False)
    print(len(animes), "animés")
