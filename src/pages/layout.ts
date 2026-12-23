// Cadre commun des pages : <head>, barre de navigation, pied de page avec les crédits, scripts.

import type { Joueur } from "../comptes/logique";
import { textes_js, type Traduire } from "../i18n";
import type { Langue } from "../types";
import assets from "../generated/assets.json";

// Échappe un texte venant des données avant de le mettre dans le HTML
export function esc(texte: string | number | null | undefined): string {
  return String(texte ?? "")
    .replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;").replaceAll("'", "&#39;");
}

// Photo de profil d'un joueur (ronde), ou une silhouette grise s'il n'en a pas
const SILHOUETTE = `<svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><circle cx="8" cy="5.6" r="2.9"/><path d="M2.6 14.2c.4-3 2.6-4.8 5.4-4.8s5 1.8 5.4 4.8z"/></svg>`;
export function avatar(photo: string | null | undefined, taille: number, classe = ""): string {
  const style = `width: ${taille}px; height: ${taille}px;`;
  return photo && /^[0-9a-f]{24}$/.test(photo)
    ? `<img class="avatar ${classe}" src="/photo/${photo}" alt="" width="${taille}" height="${taille}" style="${style}">`
    : `<span class="avatar avatar-vide ${classe}" style="${style}">${SILHOUETTE}</span>`;
}

// Adresse d'un fichier statique avec la version des fichiers : quand un fichier change, son adresse change,
// et le navigateur prend la nouvelle version au lieu de garder l'ancienne en cache
export const v = (chemin: string) => `/assets/${chemin}?v=${assets.version}`;

export type Page = "accueil" | "salon" | "faq" | "profil" | "amis" | "credits" | null;

export interface Cadre {
  t: Traduire;
  langue: Langue;
  titre?: string;               // titre de l'onglet
  page: Page;                   // lien du menu à surligner
  url: URL;                     // adresse de la page, pour la pastille FR / EN
  scripts?: string[];           // scripts de la page (dans assets/js)
  nonce: string;                // autorise le script écrit dans la page (politique de sécurité, voir index.ts)
  joueur?: Joueur | null;       // joueur connecté (menu : son pseudo, sinon "Connexion")
  contenu: string;              // HTML de la page
}

// Fond animé : des "pixels" en 3D et quelques petits logos Qulture (contour et tranche noirs, comme les boutons) qui montent du bas de l'écran
// en dérivant un peu, apparaissent puis s'effacent. Position, taille, couleur, durée et départ tirés au
// hasard à chaque chargement (départ négatif : l'animation a déjà commencé, le fond n'est jamais vide).
const hasard = (min: number, max: number) => min + Math.floor(Math.random() * (max - min + 1));
const TEINTES_PIXELS = ["orange", "orange", "orange", "sable", "creme"];
function pixels_fond(): string {
  let html = "";
  for (let i = 0; i < 22; i++) {
    // 1 sur 4 : un petit logo Qulture (le "Q"), qui monte avec les pixels
    const logo = i % 4 === 3;
    const taille = logo ? hasard(22, 38) : hasard(10, 30);
    const classe = logo ? "pixel-logo" : "pixel-" + TEINTES_PIXELS[hasard(0, TEINTES_PIXELS.length - 1)];
    html += `<span class="${classe}" style="--x: ${hasard(1, 97)}%; ` +
      `--taille: ${taille}px; --tranche: ${Math.max(3, Math.round(taille / 6))}px; --derive: ${hasard(-60, 60)}px; ` +
      `--duree: ${hasard(22, 42)}s; --depart: -${hasard(0, 42)}s; --opacite: ${hasard(30, 60) / 100};"></span>`;
  }
  return html;
}

export function cadre({ t, langue, titre, page, url, scripts = [], nonce, joueur = null, contenu }: Cadre): string {
  const autre = langue === "fr" ? "en" : "fr";
  // Pastille FR / EN : la même page, avec ?lang=... (les autres paramètres sont gardés)
  const params = new URLSearchParams(url.search);
  params.set("lang", autre);
  const lien_langue = url.pathname + "?" + params.toString();
  const aide_langue = autre === "en" ? "Switch to English" : "Passer en français";
  return `<!doctype html>
<html lang="${langue}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${esc(titre ? "Qulture – " + titre : "Qulture")}</title>
  <meta name="description" content="${esc(t("meta.description"))}">
  <meta name="theme-color" content="#ea8909">
  <!-- Aperçu quand on partage un lien (Discord, WhatsApp, réseaux sociaux...) -->
  <meta property="og:type" content="website">
  <meta property="og:site_name" content="Qulture">
  <meta property="og:title" content="${esc(titre ? "Qulture – " + titre : "Qulture")}">
  <meta property="og:description" content="${esc(t("meta.description"))}">
  <meta property="og:image" content="${url.origin}${v("img/partage.png")}">
  <meta property="og:image:width" content="1200">
  <meta property="og:image:height" content="630">
  <meta property="og:locale" content="${langue === "en" ? "en_US" : "fr_FR"}">
  <meta name="twitter:card" content="summary_large_image">
  <link rel="icon" href="${v("img/favicon.svg")}" type="image/svg+xml">
  <!-- Ajouter à l'écran d'accueil (téléphone) : nom, couleurs et icônes -->
  <link rel="manifest" href="/manifest.webmanifest">
  <link rel="apple-touch-icon" href="/assets/img/apple-touch-icon.png">
  <link href="/assets/vendor/bootstrap/css/bootstrap.min.css" rel="stylesheet">
  <link href="${v("css/style.css")}" rel="stylesheet">
  <script nonce="${nonce}">
    // Choisit le thème AVANT l'affichage (évite un flash blanc) :
    // le choix mémorisé, sinon celui du système de l'utilisateur.
    (function () {
      var theme = null;
      try { theme = localStorage.getItem("theme"); } catch (e) {}
      if (theme !== "light" && theme !== "dark") {
        theme = window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
      }
      document.documentElement.setAttribute("data-bs-theme", theme);
    })();

    // Textes utilisés par les scripts JS, dans la langue de la page (clés "js.xxx" de src/i18n/fr.json)
    //   T("jeu.bien_joue")  ->  "Bien joué !"
    //   T("jeu.trouve_en", { temps: "4,2" })  ->  "Trouvé en 4,2 s."   ({temps} est remplacé)
    const QULTURE_LANGUE = "${langue}";
    const QULTURE_TEXTES = ${textes_js(langue)};
    function T(cle, valeurs) {
      let texte = QULTURE_TEXTES[cle] || cle;
      for (const nom in (valeurs || {})) {
        texte = texte.split("{" + nom + "}").join(valeurs[nom]);
      }
      return texte;
    }
  </script>
</head>
<body class="d-flex flex-column min-vh-100">
  <!-- Fond animé, sur toutes les pages : des pixels en 3D qui montent doucement (style.css, .fond-pixels) -->
  <div class="fond-pixels" aria-hidden="true">${pixels_fond()}</div>

  <!-- Lien invisible, visible au clavier (Tab) : accessibilité -->
  <a class="visually-hidden-focusable p-2" href="#contenu">${t("nav.aller_contenu")}</a>

  <!-- En-tête : le logo (accueil) ; la langue, le thème et le son ; le morceau en cours ; à droite le bouton
       Jouer, les personnes en ligne et le profil. Sur téléphone et tablette : le logo, Jouer et un bouton menu
       (trois traits) qui déplie le reste sous l'en-tête. -->
  <nav class="navbar bg-body-tertiary border-bottom sticky-top">
    <div class="container entete">
        <!-- Le logo sert de "Q" : le lecteur d'écran lit "Q" + "ulture" = "Qulture" -->
        <a class="navbar-brand d-flex align-items-center fw-bold fs-3" href="/" title="${t("nav.accueil")}"${page === "accueil" ? ' aria-current="page"' : ""}>
          <img src="${v("img/Logo_qulture.svg")}" alt="Q" class="logo" width="38" height="35">
          <span>ulture</span>
          <span class="visually-hidden"> – ${t("nav.accueil")}</span>
        </a>

          <!-- Personnes en ligne (assets/js/en-ligne.js) : caché tant que le nombre n'est pas connu.
               Un clic ouvre la liste des pseudos (joueurs connectés seulement). -->
          <div class="dropdown entete-en-ligne d-none" id="en-ligne">
            <button class="en-ligne" type="button" data-bs-toggle="dropdown" aria-expanded="false" title="${t("nav.en_ligne_aide")}"
                    data-un="${t("nav.en_ligne_un")}" data-plusieurs="${t("nav.en_ligne")}">
              <span class="point-en-ligne" aria-hidden="true"></span><span id="en-ligne-texte"></span>
            </button>
            <div class="dropdown-menu liste-en-ligne" id="liste-en-ligne"
                 data-connexion="${t("nav.en_ligne_connexion")}" data-visiteurs="${t("nav.en_ligne_visiteurs")}"
                 data-visiteur="${t("nav.en_ligne_visiteur")}" data-chargement="${t("nav.en_ligne_chargement")}"
                 data-erreur="${t("nav.en_ligne_erreur")}"></div>
          </div>
          <!-- Le dernier nombre connu s'affiche TOUT DE SUITE (sans attendre le serveur) : la pastille ne
               disparaît pas puis ne réapparaît pas à chaque changement de page -->
          <script nonce="${nonce}">
            (function () {
              try {
                var d = JSON.parse(localStorage.getItem("en-ligne") || "null");
                if (!d || typeof d.n !== "number" || Date.now() - d.quand > 180000) return;
                var b = document.querySelector("#en-ligne button");
                var m = (d.n > 1 ? b.dataset.plusieurs : b.dataset.un).split("{n}");
                var z = document.getElementById("en-ligne-texte");
                z.textContent = "";
                var a = document.createElement("span"); a.textContent = m[0]; a.className = "en-ligne-libelle";
                var c = document.createElement("span"); c.textContent = d.n;
                var e = document.createElement("span"); e.textContent = m[1] || ""; e.className = "en-ligne-libelle";
                z.append(a, c, e);
                document.getElementById("en-ligne").classList.remove("d-none");
              } catch (e) {}
            })();
          </script>

          <!-- Jouer : bouton rond (pilule) avec le triangle "lecture" ; enfoncé sur les pages du jeu -->
          <a class="btn btn-sm btn-primary bouton-jouer entete-jouer${page === "salon" ? " active" : ""}" href="/salon"${page === "salon" ? ' aria-current="page"' : ""}>
            <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4.5 2.6v10.8a.6.6 0 0 0 .9.5l8.6-5.4a.6.6 0 0 0 0-1L5.4 2.1a.6.6 0 0 0-.9.5z"/></svg>
            <span>${t("nav.jouer")}</span>
          </a>

          <!-- Menu (téléphone et tablette) : déplie la langue, le thème, le son, les personnes en ligne et le profil -->
          <button class="bouton-menu" type="button" data-bs-toggle="collapse" data-bs-target="#menu-entete"
                  aria-controls="menu-entete" aria-expanded="false" aria-label="${t("nav.menu")}" title="${t("nav.menu")}">
            <span class="traits" aria-hidden="true"><span></span><span></span><span></span></span>
          </button>

        <!-- Sur grand écran, ce bloc s'efface (display: contents) : ses éléments se rangent dans la ligne -->
        <div class="collapse menu-entete" id="menu-entete">
          <!-- Réglages : langue, thème, son (et le morceau en cours) -->
          <div class="d-flex align-items-center gap-2 entete-reglages">
          <!-- Langue : deux drapeaux dans une pastille, la langue ACTUELLE est en couleur et cerclée d'orange.
               Un clic fait faire un demi-tour à la pastille (comme le bouton jour / nuit) puis passe à l'autre langue. -->
          <a class="lien-langue" href="${esc(lien_langue)}" hreflang="${autre}" lang="${autre}"
             aria-label="${aide_langue}" title="${aide_langue}">
            <span class="langue-icones">
              <img class="drapeau${langue === "fr" ? " actif" : ""}" src="${v("img/drapeau-fr.png")}" alt="" width="26" height="26">
              <img class="drapeau${langue === "en" ? " actif" : ""}" src="${v("img/drapeau-en.png")}" alt="" width="26" height="26">
            </span>
          </a>

          <!-- Bouton jour / nuit (géré par assets/js/theme.js) -->
          <button id="bouton-theme" class="bouton-theme" type="button" aria-label="${t("theme.changer")}" title="${t("theme.changer")}">
            <span class="theme-icones">
              <span class="theme-item theme-item-soleil"><img class="theme-soleil" src="${v("img/soleil.png")}" alt="" width="20" height="20"></span>
              <span class="theme-item theme-item-lune"><img class="theme-lune" src="${v("img/lune.png")}" alt="" width="13" height="20"></span>
            </span>
          </button>

          <!-- Son (géré par assets/js/sons.js) : le bouton coupe / remet le son ; le curseur de volume
               s'ouvre à sa droite au survol (ou au clavier, quand le bouton a le focus), l'icône ne bouge pas -->
          <div class="controle-son">
            <button id="bouton-son" class="bouton-son" type="button" aria-label="${t("js.son.couper")}" title="${t("js.son.couper")}" aria-pressed="false">
              <span class="son-item">
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path class="haut-parleur" d="M3 9h4l5-4v14l-5-4H3z"/>
                  <path class="ondes" d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13"/>
                  <path class="croix" d="M16 9l6 6M22 9l-6 6"/>
                </svg>
              </span>
            </button>
            <input type="range" id="volume-son" class="volume-son" min="0" max="100" step="1" value="50"
                   aria-label="${t("son.volume")}">
            <!-- Grand écran : le morceau en cours, dans la même pastille ovale que le son -->
            <span class="musique-en-cours musique-pastille d-none" aria-live="off">
              <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M6 12.5a2 2 0 1 1-1-1.73V3.6l8-1.6v8.5a2 2 0 1 1-1-1.73V4.2L6 5.4z"/></svg>
              <span class="morceau-texte"><span class="morceau-titre"></span> <span class="morceau-auteur"></span></span>
            </span>
          </div>
          </div>

      <!-- Morceau en cours (musique d'ambiance, rempli par assets/js/sons.js) : titre et auteur -->
      <span class="musique-en-cours d-none" id="musique-en-cours" aria-live="off">
            <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M6 12.5a2 2 0 1 1-1-1.73V3.6l8-1.6v8.5a2 2 0 1 1-1-1.73V4.2L6 5.4z"/></svg>
            <span class="morceau-texte"><span class="morceau-titre"></span> <span class="morceau-auteur"></span></span>
      </span>

          <!-- Tout à droite : bouton de connexion, ou, connecté, bouton du profil (pseudo) qui ouvre un petit
               menu : Profil (statistiques), Amis, Mon compte, Se déconnecter -->
          ${joueur ? `
          <div class="dropdown entete-compte">
            <button class="btn btn-sm btn-contour bouton-profil dropdown-toggle${page === "profil" ? " active" : ""}" type="button"
                    data-bs-toggle="dropdown" aria-expanded="false" aria-label="${t("nav.profil")} : ${esc(joueur.pseudo)}">
              ${avatar(joueur.photo, 24)}
              <span class="pseudo-menu">${esc(joueur.pseudo)}</span>
              <!-- Messages d'amis pas lus, demandes d'ami (assets/js/notifs-amis.js) -->
              <span class="pastille-compte d-none" id="pastille-amis" aria-hidden="true"></span>
            </button>
            <ul class="dropdown-menu dropdown-menu-end">
              <li><a class="dropdown-item${page === "profil" ? " active" : ""}" href="/profil"${page === "profil" ? ' aria-current="page"' : ""}>${t("nav.profil")}</a></li>
              <li><a class="dropdown-item d-flex align-items-center gap-2" href="/amis">${t("nav.amis")}<span class="badge pastille-non-lus ms-auto d-none" id="pastille-amis-menu"></span></a></li>
              <li><a class="dropdown-item" href="/compte">${t("nav.mon_compte")}</a></li>
              <li><hr class="dropdown-divider"></li>
              <li>
                <form method="post" action="/deconnexion">
                  <button type="submit" class="dropdown-item">${t("compte.se_deconnecter")}</button>
                </form>
              </li>
            </ul>
          </div>` : `
          <a class="btn btn-sm btn-primary entete-compte" href="/connexion">${t("nav.connexion")}</a>`}
        </div>
    </div>
  </nav>

  <!-- Pages secondaires (profil, compte, FAQ, mentions légales) ouvertes PAR-DESSUS la page actuelle
       (assets/js/superposition.js) -->
  <div class="modal fade" id="superposition" tabindex="-1" aria-labelledby="titre-superposition" aria-hidden="true">
    <div class="modal-dialog modal-xl modal-dialog-scrollable modal-fullscreen-lg-down">
      <div class="modal-content modale-qulture superposition-fenetre">
        <h2 class="visually-hidden" id="titre-superposition"></h2>
        <button type="button" class="bouton-fermer" data-bs-dismiss="modal" aria-label="${t("nav.fermer")}" title="${t("nav.fermer")}">
          <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 3.5l9 9M12.5 3.5l-9 9"/></svg>
        </button>
        <div class="modal-body p-0" id="superposition-corps"></div>
      </div>
    </div>
  </div>

  <main id="contenu" class="flex-grow-1">
${contenu}
  </main>

  <!-- Pied de page : une seule ligne (FAQ, mentions légales, crédits, GitHub, signaler un bug). Les crédits des données (obligatoires :
       conditions d'utilisation de TMDB, IGDB, MyAnimeList et Wikidata) sont sur la page /credits, ouverte par-dessus
       la page actuelle (assets/js/superposition.js). -->
  <footer class="pied border-top py-2 mt-5">
    <div class="container d-flex flex-wrap justify-content-between align-items-center gap-3 pied-contenu">
      <!-- À gauche : le logo de l'en-tête (Q + "ulture") et "© 2026", dans la même pastille crème en 3D -->
      <a class="pied-marque" href="/" title="${t("nav.accueil")}">
        <img src="${v("img/Logo_qulture.svg")}" alt="Q" class="pied-q" width="20" height="18"><span class="pied-ulture">ulture</span>
        <span class="pied-annee">&copy; 2026</span>
      </a>
      <!-- Liens : de petites pastilles en 3D, comme les boutons du site -->
      <nav class="d-flex flex-wrap gap-2 pied-liens" aria-label="${t("pied.liens")}">
        <a href="/faq" class="pastille-pied"${page === "faq" ? ' aria-current="page"' : ""}>${t("nav.faq")}</a>
        <a href="/legal" class="pastille-pied">${t("pied.legal")}</a>
        <a href="/credits" class="pastille-pied"><img src="${v("img/credits.png")}" alt="" width="15" height="15">${t("pied.credits")}</a>
        <a href="https://github.com/Trix923/Qulture" target="_blank" rel="noopener" class="pastille-pied">
          <svg viewBox="0 0 16 16" width="16" height="16" fill="currentColor" aria-hidden="true"><path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z"/></svg>
          GitHub <span aria-hidden="true">&#8599;</span><span class="visually-hidden">${t("pied.nouvel_onglet")}</span>
        </a>
        <a href="https://github.com/Trix923/Qulture/issues/new" target="_blank" rel="noopener" class="pastille-pied">
          ${t("pied.bug")} <span aria-hidden="true">&#8599;</span><span class="visually-hidden">${t("pied.nouvel_onglet")}</span>
        </a>
        <!-- Version du site (pas un lien) -->
        <span class="version-site" title="${t("pied.version_aide")}">${t("pied.version")}</span>
      </nav>
    </div>
  </footer>

  <script src="/assets/vendor/bootstrap/js/bootstrap.bundle.min.js"></script>
  <script src="${v("js/theme.js")}"></script>
  <script src="${v("js/menu.js")}"></script>
  <script src="${v("js/sons.js")}"></script>
  <script src="${v("js/langue.js")}"></script>
  <script src="${v("js/en-ligne.js")}"></script>
  <script src="${v("js/navigation.js")}"></script>
  <script src="${v("js/superposition.js")}"></script>
${joueur ? `  <div class="toast-container position-fixed bottom-0 end-0 p-3 notifs-amis" id="notifs-amis" aria-live="polite"></div>
` : ""}  <!-- (même pas connecté : on peut se connecter sans recharger la page, voir navigation.js) -->
  <script src="${v("js/notifs-amis.js")}"></script>
${scripts.map((s) => `  <script src="${v("js/" + s)}"></script>`).join("\n")}
</body>
</html>`;
}

// Page des crédits (/credits) : une carte par catégorie (source des données et des images, mentions
// obligatoires), une carte pour les outils du site, une pour les musiques, puis les droits des images
export const page_credits = (t: Traduire) => `
<section class="container py-5 credits">
  <h1 class="fw-bold mb-4">${t("pied.credits")}</h1>
        <div class="row g-3">
          <div class="col-md-6 col-lg-3">
            <section class="credit h-100">
              <h2 class="credit-titre">${t("pied.credits_films_titre")}</h2>
              <p>${t("pied.credits_films")}</p>
            </section>
          </div>
          <div class="col-md-6 col-lg-3">
            <section class="credit h-100">
              <h2 class="credit-titre">${t("pied.credits_jeux_titre")}</h2>
              <p>${t("pied.credits_jeux")}</p>
            </section>
          </div>
          <div class="col-md-6 col-lg-3">
            <section class="credit h-100">
              <h2 class="credit-titre">${t("pied.credits_animes_titre")}</h2>
              <p>${t("pied.credits_animes")}</p>
            </section>
          </div>
          <div class="col-md-6 col-lg-3">
            <section class="credit h-100">
              <h2 class="credit-titre">${t("pied.credits_autres_titre")}</h2>
              <p>${t("pied.credits_autres")}</p>
            </section>
          </div>
          <div class="col-md-6 col-lg-3">
            <section class="credit h-100">
              <h2 class="credit-titre">${t("pied.credits_site_titre")}</h2>
              <p>${t("pied.credits_site")}</p>
            </section>
          </div>
          <div class="col-md-6 col-lg-3">
            <section class="credit h-100">
              <h2 class="credit-titre">${t("pied.credits_musique_titre")}</h2>
              <p>${t("pied.credits_musique")}</p>
            </section>
          </div>
        </div>
        <p class="credit-droits">${t("pied.credits_droits")}</p>
</section>`;
