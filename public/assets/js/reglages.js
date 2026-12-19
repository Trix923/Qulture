// Réglages d'une partie, dans la salle d'attente d'un salon : n'affiche que les réglages de la
// catégorie choisie (films et séries, jeux ou animés). Les réglages cachés sont aussi DÉSACTIVÉS : un champ
// désactivé n'est pas envoyé avec le formulaire, donc la partie ne reçoit que les genres et années du bon type.
// QultureReglages.maj(formulaire) refait l'affichage (après que salon.js a changé les choix).

const QultureReglages = (function () {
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

    // Boutons "Tous" (genres, consoles) : enfoncés quand aucune case de leur groupe n'est cochée
    function majTous(form) {
        form.querySelectorAll(".bouton-tous").forEach(function (bouton) {
            const aucun = !bouton.closest(".groupe-tous").querySelector("input:checked");
            bouton.classList.toggle("active", aucun);
            bouton.setAttribute("aria-pressed", aucun ? "true" : "false");
        });
    }

    // Films et séries : le bouton "Tout" de la popularité dit combien d'œuvres il y a (films seuls, séries seules...)
    function majTailles(form) {
        const sorte = form.querySelector("input[name=sorte]:checked");
        form.querySelectorAll("[data-tailles]").forEach(function (zone) {
            const n = JSON.parse(zone.dataset.tailles)[sorte ? sorte.value : "tous"];
            if (n !== undefined) zone.textContent = zone.dataset.modele.replace("{n}", n);
        });
    }

    function maj(form) {
        majReglages(form);
        majTous(form);
        majTailles(form);
    }

    document.querySelectorAll(".form-reglages").forEach(function (form) {
        form.addEventListener("change", function () { maj(form); });
        // "Tous" : décoche toutes les cases du groupe (le formulaire est prévenu, pour envoyer les réglages)
        form.querySelectorAll(".bouton-tous").forEach(function (bouton) {
            bouton.addEventListener("click", function () {
                bouton.closest(".groupe-tous").querySelectorAll("input:checked").forEach(function (c) { c.checked = false; });
                bouton.dispatchEvent(new Event("change", { bubbles: true }));
            });
        });
        maj(form);
    });

    return { maj: maj };
})();
