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

  // Feuille de style de la page téléchargée, si elle a changé (site mis à jour) : elle remplace l'ancienne,
  // gardée jusqu'à ce que la nouvelle soit chargée (pas de page sans style entre les deux)
  function nouveau_style(d) {
    const ancien = document.querySelector('link[href*="/assets/css/style.css"]');
    const lien = d.querySelector('link[href*="/assets/css/style.css"]');
    if (!ancien || !lien || ancien.getAttribute("href") === lien.getAttribute("href")) return;
    const nouveau = document.createElement("link");
    nouveau.rel = "stylesheet";
    nouveau.href = lien.getAttribute("href");
    nouveau.onload = function () { ancien.remove(); };
    ancien.after(nouveau);
  }

  // Scripts propres à la page téléchargée d, dans l'ordre
  function scripts_page(d) {
    return Array.from(d.querySelectorAll("body script[src]"))
      .map(function (s) { return s.getAttribute("src"); })
      .filter(function (src) { return COMMUNS.indexOf(src.split("?")[0].split("/").pop()) === -1; });
  }
  function executer_scripts(d) {
    return scripts_page(d).reduce(function (suite, src) {
      return suite.then(function () { return executer(src); });
    }, Promise.resolve());
  }

  let enCours = 0;   // numéro de la dernière navigation demandée (un clic rapide annule la précédente)

  // Fenêtre (modale) de la page quittée encore ouverte (ex. : "Quitter le salon ?" confirmé par le retour
  // arrière) : son fond gris et le blocage du défilement partent avec elle
  function fermer_modales() {
    const contenu = document.getElementById("contenu");
    if (!contenu || !contenu.querySelector(".modal.show")) return;
    contenu.querySelectorAll(".modal.show").forEach(function (m) {
      const f = window.bootstrap && bootstrap.Modal.getInstance(m);
      if (f) f.dispose();
    });
    document.querySelectorAll(".modal-backdrop").forEach(function (b) { b.remove(); });
    document.body.classList.remove("modal-open");
    document.body.style.removeProperty("overflow");
    document.body.style.removeProperty("padding-right");
  }

  // Remplace un morceau de la page. Bootstrap garde en mémoire les menus et fenêtres qu'il a ouverts tant qu'on ne
  // l'en libère pas : sans ça, chaque page quittée resterait entière en mémoire.
  function remplacer(ancien, nouveau) {
    if (window.bootstrap) {
      ancien.querySelectorAll(".modal, .collapse, .toast, [data-bs-toggle]").forEach(function (e) {
        ["Modal", "Collapse", "Toast", "Dropdown"].forEach(function (type) {
          const instance = bootstrap[type] && bootstrap[type].getInstance(e);
          if (instance) instance.dispose();
        });
      });
    }
    ancien.replaceWith(document.adoptNode(nouveau));
  }

  // options : requête autre qu'une simple lecture (se déconnecter : POST) ; secours : où aller si ça échoue
  function aller(href, ajouter, options, secours) {
    const numero = ++enCours;
    const url = new URL(href, location.href);
    return fetch(url.href, Object.assign({ credentials: "same-origin", headers: { Accept: "text/html" } }, options || {}))
      .then(function (r) {
        // (formulaire refusé, ex. : mauvais mot de passe : la page avec le message d'erreur, en 400)
        if ((!r.ok && !(options && r.status === 400)) || !(r.headers.get("Content-Type") || "").includes("text/html")) throw new Error("page");
        const finale = new URL(r.url);
        // Arrivé sur une page qui n'est pas simple (ex. : connexion qui mène à un salon) : on y va normalement
        if (!douce(finale)) { secours = finale.href; throw new Error("redirection"); }
        return r.text().then(function (html) { return { html: html, finale: finale }; });
      })
      .then(function (res) {
        if (numero !== enCours) return;
        const doc = new DOMParser().parseFromString(res.html, "text/html");
        const contenu = doc.getElementById("contenu");
        if (!contenu || doc.documentElement.lang !== document.documentElement.lang) throw new Error("page");
        // Site mis à jour depuis l'ouverture de la page : la nouvelle feuille de style remplace l'ancienne
        // (sinon la nouvelle page s'afficherait avec l'ancien style), la musique continue
        nouveau_style(doc);

        // En-tête : seuls changent le bouton Jouer, le profil (actif ou non), le logo (page actuelle) et le
        // lien de la langue (vers la même page dans l'autre langue)
        [".entete-jouer", ".entete-compte"].forEach(function (sel) {
          const ancien = document.querySelector(sel), nouveau = doc.querySelector(sel);
          if (ancien && nouveau) remplacer(ancien, nouveau);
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
        // (la page quittée peut avoir quelque chose à arrêter : un salon ferme sa connexion)
        document.dispatchEvent(new CustomEvent("qulture:quitte-page"));
        fermer_modales();
        remplacer(document.getElementById("contenu"), contenu);
        if (ajouter) history.pushState({ douce: true }, "", sansMessage(res.finale.href));
        if (res.finale.hash) {
          const cible = document.getElementById(decodeURIComponent(res.finale.hash.slice(1)));
          if (cible) cible.scrollIntoView(); else window.scrollTo(0, 0);
        } else {
          window.scrollTo(0, 0);
        }

        return executer_scripts(doc);
      })
      .catch(function () {
        // Quelque chose a échoué : chargement normal de la page
        if (numero === enCours) location.href = secours || url.href;
      });
  }

  // Se déconnecter (menu du compte) ou se connecter (pseudo / e-mail et mot de passe) depuis une page simple :
  // sans recharger, la musique continue
  document.addEventListener("submit", function (e) {
    const f = e.target;
    const chemin = new URL(f.action, location.href).pathname;
    const deconnexion = chemin === "/deconnexion" && f.closest(".entete-compte");
    const connexion = chemin === "/connexion" && (f.getAttribute("method") || "").toLowerCase() === "post" && !f.closest("#superposition");
    if (e.defaultPrevented || !(deconnexion || connexion)) return;
    if (!possible || !musiqueEnCours() || !douce(new URL(location.href))) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (typeof QultureSons !== "undefined") QultureSons.jouer("clic");
    let donnees;
    try { donnees = new FormData(f, e.submitter); } catch (x) { donnees = new FormData(f); }
    aller(f.action, true, { method: "POST", body: donnees }, deconnexion ? "/" : "/connexion");
  }, true);

  // Clics sur les liens qui ne font pas de bruit (les autres passent par sons.js, qui appelle suivre())
  document.addEventListener("click", function (e) {
    if (e.defaultPrevented || e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
    const lien = e.target.closest && e.target.closest("a[href]");
    if (!lien || lien.target === "_blank" || lien.hasAttribute("download") || lien.classList.contains("lien-langue")) return;
    const url = new URL(lien.href, location.href);
    if (url.origin === location.origin && SALLE.test(url.pathname) && peut_entrer()) {
      e.preventDefault();
      entrer(url.href);
      return;
    }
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
      // Salon quitté puis bouton "avant" : on revient sur un salon, la page est rechargée
      if (e.state && e.state.salon && !document.getElementById("salon")) { location.reload(); return; }
      if (!e.state || !e.state.douce) return;
      if (douce(new URL(location.href))) aller(location.href, false);
      else location.reload();
    });
  }

  // ---------- Entrer dans un salon sans recharger (la musique continue) ----------
  // Créer un salon, rejoindre une partie publique ou un salon (code, lien, invitation) depuis une page simple :
  // la page du salon est téléchargée, son contenu remplace celui de la page, puis ses scripts sont exécutés
  // ensemble dans un même bloc { } : leurs noms (QultureManche...) se voient entre eux sans être globaux, et
  // peuvent donc être déclarés à nouveau au salon suivant. QULTURE_LANGUE y est redonnée (la langue a pu
  // changer sans recharger la page).
  const SALLE = /^\/salon\/[A-Z]{4}\/?$/;
  function peut_entrer() {
    return possible && musiqueEnCours() && douce(new URL(location.href));
  }
  function entrer(href, options) {
    const numero = ++enCours;
    return fetch(href, Object.assign({ credentials: "same-origin", headers: { Accept: "text/html" } }, options || {}))
      .then(function (r) {
        const finale = new URL(r.url || href, location.href);
        // Pas arrivé dans un salon (salon introuvable, erreur...) : la page d'arrivée, normalement
        if (!r.ok || !SALLE.test(finale.pathname) || !(r.headers.get("Content-Type") || "").includes("text/html")) {
          location.href = finale.href;
          return null;
        }
        return r.text().then(function (html) { return { html: html, finale: finale }; });
      })
      .then(function (res) {
        if (!res || numero !== enCours) return;
        const doc = new DOMParser().parseFromString(res.html, "text/html");
        const contenu = doc.getElementById("contenu");
        if (!contenu) { location.href = res.finale.href; return; }
        nouveau_style(doc);
        [".entete-jouer", ".entete-compte"].forEach(function (sel) {
          const ancien = document.querySelector(sel), nouveau = doc.querySelector(sel);
          if (ancien && nouveau) remplacer(ancien, nouveau);
        });
        const langue = document.querySelector(".lien-langue"), langue2 = doc.querySelector(".lien-langue");
        if (langue && langue2) langue.setAttribute("href", langue2.getAttribute("href"));
        const menu = document.getElementById("menu-entete");
        if (menu && menu.classList.contains("show") && window.bootstrap) bootstrap.Collapse.getOrCreateInstance(menu).hide();
        document.title = doc.title;
        fermer_modales();
        remplacer(document.getElementById("contenu"), contenu);
        history.pushState({ douce: true }, "", res.finale.pathname + res.finale.search);
        window.scrollTo(0, 0);
        if (typeof QultureSons !== "undefined" && QultureSons.precharger) QultureSons.precharger();   // sons du jeu
        return Promise.all(scripts_page(doc).map(function (src) {
          return fetch(src, { credentials: "same-origin" }).then(function (r) { if (!r.ok) throw new Error(); return r.text(); });
        })).then(function (codes) {
          const sc = document.createElement("script");
          sc.nonce = nonce;
          sc.textContent = "{\nconst QULTURE_LANGUE = " + JSON.stringify(document.documentElement.lang) + ";\n" + codes.join("\n;\n") + "\n}";
          document.body.appendChild(sc);
          sc.remove();
        });
      })
      .catch(function () { if (numero === enCours) location.href = href; });
  }

  // Formulaires de la page Jouer (créer un salon, partie publique, rejoindre avec un code) : avant sons.js,
  // qui sinon les enverrait lui-même (après le son du clic) en rechargeant la page
  document.addEventListener("submit", function (e) {
    const f = e.target;
    if (e.defaultPrevented || !/^(form-creer|form-public|form-rejoindre)$/.test(f.id) || !peut_entrer()) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (typeof QultureSons !== "undefined") QultureSons.jouer("clic");
    const methode = (f.getAttribute("method") || "get").toLowerCase();
    let donnees;
    try { donnees = new FormData(f, e.submitter); } catch (x) { donnees = new FormData(f); }
    if (methode === "post") {
      entrer(f.action, { method: "POST", body: donnees });
    } else {
      const url = new URL(f.action, location.href);
      donnees.forEach(function (v, k) { url.searchParams.set(k, v); });
      entrer(url.href);
    }
  }, true);

  // ---------- Changer de langue sans recharger (la musique continue) ----------
  // La même page dans l'autre langue est téléchargée : son contenu remplace celui de la page ; dans l'en-tête et le
  // pied de page, seuls les textes (et les infobulles, liens...) changent, éléments par éléments, sans toucher à ce
  // que les scripts y ont mis (morceau en cours, personnes en ligne...) ; les textes des scripts (T) aussi.
  const ATTRIBUTS = ["title", "aria-label", "placeholder", "alt", "href", "hreflang", "lang", "data-invite"];
  const VIVANTS = ".musique-en-cours, #en-ligne-texte, #liste-en-ligne, .pastille-non-lus, .pastille-compte";
  function traduire_arbre(ancien, nouveau) {
    if (ancien.nodeType === 3) { if (ancien.nodeValue !== nouveau.nodeValue) ancien.nodeValue = nouveau.nodeValue; return; }
    if (ancien.nodeType !== 1 || ancien.tagName !== nouveau.tagName || (ancien.matches && ancien.matches(VIVANTS))) return;
    ATTRIBUTS.forEach(function (a) {
      const v = nouveau.getAttribute(a);
      if (v !== null && ancien.getAttribute(a) !== null && v !== ancien.getAttribute(a)) ancien.setAttribute(a, v);
    });
    const a = ancien.childNodes, n = nouveau.childNodes;
    if (a.length !== n.length) return;   // contenu changé par un script : on n'y touche pas
    for (let i = 0; i < a.length; i++) if (a[i].nodeType === n[i].nodeType) traduire_arbre(a[i], n[i]);
  }
  function peut_changer_langue() {
    return possible && musiqueEnCours() && douce(new URL(location.href));
  }
  function changer_langue(href) {
    const numero = ++enCours;
    return fetch(href, { credentials: "same-origin", headers: { Accept: "text/html" } })
      .then(function (r) {
        const finale = new URL(r.url || href, location.href);
        if (!r.ok || !douce(finale) || !(r.headers.get("Content-Type") || "").includes("text/html")) throw new Error("page");
        return r.text().then(function (html) { return { html: html, finale: finale }; });
      })
      .then(function (res) {
        if (numero !== enCours) return;
        const doc = new DOMParser().parseFromString(res.html, "text/html");
        const contenu = doc.getElementById("contenu");
        const textes = /const QULTURE_TEXTES = (\{[\s\S]*?\});\n/.exec(Array.from(doc.querySelectorAll("script:not([src])")).map(function (sc) { return sc.textContent; }).join("\n"));
        if (!contenu || !textes) throw new Error("page");
        nouveau_style(doc);
        // Textes des scripts : l'objet est gardé (les scripts le lisent), son contenu change
        const nouveaux = JSON.parse(textes[1]);
        Object.keys(QULTURE_TEXTES).forEach(function (k) { delete QULTURE_TEXTES[k]; });
        Object.assign(QULTURE_TEXTES, nouveaux);
        document.documentElement.lang = doc.documentElement.lang;
        document.title = doc.title;
        [["nav.navbar", "nav.navbar"], ["footer", "footer"]].forEach(function (paire) {
          const a = document.querySelector(paire[0]), n = doc.querySelector(paire[1]);
          if (a && n) traduire_arbre(a, n);
        });
        // Le bouton Jouer et le compte : remplacés (leurs textes et menus)
        [".entete-jouer", ".entete-compte"].forEach(function (sel) {
          const ancien = document.querySelector(sel), nouveau = doc.querySelector(sel);
          if (ancien && nouveau) remplacer(ancien, nouveau);
        });
        const y = window.scrollY;
        document.dispatchEvent(new CustomEvent("qulture:quitte-page"));
        fermer_modales();
        remplacer(document.getElementById("contenu"), contenu);
        history.replaceState({ douce: true }, "", sansMessage(res.finale.href));
        window.scrollTo({ top: y, behavior: "instant" });
        return executer_scripts(doc);
      })
      .catch(function () { if (numero === enCours) location.href = href; });
  }

  // Quitter un salon (page qui n'est pas "simple") vers une page simple, la playlist du site jouant : sans recharger
  function peut_quitter(href) {
    return possible && musiqueEnCours() && douce(new URL(href, location.href));
  }

  // sons.js : suivre(lien) renvoie true si la page s'ouvre sans recharger
  return {
    suivre: function (href) {
      const url = new URL(href, location.href);
      if (url.origin === location.origin && SALLE.test(url.pathname) && peut_entrer()) { entrer(url.href); return true; }
      if (!accepte(href)) return false;
      aller(href, true);
      return true;
    },
    peut_quitter: peut_quitter,
    // (aussi pour superposition.js, qui affiche des pages téléchargées de la même façon)
    executer_scripts: executer_scripts,
    nouveau_style: nouveau_style,
    remplacer: remplacer,
    langue: function (href) {
      if (!peut_changer_langue()) return false;
      changer_langue(href);
      return true;
    },
    quitter: function (href) {
      if (!peut_quitter(href)) return false;
      aller(href, true);
      return true;
    },
  };
})();
