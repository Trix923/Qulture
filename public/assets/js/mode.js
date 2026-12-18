// Réglages d'une partie (page Mode, et salle d'attente du multijoueur) : n'affiche que les réglages de la
// catégorie choisie (films et séries, jeux ou animés). Les réglages cachés sont aussi DÉSACTIVÉS : un champ
// désactivé n'est pas envoyé avec le formulaire, donc la partie ne reçoit que les genres et années du bon type.
// QultureMode.maj(formulaire) refait l'affichage (après que salon.js a changé les choix).

const QultureMode = (function () {
    function majReglages(form) {
        const choisi = form.querySelector("input[name=type]:checked");
        if (!choisi) return;
        form.querySelectorAll("[data-pour]").forEach(function (bloc) {
            const visible = bloc.dataset.pour === choisi.value;
            bloc.classList.toggle("d-none", !visible);
            bloc.querySelectorAll("input").forEach(function (champ) {
                champ.disabled = !visible;
            });
        });
    }

    // Description du niveau de popularité choisi (descriptions de tous les niveaux données par le serveur)
    function majDescription(form) {
        const zone = form.querySelector(".niveau-description");
        const niveau = form.querySelector("input[name=niveau]:checked");
        if (zone && niveau) zone.textContent = JSON.parse(zone.dataset.descriptions)[niveau.value];
    }

    function maj(form) {
        majReglages(form);
        majDescription(form);
    }

    document.querySelectorAll(".form-reglages").forEach(function (form) {
        form.querySelectorAll("input[name=type], input[name=niveau]").forEach(function (bouton) {
            bouton.addEventListener("change", function () { maj(form); });
        });
        maj(form);
    });

    return { maj: maj };
})();
