// Menu "hamburger" (petit écran) : il se referme quand on clique en dehors
// de la barre de navigation, ou quand on appuie sur la touche Échap.
// Tout est dans une fonction pour ne pas créer de variables globales
// (pour ne pas entrer en conflit avec les noms des autres scripts de la page).

(function () {
  const menu = document.getElementById("menuPrincipal");
  const navbar = document.querySelector(".navbar");
  const boutonMenu = document.querySelector(".navbar-toggler");

  if (!menu || !navbar) return;

  function fermerMenu() {
    if (menu.classList.contains("show")) {
      bootstrap.Collapse.getOrCreateInstance(menu).hide();
    }
  }

  // Clic n'importe où sur la page, sauf dans la barre de navigation
  document.addEventListener("click", function (evenement) {
    if (!navbar.contains(evenement.target)) {
      fermerMenu();
    }
  });

  // Touche Échap : on ferme et on remet le focus sur le bouton du menu
  document.addEventListener("keydown", function (evenement) {
    if (evenement.key === "Escape" && menu.classList.contains("show")) {
      fermerMenu();
      boutonMenu.focus();
    }
  });
})();

// Crédits du pied de page : quand on les ouvre, on fait défiler la page pour qu'ils soient visibles
(function () {
  const credits = document.getElementById("credits");
  if (!credits) return;
  credits.addEventListener("shown.bs.collapse", function () {
    credits.scrollIntoView({ behavior: "smooth", block: "end" });
  });
})();
