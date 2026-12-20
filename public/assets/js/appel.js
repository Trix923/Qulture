// Boutons pour jouer (.btn-brillant : accueil, "Lancer la partie", profil vide) : une bande claire
// les traverse de temps en temps. Chaque bouton a son propre rythme :
//  - Tout seul : un passage, puis PAUSE ms d'attente, puis un autre passage, etc.
//  - Au survol (ou au clavier, quand le bouton a le focus) : un passage tout de suite, puis un autre
//    toutes les PAUSE_SURVOL ms tant que la souris reste dessus.
// Règles pour que les deux ne se marchent pas dessus :
//  - un passage commencé va toujours jusqu'au bout : survoler pendant un passage ne le relance pas ;
//  - quand la souris s'en va, on ne relance rien : le passage suivant arrive après la pause normale.

(function () {
  // (gardée même quand le système demande moins d'animations : un passage bref toutes les 4 s, qui montre
  // où cliquer pour jouer)

  const DUREE = 700;           // durée d'un passage (ms)
  const PAUSE = 4000;          // attente entre deux passages, sans survol
  const PAUSE_SURVOL = 300;    // attente entre deux passages, pendant le survol

  function animer(bouton, numero) {
    const reflet = bouton.querySelector(".reflet");
    if (!reflet || !reflet.animate) return;

    let enCours = false;         // une bande est-elle en train de passer ?
    let survol = false;          // la souris (ou le focus clavier) est-elle sur le bouton ?
    let minuteur = null;         // prochain passage prévu

    function passage() {
      clearTimeout(minuteur);
      if (!bouton.isConnected) return;   // page quittée sans recharger (navigation.js)
      enCours = true;
      const animation = reflet.animate([
        { transform: "translateX(-150%) skewX(-20deg)" },
        { transform: "translateX(800%) skewX(-20deg)" }
      ], { duration: DUREE, easing: "ease-in-out" });
      animation.onfinish = function () {
        enCours = false;
        prevoir();
      };
    }

    // Programme le passage suivant, selon qu'on survole ou non
    function prevoir() {
      clearTimeout(minuteur);
      minuteur = setTimeout(passage, survol ? PAUSE_SURVOL : PAUSE);
    }

    function entree() {
      survol = true;
      if (!enCours) passage();   // déjà en train de passer : on le laisse finir
    }
    function sortie() {
      survol = false;
      if (!enCours) prevoir();   // pause normale avant le prochain passage (pas de passage immédiat)
    }

    bouton.addEventListener("pointerenter", entree);
    bouton.addEventListener("pointerleave", sortie);
    bouton.addEventListener("focus", entree);
    bouton.addEventListener("blur", sortie);

    // Premier passage peu après l'arrivée sur la page ; s'il y a plusieurs boutons sur la page,
    // ils sont décalés pour ne pas briller tous en même temps
    minuteur = setTimeout(passage, 1500 + numero * 2000);
  }

  document.querySelectorAll(".btn-brillant").forEach(animer);
})();
