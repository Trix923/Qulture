"""
Traduit les résumés (anglais -> français) des fichiers préparés par preparer_tmdb.py, preparer_jeux.py et
preparer_animes.py. Seuls les résumés pas encore traduits le sont : relancer le script ne refait rien.

Modèle : Helsinki-NLP opus-mt-en-fr (traduction automatique, tourne en local, sans API ni clé),
version convertie pour CTranslate2 : https://huggingface.co/michaelfeil/ct2fast-opus-mt-en-fr
Pour le télécharger une fois (environ 300 Mo, dans data/modele-traduction, ignoré par Git) :
  python -c "from huggingface_hub import snapshot_download; snapshot_download('michaelfeil/ct2fast-opus-mt-en-fr', local_dir='modele-traduction')"

Utilisation (Python 3 + pandas + ctranslate2 + sentencepiece), depuis le dossier data/ :
  python traduire_resumes.py modele-traduction animes.csv.gz
  -> colonne "resume" : traduction française ; colonne "resume_en" : original anglais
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
    donnees = pd.read_csv(fichier, dtype={"resume": "string", "resume_en": "string"})   # colonnes texte, même si elles sont vides
    debut = time.time()
    # Ancien format (preparer_films.py, preparer_jeux.py) : le résumé anglais est dans "resume"
    if "resume_en" not in donnees or donnees["resume_en"].isna().all():
        donnees["resume_en"] = donnees["resume"]
        donnees["resume"] = ""
    # On ne traduit que les résumés qui ne le sont pas encore : relancer le script ne refait rien
    deja = donnees["resume"].fillna("").astype(str).str.strip() != ""
    original = donnees["resume_en"].fillna("").astype(str).str.strip() != ""
    a_faire = ~deja & original
    donnees["resume"] = donnees["resume"].fillna("").astype(str)
    traductions = traduire(donnees.loc[a_faire, "resume_en"].tolist())
    donnees.loc[a_faire, "resume"] = traductions
    vides = sum(1 for t in traductions if not t.strip())
    donnees.to_csv(fichier, index=False)
    # Vérification : on relit le fichier écrit
    relu = pd.read_csv(fichier)
    manquants = int(((relu["resume"].fillna("").astype(str).str.strip() == "")
                     & (relu["resume_en"].fillna("").astype(str).str.strip() != "")).sum())
    print(a_faire.sum(), "résumés traduits en", round(time.time() - debut), "s", f"(pandas {pd.__version__})")
    if vides or manquants:
        raise SystemExit(f"Problème : {vides} traductions vides, {manquants} résumés sans français dans {fichier}")
