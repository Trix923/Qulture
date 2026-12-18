// Page Profil : affiche les stats locales (voir stats.js).

function afficherProfil() {
  const stats = QultureStats.lire();
  const aJoue = stats.manches > 0;

  document.getElementById("profil-vide").classList.toggle("d-none", aJoue);
  document.getElementById("profil-stats").classList.toggle("d-none", !aJoue);
  if (!aJoue) {
    return;
  }

  // Chiffres principaux
  const taux = Math.round((stats.trouvees / stats.manches) * 100);
  const tempsMoyen = stats.trouvees > 0 ? (stats.tempsTrouve / stats.trouvees) : 0;

  document.getElementById("stat-parties").textContent = stats.parties;
  document.getElementById("stat-taux").textContent = taux + " %";
  document.getElementById("stat-detail").textContent = T("profil.trouvees_sur", { n: stats.trouvees, total: stats.manches });
  document.getElementById("stat-meilleur").textContent = stats.meilleurScore;
  document.getElementById("stat-temps").textContent =
    stats.trouvees > 0 ? tempsMoyen.toFixed(1).replace(".", T("decimal")) + " s" : "-";

  // Barres par catégorie (une par catégorie présente dans la page : data-categorie)
  document.querySelectorAll(".barre-categorie").forEach(function (element) {
    const cat = element.dataset.categorie;
    const c = stats.categories[cat] || { manches: 0, trouvees: 0 };
    const pourcent = c.manches > 0 ? Math.round((c.trouvees / c.manches) * 100) : 0;
    const barre = document.getElementById("barre-" + cat);
    barre.style.width = pourcent + "%";
    barre.parentElement.setAttribute("aria-valuenow", pourcent);
    document.getElementById("texte-" + cat).textContent =
      c.trouvees + " / " + c.manches + " (" + pourcent + " %)";
  });

  // Historique des dernières parties
  const corps = document.getElementById("historique");
  corps.innerHTML = "";
  if (stats.historique.length === 0) {
    const ligne = corps.insertRow();
    const cellule = ligne.insertCell();
    cellule.colSpan = 3;
    cellule.className = "text-body-secondary";
    cellule.textContent = T("profil.aucune_partie");
  }
  stats.historique.forEach(function (partie) {
    const ligne = corps.insertRow();
    ligne.insertCell().textContent = new Date(partie.date).toLocaleString(QULTURE_LANGUE === "en" ? "en-GB" : "fr-FR", {
      day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit"
    });
    ligne.insertCell().textContent = partie.score;
    ligne.insertCell().textContent = partie.trouvees + " / " + partie.manches;
  });
}

document.getElementById("bouton-effacer").addEventListener("click", function () {
  QultureStats.effacer();
  bootstrap.Modal.getInstance(document.getElementById("modale-effacer")).hide();
  afficherProfil();
});

afficherProfil();
