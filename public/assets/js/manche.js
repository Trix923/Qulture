// Qulture : une manche à l'écran (utilisé par salon.js) :
//   QultureManche.pixels(canvas)       dépixellisation progressive de l'image
//   QultureManche.chrono(barre, timer) barre de temps et secondes restantes
//   QultureManche.briser_coeur(pos)    animation d'une vie perdue
//   QultureManche.animer_gain(...)     "+X" à côté du score, puis le score qui monte
//   QultureManche.points(t)            points d'une bonne réponse au temps t (même formule que le serveur)
// Tout est rangé dans QultureManche : les "const" de ce fichier ne gênent pas ceux des autres scripts.

const QultureManche = (function () {

    // ---------- Dépixellisation ----------
    // L'image commence avec N_DEBUT "gros pixels" de large et se dépixellise RÉGULIÈREMENT jusqu'à t_nette,
    // où les blocs font 1 pixel (l'image d'origine) : la taille des blocs est divisée par le même nombre
    // chaque seconde (par 2 toutes les 4 s environ pour une manche de 30 s), sans accélération à la fin.
    // Le nombre de colonnes de gros pixels est toujours ENTIER et augmente d'1 à la fois (quand les blocs
    // sont encore gros) : on redessine dès qu'il y a la place pour une colonne de plus. La grille remplit
    // exactement l'image.
    // Chaque gros pixel est la moyenne EXACTE de la zone qu'il recouvre, même quand ses bords
    // tombent au milieu de pixels de l'image d'origine (pondération par l'aire recouverte).

    const AVANCE_NETTE = 5;   // l'image est nette 5 s avant la fin de la manche (25 s pour 30 s, 40 s pour 45 s)
    // Durée d'une manche (choisie par l'hôte du salon : 20, 30 ou 45 s) et instants qui en dépendent.
    // regler_duree() les change avant chaque manche.
    let t_total, t_nette;
    function regler_duree(duree) {
        t_total = duree > 0 ? duree : 30;   // durée totale d'une manche (en secondes) : barre de temps et score
        t_nette = Math.max(t_total / 2, t_total - AVANCE_NETTE);   // instant où l'image devient nette
    }
    regler_duree(30);
    const N_DEBUT = 10;      // nombre de gros pixels en largeur au tout début
    const BLOC_NET = 1.3;    // blocs plus petits que 1,3 pixel : on ne voit plus la différence, on affiche l'image d'origine
    const COLS_SAUT = 200;   // au-delà de 200 colonnes, on peut en ajouter plusieurs d'un coup (invisible, et plus léger)
    const COTE_MAX = 900;   // on travaille sur une version réduite de l'image : 900 px au plus pour le plus grand côté
    const COTE_MIN = 480;   // et au moins 480 px (les petites images sont agrandies)

    function pixels(canvas) {
        const ctx = canvas.getContext("2d");
        // Canvas hors écran : 1 pixel de ce canvas = 1 gros pixel. On l'agrandit ensuite sans lissage.
        const petit = document.createElement("canvas");
        const petit_ctx = petit.getContext("2d");
        let img, W, H, S;
        let cols_affiche = 0;    // nombre de colonnes actuellement dessinées (0 = rien encore)
        let image_nette = false; // passe à true quand la dépixellisation est terminée
        let revelee = false;     // montrée en entier à la fin de la manche (montrer_nette, reveler)
        let generation = 0;      // +1 à chaque nouvelle image (arrête une révélation encore en cours)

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
        // Nombre de colonnes à l'instant t : de N_DEBUT au départ à W (1 bloc = 1 pixel) à t_nette, en
        // multipliant par le même facteur chaque seconde. Entier inférieur.
        function cols_courbe(t) {
            const p = Math.max(0, Math.min(t / t_nette, 1));   // avancement entre 0 et 1
            return Math.floor(N_DEBUT * Math.pow(W / N_DEBUT, p));
        }

        // Renvoie true quand t_nette est atteint (l'image est alors nette).
        function pixeliser(t) {
            if (t >= t_nette) {
                dessiner_nette();
                return true;
            }
            const cible = cols_courbe(t);
            // Blocs si petits qu'on ne les voit plus : l'image d'origine (et pas de grille très fine à calculer)
            if (W / cible <= BLOC_NET) {
                if (cols_affiche < W) dessiner_nette();
                cols_affiche = W;
                return false;
            }
            if (cible <= cols_affiche) return false;   // pas encore la place pour une colonne de plus
            // Une seule colonne de plus par frame tant que les blocs sont gros : aucun nombre de colonnes
            // n'est sauté. Quand ils sont petits, la courbe va plus vite que l'écran : on va directement à la cible.
            const cols = (cols_affiche === 0 || cible > COLS_SAUT) ? cible : cols_affiche + 1;
            dessiner_grille(cols);
            return false;
        }

        // Image d'origine, sans pixellisation
        // Fond sous l'image : les logos (clubs de foot, équipes esport) ont un fond transparent, qui serait noir
        // une fois pixellisé ; avec un fond plein, l'image pixellisée et l'image nette ont les mêmes couleurs.
        // Blanc d'habitude ; sombre pour un logo transparent presque tout blanc (sinon il disparaîtrait).
        let FOND = "#ffffff";
        function choisir_fond(image) {
            try {
                const c = document.createElement("canvas");
                c.width = c.height = 48;
                const x = c.getContext("2d", { willReadFrequently: true });
                x.drawImage(image, 0, 0, 48, 48);
                const d = x.getImageData(0, 0, 48, 48).data;
                let transparents = 0, opaques = 0, clarte = 0;
                for (let i = 0; i < d.length; i += 4) {
                    if (d[i + 3] < 128) { transparents++; continue; }
                    opaques++;
                    clarte += (0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]) / 255;
                }
                return transparents > d.length / 40 && opaques > 0 && clarte / opaques > 0.82 ? "#1f1a16" : "#ffffff";
            } catch (e) {
                return "#ffffff";
            }
        }
        function dessiner_nette() {
            ctx.imageSmoothingEnabled = true;
            ctx.fillStyle = FOND;
            ctx.fillRect(0, 0, W, H);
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
            revelee = true;
            const ma_generation = generation;
            if (image_nette || cols_affiche === 0) {   // déjà nette (ou rien encore dessiné) : rien à animer
                dessiner_nette();
                image_nette = true;
                ensuite();
                return;
            }
            const bloc_initial = W / cols_affiche;
            const debut = performance.now();
            function etape(maintenant) {
                // Une nouvelle image a été préparée entre-temps (manche suivante lancée pendant l'animation) :
                // on s'arrête, sinon on dessinerait la NOUVELLE image nette pendant le compte à rebours
                if (generation !== ma_generation) return;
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
            generation++;
            img = image;
            // (une petite image, comme un logo de 139 x 181, est agrandie à COTE_MIN : plus de gros pixels possibles)
            const cote = Math.max(img.naturalWidth, img.naturalHeight);
            const echelle = Math.min(COTE_MAX / cote, Math.max(1, COTE_MIN / cote));
            W = Math.round(img.naturalWidth * echelle);
            H = Math.round(img.naturalHeight * echelle);
            canvas.width = W;
            canvas.height = H;
            cols_affiche = 0;
            image_nette = false;
            revelee = false;
            FOND = choisir_fond(img);

            // On lit les pixels de l'image une seule fois, dans un canvas temporaire.
            const tmp = document.createElement("canvas");
            tmp.width = W;
            tmp.height = H;
            // willReadFrequently : on va LIRE ce canvas (getImageData), pas l'afficher. Le navigateur le garde
            // alors en mémoire normale au lieu de la carte graphique. Sans ça, certains navigateurs (Zen/Firefox
            // avec accélération graphique) renvoient des pixels vides : l'image pixellisée est toute noire.
            const tmp_ctx = tmp.getContext("2d", { willReadFrequently: true });
            tmp_ctx.fillStyle = FOND;
            tmp_ctx.fillRect(0, 0, W, H);
            tmp_ctx.drawImage(img, 0, 0, W, H);
            S = image_integrale(tmp_ctx.getImageData(0, 0, W, H).data);
        }

        return {
            preparer: preparer,
            // Dessine l'image à l'instant t (en s) ; renvoie true quand elle est nette
            dessiner: function (t) {
                if (revelee) return true;
                // Nette alors qu'il reste du temps (heure mal estimée un instant) : on repixellise au bon niveau
                if (image_nette && t < t_nette - 0.25) {
                    image_nette = false;
                    cols_affiche = 0;
                }
                if (!image_nette) image_nette = pixeliser(t);
                return image_nette;
            },
            // Aperçu pendant le compte à rebours : l'image aussi pixellisée qu'au tout début de la manche
            apercu: function () {
                if (revelee || cols_affiche !== 0) return;
                dessiner_grille(Math.max(1, cols_courbe(0)));
            },
            montrer_nette: function () {
                revelee = true;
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
    // Animation du cœur perdu :
    //   1. le cœur grossit d'un coup (il est petit dans la barre des vies) ;
    //   2. une entaille droite le traverse en diagonale (du haut à droite vers le bas à gauche), comme un coup
    //      de lame, et il tremble sous le coup ;
    //   3. les deux morceaux glissent l'un contre l'autre le long de la coupe, puis se séparent : le haut
    //      s'envole un peu, le bas tombe, et les deux s'effacent.
    // Les morceaux sont deux copies de l'image découpées (clip-path) le long de la même ligne. Avec les
    // animations réduites du système : seulement l'entaille et un fondu, sans mouvement.
    const COUPE = { x1: 92, y1: 14, x2: 8, y2: 86 };   // ligne de coupe, en % du cœur : (x1, y1) -> (x2, y2)
    const LOUPE = 1.9;   // le cœur grossit d'un coup avant d'être tranché (il est petit dans la barre des vies)
    function briser_coeur(position) {
        // Animations réduites (réglage du système) : pas de mouvement, seulement l'entaille et le fondu
        const reduit = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        const w = position.width * LOUPE;
        const h = position.height * LOUPE;
        const marge = 70;   // place autour du cœur grossi pour que les morceaux puissent bouger
        const cx = position.left + position.width / 2 + window.scrollX;
        const cy = position.top + position.height / 2 + window.scrollY;

        const zone = document.createElement("div");
        zone.className = "coeur-zone";
        zone.style.left = (cx - w / 2 - marge) + "px";
        zone.style.top = (cy - h / 2 - marge) + "px";
        zone.style.width = (w + 2 * marge) + "px";
        zone.style.height = (h + 2 * marge + 40) + "px";
        document.body.appendChild(zone);

        // Direction de la coupe (unitaire, en px) et sa perpendiculaire
        const dx = (COUPE.x2 - COUPE.x1) / 100 * w;
        const dy = (COUPE.y2 - COUPE.y1) / 100 * h;
        const longueur = Math.hypot(dx, dy);
        const ux = dx / longueur, uy = dy / longueur;     // le long de la coupe (vers le bas à gauche)
        const nx = uy, ny = -ux;                          // perpendiculaire, vers le bas à droite (côté du morceau du bas)
        const angle = Math.atan2(dy, dx) * 180 / Math.PI;
        const p1 = COUPE.x1 + "% " + COUPE.y1 + "%";
        const p2 = COUPE.x2 + "% " + COUPE.y2 + "%";
        const morceaux = [
            // au-dessus de la coupe : glisse vers le haut à droite, s'envole un peu
            { forme: "polygon(0% 0%, 100% 0%, 100% " + COUPE.y1 + "%, " + p1 + ", " + p2 + ", 0% " + COUPE.y2 + "%)", sens: -1 },
            // en dessous : glisse vers le bas à gauche, puis tombe
            { forme: "polygon(" + p1 + ", 100% " + COUPE.y1 + "%, 100% 100%, 0% 100%, 0% " + COUPE.y2 + "%, " + p2 + ")", sens: 1 }
        ];
        const DUREE = 1300;
        let restants = morceaux.length + 1;
        const fini = function () { if (--restants === 0) zone.remove(); };
        const COUPE_T = 0.26;   // instant (part de DUREE) où l'entaille a traversé le cœur
        restants++;

        // Le cœur entier : il grossit d'un coup, puis laisse la place aux deux morceaux quand l'entaille passe
        if (!reduit) {
            const entier = document.createElement("img");
            entier.src = "/assets/img/coeur.svg";
            entier.alt = "";
            entier.className = "coeur-moitie";
            entier.style.left = marge + "px";
            entier.style.top = marge + "px";
            entier.style.width = w + "px";
            entier.style.height = h + "px";
            entier.style.transformOrigin = "50% 50%";
            zone.appendChild(entier);
            entier.animate([
                { transform: "scale(" + (1 / LOUPE).toFixed(3) + ")", opacity: 1 },
                { transform: "scale(1.08)", opacity: 1, offset: 0.1 },
                { transform: "scale(1)", opacity: 1, offset: 0.18 },
                { transform: "scale(1)", opacity: 1, offset: COUPE_T },
                { transform: "scale(1)", opacity: 0, offset: COUPE_T + 0.001 },
                { transform: "scale(1)", opacity: 0 }
            ], { duration: DUREE, fill: "forwards" }).onfinish = fini;
        } else {
            restants--;
        }

        for (const m of morceaux) {
            const morceau = document.createElement("img");
            morceau.src = "/assets/img/coeur.svg";
            morceau.alt = "";
            morceau.className = "coeur-moitie";
            morceau.style.left = marge + "px";
            morceau.style.top = marge + "px";
            morceau.style.width = w + "px";
            morceau.style.height = h + "px";
            morceau.style.clipPath = m.forme;
            morceau.style.transformOrigin = "50% 50%";
            zone.appendChild(morceau);
            const s = m.sens;
            const glisse = 0.12 * longueur;   // les morceaux glissent le long de la coupe
            const pos = function (le_long, ecarte, chute) {
                return "translate(" + (s * le_long * ux + s * ecarte * nx).toFixed(1) + "px, "
                    + (s * le_long * uy + s * ecarte * ny + chute).toFixed(1) + "px)";
            };
            const images = reduit ? [
                { transform: "none", opacity: 1 },
                { transform: pos(0, 1.5, 0), opacity: 1, offset: 0.5 },
                { transform: pos(0, 1.5, 0), opacity: 0 }
            ] : [
                { transform: "scale(1)", opacity: 0 },
                { transform: "scale(1)", opacity: 0, offset: COUPE_T - 0.005 },   // le cœur entier est encore là
                { transform: "scale(1)", opacity: 1, offset: COUPE_T },           // l'entaille passe : il est en deux
                { transform: "translate(" + (s * 2) + "px, 0)", opacity: 1, offset: COUPE_T + 0.05 },          // le coup : il tremble
                { transform: pos(glisse, 2, 0) + " rotate(" + (s * 3) + "deg)", opacity: 1, offset: 0.48 },     // glisse le long de la coupe
                { transform: pos(glisse * 1.4, 10, s > 0 ? 10 : -6) + " rotate(" + (s * 10) + "deg)", opacity: 0.9, offset: 0.66 },
                { transform: pos(glisse * 1.8, 20, s > 0 ? 60 : -16) + " rotate(" + (s * 24) + "deg)", opacity: 0 }  // se sépare et s'efface
            ];
            morceau.animate(images, { duration: DUREE, easing: "cubic-bezier(.3,.1,.5,1)", fill: "forwards" }).onfinish = fini;
        }

        // L'entaille : un trait blanc cerné de noir qui traverse le cœur d'un coup, puis disparaît
        const trait = document.createElement("div");
        trait.className = "coeur-entaille";
        const long_trait = longueur * 1.3;
        trait.style.width = long_trait + "px";
        trait.style.left = (marge + w * (COUPE.x1 + COUPE.x2) / 200 - long_trait / 2) + "px";
        trait.style.top = (marge + h * (COUPE.y1 + COUPE.y2) / 200) + "px";
        trait.style.transform = "rotate(" + angle + "deg)";
        trait.style.opacity = "0";
        zone.appendChild(trait);
        trait.animate([
            { clipPath: "inset(0 100% 0 0)", opacity: 1 },
            { clipPath: "inset(0 0 0 0)", opacity: 1, offset: 0.4 },
            { clipPath: "inset(0 0 0 0)", opacity: 1, offset: 0.6 },
            { clipPath: "inset(0 0 0 100%)", opacity: 0 }
        ], { duration: 420, delay: reduit ? 0 : 0.2 * DUREE, easing: "ease-out" }).onfinish = fini;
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

        // Arrêt (nouvelle manche) : tout s'arrête d'un coup, sans le fondu du "+X"
        return function () {
            arretee = true;
            affichage_gain.style.transition = "none";
            affichage_gain.classList.remove("arrive", "parfait");
            void affichage_gain.offsetWidth;   // applique le changement avant de remettre la transition
            affichage_gain.style.transition = "";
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
