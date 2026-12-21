// Changement de langue (pastille avec les deux drapeaux de la barre du haut).
// Comme pour le bouton jour / nuit, la pastille fait un demi-tour dans le sens horaire
// (voir .langue-icones dans style.css) ; quand elle a fini de tourner, la page est rechargée
// dans l'autre langue. La nouvelle page affiche déjà la pastille dans sa position finale :
// l'animation est donc continue d'une page à l'autre.
//
// Pour ne pas se retrouver tout en haut de la page après le rechargement, on retient aussi où on
// en était avant le clic (sessionStorage : gardé seulement pendant la visite, dans cet onglet).

(function () {
  const CLE = "qulture-defilement";
  const DUREE_TOUR = 620;   // ms : un peu plus que la durée du demi-tour (0,6 s dans style.css)

  const lien = document.querySelector(".lien-langue");
  const icones = lien ? lien.querySelector(".langue-icones") : null;
  // Angle total : 0 en français, 180 en anglais, puis +180 à chaque changement (toujours dans le même sens).
  let rotation = document.documentElement.lang === "en" ? 180 : 0;

  if (lien) {
    lien.addEventListener("click", function (e) {
      // Ctrl / Cmd / Maj / clic du milieu : le navigateur ouvre un nouvel onglet, on ne touche à rien
      if (e.ctrlKey || e.metaKey || e.shiftKey || e.button !== 0) return;
      e.preventDefault();

      try {
        sessionStorage.setItem(CLE, JSON.stringify({ page: location.pathname, y: window.scrollY }));
      } catch (err) {}

      // Le drapeau cerclé d'orange passe à l'autre langue en même temps que le demi-tour
      lien.querySelectorAll(".drapeau").forEach(function (drapeau) {
        drapeau.classList.toggle("actif");
      });

      // Le demi-tour se joue même quand les animations sont réduites (Windows, téléphone) : il est court,
      // et c'est lui qui montre que la langue change
      const duree = DUREE_TOUR;
      rotation += 180;
      if (icones) icones.style.setProperty("--rotation", rotation + "deg");
      lien.classList.add("tourne");   // petit rebond de la pastille

      setTimeout(function () {
        // Page simple avec la musique qui joue : la langue change sans recharger (navigation.js)
        if (typeof QultureNavigation !== "undefined" && QultureNavigation.langue && QultureNavigation.langue(lien.href)) return;
        window.location.href = lien.href;
      }, duree);
    });
  }

  // Retour en arrière : le navigateur peut remettre la page telle qu'elle était (pastille déjà tournée,
  // textes dans l'ancienne langue) : on la recharge pour que tout soit cohérent.
  window.addEventListener("pageshow", function (e) {
    if (e.persisted) window.location.reload();
  });

  let position = null;
  try {
    position = JSON.parse(sessionStorage.getItem(CLE));
    sessionStorage.removeItem(CLE);
  } catch (e) {}
  // Seulement si on revient sur la même page (le lien garde la même page, juste la langue change)
  if (position && position.page === location.pathname) {
    window.scrollTo({ top: position.y, behavior: "instant" });   // sans défilement animé
  }
})();
