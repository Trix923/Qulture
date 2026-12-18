# Data

The three files used by the game, ready to use (nothing to run to play):

| File | Content | Source |
|---|---|---|
| `films.csv.gz` | 1,000 movies (most votes on TMDB) | TMDB |
| `series.csv.gz` | 1,000 TV series, fiction only (most votes on TMDB); in the game they share the Movies and TV series category, half of each level | TMDB |
| `jeux.csv.gz` | video games (top 1,000 by number of ratings once rebuilt with the IGDB script) | IGDB |
| `animes.csv.gz` | 1,000 anime series (most popular on MyAnimeList) | MyAnimeList (ranking, posters, summaries, season links), Wikidata and `alias_animes.csv` (nicknames) |

Columns: `source, source_id, categorie, titre, titre_alt, annee, resume, createurs, image, popularite, note, genres, resume_en`
(`titre_alt` and `genres` are separated by `|`, `resume` is French, `resume_en` the original English summary).

`npm run build:data` turns them into what the site uses (`src/generated/index.json` and `public/_d/`).

## Rebuilding the files (optional)

Only needed to change the filters or update the data. Python 3, run from this folder:

```bash
pip install -r requirements.txt
```

| Order | Script | What it does |
|---|---|---|
| 1 | `preparer_tmdb.py films` / `series` | movies / TV series: top 1,000 by TMDB votes, no French-language titles, no Japanese animation; key in `TMDB_TOKEN` or `cle_tmdb.txt` (not in Git) |
| 1 | `preparer_igdb.py` | games: top 1,000 by number of ratings on IGDB (games, remakes, remasters; no DLC, editions or ports); Twitch Client ID and Secret in `cle_igdb.txt` (not in Git) |
| 1 | `preparer_animes.py` | anime: top 1,000 series by MyAnimeList popularity; Client ID in `MAL_CLIENT_ID` or `cle_mal.txt` (not in Git) |
| 2 | `traduire_resumes.py <model folder> <file.csv.gz>` | translates the summaries not translated yet to French (local model, no API; download command in the script) |
| 3 | `ajouter_alias.py` | anime: adds the names fans use (Wikidata + `alias_animes.csv`) |

Then `npm run build:data` (or `npm run dev`) to see the result.

For the anime, `python data/maj_animes.py` runs all the steps at once (install, MyAnimeList, translation, nicknames).
For the movies and TV series, `python data/maj_tmdb.py` does the same (install, TMDB, translation of the summaries without an official French version).
For the video games, `python data/maj_igdb.py` (install, IGDB, translation).
