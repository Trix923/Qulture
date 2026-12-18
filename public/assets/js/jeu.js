// Qulture : une manche en solo (image qui se dépixellise, chrono, vies, réponses vérifiées par le serveur).
// La dépixellisation, la barre de temps, les cœurs et l'animation du score sont dans manche.js (partagés avec
// le multijoueur, salon.js).

const t_total = QultureManche.T_TOTAL;   // durée totale d'une manche (en secondes) : barre de temps et score

const canvas = document.getElementById("canvas-quiz");
const pixels = QultureManche.pixels(canvas);
const chrono = QultureManche.chrono(document.getElementById("barre-temps"), document.getElementById("timer"));
function maj_barre(t) { chrono.maj(t); }

let img, t_debut;
let depart_enregistre = Promise.resolve();   // envoi du départ de la manche au serveur (voir demarrer)
let manche_finie = false;   // passe à true quand la manche est terminée (bonne réponse, plus de vies ou temps écoulé)
let image_nette = false;    // passe à true quand la dépixellisation est terminée
const DUREE_REVELATION = 1.5;   // quand on perd toutes ses vies : temps pour dépixelliser ce qui reste (en s)

// ---------- Boucle d'animation ----------
function boucle(maintenant) {
    if (manche_finie) return;   // manche terminée : on arrête tout (la barre reste figée où elle est)
    const t = (maintenant - t_debut) / 1000;
    maj_barre(t);
    // La pixellisation s'arrête à t_nette, mais la barre continue jusqu'à t_total
    if (!image_nette) {
        image_nette = pixels.dessiner(t);
    }
    if (t < t_total) {
        requestAnimationFrame(boucle);
    } else {
        fin_manche("temps", t_total);   // temps écoulé
    }
}

// Forme du cadre : style.css calcule la taille affichée à partir du rapport largeur / hauteur
// (toutes les images ont la même hauteur à l'écran, quelle que soit leur taille d'origine)
function adapter_cadre() {
    canvas.style.setProperty("--ratio", img.naturalWidth / img.naturalHeight);
    ajuster_hauteur();
}

// Hauteur de l'image : toute la place qui reste dans la fenêtre une fois le reste de la page
// de jeu affiché (titre, chrono, vies, réponse). On MESURE ce reste au lieu de le supposer :
// sa taille change selon l'écran, la taille du texte, le zoom, la langue... Au moins 15rem
// (sinon on fait défiler), au plus 80 % de la fenêtre.
function ajuster_hauteur() {
    const zone = document.querySelector(".ecran-jeu");
    const jeu = document.querySelector(".jeu");
    if (!zone || !jeu || !fin.classList.contains("d-none")) return;   // pas pendant la fiche de fin de manche
    const barre_menu = document.querySelector(".navbar");
    const section = jeu.closest("section");
    const reste = jeu.scrollHeight - canvas.getBoundingClientRect().height;
    const marge_haut = section ? parseFloat(getComputedStyle(section).paddingTop) : 0;
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
    const dispo = window.innerHeight - (barre_menu ? barre_menu.offsetHeight : 0) - marge_haut - reste - rem;
    const hauteur = Math.min(Math.max(dispo, 15 * rem), 0.8 * window.innerHeight);
    zone.style.setProperty("--hauteur-image", hauteur + "px");
}
window.addEventListener("resize", function () {
    // Sur téléphone, le clavier qui s'ouvre réduit la fenêtre : on ne rétrécit pas l'image pour autant
    if (document.activeElement !== input) ajuster_hauteur();
});

function demarrer() {
    pixels.preparer(img);
    adapter_cadre();

    // Page rechargée pendant la manche : le chrono reprend où il en était (temps donné par le serveur)
    t_debut = performance.now() - (parseFloat(canvas.dataset.ecoule) || 0) * 1000;
    // Le serveur note l'heure de départ : c'est lui qui calcule les points (on ne peut pas tricher
    // en envoyant un faux temps). Les réponses attendent que ce soit fait (voir verifier_reponse).
    depart_enregistre = fetch("/api/manche/debut", { method: "POST" }).catch(function () {});
    requestAnimationFrame(boucle);
}

// L'image à deviner est donnée par le serveur (/api/manche/image, adresse dans l'attribut data-src
// du canvas) : son adresse d'origine n'apparaît pas dans la page.
// 1re manche : bouton "Commencer", la manche ne démarre qu'au clic (le chrono ne part pas
// tout seul, et le navigateur autorise le son : il bloque tout son avant un premier clic).
// Manches suivantes : pas de bouton, la manche démarre dès que l'image est chargée.
const bouton_jouer = document.getElementById("bouton-jouer");
img = new Image();
// L'image vient de notre site : pas de problème pour lire ses pixels (getImageData).
// L'image n'arrive pas (réseau, site d'origine en panne) : on réessaie une fois, puis on termine
// la manche sans points pour pouvoir passer à la suivante (avant, le bouton "Commencer" restait grisé).
let essais_image = 0;
img.onerror = function () {
    essais_image++;
    if (essais_image === 1) {
        setTimeout(function () { img.src = canvas.dataset.src + "&essai=2"; }, 1000);
        return;
    }
    const ecran = document.getElementById("ecran-depart");
    if (ecran) ecran.classList.add("d-none");
    image_indisponible = true;
    fin_manche("temps", 0);
    sous_titre_manche.textContent = T("jeu.image_erreur");
};
let image_indisponible = false;
if (bouton_jouer) {
    img.onload = function () {
        canvas.width = img.naturalWidth;     // le cadre prend déjà la bonne forme
        canvas.height = img.naturalHeight;
        adapter_cadre();
        bouton_jouer.disabled = false;
    };
    bouton_jouer.addEventListener("click", function () {
        document.getElementById("ecran-depart").classList.add("d-none");
        lancer_manche();
    });
} else {
    img.onload = lancer_manche;
}

function lancer_manche() {
    jouer_son("debut");
    musique(true);
    activer_saisie();
    demarrer();
}
img.src = canvas.dataset.src;


// ---------- Jeu : vies, réponses, score ----------
const VIES_DEPART = 3;
const PTS_MAX = QultureManche.PTS_MAX;

const zone_vies = document.getElementById("vies");
const form = document.getElementById("form-reponse");
const input = document.getElementById("input-reponse");
const affichage_score = document.getElementById("score");
const affichage_gain = document.getElementById("gain");
const titre_manche = document.getElementById("titre-manche");
const sous_titre_manche = document.getElementById("sous-titre-manche");
const fin = document.getElementById("fin-manche");

// Vies restantes : 3, ou moins si la page a été rechargée après des erreurs (donné par le serveur)
let vies = Math.min(VIES_DEPART, Math.max(1, parseInt(canvas.dataset.vies, 10) || VIES_DEPART));

// Score de la partie : calculé par le serveur à partir des manches déjà jouées
let score = affichage_score ? parseInt(affichage_score.textContent, 10) || 0 : 0;

// Envoie le résultat de la manche au serveur (/api/resultat), qui l'enregistre dans la partie.
// Le bouton "Manche suivante" reste désactivé jusqu'à la réponse du serveur : sinon, un clic très
// rapide chargerait la manche suivante avant que celle-ci soit enregistrée.
function enregistrer_resultat(issue, gain, t) {
    const donnees = new FormData();
    donnees.append("issue", issue);
    donnees.append("points", gain);
    donnees.append("temps", t.toFixed(1));

    // Statistiques du joueur (page Profil), gardées dans le navigateur par stats.js
    if (typeof QultureStats !== "undefined") {
        // 1re manche : on repart d'une partie vide (une partie abandonnée en cours de route ne doit pas
        // s'ajouter au score de celle-ci)
        if (canvas.dataset.manche === "1") {
            QultureStats.nouvellePartie();
        }
        QultureStats.enregistrerManche(canvas.dataset.categorie, issue === "gagne", t, gain);
    }

    const lien = document.getElementById("lien-suivant");
    fetch("/api/resultat", { method: "POST", body: donnees })
        .catch(function () {})   // en cas d'erreur réseau, on laisse quand même continuer
        .finally(function () {
            lien.classList.remove("disabled");
            lien.removeAttribute("aria-disabled");
        });
}

const points = QultureManche.points;   // points d'une bonne réponse au temps t (en s)

// ---------- Validation des réponses ----------
// La réponse est vérifiée par le serveur (/api/verifier, règles dans src/validation/validation.ts) :
// il faut la comparer à toutes les œuvres de la catégorie, trop de données pour le navigateur.

// Affiche un cœur par vie restante
// Les cœurs sont décoratifs pour les lecteurs d'écran : la zone entière annonce "3 vies restantes"
function afficher_vies() {
    zone_vies.innerHTML = '<img src="/assets/img/coeur.svg" alt="" style="height: 1.5em;">'.repeat(vies);
    zone_vies.setAttribute("aria-label", T(vies > 1 ? "jeu.vies_restantes" : "jeu.vie_restante", { n: vies }));
}

// Message lu par les lecteurs d'écran (zone invisible "aria-live" de la page) : ce que les autres
// voient (cœur brisé, son), eux l'entendent
function annoncer(texte) {
    const zone = document.getElementById("annonce");
    if (zone) zone.textContent = texte;
}

// Animation du cœur perdu et du gain de points : voir manche.js
const briser_coeur = QultureManche.briser_coeur;
function animer_gain(ancien, gain) {
    QultureManche.animer_gain(affichage_score, affichage_gain, ancien, gain);
}

// ---------- Sons (assets/js/sons.js) ----------
// On vérifie que sons.js est bien chargé avant de s'en servir.
// ensuite (facultatif) : fonction appelée à la fin du son
function jouer_son(nom, ensuite) {
    if (typeof QultureSons !== "undefined") QultureSons.jouer(nom, ensuite);
    else if (ensuite) ensuite();
}
// Musique de fond de la manche : musique(true) la lance, musique(false) l'arrête (en fondu)
function musique(lancer) {
    if (typeof QultureSons !== "undefined") QultureSons.musique(lancer);
}

// Au début de la manche : champ et bouton utilisables
function activer_saisie() {
    input.disabled = false;
    const bouton = form.querySelector("button");
    if (bouton) bouton.disabled = false;
    input.focus({ preventScroll: true });   // sans faire défiler la page
}

// Pendant la fin de manche : champ et bouton grisés (Bootstrap grise tout élément désactivé)
function bloquer_saisie() {
    input.disabled = true;
    const bouton = form.querySelector("button");
    if (bouton) bouton.disabled = true;
}

// Mode "afficher la réponse" : la zone de réponse glisse vers le haut en s'effaçant,
// puis la fiche de l'œuvre et "Manche suivante" glissent à sa place (animations dans style.css).
const DUREE_SORTIE = 200;   // en ms : doit correspondre à l'animation "sortie" de style.css
function afficher_reponse() {
    form.classList.add("sortie");
    setTimeout(function () {
        form.classList.add("d-none");
        fin.classList.remove("d-none");
        fin.classList.add("entree");
        defiler_vers_reponse();
    }, DUREE_SORTIE);
}

// Fait défiler la page pour que la fiche de la réponse ET le bouton "Manche suivante" soient
// visibles sans avoir à défiler soi-même : le bas du bouton arrive en bas de l'écran. Si tout ne
// tient pas (petit écran, long résumé), le bouton passe en priorité : on peut cliquer tout de suite.
function defiler_vers_reponse() {
    const lien = document.getElementById("lien-suivant");
    if (!lien) return;
    const marge = 16;
    const bas_bouton = lien.getBoundingClientRect().bottom + window.scrollY;
    const cible = Math.max(window.scrollY, bas_bouton + marge - window.innerHeight);
    if (cible > window.scrollY + 1) {
        const doux = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        window.scrollTo({ top: cible, behavior: doux ? "smooth" : "auto" });
    }
}

// issue : "gagne", "perdu" (plus de vies) ou "temps" (temps écoulé) ; t : instant de la fin (en s)
// gain_serveur : points calculés par le serveur pour une bonne réponse (ils font foi)
function fin_manche(issue, t, gain_serveur) {
    if (manche_finie) return;
    manche_finie = true;   // arrête la boucle d'animation : la barre reste figée
    if (!image_indisponible) maj_barre(t);   // barre exactement au moment de la fin
    bloquer_saisie();
    musique(false);        // la musique de fond s'arrête en fondu
    const gain = issue === "gagne" ? (gain_serveur || points(t)) : 0;
    if (issue === "gagne") {
        jouer_son(gain === PTS_MAX ? "parfait" : "bonne-reponse");   // son spécial pour 1000
    } else if (issue === "temps") {
        jouer_son("fin-timer");   // temps écoulé
    } else {
        jouer_son("fin");         // game over : plus de vies
    }

    if (issue === "gagne") {
        const ancien = score;
        score += gain;
        enregistrer_resultat("gagne", gain, t);
        titre_manche.textContent = T("jeu.bien_joue");
        sous_titre_manche.textContent = T("jeu.trouve_en", { temps: t.toFixed(1).replace(".", T("decimal")) });
        pixels.montrer_nette();
        image_nette = true;
        afficher_reponse();
        animer_gain(ancien, gain);
        if (gain === PTS_MAX && typeof lancer_confettis === "function") lancer_confettis();   // score parfait
    } else if (issue === "perdu") {
        enregistrer_resultat("perdu", 0, t);
        titre_manche.textContent = T("jeu.perdu");
        sous_titre_manche.textContent = "";
        pixels.reveler(DUREE_REVELATION, afficher_reponse);   // on dépixellise ce qui reste, puis on montre la réponse
    } else {
        enregistrer_resultat("temps", 0, t);
        titre_manche.textContent = T("jeu.temps_ecoule");
        sous_titre_manche.textContent = T("jeu.reponse_etait");
        if (image_indisponible) afficher_reponse();
        else pixels.reveler(DUREE_REVELATION, afficher_reponse);   // l'image est déjà nette à ce moment-là : affichage direct
    }
}

let verification_en_cours = false;   // une réponse est en train d'être vérifiée par le serveur

function verifier_reponse(evenement) {
    evenement.preventDefault();   // empêche le formulaire de recharger la page
    const proposition = input.value;

    if (manche_finie || t_debut === undefined || verification_en_cours) return;
    if (proposition.trim() === "") return;   // une entrée vide ne coûte pas de vie
    input.value = "";             // on vide la zone à chaque essai

    // Le temps compte au moment de l'envoi : l'attente de la réponse du serveur n'est pas pénalisée
    const t = (performance.now() - t_debut) / 1000;
    verification_en_cours = true;
    const donnees = new FormData();
    donnees.append("reponse", proposition);
    donnees.append("temps", t.toFixed(2));
    // Le serveur doit avoir reçu le départ de la manche avant la réponse : sinon les deux réponses
    // pourraient se croiser et l'une effacer ce que l'autre a enregistré dans le cookie de partie
    depart_enregistre
        .then(function () { return fetch("/api/verifier", { method: "POST", body: donnees }); })
        .then(function (reponse) { return reponse.json(); })
        .then(function (resultat) {
            verification_en_cours = false;
            if (manche_finie) return;   // le temps a pu s'écouler pendant la vérification
            if (resultat.bonne) {
                fin_manche("gagne", resultat.temps || t, resultat.points);
            } else {
                // Mauvaise réponse : une vie en moins
                const coeur = zone_vies.lastElementChild;   // le cœur qui va disparaître
                const position = coeur ? coeur.getBoundingClientRect() : null;
                vies--;
                afficher_vies();
                if (position) briser_coeur(position);
                if (vies === 0) {
                    fin_manche("perdu", t);
                } else {
                    annoncer(T("jeu.mauvaise_reponse") + " " + T(vies > 1 ? "jeu.vies_restantes" : "jeu.vie_restante", { n: vies }));
                    jouer_son("vie-perdue");
                }
            }
        })
        .catch(function () {
            // Problème de réseau : on ne retire pas de vie, la réponse est remise dans la zone
            verification_en_cours = false;
            if (!manche_finie && input.value === "") input.value = proposition;
        });
}

// Ces éléments n'existent que sur la page de jeu : on vérifie avant de s'en servir
if (zone_vies) afficher_vies();
if (form && input) form.addEventListener("submit", verifier_reponse);
if (canvas && fin) ajuster_hauteur();   // taille de l'image dès l'arrivée sur la page, avant même son chargement
