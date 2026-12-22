// Nombre de personnes sur le site, dans le menu : le navigateur se signale toutes les 5 s, 20 s en arrière-plan (avec un
// identifiant au hasard, gardé dans le navigateur pour qu'un même navigateur avec plusieurs onglets ne compte qu'une fois)
// et affiche le nombre que renvoie le serveur (src/presence.ts). Un clic dessus ouvre la liste des pseudos
// (pour les joueurs connectés).
(function () {
    const zone = document.getElementById("en-ligne");
    const texte = document.getElementById("en-ligne-texte");
    const liste = document.getElementById("liste-en-ligne");
    if (!zone || !texte || !liste || !window.fetch) return;
    const bouton = zone.querySelector("button");

    function identifiant() {
        const nouveau = Array.from(crypto.getRandomValues(new Uint8Array(12)), function (o) {
            return o.toString(36).padStart(2, "0");
        }).join("").slice(0, 24);
        try {
            let id = localStorage.getItem("visiteur");
            if (!id || !/^[a-z0-9]{16,40}$/.test(id)) {
                id = nouveau;
                localStorage.setItem("visiteur", id);
            }
            return id;
        } catch (e) {
            return nouveau;   // stockage refusé : un identifiant pour cette page seulement
        }
    }
    const id = identifiant();

    // Le nombre et le libellé ("en ligne") à part : sur téléphone, seul le nombre reste affiché (même après
    // avoir ouvert la liste)
    function afficher_nombre(n) {
        const morceaux = (n > 1 ? bouton.dataset.plusieurs : bouton.dataset.un).split("{n}");
        const avant = document.createElement("span"), nombre = document.createElement("span"), apres = document.createElement("span");
        avant.className = apres.className = "en-ligne-libelle";
        avant.textContent = morceaux[0];
        nombre.textContent = n;
        apres.textContent = morceaux[1] || "";
        texte.replaceChildren(avant, nombre, apres);
    }

    // Dernière fois que la personne a touché au site (souris, clavier, écran), partagée entre ses onglets :
    // ses amis la voient « absente » (point jaune) au bout de 15 min sans rien toucher
    const ABSENT = 15 * 60000;
    let derniere = Date.now();
    function lire_activite() {
        try { return Math.max(derniere, Number(localStorage.getItem("activite")) || 0); } catch (e) { return derniere; }
    }
    function activite() {
        const maintenant = Date.now();
        if (maintenant - derniere < 5000) return;
        const avant = lire_activite();
        derniere = maintenant;
        try { localStorage.setItem("activite", String(maintenant)); } catch (e) {}
        if (maintenant - avant > ABSENT - 60000) signaler();   // de retour : plus « absent » tout de suite
    }
    ["pointerdown", "pointermove", "keydown", "wheel", "touchstart", "scroll"].forEach(function (type) {
        window.addEventListener(type, activite, { capture: true, passive: true });
    });

    // Nouvelles d'amis : version connue par cette page (donnée par le serveur, qui n'envoie les notifications que
    // si elle a changé). Oubliée un signal sur 24 (2 min) : tout est alors redemandé, par sécurité
    let version = "", signaux = 0;
    function signaler() {
        if (++signaux % 24 === 0) version = "";
        const inactif = Math.max(0, Math.round((Date.now() - lire_activite()) / 1000));
        fetch("/en-ligne?id=" + id + "&inactif=" + inactif + (document.hidden ? "&cache=1" : "")
            + (version ? "&v=" + version : ""), { method: "POST", credentials: "same-origin" })
            .then(function (r) { return r.ok ? r.json() : null; })
            .then(function (d) {
                if (!d || typeof d.n !== "number") return;
                // Joueur connecté : ses notifications d'amis arrivent avec, s'il y a du nouveau (notifs-amis.js les
                // affiche) ; pas de version : pas connecté, ou plus connecté
                version = d.v || "";
                if (d.notifs || d.v === undefined) document.dispatchEvent(new CustomEvent("qulture:notifs", { detail: d.notifs || null }));
                afficher_nombre(d.n);
                zone.classList.remove("d-none");
                try { localStorage.setItem("en-ligne", JSON.stringify({ n: d.n, quand: Date.now() })); } catch (e) {}
            })
            .catch(function () { /* hors ligne : on réessaiera */ });
    }
    // Toutes les 5 s ; onglet en arrière-plan : toutes les 20 s (moins de requêtes ; le serveur garde alors
    // la personne 90 s, voir src/presence.ts)
    (function boucle() {
        signaler();
        setTimeout(boucle, document.hidden ? 20000 : 5000);
    })();
    // De retour sur l'onglet : le nombre est remis à jour tout de suite
    document.addEventListener("visibilitychange", function () {
        if (document.hidden) return;
        derniere = Date.now();
        try { localStorage.setItem("activite", String(derniere)); } catch (e) {}
        signaler();
    });

    // ---------- Liste des pseudos (au clic) ----------
    function ligne(contenu, classe) {
        const div = document.createElement("div");
        div.className = "dropdown-item-text " + (classe || "");
        if (typeof contenu === "string") div.textContent = contenu; else div.appendChild(contenu);
        return div;
    }
    function avatar(photo) {
        if (photo && /^[0-9a-f]{24}$/.test(photo)) {
            const img = document.createElement("img");
            img.className = "avatar";
            img.alt = "";
            img.width = img.height = 24;
            img.src = "/photo/" + photo;
            return img;
        }
        const vide = document.createElement("span");
        vide.className = "avatar avatar-vide";
        vide.style.width = vide.style.height = "24px";
        vide.innerHTML = '<svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><circle cx="8" cy="5.6" r="2.9"/><path d="M2.6 14.2c.4-3 2.6-4.8 5.4-4.8s5 1.8 5.4 4.8z"/></svg>';
        return vide;
    }
    zone.addEventListener("show.bs.dropdown", function () {
        liste.replaceChildren(ligne(liste.dataset.chargement, "text-body-secondary"));
        fetch("/en-ligne/liste?id=" + id, { credentials: "same-origin" })
            .then(function (r) { return r.status === 401 ? { connexion: true } : r.json(); })
            .then(function (d) {
                if (d.connexion) {
                    const lien = document.createElement("a");
                    lien.href = "/connexion";
                    lien.textContent = liste.dataset.connexion;
                    liste.replaceChildren(ligne(lien));
                    return;
                }
                const lignes = d.joueurs.map(function (j) {
                    // Toute la ligne mène au profil du joueur (ouvert par-dessus la page, superposition.js)
                    const span = document.createElement("a");
                    span.className = "d-flex align-items-center gap-2 lien-profil";
                    span.href = "/joueur/" + encodeURIComponent(j.pseudo);
                    const nom = document.createElement("span");
                    nom.className = "fw-bold";
                    nom.textContent = j.pseudo;   // texte brut : jamais interprété comme du HTML
                    span.append(avatar(j.photo), nom);
                    return ligne(span);
                });
                // Le nombre du bouton suit la liste qu'on vient de recevoir
                const n = d.joueurs.length + d.visiteurs;
                if (n > 0) afficher_nombre(n);
                // Les joueurs dans une zone qui défile : 5 visibles au plus ; les visiteurs restent dessous
                const zone = document.createElement("div");
                zone.className = "joueurs-en-ligne";
                zone.append.apply(zone, lignes);
                const contenu = [zone];
                if (d.visiteurs > 0) {
                    contenu.push(ligne((d.visiteurs > 1 ? liste.dataset.visiteurs : liste.dataset.visiteur).replace("{n}", d.visiteurs), "small text-body-secondary"));
                }
                liste.replaceChildren.apply(liste, contenu);
                if (lignes.length > 5) {
                    requestAnimationFrame(function () {
                        const cinquieme = lignes[4];
                        zone.style.maxHeight = (cinquieme.offsetTop - zone.offsetTop + cinquieme.offsetHeight) + "px";
                    });
                }
            })
            .catch(function () { liste.replaceChildren(ligne(liste.dataset.erreur, "text-body-secondary")); });
    });
})();
