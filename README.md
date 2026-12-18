# Qulture

A web quiz where movie, video game and anime covers slowly depixelate, and you guess the title as fast as you can.

- 17,041 works: 6,973 movies, 8,832 video games, 1,236 anime
- 10 rounds per game, 30 seconds and 3 lives per round, up to 1,000 points per round
- Typos, partial titles, alternative titles and acronyms are accepted ("gta 5", "fma brotherhood", "tf2")
- French and English, light and dark themes, works on phones

Started as a school project at Polytech Paris-Saclay.

## How it works

The site runs on [Cloudflare Workers](https://developers.cloudflare.com/workers/) (free plan) and needs no database:

```
public/            static files, served directly by Cloudflare
  assets/          CSS, JavaScript of the game, images, sounds, Bootstrap
  _d/              details of the works (generated, read by the server only)
src/               the server (TypeScript, Hono framework)
  index.ts         pages and routes
  api.ts           game API (start of a round, answer check, result, image)
  pages/           HTML of each page
  validation/      answer checking (typos, acronyms, numbered titles...)
  partie.ts        game in progress (encrypted cookie) and its rules: timing, points, end of rounds
  tirage.ts        game settings and random draw of the works
  i18n/            texts in French and English
data/              the works (.csv.gz) and the Python scripts that built them
scripts/           build-data.ts: turns data/ into what the server uses
test/              tests (answer checking, game rules)
```

- **Answers are checked by the server**, against every work of the category: an answer must point to the
  work to guess and to no other one. The titles are never in the page, and the image goes through the
  server so its address does not give the title away.
- **Points are computed by the server** from the time it measured, so they cannot be faked from the browser.
  Reloading the page resumes the round where it was (same timer, same lives).
- **The game in progress lives in a cookie** encrypted with AES-GCM: no database, nothing stored about players.
- **Strict security headers**: a Content Security Policy only lets the site's own scripts run (inline scripts need a
  per-page nonce), and images only come from the site and the three data sources.
- **Player stats** (Profile page) stay in the browser (`localStorage`).

## Run it locally

Requirements: [Node.js](https://nodejs.org) 22.19 or later.

```bash
npm install
# Secret key of the game cookie, in a .dev.vars file (not in Git). macOS / Linux:
echo "SECRET=$(node -e "console.log(require('crypto').randomBytes(32).toString('hex'))")" > .dev.vars
# Windows (PowerShell):
"SECRET=" + [guid]::NewGuid().ToString("N") + [guid]::NewGuid().ToString("N") | Out-File -Encoding ascii .dev.vars
npm run dev
```

Then open http://localhost:8787. `npm run dev` rebuilds the data, then restarts the server at every change in `src/`.

Other commands:

| Command | What it does |
|---|---|
| `npm test` | runs the tests (267 answer verdicts that must not change, game rules) |
| `npm run typecheck` | checks the TypeScript types |
| `npm run build:data` | rebuilds `src/generated/` and `public/_d/` from `data/*.csv.gz` |

## Put it online (free)

1. Create a free account on [cloudflare.com](https://dash.cloudflare.com/sign-up).
2. Log in from the terminal (opens the browser): `npx wrangler login`
3. Deploy: `npm run deploy`
4. Give the server its secret key (once, paste a long random text when asked):
   `npx wrangler secret put SECRET`

The site is then at `https://qulture.<your-account>.workers.dev`. Run `npm run deploy` again after each change.

Free plan limits: 100,000 requests per day for the server (a full game uses about 60), static files unlimited.

## Credits

Movie data and images from [TMDB](https://www.themoviedb.org) (this product uses the TMDB API but is not
endorsed or certified by TMDB), popularity from [IMDb](https://www.imdb.com). Games from
[TheGamesDB](https://thegamesdb.net), popularity from [RAWG](https://rawg.io), developers and French titles from
[Wikidata](https://www.wikidata.org). Anime from [AniList](https://anilist.co) and [MyAnimeList](https://myanimelist.net).
All images belong to their owners.

Code under the MIT license (see `LICENSE`).
