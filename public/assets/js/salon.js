// Qulture : un salon (page /salon/CODE) : une partie, seul ou jusqu'à 10 joueurs.
//
// La page garde une connexion WebSocket avec le salon (src/salon/objet.ts). À chaque changement, le serveur
// envoie l'état du salon vu par ce joueur ({type: "etat"}) ; ce script affiche l'écran qui correspond :
//   attente   salle d'attente (joueurs, réglages choisis par l'hôte, bouton "Lancer")
//   manche    l'image qui se dépixellise (manche.js), vies, réponses
//   resultat  la réponse, le classement de la manche, puis la manche suivante
//   fin       le classement final et les œuvres de la partie
// Le temps de la manche vient du serveur (heure de départ "debut") : tout le monde voit la même image au
// même moment, et c'est le serveur qui vérifie les réponses et compte les points.

(function () {
    const racine = document.getElementById("salon");
    if (!racine) return;
    const CODE = racine.dataset.code;
    const CATEGORIES = JSON.parse(racine.dataset.categories || "{}");   // nom de chaque catégorie, dans la langue de la page
    const DUREE_REVELATION = 1.5;   // fin de manche : temps pour dépixelliser ce qui reste (en s)

    // Le joueur est celui du compte connecté : le serveur connaît son identité et son pseudo (cookie de session)

    // ---------- Écrans ----------
    const $ = function (id) { return document.getElementById(id); };
    function montrer(id) {
        racine.querySelectorAll(".ecran").forEach(function (e) { e.classList.toggle("d-none", e.id !== id); });
        placer_chat(id);
    }

    // La discussion suit l'écran visible, et n'apparaît qu'à plusieurs (toujours dans un salon public : d'autres
    // joueurs peuvent arriver à tout moment)
    function placer_chat(id) {
        const bloc = $("bloc-chat");
        const place = racine.querySelector('.place-chat[data-ecran="' + id + '"]');
        if (place && bloc.parentNode !== place) {
            const en_bas = liste_chat.scrollHeight - liste_chat.scrollTop - liste_chat.clientHeight < 40;
            // Déplacer le bloc fait perdre le curseur : s'il était dans la discussion, on l'y remet
            const champ = $("champ-chat");
            const ecrivait = document.activeElement === champ;
            const debut = champ.selectionStart, fin = champ.selectionEnd;
            place.appendChild(bloc);
            if (en_bas) liste_chat.scrollTop = liste_chat.scrollHeight;
            if (ecrivait) {
                champ.focus({ preventScroll: true });
                champ.setSelectionRange(debut, fin);
            }
        }
        const plusieurs = etat && (etat.publique || etat.joueurs.filter(function (j) { return j.connecte; }).length > 1);
        const cache_avant = bloc.classList.contains("d-none");
        bloc.classList.toggle("d-none", !place || !plusieurs);
        // La discussion apparaît (page chargée ou rechargée, 2e joueur arrivé) : on montre les derniers messages
        if (cache_avant && !bloc.classList.contains("d-none")) liste_chat.scrollTop = liste_chat.scrollHeight;
    }
    function texte(element, valeur) { if (element) element.textContent = valeur; }
    const liste_chat = $("chat-messages");
    function jouer_son(nom, vitesse) { if (typeof QultureSons !== "undefined") QultureSons.jouer(nom, null, vitesse); }
    function musique(lancer) { if (typeof QultureSons !== "undefined") QultureSons.musique(lancer); }
    // Musique d'ambiance : "salon" (partie publique, en attendant des joueurs), "site" (salle d'attente d'un
    // salon privé, fin de partie), false (pendant les manches)
    function ambiance(mode) { if (typeof QultureSons !== "undefined" && QultureSons.ambiance) QultureSons.ambiance(mode); }

    // ---------- Connexion ----------
    let ws = null;
    let arret = false;          // erreur définitive (salon introuvable...) : on ne se reconnecte plus
    let essais = 0;
    // Heure du serveur = performance.now() + decalage. performance.now() ne recule ni ne saute jamais, même si
    // l'heure du téléphone est corrigée pendant qu'on est sur une autre application (avec Date.now(), un saut
    // d'horloge faisait croire la manche presque finie : image toute nette alors qu'il restait du temps).
    let decalage = null;        // heure du serveur - performance.now() (ms)
    let etat = null;            // dernier état reçu
    let fiche = null;           // fiche de l'œuvre de la manche (une fois finie)
    let recap = [];             // œuvres de la partie (écran de fin)

    function heure_serveur() { return decalage === null ? Date.now() : performance.now() + decalage; }
    // L'heure d'un message du serveur : il met un peu de temps à arriver, l'écart le plus grand est le plus juste
    let heure_a_refaire = false;   // de retour sur l'onglet : la prochaine heure reçue remplace l'ancienne
    function noter_heure(maintenant) {
        const ecart = maintenant - performance.now();
        decalage = decalage === null || heure_a_refaire ? ecart : Math.max(decalage, ecart);
        heure_a_refaire = false;
    }
    // De retour sur l'onglet : le navigateur a pu être mis en pause (performance.now() aussi, sur certains
    // téléphones) : on redemande l'heure du serveur, qui remplacera l'estimation d'avant
    // (sur_document : écouteurs posés sur le document, retirés en quittant le salon, voir fermer_salon)
    const ecouteurs = new AbortController();
    function sur_document(type, action, capture) {
        document.addEventListener(type, action, { capture: Boolean(capture), signal: ecouteurs.signal });
    }
    sur_document("visibilitychange", function () {
        if (document.hidden || !ws || ws.readyState !== WebSocket.OPEN) return;
        heure_a_refaire = true;
        envoyer({ type: "heure" });
    });

    function connecter() {
        if (arret) return;   // salon quitté pendant l'attente d'une nouvelle connexion
        const protocole = location.protocol === "https:" ? "wss://" : "ws://";
        const params = new URLSearchParams({ lang: QULTURE_LANGUE });
        ws = new WebSocket(protocole + location.host + "/salon/" + CODE + "/ws?" + params.toString());
        decalage = null;
        ws.onopen = function () { essais = 0; };
        ws.onmessage = function (e) {
            let message;
            try { message = JSON.parse(e.data); } catch (err) { return; }
            recevoir(message);
        };
        ws.onclose = function () {
            if (arret) return;
            // Toujours impossible de se connecter : on recharge la page (si la session a expiré, le serveur
            // renvoie vers la connexion ; si le salon a disparu, vers la liste des salons)
            if (essais >= 5) { location.reload(); return; }
            texte($("texte-connexion"), T("salon.connexion_perdue"));
            if (etat) montrer("ecran-connexion");
            arreter_manche();
            manche_affichee = 0;   // à la reconnexion, la manche en cours est réaffichée depuis le début
            setTimeout(connecter, Math.min(10000, 500 * Math.pow(2, essais++)));
        };
    }
    function envoyer(message) {
        if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(message));
    }
    // Garde la connexion ouverte (certains réseaux coupent une connexion silencieuse)
    const minuteurs = [];   // arrêtés en quittant le salon sans recharger la page (fermer_salon)
    minuteurs.push(setInterval(function () { envoyer({ type: "ping" }); }, 30000));

    const ERREURS_DEFINITIVES = ["introuvable", "plein", "autre_onglet", "jeton", "pseudo", "exclu", "verrouille"];
    function recevoir(message) {
        if (message.type === "etat") {
            noter_heure(message.maintenant);
            etat = message.salon;
            fiche = message.oeuvre || null;
            recap = message.oeuvres || [];
            afficher_etat();
        } else if (message.type === "heure") {
            noter_heure(message.maintenant);
        } else if (message.type === "chat") {
            // Petit son quand quelqu'un d'autre écrit
            if (etat && message.message && message.message.joueur !== etat.toi && message.message.numero > dernier_message) jouer_son("clic");   // même son qu'un message qu'on envoie
            ajouter_messages([message.message]);
        } else if (message.type === "verdict") {
            recevoir_verdict(message);
        } else if (message.type === "erreur") {
            recevoir_erreur(message.erreur);
        }
    }

    function recevoir_erreur(erreur) {
        if (ERREURS_DEFINITIVES.indexOf(erreur) !== -1) {
            arret = true;
            arreter_manche();
            const cle = "salon.erreur." + erreur;
            texte($("texte-erreur"), T(cle) !== cle ? T(cle) : T("salon.erreur.inconnue"));
            montrer("ecran-erreur");
        } else if (erreur === "trop_vite" || erreur === "reponse_chat") {
            const zone = $("chat-erreur");
            texte(zone, T(erreur === "trop_vite" ? "salon.chat_trop_vite" : "salon.chat_reponse"));
            zone.classList.remove("d-none");
            clearTimeout(zone.minuteur);
            zone.minuteur = setTimeout(function () { zone.classList.add("d-none"); }, 3000);
        } else if (erreur === "aucune_oeuvre") {
            const zone = $("erreur-lancer");
            texte(zone, T("salon.erreur.aucune_oeuvre"));
            zone.classList.remove("d-none");
        }
        // Les autres refus (réponse arrivée après la fin, pas l'hôte...) ne demandent rien
    }

    // ---------- Joueurs ----------
    const moi = function () { return etat.joueurs.find(function (j) { return j.id === etat.toi; }); };
    const suis_hote = function () { return etat && etat.toi !== null && etat.toi === etat.hote; };

    // Photo de profil du joueur, ou silhouette grise (comme dans le menu)
    function avatar(photo) {
        if (photo && /^[0-9a-f]{24}$/.test(photo)) {
            const img = document.createElement("img");
            img.className = "avatar joueur-avatar";
            img.alt = "";
            img.width = img.height = 32;
            img.src = "/photo/" + photo;
            return img;
        }
        const vide = document.createElement("span");
        vide.className = "avatar avatar-vide joueur-avatar";
        vide.innerHTML = '<svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><circle cx="8" cy="5.6" r="2.9"/><path d="M2.6 14.2c.4-3 2.6-4.8 5.4-4.8s5 1.8 5.4 4.8z"/></svg>';
        return vide;
    }

    // Une ligne de joueur : photo, pseudo (+ hôte / toi), détail (statut de la manche), score. Les pseudos sont
    // écrits par les joueurs : toujours en textContent, jamais en HTML.
    function ligne_joueur(j, avec_statut) {
        const li = document.createElement("li");
        li.className = "list-group-item" + (j.id === etat.toi ? " joueur-moi" : "") + (j.connecte ? "" : " joueur-parti");
        li.appendChild(avatar(j.photo));
        // Pseudo : un lien vers son profil (ouvert par-dessus le salon, superposition.js)
        const nom = document.createElement("a");
        nom.className = "joueur-pseudo lien-profil";
        nom.href = "/joueur/" + encodeURIComponent(j.pseudo);
        nom.textContent = j.pseudo;
        li.appendChild(nom);
        // Hôte du salon : une petite couronne dorée, avant les badges
        if (j.id === etat.hote) {
            const couronne = document.createElement("span");
            couronne.className = "badge-joueur badge-hote";
            couronne.title = T("salon.couronne");
            couronne.setAttribute("aria-label", T("salon.couronne"));
            couronne.setAttribute("role", "img");
            couronne.innerHTML = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2.2 12.6h11.6l.9-7.4-3.7 2.9L8 2.9 5 8.1 1.3 5.2z"/></svg>';
            li.appendChild(couronne);
        }
        // Badges du compte (Pionnier...) : une petite pastille orange avec un drapeau, le nom au survol
        (j.badges || []).forEach(function (b) {
            const badge = document.createElement("span");
            badge.className = "badge-joueur badge-" + b;
            badge.title = T("badge." + b);
            badge.setAttribute("aria-label", T("badge." + b));
            badge.setAttribute("role", "img");
            badge.innerHTML = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 1.5v13M3.6 2.2h8.6l-2 3 2 3H3.6"/></svg>';
            li.appendChild(badge);
        });
        // Pas encore ami : petit bouton pour lui envoyer une demande d'ami
        // (salle d'attente et fin de partie : pendant les manches, le classement reste sobre)
        if (j.id !== etat.toi && relations_chargees && !relations[cle_pseudo(j.pseudo)] && (etat.phase === "attente" || etat.phase === "fin")) {
            li.appendChild(bouton_ajout_ami(j));
        }
        const etiquettes = [];
        // (pas d'étiquette « hôte » ni « toi » : ta ligne est déjà surlignée)
        if (!j.connecte) etiquettes.push(T("salon.deconnecte"));
        if (etiquettes.length) {
            const e = document.createElement("span");
            e.className = "joueur-etiquette";
            e.textContent = etiquettes.join(" · ");
            li.appendChild(e);
        }
        // L'hôte peut donner son rôle à un autre joueur ou l'exclure : seulement dans la salle d'attente
        if (suis_hote() && j.id !== etat.toi && etat.phase === "attente") li.appendChild(actions_joueur(j));
        if (avec_statut && j.statut) {
            const s = document.createElement("span");
            s.className = "joueur-statut " + j.statut;
            if (j.statut === "trouve") {
                s.textContent = T("salon.trouve", { temps: String(j.temps).replace(".", T("decimal")) }) + " · " + T("salon.points", { n: j.points });
            } else if (j.statut === "perdu") {
                s.textContent = T("salon.perdu");
            } else {
                s.textContent = etat.phase === "manche" ? T("salon.cherche") : T("salon.pas_trouve");
            }
            li.appendChild(s);
        }
        // Ses mauvaises réponses de la manche, barrées
        if (avec_statut && j.ratees && j.ratees.length) {
            const r = document.createElement("span");
            r.className = "joueur-ratees";
            j.ratees.forEach(function (texte_ratee) {
                const e = document.createElement("s");
                e.className = "ratee";
                e.textContent = texte_ratee;
                r.appendChild(e);
            });
            li.appendChild(r);
        }
        if (etat.phase !== "attente") {
            const score = document.createElement("span");
            score.className = "joueur-score";
            score.textContent = T("salon.pts", { n: j.score });
            li.appendChild(score);
        }
        return li;
    }
    // Boutons de l'hôte sur la ligne d'un joueur. Exclure demande une confirmation (un 2e clic dans les 4 s).
    let a_exclure = null;   // { id, jusqua } : joueur dont l'exclusion attend d'être confirmée
    // ---------- Amis ----------
    // Pseudos de mes amis et de ceux à qui j'ai déjà demandé (pas de bouton "ajouter" pour eux)
    let relations = {}, relations_chargees = false;
    const cle_pseudo = function (p) { return p.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase(); };
    function appel_amis(adresse, donnees) {
        const options = { credentials: "same-origin", headers: { Accept: "application/json" } };
        if (donnees) {
            options.method = "POST";
            options.headers["Content-Type"] = "application/json";
            options.body = JSON.stringify(donnees);
        }
        return fetch(adresse, options).then(function (r) { return r.json(); }).catch(function () { return { ok: false }; });
    }
    function charger_relations() {
        return appel_amis("/amis/liste").then(function (d) {
            if (!d || !d.amis) return d;
            relations = {};
            d.amis.concat(d.envoyees || []).forEach(function (a) { relations[cle_pseudo(a.pseudo)] = true; });
            relations_chargees = true;
            if (etat) afficher_etat();
            return d;
        });
    }
    charger_relations();
    minuteurs.push(setInterval(function () { if (!document.hidden) charger_relations(); }, 60000));

    function bouton_ajout_ami(j) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "btn btn-sm btn-contour btn-joueur btn-ajout-ami";
        b.innerHTML = '<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="6" cy="5" r="2.8"/><path d="M1 14c.4-3 2.4-4.6 5-4.6s4.6 1.6 5 4.6zM13 5v5M10.5 7.5h5"/></svg>';
        b.title = T("amis.ajouter_ami") + " : " + j.pseudo;
        b.setAttribute("aria-label", b.title);
        b.addEventListener("click", function () {
            b.disabled = true;
            appel_amis("/amis/demander", { pseudo: j.pseudo }).then(function (r) {
                if (r.ok || r.erreur === "deja_ami" || r.erreur === "deja_demande") {
                    relations[cle_pseudo(j.pseudo)] = true;
                    b.textContent = "✓";
                    b.title = r.relation === "ami" ? T("amis.maintenant_amis", { pseudo: j.pseudo }) : T("amis.ajout_envoye");
                    if (typeof QultureNotifsAmis !== "undefined") QultureNotifsAmis.maj();
                } else {
                    b.disabled = false;
                }
            });
        });
        return b;
    }

    // Inviter des amis : la liste s'ouvre sous le bouton, chaque ami a son bouton "Inviter"
    const liste_inviter = $("liste-inviter");
    const bouton_inviter = $("bouton-inviter");
    if (bouton_inviter) bouton_inviter.parentElement.addEventListener("show.bs.dropdown", function () {
        const message = function (cle) {
            const p = document.createElement("p");
            p.className = "dropdown-item-text small text-body-secondary mb-0";
            p.textContent = T(cle);
            return p;
        };
        liste_inviter.replaceChildren(message("amis.inviter_chargement"));
        charger_relations().then(function (d) {
            if (!d || !d.amis) { liste_inviter.replaceChildren(message("amis.erreur_reseau")); return; }
            if (!d.amis.length) { liste_inviter.replaceChildren(message("amis.inviter_aucun")); return; }
            // En ligne d'abord
            const rang = function (a) { return a.statut === "en_ligne" ? 0 : a.statut === "en_partie" ? 1 : a.statut === "absent" ? 2 : 3; };
            const amis = d.amis.slice().sort(function (x, y) { return rang(x) - rang(y); });
            liste_inviter.replaceChildren.apply(liste_inviter, amis.map(function (a) {
                const ligne = document.createElement("div");
                ligne.className = "dropdown-item-text d-flex align-items-center gap-2 ligne-inviter";
                const zone = document.createElement("span");
                zone.className = "position-relative";
                zone.appendChild(avatar(a.photo));
                const point = document.createElement("span");
                point.className = "point-statut " + (a.statut || "hors_ligne");
                zone.appendChild(point);
                const nom = document.createElement("div");
                nom.className = "min-w-0 flex-grow-1";
                const pseudo = document.createElement("div");
                pseudo.className = "fw-bold text-truncate";
                pseudo.textContent = a.pseudo;
                const statut = document.createElement("div");
                statut.className = "small statut-ami";
                const ici = a.statut === "en_partie" && a.salon === CODE;
                statut.textContent = ici ? T("amis.deja_la") : T(a.statut === "en_partie" ? "amis.en_partie" : a.statut === "en_ligne" ? "amis.en_ligne" : a.statut === "absent" ? "amis.absent" : "amis.hors_ligne");
                nom.append(pseudo, statut);
                const b = document.createElement("button");
                b.type = "button";
                b.className = "btn btn-sm btn-primary";
                b.textContent = T("amis.inviter_un");
                b.disabled = ici;
                b.addEventListener("click", function () {
                    b.disabled = true;
                    appel_amis("/amis/inviter", { avec: a.id, salon: CODE }).then(function (r) {
                        b.textContent = r.ok ? T("amis.invite") : T("amis.erreur_reseau");
                        if (!r.ok) setTimeout(function () { b.disabled = false; b.textContent = T("amis.inviter_un"); }, 2000);
                    });
                });
                ligne.append(zone, nom, b);
                return ligne;
            }));
        });
    });

    function actions_joueur(j) {
        const zone = document.createElement("span");
        zone.className = "joueur-actions";
        if (j.connecte) {
            const hote = document.createElement("button");
            hote.type = "button";
            // Donner la couronne (le rôle d'hôte) : une couronne avec un "+", l'explication au survol
            hote.className = "btn btn-sm btn-contour btn-joueur btn-couronne";
            hote.innerHTML = '<svg class="icone-couronne" viewBox="0 0 16 16" aria-hidden="true"><path d="M2.2 12.6h11.6l.9-7.4-3.7 2.9L8 2.9 5 8.1 1.3 5.2z"/></svg><span aria-hidden="true">+</span>';
            hote.title = T("salon.nommer_hote_aide", { pseudo: j.pseudo });
            hote.setAttribute("aria-label", hote.title);
            hote.addEventListener("click", function () { envoyer({ type: "hote", joueur: j.id }); });
            zone.appendChild(hote);
        }
        const confirmer = a_exclure && a_exclure.id === j.id && Date.now() < a_exclure.jusqua;
        const exclure = document.createElement("button");
        exclure.type = "button";
        exclure.className = "btn btn-sm btn-danger btn-joueur";
        exclure.textContent = T(confirmer ? "salon.exclure_confirmer" : "salon.exclure");
        exclure.title = T("salon.exclure_aide", { pseudo: j.pseudo });
        exclure.addEventListener("click", function () {
            if (a_exclure && a_exclure.id === j.id && Date.now() < a_exclure.jusqua) {
                a_exclure = null;
                envoyer({ type: "exclure", joueur: j.id });
            } else {
                a_exclure = { id: j.id, jusqua: Date.now() + 4000 };
                exclure.textContent = T("salon.exclure_confirmer");
                setTimeout(function () {
                    if (a_exclure && a_exclure.id === j.id && Date.now() >= a_exclure.jusqua) {
                        a_exclure = null;
                        exclure.textContent = T("salon.exclure");
                    }
                }, 4100);
            }
        });
        zone.appendChild(exclure);
        return zone;
    }

    function afficher_joueurs(liste_id, avec_statut) {
        const liste = $(liste_id);
        liste.replaceChildren.apply(liste, etat.joueurs.map(function (j) { return ligne_joueur(j, avec_statut); }));
    }

    // ---------- État reçu -> écran ----------
    function afficher_etat() {
        // Nouvelle partie (salle d'attente, ou "Rejouer" depuis l'écran de fin) : son record sera relu
        if (etat.phase === "attente" || (phase_precedente === "fin" && etat.phase !== "fin")) { record_demande = false; record_avant = null; record_fete = false; }
        phase_precedente = etat.phase;
        ajouter_messages(etat.chat || []);
        if (etat.phase !== "fin") fin_affichee = false;
        if (etat.phase === "attente") afficher_attente();
        else if (etat.phase === "fin") afficher_fin();
        else afficher_jeu();
    }

    // ---------- Salle d'attente ----------
    const form_salon = $("form-salon");
    let reglages_recus = false;   // l'hôte n'applique les réglages du serveur qu'une fois (sinon ils écraseraient sa saisie)

    function afficher_attente() {
        arreter_manche();
        manche_affichee = 0;
        montrer("ecran-attente");
        // Musique d'attente seulement en partie publique (on attend des joueurs) ; sinon la playlist du site,
        // qui continue alors sans coupure en quittant le salon
        ambiance(etat.publique ? "salon" : "site");
        afficher_joueurs("liste-attente", false);
        // Joueurs présents / places du salon
        texte($("nombre-joueurs"), "(" + etat.joueurs.filter(function (j) { return j.connecte; }).length + "/" + (racine.dataset.max || 10) + ")");
        const hote = suis_hote();
        racine.querySelectorAll(".champs-salon").forEach(function (f) { f.disabled = !hote; });
        $("bouton-lancer").classList.toggle("d-none", !hote);
        // Salon public : pas de réglages à montrer, seulement le départ automatique
        form_salon.classList.toggle("d-none", etat.publique);
        $("carte-public").classList.toggle("d-none", !etat.publique);
        maj_textes_public();
        if (!hote || !reglages_recus) appliquer_reglages(etat.filtres);
        reglages_recus = hote;
        // Verrou : l'hôte le met ou l'enlève ; les autres voient seulement si le salon est verrouillé
        const verrou = $("bouton-verrou");
        verrou.classList.toggle("d-none", !hote);
        verrou.classList.toggle("active", etat.verrouille);
        verrou.setAttribute("aria-pressed", String(etat.verrouille));
        verrou.textContent = T(etat.verrouille ? "salon.deverrouiller" : "salon.verrouiller");
        $("mention-verrou").classList.toggle("d-none", hote || !etat.verrouille);
    }
    // Salon public : "La partie commence dans 12 s" (salle d'attente) / "Nouvelle partie dans 8 s" (écran de fin)
    function maj_textes_public() {
        if (!etat || !etat.publique) return;
        const reste = etat.fin ? Math.max(0, Math.ceil((etat.fin - heure_serveur()) / 1000)) : null;
        if (etat.phase === "attente") {
            texte($("texte-public"), reste !== null ? T("salon.public_depart", { n: reste }) : T("salon.public_attente"));
        } else if (etat.phase === "fin") {
            texte($("attente-hote-fin"), reste !== null ? T("salon.public_nouvelle", { n: reste }) : "");
        }
    }
    minuteurs.push(setInterval(maj_textes_public, 500));

    $("bouton-verrou").addEventListener("click", function () {
        envoyer({ type: "verrou", ferme: !etat.verrouille });
    });

    // ---------- Discussion (salle d'attente, et pendant la partie à plusieurs) ----------
    let dernier_message = 0;   // numéro du dernier message affiché

    function ajouter_messages(messages) {
        const nouveaux = messages.filter(function (m) { return m.numero > dernier_message; });
        if (!nouveaux.length) return;
        // (premiers messages reçus, page rechargée comprise : on descend tout en bas)
        const en_bas = dernier_message === 0 || liste_chat.scrollHeight - liste_chat.scrollTop - liste_chat.clientHeight < 40;
        let de_moi = false;
        nouveaux.forEach(function (m) {
            const li = document.createElement("li");
            li.className = "chat-message" + (m.joueur === etat.toi ? " chat-moi" : "");
            li.appendChild(avatar(m.photo));
            const corps = document.createElement("div");
            corps.className = "chat-corps";
            const auteur = document.createElement("a");
            auteur.className = "chat-auteur lien-profil";
            auteur.href = "/joueur/" + encodeURIComponent(m.pseudo);
            auteur.textContent = m.pseudo;
            const contenu = document.createElement("span");
            contenu.className = "chat-texte";
            contenu.textContent = m.texte;   // texte brut : jamais interprété comme du HTML
            // Message fait seulement d'émojis (3 au plus) : affiché en grand
            if (/^(?:\p{Extended_Pictographic}(?:\uFE0F|\u200D\p{Extended_Pictographic})*\s*){1,3}$/u.test(m.texte.trim())) contenu.classList.add("chat-emojis");
            corps.append(auteur, contenu);
            li.appendChild(corps);
            // Plusieurs messages de suite du même joueur : photo et pseudo une seule fois
            const precedent = liste_chat.lastElementChild;
            if (precedent && precedent.dataset.joueur === m.joueur) li.classList.add("chat-suite");
            li.dataset.joueur = m.joueur;
            liste_chat.appendChild(li);
            if (m.joueur === etat.toi) de_moi = true;
        });
        while (liste_chat.children.length > 50) liste_chat.firstElementChild.remove();
        dernier_message = nouveaux[nouveaux.length - 1].numero;
        $("chat-vide").classList.add("d-none");
        if (en_bas || de_moi) liste_chat.scrollTop = liste_chat.scrollHeight;
    }

    // Émojis : ajoutés dans le message, là où est le curseur (la palette reste ouverte pour en mettre plusieurs)
    racine.querySelectorAll(".palette-emojis .emoji").forEach(function (b) {
        b.addEventListener("click", function () {
            const champ = $("champ-chat");
            const debut = champ.selectionStart ?? champ.value.length, fin = champ.selectionEnd ?? champ.value.length;
            const texte = champ.value.slice(0, debut) + b.dataset.emoji + champ.value.slice(fin);
            if (texte.length > champ.maxLength) return;
            champ.value = texte;
            const pos = debut + b.dataset.emoji.length;
            champ.focus({ preventScroll: true });
            champ.setSelectionRange(pos, pos);
        });
    });

    $("form-chat").addEventListener("submit", function (e) {
        e.preventDefault();
        const champ = $("champ-chat");
        const texte = champ.value.trim();
        if (!texte) return;
        envoyer({ type: "chat", texte: texte });
        champ.value = "";
        champ.focus();
    });

    // Met dans le formulaire les réglages choisis par l'hôte
    function appliquer_reglages(filtres) {
        const p = new URLSearchParams(filtres);
        const type = p.get("type");
        const radio_type = form_salon.querySelector('input[name=type][value="' + CSS.escape(type || "") + '"]');
        if (radio_type) radio_type.checked = true;
        const radio_sorte = form_salon.querySelector('input[name=sorte][value="' + CSS.escape(p.get("sorte") || "tous") + '"]');
        if (radio_sorte) radio_sorte.checked = true;
        const radio_niveau = form_salon.querySelector('input[name=niveau][value="' + CSS.escape(p.get("niveau") || "grand_public") + '"]');
        if (radio_niveau) radio_niveau.checked = true;
        // Déroulement de la partie (nombre de manches, durée, vies)
        [["manches", "10"], ["duree", "30"], ["vies", "3"]].forEach(function (choix) {
            const radio = form_salon.querySelector('input[name=' + choix[0] + '][value="' + CSS.escape(p.get(choix[0]) || choix[1]) + '"]');
            if (radio) radio.checked = true;
        });
        form_salon.querySelectorAll("[data-pour]").forEach(function (bloc) {
            const ce_type = bloc.dataset.pour.split(" ").indexOf(type) !== -1;
            bloc.querySelectorAll("input[name=annee_min]").forEach(function (c) { c.value = (ce_type && p.get("annee_min")) || c.min; });
            bloc.querySelectorAll("input[name=annee_max]").forEach(function (c) { c.value = (ce_type && p.get("annee_max")) || c.max; });
            bloc.querySelectorAll("input[name='genres[]']").forEach(function (c) {
                c.checked = ce_type && p.getAll("genres[]").indexOf(c.value) !== -1;
            });
            bloc.querySelectorAll("input[name='plateformes[]']").forEach(function (c) {
                c.checked = ce_type && p.getAll("plateformes[]").indexOf(c.value) !== -1;
            });
        });
        if (typeof QultureReglages !== "undefined") QultureReglages.maj(form_salon);
    }

    // L'hôte change un réglage : envoyé au serveur (qui le transmet aux autres) un instant après
    let minuteur_reglages = null;
    function envoyer_reglages() {
        clearTimeout(minuteur_reglages);
        minuteur_reglages = setTimeout(function () {
            if (!suis_hote()) return;
            envoyer({ type: "reglages", filtres: new URLSearchParams(new FormData(form_salon)).toString() });
        }, 250);
    }
    form_salon.addEventListener("change", envoyer_reglages);
    form_salon.addEventListener("input", envoyer_reglages);
    form_salon.addEventListener("submit", function (e) { e.preventDefault(); });

    $("bouton-lancer").addEventListener("click", function () {
        $("erreur-lancer").classList.add("d-none");
        // Les derniers réglages d'abord, puis le départ (les messages arrivent dans l'ordre)
        clearTimeout(minuteur_reglages);
        envoyer({ type: "reglages", filtres: new URLSearchParams(new FormData(form_salon)).toString() });
        envoyer({ type: "lancer" });
    });

    // Quitter le salon par un autre chemin (logo, menu, Jouer, profil, pied de page, déconnexion...) : la même
    // fenêtre de confirmation que le bouton "Quitter le salon" ; "Quitter" mène alors là où on voulait aller
    const modale_quitter = $("modale-quitter");
    const confirmer_quitter = $("confirmer-quitter");
    let envoi_confirme = null;   // formulaire à envoyer après confirmation (déconnexion)
    let retour_demande = false;  // la confirmation vient du bouton "retour" du navigateur
    let depart_confirme = false; // "Quitter" cliqué : plus aucune question
    function demander_confirmation(destination, formulaire) {
        if (!modale_quitter || !window.bootstrap) return false;
        confirmer_quitter.setAttribute("href", destination || "/salon");
        envoi_confirme = formulaire || null;
        bootstrap.Modal.getOrCreateInstance(modale_quitter).show();
        return true;
    }
    if (modale_quitter) {
        modale_quitter.addEventListener("hidden.bs.modal", function () {
            confirmer_quitter.setAttribute("href", "/salon");
            envoi_confirme = null;
            retour_demande = false;
        });
        confirmer_quitter.addEventListener("click", function (e) {
            depart_confirme = true;
            if (retour_demande) {
                // Retour arrière du navigateur confirmé : on recule pour de bon (2 pas : la garde, puis le salon)
                e.preventDefault();
                e.stopImmediatePropagation();
                history.go(-2);
                // Pas de page avant le salon (onglet ouvert directement dessus) : la liste des salons
                setTimeout(function () { if (document.body.contains(racine)) location.href = "/salon"; }, 600);
                return;
            }
            if (!envoi_confirme) {
                // Lien vers une page simple du site, avec la playlist qui joue : on quitte sans recharger la page,
                // la musique continue (navigation.js)
                const cible = confirmer_quitter.href;
                if (typeof QultureNavigation === "undefined" || !QultureNavigation.peut_quitter || !QultureNavigation.peut_quitter(cible)) return;
                e.preventDefault();
                e.stopImmediatePropagation();
                modale_quitter.addEventListener("hidden.bs.modal", function () {
                    fermer_salon();
                    if (!QultureNavigation.quitter(cible)) location.href = cible;
                }, { once: true });
                bootstrap.Modal.getOrCreateInstance(modale_quitter).hide();
                return;
            }
            e.preventDefault();
            const f = envoi_confirme;
            f.dataset.confirme = "1";
            HTMLFormElement.prototype.submit.call(f);
        });
    }
    // (phase de capture : avant le son du clic et la navigation sans rechargement, qui changeraient de page)
    sur_document("click", function (e) {
        if (!etat || e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
        const lien = e.target.closest && e.target.closest("a[href]");
        if (!lien || lien === confirmer_quitter || lien.target === "_blank" || lien.hasAttribute("download")) return;
        if (lien.classList.contains("lien-langue")) return;   // même salon, dans l'autre langue
        const url = new URL(lien.href, location.href);
        if (url.origin !== location.origin || url.pathname === location.pathname) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        jouer_son("clic");
        demander_confirmation(url.href);
    }, true);
    sur_document("submit", function (e) {
        const f = e.target;
        if (!etat || !f.closest(".navbar") || f.dataset.confirme === "1") return;
        e.preventDefault();
        e.stopImmediatePropagation();
        demander_confirmation("/salon", f);
    }, true);

    // On quitte le salon sans recharger la page : connexion fermée (sans se reconnecter), minuteurs arrêtés,
    // écouteurs du document retirés (sinon le salon quitté resterait en mémoire)
    function fermer_salon() {
        arret = true;
        arreter_manche();
        saisie_ouverte = false;
        etat = null;
        minuteurs.forEach(clearInterval);
        clearTimeout(minuteur_suivante);
        clearTimeout(minuteur_reglages);
        ecouteurs.abort();
        if (ws) { try { ws.close(); } catch (err) { /* déjà fermée */ } }
        // Plus de musique du salon (attente d'une partie publique, musique de la manche) : la playlist du site
        musique(false);
        ambiance("site");
    }

    // Autre page ouverte sans recharger (navigation.js, retour arrière confirmé...) : le salon s'arrête
    sur_document("qulture:quitte-page", function () { if (!arret) fermer_salon(); });

    // Rafraîchir (F5) ou changer de langue : pas de fenêtre "Quitter le site ?" (on revient dans le même salon)

    // Retour / avant du navigateur : une "garde" (même adresse) est posée au-dessus du salon. Reculer revient
    // sur le salon : on remet la garde et on ouvre la fenêtre de confirmation ; "Quitter" recule pour de bon.
    if (history.pushState) {
        history.replaceState({ salon: CODE }, "", location.href);
        history.pushState({ salon: CODE, garde: true }, "", location.href);
        // (salon quitté puis bouton "avant" : voir navigation.js)
        window.addEventListener("popstate", function (e) {
            if (!document.body.contains(racine)) return;
            if (depart_confirme || (e.state && e.state.garde)) return;
            history.pushState({ salon: CODE, garde: true }, "", location.href);
            if (!etat) return;
            if (demander_confirmation("/salon")) retour_demande = true;
        }, { signal: ecouteurs.signal });
    }

    // Code du salon flouté par défaut : un clic l'affiche (ou le floute à nouveau)
    const code_visible = $("code-salon-visible");
    if (code_visible) code_visible.addEventListener("click", function () {
        const floute = code_visible.classList.toggle("floute");
        code_visible.setAttribute("aria-pressed", String(!floute));
        code_visible.title = floute ? code_visible.dataset.montrer : code_visible.dataset.cacher;
    });

    // Copier le code du salon, ou le lien pour le rejoindre (menu du bouton à côté du code)
    racine.querySelectorAll("[data-copier]").forEach(function (choix) {
        choix.addEventListener("click", function () {
            const valeur = choix.dataset.copier === "code" ? CODE : location.origin + "/salon/" + CODE;
            const bouton = $("bouton-copier");
            const etiquette = bouton.querySelector(".texte-copier");
            const fini = function () {
                if (!etiquette.dataset.avant) etiquette.dataset.avant = etiquette.textContent;
                etiquette.textContent = bouton.dataset.copie;
                bouton.classList.add("copie");
                clearTimeout(bouton.minuteur);
                bouton.minuteur = setTimeout(function () {
                    etiquette.textContent = etiquette.dataset.avant;
                    bouton.classList.remove("copie");
                }, 1500);
            };
            if (navigator.clipboard) navigator.clipboard.writeText(valeur).then(fini, function () {});
        });
    });

    // ---------- Manche ----------
    const canvas = $("canvas-quiz");
    const pixels = QultureManche.pixels(canvas);
    const chrono = QultureManche.chrono($("barre-temps"), $("timer"));
    const form = $("form-reponse");
    const input = $("input-reponse");
    const zone_vies = $("vies");
    const affichage_score = $("score");
    const affichage_gain = $("gain");
    const titre_manche = $("titre-manche");
    const sous_titre = $("sous-titre-manche");
    const fin = $("fin-manche");
    // Textes d'origine du titre de la manche (remis à chaque nouvelle manche)
    const TITRE_QUESTION = titre_manche.innerHTML;
    const QUESTIONS = JSON.parse(racine.dataset.questions || "{}");   // question de la manche, par catégorie
    const TITRES_OEUVRES = JSON.parse(racine.dataset.oeuvres || "{}");   // titre des œuvres à la fin, par catégorie

    let manche_affichee = 0;    // manche à l'écran : "numéro:début" (voir cle_manche)
    // Une manche est reconnue à son numéro et à son heure de début : si le salon remplace son œuvre (image en
    // panne sur le site d'origine), elle repart avec une autre image, même numéro.
    function cle_manche() { return etat.numero + ":" + etat.debut; }
    let image = null;
    let image_prete = false;
    let image_nette = false;
    let animation = null;       // requestAnimationFrame en cours
    let saisie_ouverte = false;
    let mon_tour_fini = false;  // j'ai trouvé ou perdu mes vies : j'attends les autres
    let resultat_affiche = false;
    let vies = 3;               // vies restantes (null : illimitées)
    let arreter_gain = null;    // arrête l'animation du score en cours (voir QultureManche.animer_gain)

    function afficher_vies() {
        if (vies === null) {   // vies illimitées : un cœur et le signe infini
            zone_vies.innerHTML = '<img src="/assets/img/coeur.svg" alt="" style="height: 1.5em;"><span class="vies-infinies">∞</span>';
            zone_vies.setAttribute("aria-label", T("salon.vies_illimitees"));
            return;
        }
        // Vies perdues : leur place reste, un cœur en pointillés
        const perdues = Math.max(0, ((etat && etat.vies_max) || 0) - Math.max(0, vies));
        zone_vies.innerHTML = '<img src="/assets/img/coeur.svg" alt="" style="height: 1.5em;">'.repeat(Math.max(0, vies))
            + '<img class="coeur-vide" src="/assets/img/coeur-vide.svg" alt="" style="height: 1.5em;">'.repeat(perdues);
        zone_vies.setAttribute("aria-label", T(vies > 1 ? "jeu.vies_restantes" : "jeu.vie_restante", { n: vies }));
    }
    function annoncer(message) { texte($("annonce"), message); }

    function ouvrir_saisie(ouverte) {
        saisie_ouverte = ouverte;
        if (!ouverte && typeof fermer_suggestions === "function") fermer_suggestions();
        input.disabled = !ouverte;
        form.querySelector("button").disabled = !ouverte;
        // Le curseur va dans le champ de réponse, sauf si le joueur est EN TRAIN d'écrire ailleurs (une touche
        // tapée dans la discussion il y a moins de 2 s) : sinon la fin de son message partirait comme réponse.
        // (Un message commencé puis laissé de côté ne bloque plus : avant, le curseur restait dans la discussion.)
        const actif = document.activeElement;
        const ecrit_ailleurs = actif && actif !== input && actif.matches("input[type=text], textarea")
            && Date.now() - derniere_frappe_ailleurs < 2000;
        if (ouverte && !ecrit_ailleurs) input.focus({ preventScroll: true });
    }
    let derniere_frappe_ailleurs = 0;
    sur_document("keydown", function (e) {
        const cible = e.target;
        if (cible !== input && cible.matches && cible.matches("input[type=text], textarea")) {
            derniere_frappe_ailleurs = Date.now();
            return;
        }
        // Une lettre tapée pendant la manche alors que le curseur n'est nulle part (clic sur l'image, sur la
        // page...) : elle va dans le champ de réponse
        if (!saisie_ouverte || cible === input || e.ctrlKey || e.metaKey || e.altKey || e.key.length !== 1) return;
        if (cible.closest && cible.closest("input, textarea, select, [contenteditable], .modal.show")) return;
        input.focus({ preventScroll: true });
    }, true);

    function arreter_manche() {
        if (animation) cancelAnimationFrame(animation);
        animation = null;
        ouvrir_saisie(false);
        musique(false);
    }

    // Seul : ton meilleur score AVANT cette partie (lu à son début), pour l'écran de fin
    let record_avant = null, record_demande = false, phase_precedente = null, record_fete = false;
    function lire_record() {
        if (record_demande || etat.joueurs.length > 1) return;
        record_demande = true;
        fetch("/profil/record", { credentials: "same-origin" })
            .then(function (r) { return r.ok ? r.json() : null; })
            .then(function (d) { if (d && typeof d.meilleur === "number") record_avant = d.meilleur; })
            .catch(function () {});
    }

    function afficher_jeu() {
        montrer("ecran-jeu");
        lire_record();
        ambiance(false);
        // Seul dans un salon privé : pas de classement à côté de l'image (en public : classement et discussion)
        const seul = etat.joueurs.length <= 1;
        $("colonne-classement").classList.toggle("d-none", seul && !etat.publique);
        if (cle_manche() !== manche_affichee) nouvelle_manche();
        afficher_joueurs("classement", true);
        sons_trouves();
        const j = moi();
        if (j && !arreter_gain) texte(affichage_score, j.score);
        if (etat.phase === "resultat") afficher_resultat();
        else if (vies !== null && etat.vies !== null && etat.vies < vies) { vies = etat.vies; afficher_vies(); }   // page rechargée après des erreurs
    }


    // Un autre joueur vient de trouver : un petit carillon, sur une note propre à chaque joueur
    const NOTES = [1, 1.125, 1.25, 1.5, 1.6875, 2, 0.75, 0.84, 2.25, 2.5];   // gamme pentatonique (rapports de vitesse)
    let trouves_vus = null;   // joueurs dont on sait déjà qu'ils ont trouvé dans cette manche
    // Note d'un joueur : d'après son rang parmi les identifiants du salon (jusqu'à 10 joueurs : 10 notes différentes)
    function note_de(id) {
        const ids = etat.joueurs.map(function (j) { return j.id; }).sort();
        return NOTES[Math.max(0, ids.indexOf(id)) % NOTES.length];
    }
    function sons_trouves() {
        const premiere_fois = trouves_vus === null;   // page (re)chargée : pas de son pour ceux d'avant
        if (premiere_fois) trouves_vus = {};
        let delai = 0;
        etat.joueurs.forEach(function (j) {
            if (j.statut !== "trouve" || trouves_vus[j.id]) return;
            trouves_vus[j.id] = true;
            if (premiere_fois || j.id === etat.toi || etat.phase !== "manche") return;
            const vitesse = note_de(j.id);
            setTimeout(function () { jouer_son("autre-trouve", vitesse); }, delai);   // plusieurs à la fois : l'un après l'autre
            delai += 150;
        });
    }

    function nouvelle_manche() {
        arreter_manche();
        trouves_vus = etat.phase === "manche" && etat.joueurs.some(function (j) { return j.statut === "trouve"; }) ? null : {};
        // Score de départ : celui du serveur (0 au début d'une partie), sans les animations d'avant
        // ("+1000" et ses confettis, cœurs qui se brisent) : tout s'arrête d'un coup
        if (arreter_gain) { arreter_gain(); arreter_gain = null; }
        affichage_gain.classList.remove("arrive", "parfait");
        if (typeof arreter_confettis === "function") arreter_confettis();
        document.querySelectorAll(".coeur-zone").forEach(function (z) { z.remove(); });
        if (moi()) texte(affichage_score, moi().score);
        manche_affichee = cle_manche();
        image_prete = false;
        image_nette = false;
        mon_tour_fini = false;
        resultat_affiche = false;
        vies = etat.vies;
        afficher_vies();
        QultureManche.regler_duree(etat.duree);   // durée choisie par l'hôte (barre de temps, image, points)
        texte($("numero-manche"), T("salon.manche", { numero: etat.numero, total: etat.total }));
        // Catégorie de la partie (Films et séries, Jeux vidéo, Animés), à côté du numéro de la manche
        texte($("categorie-manche"), CATEGORIES[new URLSearchParams(etat.filtres).get("type")] || "");
        // Question selon la catégorie ("Quel est ce pays ?"...) ; textes du serveur, avec des espaces insécables
        titre_manche.innerHTML = QUESTIONS[new URLSearchParams(etat.filtres).get("type")] || TITRE_QUESTION;
        texte(sous_titre, "");
        form.classList.remove("d-none", "sortie");
        fin.classList.add("d-none");
        fin.classList.remove("entree");
        input.value = "";
        chrono.maj(0);
        canvas.getContext("2d").clearRect(0, 0, canvas.width, canvas.height);
        charger_titres(new URLSearchParams(etat.filtres).get("type"));
        $("compte-rebours").classList.remove("d-none");
        texte($("chiffre-rebours"), "");
        dernier_bip = null;

        // L'image de la manche, relayée par le serveur (son adresse d'origine n'est pas dans la page).
        // L'heure de début de la manche rend l'adresse unique : la manche 1 d'une nouvelle partie ne doit pas
        // reprendre l'image de la manche 1 d'avant, gardée en mémoire par le navigateur.
        const adresse = "/salon/" + CODE + "/image?m=" + etat.numero + "&d=" + etat.debut;
        const numero = cle_manche();
        let essais_image = 0;
        image = new Image();
        image.onload = function () {
            if (numero !== manche_affichee) return;
            canvas.style.setProperty("--ratio", image.naturalWidth / image.naturalHeight);
            pixels.preparer(image);
            image_prete = true;
            if (etat.phase === "resultat" || trouve_moi) reveler_image();
        };
        image.onerror = function () {
            if (numero !== manche_affichee || essais_image++ > 0) return;
            setTimeout(function () { image.src = adresse + "&essai=2"; }, 1000);
        };
        image.src = adresse;

        // Retour dans une manche déjà jouée (page rechargée, connexion revenue) : où on en était
        const j = moi();
        const deja_trouve = Boolean(j && j.statut === "trouve");
        trouve_moi = deja_trouve && etat.joueurs.length <= 1;   // page rechargée après avoir trouvé (seul) : l'image s'affiche nette
        if (etat.phase === "manche" && j && (j.statut === "trouve" || j.statut === "perdu")) {
            mon_tour_fini = true;
            titre_manche.textContent = T(deja_trouve ? "jeu.bien_joue" : "jeu.perdu");
            texte(sous_titre, T("salon.attente_autres"));
        }
        // Arrivé pendant la manche (salon public) ou la partie (salon privé) : il regarde, sans répondre
        if (etat.phase === "manche" && etat.spectateur) {
            mon_tour_fini = true;
            titre_manche.textContent = T(etat.attend_fin ? "salon.spectateur_partie" : "salon.spectateur_manche");
            texte(sous_titre, "");
        }
        if (etat.phase === "manche") animation = requestAnimationFrame(boucle);
    }

    // Boucle d'animation : compte à rebours, puis dépixellisation au rythme de l'heure du serveur
    let dernier_bip = null;   // dernier chiffre du compte à rebours qui a fait "bip"
    function boucle() {
        animation = null;
        if (etat.phase !== "manche" || cle_manche() !== manche_affichee) return;
        const t = (heure_serveur() - etat.debut) / 1000;
        if (t < 0 || !image_prete) {
            const chiffre = t < 0 ? Math.ceil(-t) : 0;
            texte($("chiffre-rebours"), chiffre > 0 ? chiffre : "");
            $("chiffre-rebours").classList.toggle("d-none", chiffre <= 0);
            // Derrière le compte à rebours : l'image aussi pixellisée qu'au début de la manche
            if (image_prete) pixels.apercu();
            // Un bip à chaque chiffre (3, 2, 1), comme au départ d'une course
            if (chiffre > 0 && chiffre <= 3 && chiffre !== dernier_bip && !mon_tour_fini) {
                dernier_bip = chiffre;
                jouer_son("bip");
            }
            animation = requestAnimationFrame(boucle);
            return;
        }
        if (!$("compte-rebours").classList.contains("d-none")) {
            $("compte-rebours").classList.add("d-none");
            if (!mon_tour_fini) {
                // ... et le son du début de manche (seulement si le compte à rebours a été entendu)
                if (dernier_bip !== null && t < 1) jouer_son("debut");
                musique(true);
                ouvrir_saisie(true);
            } else {
                musique_attente();   // page rechargée après avoir trouvé
            }
        }
        chrono.maj(Math.min(t, etat.duree));
        image_nette = pixels.dessiner(t);   // toujours : l'image suit le temps, même après une pause
        if (t < etat.duree) {
            animation = requestAnimationFrame(boucle);
        } else if (!mon_tour_fini) {
            // Temps écoulé : le serveur va annoncer la fin de la manche
            ouvrir_saisie(false);
            musique(false);
        }
    }

    // Fini avant les autres (trouvé, ou plus de vies) : musique d'attente tant que d'autres cherchent
    function musique_attente() {
        const autres = etat.joueurs.some(function (j) { return j.id !== etat.toi && j.connecte && j.statut === "cherche"; });
        musique(autres ? "attente" : false);
    }

    // ---------- Suggestions de titres pendant la saisie ----------
    // Les titres de la catégorie (assets/titres/<catégorie>.json, du plus populaire au moins populaire) sont
    // chargés une fois. Dès 2 lettres, les 6 premiers titres dont un mot (ou un autre nom) commence par ce qui
    // est tapé s'affichent sous le champ. Flèches haut / bas ou Tab / Maj+Tab pour choisir (la
    // suggestion choisie est en orange), Entrée ou clic pour envoyer.
    const liste_suggestions = $("suggestions-reponse");
    const VERSION_DONNEES = racine.dataset.version || "";
    const titres_par_categorie = {};
    let titres = null;           // [{ titre, cherche: ["texte nettoyé", ...], alt: ["autre nom", ...] }]
    let choix_suggestion = -1;
    const nettoyer = function (s) {
        return " " + s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/&/g, " and ")
            .replace(/[^a-z0-9]+/g, " ").trim() + " ";
    };
    function charger_titres(categorie) {
        titres = titres_par_categorie[categorie] || null;
        if (titres || !categorie || !window.fetch) return;
        fetch("/assets/titres/" + encodeURIComponent(categorie) + ".json?v=" + VERSION_DONNEES)
            .then(function (r) { return r.ok ? r.json() : []; })
            .then(function (liste) {
                titres_par_categorie[categorie] = liste.map(function (l) {
                    const alt = l[1] ? l[1].split("|") : [];
                    return { titre: l[0], alt: alt, cherche: [l[0]].concat(alt).map(nettoyer) };
                });
                if (new URLSearchParams(etat.filtres).get("type") === categorie) titres = titres_par_categorie[categorie];
            })
            .catch(function () {});
    }
    function fermer_suggestions() {
        liste_suggestions.classList.add("d-none");
        liste_suggestions.replaceChildren();
        input.setAttribute("aria-expanded", "false");
        input.removeAttribute("aria-activedescendant");
        choix_suggestion = -1;
    }
    function maj_suggestions() {
        const q = nettoyer(input.value).trim();
        if (!titres || !saisie_ouverte || q.length < 2) { fermer_suggestions(); return; }
        const cle = " " + q;
        const trouves = [];
        for (let i = 0; i < titres.length && trouves.length < 6; i++) {
            const t = titres[i];
            const n = t.cherche.findIndex(function (c) { return c.indexOf(cle) !== -1; });
            if (n !== -1) trouves.push({ titre: t.titre, via: n > 0 ? t.alt[n - 1] : null });
        }
        if (!trouves.length) { fermer_suggestions(); return; }
        choix_suggestion = -1;
        liste_suggestions.replaceChildren.apply(liste_suggestions, trouves.map(function (s, i) {
            const li = document.createElement("li");
            li.id = "suggestion-" + i;
            li.setAttribute("role", "option");
            li.className = "suggestion";
            const titre = document.createElement("span");
            titre.textContent = s.titre;    // texte brut
            li.appendChild(titre);
            if (s.via) {
                const via = document.createElement("small");
                via.textContent = s.via;
                li.appendChild(via);
            }
            li.dataset.titre = s.titre;
            // mousedown (avant que le champ perde le focus) : le titre est choisi et envoyé
            li.addEventListener("mousedown", function (e) { e.preventDefault(); choisir_suggestion(s.titre); });
            return li;
        }));
        liste_suggestions.classList.remove("d-none");
        input.setAttribute("aria-expanded", "true");
    }
    function surligner(i) {
        const items = liste_suggestions.children;
        if (!items.length) return;
        choix_suggestion = (i + items.length) % items.length;
        Array.prototype.forEach.call(items, function (li, k) {
            li.classList.toggle("active", k === choix_suggestion);
            li.setAttribute("aria-selected", k === choix_suggestion ? "true" : "false");
        });
        input.setAttribute("aria-activedescendant", "suggestion-" + choix_suggestion);
    }
    function choisir_suggestion(titre) {
        input.value = titre;
        fermer_suggestions();
        if (form.requestSubmit) form.requestSubmit(); else form.dispatchEvent(new Event("submit", { cancelable: true }));
    }
    input.addEventListener("input", maj_suggestions);
    input.addEventListener("keydown", function (e) {
        if (liste_suggestions.classList.contains("d-none")) return;
        if (e.key === "ArrowDown") { e.preventDefault(); surligner(choix_suggestion + 1); }
        else if (e.key === "ArrowUp") { e.preventDefault(); surligner(choix_suggestion - 1); }
        else if (e.key === "Escape") { fermer_suggestions(); }
        else if (e.key === "Tab") {
            // Tab : surligne la suggestion suivante (la première au 1er appui), Maj+Tab la précédente ;
            // Entrée envoie celle qui est surlignée
            e.preventDefault();
            surligner(e.shiftKey ? (choix_suggestion < 0 ? -1 : choix_suggestion - 1) : choix_suggestion + 1);
        }
        else if (e.key === "Enter" && choix_suggestion >= 0) {
            e.preventDefault();
            choisir_suggestion(liste_suggestions.children[choix_suggestion].dataset.titre);
        }
    });
    input.addEventListener("blur", function () { setTimeout(fermer_suggestions, 120); });

    // ---------- Réponses ----------
    // On peut enchaîner les réponses : seulement 0,1 s au moins entre deux envois (le serveur fait pareil)
    const INTERVALLE_REPONSES = 100;
    let derniere_proposition = "";
    let minuteur_indice = null;
    // Réponse refusée mais proche : un petit message sous le champ, et le texte revient dans le champ pour
    // être corrigé (pas de vie perdue)
    function montrer_indice(indice) {
        const zone = $("indice-reponse");
        zone.textContent = T(indice === "presque" ? "jeu.presque" : "jeu.preciser");
        zone.classList.remove("visible");
        void zone.offsetWidth;   // relance l'animation
        zone.classList.add("visible");
        clearTimeout(minuteur_indice);
        minuteur_indice = setTimeout(function () { zone.classList.remove("visible"); }, 3000);
        if (input.value === "" && derniere_proposition) {
            input.value = derniere_proposition;
            input.setSelectionRange(input.value.length, input.value.length);
        }
        jouer_son("bip");
        annoncer(zone.textContent);
    }
    let dernier_envoi = 0;
    form.addEventListener("submit", function (e) {
        e.preventDefault();
        const proposition = input.value.trim();
        const maintenant = performance.now();
        if (!saisie_ouverte || mon_tour_fini || proposition === "" || maintenant - dernier_envoi < INTERVALLE_REPONSES) return;
        dernier_envoi = maintenant;
        derniere_proposition = proposition;
        input.value = "";
        fermer_suggestions();
        // Le curseur reste dans le champ (même après un clic sur "Valider") : on peut retenter tout de suite
        input.focus({ preventScroll: true });
        envoyer({ type: "reponse", texte: proposition, temps: Math.round((heure_serveur() - etat.debut) / 10) / 100 });
    });
    // Un clic sur "Valider" ne prend pas le curseur au champ
    form.querySelector("button").addEventListener("mousedown", function (e) { e.preventDefault(); });

    function recevoir_verdict(v) {
        if (etat.phase !== "manche" || mon_tour_fini) return;
        if (v.indice) { montrer_indice(v.indice); return; }
        if (v.bonne) {
            mon_tour_fini = true;
            ouvrir_saisie(false);
            musique_attente();
            jouer_son(v.points === QultureManche.PTS_MAX ? "parfait" : "bonne-reponse");
            // Trouvé : seul, l'image devient nette tout de suite ; à plusieurs, elle continue de se
            // dépixelliser comme chez les autres (on voit où ils en sont), et devient nette à la fin de la manche
            trouve_moi = etat.joueurs.length <= 1;
            if (image_prete && trouve_moi) reveler_image();
            titre_manche.textContent = T("jeu.bien_joue");
            // (à plusieurs, le temps est déjà dans le classement à droite : seulement "en attente des autres")
            texte(sous_titre, etat.joueurs.length > 1 ? T("salon.attente_autres")
                : T("jeu.trouve_en", { temps: String(v.temps).replace(".", T("decimal")) }) + " " + T("salon.attente_autres"));
            const ancien = parseInt(affichage_score.textContent, 10) || 0;
            const arreter = QultureManche.animer_gain(affichage_score, affichage_gain, ancien, v.points);
            arreter_gain = arreter;
            setTimeout(function () { if (arreter_gain === arreter) arreter_gain = null; }, 2500);
            if (v.points === QultureManche.PTS_MAX && typeof lancer_confettis === "function") lancer_confettis();
        } else if (v.vies === null) {
            // Vies illimitées : on peut réessayer autant qu'on veut
            jouer_son("vie-perdue");
            annoncer(T("jeu.mauvaise_reponse"));
        } else {
            const coeurs = zone_vies.querySelectorAll("img:not(.coeur-vide)");
            const coeur = coeurs[coeurs.length - 1];
            const position = coeur ? coeur.getBoundingClientRect() : null;
            vies = v.vies;
            afficher_vies();
            if (position) QultureManche.briser_coeur(position);
            if (vies <= 0) {
                mon_tour_fini = true;
                ouvrir_saisie(false);
                musique_attente();
                jouer_son("fin");
                titre_manche.textContent = T("jeu.perdu");
                texte(sous_titre, T("salon.attente_autres"));
            } else {
                jouer_son("vie-perdue");
                annoncer(T("jeu.mauvaise_reponse") + " " + T(vies > 1 ? "jeu.vies_restantes" : "jeu.vie_restante", { n: vies }));
            }
        }
    }

    // ---------- Résultat de la manche ----------
    function afficher_resultat() {
        if (!resultat_affiche) {
            resultat_affiche = true;
            const j = moi();
            const trouve = j && j.statut === "trouve";
            if (animation) cancelAnimationFrame(animation);
            animation = null;
            $("compte-rebours").classList.add("d-none");
            ouvrir_saisie(false);
            musique(false);
            if (!mon_tour_fini) jouer_son("fin-timer");
            mon_tour_fini = true;
            if (!trouve) {
                titre_manche.textContent = j && j.statut === "perdu" ? T("jeu.perdu") : T("jeu.temps_ecoule");
                texte(sous_titre, "");
            } else {
                // Seul : le temps mis pour trouver ; à plusieurs, il est déjà dans le classement à droite
                texte(sous_titre, etat.joueurs.length > 1 ? "" : T("jeu.trouve_en", { temps: String(j.temps).replace(".", T("decimal")) }));
            }
            if (image_prete) reveler_image();
            remplir_fiche();
            form.classList.add("d-none");
            fin.classList.remove("d-none");
            fin.classList.add("entree");
        }
        // Seulement pour un joueur seul : à plusieurs, chacun a le temps de lire la réponse
        const connectes = etat.joueurs.filter(function (j) { return j.connecte; }).length;
        $("bouton-passer").classList.toggle("d-none", !suis_hote() || connectes > 1);
        compte_suivante();
    }

    let trouve_moi = false;   // trouvé dans la manche en cours : son image est nette
    function reveler_image() {
        if (image_nette) pixels.montrer_nette();
        else pixels.reveler(DUREE_REVELATION, function () { image_nette = true; });
    }

    function remplir_fiche() {
        const f = fiche || {};
        texte($("fiche-categorie"), f.categorie || "");
        texte($("fiche-titre"), f.titre || "");
        texte($("fiche-annee"), f.annee ? "(" + f.annee + ")" : "");
        texte($("fiche-autres"), f.autres || "");
        texte($("fiche-createurs"), f.createurs || "");
        texte($("fiche-resume"), f.resume || "");
        texte($("fiche-source"), f.source || "");
    }

    // "Manche suivante dans 5 s" (ou "Classement final dans 5 s" après la dernière)
    let minuteur_suivante = null;
    function compte_suivante() {
        clearTimeout(minuteur_suivante);
        // Seul : pas de compte à rebours, le bouton "Manche suivante" au milieu
        $("pied-resultat").classList.toggle("solo", !etat.fin);
        if (etat.phase !== "resultat" || !etat.fin) { texte($("texte-suivante"), ""); return; }
        const reste = Math.max(0, Math.ceil((etat.fin - heure_serveur()) / 1000));
        texte($("texte-suivante"), T(etat.numero >= etat.total ? "salon.derniere" : "salon.suivante_dans", { n: reste }));
        if (reste > 0) minuteur_suivante = setTimeout(compte_suivante, 250);
    }

    $("bouton-passer").addEventListener("click", function () { envoyer({ type: "passer" }); });

    // ---------- Fin de partie ----------
    let fin_affichee = false;
    let recap_affiche = "";   // œuvres déjà à l'écran : pas refaites (ni leurs images rechargées) à chaque arrivée ou départ
    function afficher_fin() {
        arreter_manche();
        montrer("ecran-fin");
        ambiance("site");
        afficher_joueurs("classement-final", false);
        const premier = etat.joueurs[0];
        const egalite = etat.joueurs.length > 1 && etat.joueurs[1].score === premier.score;
        // Seul : pas de classement ni de "Tu gagnes la partie", mais ton score, tes images trouvées et ton record
        const solo = etat.joueurs.length <= 1;
        $("classement-final").classList.toggle("d-none", solo);
        texte($("titre-fin"), solo ? T("salon.fin_solo") : $("titre-fin").dataset.multi);
        const record = $("texte-record");
        if (solo) {
            const temps = etat.mes_temps || [];
            const trouvees = temps.filter(function (x) { return x !== null; }).length;
            texte($("texte-gagnant"), T("salon.score_solo", { score: premier ? premier.score : 0, n: trouvees, total: temps.length }));
            const score = premier ? premier.score : 0;
            record.classList.toggle("d-none", record_avant === null);
            if (record_avant !== null) {
                const nouveau = score > record_avant && score > 0;
                record.classList.toggle("nouveau-record", nouveau);
                // Record battu : le son du 1000 points et les confettis (une fois par partie)
                if (nouveau && !record_fete) {
                    record_fete = true;
                    jouer_son("parfait");
                    if (typeof lancer_confettis === "function") lancer_confettis();
                }
                texte(record, nouveau ? T("salon.nouveau_record") : T("salon.record", { score: Math.max(record_avant, score) }));
            }
        } else {
            record.classList.add("d-none");
            texte($("texte-gagnant"), egalite ? T("salon.egalite")
                : premier.id === etat.toi ? T("salon.gagnant_toi") : T("salon.gagnant", { pseudo: premier.pseudo }));
        }
        const hote = suis_hote();
        $("bouton-rejouer").classList.toggle("d-none", !hote);
        $("bouton-reglages").classList.toggle("d-none", !hote);
        // Sous le classement final : seulement le compte à rebours de la prochaine partie d'un salon public
        $("attente-hote-fin").classList.toggle("d-none", !etat.publique);
        if (etat.publique) maj_textes_public();

        const titre_oeuvres = TITRES_OEUVRES[new URLSearchParams(etat.filtres).get("type")];
        if (titre_oeuvres) texte($("titre-oeuvres"), titre_oeuvres);
        const grille = $("recap-oeuvres");
        const cle_recap = JSON.stringify([recap, etat.mes_temps, etat.spectateur]);
        if (cle_recap !== recap_affiche) grille.replaceChildren.apply(grille, recap.map(function (o, i) {
            const col = document.createElement("div");
            col.className = "col";
            // Un clic ouvre la page de l'œuvre (MyAnimeList, TMDB, IGDB...) dans un nouvel onglet
            const carte = document.createElement(o.page ? "a" : "div");
            carte.className = "recap-oeuvre";
            if (o.page && /^https:\/\//.test(o.page)) {
                carte.href = o.page;
                carte.target = "_blank";
                carte.rel = "noopener";
                carte.title = T("salon.voir_oeuvre", { titre: o.titre });
            }
            if (o.image) {
                const img = document.createElement("img");
                img.src = o.image;
                img.alt = "";
                img.loading = "lazy";
                carte.appendChild(img);
            }
            const titre = document.createElement("div");
            titre.className = "recap-titre";
            titre.textContent = o.titre + (o.annee ? " (" + o.annee + ")" : "");
            carte.appendChild(titre);
            col.appendChild(carte);
            // Ton résultat sur cette œuvre : trouvée en X s (vert) ou pas trouvée (rouge)
            const temps = (etat.mes_temps || [])[i];
            if (temps !== undefined && !etat.spectateur) {
                const res = document.createElement("div");
                res.className = "recap-resultat " + (temps !== null ? "trouve" : "rate");
                res.textContent = temps !== null
                    ? T("salon.recap_trouve", { temps: String(temps).replace(".", T("decimal")) }) : T("salon.recap_rate");
                carte.appendChild(res);
            }
            return col;
        }));
        recap_affiche = cle_recap;
        if (!fin_affichee) {
            fin_affichee = true;
            manche_affichee = 0;
            if (!solo && premier && premier.id === etat.toi && !egalite && typeof lancer_confettis === "function") lancer_confettis();
        }
    }
    $("bouton-rejouer").addEventListener("click", function () { fin_affichee = false; envoyer({ type: "lancer" }); });
    $("bouton-reglages").addEventListener("click", function () { fin_affichee = false; reglages_recus = false; envoyer({ type: "attente" }); });

    // ---------- C'est parti ----------
    connecter();
})();
