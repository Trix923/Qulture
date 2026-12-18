// Stats locales du joueur, gardées dans le navigateur (localStorage), sans compte.
//
// À utiliser dans la page Jouer :
//   QultureStats.enregistrerManche("jeu", true, 4.2, 80);
//        -> catégorie ("film", "serie", "jeu" ou "anime"), trouvé ?, temps en secondes, points gagnés
//   QultureStats.nouvellePartie();
//        -> à appeler au début d'une partie (oublie une partie précédente abandonnée)
//   QultureStats.finirPartie(5230);
//        -> à appeler à la fin d'une partie, avec le score calculé par le serveur
//           (met à jour le meilleur score et l'historique)
//
// Utilisé aussi par la page Profil pour afficher les stats.

const QultureStats = (function () {
  const CLE = "qulture_stats";

  function statsVides() {
    return {
      parties: 0,          // parties terminées
      manches: 0,          // images jouées
      trouvees: 0,         // images trouvées
      points: 0,           // total des points
      meilleurScore: 0,    // meilleur score sur une partie
      tempsTrouve: 0,      // somme des temps (en s) des images trouvées
      categories: {
        film:  { manches: 0, trouvees: 0 },
        serie: { manches: 0, trouvees: 0 },
        jeu:   { manches: 0, trouvees: 0 },
        anime: { manches: 0, trouvees: 0 }
      },
      historique: [],      // 10 dernières parties
      partieEnCours: null
    };
  }

  // Une ancienne version ajoutait le score d'une partie abandonnée à la partie suivante, ce qui pouvait
  // donner plus de 10 000 points : on enlève ces parties impossibles de l'historique et du record.
  const SCORE_MAX = 10000;
  function reparer(stats) {
    stats.historique = stats.historique.filter(function (p) { return p.score <= SCORE_MAX; });
    if (stats.meilleurScore > SCORE_MAX) {
      stats.meilleurScore = Math.max(0, ...stats.historique.map(function (p) { return p.score; }));
    }
    return stats;
  }

  function lire() {
    try {
      const texte = localStorage.getItem(CLE);
      if (texte) {
        const stats = Object.assign(statsVides(), JSON.parse(texte));
        // Catégories ajoutées depuis (séries) : on garde les anciennes et on ajoute les nouvelles à zéro
        stats.categories = Object.assign(statsVides().categories, stats.categories);
        return reparer(stats);
      }
    } catch (e) {
      // stockage bloqué ou données abîmées : on repart de zéro
    }
    return statsVides();
  }

  function sauver(stats) {
    try {
      localStorage.setItem(CLE, JSON.stringify(stats));
    } catch (e) {
      // stockage bloqué (navigation privée stricte...) : les stats ne sont pas gardées
    }
  }

  function nouvellePartie() {
    const stats = lire();
    stats.partieEnCours = { manches: 0, trouvees: 0, score: 0 };
    sauver(stats);
  }

  function enregistrerManche(categorie, trouve, temps, points) {
    const stats = lire();
    if (stats.partieEnCours === null) {
      stats.partieEnCours = { manches: 0, trouvees: 0, score: 0 };
    }

    stats.manches++;
    stats.partieEnCours.manches++;
    if (stats.categories[categorie]) {
      stats.categories[categorie].manches++;
    }

    if (trouve) {
      stats.trouvees++;
      stats.tempsTrouve += temps;
      stats.points += points;
      stats.partieEnCours.trouvees++;
      stats.partieEnCours.score += points;
      if (stats.categories[categorie]) {
        stats.categories[categorie].trouvees++;
      }
    }

    sauver(stats);
  }

  function finirPartie(scoreServeur) {
    const stats = lire();
    const partie = stats.partieEnCours;
    if (partie === null) {
      return;
    }
    // Le score qui compte est celui calculé par le serveur : il ne peut pas dépasser 10 × 1000
    if (Number.isFinite(scoreServeur)) {
      partie.score = scoreServeur;
    }

    stats.parties++;
    if (partie.score > stats.meilleurScore) {
      stats.meilleurScore = partie.score;
    }
    stats.historique.unshift({
      date: new Date().toISOString(),
      score: partie.score,
      trouvees: partie.trouvees,
      manches: partie.manches
    });
    stats.historique = stats.historique.slice(0, 10);
    stats.partieEnCours = null;

    sauver(stats);
  }

  function effacer() {
    try {
      localStorage.removeItem(CLE);
    } catch (e) {}
  }

  return { lire: lire, nouvellePartie: nouvellePartie, enregistrerManche: enregistrerManche,
           finirPartie: finirPartie, effacer: effacer };
})();
