// Écran de fin : la partie est terminée, on met à jour les statistiques du joueur (page Profil).
// finirPartie() ne fait rien si elle a déjà été appelée : recharger la page ne compte pas deux fois.
if (typeof QultureStats !== "undefined") {
  const scoreFinal = document.getElementById("score-final");
  QultureStats.finirPartie(scoreFinal ? Number(scoreFinal.dataset.score) : NaN);
}
