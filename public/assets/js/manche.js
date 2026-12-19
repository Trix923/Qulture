// Qulture : une manche à l'écran (utilisé par salon.js) :
//   QultureManche.pixels(canvas)       dépixellisation progressive de l'image
//   QultureManche.chrono(barre, timer) barre de temps et secondes restantes
//   QultureManche.briser_coeur(pos)    animation d'une vie perdue
//   QultureManche.animer_gain(...)     "+X" à côté du score, puis le score qui monte
//   QultureManche.points(t)            points d'une bonne réponse au temps t (même formule que le serveur)
// Tout est rangé dans QultureManche : les "const" de ce fichier ne gênent pas ceux des autres scripts.

const QultureManche = (function () {

    // ---------- Dépixellisation ----------
    // L'image commence avec N_DEBUT "gros pixels" de large et se dépixellise sur t_total secondes,
    // puis, sur les DUREE_TRANSITION secondes avant t_nette, la taille des blocs descend linéairement jusqu'à 0 (image nette).
    // Le nombre de colonnes de gros pixels est toujours ENTIER et augmente d'1 à la fois : on redessine
    // dès qu'il y a la place pour une colonne de plus. La grille remplit exactement l'image.
    // Chaque gros pixel est la moyenne EXACTE de la zone qu'il recouvre, même quand ses bords
    // tombent au milieu de pixels de l'image d'origine (pondération par l'aire recouverte).

    const RATIO_NETTE = 0.85; // l'image est nette quand cette part du temps total est ÉCOULÉE (0.8 -> à 80 %)
    const DUREE_TRANSITION = 0.5;            // pendant les 0.5 s avant t_nette, la taille des blocs descend LINÉAIREMENT jusqu'à 0
    // Durée d'une manche (choisie par l'hôte du salon : 20, 30 ou 45 s) et instants qui en dépendent.
    // regler_duree() les change avant chaque manche.
    let t_total, t_nette, t_transition;
    function regler_duree(duree) {
        t_total = duree > 0 ? duree : 30;   // durée totale d'une manche (en secondes) : barre de temps et score
        t_nette = RATIO_NETTE * t_total;     // instant où l'image devient nette
        t_transition = Math.max(0, t_nette - DUREE_TRANSITION);   // début de la transition finale
    }
    regler_duree(30);
    const N_DEBUT = 10;      // nombre de gros pixels en largeur au tout début
    const BLOC_MIN = 1.25;  // taille de bloc (en px de l'image d'origine) visée à t_total par la courbe principale (jamais atteinte : la transition finit avant)
    const COTE_MAX = 900;   // on travaille sur une version réduite de l'image : 900 px au plus pour le plus grand côté

    function pixels(canvas) {
        const ctx = canvas.getContext("2d");
        // Canvas hors écran : 1 pixel de ce canvas = 1 gros pixel. On l'agrandit ensuite sans lissage.
        const petit = document.createElement("canvas");
        const petit_ctx = petit.getContext("2d");
        let img, W, H, S;
        let cols_affiche = 0;    // nombre de colonnes actuellement dessinées (0 = rien encore)
        let image_nette = false; // passe à true quand la dépixellisation est terminée
        let bloc_depart = null;  // taille des blocs au début de la transition (fixée à la première frame de transition)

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


        // Prépare une nouvelle image (réduite à COTE_MAX px au plus : préparer la pixellisation, l'image
        // intégrale, est proportionnel au nombre de pixels ; une affiche 780x1170 devient 600x900, deux fois
        // moins d'attente au chargement, sans différence visible à l'écran)
        function preparer(image) {
            img = image;
            const echelle = Math.min(1, COTE_MAX / Math.max(img.naturalWidth, img.naturalHeight));
            W = Math.round(img.naturalWidth * echelle);
            H = Math.round(img.naturalHeight * echelle);
            canvas.width = W;
            canvas.height = H;
            cols_affiche = 0;
            image_nette = false;
            bloc_depart = null;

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
        }

        return {
            preparer: preparer,
            // Dessine l'image à l'instant t (en s) ; renvoie true quand elle est nette
            dessiner: function (t) {
                if (!image_nette) image_nette = pixeliser(t);
                return image_nette;
            },
            montrer_nette: function () {
                dessiner_nette();
                image_nette = true;
            },
            // Dépixellise ce qui reste en "duree" secondes, puis appelle ensuite()
            reveler: reveler
        };
    }

    // ---------- Barre de temps ----------
    // Pleine au début, vide à t_total : elle suit le temps de la manche (l'image, elle, est nette dès t_nette).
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

    function chrono(barre_temps, timer) {
        if (barre_temps) barre_temps.style.transition = "none";   // Bootstrap anime la largeur en 0.6 s : on le coupe, sinon la barre "traîne"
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
        return { maj: maj_barre };
    }

    // ---------- Vies ----------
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

    // ---------- Score ----------
    const PTS_MAX = 1000;      // points si on trouve pendant les DELAI_GRACE premières secondes
    const PTS_MIN = 1;         // points minimum (jamais 0 pour une bonne réponse)
    const DELAI_GRACE = 2.5;   // les 2,5 premières secondes ne font pas baisser les points
    const DUREE_COMPTEUR = 1;  // durée de l'augmentation du score affiché (en s)

    // Points gagnés si on trouve au temps t (en secondes) :
    // 1000 jusqu'à 2,5 s, puis baisse linéaire jusqu'à 1 point à t_total.
    function points(t) {
        const t_compte = Math.max(0, t - DELAI_GRACE);                      // temps qui "compte"
        const avancement = Math.min(t_compte / (t_total - DELAI_GRACE), 1);   // entre 0 et 1
        return Math.max(PTS_MIN, Math.round(PTS_MAX - (PTS_MAX - PTS_MIN) * avancement));
    }

    // Animation du gain :
    //  1. le "+X" vert arrive à côté du score (transition CSS, classe "arrive")
    //  2. puis le score affiché monte de l'ancien au nouveau total en DUREE_COMPTEUR secondes
    //  3. puis le "+X" s'efface (classe "arrive" retirée -> retour à opacity 0)
    // Renvoie une fonction qui arrête l'animation (nouvelle manche avant la fin du compteur)
    function animer_gain(affichage_score, affichage_gain, ancien, gain) {
        let arretee = false;
        affichage_gain.textContent = "+" + gain;
        affichage_gain.classList.toggle("parfait", gain === PTS_MAX);   // "+1000" en arc-en-ciel
        affichage_gain.classList.add("arrive");

        setTimeout(function () {   // on attend que le "+X" soit arrivé (0.4 s, voir style.css)
            if (arretee) return;
            const debut = performance.now();
            function compter(maintenant) {
                if (arretee) return;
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

        return function () {
            arretee = true;
            affichage_gain.classList.remove("arrive");
        };
    }

    return {
        regler_duree: regler_duree,
        duree: function () { return t_total; },
        PTS_MAX: PTS_MAX,
        pixels: pixels,
        chrono: chrono,
        briser_coeur: briser_coeur,
        animer_gain: animer_gain,
        points: points
    };
})();
