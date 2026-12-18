"""
Conversion unique de alias_animes.csv : identifiants AniList -> identifiants MyAnimeList.

Les surnoms des fans étaient rangés par identifiant AniList ; depuis le passage à MyAnimeList, ils le sont
par identifiant MyAnimeList. AniList donne la correspondance (une seule fois, par paquets de 50).
Le fichier converti commence par la ligne "# id_myanimelist|noms..." : le script ne refait rien ensuite.
Lancé automatiquement par maj_animes.py.
"""
import time
import requests

FICHIER = "alias_animes.csv"
ENTETE = "# id_myanimelist|noms (un nom précédé de - est retiré)"
URL_ANILIST = "https://graphql.anilist.co"


def correspondance(ids_anilist):
    texte = "query ($ids: [Int]) { Page(perPage: 50) { media(id_in: $ids, type: ANIME) { id idMal } } }"
    resultat = {}
    for debut in range(0, len(ids_anilist), 50):
        paquet = ids_anilist[debut:debut + 50]
        for essai in range(6):
            r = requests.post(URL_ANILIST, json={"query": texte, "variables": {"ids": paquet}}, timeout=60)
            if r.status_code == 429:
                time.sleep(int(r.headers.get("Retry-After", 60)) + 1)
                continue
            r.raise_for_status()
            break
        for m in r.json()["data"]["Page"]["media"]:
            if m["idMal"]:
                resultat[m["id"]] = m["idMal"]
        print(f"Correspondance AniList -> MyAnimeList : {min(debut + 50, len(ids_anilist))} / {len(ids_anilist)}")
        time.sleep(2.1)
    return resultat


def main():
    with open(FICHIER, encoding="utf-8") as f:
        lignes = [l.rstrip("\n") for l in f]
    if lignes and lignes[0].startswith("# id_myanimelist"):
        print(f"{FICHIER} est déjà converti")
        return
    noms = {}
    for ligne in lignes:
        morceaux = [m.strip() for m in ligne.split("|")]
        if morceaux[0].isdigit() and len(morceaux) > 1:      # une ligne sans nom ne sert à rien
            noms.setdefault(int(morceaux[0]), []).extend(m for m in morceaux[1:] if m)
    vers_mal = correspondance(sorted(noms))
    convertis = {}
    for id_anilist, liste in noms.items():
        if id_anilist in vers_mal:
            convertis.setdefault(vers_mal[id_anilist], []).extend(liste)
    with open(FICHIER, "w", encoding="utf-8", newline="\n") as f:
        f.write(ENTETE + "\n")
        for id_mal in sorted(convertis):
            f.write("|".join([str(id_mal)] + list(dict.fromkeys(convertis[id_mal]))) + "\n")
    perdus = len(noms) - sum(1 for i in noms if i in vers_mal)
    print(f"{len(convertis)} animés convertis ; {perdus} sans identifiant MyAnimeList (ignorés)")


if __name__ == "__main__":
    main()
