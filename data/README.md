# Data

The files used by the game, ready to use (nothing to run to play):

| File | Content | Source |
|---|---|---|
| `films.csv.gz` | 1,000 movies (most votes on TMDB) | TMDB |
| `series.csv.gz` | 1,000 TV series, fiction only (most votes on TMDB); in the game they share the Movies and TV series category, half of each level | TMDB |
| `jeux.csv.gz` | 1,000 video games, the most "played" on IGDB (players' Played lists, the closest to Backloggd's popular ranking; same covers as Backloggd) | IGDB |
| `animes.csv.gz` | 1,000 anime series (most popular on MyAnimeList) | MyAnimeList (ranking, posters, summaries, season links), Wikidata and `alias_animes.csv` (nicknames) |
| `drapeaux.csv.gz` | 197 countries (UN members, Kosovo, Palestine, Taiwan, Vatican); the flags themselves are in `public/_i/drapeaux/` (PNG, served by the site) | npm packages world-countries (names, regions) and flag-icons (flags), samayo/country-json (population) |
| `clubs.csv.gz` | 396 football clubs of the 25 best European leagues (big logos from Wikipedia, small fallback logos from GitHub) | Wikidata, Wikipedia, luukhopman/football-logos |
| `esport.csv.gz` | esports teams (logos from their Wikipedia article; popularity: article views over 12 months; "genres": their games) | Wikipedia |
| `albums.csv.gz` | Rolling Stone's 500 greatest albums (2023) | AlexJHayward/500-greatest-albums-json (list, covers), eriksandall/Rolling-Stone-500-Greatest-Albums (years) |
| `livres.csv.gz` | the 1,000 most rated books on Goodreads, French titles for the best known | zygmuntz/goodbooks-10k |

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
| 1 | `preparer_igdb.py` | games: the 1,000 most "played" on IGDB (games, remakes, remasters; no DLC, editions or ports); Twitch Client ID and Secret in `cle_igdb.txt` (not in Git) |
| 1 | `preparer_animes.py` | anime: top 1,000 series by MyAnimeList popularity; Client ID in `MAL_CLIENT_ID` or `cle_mal.txt` (not in Git) |
| 2 | `traduire_resumes.py <model folder> <file.csv.gz>` | translates the summaries not translated yet to French (local model, no API; download command in the script) |
| 3 | `ajouter_alias.py` | anime: adds the names fans use (Wikidata + `alias_animes.csv`) |
| 1 | `preparer_drapeaux.py` | flags: names, regions, population, and the flags converted to PNG (needs `cairosvg`) |
| 1 | `preparer_clubs.py [clone folder]` | football clubs, from the GitHub API, or from a local clone of luukhopman/football-logos |
| 1 | `preparer_esport.py` | esports teams (list in the script, logos and views from Wikipedia) |
| 1 | `preparer_albums.py` / `preparer_livres.py` | albums / books (no key needed) |
| 4 | `verifier_images.py [--retirer] files...` | checks that every image of these files answers (albums, books and clubs come from other sites); `--retirer` removes the broken ones |

Then `npm run build:data` (or `npm run dev`) to see the result.

**Without your computer:** on GitHub, Actions > "Mise à jour des données" > Run workflow, choose a category (or `tout`).
It rebuilds the files, translates the summaries, runs the tests, commits the files and redeploys the site. Keys go in the
repository secrets: `TWITCH_CLIENT_ID` / `TWITCH_CLIENT_SECRET` (games), `TMDB_TOKEN` (movies and series), `MAL_CLIENT_ID` (anime).

For the anime, `python data/maj_animes.py` runs all the steps at once (install, MyAnimeList, translation, nicknames).
For the movies and TV series, `python data/maj_tmdb.py` does the same (install, TMDB, translation of the summaries without an official French version).
For the video games, `python data/maj_igdb.py` (install, IGDB, translation).
