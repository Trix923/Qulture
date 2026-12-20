// Aperçu de la page d'accueil : l'image se dépixelise peu à peu, puis la réponse s'affiche.
// Principe : on dessine l'image en tout petit, puis on l'agrandit sans lissage -> gros pixels.

const canvas = document.getElementById("apercu");

if (canvas) {
  const ctx = canvas.getContext("2d");
  const reponse = document.getElementById("apercu-reponse");
  const image = new Image();
  image.src = canvas.dataset.src;

  // Toile cachée qui sert à dessiner l'image en petit
  const petit = document.createElement("canvas");
  const petitCtx = petit.getContext("2d");

  // Tailles des pixels, de très flou à net (en pixels de l'image)
  const etapes = [48, 36, 28, 22, 17, 13, 10, 8, 6, 4, 3, 2, 1];
  let etape = 0;

  function dessiner(taillePixel) {
    const l = Math.max(1, Math.ceil(canvas.width / taillePixel));
    const h = Math.max(1, Math.ceil(canvas.height / taillePixel));
    petit.width = l;
    petit.height = h;
    petitCtx.drawImage(image, 0, 0, l, h);

    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(petit, 0, 0, l, h, 0, 0, canvas.width, canvas.height);
  }

  function suivante() {
    if (!canvas.isConnected) return;   // on a changé de page sans recharger (navigation.js) : on s'arrête
    dessiner(etapes[etape]);

    if (etape < etapes.length - 1) {
      etape++;
      setTimeout(suivante, 700);
    } else {
      // Image nette : on montre la réponse, puis on recommence
      reponse.classList.remove("invisible");
      setTimeout(function () {
        reponse.classList.add("invisible");
        etape = 0;
        suivante();
      }, 3000);
    }
  }

  // L'aperçu se dépixelise aussi quand le système demande moins d'animations : ce sont des étapes
  // (l'image change toutes les 0,7 s), pas un mouvement, et c'est tout le principe du jeu.
  image.onload = suivante;
}
