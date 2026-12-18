"""
Traduit les résumés (anglais -> français) des fichiers préparés par preparer_films.py, preparer_jeux.py et preparer_animes.py.
Tu n'as PAS besoin de le relancer : les .csv.gz fournis sont déjà traduits.

Modèle : Helsinki-NLP opus-mt-en-fr (traduction automatique, tourne en local, sans API ni clé),
version convertie pour CTranslate2 : https://huggingface.co/michaelfeil/ct2fast-opus-mt-en-fr

Utilisation (Python 3 + pandas + ctranslate2 + sentencepiece) :
  python traduire_resumes.py dossier_du_modele films.csv.gz
  -> remplace la colonne "resume" par la traduction et garde l'original dans "resume_en"
"""
import re
import sys
import time
import ctranslate2
import pandas as pd
import sentencepiece as spm

dossier_modele, fichier = sys.argv[1], sys.argv[2]
traducteur = ctranslate2.Translator(dossier_modele, device="cpu", compute_type="int8")
decoupe_en = spm.SentencePieceProcessor(model_file=dossier_modele + "/source.spm")
decoupe_fr = spm.SentencePieceProcessor(model_file=dossier_modele + "/target.spm")


def phrases(texte):
    """Découpe un résumé en phrases (le modèle traduit mieux phrase par phrase)."""
    return [p for p in re.split(r"(?<=[.!?])\s+(?=[A-Z0-9\"“(])", texte) if p.strip()]


def traduire(textes, taille_lot=64):
    morceaux, origine = [], []
    for i, texte in enumerate(textes):
        for p in phrases(texte):
            morceaux.append(p)
            origine.append(i)
    traductions = [""] * len(morceaux)
    # On traduit par lots de phrases de longueurs proches : beaucoup plus rapide
    ordre = sorted(range(len(morceaux)), key=lambda k: len(morceaux[k]))
    for debut in range(0, len(ordre), taille_lot):
        lot = ordre[debut:debut + taille_lot]
        jetons = [decoupe_en.encode(morceaux[k], out_type=str)[:400] + ["</s>"] for k in lot]
        resultats = traducteur.translate_batch(jetons, beam_size=1, max_decoding_length=512)
        for k, r in zip(lot, resultats):
            traductions[k] = decoupe_fr.decode(r.hypotheses[0])
    # On recolle les phrases de chaque résumé
    resumes = [[] for _ in textes]
    for i, t in zip(origine, traductions):
        resumes[i].append(t)
    return [" ".join(r) for r in resumes]


if __name__ == "__main__":
    donnees = pd.read_csv(fichier)
    debut = time.time()
    donnees["resume_en"] = donnees.resume
    donnees["resume"] = traduire(donnees.resume.fillna("").tolist())
    donnees.to_csv(fichier, index=False)
    print(len(donnees), "résumés traduits en", round(time.time() - debut), "s")
