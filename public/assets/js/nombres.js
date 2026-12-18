// Champs numériques (années de la page Mode, année de l'admin) : les flèches du navigateur sont
// cachées (style.css) et remplacées par deux petits boutons à chevron orange, dans le style du site.
// Chaque <input type="number"> est entouré d'un <span class="champ-nombre"> avec ces deux boutons.

(function () {
  const CHEVRON = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="m2 5 6 6 6-6"/></svg>';

  document.querySelectorAll('input[type="number"].form-control').forEach(function (champ) {
    const cadre = document.createElement("span");
    cadre.className = "champ-nombre";
    champ.parentNode.insertBefore(cadre, champ);
    cadre.appendChild(champ);

    [["plus", "stepUp", "+1"], ["moins", "stepDown", "-1"]].forEach(function (info) {
      const bouton = document.createElement("button");
      bouton.type = "button";
      bouton.className = "pas-nombre pas-" + info[0];
      bouton.tabIndex = -1;                      // au clavier, les flèches haut / bas du champ suffisent
      bouton.setAttribute("aria-hidden", "true");
      bouton.innerHTML = CHEVRON;
      bouton.addEventListener("click", function () {
        if (champ.value === "") champ.value = champ.min || 0;
        else champ[info[1]]();                   // stepUp / stepDown respectent min et max
        // Comme si on avait tapé la valeur : les autres scripts (mode.js...) sont prévenus
        champ.dispatchEvent(new Event("input", { bubbles: true }));
        champ.dispatchEvent(new Event("change", { bubbles: true }));
      });
      cadre.appendChild(bouton);
    });
  });
})();
