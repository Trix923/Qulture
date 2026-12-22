<h1>
  <a href="https://qulture.poper.workers.dev">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="docs/logo-sombre.png">
      <img src="docs/logo-clair.png" alt="Qulture" width="300">
    </picture>
  </a>
</h1>

A web quiz where an image (movie poster, game cover, flag, logo, album, book...) slowly depixelates, and you guess the title as fast as you can.

**Play:** https://qulture.poper.workers.dev (beta)

- Movies and TV series (TMDB), video games, anime (MyAnimeList), flags, football club crests, albums, books and esports team logos: the most popular of each, by level
- By default 10 rounds per game, 30 seconds and 3 lives per round, up to 1,000 points per round; the host can choose 5 to 20 rounds, 20 to 45 seconds and 1 to unlimited lives
- Every game is played in a room: alone, or share its link or 4-letter code and up to 10 players guess the same images live, with a chat, wrong answers shown to everyone, and a host who can kick, hand over the host role or lock the room; someone who joins during a game watches the current round and plays from the next one
- Public games: random players, a random category each game, starting on their own 20 seconds after the 2nd player arrives (late arrivals play from the next round)
- Filters: popularity, period, genres, and console families for video games
- Player accounts (email and password with email confirmation codes, or Google / Discord / Twitch, X ready) with a profile picture (uploaded, or taken from the service): stats follow the player on every device, public profiles for other players
- Typos, partial titles, alternative titles and acronyms are accepted ("gta 5", "fma brotherhood", "tf2")
- French and English, light and dark themes, works on phones (can be added to the home screen)
- Friends: add a player by username, from their profile or from a room; a Friends window (profile menu) shows who is online, in a room, away (15 minutes without activity) or offline, with a private chat; invite friends to your room (they get a "Join" pop-up)
- Profile stats: average score per round (out of 1,000), overall and per category, average time to find, ranking among all players, past games with the works of each one
- Number of people online in the menu (click it to see who), legal notice and privacy page

Started as a school project at Polytech Paris-Saclay.

## How it works

The site runs on [Cloudflare Workers](https://developers.cloudflare.com/workers/) (free plan), with no separate database to set up (accounts and rooms use the storage built into Durable Objects):

```
public/            static files, served directly by Cloudflare
  assets/          CSS, JavaScript (salon.js: the room; manche.js: depixelation, timer, hearts), images, sounds, Bootstrap
  _d/              details of the works (generated, read by the server only)
src/               the server (TypeScript, Hono framework)
  index.ts         entry point: security headers, simple pages
  presence.ts      people online (one in-memory Durable Object)
  tirage.ts        game settings and random draw of the works
  pages/legal.ts   legal notice and privacy page
  validation/      answer checking (typos, acronyms, numbered titles...)
  salon/           games: rules (regles.ts: rounds, points), the Durable Object of a room (objet.ts), routes
  comptes/         accounts: rules and storage (logique.ts, objet.ts), sessions, Google / Discord / Twitch login, routes
  pages/           HTML of each page
  i18n/            texts in French and English
data/              the works (.csv.gz) and the Python scripts that built them (rebuilt by the "Mise à jour des données" GitHub workflow)
scripts/           build-data.ts: turns data/ into what the server uses; alleger.ts: minifies the CSS and JavaScript (deployment only)
test/              tests (answer checking, game rules, accounts)
```

- **Answers are checked by the server**, against every work of the category: an answer must point to the
  work to guess and to no other one. The titles are never in the page, and the image goes through the
  server so its address does not give the title away.
- **Points are computed by the server** from the time it measured, so they cannot be faked from the browser.
  Reloading the page or losing the connection gives the player their place back (same round, score, lives).
- **Accounts** are needed to play. They live in one Durable Object with its SQLite database: passwords hashed
  with PBKDF2 (100,000 iterations), sessions stored as SHA-256 hashes of a random token kept in an HttpOnly
  cookie, login blocked for 15 minutes after 10 wrong passwords, forms only accepted from the site itself.
  Google / Discord / Twitch only give the account id and name (not the email). A forgotten
  password is reset with a link sent by email (if emails are set up, see below).
- **Strict security headers**: a Content Security Policy only lets the site's own scripts run (inline scripts need a
  per-page nonce), and images are only loaded from the site itself (the server relays those of the data sources).
- **Player stats** (Profile page) are recorded by the server on the account.
- **Friends** (requests, private chats, room invitations) are stored in the same accounts database; the pages
  ask for news every few seconds (no extra connection), and the presence object tells who is online or in a room.
- **Rooms** are [Durable Objects](https://developers.cloudflare.com/durable-objects/) (one small
  instance per room code, free plan): they keep the room state and the players' WebSocket connections, run the
  rounds on the server clock (everyone sees the same image at the same time), check the answers and count the
  points. Connections use hibernation, so an idle room costs nothing; an empty room is deleted after an hour.

## Run it locally

Requirements: [Node.js](https://nodejs.org) 22.19 or later.

```bash
npm install
# Secret key (signs the login cookies), in a .dev.vars file (not in Git). macOS / Linux:
echo "SECRET=$(node -e "console.log(require('crypto').randomBytes(32).toString('hex'))")" > .dev.vars
# Windows (PowerShell):
"SECRET=" + [guid]::NewGuid().ToString("N") + [guid]::NewGuid().ToString("N") | Out-File -Encoding ascii .dev.vars
npm run dev
```

Then open http://localhost:8787. `npm run dev` rebuilds the data, then restarts the server at every change in `src/`.

Other commands:

| Command | What it does |
|---|---|
| `npm test` | runs the tests (answer verdicts that must not change, game rules, accounts) |
| `npm run typecheck` | checks the TypeScript types |
| `npm run build:data` | rebuilds `src/generated/` and `public/_d/` from `data/*.csv.gz` |

## Put it online (free)

The site is deployed by GitHub Actions (`.github/workflows/deploy.yml`) at every push on `main`: tests first,
then the CSS and JavaScript are minified (in the workflow only: the code here stays readable) and deployed to Cloudflare. It needs three secrets in the GitHub repository
(Settings > Secrets and variables > Actions > New repository secret):

| Secret | Where to find it |
|---|---|
| `CLOUDFLARE_ACCOUNT_ID` | [dash.cloudflare.com](https://dash.cloudflare.com) > Workers & Pages: "Account ID" on the right |
| `CLOUDFLARE_API_TOKEN` | My Profile > API Tokens > Create Token > template "Edit Cloudflare Workers" |
| `QULTURE_SECRET` | any long random text (signs the login cookies) |

Optional, for "Continue with Google / Discord / Twitch / X" (a service without keys is simply not offered):
`GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`, `DISCORD_CLIENT_ID` and `DISCORD_CLIENT_SECRET`,
`TWITCH_CLIENT_ID` and `TWITCH_CLIENT_SECRET`, `X_CLIENT_ID` and `X_CLIENT_SECRET`. Each service needs an app with this redirect URL
(and `http://localhost:8787/connexion/<service>/retour` to test locally):
`https://qulture.<your-subdomain>.workers.dev/connexion/<service>/retour` (`google`, `discord`, `twitch` or `x`).

| Service | Where to create the app |
|---|---|
| Google | [console.cloud.google.com](https://console.cloud.google.com) > APIs & Services > Credentials > OAuth client ID (Web application) |
| Discord | [discord.com/developers/applications](https://discord.com/developers/applications) > New Application > OAuth2 |
| Twitch | [dev.twitch.tv/console/apps](https://dev.twitch.tv/console/apps) > Register Your Application |
| X | [console.x.com](https://console.x.com) > app > User authentication settings (OAuth 2.0, "Web App", confidential client). The X API is pay-per-use: each login reads `/2/users/me` and uses credits |

To test them locally, put the same keys in `.dev.vars`.

Optional, for emails — welcome, 6-digit confirmation codes (sign-up, new password, new email address), "Forgot
your password?", and a notice when the email address, password or
username changes or the account is deleted (sent with [Brevo](https://www.brevo.com), free plan: 300 emails a day).
The first deploy with these keys logs everyone out once, so that existing players get the welcome email when they
log back in:
`BREVO_CLE` (Brevo > SMTP & API > API Keys > Generate a new API key) and `BREVO_EXPEDITEUR` (the sender
address, validated in Brevo > Senders, Domains & Dedicated IPs > Senders). Without them, the page explains that
emails aren't available yet.

The site is then at `https://qulture.<your-subdomain>.workers.dev`.

To deploy by hand instead: `npx wrangler login`, then `npm run deploy`, and once `npx wrangler secret put SECRET`.

Free plan limits: 100,000 requests per day for the server, static files unlimited (an open tab
sends a presence signal every 5 seconds, so about 720 requests per hour, and every 20 seconds in the background);
Durable Objects (rooms and accounts): 100,000 requests per day, a WebSocket message counting as 1/20 of a request.

## Credits

Movie and TV series data and images from [TMDB](https://www.themoviedb.org) (this product uses the TMDB API but is not
endorsed or certified by TMDB). Video game data and covers from [IGDB](https://www.igdb.com). Anime from [MyAnimeList](https://myanimelist.net).
All images belong to their owners.

Code under the MIT license (see `LICENSE`).
