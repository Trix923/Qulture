"""
Ajoute aux animés de Qulture les noms par lesquels les gens les appellent vraiment
("JoJo", "MHA", "Frieren", "Bunny Girl Senpai"...). Le jeu accepte ensuite une réponse si elle est
assez proche (distance d'édition) d'UN de ces noms : il n'y a plus de règle spéciale pour les animés.

Deux sources, ajoutées à la colonne titre_alt de data/animes.csv.gz :
  1. Wikidata : titres et alias (anglais, français, japonais en lettres latines) de chaque animé,
     retrouvé grâce à son identifiant AniList (propriété P8729). Requête SPARQL publique, sans clé.
  2. data/alias_animes.csv : surnoms et abréviations utilisés par les fans, qui ne figurent dans
     aucune base (générés avec un modèle de langage, puis relus à la main sur les animés connus).
     Format : une ligne par animé, "id_anilist|nom1|nom2|...". Un nom précédé de "-" est au contraire
     retiré (pour corriger une erreur de Wikidata, par exemple un titre rattaché au mauvais animé).

Utilisation (Python 3 + pandas + requests), après preparer_animes.py et traduire_resumes.py
(à relancer à chaque fois : preparer_animes.py réécrit la colonne titre_alt) :
  python ajouter_alias.py
Puis relancer npm run build:data pour mettre le site à jour.
"""
import io
import re
import unicodedata
import pandas as pd
import requests

FICHIER = "animes.csv.gz"
FICHIER_SURNOMS = "alias_animes.csv"
URL_WIKIDATA = "https://query.wikidata.org/sparql"
REQUETE = """
SELECT ?anilist ?nom WHERE {
  ?item wdt:P8729 ?anilist .
  { ?item skos:altLabel ?nom } UNION { ?item rdfs:label ?nom }
  FILTER(LANG(?nom) IN ("en", "fr", "ja-latn", "mul"))
}
"""
# Mots trop vagues pour servir de réponse à eux seuls
TROP_VAGUES = {"anime", "movie", "film", "the movie", "le film", "tv", "ova", "ona", "special",
               "specials", "season", "saison", "series", "serie"}


def cle(nom):
    """Forme simplifiée pour repérer les doublons : minuscules, sans accents ni ponctuation."""
    nom = unicodedata.normalize("NFD", nom.lower())
    nom = "".join(c for c in nom if unicodedata.category(c) != "Mn")
    return re.sub(r"[^a-z0-9]+", "", nom)


def ecriture_latine(texte):
    return all(ord(c) < 0x250 or c in "’‘“”–—…" for c in texte)


def nettoyer(nom):
    """Enlève les précisions entre parenthèses à la fin : "Blood (anime)", "Ranma 1/2 (1993)"."""
    nom = re.sub(r"\s*\((anime|tv|series|série|serie|film|movie|donghua|season[^)]*|saison[^)]*|\d{4})\)\s*$",
                 "", nom.strip(), flags=re.I)
    return nom.replace("|", "/").strip()


def noms_wikidata():
    reponse = requests.post(URL_WIKIDATA, data={"query": REQUETE},
                            headers={"Accept": "text/csv", "User-Agent": "Qulture/1.0 (projet etudiant)"},
                            timeout=180)
    reponse.raise_for_status()
    donnees = pd.read_csv(io.StringIO(reponse.text))
    noms = {}
    for anilist, nom in zip(donnees["anilist"], donnees["nom"]):
        if str(anilist).isdigit() and isinstance(nom, str):
            noms.setdefault(int(anilist), []).append(nom)
    return noms


def noms_fans():
    noms = {}
    with open(FICHIER_SURNOMS, encoding="utf-8") as f:
        for ligne in f:
            morceaux = [m.strip() for m in ligne.strip().split("|")]
            if morceaux[0].isdigit():
                noms[int(morceaux[0])] = morceaux[1:]
    return noms


def main():
    animes = pd.read_csv(FICHIER)
    wikidata = noms_wikidata()
    fans = noms_fans()
    sources = [wikidata, fans]
    ajoutes = 0
    nouveaux_alt = []
    for anime in animes.itertuples():
        alt = anime.titre_alt.split("|") if isinstance(anime.titre_alt, str) else []
        deja = {cle(anime.titre)} | {cle(a) for a in alt}
        # Une ligne = une série entière (colonne "membres" : identifiants AniList de toutes ses saisons,
        # suites et films, voir preparer_animes.py) : on récupère les noms de chacun de ces morceaux.
        # Les surnoms (alias_animes.csv) et Wikidata (propriété P8729) sont rangés par identifiant AniList.
        membres = [int(m) for m in str(anime.membres).split("|") if m.isdigit()]
        if not membres and anime.source == "anilist":   # ancien format : l'œuvre est elle-même sur AniList
            membres = [anime.source_id]
        for source in sources:
            for nom in [n for m in membres for n in source.get(m, [])]:
                if nom.startswith("-"):
                    continue   # nom à retirer, voir plus bas
                nom = nettoyer(nom)
                k = cle(nom)
                if len(k) < 2 or not ecriture_latine(nom) or k in deja or nom.lower() in TROP_VAGUES:
                    continue
                alt.append(nom)
                deja.add(k)
                ajoutes += 1
        retires = {cle(n[1:]) for m in membres for n in fans.get(m, []) if n.startswith("-")}
        nouveaux_alt.append("|".join(a for a in alt if cle(a) not in retires))
    animes["titre_alt"] = nouveaux_alt
    animes.to_csv(FICHIER, index=False, compression="gzip")
    print(f"{ajoutes} noms ajoutés à {len(animes)} animés")


if __name__ == "__main__":
    main()
