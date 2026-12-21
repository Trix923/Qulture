// Sons de Qulture.
//  - Sur tout le site : un son au survol et au clic de tout ce qui se clique (boutons, liens, cases...).
//  - Dans le jeu : QultureSons.jouer("debut" | "bonne-reponse" | "vie-perdue" | "fin" | "autre-trouve")
//  - Musique de manche (30 s, comme la manche) : QultureSons.musique(true) / QultureSons.musique(false)
//  - Musique d'attente (en boucle, quand on a fini sa manche avant les autres) : QultureSons.musique("attente")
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
  // renforcé de 6 dB dans le fichier.)
  const SONS = {
    "survol":        { fichier: "button-onhover.mp3", volume: 0.20 },
    "clic":          { fichier: "button-click.mp3",   volume: 0.22 },
    "debut":         { fichier: "game-start.mp3",     volume: 0.47 },
    "bonne-reponse": { fichier: "valid-answer.mp3",   volume: 0.22 },
    "vie-perdue":    { fichier: "lose-heart.mp3",     volume: 0.37 },
    "fin":           { fichier: "game-over.mp3",      volume: 0.36 },
    "fin-timer":     { fichier: "end-timer.mp3",      volume: 0.50 },
    "parfait":       { fichier: "success_1000.mp3",   volume: 0.40 },  // 1000 points (5 dB plus faible que valid-answer)
    "autre-trouve":  { fichier: "autre-trouve.mp3",   volume: 0.35 },  // un autre joueur a trouvé (bien audible par-dessus la musique)
    "bip":           { fichier: "bip.mp3",            volume: 0.07 },  // compte à rebours : 3, 2, 1 (puis "debut")
    "message":       { fichier: "message.mp3",        volume: 0.06 },  // message dans la discussion d'un salon (envoyé ou reçu)
    "notif":         { fichier: "notif.mp3",          volume: 0.3 }    // notification : message d'un ami, demande d'ami, invitation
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

  // Musiques : celle de la manche (30 s, comme la manche), et celle de l'attente (en boucle), jouée quand on a
  // trouvé ou perdu ses vies et que les autres cherchent encore
  const PISTES = {
    manche:  { fichier: "game.mp3",    volume: 0.16 },   // même niveau que toutes les musiques
    attente: { fichier: "attente.mp3", volume: 0.16, boucle: true },
  };
  const pistes = {};
  for (const nom in PISTES) {
    const a = new Audio(DOSSIER + PISTES[nom].fichier);
    a.preload = PAGE_JEU ? "auto" : "none";
    a.loop = Boolean(PISTES[nom].boucle);
    pistes[nom] = a;
  }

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

  function volumePiste(nom) { return volumeReel(PISTES[nom].volume); }
  for (const nom in pistes) pistes[nom].volume = volumePiste(nom);

  let pisteEnCours = null;       // musique que la page veut entendre en ce moment ("manche", "attente" ou null)
  pistes.manche.addEventListener("ended", function () {
    if (pisteEnCours === "manche") pisteEnCours = null;
  });

  // Arrête une musique en fondu de 0,3 s (pour ne pas couper sèchement)
  function arreterPiste(nom) {
    const a = pistes[nom];
    clearInterval(a.fondu);
    if (a.paused) return;
    const pas = a.volume / 10;
    a.fondu = setInterval(function () {
      a.volume = Math.max(0, a.volume - pas);
      if (a.volume === 0) {
        clearInterval(a.fondu);
        a.pause();
        a.volume = volumePiste(nom);
      }
    }, 30);
  }

  // musique(true) ou musique("manche") : musique de la manche depuis le début ; musique("attente") : musique
  // d'attente ; musique(false) : plus de musique
  function musique(choix) {
    const nom = choix === true ? "manche" : (choix && pistes[choix] ? choix : null);
    if (nom) ambiance(false);   // une musique du jeu remplace la musique d'ambiance
    for (const autre in pistes) if (autre !== nom) arreterPiste(autre);
    pisteEnCours = nom;
    if (!nom) return;
    const a = pistes[nom];
    clearInterval(a.fondu);
    a.volume = volumePiste(nom);
    a.currentTime = 0;
    if (sonActive()) a.play().catch(function () {});
  }

  // Après un changement du bouton son ou du volume : la musique voulue reprend ou se met en pause
  function majMusique() {
    for (const nom in pistes) {
      clearInterval(pistes[nom].fondu);
      pistes[nom].volume = volumePiste(nom);
    }
    majAmbiance();
    if (!pisteEnCours) return;
    const a = pistes[pisteEnCours];
    if (sonActive()) a.play().catch(function () {});
    else a.pause();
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
  // vitesse (facultatif) : 1,5 = une quinte plus aigu (une note différente pour chaque joueur, par exemple)
  function jouer(nom, ensuite, vitesse) {
    if (!sonActive() || !audios[nom]) {
      if (ensuite) ensuite();
      return;
    }
    // On joue une copie : le même son peut se superposer (survols rapides)
    const copie = audios[nom].cloneNode();
    copie.volume = volumeReel(SONS[nom].volume);
    if (vitesse) {
      copie.preservesPitch = copie.mozPreservesPitch = copie.webkitPreservesPitch = false;   // la note change avec la vitesse
      copie.playbackRate = vitesse;
    }
    if (ensuite) copie.addEventListener("ended", ensuite, { once: true });
    copie.play().catch(function () {
      // Bloqué par le navigateur (pas encore de clic sur la page) : on passe à la suite
      if (ensuite) ensuite();
    });
  }

  // ---------- Musique d'ambiance ----------
  // Partout où il n'y a pas de musique du jeu : la playlist "lounge jazz" du site, en ordre aléatoire
  // (accueil, FAQ, profil, fin de partie...), et la musique d'attente du salon (en attendant que la partie
  // commence). Un morceau s'enchaîne au suivant (ou à lui-même, pour le salon) en fondu croisé : deux
  // lecteurs, l'un baisse pendant que l'autre monte. Tous les morceaux ont été égalisés (même loudness,
  // -21,9 LUFS, comme game.mp3 et attente.mp3, égalisés en deux passes, sans compression).
  // D'une page à l'autre, la playlist reprend là où elle en était (morceau, position, ordre retenus
  // pour l'onglet dans sessionStorage).
  const PLAYLIST = [
    { fichier: "musique/monume-lounge-jazz.mp3",                titre: "Lounge Jazz Elevator Music",            auteur: "Monume" },
    { fichier: "musique/arpmedia-lounge-jazz.mp3",              titre: "Lounge Jazz Elevator Music",            auteur: "ArpMedia" },
    { fichier: "musique/starostin-lounge-jazz.mp3",             titre: "Lounge Jazz Elevator Music",            auteur: "Starostin" },
    { fichier: "musique/oscar12-waiting-screen.mp3",            titre: "Waiting Screen Music",                  auteur: "Oscar_12" },
    { fichier: "musique/aurosonmusic-relaxing-lounge-jazz.mp3", titre: "Relaxing Lounge Jazz Background Music", auteur: "AurosonMusic" },
    { fichier: "musique/aurosonmusic-jazz-elevator.mp3",        titre: "Jazz Elevator Music",                   auteur: "AurosonMusic" },
  ];
  const MUSIQUE_SALON = { fichier: "salon.mp3", titre: "Waiting On Hold Music", auteur: "HitsLab" };
  const VOLUME_AMBIANCE = 0.16;   // même niveau que les musiques du jeu (tous les fichiers sont à -21,9 LUFS)
  const FONDU = 4;                // s : fondu croisé entre deux morceaux
  const FONDU_ENTREE = 1.2;       // s : montée du son au début (nouvelle page, son remis...)
  const FONDU_SORTIE = 0.6;       // s : quand l'ambiance s'arrête (début de la partie)

  let modeAmbiance = null;        // "site", "salon" ou null
  let voix = [];                  // lecteurs en cours : { audio, morceau, entree, sortie }
  let tic = null;
  let bloque = false;             // lecture refusée par le navigateur (pas encore de clic) : on réessaie au 1er geste
  // Titre et auteur du morceau : dans la pastille du son (grand écran) et dans le menu (téléphone)
  const affichages = Array.from(document.querySelectorAll(".musique-en-cours"));

  function lireSession(cle) { try { return JSON.parse(sessionStorage.getItem(cle)); } catch (e) { return null; } }
  function ecrireSession(cle, v) { try { sessionStorage.setItem(cle, JSON.stringify(v)); } catch (e) {} }

  // Ordre aléatoire de la playlist (mélange de Fisher-Yates), sans rejouer tout de suite le dernier morceau
  function melanger(dernier) {
    const ordre = PLAYLIST.map(function (_, i) { return i; });
    for (let i = ordre.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const x = ordre[i]; ordre[i] = ordre[j]; ordre[j] = x;
    }
    if (ordre[0] === dernier && ordre.length > 1) { ordre[0] = ordre[1]; ordre[1] = dernier; }
    return ordre;
  }
  let playlist = lireSession("playlist");
  if (!playlist || !Array.isArray(playlist.ordre) || playlist.ordre.length !== PLAYLIST.length) {
    playlist = { ordre: melanger(-1), i: 0, position: 0 };
  }
  function morceauSuivant() {
    playlist.i++;
    if (playlist.i >= playlist.ordre.length) {
      playlist.ordre = melanger(playlist.ordre[playlist.ordre.length - 1]);
      playlist.i = 0;
    }
    playlist.position = 0;
    return PLAYLIST[playlist.ordre[playlist.i]];
  }

  function maintenantS() { return performance.now() / 1000; }
  function gainVoix(v, t) {
    let g = Math.min(1, Math.max(0, (t - v.entree) / v.duree_entree));
    if (v.sortie !== null) g *= Math.max(0, 1 - (t - v.sortie) / v.duree_sortie);
    return g;
  }

  function nouvelleVoix(morceau, position, duree_entree) {
    const audio = new Audio(DOSSIER + morceau.fichier);
    audio.preload = "auto";
    if (position) audio.currentTime = position;
    const v = { audio: audio, morceau: morceau, entree: maintenantS(), duree_entree: duree_entree, sortie: null, duree_sortie: FONDU };
    audio.volume = 0;
    // Musique d'attente du salon : sans fin (en boucle, même si l'onglet en arrière-plan ralentit le fondu)
    if (morceau === MUSIQUE_SALON) audio.loop = true;
    // Morceau de la playlist fini sans fondu (onglet en arrière-plan : les minuteurs y sont ralentis) : le suivant
    audio.addEventListener("ended", function () {
      if (v.sortie !== null || modeAmbiance !== "site" || voix[voix.length - 1] !== v) return;
      sortirVoix(v, 0.05);
      nouvelleVoix(morceauSuivant(), 0, FONDU_ENTREE);
    });
    voix.push(v);
    if (sonActive()) lancer(v);
    afficherMorceau(sonActive() ? morceau : null);   // son coupé : la musique est en pause, pas de titre
    demarrerTic();
    return v;
  }
  function lancer(v) {
    v.audio.play().then(function () { bloque = false; marquerBloque(false); }).catch(function () { bloque = true; marquerBloque(true); });
  }
  function sortirVoix(v, duree) {
    if (v.sortie !== null) return;
    v.sortie = maintenantS();
    v.duree_sortie = duree;
  }

  function demarrerTic() {
    if (tic) return;
    tic = setInterval(function () {
      const t = maintenantS();
      const base = volumeReel(VOLUME_AMBIANCE);
      const actif = sonActive();
      voix = voix.filter(function (v) {
        const g = gainVoix(v, t);
        if (v.sortie !== null && g <= 0) { v.audio.pause(); v.audio.src = ""; return false; }
        v.audio.volume = Math.min(1, base * g);
        return true;
      });
      // Morceau principal (le dernier lancé) bientôt fini : le suivant commence en fondu croisé
      const principale = voix[voix.length - 1];
      if (principale && principale.sortie === null && modeAmbiance && actif && !principale.audio.paused) {
        const d = principale.audio.duration;
        if (d && isFinite(d) && principale.audio.currentTime >= d - FONDU) {
          sortirVoix(principale, FONDU);
          nouvelleVoix(modeAmbiance === "salon" ? MUSIQUE_SALON : morceauSuivant(), 0, FONDU);
        } else if (modeAmbiance === "site") {
          playlist.position = principale.audio.currentTime;
        }
      }
      if (voix.length === 0) { clearInterval(tic); tic = null; }
    }, 50);
  }

  // ambiance("site") : playlist du site ; ambiance("salon") : attente du salon ; ambiance(false) : plus rien
  function ambiance(mode) {
    mode = mode === "site" || mode === "salon" ? mode : null;
    if (mode === modeAmbiance) return;
    modeAmbiance = mode;
    voix.forEach(function (v) { sortirVoix(v, mode ? FONDU / 2 : FONDU_SORTIE); });
    if (!mode) { afficherMorceau(null); return; }
    if (mode === "salon") nouvelleVoix(MUSIQUE_SALON, 0, FONDU_ENTREE);
    else nouvelleVoix(PLAYLIST[playlist.ordre[playlist.i]], playlist.position || 0, FONDU_ENTREE);
  }

  // Son coupé : l'ambiance se met en pause ; remis : elle reprend (avec une petite montée)
  // (le morceau reprend là où il s'était arrêté ; son titre disparaît pendant la pause)
  function majAmbiance() {
    const actif = sonActive();
    voix.forEach(function (v) {
      if (!actif) v.audio.pause();
      else if (v.audio.paused && v.sortie === null) { v.entree = maintenantS(); v.duree_entree = FONDU_ENTREE; lancer(v); }
    });
    if (actif) demarrerTic();
    const enCours = voix.filter(function (v) { return v.sortie === null; }).pop();
    afficherMorceau(actif && enCours && modeAmbiance ? enCours.morceau : null);
  }

  // Titre et auteur du morceau, à côté du bouton du son
  function afficherMorceau(m) {
    affichages.forEach(function (affichage) {
      if (!m) { affichage.classList.add("d-none"); return; }
      affichage.querySelector(".morceau-titre").textContent = m.titre;
      affichage.querySelector(".morceau-auteur").textContent = m.auteur;
      affichage.title = m.titre + " – " + m.auteur;
      affichage.classList.remove("d-none");
    });
  }

  // Le navigateur a refusé de lancer la musique (aucun clic encore sur le site) : premier geste = musique
  function premierGeste() {
    if (!bloque) return;
    bloque = false;
    majAmbiance();
  }
  // Musique bloquée : la pastille l'indique ("Clique pour la musique") jusqu'au premier geste
  function marquerBloque(oui) {
    affichages.forEach(function (a) {
      a.classList.toggle("musique-bloquee", oui);
      if (oui) a.dataset.invite = T("son.cliquer");
    });
  }

  // (tous les gestes qui comptent pour les navigateurs : appui, relâché, clic, touche du clavier)
  ["pointerdown", "pointerup", "click", "keydown", "touchend"].forEach(function (ev) {
    document.addEventListener(ev, premierGeste, { capture: true, passive: true });
  });

  // On quitte la page : on retient où en est la playlist, pour la reprendre sur la page suivante
  window.addEventListener("pagehide", function () {
    if (modeAmbiance === "site") ecrireSession("playlist", playlist);
  });
  // Retour arrière (page gardée en mémoire par le navigateur) : la musique continue
  window.addEventListener("pageshow", function (e) { if (e.persisted) majAmbiance(); });

  // Pages sans musique du jeu : la playlist du site démarre toute seule. La page du salon choisit elle-même
  // (attente du salon, musiques des manches, playlist à la fin de la partie).
  if (!PAGE_JEU) ambiance("site");

  // ---------- Survol et clic ----------
  // Éléments qui font du bruit : tous les boutons du site, quels qu'ils soient
  // (y compris les grandes cartes Film / Jeu / Anime du choix du mode et les liens du pied de page).
  // Un bouton avec data-son="aucun" garde le son de survol mais pas celui du clic
  // (ex. : le bouton "Commencer" du jeu, qui a son propre son).
  // Tout ce qui se clique : boutons, liens, cases à cocher, listes déroulantes, lignes cliquables (role="button")...
  // (les cases cachées sous un bouton, .btn-check, ne comptent pas : c'est leur étiquette .btn qui sonne)
  const SELECTEUR = "button, .btn, [role='button'], a[href], label[for], summary, select, input[type='submit'], input[type='button'], "
    + "input[type='checkbox']:not(.btn-check), input[type='radio']:not(.btn-check), input[type='range'], .carte-choix";
  // Liens dont le changement de page attend la fin du son du clic (sinon coupé net) ; les autres liens sont
  // déjà pris en charge par la page (fenêtre par-dessus, nouvel onglet...)
  const LIENS_ATTENDUS = ".btn, .nav-link, .navbar-brand, .lien-langue, footer a, .dropdown-item";
  const inactif = (el) => el.disabled || el.getAttribute("aria-disabled") === "true" || el.classList.contains("disabled");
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
      if (!inactif(element)) jouer("survol");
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

  // Un clic sur une étiquette clique aussi sa case : un seul son pour les deux
  let dernierClic = 0;
  document.addEventListener("click", function (e) {
    const element = cibleSonore(e.target);
    if (!element || element.dataset.son === "aucun" || inactif(element)) return;
    if (performance.now() - dernierClic > 80) jouer("clic");
    dernierClic = performance.now();

    const lien = element.closest("a[href]");
    if (lien && !lien.matches(LIENS_ATTENDUS)) return;
    if (!lien || !sonActive() || e.defaultPrevented) return;
    const href = lien.getAttribute("href");
    const nouvelOnglet = lien.target === "_blank" || e.ctrlKey || e.metaKey || e.shiftKey || e.button !== 0;
    if (nouvelOnglet || href.startsWith("#") || href.startsWith("javascript:")) return;

    e.preventDefault();
    // Page simple du site pendant que la musique joue : elle s'ouvre sans recharger (navigation.js), la
    // musique continue
    if (!lien.classList.contains("lien-langue") && typeof QultureNavigation !== "undefined" && QultureNavigation.suivre(lien.href)) return;
    setTimeout(function () {
      window.location.href = lien.href;
    }, DUREE_CLIC);
  });

  // Formulaire envoyé (connexion, créer un salon...) : même chose, on laisse le son du clic se jouer avant
  // de changer de page. Les formulaires gérés par la page elle-même (discussion, réglages...) annulent
  // l'envoi avant (defaultPrevented) : on n'y touche pas.
  document.addEventListener("submit", function (e) {
    const form = e.target;
    if (e.defaultPrevented || !sonActive() || form.dataset.envoye === "1") return;
    e.preventDefault();
    form.dataset.envoye = "1";
    // Le bouton qui a envoyé le formulaire peut porter une valeur (name / value) : on la garde
    const bouton = e.submitter;
    if (bouton && bouton.name) {
      const champ = document.createElement("input");
      champ.type = "hidden";
      champ.name = bouton.name;
      champ.value = bouton.value;
      form.appendChild(champ);
    }
    setTimeout(function () { HTMLFormElement.prototype.submit.call(form); }, DUREE_CLIC);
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
      majMusique();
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
      majMusique();
      majBoutonSon();
    });
    // Quand on lâche le curseur : un petit son pour entendre le nouveau volume
    curseurVolume.addEventListener("change", function () {
      jouer("clic");
    });
  }

  // La playlist du site est-elle en train de jouer ? (navigation.js : changer de page sans la couper)
  function ambianceDuSite() {
    return modeAmbiance === "site" && sonActive() && voix.some(function (v) { return v.sortie === null && !v.audio.paused; });
  }

  // Page d'un salon ouverte sans recharger (navigation.js) : les sons et musiques du jeu se chargent maintenant
  function precharger() {
    Object.keys(audios).concat(Object.keys(pistes)).forEach(function (nom) {
      const a = audios[nom] || pistes[nom];
      if (a.preload !== "auto") { a.preload = "auto"; a.load(); }
    });
  }

  return { jouer: jouer, musique: musique, ambiance: ambiance, ambianceDuSite: ambianceDuSite, precharger: precharger };
})();
