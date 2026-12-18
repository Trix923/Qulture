"""
Met à jour les films et les séries en une seule commande, depuis le dossier du projet :
  python data/maj_tmdb.py

Étapes (voir chaque script pour le détail) :
  1. installe les bibliothèques Python nécessaires (requirements.txt) ;
  2. preparer_tmdb.py films puis series : les 1000 films et les 1000 séries les plus votés sur TMDB
     (clé dans data/cle_tmdb.txt) ;
  3. télécharge une fois le modèle de traduction (environ 300 Mo, dans data/modele-traduction) ;
  4. traduire_resumes.py : traduit les résumés qui n'ont pas de version française officielle.
Compter 5 à 15 minutes (moins si le modèle de traduction est déjà téléchargé).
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
    if not os.path.exists("cle_tmdb.txt") and not os.environ.get("TMDB_TOKEN"):
        raise SystemExit("Il manque la clé TMDB : mets le jeton d'accès en lecture dans data/cle_tmdb.txt")
    lancer("-m", "pip", "install", "--quiet", "-r", "requirements.txt")
    lancer("preparer_tmdb.py", "films")
    lancer("preparer_tmdb.py", "series")
    if not os.path.isdir(MODELE):
        print("\nTéléchargement du modèle de traduction (une seule fois)...", flush=True)
        lancer("-c", "from huggingface_hub import snapshot_download; "
                     f"snapshot_download('michaelfeil/ct2fast-opus-mt-en-fr', local_dir='{MODELE}')")
    lancer("traduire_resumes.py", MODELE, "films.csv.gz")
    lancer("traduire_resumes.py", MODELE, "series.csv.gz")
    print("\nTerminé. Vérifie avec npm run dev, puis envoie les fichiers :\n"
          "  git add data/films.csv.gz data/series.csv.gz\n  git commit -m \"Movies and TV series from TMDB\"\n  git push")
