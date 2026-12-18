# Qulture

A web quiz where movie, TV series, video game and anime covers slowly depixelate, and you guess the title as fast as you can.

- Movies and TV series (TMDB), video games, anime (MyAnimeList): the most popular of each, by level
- 10 rounds per game, 30 seconds and 3 lives per round, up to 1,000 points per round
- Multiplayer: create a room, share its link or 4-letter code, up to 8 players guess the same images live
- Player accounts (email and password, or Google / Discord / Twitch): stats follow the player on every device
- Typos, partial titles, alternative titles and acronyms are accepted ("gta 5", "fma brotherhood", "tf2")
- French and English, light and dark themes, works on phones

Started as a school project at Polytech Paris-Saclay.

## How it works

The site runs on [Cloudflare Workers](https://developers.cloudflare.com/workers/) (free plan), with no separate database to set up (accounts and rooms use the storage built into Durable Objects):

```
public/            static files, served directly by Cloudflare
  assets/          CSS, JavaScript (manche.js: depixelation shared by jeu.js and salon.js), images, sounds, Bootstrap
  _d/              details of the works (generated, read by the server only)
src/               the server (TypeScript, Hono framework)
  index.ts         entry point: security headers, solo game pages
  api.ts           solo game API (start of a round, answer check, result, image)
  partie.ts        solo game in progress (encrypted cookie) and its rules: timing, points, end of rounds
  tirage.ts        game settings and random draw of the works
  validation/      answer checking (typos, acronyms, numbered titles...)
  salon/           multiplayer: room rules (regles.ts), the Durable Object of a room (objet.ts), routes
  comptes/         accounts: rules and storage (logique.ts, objet.ts), sessions, Google / Discord / Twitch login, routes
  pages/           HTML of each page
  i18n/            texts in French and English
data/              the works (.csv.gz) and the Python scripts that built them
scripts/           build-data.ts: turns data/ into what the server uses
test/              tests (answer checking, solo and multiplayer rules, accounts)
```

- **Answers are checked by the server**, against every work of the category: an answer must point to the
  work to guess and to no other one. The titles are never in the page, and the image goes through the
  server so its address does not give the title away.
- **Points are computed by the server** from the time it measured, so they cannot be faked from the browser.
  Reloading the page resumes the round where it was (same timer, same lives).
- **The game in progress lives in a cookie** encrypted with AES-GCM.
- **Accounts** are needed to play. They live in one Durable Object with its SQLite database: passwords hashed
  with PBKDF2 (100,000 iterations), sessions stored as SHA-256 hashes of a random token kept in an HttpOnly
  cookie, login blocked for 15 minutes after 10 wrong passwords, forms only accepted from the site itself.
  Google / Discord / Twitch only give the account id and name (not the email). No email is sent yet, so a
  forgotten password can't be reset.
- **Strict security headers**: a Content Security Policy only lets the site's own scripts run (inline scripts need a
  per-page nonce), and images only come from the site and the three data sources.
- **Player stats** (Profile page) are recorded by the server on the account, for solo and multiplayer games.
- **Multiplayer rooms** are [Durable Objects](https://developers.cloudflare.com/durable-objects/) (one small
  instance per room code, free plan): they keep the room state and the players' WebSocket connections, run the
  rounds on the server clock (everyone sees the same image at the same time), check the answers and count the
  points. Connections use hibernation, so an idle room costs nothing; an empty room is deleted after an hour.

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
| `npm test` | runs the tests (answer verdicts that must not change, game rules, multiplayer rules) |
| `npm run typecheck` | checks the TypeScript types |
| `npm run build:data` | rebuilds `src/generated/` and `public/_d/` from `data/*.csv.gz` |

## Put it online (free)

The site is deployed by GitHub Actions (`.github/workflows/deploy.yml`) at every push on `main`: tests first,
then deployment to Cloudflare. It needs three secrets in the GitHub repository
(Settings > Secrets and variables > Actions > New repository secret):

| Secret | Where to find it |
|---|---|
| `CLOUDFLARE_ACCOUNT_ID` | [dash.cloudflare.com](https://dash.cloudflare.com) > Workers & Pages: "Account ID" on the right |
| `CLOUDFLARE_API_TOKEN` | My Profile > API Tokens > Create Token > template "Edit Cloudflare Workers" |
| `QULTURE_SECRET` | any long random text (key of the game cookie) |

Optional, for "Continue with Google / Discord / Twitch" (a service without keys is simply not offered):
`GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`, `DISCORD_CLIENT_ID` and `DISCORD_CLIENT_SECRET`,
`TWITCH_CLIENT_ID` and `TWITCH_CLIENT_SECRET`. Each service needs an app with this redirect URL
(and `http://localhost:8787/connexion/<service>/retour` to test locally):
`https://qulture.<your-subdomain>.workers.dev/connexion/<service>/retour` (`google`, `discord` or `twitch`).

| Service | Where to create the app |
|---|---|
| Google | [console.cloud.google.com](https://console.cloud.google.com) > APIs & Services > Credentials > OAuth client ID (Web application) |
| Discord | [discord.com/developers/applications](https://discord.com/developers/applications) > New Application > OAuth2 |
| Twitch | [dev.twitch.tv/console/apps](https://dev.twitch.tv/console/apps) > Register Your Application |

To test them locally, put the same keys in `.dev.vars`.

The site is then at `https://qulture.<your-subdomain>.workers.dev`.

To deploy by hand instead: `npx wrangler login`, then `npm run deploy`, and once `npx wrangler secret put SECRET`.

Free plan limits: 100,000 requests per day for the server (a full game uses about 60), static files unlimited;
Durable Objects (multiplayer): 100,000 requests per day, a WebSocket message counting as 1/20 of a request.

## Credits

Movie and TV series data and images from [TMDB](https://www.themoviedb.org) (this product uses the TMDB API but is not
endorsed or certified by TMDB). Video game data and covers from [IGDB](https://www.igdb.com). Anime from [MyAnimeList](https://myanimelist.net).
All images belong to their owners.

Code under the MIT license (see `LICENSE`).
