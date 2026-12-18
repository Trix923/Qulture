// Qulture : dépixellisation progressive de l'image du quiz.
// L'image commence avec N_DEBUT "gros pixels" de large et se dépixellise sur t_total secondes,
// puis, sur les DUREE_TRANSITION secondes avant t_nette, la taille des blocs descend linéairement jusqu'à 0 (image nette).
// Le nombre de colonnes de gros pixels est toujours ENTIER et augmente d'1 à la fois : on redessine
// dès qu'il y a la place pour une colonne de plus. La grille remplit exactement l'image.
// Chaque gros pixel est la moyenne EXACTE de la zone qu'il recouvre, même quand ses bords
// tombent au milieu de pixels de l'image d'origine (pondération par l'aire recouverte).

const t_total = 30;     // durée totale d'une manche (en secondes) : barre de temps et score
const RATIO_NETTE = 0.85; // l'image est nette quand cette part du temps total est ÉCOULÉE (0.8 -> à 80 %)
const t_nette = RATIO_NETTE * t_total;   // instant où l'image devient nette
const DUREE_TRANSITION = 0.5;            // pendant les 0.5 s avant t_nette, la taille des blocs descend LINÉAIREMENT jusqu'à 0
const t_transition = Math.max(0, t_nette - DUREE_TRANSITION);   // début de cette transition
const N_DEBUT = 10;      // nombre de gros pixels en largeur au tout début
const BLOC_MIN = 1.25;  // taille de bloc (en px de l'image d'origine) visée à t_total par la courbe principale (jamais atteinte : la transition finit avant)

const canvas = document.getElementById("canvas-quiz");
const ctx = canvas.getContext("2d");

// Canvas hors écran : 1 pixel de ce canvas = 1 gros pixel. On l'agrandit ensuite sans lissage.
const petit = document.createElement("canvas");
const petit_ctx = petit.getContext("2d");

let img, W, H, S, t_debut;
let depart_enregistre = Promise.resolve();   // envoi du départ de la manche au serveur (voir demarrer)
let cols_affiche = 0;   // nombre de colonnes actuellement dessinées (0 = rien encore)
let manche_finie = false;   // passe à true quand la manche est terminée (bonne réponse, plus de vies ou temps écoulé)
let image_nette = false;    // passe à true quand la dépixellisation est terminée
let bloc_depart = null;     // taille des blocs au début de la transition (fixée à la première frame de transition)
const DUREE_REVELATION = 1.5;   // quand on perd toutes ses vies : temps pour dépixelliser ce qui reste (en s)


// ---------- Image intégrale ----------
// S contient, pour chaque coin (x, y) de la grille de pixels, la somme des couleurs
// de TOUS les pixels situés au-dessus et à gauche de ce coin (le rectangle [0,x) × [0,y)).
// Grâce à ça, la somme d'un rectangle quelconque se calcule en 4 lectures au lieu de
// parcourir tous ses pixels :
//     somme(rectangle) = S(bas-droite) - S(haut-droite) - S(bas-gauche) + S(haut-gauche)
// (on retire la bande du haut et la bande de gauche, puis on rajoute le coin retiré deux fois)
// Stockage : S[(y * (W+1) + x) * 3 + canal], canal 0 = R, 1 = G, 2 = B.
// Entiers 32 bits : la plus grande somme (900 x 900 pixels x 255 = 206 millions) tient largement
// dans 4,29 milliards, et le tableau prend deux fois moins de mémoire qu'en nombres à virgule.
function image_integrale(data) {
    const L = W + 1;
    const S = new Uint32Array(L * (H + 1) * 3);   // la ligne y = 0 et la colonne x = 0 restent à 0
    for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
            const p = (y * W + x) * 4;                  // pixel (x, y) dans les données RGBA
            const ici = ((y + 1) * L + (x + 1)) * 3;    // coin (x+1, y+1)
            const haut = (y * L + (x + 1)) * 3;         // coin (x+1, y)
            const gauche = ((y + 1) * L + x) * 3;       // coin (x, y+1)
            const diag = (y * L + x) * 3;               // coin (x, y)
            for (let k = 0; k < 3; k++) {
                S[ici + k] = data[p + k] + S[haut + k] + S[gauche + k] - S[diag + k];
            }
        }
    }
    return S;
}

// Même chose que S, mais pour un coin (x, y) À VIRGULE (c'est ton dessin : un bord de gros
// pixel qui coupe un pixel d'origine). À l'intérieur d'un pixel, cette somme varie de façon
// bilinéaire, donc interpoler entre les 4 coins entiers voisins donne le résultat exact.
// Écrit les 3 canaux dans out[k], out[k+1], out[k+2].
function somme_coin(x, y, out, k) {
    const x0 = Math.min(Math.floor(x), W - 1);
    const y0 = Math.min(Math.floor(y), H - 1);
    const fx = x - x0, fy = y - y0;
    const L = W + 1;
    const a = (y0 * L + x0) * 3;   // coin (x0,   y0)
    const b = a + 3;               // coin (x0+1, y0)
    const c = a + L * 3;           // coin (x0,   y0+1)
    const d = c + 3;               // coin (x0+1, y0+1)
    for (let i = 0; i < 3; i++) {
        out[k + i] = (1 - fx) * (1 - fy) * S[a + i] + fx * (1 - fy) * S[b + i]
                   + (1 - fx) * fy * S[c + i] + fx * fy * S[d + i];
    }
}


// ---------- Pixellisation à l'instant t (en secondes) ----------
// Nombre de colonnes donné par la courbe principale à l'instant t :
// croissance GÉOMÉTRIQUE de N_DEBUT à W / BLOC_MIN sur t_total (multiplié par le même facteur
// chaque seconde). Entier inférieur.
function cols_courbe(t) {
    const p = Math.max(0, Math.min(t / t_total, 1));   // avancement entre 0 et 1
    return Math.floor(N_DEBUT * Math.pow(W / BLOC_MIN / N_DEBUT, p));
}

// Renvoie true quand t_nette est atteint (l'image est alors nette).
// Avant t_transition : courbe principale. Entre t_transition et t_nette : la taille des blocs
// passe linéairement de sa valeur sur la courbe à t_transition jusqu'à 0 (image nette).
function pixeliser(t) {
    const fini = t >= t_nette;

    if (fini) {
        dessiner_nette();
        return true;
    }

    let cible;
    const en_transition = t >= t_transition;
    if (en_transition) {
        if (bloc_depart === null) {
            // Taille des blocs RÉELLEMENT affichés au début de la transition (l'affichage peut avoir
            // quelques colonnes de retard sur la courbe, à cause de la règle "une colonne par frame")
            bloc_depart = W / (cols_affiche || cols_courbe(t_transition));
        }
        const a = (t - t_transition) / DUREE_TRANSITION;      // avancement de la transition, de 0 à 1
        const bloc = bloc_depart * (1 - a);                   // décroissance linéaire vers 0
        // Des blocs de 2 pixels ou moins ne se voient plus : on affiche directement l'image d'origine
        // (calculer ces grilles très fines serait le plus coûteux, et ralentirait les PC modestes)
        if (bloc <= 2) {
            if (cols_affiche < W) dessiner_nette();
            cols_affiche = W;
            return fini;
        }
        cible = Math.floor(W / bloc);
    } else {
        cible = cols_courbe(t);
    }
    if (cible <= cols_affiche) return fini;   // pas encore la place pour une colonne de plus
    // Hors transition : une seule colonne de plus par frame, aucun nombre de colonnes n'est sauté.
    // Pendant la transition, ça va trop vite pour ça (des centaines de colonnes en 0.5 s) : on saute directement à la cible.
    const cols = (cols_affiche === 0 || en_transition) ? cible : cols_affiche + 1;
    dessiner_grille(cols);
    return fini;
}

// Image d'origine, sans pixellisation
function dessiner_nette() {
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(img, 0, 0, W, H);
}

// Dessine l'image découpée en "cols" colonnes de gros pixels
function dessiner_grille(cols) {
    cols_affiche = cols;
    // Autant de lignes que nécessaire pour que les blocs soient (presque) carrés
    const rows = Math.max(1, Math.round(cols * H / W));
    const bloc_x = W / cols;   // taille d'un bloc, en px de l'image d'origine (à virgule)
    const bloc_y = H / rows;
    const aire = bloc_x * bloc_y;

    // Somme cumulée à chaque coin de la grille des gros pixels (les coins sont partagés
    // entre 4 blocs voisins, donc on ne les calcule qu'une fois).
    const C = cols + 1;
    const F = new Float64Array(C * (rows + 1) * 3);
    for (let j = 0; j <= rows; j++) {
        const y = Math.min(j * bloc_y, H);
        for (let i = 0; i <= cols; i++) {
            somme_coin(Math.min(i * bloc_x, W), y, F, (j * C + i) * 3);
        }
    }

    // Moyenne de chaque bloc = somme de sa zone / aire de sa zone
    petit.width = cols;
    petit.height = rows;
    const res = petit_ctx.createImageData(cols, rows);
    for (let j = 0; j < rows; j++) {
        for (let i = 0; i < cols; i++) {
            const a = (j * C + i) * 3;    // coin haut-gauche du bloc
            const b = a + 3;              // haut-droite
            const c = a + C * 3;          // bas-gauche
            const d = c + 3;              // bas-droite
            const o = (j * cols + i) * 4;
            for (let k = 0; k < 3; k++) {
                res.data[o + k] = (F[d + k] - F[b + k] - F[c + k] + F[a + k]) / aire;
            }
            res.data[o + 3] = 255;
        }
    }
    petit_ctx.putImageData(res, 0, 0);

    // Agrandissement SANS lissage : chaque pixel du petit canvas devient un bloc net.
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(petit, 0, 0, W, H);
}

// Dépixellise ce qui reste en "duree" secondes : la taille des blocs passe linéairement
// de sa valeur actuelle à 0 (même principe que la transition de fin). Appelle ensuite() à la fin.
function reveler(duree, ensuite) {
    if (image_nette || cols_affiche === 0) {   // déjà nette (ou rien encore dessiné) : rien à animer
        dessiner_nette();
        image_nette = true;
        ensuite();
        return;
    }
    const bloc_initial = W / cols_affiche;
    const debut = performance.now();
    function etape(maintenant) {
        const a = Math.min((maintenant - debut) / 1000 / duree, 1);   // avancement de 0 à 1
        const bloc = bloc_initial * (1 - a);
        if (bloc <= 1) {           // moins d'1 pixel par bloc : c'est l'image d'origine
            dessiner_nette();
            image_nette = true;
            ensuite();
            return;
        }
        const cols = Math.floor(W / bloc);
        if (cols > cols_affiche) dessiner_grille(cols);
        requestAnimationFrame(etape);
    }
    requestAnimationFrame(etape);
}


// ---------- Barre de temps ----------
// Pleine au début, vide à t_total : elle suit le temps de la manche (l'image, elle, est nette dès t_nette).
// (nommée barre_temps : menu.js a déjà une variable globale "barre", et deux "const" du même nom
//  dans deux scripts de la même page font planter le second)
const barre_temps = document.getElementById("barre-temps");
if (barre_temps) barre_temps.style.transition = "none";   // Bootstrap anime la largeur en 0.6 s : on le coupe, sinon la barre "traîne"

const timer = document.getElementById("timer");   // secondes restantes, au-dessus de la barre

// Couleurs de la barre : jaune quand il reste tout le temps, orange à la moitié, rouge à la fin.
// Entre deux couleurs, on mélange progressivement (interpolation linéaire de R, V et B).
const COULEURS_BARRE = [
    [220, 53, 69],    // reste = 0   : rouge
    [234, 137, 9],    // reste = 0.5 : orange (celui du logo)
    [245, 197, 24],   // reste = 1   : jaune
];
function couleur_barre(reste) {
    const pos = reste * (COULEURS_BARRE.length - 1);          // entre 0 et 2
    const i = Math.min(Math.floor(pos), COULEURS_BARRE.length - 2);
    const f = pos - i;                                        // entre 0 et 1 dans ce morceau
    const a = COULEURS_BARRE[i], b = COULEURS_BARRE[i + 1];
    const c = [0, 1, 2].map(function (k) { return Math.round(a[k] + (b[k] - a[k]) * f); });
    return "rgb(" + c.join(", ") + ")";
}

function maj_barre(t) {
    if (!barre_temps) return;   // page sans barre
    const reste = Math.max(0, 1 - t / t_total);   // 1 au début, 0 à la fin
    const couleur = couleur_barre(reste);
    barre_temps.style.width = (reste * 100) + "%";
    barre_temps.style.backgroundColor = couleur;
    barre_temps.parentElement.setAttribute("aria-valuenow", Math.round(reste * 100));
    if (timer) {
        timer.textContent = Math.ceil(reste * t_total) + " s";   // 29,3 s restantes -> "30 s"
        timer.style.color = couleur;
    }
}


// ---------- Boucle d'animation ----------
function boucle(maintenant) {
    if (manche_finie) return;   // manche terminée : on arrête tout (la barre reste figée où elle est)
    const t = (maintenant - t_debut) / 1000;
    maj_barre(t);
    // La pixellisation s'arrête à t_nette, mais la barre continue jusqu'à t_total
    if (!image_nette) {
        image_nette = pixeliser(t);
    }
    if (t < t_total) {
        requestAnimationFrame(boucle);
    } else {
        fin_manche("temps", t_total);   // temps écoulé
    }
}

// On travaille sur une version réduite de l'image : 900 px au plus pour le plus grand côté
// (une affiche 780x1170 devient 600x900). Préparer la pixellisation (image intégrale) est
// proportionnel au nombre de pixels : deux fois moins de pixels, deux fois moins d'attente au
// chargement, sans différence visible à l'écran.
const COTE_MAX = 900;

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
    const echelle = Math.min(1, COTE_MAX / Math.max(img.naturalWidth, img.naturalHeight));
    W = Math.round(img.naturalWidth * echelle);
    H = Math.round(img.naturalHeight * echelle);
    canvas.width = W;
    canvas.height = H;
    adapter_cadre();

    // On lit les pixels de l'image une seule fois, dans un canvas temporaire.
    const tmp = document.createElement("canvas");
    tmp.width = W;
    tmp.height = H;
    // willReadFrequently : on va LIRE ce canvas (getImageData), pas l'afficher. Le navigateur le garde
    // alors en mémoire normale au lieu de la carte graphique. Sans ça, certains navigateurs (Zen/Firefox
    // avec accélération graphique) renvoient des pixels vides : l'image pixellisée est toute noire.
    const tmp_ctx = tmp.getContext("2d", { willReadFrequently: true });
    tmp_ctx.drawImage(img, 0, 0, W, H);
    S = image_integrale(tmp_ctx.getImageData(0, 0, W, H).data);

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
const PTS_MAX = 1000;    // points si on trouve pendant les DELAI_GRACE premières secondes
const PTS_MIN = 1;       // points minimum (jamais 0 pour une bonne réponse)
const DELAI_GRACE = 2.5;   // les 2,5 premières secondes ne font pas baisser les points
const DUREE_COMPTEUR = 1;   // durée de l'augmentation du score affiché (en s)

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

// Points gagnés si on trouve au temps t (en secondes) :
// 1000 jusqu'à 2,5 s, puis baisse linéaire jusqu'à 1 point à t_total.
function points(t) {
    const t_compte = Math.max(0, t - DELAI_GRACE);                      // temps qui "compte"
    const avancement = Math.min(t_compte / (t_total - DELAI_GRACE), 1);   // entre 0 et 1
    return Math.max(PTS_MIN, Math.round(PTS_MAX - (PTS_MAX - PTS_MIN) * avancement));
}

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

// Animation du cœur perdu : le cœur se fend en ligne droite (un peu en diagonale), puis chaque
// moitié bascule de son côté, tombe et s'efface. Les deux moitiés sont deux copies de l'image,
// découpées (clip-path) le long de la même ligne. Elles sont dans une zone qui coupe ce qui dépasse
// et s'arrête au haut de la barre de temps : elles passent DERRIÈRE la barre au lieu de la recouvrir.
const FENTE = "58% 0%, 43% 100%";   // ligne de coupe : du haut (un peu à droite) vers le bas (un peu à gauche)
function briser_coeur(position) {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    const marge = 60;   // place autour du cœur pour que les moitiés puissent basculer
    const barre = document.querySelector(".progress");
    const bas = barre ? barre.getBoundingClientRect().top : position.bottom + marge;

    const zone = document.createElement("div");
    zone.className = "coeur-zone";
    zone.style.left = (position.left - marge + window.scrollX) + "px";
    zone.style.top = (position.top - marge + window.scrollY) + "px";
    zone.style.width = (position.width + 2 * marge) + "px";
    zone.style.height = Math.max(0, bas - position.top + marge) + "px";
    document.body.appendChild(zone);

    const cotes = [
        { sens: -1, forme: "polygon(0% 0%, " + FENTE + ", 0% 100%)" },     // moitié gauche
        { sens: 1,  forme: "polygon(100% 0%, " + FENTE + ", 100% 100%)" }  // moitié droite
    ];
    let restantes = cotes.length;
    for (const cote of cotes) {
        const moitie = document.createElement("img");
        moitie.src = "/assets/img/coeur.svg";
        moitie.alt = "";
        moitie.className = "coeur-moitie";
        moitie.style.left = marge + "px";
        moitie.style.top = marge + "px";
        moitie.style.width = position.width + "px";
        moitie.style.height = position.height + "px";
        moitie.style.clipPath = cote.forme;
        zone.appendChild(moitie);

        const s = cote.sens;
        moitie.animate([
            { transform: "translate(0, 0) rotate(0deg)", opacity: 1 },
            { transform: "translate(" + 3 * s + "px, 0) rotate(" + 6 * s + "deg)", opacity: 1, offset: 0.15 },      // la fente s'ouvre
            { transform: "translate(" + 10 * s + "px, 6px) rotate(" + 25 * s + "deg)", opacity: 0.9, offset: 0.45 }, // elle bascule
            { transform: "translate(" + 16 * s + "px, 34px) rotate(" + 45 * s + "deg)", opacity: 0 }               // elle tombe et s'efface
        ], { duration: 900, easing: "ease-in" }).onfinish = function () {
            if (--restantes === 0) zone.remove();
        };
    }
}

// Animation du gain :
//  1. le "+X" vert arrive à côté du score (transition CSS, classe "arrive")
//  2. puis le score affiché monte de l'ancien au nouveau total en DUREE_COMPTEUR secondes
//  3. puis le "+X" s'efface (classe "arrive" retirée -> retour à opacity 0)
function animer_gain(ancien, gain) {
    affichage_gain.textContent = "+" + gain;
    affichage_gain.classList.toggle("parfait", gain === PTS_MAX);   // "+1000" en arc-en-ciel
    affichage_gain.classList.add("arrive");

    setTimeout(function () {   // on attend que le "+X" soit arrivé (0.4 s, voir style.css)
        const debut = performance.now();
        function compter(maintenant) {
            const a = Math.min((maintenant - debut) / 1000 / DUREE_COMPTEUR, 1);
            const doux = 1 - Math.pow(1 - a, 3);   // rapide au début, ralentit à la fin
            affichage_score.textContent = Math.round(ancien + gain * doux);
            if (a < 1) {
                requestAnimationFrame(compter);
            } else {
                setTimeout(function () {
                    affichage_gain.classList.remove("arrive");   // le "+X" s'efface
                }, 300);
            }
        }
        requestAnimationFrame(compter);
    }, 400);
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
        dessiner_nette();
        image_nette = true;
        afficher_reponse();
        animer_gain(ancien, gain);
        if (gain === PTS_MAX && typeof lancer_confettis === "function") lancer_confettis();   // score parfait
    } else if (issue === "perdu") {
        enregistrer_resultat("perdu", 0, t);
        titre_manche.textContent = T("jeu.perdu");
        sous_titre_manche.textContent = "";
        reveler(DUREE_REVELATION, afficher_reponse);   // on dépixellise ce qui reste, puis on montre la réponse
    } else {
        enregistrer_resultat("temps", 0, t);
        titre_manche.textContent = T("jeu.temps_ecoule");
        sous_titre_manche.textContent = T("jeu.reponse_etait");
        if (image_indisponible) afficher_reponse();
        else reveler(DUREE_REVELATION, afficher_reponse);   // l'image est déjà nette à ce moment-là : affichage direct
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
