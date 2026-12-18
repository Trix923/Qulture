"""
Prépare les films de Qulture à partir du jeu de données public "TMDB + IMDB Movies Dataset"
(Hugging Face, HenryWaltson), qui réunit les fiches TMDB et les votes IMDb.

Le script filtre, nettoie et écrit data/films.csv.gz, lu ensuite par scripts/build-data.ts (npm run build:data).
Popularité = nombre de votes IMDb.

Tu n'as PAS besoin de le relancer : les fichiers .csv.gz sont déjà fournis.
Il sert si un jour tu veux changer les filtres ou mettre les données à jour.
Étape suivante : traduire_resumes.py traduit les résumés en français.

Utilisation (Python 3 + pandas + pyarrow) :
  python preparer_films.py chemin/films.csv
"""
import re
import sys
import pandas as pd

# ---------- Réglages ----------
# Seuils minimum : en dessous, les œuvres sont trop peu connues pour être devinées
VOTES_MIN_FILMS_EN = 30000  # votes IMDb pour garder un film anglais
VOTES_MIN_FILMS_FR = 2000   # idem pour les films français (beaucoup moins votés sur IMDb)

IMAGE_TMDB = "https://image.tmdb.org/t/p/w780"   # affiches 780x1170 servies par TMDB
GENRES_FILMS = {
    "Action": "Action", "Adventure": "Aventure", "Animation": "Animation", "Comedy": "Comédie",
    "Crime": "Policier", "Documentary": "Documentaire", "Drama": "Drame", "Family": "Familial",
    "Fantasy": "Fantastique", "History": "Histoire", "Horror": "Horreur", "Music": "Musique",
    "Mystery": "Mystère", "Romance": "Romance", "Science Fiction": "Science-fiction",
    "TV Movie": "Téléfilm", "Thriller": "Thriller", "War": "Guerre", "Western": "Western",
}
COLONNES = ["source", "source_id", "categorie", "titre", "titre_alt", "annee", "resume",
            "createurs", "image", "popularite", "note", "genres"]


def nettoyer(texte):
    """Espaces propres, pas de retours à la ligne."""
    return re.sub(r"\s+", " ", str(texte)).strip()


# dict.fromkeys(...) enlève les doublons en gardant l'ordre (certaines œuvres ont un genre en double)

def preparer_films(chemin):
    f = pd.read_csv(chemin, low_memory=False)
    f = f[(f.adult == False) & (f.status == "Released")
          & f.poster_path.notna() & f.overview.notna() & f.release_date.notna()]
    en = f[(f.original_language == "en") & (f.numVotes >= VOTES_MIN_FILMS_EN)].copy()
    fr = f[(f.original_language == "fr") & (f.numVotes >= VOTES_MIN_FILMS_FR)].copy()

    # Film anglais : réponse = titre anglais. Film français : réponse = titre original (français).
    en["categorie"], en["titre"], en["titre_alt"] = "film_en", en.title, en.original_title
    fr["categorie"], fr["titre"], fr["titre_alt"] = "film_fr", fr.original_title, fr.title
    films = pd.concat([en, fr]).drop_duplicates("id")   # le jeu de données contient quelques doublons

    films["titre_alt"] = films.apply(lambda r: "" if r.titre_alt == r.titre else r.titre_alt, axis=1)
    films["source"] = "tmdb"
    films["source_id"] = films.id
    films["annee"] = films.release_date.str[:4]
    films["resume"] = films.overview.map(nettoyer)
    films["createurs"] = films.directors.fillna("").map(nettoyer)
    films["image"] = IMAGE_TMDB + films.poster_path   # l'affiche du film
    films["popularite"] = films.numVotes                      # votes IMDb
    films["note"] = (films.averageRating * 10).round().astype(int)   # note IMDb sur 100
    films["genres"] = films.genres.fillna("").map(
        lambda g: "|".join(dict.fromkeys(GENRES_FILMS[x] for x in g.split(", ") if x in GENRES_FILMS)))
    films["titre"] = films.titre.map(nettoyer)
    return films[COLONNES]


if __name__ == "__main__":
    films = preparer_films(sys.argv[1])
    films.to_csv("films.csv.gz", index=False)
    print(len(films), "films", films.categorie.value_counts().to_dict())
