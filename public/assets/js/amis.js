// Fenêtre "Amis" (src/pages/amis.ts), ouverte par-dessus la page (superposition.js) ou seule (/amis).
// Liste d'amis remise à jour toutes les 10 s (qui est en ligne, dans un salon, messages pas lus), discussion
// ouverte toutes les 3 s. Tout s'arrête quand la fenêtre est fermée (la page n'est plus dans le document).
(function () {
    const racine = document.getElementById("page-amis");
    if (!racine || !window.fetch) return;
    const $ = function (id) { return racine.querySelector("#" + id); };

    const liste_amis = $("liste-amis"), liste_recues = $("liste-recues"), liste_envoyees = $("liste-envoyees");
    const messages = $("messages-ami"), champ = $("champ-message-ami");
    let amis = [];
    let ouvert = null;          // ami dont la discussion est ouverte
    let dernier = 0;            // dernier message affiché
    let deja_charge = false;    // la discussion ouverte a déjà été chargée une fois (ses nouveaux messages sonnent)
    let minuteur_liste = null, minuteur_messages = null;

    function actif() {
        if (document.body.contains(racine)) return true;
        clearInterval(minuteur_liste);
        clearInterval(minuteur_messages);
        return false;
    }

    function appel(adresse, donnees) {
        const options = { credentials: "same-origin", headers: { Accept: "application/json" } };
        if (donnees) {
            options.method = "POST";
            options.headers["Content-Type"] = "application/json";
            options.body = JSON.stringify(donnees);
        }
        return fetch(adresse, options).then(function (r) {
            return r.json().catch(function () { return { ok: false, erreur: "reseau" }; });
        }).catch(function () { return { ok: false, erreur: "reseau" }; });
    }

    function avatar(photo, taille) {
        taille = taille || 32;
        if (photo && /^[0-9a-f]{24}$/.test(photo)) {
            const img = document.createElement("img");
            img.className = "avatar";
            img.alt = "";
            img.width = img.height = taille;
            img.src = "/photo/" + photo;
            return img;
        }
        const vide = document.createElement("span");
        vide.className = "avatar avatar-vide";
        vide.style.width = vide.style.height = taille + "px";
        vide.innerHTML = '<svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><circle cx="8" cy="5.6" r="2.9"/><path d="M2.6 14.2c.4-3 2.6-4.8 5.4-4.8s5 1.8 5.4 4.8z"/></svg>';
        return vide;
    }
    function lien_profil(pseudo) {
        const a = document.createElement("a");
        a.className = "joueur-pseudo lien-profil";
        a.href = "/joueur/" + encodeURIComponent(pseudo);
        a.textContent = pseudo;
        return a;
    }
    function bouton(texte, classe, action) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "btn btn-sm " + classe;
        b.textContent = texte;
        b.addEventListener("click", function (e) { e.stopPropagation(); action(b); });
        return b;
    }
    function texte_statut(a) {
        return a.statut === "en_partie" ? T("amis.en_partie") : a.statut === "en_ligne" ? T("amis.en_ligne")
            : a.statut === "absent" ? T("amis.absent") : T("amis.hors_ligne");
    }
    function point_statut(a) {
        const p = document.createElement("span");
        p.className = "point-statut " + (a.statut || "hors_ligne");
        p.setAttribute("aria-hidden", "true");
        return p;
    }

    // ---------- Liste ----------
    function afficher_liste(d) {
        amis = d.amis || [];
        liste_amis.replaceChildren.apply(liste_amis, amis.map(function (a) {
            const li = document.createElement("li");
            li.className = "list-group-item ligne-ami" + (ouvert && ouvert.id === a.id ? " joueur-moi" : "");
            li.tabIndex = 0;
            li.setAttribute("role", "button");
            li.setAttribute("aria-label", T("amis.discuter_avec", { pseudo: a.pseudo }));
            const zone = document.createElement("span");
            zone.className = "position-relative";
            zone.append(avatar(a.photo), point_statut(a));
            const nom = document.createElement("div");
            nom.className = "min-w-0 flex-grow-1";
            const pseudo = document.createElement("span");
            pseudo.className = "joueur-pseudo";
            pseudo.textContent = a.pseudo;
            const statut = document.createElement("div");
            statut.className = "small statut-ami";
            statut.textContent = texte_statut(a);
            nom.append(pseudo, statut);
            li.append(zone, nom);
            if (a.non_lus > 0) {
                const n = document.createElement("span");
                n.className = "badge pastille-non-lus";
                n.textContent = a.non_lus > 99 ? "99+" : a.non_lus;
                n.setAttribute("aria-label", T("amis.non_lus", { n: a.non_lus }));
                li.appendChild(n);
            }
            // Bouton rouge pour retirer cet ami (demande confirmation)
            const retirer = document.createElement("button");
            retirer.type = "button";
            retirer.className = "btn btn-sm btn-danger bouton-retirer-ami";
            retirer.textContent = T("amis.retirer");
            retirer.setAttribute("aria-label", T("amis.retirer_titre", { pseudo: a.pseudo }));
            retirer.addEventListener("click", function (e) { e.stopPropagation(); demander_retrait(a, retirer); });
            retirer.addEventListener("keydown", function (e) { e.stopPropagation(); });
            li.appendChild(retirer);
            li.addEventListener("click", function () { ouvrir(a); });
            li.addEventListener("keydown", function (e) { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); ouvrir(a); } });
            return li;
        }));
        texte_n($("nombre-amis"), amis.length ? "(" + amis.length + ")" : "");
        $("aucun-ami").classList.toggle("d-none", amis.length > 0);

        const recues = d.recues || [];
        $("bloc-recues").classList.toggle("d-none", recues.length === 0);
        liste_recues.replaceChildren.apply(liste_recues, recues.map(function (j) {
            const li = document.createElement("li");
            li.className = "list-group-item";
            const actions = document.createElement("span");
            actions.className = "d-flex gap-1 ms-auto";
            actions.append(
                bouton(T("amis.accepter"), "btn-primary", function (b) { b.disabled = true; appel("/amis/repondre", { id: j.id, accepter: true }).then(charger); }),
                bouton(T("amis.refuser"), "btn-contour", function (b) { b.disabled = true; appel("/amis/repondre", { id: j.id, accepter: false }).then(charger); }));
            li.append(avatar(j.photo), lien_profil(j.pseudo), actions);
            return li;
        }));

        const envoyees = d.envoyees || [];
        $("bloc-envoyees").classList.toggle("d-none", envoyees.length === 0);
        liste_envoyees.replaceChildren.apply(liste_envoyees, envoyees.map(function (j) {
            const li = document.createElement("li");
            li.className = "list-group-item";
            const annuler = bouton(T("amis.annuler"), "btn-contour ms-auto", function (b) { b.disabled = true; appel("/amis/retirer", { id: j.id }).then(charger); });
            li.append(avatar(j.photo), lien_profil(j.pseudo), annuler);
            return li;
        }));

        // Discussion ouverte : son ami a peut-être changé (statut, pseudo) ou n'est plus ami
        if (ouvert) {
            const a = amis.find(function (x) { return x.id === ouvert.id; });
            if (a) { ouvert = a; entete(); } else fermer();
        }
        if (typeof QultureNotifsAmis !== "undefined") QultureNotifsAmis.maj();
    }
    function texte_n(el, t) { if (el.textContent !== t) el.textContent = t; }

    function charger() {
        if (!actif()) return Promise.resolve();
        return appel("/amis/liste").then(function (d) { if (d && d.amis) afficher_liste(d); });
    }

    // ---------- Ajouter un ami ----------
    $("form-ajout-ami").addEventListener("submit", function (e) {
        e.preventDefault();
        const champ_pseudo = $("champ-ajout-ami");
        const pseudo = champ_pseudo.value.trim();
        if (!pseudo) return;
        const message = $("message-ajout");
        appel("/amis/demander", { pseudo: pseudo }).then(function (r) {
            message.classList.toggle("text-danger", !r.ok);
            message.classList.toggle("text-success-emphasis", Boolean(r.ok));
            if (r.ok) {
                champ_pseudo.value = "";
                message.textContent = r.relation === "ami" ? T("amis.maintenant_amis", { pseudo: r.joueur.pseudo }) : T("amis.demande_envoyee", { pseudo: r.joueur.pseudo });
                charger();
            } else {
                message.textContent = T("amis.erreur_" + r.erreur) !== "amis.erreur_" + r.erreur ? T("amis.erreur_" + r.erreur) : T("amis.erreur_reseau");
            }
        });
    });

    // ---------- Discussion ----------
    const discussion = $("discussion");
    function entete() {
        $("discussion-avatar").replaceChildren(avatar(ouvert.photo));
        const lien = $("discussion-pseudo");
        lien.textContent = ouvert.pseudo;
        lien.href = "/joueur/" + encodeURIComponent(ouvert.pseudo);
        const statut = $("discussion-statut");
        statut.replaceChildren(point_statut(ouvert), document.createTextNode(" " + texte_statut(ouvert)));
        const rejoindre = $("discussion-rejoindre");
        rejoindre.classList.toggle("d-none", !(ouvert.statut === "en_partie" && ouvert.salon && "/salon/" + ouvert.salon !== location.pathname));
        if (ouvert.salon) rejoindre.href = "/salon/" + ouvert.salon;
    }

    function ouvrir(a) {
        ouvert = a;
        dernier = 0;
        deja_charge = false;
        messages.replaceChildren();
        $("discussion-vide").classList.add("d-none");
        discussion.classList.remove("d-none");
        racine.classList.add("discussion-ouverte");   // téléphone : la discussion prend la place de la liste
        $("erreur-message-ami").classList.add("d-none");
        entete();
        liste_amis.querySelectorAll(".ligne-ami").forEach(function (li, i) { li.classList.toggle("joueur-moi", amis[i] && amis[i].id === a.id); });
        charger_messages().then(function () { if (window.matchMedia("(min-width: 768px)").matches) champ.focus({ preventScroll: true }); });
        clearInterval(minuteur_messages);
        minuteur_messages = setInterval(function () { if (actif() && !document.hidden) charger_messages(); }, 3000);
    }
    function fermer() {
        ouvert = null;
        clearInterval(minuteur_messages);
        discussion.classList.add("d-none");
        $("discussion-vide").classList.remove("d-none");
        racine.classList.remove("discussion-ouverte");
    }
    $("retour-amis").addEventListener("click", function () { fermer(); charger(); });

    function heure(quand) {
        const d = new Date(quand), maintenant = new Date();
        const memejour = d.toDateString() === maintenant.toDateString();
        return d.toLocaleString(document.documentElement.lang === "en" ? "en-GB" : "fr-FR",
            memejour ? { hour: "2-digit", minute: "2-digit" } : { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
    }

    function ajouter(liste) {
        const nouveaux = liste.filter(function (m) { return m.id > dernier; });
        if (!nouveaux.length) return;
        // Nouveau message de l'ami dans la discussion ouverte : le même son que dans la discussion d'un salon
        // (pas au chargement de la discussion ; pas deux fois si la notification vient de sonner pour lui)
        if (deja_charge && nouveaux.some(function (m) { return !m.moi; }) && typeof QultureSons !== "undefined"
            && Date.now() - (window.qulture_son_message || 0) > 6000) {
            window.qulture_son_message = Date.now();
            QultureSons.jouer("clic");
        }
        const en_bas = dernier === 0 || messages.scrollHeight - messages.scrollTop - messages.clientHeight < 40;
        nouveaux.forEach(function (m) {
            const li = document.createElement("li");
            li.className = "message-ami" + (m.moi ? " message-moi" : "");
            const bulle = document.createElement("div");
            bulle.className = "bulle-ami";
            if (m.salon) {
                // Invitation dans un salon
                bulle.classList.add("bulle-invitation");
                const t = document.createElement("div");
                t.textContent = m.moi ? T("amis.invitation_envoyee", { code: m.salon }) : T("amis.invitation_recue", { code: m.salon });
                bulle.appendChild(t);
                if (!m.moi && Date.now() - m.quand < 3600000 && "/salon/" + m.salon !== location.pathname) {
                    const a = document.createElement("a");
                    a.className = "btn btn-sm btn-primary mt-1";
                    a.href = "/salon/" + m.salon;
                    a.textContent = T("amis.rejoindre");
                    // Rejointe d'ici : la fenêtre d'invitation ne s'affichera pas en plus
                    a.addEventListener("click", function () { appel("/amis/vu", { id: m.id }); });
                    bulle.appendChild(a);
                }
            } else {
                const t = document.createElement("div");
                t.className = "chat-texte";
                t.textContent = m.texte;
                bulle.appendChild(t);
            }
            const h = document.createElement("time");
            h.className = "heure-message";
            h.dateTime = new Date(m.quand).toISOString();
            h.textContent = heure(m.quand);
            bulle.appendChild(h);
            li.appendChild(bulle);
            messages.appendChild(li);
            dernier = Math.max(dernier, m.id);
        });
        $("messages-vide").classList.toggle("d-none", messages.children.length > 0);
        if (en_bas || nouveaux.some(function (m) { return m.moi; })) messages.scrollTop = messages.scrollHeight;
    }

    function charger_messages() {
        if (!ouvert) return Promise.resolve();
        const avec = ouvert.id;
        return appel("/amis/messages?avec=" + avec + "&apres=" + dernier).then(function (r) {
            if (!ouvert || ouvert.id !== avec) return;
            if (r.ok) {
                ajouter(r.messages);
                deja_charge = true;
                $("messages-vide").classList.toggle("d-none", messages.children.length > 0);
                // Ses messages sont lus : la pastille de son nom (et celle du menu) disparaît
                const a = amis.find(function (x) { return x.id === avec; });
                if (a && a.non_lus) charger();
            } else if (r.erreur === "pas_ami") {
                fermer();
                charger();
            }
        });
    }

    $("form-message-ami").addEventListener("submit", function (e) {
        e.preventDefault();
        const texte = champ.value.trim();
        if (!texte || !ouvert) return;
        const erreur = $("erreur-message-ami");
        appel("/amis/envoyer", { avec: ouvert.id, texte: texte }).then(function (r) {
            if (r.ok) {
                champ.value = "";
                erreur.classList.add("d-none");
                charger_messages();
            } else {
                erreur.textContent = r.erreur === "trop_vite" ? T("amis.erreur_trop_vite") : T("amis.erreur_reseau");
                erreur.classList.remove("d-none");
            }
        });
    });

    // Retirer un ami : une fenêtre demande de confirmer
    const confirmer = $("confirmer-retrait");
    let a_retirer = null, retour_focus = null;
    function demander_retrait(a, bouton) {
        a_retirer = a; retour_focus = bouton;
        $("titre-retrait").textContent = T("amis.retirer_titre", { pseudo: a.pseudo });
        confirmer.classList.remove("d-none");
        $("annuler-retrait").focus({ preventScroll: true });
    }
    function fermer_confirmation() {
        confirmer.classList.add("d-none");
        a_retirer = null;
        if (retour_focus && retour_focus.isConnected) retour_focus.focus({ preventScroll: true });
    }
    $("annuler-retrait").addEventListener("click", fermer_confirmation);
    confirmer.addEventListener("click", function (e) { if (e.target === confirmer) fermer_confirmation(); });
    confirmer.addEventListener("keydown", function (e) { if (e.key === "Escape") { e.stopPropagation(); fermer_confirmation(); } });
    $("valider-retrait").addEventListener("click", function () {
        if (!a_retirer) return;
        const bouton = $("valider-retrait"), cible = a_retirer;
        bouton.disabled = true;
        appel("/amis/retirer", { id: cible.id }).then(function () {
            bouton.disabled = false;
            confirmer.classList.add("d-none");
            a_retirer = null;
            if (ouvert && ouvert.id === cible.id) fermer();
            charger();
        });
    });

    charger().then(function () {
        // Ouverte depuis une invitation ou la pastille d'un ami : sa discussion directement (/amis?avec=ID)
        const avec = Number(racine.dataset.avec);
        let a = amis.find(function (x) { return x.id === avec; });
        // Sinon, sur grand écran : la dernière discussion (sur téléphone, la liste d'abord)
        if (!a && window.matchMedia("(min-width: 768px)").matches) {
            a = amis.slice().sort(function (x, y) { return (y.dernier || 0) - (x.dernier || 0); })[0];
        }
        if (a) ouvrir(a);
    });
    minuteur_liste = setInterval(function () { if (!document.hidden) charger(); }, 5000);
})();
