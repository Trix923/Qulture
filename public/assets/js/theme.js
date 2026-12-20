// Bouton jour / nuit de la barre de navigation.
// Par défaut, le site suit le thème du système (Windows, macOS, téléphone...).
// Si le joueur choisit l'autre thème avec le bouton, ce choix est retenu (localStorage).
// S'il revient au thème du système, on oublie son choix : le site suit à nouveau le système.

const boutonTheme = document.getElementById("bouton-theme");
const systemeSombre = window.matchMedia("(prefers-color-scheme: dark)");
const iconesTheme = boutonTheme ? boutonTheme.querySelector(".theme-icones") : null;
// Angle total de l'icône, en degrés : 0 en thème clair, 180 en sombre, puis +180 à chaque changement.
// Il ne fait qu'augmenter (180, 360, 540...) : le navigateur tourne donc toujours dans le sens horaire.
let rotationTheme = themeActuel() === "dark" ? 180 : 0;

// Pendant un changement (demi-tour de l'icône + fondu des couleurs), on retient AU PLUS un clic de
// plus, joué juste après : un double clic revient bien au thème de départ, mais cliquer vite
// dix fois n'empile pas dix changements qui continueraient longtemps après les clics.
const DUREE_CHANGEMENT = 620;   // ms : un peu plus que le demi-tour des icônes (0,6 s dans style.css)
let changementEnCours = false;
let clicEnAttente = false;

// Fondu des couleurs de toute la page : la classe "changement-theme" active des transitions
// (style.css) seulement le temps du changement, pour ne pas ralentir le reste du site.
function animerChangement() {
  const racine = document.documentElement;
  racine.classList.add("changement-theme");
  setTimeout(function () {
    racine.classList.remove("changement-theme");
  }, DUREE_CHANGEMENT);
}

function tournerIcone() {
  rotationTheme += 180;
  if (iconesTheme) iconesTheme.style.setProperty("--rotation", rotationTheme + "deg");
  // Petit rebond de la pastille (rejoué à chaque clic : on retire la classe, puis on la remet)
  boutonTheme.classList.remove("tourne");
  void boutonTheme.offsetWidth;
  boutonTheme.classList.add("tourne");
}

function themeSysteme() {
  return systemeSombre.matches ? "dark" : "light";
}

function themeActuel() {
  return document.documentElement.getAttribute("data-bs-theme");
}

function choixMemorise() {
  try {
    return localStorage.getItem("theme");
  } catch (e) {
    return null;   // stockage bloqué
  }
}

// Le bouton affiche des images (soleil / lune) : on met à jour le texte
// lu par les lecteurs d'écran et l'infobulle.
function majBouton() {
  const texte = themeActuel() === "dark" ? T("theme.clair") : T("theme.sombre");
  boutonTheme.setAttribute("aria-label", texte);
  boutonTheme.title = texte;
}

if (boutonTheme) {
  majBouton();

  function changerTheme() {
    changementEnCours = true;
    setTimeout(function () {
      changementEnCours = false;
      if (clicEnAttente) {             // le clic retenu pendant l'animation
        clicEnAttente = false;
        changerTheme();
      }
    }, DUREE_CHANGEMENT);

    const nouveau = themeActuel() === "dark" ? "light" : "dark";
    animerChangement();
    document.documentElement.setAttribute("data-bs-theme", nouveau);
    tournerIcone();

    try {
      if (nouveau === themeSysteme()) {
        localStorage.removeItem("theme");      // même thème que le système : on le suit
      } else {
        localStorage.setItem("theme", nouveau);
      }
    } catch (e) {
      // stockage bloqué : le thème change quand même, sans être retenu
    }
    majBouton();
  }

  boutonTheme.addEventListener("click", function () {
    if (changementEnCours) {
      clicEnAttente = true;            // un seul clic retenu, les suivants ne changent rien
    } else {
      changerTheme();
    }
  });

  // Si le thème du système change pendant que la page est ouverte
  // (et que le joueur n'a pas fait d'autre choix), le site suit.
  systemeSombre.addEventListener("change", function () {
    if (choixMemorise() === null) {
      document.documentElement.setAttribute("data-bs-theme", themeSysteme());
      tournerIcone();   // l'icône doit suivre, sinon elle ne serait plus dans le bon sens
      majBouton();
    }
  });
}
