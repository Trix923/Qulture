// Amis, sur toutes les pages (joueur connecté) : pastille sur le bouton du profil et sur "Amis" dans son menu
// (messages pas lus, demandes d'ami reçues), et petite fenêtre en bas à droite quand un ami t'invite dans son
// salon (Rejoindre / Plus tard). Les nouvelles arrivent toutes les 5 s avec le signal de présence (en-ligne.js, src/index.ts).
const QultureNotifsAmis = (function () {
    if (!window.fetch) return { maj: function () {} };
    // Zone des invitations (en bas à droite) : sur la page dès qu'on est connecté ; après une connexion sans
    // recharger la page (navigation.js), elle est créée ici
    function zone() {
        let z = document.getElementById("notifs-amis");
        if (!z) {
            z = document.createElement("div");
            z.className = "toast-container position-fixed bottom-0 end-0 p-3 notifs-amis";
            z.id = "notifs-amis";
            z.setAttribute("aria-live", "polite");
            document.body.appendChild(z);
        }
        return z;
    }
    let compte = 0;              // messages pas lus + demandes reçues
    let precedent = null;        // ce nombre au dernier passage (un son quand il augmente)
    // (pas deux fois pour le même message : la discussion ouverte vient peut-être de sonner pour lui, voir amis.js)
    function son() {
        if (typeof QultureSons === "undefined" || Date.now() - (window.qulture_son_message || 0) < 6000) return;
        window.qulture_son_message = Date.now();
        QultureSons.jouer("notif");
    }
    const montrees = {};         // invitations déjà affichées (par numéro)

    // L'en-tête du compte est remplacé à chaque changement de page (navigation.js) : on le recherche à chaque fois
    function appliquer() {
        const texte = compte > 99 ? "99+" : String(compte);
        // (téléphone : le menu replié montre aussi le point)
        const hamburger = document.querySelector(".bouton-menu");
        if (hamburger) hamburger.classList.toggle("a-notif", compte > 0);
        const point = document.getElementById("pastille-amis");
        if (point) point.classList.toggle("d-none", compte === 0);
        const menu = document.getElementById("pastille-amis-menu");
        if (menu) {
            menu.classList.toggle("d-none", compte === 0);
            if (menu.textContent !== texte) menu.textContent = texte;
        }
    }
    setInterval(appliquer, 1500);

    function vu(id) {
        fetch("/amis/vu", {
            method: "POST", credentials: "same-origin",
            headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: id }),
        }).catch(function () {});
    }

    function invitation(inv) {
        if (montrees[inv.id]) return;
        montrees[inv.id] = true;
        // Déjà dans ce salon : rien à proposer
        if (location.pathname === "/salon/" + inv.salon) { vu(inv.id); return; }
        const toast = document.createElement("div");
        toast.className = "toast carte-invitation";
        toast.setAttribute("role", "alert");
        const corps = document.createElement("div");
        corps.className = "toast-body";
        const titre = document.createElement("div");
        titre.className = "fw-bold mb-2";
        titre.textContent = T("amis.invitation_toast", { pseudo: inv.de.pseudo });
        const actions = document.createElement("div");
        actions.className = "d-flex gap-2";
        const rejoindre = document.createElement("a");
        rejoindre.className = "btn btn-sm btn-primary";
        rejoindre.href = "/salon/" + inv.salon;
        rejoindre.textContent = T("amis.rejoindre");
        rejoindre.addEventListener("click", function () { vu(inv.id); });
        const plus_tard = document.createElement("button");
        plus_tard.type = "button";
        plus_tard.className = "btn btn-sm btn-contour";
        plus_tard.setAttribute("data-bs-dismiss", "toast");
        plus_tard.textContent = T("amis.plus_tard");
        plus_tard.addEventListener("click", function () { vu(inv.id); });
        actions.append(rejoindre, plus_tard);
        corps.append(titre, actions);
        toast.appendChild(corps);
        zone().appendChild(toast);
        // (bien audible, comme quand un autre joueur trouve : une invitation ne doit pas passer inaperçue)
        son();   // le même son pour toutes les notifications
        if (window.bootstrap) {
            toast.addEventListener("hidden.bs.toast", function () { toast.remove(); });
            bootstrap.Toast.getOrCreateInstance(toast, { autohide: false }).show();
        } else {
            toast.classList.add("show");
        }
    }

    // Ce que le serveur dit : pastilles, son quand le nombre augmente, invitations (rien : pas connecté)
    function recevoir(d) {
        if (!d) { compte = 0; precedent = null; appliquer(); return; }
        compte = (d.non_lus || 0) + (d.demandes || 0);
        if (precedent !== null && compte > precedent && !(d.invitations || []).some(function (i) { return !montrees[i.id]; })) son();
        precedent = compte;
        appliquer();
        (d.invitations || []).forEach(invitation);
    }
    // Toutes les 5 s, les notifications arrivent avec le signal de présence (en-ligne.js) : pas de requête en plus.
    // (même onglet en arrière-plan : le son prévient d'un nouveau message)
    document.addEventListener("qulture:notifs", function (e) { recevoir(e.detail); });
    // Demande directe : au chargement, et tout de suite après une action (ami accepté, invitation...)
    function maj() {
        return fetch("/amis/notifs", { credentials: "same-origin", headers: { Accept: "application/json" } })
            .then(function (r) {
                return r.ok ? r.json() : null;   // (pas connecté : rien à montrer)
            })
            .then(recevoir)
            .catch(function () {});
    }
    if (document.getElementById("pastille-amis")) maj();   // connecté : tout de suite, sans attendre 5 s
    return { maj: maj };
})();
