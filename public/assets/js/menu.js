// Crédits du pied de page : quand on les ouvre, on fait défiler la page pour qu'ils soient visibles
(function () {
  const credits = document.getElementById("credits");
  if (!credits) return;
  credits.addEventListener("shown.bs.collapse", function () {
    credits.scrollIntoView({ behavior: "smooth", block: "end" });
  });
})();
