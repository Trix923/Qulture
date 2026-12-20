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

// Profil : le tableau des dernières parties défile. En arrivant près du bas, les 10 parties suivantes
// (plus anciennes) se chargent toutes seules, données par le serveur (/profil/parties?depuis=N), jusqu'à
// ce que tout soit affiché.
(function () {
    const zone = document.getElementById("zone-parties");
    const corps = document.getElementById("lignes-parties");
    const suite = document.getElementById("suite-parties");
    if (!zone || !corps || !suite || !window.fetch) return;

    let chargement = false;
    function charger() {
        if (chargement || !suite.isConnected) return;
        const depuis = Number(zone.dataset.depuis);
        if (depuis >= Number(zone.dataset.total)) { suite.remove(); return; }
        chargement = true;
        fetch((zone.dataset.adresse || "/profil/parties") + "?depuis=" + depuis, { credentials: "same-origin" })
            .then(function (r) { return r.ok ? r.json() : Promise.reject(); })
            .then(function (d) {
                corps.insertAdjacentHTML("beforeend", d.lignes);   // HTML fait par le serveur (dates, nombres)
                const suivant = depuis + d.n;
                zone.dataset.depuis = String(suivant);
                if (d.n === 0 || suivant >= Number(zone.dataset.total)) suite.remove();
            })
            .catch(function () { /* réseau : on réessaiera au prochain défilement */ })
            .finally(function () {
                chargement = false;
                // Le bas est encore visible (lignes courtes) : on continue
                if (suite.isConnected && suite.getBoundingClientRect().top < zone.getBoundingClientRect().bottom) charger();
            });
    }

    if ("IntersectionObserver" in window) {
        new IntersectionObserver(function (entrees) {
            if (entrees.some(function (e) { return e.isIntersecting; })) charger();
        }, { root: zone, rootMargin: "0px 0px 120px 0px" }).observe(suite);
    } else {
        zone.addEventListener("scroll", function () {
            if (zone.scrollTop + zone.clientHeight > zone.scrollHeight - 150) charger();
        });
    }
})();
