"""
Prépare les animés de Qulture à partir de MyAnimeList (classement, affiches, titres, résumés).

Sources :
  - API officielle de MyAnimeList : https://myanimelist.net/apiconfig/references/api/v2
    classement par popularité (nombre de membres qui ont l'animé dans leur liste), affiche officielle,
    titres, résumé, genres, studios. Il faut un "Client ID" (gratuit) : https://myanimelist.net/apiconfig
    > Create ID. Il ne doit PAS être dans le dépôt Git : variable d'environnement MAL_CLIENT_ID, ou
    fichier data/cle_mal.txt (ignoré par Git).
  - API d'AniList (sans clé) : seulement les liens entre les saisons, suites et films d'une même série,
    pour n'en faire qu'une œuvre, et l'identifiant AniList (utilisé par ajouter_alias.py).

Une œuvre = une série entière : "Attack on Titan" regroupe toutes ses saisons, et tous leurs titres sont
acceptés comme réponse. On garde les CIBLE séries les plus populaires.

Les résumés sont ceux de MyAnimeList, en anglais (colonne resume_en) ; traduire_resumes.py remplit la
colonne resume en français. Tant qu'un résumé n'est pas traduit, le site affiche l'anglais.

Utilisation (Python 3 + pandas + requests), depuis le dossier data/ :
  python preparer_animes.py            (environ 5 minutes)
  python traduire_resumes.py <dossier du modèle> animes.csv.gz   (résumés pas encore traduits)
  python ajouter_alias.py              (surnoms des fans et de Wikidata)
Puis npm run dev pour voir le résultat.
"""
import os
import re
import time
import pandas as pd
import requests

CIBLE = 1000            # nombre de séries gardées
A_RECUPERER = 3000      # entrées MAL lues (une série a souvent plusieurs entrées : saisons, films...)
FICHIER = "animes.csv.gz"
URL_MAL = "https://api.myanimelist.net/v2/anime/ranking"
CHAMPS_MAL = "alternative_titles,start_date,synopsis,mean,num_list_users,media_type,genres,studios,nsfw,rating"
URL_ANILIST = "https://graphql.anilist.co"

# Genres et thèmes MyAnimeList -> genres de Qulture (mêmes noms que pour les films et les jeux)
GENRES = {
    "Action": "Action", "Adventure": "Aventure", "Comedy": "Comédie", "Drama": "Drame",
    "Fantasy": "Fantastique", "Horror": "Horreur", "Mahou Shoujo": "Magical girl", "Mecha": "Mecha",
    "Music": "Musique", "Mystery": "Mystère", "Psychological": "Psychologique", "Romance": "Romance",
    "Sci-Fi": "Science-fiction", "Slice of Life": "Tranche de vie", "Sports": "Sport",
    "Supernatural": "Surnaturel", "Suspense": "Thriller",
}
GENRES_EXCLUS = {"Ecchi", "Erotica", "Hentai"}
FORMATS = {"tv", "movie", "ona"}
FORMATS_SERIE = {"tv", "ona"}
# Liens AniList qui relient les morceaux d'une même série : saisons, suites, films et épisodes spéciaux
# rattachés, résumés, et versions alternatives (remakes : Fullmetal Alchemist et Brotherhood, Hunter x
# Hunter 1999 et 2011…). On ne suit pas SPIN_OFF (série dérivée avec ses propres personnages).
LIENS_SERIE = {"PREQUEL", "SEQUEL", "PARENT", "SIDE_STORY", "SUMMARY", "ALTERNATIVE"}
# Le lien OTHER relie aussi bien "Code Geass" à "Code Geass: Akito the Exiled" que "Your Name." à
# "Weathering With You" (même réalisateur). On ne le suit que si les deux titres se ressemblent.
# Enfin, quelques séries que les liens ne relient pas entre elles dans notre sélection :
REGROUPEMENTS_MANUELS = [
    ("YuruYuri", "YuruYuri Season 3"),
    ("Free! -Iwatobi Swim Club-", "Free! -Dive to the Future-"),
    ("ARIA The ANIMATION", "ARIA The ORIGINATION"),
    ("Danganronpa: The Animation", "Danganronpa 3: The End of Hope's Peak High School - Future Arc"),
    ("Pokémon", "Pokémon the Series: XY"),
    ("Macross", "Macross Frontier"),
]


def cle_mal():
    cle = os.environ.get("MAL_CLIENT_ID", "").strip()
    if not cle and os.path.exists("cle_mal.txt"):
        with open("cle_mal.txt", encoding="utf-8") as f:
            cle = f.read().strip()
    if not cle:
        raise SystemExit("Pas de Client ID MyAnimeList : variable MAL_CLIENT_ID ou fichier data/cle_mal.txt")
    return cle


def requete(methode, url, **options):
    """Requête HTTP qui réessaie si le site demande d'attendre (429) ou a un souci passager (5xx)."""
    for essai in range(6):
        r = requests.request(methode, url, timeout=60, **options)
        if r.status_code == 429:
            time.sleep(int(r.headers.get("Retry-After", 30)) + 1)
            continue
        if r.status_code >= 500:
            time.sleep(10)
            continue
        r.raise_for_status()
        return r.json()
    raise SystemExit(f"{url} ne répond pas, réessaie plus tard")


# ---------- MyAnimeList : classement par popularité ----------

def classement_mal(cle):
    animes = []
    for offset in range(0, A_RECUPERER, 500):
        donnees = requete("GET", URL_MAL, headers={"X-MAL-CLIENT-ID": cle}, params={
            "ranking_type": "bypopularity", "limit": 500, "offset": offset, "fields": CHAMPS_MAL})
        animes += [d["node"] for d in donnees["data"]]
        print(f"MyAnimeList : {len(animes)} entrées")
        time.sleep(1)
    return animes


# ---------- AniList : liens entre les entrées d'une même série ----------

def liens_anilist(ids_mal):
    """Pour chaque identifiant MAL : son identifiant AniList et ses liens [(type, identifiant MAL lié)]."""
    texte = """query ($ids: [Int]) { Page(perPage: 50) { media(idMal_in: $ids, type: ANIME) {
               id idMal relations { edges { relationType node { idMal } } } } } }"""
    resultat = {}
    for debut in range(0, len(ids_mal), 50):
        paquet = ids_mal[debut:debut + 50]
        donnees = requete("POST", URL_ANILIST, json={"query": texte, "variables": {"ids": paquet}})
        for m in donnees["data"]["Page"]["media"]:
            if m["idMal"]:
                liens = [(e["relationType"], e["node"]["idMal"]) for e in m["relations"]["edges"] if e["node"]["idMal"]]
                resultat[m["idMal"]] = {"anilist": m["id"], "liens": liens}
        print(f"AniList : {min(debut + 50, len(ids_mal))} / {len(ids_mal)}")
        time.sleep(2.1)                                       # limite : 30 requêtes par minute
    return resultat


# ---------- Titres et regroupement en séries ----------

def ecriture_latine(texte):
    """True si le texte n'utilise que l'alphabet latin (on écarte les titres en japonais, chinois...)."""
    return all(ord(c) < 0x250 or c in "’‘“”–—…" for c in texte)


def titre_de(a):
    """Titre affiché : le titre anglais s'il existe, sinon le titre MAL (en japonais en lettres latines)."""
    titre = (a.get("alternative_titles") or {}).get("en") or a["title"]
    return re.sub(r"\s*\(TV\)$", "", titre).strip()


def noms_de(a):
    alt = a.get("alternative_titles") or {}
    noms = [a["title"], alt.get("en")] + (alt.get("synonyms") or [])
    return [n.strip() for n in noms if n and n.strip() and ecriture_latine(n)]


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


def series(animes, liens):
    """Regroupe les entrées reliées (saisons, suites, films d'une même série) : union-find sur les liens."""
    parent = {}
    par_id = {a["id"]: a for a in animes}

    def racine(x):
        parent.setdefault(x, x)
        while parent[x] != x:
            parent[x] = parent[parent[x]]
            x = parent[x]
        return x

    for a in animes:
        for type_lien, autre_id in liens.get(a["id"], {}).get("liens", []):
            autre = par_id.get(autre_id)
            if autre is None:
                continue   # entrée hors de notre sélection
            if type_lien in LIENS_SERIE or (type_lien == "OTHER" and meme_nom(titre_de(a), titre_de(autre))):
                parent[racine(a["id"])] = racine(autre_id)
    par_titre = {titre_de(a): a["id"] for a in animes}
    for t1, t2 in REGROUPEMENTS_MANUELS:
        if t1 in par_titre and t2 in par_titre:
            parent[racine(par_titre[t1])] = racine(par_titre[t2])
    groupes = {}
    for a in animes:
        groupes.setdefault(racine(a["id"]), []).append(a)
    return list(groupes.values())


# ---------- Contenu ----------

def genres_mal(a):
    return {g["name"] for g in a.get("genres") or []}


def est_gardable(a):
    return (a.get("media_type") in FORMATS and a.get("nsfw", "white") == "white" and a.get("rating") != "rx"
            and not genres_mal(a) & GENRES_EXCLUS and a.get("main_picture") and a.get("start_date"))


def nettoyer_resume(texte):
    texte = re.sub(r"\[Written by MAL Rewrite\]", " ", texte or "")
    texte = re.sub(r"\((Source|source)[^)]*\)", " ", texte)            # "(Source: Crunchyroll)"
    texte = re.split(r"\n\s*(Note|Notes|\[Note)", texte)[0]            # notes en fin de résumé
    texte = re.sub(r"\s+", " ", texte).strip()
    if len(texte) > 700:                                               # on coupe après une phrase
        coupe = texte[:700].rfind(". ")
        texte = texte[:coupe + 1] if coupe > 200 else texte[:700] + "…"
    return texte


def preparer(animes, liens):
    """Une seule ligne par série : son entrée principale (de préférence une série TV sans "Season 2"
    dans le titre, la plus populaire), avec comme titres acceptés ceux de toutes ses saisons et suites."""
    lignes = []
    saison = re.compile(r"\b(season|part \d|\d+(st|nd|rd|th) season)\b", re.I)
    for groupe in series(animes, liens):
        candidats = [a for a in groupe if est_gardable(a)]
        plus_connu = max(groupe, key=lambda c: c["num_list_users"])
        if not candidats or genres_mal(plus_connu) & GENRES_EXCLUS or plus_connu.get("nsfw", "white") != "white":
            continue   # série écartée si son entrée principale l'est (sinon on garderait une saison 5 seule)
        a = min(candidats, key=lambda c: (c["media_type"] not in FORMATS_SERIE, bool(saison.search(titre_de(c))),
                                          -c["num_list_users"]))
        titre = re.sub(r" Season 1$", "", titre_de(a))
        # Toutes les autres façons de l'appeler, séparées par "|" : ses titres et synonymes, puis ceux
        # des autres morceaux de la série (du plus au moins populaire)
        autres = noms_de(a)
        # Titre principal (avant ":"), ex. "Demon Slayer" pour "Demon Slayer: Kimetsu no Yaiba"
        principal = re.split(r":| - | – ", titre)[0].strip()
        if principal != titre and len(principal.split()) >= 2:
            autres.insert(0, principal)
        membres = sorted(groupe, key=lambda c: -c["num_list_users"])
        for m in membres:
            if m is not a:
                autres += [titre_de(m)] + noms_de(m)
        autres = [t.replace("|", "/") for t in dict.fromkeys(autres) if t != titre]
        lignes.append({
            "source": "mal",
            "source_id": a["id"],
            "categorie": "anime",
            "titre": titre,
            "titre_alt": "|".join(autres),
            "annee": int(a["start_date"][:4]),
            "resume": "",                                        # rempli par traduire_resumes.py
            "createurs": ", ".join(s["name"] for s in a.get("studios") or []),
            "image": a["main_picture"].get("large") or a["main_picture"]["medium"],
            "popularite": plus_connu["num_list_users"],          # popularité de la série : sa partie la plus vue
            "note": round(a["mean"] * 10) if a.get("mean") else "",
            "genres": "|".join(dict.fromkeys(GENRES[g["name"]] for g in a.get("genres") or [] if g["name"] in GENRES)),
            # identifiants AniList de toute la série, pour ajouter_alias.py
            "membres": "|".join(str(liens[m["id"]]["anilist"]) for m in membres if m["id"] in liens),
            "resume_en": nettoyer_resume(a.get("synopsis")),
        })
    lignes.sort(key=lambda l: -l["popularite"])
    return pd.DataFrame(lignes[:CIBLE])


if __name__ == "__main__":
    cle = cle_mal()
    animes = classement_mal(cle)
    liens = liens_anilist([a["id"] for a in animes])
    resultat = preparer(animes, liens)
    resultat.to_csv(FICHIER, index=False, compression="gzip")
    a_traduire = (resultat["resume"] == "").sum()
    print(f"{len(resultat)} animés écrits dans {FICHIER} ; {a_traduire} résumés à traduire (traduire_resumes.py)")
    if len(resultat) < CIBLE:
        print(f"Attention : moins de {CIBLE} séries. Augmente A_RECUPERER en haut du script.")
