// Règles d'une partie dans un salon (src/salon/regles.ts), sans Cloudflare : l'état du salon est un simple objet.
import { describe, expect, it } from "vitest";
import { INDEX } from "../src/donnees";
import {
  admettre, ecrire, exclure, lire_partie, nommer_hote, verrouiller, LONGUEUR_MESSAGE, LONGUEUR_RATEE, MESSAGES_GARDES, NB_MANCHES, T_TOTAL, VIES, points, DELAI_DEPART, MAX_JOUEURS, PAUSE_RESULTAT, RETOUR, abandonne, arriver, avancer, changer_reglages, creer_salon,
  lancer, manche_actuelle, mettre_a_jour, nettoyer_pseudo, partir, passer, remplacer_oeuvre, repondre, retour_attente, vue, DEPART_PUBLIC, FIN_PUBLIC,
} from "../src/salon/regles";

const jeton = (n: number) => "jeton-de-test-numero-" + String(n).padStart(4, "0");
// Bonne réponse : le titre principal de l'œuvre, tel que la validation le connaît
const titre = (id: number) => INDEX.noms[id - 1].split("|")[0];

function salon_avec(n: number, t = 0) {
  const etat = creer_salon("ABCD", t);
  for (let i = 1; i <= n; i++) expect(arriver(etat, jeton(i), "Joueur " + i, t).ok).toBe(true);
  return etat;
}

describe("points", () => {
  it("1000 points pendant les 2,5 premières secondes, puis de moins en moins, jamais moins de 1", () => {
    expect(points(0)).toBe(1000);
    expect(points(2.5)).toBe(1000);
    expect(points(16.25)).toBe(501);
    expect(points(30)).toBe(1);
    expect(points(45)).toBe(1);
    for (let t = 0; t < 30; t += 0.5) expect(points(t + 0.5)).toBeLessThanOrEqual(points(t));
  });
});

describe("arrivée des joueurs", () => {
  it("le premier arrivé est l'hôte", () => {
    const etat = salon_avec(3);
    expect(vue(etat, jeton(1)).hote).toBe(vue(etat, jeton(1)).toi);
    expect(vue(etat, jeton(2)).hote).not.toBe(vue(etat, jeton(2)).toi);
  });
  it("pseudos nettoyés, jamais deux fois le même", () => {
    expect(nettoyer_pseudo("  Léa\u0000  la   grande \n")).toBe("Léa la grande");
    expect(nettoyer_pseudo("x".repeat(50))).toHaveLength(20);
    const etat = creer_salon("ABCD", 0);
    arriver(etat, jeton(1), "Léa", 0);
    arriver(etat, jeton(2), "léa", 0);
    expect(etat.joueurs.map((j) => j.pseudo)).toEqual(["Léa", "léa 2"]);
    expect(arriver(etat, jeton(3), "   ", 0)).toEqual({ ok: false, erreur: "pseudo" });
    expect(arriver(etat, "court", "Bob", 0)).toEqual({ ok: false, erreur: "jeton" });
  });
  it(`${MAX_JOUEURS} joueurs au plus`, () => {
    const etat = salon_avec(MAX_JOUEURS);
    expect(arriver(etat, jeton(99), "En trop", 0)).toEqual({ ok: false, erreur: "plein" });
  });
  it("le jeton est secret : les autres ne voient que l'identifiant public", () => {
    const etat = salon_avec(2);
    expect(JSON.stringify(vue(etat, jeton(2)))).not.toContain(jeton(1));
  });
  it("si l'hôte part, le joueur suivant devient hôte", () => {
    const etat = salon_avec(3);
    const id2 = vue(etat, jeton(2)).toi;
    partir(etat, jeton(1), 0);
    expect(etat.hote).toBe(id2);
    expect(vue(etat, jeton(2)).joueurs).toHaveLength(2);   // parti pendant l'attente : n'apparaît plus
  });
  it("montre la photo de profil de chacun (clé valide seulement), mise à jour quand il revient", () => {
    const etat = creer_salon("ABCD", 0);
    arriver(etat, jeton(1), "Léa", 0, "0123456789abcdef01234567");
    arriver(etat, jeton(2), "Bob", 0, "/../pas-une-cle");
    expect(vue(etat, jeton(2)).joueurs.map((j) => j.photo)).toEqual(["0123456789abcdef01234567", null]);
    arriver(etat, jeton(1), "Léa", 0, null);   // photo retirée entre-temps
    expect(vue(etat, jeton(1)).joueurs[0].photo).toBeNull();
  });
});

describe("réglages", () => {
  it("seul l'hôte les change, et seules des valeurs valides sont gardées", () => {
    const etat = salon_avec(2);
    expect(changer_reglages(etat, jeton(2), "type=jeu").ok).toBe(false);
    expect(changer_reglages(etat, jeton(1), "type=anime&niveau=connu&genres[]=999999&pirate=1").ok).toBe(true);
    expect(etat.filtres).toBe("type=anime&niveau=connu&manches=10&duree=30&vies=3");
    // Réglages de partie : seules les valeurs proposées sont gardées
    changer_reglages(etat, jeton(1), "type=anime&manches=5&duree=45&vies=0");
    expect(lire_partie(new URLSearchParams(etat.filtres))).toEqual({ manches: 5, duree: 45, vies: 0 });
    changer_reglages(etat, jeton(1), "type=anime&manches=1000&duree=1&vies=-4");
    expect(lire_partie(new URLSearchParams(etat.filtres))).toEqual({ manches: 10, duree: 30, vies: 3 });
  });

  it("nombre de manches, durée et vies choisis par l'hôte", () => {
    const etat = salon_avec(2, 0);
    changer_reglages(etat, jeton(1), "type=film&manches=5&duree=20&vies=1");
    lancer(etat, jeton(1), 0);
    expect(vue(etat, jeton(1))).toMatchObject({ total: 5, duree: 20, vies: 1, vies_max: 1 });
    let manche = manche_actuelle(etat)!;
    // Fin de manche après 20 s (+ compte à rebours et marge)
    expect(etat.echeance! - manche.debut).toBe(20_000 + 1_000);
    // Une seule vie : une erreur et c'est fini pour ce joueur
    expect(repondre(etat, jeton(2), "zzzz pas ça", 1, manche.debut + 1000)).toMatchObject({ ok: true, verdict: { bonne: false, vies: 0 } });
    expect(repondre(etat, jeton(2), "encore", 1, manche.debut + 1200)).toEqual({ ok: false, erreur: "fini" });
    // Points sur 20 s : à 11,25 s (le milieu entre 2,5 et 20 s), la moitié (1000 - 999 / 2, arrondi)
    const r = repondre(etat, jeton(1), titre(manche.id), 11.25, manche.debut + 11_250);
    expect(r.ok && r.verdict.points).toBe(points(11.25, 20));
    expect(points(11.25, 20)).toBe(501);
    // 5 manches puis la fin
    for (let n = 2; n <= 5; n++) {
      avancer(etat, etat.echeance!);   // résultat
      avancer(etat, etat.echeance!);   // manche suivante
      expect(vue(etat, jeton(1)).numero).toBe(n);
    }
    avancer(etat, etat.echeance!); avancer(etat, etat.echeance!);
    expect(etat.phase).toBe("fin");
  });

  it("vies illimitées : les erreurs ne font jamais perdre", () => {
    const etat = salon_avec(1, 0);
    changer_reglages(etat, jeton(1), "type=film&vies=0");
    lancer(etat, jeton(1), 0);
    const manche = manche_actuelle(etat)!;
    for (let i = 0; i < 10; i++) {
      expect(repondre(etat, jeton(1), "faux " + i, 1, manche.debut + 1000 + i * 300)).toMatchObject({ ok: true, verdict: { bonne: false, vies: null } });
    }
    expect(vue(etat, jeton(1)).joueurs[0].statut).toBe("cherche");
  });
});

describe("partie", () => {
  it("lancer : une manche pour tous, après le compte à rebours", () => {
    const etat = salon_avec(2, 1000);
    expect(lancer(etat, jeton(2), 1000).ok).toBe(false);   // pas l'hôte
    expect(lancer(etat, jeton(1), 1000).ok).toBe(true);
    const v = vue(etat, jeton(2));
    expect(v).toMatchObject({ phase: "manche", numero: 1, debut: 1000 + DELAI_DEPART, vies: VIES, oeuvre: null });
    // On ne peut pas répondre avant que l'image apparaisse
    expect(repondre(etat, jeton(1), "x", 0, 1000).ok).toBe(false);
  });

  it("chacun marque selon sa vitesse ; la manche finit quand tous ont fini", () => {
    const etat = salon_avec(2, 0);
    lancer(etat, jeton(1), 0);
    const manche = manche_actuelle(etat)!;
    const t0 = manche.debut;
    // Joueur 1 : trouve en 2 s -> 1000 points
    const r1 = repondre(etat, jeton(1), titre(manche.id), 2, t0 + 2000);
    expect(r1).toMatchObject({ ok: true, verdict: { bonne: true, points: 1000 } });
    expect(etat.phase).toBe("manche");   // le joueur 2 cherche encore
    expect(vue(etat, jeton(2)).oeuvre).toBeNull();   // la réponse n'est pas révélée aux autres
    // Joueur 2 : trois mauvaises réponses
    for (let i = 1; i <= VIES; i++) {
      const r = repondre(etat, jeton(2), "zzzz qqqq wwww", 5, t0 + 5000);
      expect(r).toMatchObject({ ok: true, verdict: { bonne: false, vies: VIES - i } });
    }
    expect(etat.phase).toBe("resultat");
    const v = vue(etat, jeton(2));
    expect(v.oeuvre).toBe(manche.id);
    expect(v.joueurs.map((j) => [j.statut, j.score])).toEqual([["trouve", 1000], ["perdu", 0]]);
    // Plus de réponse possible
    expect(repondre(etat, jeton(2), titre(manche.id), 6, t0 + 6000).ok).toBe(false);
  });

  it("un temps envoyé trop beau n'est pas cru", () => {
    const etat = salon_avec(1, 0);
    lancer(etat, jeton(1), 0);
    const manche = manche_actuelle(etat)!;
    const r = repondre(etat, jeton(1), titre(manche.id), 0.5, manche.debut + 12_000);
    expect(r).toMatchObject({ ok: true, verdict: { temps: 11 } });
  });

  it("temps écoulé, résultat, manche suivante... jusqu'à la fin", () => {
    const etat = salon_avec(2, 0);
    lancer(etat, jeton(1), 0);
    let t = 0;
    for (let n = 1; n <= NB_MANCHES; n++) {
      expect(vue(etat, jeton(1))).toMatchObject({ phase: "manche", numero: n });
      t = etat.echeance!;
      expect(t - manche_actuelle(etat)!.debut).toBeGreaterThanOrEqual(T_TOTAL * 1000);
      expect(avancer(etat, t)).toBe(true);
      expect(etat.phase).toBe("resultat");
      t += PAUSE_RESULTAT;
      avancer(etat, t);
    }
    const v = vue(etat, jeton(2));
    expect(v.phase).toBe("fin");
    expect(new Set(v.oeuvres).size).toBe(NB_MANCHES);   // jamais deux fois la même œuvre
    expect(avancer(etat, t + 60_000)).toBe(false);
  });

  it("l'hôte peut passer le résultat, puis relancer une partie avec les mêmes joueurs", () => {
    const etat = salon_avec(2, 0);
    lancer(etat, jeton(1), 0);
    const manche = manche_actuelle(etat)!;
    repondre(etat, jeton(1), titre(manche.id), 1, manche.debut + 1000);
    partir(etat, jeton(2), manche.debut + 1500);   // le dernier qui cherchait s'en va...
    expect(etat.phase).toBe("manche");             // ...il a 10 s pour revenir
    avancer(etat, manche.debut + 1500 + RETOUR);   // il n'est pas revenu : fin de manche
    expect(etat.phase).toBe("resultat");
    expect(passer(etat, jeton(1), manche.debut + 2000).ok).toBe(true);
    expect(vue(etat, jeton(1)).numero).toBe(2);
    expect(retour_attente(etat, jeton(1)).ok).toBe(true);
    expect(vue(etat, jeton(1))).toMatchObject({ phase: "attente", numero: 0 });
    expect(etat.joueurs.every((j) => j.score === 0)).toBe(true);
  });

  it("seul : le résultat attend qu'il passe ; si quelqu'un arrive, il repart tout seul", () => {
    const etat = salon_avec(1, 0);
    lancer(etat, jeton(1), 0);
    const manche = manche_actuelle(etat)!;
    repondre(etat, jeton(1), titre(manche.id), 1, manche.debut + 1000);
    expect(etat.phase).toBe("resultat");
    expect(etat.echeance).toBeNull();
    expect(avancer(etat, manche.debut + 60_000)).toBe(false);   // pas de manche suivante automatique
    expect(vue(etat, jeton(1)).numero).toBe(1);
    arriver(etat, jeton(2), "Joueur 2", manche.debut + 61_000);
    expect(etat.echeance).toBe(manche.debut + 61_000 + PAUSE_RESULTAT);
    avancer(etat, manche.debut + 61_000 + PAUSE_RESULTAT);
    expect(vue(etat, jeton(1)).numero).toBe(2);
  });

  it("à plusieurs, personne ne peut passer le résultat (il défile tout seul)", () => {
    const etat = salon_avec(2, 0);
    lancer(etat, jeton(1), 0);
    const manche = manche_actuelle(etat)!;
    repondre(etat, jeton(1), titre(manche.id), 1, manche.debut + 1000);
    repondre(etat, jeton(2), titre(manche.id), 2, manche.debut + 2000);
    expect(etat.phase).toBe("resultat");
    expect(passer(etat, jeton(1), manche.debut + 2500)).toEqual({ ok: false, erreur: "pas_seul" });
    expect(vue(etat, jeton(1)).numero).toBe(1);
  });

  it("les mauvaises réponses de chacun sont montrées à tous pendant la manche", () => {
    const etat = salon_avec(2, 0);
    lancer(etat, jeton(1), 0);
    const manche = manche_actuelle(etat)!;
    repondre(etat, jeton(2), "  Qzx Matrix\n ", 1, manche.debut + 1000);
    repondre(etat, jeton(2), "x".repeat(300), 2, manche.debut + 2000);
    repondre(etat, jeton(1), titre(manche.id), 3, manche.debut + 3000);   // la bonne n'est pas montrée
    const bob = vue(etat, jeton(1)).joueurs.find((j) => j.pseudo === "Joueur 2")!;
    expect(bob.ratees).toEqual(["Qzx Matrix", "x".repeat(LONGUEUR_RATEE)]);
    expect(vue(etat, jeton(2)).joueurs.find((j) => j.pseudo === "Joueur 1")!.ratees).toEqual([]);
    avancer(etat, etat.echeance!);
    retour_attente(etat, jeton(1));
    expect(vue(etat, jeton(1)).joueurs.every((j) => j.ratees.length === 0)).toBe(true);
  });

  it("une page rechargée ne termine pas la manche des autres", () => {
    const etat = salon_avec(2, 0);
    lancer(etat, jeton(1), 0);
    const manche = manche_actuelle(etat)!;
    repondre(etat, jeton(1), titre(manche.id), 1, manche.debut + 1000);
    partir(etat, jeton(2), manche.debut + 2000);
    arriver(etat, jeton(2), "Joueur 2", manche.debut + 3000);
    avancer(etat, manche.debut + 2000 + RETOUR);
    expect(etat.phase).toBe("manche");
  });

  it("un joueur qui revient retrouve son score", () => {
    const etat = salon_avec(2, 0);
    lancer(etat, jeton(1), 0);
    const manche = manche_actuelle(etat)!;
    repondre(etat, jeton(2), titre(manche.id), 1, manche.debut + 1000);
    partir(etat, jeton(2), manche.debut + 2000);
    arriver(etat, jeton(2), "Joueur 2", manche.debut + 3000);
    expect(etat.joueurs.find((j) => j.jeton === jeton(2))!.score).toBe(1000);
  });

  it("aucune œuvre pour ces réglages : la partie ne démarre pas", () => {
    const etat = salon_avec(1, 0);
    changer_reglages(etat, jeton(1), "type=film&annee_min=1800&annee_max=1801");
    expect(lancer(etat, jeton(1), 0)).toEqual({ ok: false, erreur: "aucune_oeuvre" });
    expect(etat.phase).toBe("attente");
  });
});

describe("entretien", () => {
  it("salon vide depuis une heure : effaçable", () => {
    const etat = salon_avec(1, 0);
    partir(etat, jeton(1), 0);
    expect(abandonne(etat, 30 * 60_000)).toBe(false);
    expect(abandonne(etat, 60 * 60_000)).toBe(true);
  });
  it("nouvelles données : retour à la salle d'attente", () => {
    const etat = salon_avec(1, 0);
    lancer(etat, jeton(1), 0);
    etat.version = "ancienne";
    mettre_a_jour(etat);
    expect(etat.phase).toBe("attente");
    expect(etat.manches).toEqual([]);
  });
});

describe("discussion de la salle d'attente", () => {
  it("ajoute les messages (numérotés, nettoyés) et les montre à tout le monde", () => {
    const etat = creer_salon("ABCD", 0);
    arriver(etat, jeton(1), "Léa", 0, "0123456789abcdef01234567");
    arriver(etat, jeton(2), "Bob", 0);
    const r = ecrire(etat, jeton(1), "  Salut\n\ttout   le monde \u202E!  ", 5);
    expect(r).toMatchObject({ ok: true, message: { numero: 1, pseudo: "Léa", photo: "0123456789abcdef01234567", texte: "Salut tout le monde !", quand: 5 } });
    ecrire(etat, jeton(2), "<b>yo</b> 👨‍👩‍👧", 6);
    expect(vue(etat, jeton(2)).chat.map((m) => [m.numero, m.texte])).toEqual([[1, "Salut tout le monde !"], [2, "<b>yo</b> 👨‍👩‍👧"]]);
  });

  it("refuse les messages vides, d'un joueur absent ou qui donnent la réponse ; coupe les messages trop longs", () => {
    const etat = creer_salon("ABCD", 0);
    arriver(etat, jeton(1), "Léa", 0);
    expect(ecrire(etat, jeton(1), "   \u200B ", 0)).toEqual({ ok: false, erreur: "message_vide" });
    expect(ecrire(etat, jeton(9), "coucou", 0)).toEqual({ ok: false, erreur: "jeton" });
    const long = ecrire(etat, jeton(1), "é".repeat(500), 0);
    expect(long.ok && Array.from(long.message.texte).length).toBe(LONGUEUR_MESSAGE);
    expect(lancer(etat, jeton(1), 0).ok).toBe(true);
    // Pendant la manche : on peut écrire, mais pas la bonne réponse
    const manche = manche_actuelle(etat)!;
    expect(ecrire(etat, jeton(1), "trop dur celle-là", 0).ok).toBe(true);
    expect(ecrire(etat, jeton(1), titre(manche.id), 0)).toEqual({ ok: false, erreur: "reponse_chat" });
  });

  it("ne garde que les 50 derniers messages", () => {
    const etat = creer_salon("ABCD", 0);
    arriver(etat, jeton(1), "Léa", 0);
    for (let i = 1; i <= MESSAGES_GARDES + 5; i++) ecrire(etat, jeton(1), "message " + i, i);
    const chat = vue(etat, jeton(1)).chat;
    expect(chat).toHaveLength(MESSAGES_GARDES);
    expect(chat[0].numero).toBe(6);
    expect(chat.at(-1)!.texte).toBe(`message ${MESSAGES_GARDES + 5}`);
  });

  it("un salon créé avant la discussion n'a pas de messages", () => {
    const etat = creer_salon("ABCD", 0);
    delete etat.chat;
    arriver(etat, jeton(1), "Léa", 0);
    expect(vue(etat, jeton(1)).chat).toEqual([]);
    expect(ecrire(etat, jeton(1), "hop", 0)).toMatchObject({ ok: true, message: { numero: 1 } });
  });
});

describe("pouvoirs de l'hôte", () => {
  it("salon verrouillé : l'ami invité par l'hôte peut entrer, pas les autres", () => {
    const etat = salon_avec(2, 0);
    verrouiller(etat, jeton(1), true);
    expect(arriver(etat, jeton(3), "Joueur 3", 100)).toEqual({ ok: false, erreur: "verrouille" });
    expect(admettre(etat, jeton(2), jeton(3)).ok).toBe(false);   // seul l'hôte ouvre la porte
    expect(admettre(etat, jeton(1), jeton(3)).ok).toBe(true);
    expect(arriver(etat, jeton(3), "Joueur 3", 200).ok).toBe(true);
    expect(arriver(etat, jeton(4), "Joueur 4", 300)).toEqual({ ok: false, erreur: "verrouille" });
  });
  it("exclure : le joueur part et ne peut plus revenir ; seul l'hôte peut exclure, pas lui-même", () => {
    const etat = salon_avec(3, 0);
    const bob = vue(etat, jeton(2)).toi!;
    expect(exclure(etat, jeton(2), vue(etat, jeton(3)).toi!, 0)).toEqual({ ok: false, erreur: "pas_hote" });
    expect(exclure(etat, jeton(1), vue(etat, jeton(1)).toi!, 0)).toEqual({ ok: false, erreur: "joueur" });
    expect(exclure(etat, jeton(1), bob, 0)).toEqual({ ok: true, jeton: jeton(2) });
    expect(vue(etat, jeton(1)).joueurs).toHaveLength(2);
    expect(arriver(etat, jeton(2), "Bob", 1)).toEqual({ ok: false, erreur: "exclu" });
  });

  it("pendant une partie, l'hôte ne peut ni exclure ni donner son rôle", () => {
    const etat = salon_avec(2, 0);
    lancer(etat, jeton(1), 0);
    const bob = vue(etat, jeton(2)).toi!;
    expect(exclure(etat, jeton(1), bob, 1)).toEqual({ ok: false, erreur: "phase" });
    expect(nommer_hote(etat, jeton(1), bob)).toEqual({ ok: false, erreur: "phase" });
  });

  it("donner le rôle d'hôte", () => {
    const etat = salon_avec(2, 0);
    const bob = vue(etat, jeton(2)).toi!;
    expect(nommer_hote(etat, jeton(2), bob).ok).toBe(false);
    expect(nommer_hote(etat, jeton(1), bob).ok).toBe(true);
    expect(vue(etat, jeton(1)).hote).toBe(bob);
    expect(changer_reglages(etat, jeton(1), "type=film").ok).toBe(false);   // Léa n'est plus l'hôte
    expect(changer_reglages(etat, jeton(2), "type=film").ok).toBe(true);
  });

  it("verrouiller : personne de nouveau, mais ceux qui étaient là peuvent revenir", () => {
    const etat = salon_avec(2, 0);
    expect(verrouiller(etat, jeton(2), true).ok).toBe(false);
    expect(verrouiller(etat, jeton(1), true).ok).toBe(true);
    expect(vue(etat, jeton(1)).verrouille).toBe(true);
    expect(arriver(etat, jeton(3), "Zoé", 0)).toEqual({ ok: false, erreur: "verrouille" });
    partir(etat, jeton(2), 1);                       // Bob recharge la page...
    expect(arriver(etat, jeton(2), "Bob", 2).ok).toBe(true);   // ...et revient
    verrouiller(etat, jeton(1), false);
    expect(arriver(etat, jeton(3), "Zoé", 3).ok).toBe(true);
  });
});

describe("image en panne", () => {
  it("pendant le compte à rebours, l'œuvre est remplacée et la manche repart ; jamais une fois commencée", () => {
    const etat = salon_avec(1);
    expect(lancer(etat, jeton(1), 0).ok).toBe(true);
    const avant = manche_actuelle(etat)!.id;
    expect(remplacer_oeuvre(etat, [avant], 1000)).toBe(true);
    const apres = manche_actuelle(etat)!;
    expect(apres.id).not.toBe(avant);
    expect(apres.debut).toBe(1000 + DELAI_DEPART);
    expect(etat.manches).toHaveLength(1);
    // Manche commencée : on n'y touche plus
    expect(remplacer_oeuvre(etat, [apres.id], apres.debut + 10)).toBe(false);
    expect(manche_actuelle(etat)!.id).toBe(apres.id);
  });
});

describe("salon public (joueurs au hasard)", () => {
  const publique = (n: number, t = 0) => {
    const etat = creer_salon("PUBL", t, true);
    for (let i = 1; i <= n; i++) expect(arriver(etat, jeton(i), "Joueur " + i, t).ok).toBe(true);
    return etat;
  };
  it("salon public resté à un seul joueur : le résultat défile quand même tout seul (pas d'hôte pour passer)", () => {
    const etat = publique(2);
    avancer(etat, DEPART_PUBLIC);
    const manche = manche_actuelle(etat)!;
    partir(etat, jeton(2), manche.debut + 500);
    repondre(etat, jeton(1), titre(manche.id), 1, manche.debut + 1000);
    avancer(etat, manche.debut + 500 + RETOUR);
    expect(etat.phase).toBe("resultat");
    expect(etat.echeance).not.toBeNull();
  });

  it("pas d'hôte, et personne ne peut lancer ni changer les réglages", () => {
    const etat = publique(2);
    expect(etat.hote).toBeNull();
    expect(lancer(etat, jeton(1), 0).ok).toBe(false);
    expect(changer_reglages(etat, jeton(1), "type=film").ok).toBe(false);
    expect(vue(etat, jeton(1)).publique).toBe(true);
  });
  it("départ automatique 20 s après l'arrivée du 2e joueur, annulé s'il repart", () => {
    const etat = publique(1);
    expect(etat.echeance).toBeNull();
    arriver(etat, jeton(2), "Joueur 2", 1000);
    expect(etat.echeance).toBe(1000 + DEPART_PUBLIC);
    partir(etat, jeton(2), 2000);
    expect(etat.echeance).toBeNull();
    arriver(etat, jeton(3), "Joueur 3", 3000);
    expect(avancer(etat, 3000 + DEPART_PUBLIC)).toBe(true);
    expect(etat.phase).toBe("manche");
    expect(new URLSearchParams(etat.filtres).get("type")).toBeTruthy();
  });
  it("arrivé pendant une manche : il la regarde, puis joue la suivante", () => {
    const etat = publique(2);
    avancer(etat, DEPART_PUBLIC);
    const debut = manche_actuelle(etat)!.debut;
    expect(arriver(etat, jeton(3), "Joueur 3", debut + 1000).ok).toBe(true);
    expect(vue(etat, jeton(3)).spectateur).toBe(true);
    const r = repondre(etat, jeton(3), titre(manche_actuelle(etat)!.id), 2, debut + 2000);
    expect(r.ok).toBe(false);
    // Les deux autres trouvent : la manche finit sans l'attendre
    repondre(etat, jeton(1), titre(manche_actuelle(etat)!.id), 3, debut + 3000);
    repondre(etat, jeton(2), titre(manche_actuelle(etat)!.id), 3, debut + 3000);
    expect(etat.phase).toBe("resultat");
    avancer(etat, debut + 3000 + PAUSE_RESULTAT);
    expect(vue(etat, jeton(3)).spectateur).toBe(false);
  });
  it("après la fin : retour dans la salle d'attente, puis une nouvelle partie", () => {
    const etat = publique(2);
    avancer(etat, DEPART_PUBLIC);
    let t = DEPART_PUBLIC;
    while (etat.phase !== "fin") { t = Math.max(t, etat.echeance!); avancer(etat, t); }
    expect(etat.echeance).toBe(t + FIN_PUBLIC);
    avancer(etat, t + FIN_PUBLIC);
    expect(etat.phase).toBe("attente");
    expect(etat.echeance).toBe(t + FIN_PUBLIC + DEPART_PUBLIC);
  });
});

describe("salon privé : arriver pendant une partie", () => {
  it("il regarde la manche en cours, et joue dès la suivante", () => {
    const etat = salon_avec(2);
    lancer(etat, jeton(1), 0);
    const debut = manche_actuelle(etat)!.debut;
    expect(arriver(etat, jeton(3), "Joueur 3", debut).ok).toBe(true);
    expect(vue(etat, jeton(3)).spectateur).toBe(true);
    expect(vue(etat, jeton(3)).attend_fin).toBe(false);
    expect(repondre(etat, jeton(3), titre(manche_actuelle(etat)!.id), 1, debut + 1000).ok).toBe(false);
    // Fin de la manche (les deux autres trouvent), puis manche suivante : il joue
    for (const n of [1, 2]) repondre(etat, jeton(n), titre(manche_actuelle(etat)!.id), 1, debut + 1000);
    expect(etat.phase).toBe("resultat");
    avancer(etat, etat.echeance!);
    expect(etat.phase).toBe("manche");
    const suite = manche_actuelle(etat)!;
    expect(vue(etat, jeton(3)).spectateur).toBe(false);
    expect(repondre(etat, jeton(3), titre(suite.id), 1, suite.debut + 1000).ok).toBe(true);
  });
  it("arrivé pendant la réponse d'une manche : il joue la suivante", () => {
    const etat = salon_avec(2);
    lancer(etat, jeton(1), 0);
    const debut = manche_actuelle(etat)!.debut;
    for (const n of [1, 2]) repondre(etat, jeton(n), titre(manche_actuelle(etat)!.id), 1, debut + 1000);
    expect(etat.phase).toBe("resultat");
    arriver(etat, jeton(3), "Joueur 3", debut + 2000);
    avancer(etat, etat.echeance!);
    expect(vue(etat, jeton(3)).spectateur).toBe(false);
  });
});
