// Navigation sans recharger la page, pour que la musique d'ambiance ne se coupe pas d'une page à l'autre.
// Un clic sur un lien vers une page "simple" du site (accueil, FAQ, profil, compte, salons, connexion...)
// télécharge la nouvelle page et remplace seulement le contenu (<main>), le titre et les boutons de
// l'en-tête qui changent ; le lecteur de musique, lui, continue de jouer. L'adresse change comme avant
// (retour arrière compris).
// Seulement quand la musique du site joue : sinon (son coupé, page d'un salon...) la navigation est normale.
// En cas de souci (erreur, autre langue, page d'un salon), on retombe sur un chargement normal.

const QultureNavigation = (function () {
  const DOUCES = /^\/(?:faq|legal|credits|profil|compte|salon|connexion|inscription|mdp-oublie|joueur\/[^/]+)?\/?$/;
  // Scripts présents sur toutes les pages (déjà chargés) : les autres sont propres à une page
  const COMMUNS = ["bootstrap.bundle.min.js", "theme.js", "menu.js", "sons.js", "langue.js", "en-ligne.js", "navigation.js", "superposition.js", "notifs-amis.js"];
  const nonce = (document.querySelector("script[nonce]") || {}).nonce || "";
  const possible = Boolean(window.fetch && window.DOMParser && history.pushState);

  function douce(url) {
    return url.origin === location.origin && DOUCES.test(url.pathname);
  }
  function musiqueEnCours() {
    return typeof QultureSons !== "undefined" && QultureSons.ambianceDuSite && QultureSons.ambianceDuSite();
  }

  // Le lien peut-il être suivi sans recharger ?
  function accepte(href) {
    if (!possible || !musiqueEnCours() || !douce(new URL(location.href))) return false;
    const url = new URL(href, location.href);
    if (!douce(url)) return false;
    // Même page avec seulement une ancre (#...) : le navigateur s'en occupe
    if (url.pathname === location.pathname && url.search === location.search && url.hash) return false;
    return true;
  }

  // Exécute le script d'une page (dans un bloc { } : ses "const" ne gênent pas ceux d'une visite précédente)
  function executer(src) {
    return fetch(src, { credentials: "same-origin" })
      .then(function (r) { if (!r.ok) throw new Error(); return r.text(); })
      .then(function (code) {
        const s = document.createElement("script");
        s.nonce = nonce;
        s.textContent = "{\n" + code + "\n}";
        document.body.appendChild(s);
        s.remove();
      });
  }

  let enCours = 0;   // numéro de la dernière navigation demandée (un clic rapide annule la précédente)

  function aller(href, ajouter) {
    const numero = ++enCours;
    const url = new URL(href, location.href);
    return fetch(url.href, { credentials: "same-origin", headers: { Accept: "text/html" } })
      .then(function (r) {
        if (!r.ok || !(r.headers.get("Content-Type") || "").includes("text/html")) throw new Error("page");
        const finale = new URL(r.url);
        if (!douce(finale)) throw new Error("redirection");
        return r.text().then(function (html) { return { html: html, finale: finale }; });
      })
      .then(function (res) {
        if (numero !== enCours) return;
        const doc = new DOMParser().parseFromString(res.html, "text/html");
        const contenu = doc.getElementById("contenu");
        if (!contenu || doc.documentElement.lang !== document.documentElement.lang) throw new Error("page");
        // Site mis à jour depuis l'ouverture de la page (autre version du style et des scripts) : chargement
        // normal, pour avoir la nouvelle version (sinon la nouvelle page s'afficherait avec l'ancien style)
        const style = function (d) { const l = d.querySelector('link[href*="/assets/css/style.css"]'); return l ? l.getAttribute("href") : ""; };
        if (style(doc) !== style(document)) throw new Error("version");

        // En-tête : seuls changent le bouton Jouer, le profil (actif ou non), le logo (page actuelle) et le
        // lien de la langue (vers la même page dans l'autre langue)
        [".entete-jouer", ".entete-compte"].forEach(function (sel) {
          const ancien = document.querySelector(sel), nouveau = doc.querySelector(sel);
          if (ancien && nouveau) ancien.replaceWith(document.adoptNode(nouveau));
        });
        const logo = document.querySelector(".navbar-brand"), logo2 = doc.querySelector(".navbar-brand");
        if (logo && logo2) {
          if (logo2.hasAttribute("aria-current")) logo.setAttribute("aria-current", "page");
          else logo.removeAttribute("aria-current");
        }
        const langue = document.querySelector(".lien-langue"), langue2 = doc.querySelector(".lien-langue");
        if (langue && langue2) langue.setAttribute("href", langue2.getAttribute("href"));
        // Menu du téléphone ouvert : on le referme
        const menu = document.getElementById("menu-entete");
        if (menu && menu.classList.contains("show") && window.bootstrap) bootstrap.Collapse.getOrCreateInstance(menu).hide();

        document.title = doc.title;
        document.getElementById("contenu").replaceWith(document.adoptNode(contenu));
        if (ajouter) history.pushState({ douce: true }, "", sansMessage(res.finale.href));
        if (res.finale.hash) {
          const cible = document.getElementById(decodeURIComponent(res.finale.hash.slice(1)));
          if (cible) cible.scrollIntoView(); else window.scrollTo(0, 0);
        } else {
          window.scrollTo(0, 0);
        }

        // Scripts propres à la nouvelle page, dans l'ordre
        const scripts = Array.from(doc.querySelectorAll("body script[src]"))
          .map(function (s) { return s.getAttribute("src"); })
          .filter(function (src) { return COMMUNS.indexOf(src.split("?")[0].split("/").pop()) === -1; });
        return scripts.reduce(function (suite, src) {
          return suite.then(function () { return executer(src); });
        }, Promise.resolve());
      })
      .catch(function () {
        // Quelque chose a échoué : chargement normal de la page
        if (numero === enCours) location.href = url.href;
      });
  }

  // Clics sur les liens qui ne font pas de bruit (les autres passent par sons.js, qui appelle suivre())
  document.addEventListener("click", function (e) {
    if (e.defaultPrevented || e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
    const lien = e.target.closest && e.target.closest("a[href]");
    if (!lien || lien.target === "_blank" || lien.hasAttribute("download") || lien.classList.contains("lien-langue")) return;
    if (!accepte(lien.href)) return;
    e.preventDefault();
    aller(lien.href, true);
  });

  // Messages "?ok=..." / "?erreur=..." : affichés une fois, puis retirés de l'adresse (pas revus en rafraîchissant)
  function sansMessage(href) {
    const u = new URL(href, location.href);
    u.searchParams.delete("ok");
    u.searchParams.delete("erreur");
    return u.pathname + u.search + u.hash;
  }

  // Retour arrière / avant
  if (possible) {
    history.replaceState({ douce: true }, "", sansMessage(location.href));
    window.addEventListener("popstate", function (e) {
      if (!e.state || !e.state.douce) return;
      if (douce(new URL(location.href))) aller(location.href, false);
      else location.reload();
    });
  }

  // Quitter un salon (page qui n'est pas "simple") vers une page simple, la playlist du site jouant : sans recharger
  function peut_quitter(href) {
    return possible && musiqueEnCours() && douce(new URL(href, location.href));
  }

  // sons.js : suivre(lien) renvoie true si la page s'ouvre sans recharger
  return {
    suivre: function (href) {
      if (!accepte(href)) return false;
      aller(href, true);
      return true;
    },
    peut_quitter: peut_quitter,
    quitter: function (href) {
      if (!peut_quitter(href)) return false;
      aller(href, true);
      return true;
    },
  };
})();
