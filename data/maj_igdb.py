"""
Met à jour les jeux vidéo en une seule commande, depuis le dossier du projet :
  python data/maj_igdb.py

Étapes (voir chaque script pour le détail) :
  1. installe les bibliothèques Python nécessaires (requirements.txt) ;
  2. preparer_igdb.py : les 1000 jeux qui ont le plus de notes sur IGDB (clés dans data/cle_igdb.txt) ;
  3. télécharge une fois le modèle de traduction (environ 300 Mo, dans data/modele-traduction) ;
  4. traduire_resumes.py : traduit les résumés en français.
Compter quelques minutes.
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
    if not os.path.exists("cle_igdb.txt") and not os.environ.get("IGDB_CLIENT_ID"):
        raise SystemExit("Il manque les clés IGDB : Client ID (ligne 1) et Client Secret (ligne 2) dans data/cle_igdb.txt")
    lancer("-m", "pip", "install", "--quiet", "-r", "requirements.txt")
    lancer("preparer_igdb.py")
    if not os.path.isdir(MODELE):
        print("\nTéléchargement du modèle de traduction (une seule fois)...", flush=True)
        lancer("-c", "from huggingface_hub import snapshot_download; "
                     f"snapshot_download('michaelfeil/ct2fast-opus-mt-en-fr', local_dir='{MODELE}')")
    lancer("traduire_resumes.py", MODELE, "jeux.csv.gz")
    print("\nTerminé. Vérifie avec npm run dev, puis envoie le fichier :\n"
          "  git add data/jeux.csv.gz\n  git commit -m \"Video games from IGDB\"\n  git push")
