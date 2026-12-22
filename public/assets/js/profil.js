// Point de statut sur le profil d'un autre joueur : remis à jour toutes les 5 s (vert, jaune absent, gris)
(function () {
    const point = document.getElementById("statut-profil");
    if (!point || !window.fetch) return;
    const minuteur = setInterval(function () {
        if (!point.isConnected) { clearInterval(minuteur); return; }   // profil fermé
        if (document.hidden) return;
        fetch(point.dataset.adresse, { credentials: "same-origin", cache: "no-store" })
            .then(function (r) { return r.ok ? r.json() : null; })
            .then(function (d) {
                if (!d || !/^(en_ligne|en_partie|absent|hors_ligne)$/.test(d.statut)) return;
                point.className = "point-statut point-profil " + (d.statut === "en_partie" ? "en_ligne" : d.statut);
                const texte = T("amis." + d.statut);
                point.title = texte;
                point.setAttribute("aria-label", texte);
            })
            .catch(function () { /* hors ligne : on réessaiera */ });
    }, 5000);
})();

// Profil d'un autre joueur : bouton "Ajouter en ami" (ou "Accepter sa demande") -> demande envoyée.
(function () {
    const bouton = document.querySelector(".bouton-ami[data-pseudo]");
    if (!bouton || !window.fetch) return;
    bouton.addEventListener("click", function () {
        bouton.disabled = true;
        fetch("/amis/demander", {
            method: "POST", credentials: "same-origin",
            headers: { "Content-Type": "application/json" }, body: JSON.stringify({ pseudo: bouton.dataset.pseudo }),
        }).then(function (r) { return r.json(); }).then(function (r) {
            const texte = bouton.querySelector("span");
            if (r.ok && r.relation === "ami") {
                texte.textContent = "✓ " + T("amis.deja_amis");
            } else if (r.ok || r.erreur === "deja_demande") {
                texte.textContent = T("amis.demande_en_attente");
            } else {
                texte.textContent = T("amis.erreur_" + r.erreur) !== "amis.erreur_" + r.erreur ? T("amis.erreur_" + r.erreur) : T("amis.erreur_reseau");
                bouton.disabled = false;
            }
            if (typeof QultureNotifsAmis !== "undefined") QultureNotifsAmis.maj();
        }).catch(function () { bouton.disabled = false; });
    });
})();

// Profil : le tableau des dernières parties défile. Les 10 parties suivantes (plus anciennes) sont chargées
// D'AVANCE, sans les afficher : en arrivant près du bas, elles apparaissent tout de suite, et les 10 d'après se
// chargent à leur tour (/profil/parties?depuis=N), jusqu'à ce que tout soit affiché.
(function () {
    const zone = document.getElementById("zone-parties");
    const corps = document.getElementById("lignes-parties");
    const suite = document.getElementById("suite-parties");
    if (!zone || !corps || !suite || !window.fetch) return;

    let prochaines = null;      // promesse des 10 parties suivantes, chargées d'avance
    let affichage = false;
    function precharger() {
        const depuis = Number(zone.dataset.depuis);
        if (prochaines || depuis >= Number(zone.dataset.total)) return;
        prochaines = fetch((zone.dataset.adresse || "/profil/parties") + "?depuis=" + depuis, { credentials: "same-origin" })
            .then(function (r) { return r.ok ? r.json() : Promise.reject(); })
            .then(function (d) { return { depuis: depuis, lignes: d.lignes, n: d.n }; });
        prochaines.catch(function () { prochaines = null; });   // réseau : on réessaiera au prochain défilement
    }

    function afficher_suite() {
        if (affichage || !suite.isConnected) return;
        if (Number(zone.dataset.depuis) >= Number(zone.dataset.total)) { suite.remove(); return; }
        precharger();
        if (!prochaines) return;
        affichage = true;
        prochaines.then(function (d) {
            prochaines = null;
            corps.insertAdjacentHTML("beforeend", d.lignes);   // HTML fait par le serveur (dates, nombres)
            const suivant = d.depuis + d.n;
            zone.dataset.depuis = String(suivant);
            if (d.n === 0 || suivant >= Number(zone.dataset.total)) suite.remove();
            else precharger();   // les 10 d'après, d'avance
            document.dispatchEvent(new CustomEvent("qulture:parties"));
        }).catch(function () {}).finally(function () {
            affichage = false;
            // Le bas est encore visible (lignes courtes) : on continue
            if (suite.isConnected && suite.getBoundingClientRect().top < zone.getBoundingClientRect().bottom) afficher_suite();
        });
    }

    precharger();
    if ("IntersectionObserver" in window) {
        new IntersectionObserver(function (entrees) {
            if (entrees.some(function (e) { return e.isIntersecting; })) afficher_suite();
        }, { root: zone, rootMargin: "0px 0px 200px 0px" }).observe(suite);
    } else {
        zone.addEventListener("scroll", function () {
            if (zone.scrollTop + zone.clientHeight > zone.scrollHeight - 250) afficher_suite();
        });
    }
})();

// Historique : un clic sur une partie la déplie sous sa ligne. Ses œuvres apparaissent une à une, dans l'ordre
// des manches (comme à la fin de la partie), avec le temps et les points du joueur ; un clic sur une œuvre
// ouvre sa page (MyAnimeList, TMDB, IGDB...).
(function () {
    const corps = document.getElementById("lignes-parties");
    if (!corps || !window.fetch) return;

    function nombre(x) { return String(x).replace(".", T("decimal")); }

    // Déroulés chargés d'avance (ceux des parties affichées) : un clic les montre sans attendre
    const deroules = {};
    function deroule(id) {
        if (!deroules[id]) {
            deroules[id] = fetch("/profil/partie/" + id + "?l=" + document.documentElement.lang, { credentials: "same-origin", headers: { Accept: "application/json" } })
                .then(function (r) { return r.ok ? r.json() : Promise.reject(); });
            deroules[id].catch(function () { delete deroules[id]; });
        }
        return deroules[id];
    }
    function precharger_deroules() {
        corps.querySelectorAll(".ligne-partie[data-partie]").forEach(function (l) { deroule(l.dataset.partie); });
    }
    precharger_deroules();
    document.addEventListener("qulture:parties", function suite() {
        if (corps.isConnected) precharger_deroules();
        else document.removeEventListener("qulture:parties", suite);   // profil fermé
    });

    function carte(o, i) {
        const col = document.createElement("div");
        col.className = "deroule-oeuvre";
        col.style.animationDelay = (i * 90) + "ms";
        const lien = document.createElement(o.page ? "a" : "div");
        lien.className = "recap-oeuvre";
        if (o.page) {
            lien.href = o.page;
            lien.target = "_blank";
            lien.rel = "noopener";
            lien.title = T("salon.voir_oeuvre", { titre: o.titre });
        }
        const numero = document.createElement("span");
        numero.className = "numero-manche";
        numero.textContent = i + 1;
        lien.appendChild(numero);
        if (o.image) {
            const img = document.createElement("img");
            img.src = o.image;
            img.alt = "";
            img.loading = "lazy";
            lien.appendChild(img);
        }
        const titre = document.createElement("div");
        titre.className = "recap-titre";
        titre.textContent = o.titre + (o.annee ? " (" + o.annee + ")" : "");
        lien.appendChild(titre);
        col.appendChild(lien);
        const res = document.createElement("div");
        res.className = "recap-resultat " + (o.temps !== null ? "trouve" : "rate");
        res.textContent = o.temps !== null
            ? T("salon.recap_trouve", { temps: nombre(o.temps) })
            : T("salon.recap_rate");
        col.appendChild(res);
        return col;
    }

    function deplier(ligne) {
        const ouverte = ligne.getAttribute("aria-expanded") === "true";
        const suivante = ligne.nextElementSibling;
        if (ouverte) {
            ligne.setAttribute("aria-expanded", "false");
            if (suivante && suivante.classList.contains("detail-partie")) suivante.remove();
            return;
        }
        ligne.setAttribute("aria-expanded", "true");
        const detail = document.createElement("tr");
        detail.className = "detail-partie";
        const cellule = document.createElement("td");
        cellule.colSpan = 2;
        const zone = document.createElement("div");
        zone.className = "deroule-partie";
        zone.textContent = T("profil.chargement_partie");
        cellule.appendChild(zone);
        detail.appendChild(cellule);
        ligne.after(detail);
        deroule(ligne.dataset.partie)
            .then(function (d) {
                zone.replaceChildren();
                if (d.joueurs > 1) {
                    const rang = document.createElement("p");
                    rang.className = "fw-bold mb-2 rang-partie";
                    rang.textContent = T(d.rang === 1 ? "profil.rang_premier" : "profil.rang", { rang: d.rang, joueurs: d.joueurs });
                    zone.appendChild(rang);
                }
                const grille = document.createElement("div");
                grille.className = "grille-deroule";
                d.oeuvres.forEach(function (o, i) { grille.appendChild(carte(o, i)); });
                zone.appendChild(grille);
            })
            .catch(function () { zone.textContent = T("profil.partie_indisponible"); });
    }

    corps.addEventListener("click", function (e) {
        const ligne = e.target.closest && e.target.closest(".ligne-partie");
        if (ligne && corps.contains(ligne)) deplier(ligne);
    });
    corps.addEventListener("keydown", function (e) {
        if (e.key !== "Enter" && e.key !== " ") return;
        const ligne = e.target.closest && e.target.closest(".ligne-partie");
        if (!ligne) return;
        e.preventDefault();
        deplier(ligne);
    });
})();
