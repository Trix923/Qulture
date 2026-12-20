// Confettis du score parfait (1000 points) : ils tombent du bas de la barre de menu
// pendant DUREE_LACHER. Le canvas est DERRIÈRE le contenu (z-index -1, voir style.css) : les confettis
// passent derrière le texte et l'image, et disparaissent en passant derrière le pied de page
// (ou en sortant de l'écran s'il n'est pas visible).
// Usage : lancer_confettis(); arreter_confettis() les enlève tout de suite (nouvelle manche).
// Dessinés dans un <canvas> posé par-dessus la page (ne bloque aucun clic), supprimé à la fin.
// (Affichés même avec les animations réduites du système : c'est la récompense du score parfait, et ils
// s'arrêtent d'eux-mêmes, au plus tard à la manche suivante.)

const COULEURS_CONFETTIS = ["#FF6B6B", "#FFA94D", "#FFD93D", "#69DB7C", "#4DABF7", "#B197FC"];
const NB_CONFETTIS = 135;
const DUREE_LACHER = 6000;   // ms pendant lesquelles de nouveaux confettis partent du menu
const DUREE_MAX = 30000;     // sécurité : le canvas est supprimé au plus tard après 30 s

function lancer_confettis() {

    const canvas = document.createElement("canvas");
    canvas.className = "confettis";
    document.body.appendChild(canvas);
    const ctx = canvas.getContext("2d");

    const largeur = window.innerWidth;
    const hauteur = window.innerHeight;
    const dpr = window.devicePixelRatio || 1;   // net sur les écrans haute densité
    canvas.width = largeur * dpr;
    canvas.height = hauteur * dpr;
    ctx.scale(dpr, dpr);

    // Départ : bas de la barre de menu (haut de l'écran si elle n'est pas visible)
    const menu = document.querySelector(".navbar");
    const depart_y = menu ? Math.max(0, menu.getBoundingClientRect().bottom) : 0;

    // Vitesses en pixels par image à 60 images/s (corrigées plus bas selon le vrai rythme de l'écran)
    const confettis = [];
    for (let i = 0; i < NB_CONFETTIS; i++) {
        confettis.push({
            x: Math.random() * largeur,
            y: depart_y - 15,
            vx: (Math.random() - 0.5) * 0.7,
            vy: 0.55 + Math.random() * 0.85,
            largeur: 6 + Math.random() * 5,
            hauteur: 9 + Math.random() * 6,
            angle: Math.random() * Math.PI * 2,
            rotation: (Math.random() - 0.5) * 0.085,
            balancement: Math.random() * Math.PI * 2,   // petit mouvement gauche / droite
            retournement: Math.random() * Math.PI * 2,  // se retourne comme un bout de papier
            couleur: COULEURS_CONFETTIS[i % COULEURS_CONFETTIS.length],
            depart: Math.random() * DUREE_LACHER,        // ms : moment où il apparaît
            fini: false                                  // passé derrière le pied de page
        });
    }

    const debut = performance.now();
    let precedent = debut;
    function dessiner(maintenant) {
        const t = maintenant - debut;
        // k = 1 à 60 images/s, 0,5 à 120 images/s... : même vitesse sur tous les écrans
        const k = Math.min((maintenant - precedent) / (1000 / 60), 3);
        precedent = maintenant;
        ctx.clearRect(0, 0, largeur, hauteur);

        // Haut du pied de page à l'écran (il bouge si on fait défiler la page)
        const pied = document.querySelector("footer");
        const limite = pied ? Math.min(hauteur, pied.getBoundingClientRect().top) : hauteur;

        let restants = 0;
        for (const c of confettis) {
            if (c.fini) continue;
            restants++;
            if (t < c.depart) continue;
            c.vy = Math.min(c.vy + 0.011 * k, 1.8);   // gravité, avec une vitesse max : chute douce
            c.balancement += 0.028 * k;
            c.x += (c.vx + Math.sin(c.balancement) * 0.35) * k;
            c.y += c.vy * k;
            c.angle += c.rotation * k;
            c.retournement += 0.07 * k;
            if (c.y > limite + 20) {   // entièrement passé derrière le pied de page (ou sorti de l'écran)
                c.fini = true;
                continue;
            }

            ctx.save();
            ctx.translate(c.x, c.y);
            ctx.rotate(c.angle);
            ctx.scale(1, Math.cos(c.retournement));
            ctx.fillStyle = c.couleur;
            ctx.fillRect(-c.largeur / 2, -c.hauteur / 2, c.largeur, c.hauteur);
            ctx.restore();
        }

        if (restants > 0 && t < DUREE_MAX && canvas.isConnected) requestAnimationFrame(dessiner);
        else canvas.remove();
    }
    requestAnimationFrame(dessiner);
}

// Enlève tout de suite les confettis encore à l'écran (l'animation s'arrête : son canvas n'est plus dans la page)
function arreter_confettis() {
    document.querySelectorAll("canvas.confettis").forEach(function (c) { c.remove(); });
}
