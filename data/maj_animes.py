"""
Met à jour les animés en une seule commande, depuis le dossier du projet :
  python data/maj_animes.py

Étapes (voir chaque script pour le détail) :
  1. installe les bibliothèques Python nécessaires (requirements.txt) ;
  2. preparer_animes.py : les 1000 séries les plus populaires de MyAnimeList (Client ID dans data/cle_mal.txt) ;
  3. télécharge une fois le modèle de traduction (environ 300 Mo, dans data/modele-traduction) ;
  4. traduire_resumes.py : traduit en français les résumés qui ne le sont pas encore ;
  5. ajouter_alias.py : ajoute les surnoms des fans et ceux de Wikidata.
Compter 30 à 40 minutes la première fois (liens entre saisons, téléchargement du modèle, traduction) ;
si on coupe, relancer reprend où on en était pour les liens entre saisons.
"""
import os
import subprocess
import sys

DOSSIER = os.path.dirname(os.path.abspath(__file__))
MODELE = "modele-traduction"


def lancer(*arguments):
    print("\n>", "python", " ".join(arguments), flush=True)
    subprocess.run([sys.executable, *arguments], cwd=DOSSIER, check=True)


if __name__ == "__main__":
    os.chdir(DOSSIER)
    if not os.path.exists("cle_mal.txt") and not os.environ.get("MAL_CLIENT_ID"):
        raise SystemExit("Il manque le Client ID MyAnimeList : mets-le dans data/cle_mal.txt")
    lancer("-m", "pip", "install", "--quiet", "-r", "requirements.txt")
    lancer("preparer_animes.py")
    if not os.path.isdir(MODELE):
        print("\nTéléchargement du modèle de traduction (une seule fois)...", flush=True)
        lancer("-c", "from huggingface_hub import snapshot_download; "
                     f"snapshot_download('michaelfeil/ct2fast-opus-mt-en-fr', local_dir='{MODELE}')")
    lancer("traduire_resumes.py", MODELE, "animes.csv.gz")
    lancer("ajouter_alias.py")
    # Vérification finale : chaque animé doit avoir son résumé français
    import pandas as pd
    animes = pd.read_csv("animes.csv.gz")
    sans_fr = int((animes["resume"].fillna("").astype(str).str.strip() == "").sum())
    if sans_fr:
        raise SystemExit(f"Problème : {sans_fr} animés sans résumé français dans animes.csv.gz, ne l'envoie pas")
    print("\nTerminé. Vérifie avec npm run dev, puis envoie le fichier :\n"
          "  git add data/animes.csv.gz\n  git commit -m \"Anime data from MyAnimeList\"\n  git push")
