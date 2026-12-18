"""
Jeux : enlève les mentions d'édition des titres et regroupe les éditions d'un même jeu en une seule œuvre.

Exemples :
  "The Elder Scrolls V: Skyrim" + "... Skyrim Special Edition"  ->  une œuvre "The Elder Scrolls V: Skyrim"
  "Grand Theft Auto V Legacy" + "Grand Theft Auto V Enhanced"   ->  une œuvre "Grand Theft Auto V"
  "Horizon Zero Dawn Complete Edition"                           ->  "Horizon Zero Dawn"
Les titres d'origine restent dans titre_alt (ils sont donc toujours acceptés comme réponse).
Les extensions ("Skyrim - Dragonborn", quand "Skyrim" est aussi dans la base) sont retirées.
On ne touche PAS aux versions qui sont un autre jeu : "Skyrim VR", "Oblivion Remastered",
"Command & Conquer Remastered Collection"...

Pour chaque groupe, on garde l'entrée la plus populaire (image, résumé, identifiant) ;
la popularité du groupe est la somme de celles des éditions, l'année est la plus ancienne,
les genres sont réunis.

Utilisation (Python 3 + pandas), après preparer_jeux.py et traduire_resumes.py :
  python regrouper_editions.py
Le script peut être relancé sans risque (un jeu déjà regroupé ne change plus).
"""
import re
from collections import Counter
import unicodedata
import pandas as pd

FICHIER = "jeux.csv.gz"

# Mots qui, placés devant "Edition", en font une édition spéciale du même jeu
MOTS_EDITION = (r"special|definitive|complete|enhanced(?: plus)?|ultimate|deluxe|gold|goty|game of the year|"
                r"anniversary|\d+(?:st|nd|rd|th) anniversary|legendary|extended|emperor|juggernaut|farewell|"
                r"scholarship|windows|steam|reloaded|dive harder|\d{4}|digital|standard|premium|royal|"
                r"collector'?s|director'?s|maximum|platinum|classic|remastered|anniversary")
SEPARATEUR = r"\s*[:\-–—]?\s*"
# Mentions toujours retirées, en fin de titre (on recommence tant qu'il en reste :
# "The Witcher: Enhanced Edition Director's Cut" -> "The Witcher")
MENTIONS = [
    rf"{SEPARATEUR}(?:the\s+)?(?:(?:{MOTS_EDITION})\s+)+edition(?:\s*\(\d{{4}}\))?$",
    rf"{SEPARATEUR}(?:goty|game of the year)(?:\s+edition)?$",
    rf"{SEPARATEUR}(?:the\s+)?director'?s cut$",
    rf"\s*[\[(](?:(?:{MOTS_EDITION})\s+)*edition[\])]$",   # "Skyrim [Legendary Edition]"
]
# Mentions retirées SEULEMENT si un autre jeu de la base a le même titre sans elles
# ("Grand Theft Auto V Legacy" / "Enhanced" : oui ; "Hogwarts Legacy" : non, il n'y a pas de "Hogwarts")
MENTIONS_SI_DOUBLON = [rf"{SEPARATEUR}(?:legacy|enhanced|ultra deluxe|special edition)$"]


def cle(titre):
    """Forme simplifiée pour comparer deux titres : minuscules, sans accents ni ponctuation."""
    titre = unicodedata.normalize("NFD", titre.lower().replace("’", "'"))
    titre = "".join(c for c in titre if unicodedata.category(c) != "Mn")
    simple = re.sub(r"[^a-z0-9]+", " ", titre).strip()
    return simple or titre            # titre sans lettre latine (chinois, japonais...) : gardé tel quel


def sans_mentions(titre, motifs):
    avant = None
    while avant != titre:
        avant = titre
        for motif in motifs:
            titre = re.sub(motif, "", titre, flags=re.I).strip()
    return titre or avant


def main():
    jeux = pd.read_csv(FICHIER)
    jeux["base"] = [sans_mentions(t, MENTIONS) for t in jeux.titre]
    cles = set(cle(b) for b in jeux.base)
    courts = [sans_mentions(b, MENTIONS_SI_DOUBLON) for b in jeux.base]
    nb_par_cle = Counter(cle(c) for c in courts)   # calculé une fois (et pas une boucle dans la boucle)
    nouvelles_bases = []
    for base, court in zip(jeux.base, courts):
        # On ne retire "Legacy", "Enhanced"... que si le titre sans eux existe déjà, ou est partagé
        partage = nb_par_cle[cle(court)] > 1
        nouvelles_bases.append(court if court != base and (cle(court) in cles or partage) else base)
    jeux["base"] = nouvelles_bases
    jeux["cle"] = [cle(b) for b in jeux.base]

    # Extensions (DLC) : "Skyrim - Dragonborn" quand "Skyrim" est aussi dans la base. Ce ne sont pas des
    # jeux à part entière : on les enlève (le jeu de base reste).
    titres_base = set(cle(b) for b in jeux.base)
    extension = [" - " in b and cle(b.rsplit(" - ", 1)[0]) in titres_base for b in jeux.base]
    jeux = jeux[[not e for e in extension]]

    lignes = []
    for _, groupe in jeux.groupby("cle", sort=False):
        groupe = groupe.sort_values("popularite", ascending=False)
        principal = groupe.iloc[0].copy()
        titre = principal["base"]
        autres = []
        for _, jeu in groupe.iterrows():
            autres.append(jeu["titre"])
            if isinstance(jeu["titre_alt"], str):
                autres += jeu["titre_alt"].split("|")
        principal["titre"] = titre
        principal["titre_alt"] = "|".join(t for t in dict.fromkeys(autres) if t and t != titre)
        principal["popularite"] = int(groupe["popularite"].sum())
        principal["annee"] = groupe["annee"].min()
        genres = []
        for g in groupe["genres"].dropna():
            genres += g.split("|")
        principal["genres"] = "|".join(dict.fromkeys(genres))
        lignes.append(principal)

    resultat = pd.DataFrame(lignes).drop(columns=["base", "cle"])
    resultat["titre_alt"] = resultat["titre_alt"].replace("", None)
    resultat.to_csv(FICHIER, index=False, compression="gzip")
    print(f"{len(jeux)} jeux -> {len(resultat)} après regroupement des éditions")


if __name__ == "__main__":
    main()
