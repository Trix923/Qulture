// Pages secondaires en superposition : le profil, le compte, la FAQ et les mentions légales s'ouvrent dans
// une grande fenêtre PAR-DESSUS la page actuelle, sans la quitter (par exemple : changer sa photo de profil
// pendant qu'on attend dans un salon, puis revenir à la partie en fermant la fenêtre).
// La page est téléchargée, et seul son contenu (<main>) est mis dans la fenêtre, avec ses scripts. Les liens
// vers une autre page secondaire restent dans la fenêtre ; les formulaires (pseudo, mot de passe...) y sont
// envoyés aussi. Un lien vers une autre page ferme la fenêtre et suit son cours normal.

const QultureSuperposition = (function () {
  const SECONDAIRES = /^\/(?:profil|compte|amis|faq|legal|credits|mdp-oublie|joueur\/[^/]+)\/?$/;
  const COMMUNS = ["bootstrap.bundle.min.js", "theme.js", "menu.js", "sons.js", "langue.js", "en-ligne.js", "navigation.js", "superposition.js", "notifs-amis.js"];
  const modale = document.getElementById("superposition");
  const corps = document.getElementById("superposition-corps");   // le corps de la fenêtre (c'est lui qui défile)
  const titre = document.getElementById("titre-superposition");
  const nonce = (document.querySelector("script[nonce]") || {}).nonce || "";
  if (!modale || !corps || !window.fetch || !window.DOMParser || !window.bootstrap) {
    return { ouvrir: function (href) { location.href = href; } };
  }
  const fenetre = bootstrap.Modal.getOrCreateInstance(modale);

  // Page secondaire, et pas celle qu'on a déjà sous les yeux (sinon : navigation normale)
  function secondaire(url) {
    return url.origin === location.origin && SECONDAIRES.test(url.pathname) && url.pathname !== location.pathname;
  }

  // Script d'une page, dans un bloc { } (ses "const" ne gênent pas ceux d'une ouverture précédente)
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

  // Version des fichiers du site (le ?v=... de la feuille de style)
  function version(d) {
    const l = d.querySelector('link[href*="/assets/css/style.css"]');
    return l ? l.getAttribute("href") : "";
  }

  function nouveau_style(d) {
    const ancien = document.querySelector('link[href*="/assets/css/style.css"]');
    const lien = d.querySelector('link[href*="/assets/css/style.css"]');
    if (!ancien || !lien) return;
    const nouveau = document.createElement("link");
    nouveau.rel = "stylesheet";
    nouveau.href = lien.getAttribute("href");
    nouveau.onload = function () { ancien.remove(); };   // l'ancienne reste jusque-là : pas de page sans style
    ancien.after(nouveau);
  }

  let numero = 0;
  function ouvrir(href, options) {
    const n = ++numero;
    return fetch(href, Object.assign({ credentials: "same-origin", headers: { Accept: "text/html" } }, options || {}))
      .then(function (r) {
        const finale = new URL(r.url || href, location.href);
        // Arrivée ailleurs (compte supprimé, page d'erreur...) : on y va normalement
        if (!r.ok || !secondaire(finale) || !(r.headers.get("Content-Type") || "").includes("text/html")) {
          location.href = finale.href;
          return;
        }
        return r.text().then(function (html) {
          if (n !== numero) return;
          const doc = new DOMParser().parseFromString(html, "text/html");
          const contenu = doc.getElementById("contenu");
                  if (!contenu) { location.href = finale.href; return; }
          // Site mis à jour depuis l'ouverture de la page : la nouvelle feuille de style remplace l'ancienne
          // (la fenêtre s'ouvre quand même par-dessus la page, avec le bon style)
          if (version(doc) !== version(document)) nouveau_style(doc);
          corps.replaceChildren.apply(corps, Array.from(contenu.childNodes).map(function (noeud) { return document.adoptNode(noeud); }));
          titre.textContent = doc.title;
          // Page faite d'une seule colonne étroite (FAQ, mentions légales, mot de passe oublié...) : une fenêtre
          // moins large, que la colonne remplit ; les pages en grille (profil, compte, crédits) gardent la grande
          const etroite = Boolean(corps.querySelector(".col-lg-8, .page-legale, .carte-compte"));
          const dialogue = modale.querySelector(".modal-dialog");
          dialogue.classList.toggle("modal-lg", etroite);
          dialogue.classList.toggle("modal-xl", !etroite);
          modale.classList.toggle("superposition-etroite", etroite);
          // Le pseudo ou la photo ont pu changer (page Mon compte) : le bouton du profil de l'en-tête suit
          const compte = document.querySelector(".entete-compte"), compte2 = doc.querySelector(".entete-compte");
          if (compte && compte2) {
            // (la page téléchargée est le profil ou le compte : son bouton y est "enfoncé" ; ici, non)
            compte2.querySelectorAll(".active, .show").forEach(function (e) { e.classList.remove("active", "show"); });
            compte2.querySelectorAll("[aria-current]").forEach(function (e) { e.removeAttribute("aria-current"); });
            compte2.querySelectorAll("[aria-expanded]").forEach(function (e) { e.setAttribute("aria-expanded", "false"); });
            compte.replaceWith(document.adoptNode(compte2));
          }
          fenetre.show();
          corps.scrollTop = 0;
          modale.querySelector(".modal-body").scrollTop = 0;
          const scripts = Array.from(doc.querySelectorAll("body script[src]"))
            .map(function (s) { return s.getAttribute("src"); })
            .filter(function (src) { return COMMUNS.indexOf(src.split("?")[0].split("/").pop()) === -1; });
          return scripts.reduce(function (suite, src) { return suite.then(function () { return executer(src); }); }, Promise.resolve());
        });
      })
      .catch(function () { if (n === numero) location.href = href; });
  }

  // Fenêtre fermée : on vide son contenu (les scripts de la page s'arrêtent)
  modale.addEventListener("hidden.bs.modal", function () { corps.replaceChildren(); });

  function fermer_menus(element) {
    const menu = element.closest(".dropdown");
    const bouton = menu && menu.querySelector("[data-bs-toggle='dropdown']");
    if (bouton) bootstrap.Dropdown.getOrCreateInstance(bouton).hide();
    const entete = document.getElementById("menu-entete");
    if (entete && entete.classList.contains("show")) bootstrap.Collapse.getOrCreateInstance(entete).hide();
  }

  // Clics (phase de capture : avant la navigation sans rechargement et la confirmation du salon)
  document.addEventListener("click", function (e) {
    if (e.defaultPrevented || e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
    const lien = e.target.closest && e.target.closest("a[href]");
    if (!lien || lien.target === "_blank" || lien.hasAttribute("download") || lien.classList.contains("lien-langue")) return;
    const url = new URL(lien.href, location.href);
    if (url.origin === location.origin && url.pathname === new URL(location.href).pathname && url.hash) return;
    if (secondaire(url)) {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (typeof QultureSons !== "undefined") QultureSons.jouer("clic");
      fermer_menus(lien);
      ouvrir(url.href);
    } else if (modale.contains(lien)) {
      fenetre.hide();   // un lien vers une autre page : la fenêtre se ferme, le lien suit son cours
    }
  }, true);

  // Formulaires de la fenêtre (pseudo, mot de passe, adresse...) : envoyés sans quitter la page
  document.addEventListener("submit", function (e) {
    const f = e.target;
    // (formulaires gérés par le script de leur page, comme ceux de la fenêtre Amis : data-js)
    if (!modale.contains(f) || f.hasAttribute("data-js")) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (typeof QultureSons !== "undefined") QultureSons.jouer("clic");
    let donnees;
    try { donnees = new FormData(f, e.submitter); } catch (x) { donnees = new FormData(f); }
    if ((f.getAttribute("method") || "get").toLowerCase() === "post") {
      ouvrir(f.action, { method: "POST", body: donnees });
    } else {
      const url = new URL(f.action, location.href);
      url.search = new URLSearchParams(donnees).toString();
      ouvrir(url.href);
    }
  }, true);

  return { ouvrir: ouvrir, dedans: function (element) { return modale.contains(element); } };
})();
