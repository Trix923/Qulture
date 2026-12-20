"""Drapeaux : les 197 pays (membres de l'ONU, plus le Kosovo, la Palestine, Taïwan et le Vatican).

Sources, toutes libres :
  - noms (français, anglais, officiels, autres noms) et régions : paquet npm world-countries (ODbL)
  - drapeaux : paquet npm flag-icons (MIT ; les drapeaux eux-mêmes sont dans le domaine public)
  - population (pour la popularité : les pays les plus peuplés d'abord) : samayo/country-json (MIT)

Les drapeaux sont convertis en PNG (640 x 480) dans public/_i/drapeaux/ : le site les sert lui-même, sans
dépendre d'un autre site, et seul le worker peut les lire (comme les détails des œuvres).

    pip install requests cairosvg
    python preparer_drapeaux.py        -> drapeaux.csv.gz + public/_i/drapeaux/*.png (une minute)
"""

import csv
import gzip
import io
import json
import os
import tarfile

import cairosvg
import requests

ICI = os.path.dirname(os.path.abspath(__file__))
DOSSIER_IMAGES = os.path.join(ICI, "..", "public", "_i", "drapeaux")
FICHIER = os.path.join(ICI, "drapeaux.csv.gz")
EN_PLUS = {"PS", "VA", "XK", "TW"}   # pas membres de l'ONU, mais connus et souvent dans les quiz de drapeaux

# Sous-régions en français (genres de la catégorie : on peut ne jouer que l'Europe, l'Afrique...)
CONTINENTS = {"Europe": "Europe", "Africa": "Afrique", "Asia": "Asie", "Americas": "Amériques", "Oceania": "Océanie",
              "Antarctic": "Antarctique"}
SOUS_REGIONS = {
    "Australia and New Zealand": "Australie et Nouvelle-Zélande", "Caribbean": "Caraïbes",
    "Central America": "Amérique centrale", "Central Asia": "Asie centrale", "Central Europe": "Europe centrale",
    "Eastern Africa": "Afrique de l'Est", "Eastern Asia": "Asie de l'Est", "Eastern Europe": "Europe de l'Est",
    "Melanesia": "Mélanésie", "Micronesia": "Micronésie", "Middle Africa": "Afrique centrale",
    "North America": "Amérique du Nord", "Northern Africa": "Afrique du Nord", "Northern Europe": "Europe du Nord",
    "Polynesia": "Polynésie", "South America": "Amérique du Sud", "South-Eastern Asia": "Asie du Sud-Est",
    "Southeast Europe": "Europe du Sud-Est", "Southern Africa": "Afrique australe", "Southern Asia": "Asie du Sud",
    "Southern Europe": "Europe du Sud", "Western Africa": "Afrique de l'Ouest", "Western Asia": "Asie de l'Ouest",
    "Western Europe": "Europe de l'Ouest",
}
# Drapeaux les plus connus (G20, Union européenne, voisins et grands pays de chaque continent) : ils passent
# en premier ("Grand public"), les autres suivent par population
CONNUS = set("""FR DE IT ES PT BE NL LU IE GB CH AT DK SE NO FI IS PL CZ SK HU RO BG GR HR SI EE LV LT CY MT UA TR RU
US CA MX BR AR CL CO PE UY VE CU JM CN JP KR KP IN PK TH VN PH ID MY SG AU NZ SA IR IQ IL LB QA AE EG MA DZ TN SN
NG KE ZA CM CI GH ET CD MC VA AD""".split())

# Population : nom du pays dans country-json quand il diffère, et les quelques pays qui n'y sont pas
NOMS_POPULATION = {"DR Congo": "The Democratic Republic of Congo", "Fiji": "Fiji Islands", "Türkiye": "Turkey",
                   "Republic of the Congo": "Congo", "Czechia": "Czech Republic",
                   "Micronesia": "Micronesia, Federated States of", "São Tomé and Príncipe": "Sao Tome and Principe",
                   "Timor-Leste": "East Timor", "Vatican City": "Holy See (Vatican City State)"}
POPULATIONS_EN_PLUS = {"Cape Verde": 598682, "Kosovo": 1761985, "Taiwan": 23570000}


def paquet_npm(nom):
    """Fichiers d'un paquet npm (dernière version), lus directement dans son archive."""
    infos = requests.get(f"https://registry.npmjs.org/{nom}/latest", timeout=30).json()
    archive = requests.get(infos["dist"]["tarball"], timeout=120).content
    return tarfile.open(fileobj=io.BytesIO(archive), mode="r:gz")


# Noms et abréviations que les joueurs français tapent, absents de world-countries (ses autres noms sont surtout
# anglais, et les sigles de 2 lettres en sont exclus) ; clé : nom français du pays dans world-countries
SURNOMS = {
    "Congo (Rép. dém.)": ["RDC", "RD Congo", "Congo Kinshasa", "Zaïre"],
    "Congo": ["Congo Brazzaville", "République du Congo"],
    "République centrafricaine": ["RCA", "Centrafrique"],
    "États-Unis": ["USA", "US", "Etats-Unis d'Amérique", "Amérique"],
    "Royaume-Uni": ["UK", "Grande-Bretagne", "Angleterre"],
    "Émirats arabes unis": ["EAU", "Émirats", "Dubaï"],
    "Pays-Bas": ["Hollande", "Netherlands"],
    "Tchéquie": ["République tchèque"],
    "Birmanie": ["Myanmar"],
    "Swaziland": ["Eswatini"],
    "Macédoine du Nord": ["Macédoine"],
    "Îles du Cap-Vert": ["Cap-Vert", "Cabo Verde"],
    "Timor oriental": ["Timor-Leste"],
    "Cité du Vatican": ["Vatican", "Saint-Siège"],
    "Turquie": ["Türkiye"],
    "Biélorussie": ["Bélarus"],
    "Kirghizistan": ["Kirghizie"],
    "Viêt Nam": ["Vietnam"],
    "Papouasie-Nouvelle-Guinée": ["PNG"],
    "Nouvelle-Zélande": ["NZ"],
    "Afrique du Sud": ["RSA"],
    "Bosnie-Herzégovine": ["Bosnie"],
    "Trinité-et-Tobago": ["Trinidad"],
    "Île Maurice": ["Maurice"],
    "Palaos (Palau)": ["Palaos", "Palau"],
    "São Tomé et Príncipe": ["Sao Tomé"],
    "Saint-Christophe-et-Niévès": ["Saint-Kitts-et-Nevis"],
    "Corée du Sud": ["République de Corée"],
    "Corée du Nord": ["RPDC"],
    "Arabie Saoudite": ["KSA"],
    "Taïwan": ["République de Chine"],
    "Chine": ["République populaire de Chine", "RPC"],
    "Russie": ["Fédération de Russie"],
    "Micronésie": ["États fédérés de Micronésie"],
    "Salvador": ["El Salvador"],
    "Surinam": ["Suriname"],
}


def main():
    pays = json.load(paquet_npm("world-countries").extractfile("package/countries.json"))
    drapeaux = paquet_npm("flag-icons")
    populations = {p["country"]: p["population"] or 0 for p in requests.get(
        "https://raw.githubusercontent.com/samayo/country-json/master/src/country-by-population.json", timeout=30).json()}

    os.makedirs(DOSSIER_IMAGES, exist_ok=True)
    lignes = []
    for p in pays:
        if not (p["unMember"] or p["independent"] or p["cca2"] in EN_PLUS):
            continue
        code = p["cca2"].lower()
        fr = p["translations"]["fra"]
        anglais = p["name"]["common"]
        # Autres noms acceptés : nom officiel (français, anglais), nom anglais, autres noms connus (pas les codes)
        autres = [fr["official"], anglais, p["name"]["official"]] + [a for a in p["altSpellings"] if len(a) >= 3]
        autres += SURNOMS.get(fr["common"], [])
        autres = [a for a in dict.fromkeys(autres) if a and a != fr["common"]]
        svg = drapeaux.extractfile(f"package/flags/4x3/{code}.svg").read()
        cairosvg.svg2png(bytestring=svg, write_to=os.path.join(DOSSIER_IMAGES, f"{code}.png"), output_width=640, output_height=480)
        region = SOUS_REGIONS.get(p["subregion"], CONTINENTS.get(p["region"], ""))
        population = populations.get(NOMS_POPULATION.get(anglais, anglais)) or POPULATIONS_EN_PLUS.get(anglais, 0)
        if p["cca2"] in CONNUS:
            population += 10_000_000_000   # avant tous les autres
        lignes.append({
            "source": "pays", "source_id": p["cca3"], "categorie": "drapeau",
            "titre": fr["common"], "titre_alt": "|".join(autres), "annee": "",
            "resume": f"{fr['official']}, en {region}." if region else fr["official"] + ".",
            "createurs": "",
            "image": f"/_i/drapeaux/{code}.png", "popularite": population, "note": "",
            "genres": CONTINENTS.get(p["region"], ""),
            "resume_en": f"{p['name']['official']}, in {p['subregion'] or p['region']}.",
            "page": "https://fr.wikipedia.org/wiki/" + fr["common"].replace(" ", "_"),
        })
    inconnus = set(SURNOMS) - {l["titre"] for l in lignes}
    if inconnus:
        print("SURNOMS pour des pays absents (nom changé ?) :", ", ".join(sorted(inconnus)))
    sans_population = [l["titre"] for l in lignes if not l["popularite"]]
    if sans_population:
        print("Sans population (classés à la fin) :", ", ".join(sans_population))
    lignes.sort(key=lambda l: -l["popularite"])
    with gzip.open(FICHIER, "wt", encoding="utf-8", newline="") as f:
        ecrivain = csv.DictWriter(f, fieldnames=list(lignes[0].keys()))
        ecrivain.writeheader()
        ecrivain.writerows(lignes)
    print(f"{len(lignes)} pays -> {FICHIER}, drapeaux dans {DOSSIER_IMAGES}")


if __name__ == "__main__":
    main()
