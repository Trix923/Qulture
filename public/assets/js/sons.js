// Sons de Qulture.
//  - Sur tout le site : un son au survol et au clic des boutons et des liens du menu.
//  - Dans le jeu : QultureSons.jouer("debut" | "bonne-reponse" | "vie-perdue" | "fin")
//  - Musique de manche (30 s, comme la manche) : QultureSons.musique(true) / QultureSons.musique(false)
//  - Bouton haut-parleur dans la barre du haut : coupe / remet le son (choix retenu).
//  - Curseur de volume à côté (visible au survol) : volume général, 50 % par défaut (retenu aussi).
//    À 50 %, chaque son a exactement le volume réglé dans SONS ; à 100 %, il est 2 fois plus fort.
// Remarque : les navigateurs bloquent tout son tant que le joueur n'a pas cliqué
// au moins une fois sur la page. Le son de survol ne marche donc qu'après un premier clic.

const QultureSons = (function () {
  const DOSSIER = "/assets/sons/";
  // Volumes de base, EGALISES : chaque son a été mesuré (loudness) puis réglé pour que tous
  // sonnent à peu près aussi fort. Les bruitages du jeu sont au même niveau entre eux ; le clic
  // est plus discret, et le survol encore plus. (game-start.mp3 était très faible : il a été
  // renforcé de 6 dB dans le fichier ; l'original est dans le dépôt Git.)
  const SONS = {
    "survol":        { fichier: "button-onhover.mp3", volume: 0.20 },
    "clic":          { fichier: "button-click.mp3",   volume: 0.22 },
    "debut":         { fichier: "game-start.mp3",     volume: 0.47 },
    "bonne-reponse": { fichier: "valid-answer.mp3",   volume: 0.22 },
    "vie-perdue":    { fichier: "lose-heart.mp3",     volume: 0.37 },
    "fin":           { fichier: "game-over.mp3",      volume: 0.36 },
    "fin-timer":     { fichier: "end-timer.mp3",      volume: 0.50 },
    "parfait":       { fichier: "success_1000.mp3",   volume: 0.40 }   // 1000 points (5 dB plus faible que valid-answer)
  };

  // Sur la page de jeu, tous les sons sont préchargés (ils doivent partir sans délai). Ailleurs, seuls
  // les petits sons des boutons le sont : les autres (et la musique, ~500 ko) ne sont téléchargés
  // que si on en a besoin, au lieu de l'être sur chaque page visitée.
  const PAGE_JEU = document.getElementById("canvas-quiz") !== null;
  const SONS_PARTOUT = ["survol", "clic"];

  const audios = {};
  for (const nom in SONS) {
    const audio = new Audio(DOSSIER + SONS[nom].fichier);
    audio.preload = PAGE_JEU || SONS_PARTOUT.includes(nom) ? "auto" : "none";
    audio.volume = SONS[nom].volume;
    audios[nom] = audio;
  }

  // Musique jouée pendant la manche
  const musiqueManche = new Audio(DOSSIER + "game.mp3");
  musiqueManche.preload = PAGE_JEU ? "auto" : "none";
  const VOLUME_MUSIQUE = 0.12;   // musique de fond : environ 15 dB sous les bruitages (volume 0.7)

  // Volume général choisi avec le curseur, entre 0 et 1 (0.5 si rien n'est retenu)
  function volumeGeneral() {
    let v = null;
    try { v = localStorage.getItem("volume"); } catch (e) {}
    v = v === null ? 0.5 : parseFloat(v);
    return isNaN(v) ? 0.5 : Math.max(0, Math.min(1, v));
  }
  // Volume réel d'un son : son volume de base x 2 x volume général (jamais plus de 1)
  function volumeReel(base) {
    return Math.min(1, base * 2 * volumeGeneral());
  }

  musiqueManche.volume = volumeReel(VOLUME_MUSIQUE);
  let musiqueEnCours = false;    // la manche veut-elle de la musique en ce moment ?
  let fondu = null;
  musiqueManche.addEventListener("ended", function () {
    musiqueEnCours = false;
  });

  // musique(true) : lance la musique depuis le début ; musique(false) : l'arrête en fondu
  function musique(lancer) {
    clearInterval(fondu);
    if (lancer) {
      musiqueEnCours = true;
      musiqueManche.volume = volumeReel(VOLUME_MUSIQUE);
      musiqueManche.currentTime = 0;
      if (sonActive()) musiqueManche.play().catch(function () {});
    } else {
      musiqueEnCours = false;
      // Fondu de 0,3 s pour ne pas couper sèchement
      const pas = musiqueManche.volume / 10;
      fondu = setInterval(function () {
        musiqueManche.volume = Math.max(0, musiqueManche.volume - pas);
        if (musiqueManche.volume === 0) {
          clearInterval(fondu);
          musiqueManche.pause();
          musiqueManche.volume = volumeReel(VOLUME_MUSIQUE);
        }
      }, 30);
    }
  }

  // Son actif : pas coupé avec le bouton, et volume au-dessus de 0
  function sonActive() {
    let coupe = false;
    try {
      coupe = localStorage.getItem("sons") === "off";
    } catch (e) {}
    return !coupe && volumeGeneral() > 0;
  }

  // ensuite (facultatif) : fonction appelée quand le son est fini
  // (ou tout de suite si le son est coupé ou bloqué)
  function jouer(nom, ensuite) {
    if (!sonActive() || !audios[nom]) {
      if (ensuite) ensuite();
      return;
    }
    // On joue une copie : le même son peut se superposer (survols rapides)
    const copie = audios[nom].cloneNode();
    copie.volume = volumeReel(SONS[nom].volume);
    if (ensuite) copie.addEventListener("ended", ensuite, { once: true });
    copie.play().catch(function () {
      // Bloqué par le navigateur (pas encore de clic sur la page) : on passe à la suite
      if (ensuite) ensuite();
    });
  }

  // ---------- Survol et clic ----------
  // Éléments qui font du bruit : tous les boutons du site, quels qu'ils soient
  // (y compris les grandes cartes Film / Jeu / Anime du choix du mode et les liens du pied de page).
  // Un bouton avec data-son="aucun" garde le son de survol mais pas celui du clic
  // (ex. : le bouton "Commencer" du jeu, qui a son propre son).
  const SELECTEUR = "button, .btn, [role='button'], input[type='submit'], input[type='button'], .nav-link, .navbar-brand, .lien-langue, .carte-choix, footer a";
  const survolPossible = window.matchMedia("(hover: hover)").matches;   // pas de survol sur téléphone

  // Survol : un seul son quand la souris ENTRE sur un bouton, rien à la sortie.
  // On garde en mémoire le bouton survolé : passer sur une icône à l'intérieur
  // du bouton ne rejoue pas le son.
  let elementSurvole = null;

  function cibleSonore(noeud) {
    const element = noeud && noeud.closest ? noeud.closest(SELECTEUR) : null;
    return element;
  }

  if (survolPossible) {
    let premierSurvol = true;
    document.addEventListener("pointerover", function (e) {
      if (e.pointerType !== "mouse") return;
      const element = cibleSonore(e.target);
      // Juste après un changement de page, la souris est souvent déjà sur un bouton
      // (celui sur lequel on vient de cliquer) : pas de son de survol dans ce cas.
      if (premierSurvol) {
        premierSurvol = false;
        if (element) {
          elementSurvole = element;
          return;
        }
      }
      if (!element || element === elementSurvole) return;
      elementSurvole = element;
      if (!element.disabled) jouer("survol");
    });

    document.addEventListener("pointerout", function (e) {
      if (!elementSurvole) return;
      // Toujours à l'intérieur du même bouton : ce n'est pas une sortie
      if (e.relatedTarget && elementSurvole.contains(e.relatedTarget)) return;
      elementSurvole = null;
    });
  }

  // Clic : si l'élément est un lien vers une autre page, on attend que le son
  // de clic soit joué avant de changer de page (sinon il est coupé net).
  const DUREE_CLIC = 160;   // ms : durée utile de button-click.mp3

  document.addEventListener("click", function (e) {
    const element = cibleSonore(e.target);
    if (!element || element.dataset.son === "aucun") return;
    jouer("clic");

    const lien = element.closest("a[href]");
    if (!lien || !sonActive() || e.defaultPrevented) return;
    const href = lien.getAttribute("href");
    const nouvelOnglet = lien.target === "_blank" || e.ctrlKey || e.metaKey || e.shiftKey || e.button !== 0;
    if (nouvelOnglet || href.startsWith("#") || href.startsWith("javascript:")) return;

    e.preventDefault();
    setTimeout(function () {
      window.location.href = lien.href;
    }, DUREE_CLIC);
  });

  // ---------- Bouton couper / remettre le son, curseur de volume ----------
  const boutonSon = document.getElementById("bouton-son");
  const curseurVolume = document.getElementById("volume-son");

  function majBoutonSon() {
    if (!boutonSon) return;
    const actif = sonActive();
    if (curseurVolume) {
      // Son coupé : le curseur affiche 0 (le volume choisi reste retenu pour quand on le remet)
      curseurVolume.value = actif ? Math.round(volumeGeneral() * 100) : 0;
      curseurVolume.style.setProperty("--rempli", curseurVolume.value + "%");
    }
    boutonSon.classList.toggle("muet", !actif);
    boutonSon.setAttribute("aria-pressed", actif ? "false" : "true");
    const texte = actif ? T("son.couper") : T("son.activer");
    boutonSon.setAttribute("aria-label", texte);
    boutonSon.title = texte;
  }

  if (boutonSon) {
    majBoutonSon();
    boutonSon.addEventListener("click", function () {
      try {
        if (sonActive()) {
          localStorage.setItem("sons", "off");
        } else {
          localStorage.setItem("sons", "on");
          // Remis alors que le volume était à 0 : on repart du milieu
          if (volumeGeneral() === 0) localStorage.setItem("volume", "0.5");
        }
      } catch (e) {}
      // Musique en cours : on la met en pause ou on la reprend là où elle en était
      if (musiqueEnCours) {
        if (sonActive()) {
          musiqueManche.play().catch(function () {});
        } else {
          musiqueManche.pause();
        }
      }
      majBoutonSon();
    });
  }

  if (curseurVolume) {
    // Pendant qu'on fait glisser : le volume change tout de suite (musique comprise)
    curseurVolume.addEventListener("input", function () {
      const v = curseurVolume.value / 100;
      try {
        localStorage.setItem("volume", String(v));
        if (v > 0) localStorage.setItem("sons", "on");   // monter le volume remet le son
      } catch (e) {}
      clearInterval(fondu);
      musiqueManche.volume = volumeReel(VOLUME_MUSIQUE);
      if (musiqueEnCours) {
        if (sonActive()) musiqueManche.play().catch(function () {});
        else musiqueManche.pause();
      }
      majBoutonSon();
    });
    // Quand on lâche le curseur : un petit son pour entendre le nouveau volume
    curseurVolume.addEventListener("change", function () {
      jouer("clic");
    });
  }

  return { jouer: jouer, musique: musique };
})();
