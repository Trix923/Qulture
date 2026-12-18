// Page "mode" : n'affiche que les réglages du type choisi (films, jeux ou animés).
// Les réglages cachés sont aussi DÉSACTIVÉS : un champ désactivé n'est pas envoyé
// avec le formulaire, donc la page de jeu ne reçoit que les genres et années du bon type.

const formMode = document.getElementById("form-mode");
const descriptionNiveau = document.getElementById("niveau-description");
// Description de chaque niveau de popularité, donnée par le serveur dans la page
const DESCRIPTIONS_NIVEAUX = JSON.parse(descriptionNiveau.dataset.descriptions);

function typeChoisi() {
  return formMode.querySelector("input[name=type]:checked").value;
}

function majReglages() {
  const type = typeChoisi();
  formMode.querySelectorAll("[data-pour]").forEach(function (bloc) {
    const visible = bloc.dataset.pour === type;
    bloc.classList.toggle("d-none", !visible);
    bloc.querySelectorAll("input").forEach(function (champ) {
      champ.disabled = !visible;
    });
  });
}

function majDescription() {
  const niveau = formMode.querySelector("input[name=niveau]:checked").value;
  descriptionNiveau.textContent = DESCRIPTIONS_NIVEAUX[niveau];
}

if (formMode) {
  formMode.querySelectorAll("input[name=type]").forEach(function (bouton) {
    bouton.addEventListener("change", majReglages);
  });
  formMode.querySelectorAll("input[name=niveau]").forEach(function (bouton) {
    bouton.addEventListener("change", majDescription);
  });
  majReglages();
  majDescription();
}
