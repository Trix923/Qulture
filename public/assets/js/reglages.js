// Réglages d'une partie, dans la salle d'attente d'un salon : n'affiche que les réglages de la
// catégorie choisie (films et séries, jeux ou animés). Les réglages cachés sont aussi DÉSACTIVÉS : un champ
// désactivé n'est pas envoyé avec le formulaire, donc la partie ne reçoit que les genres et années du bon type.
// QultureReglages.maj(formulaire) refait l'affichage (après que salon.js a changé les choix).

const QultureReglages = (function () {
    function majReglages(form) {
        const choisi = form.querySelector("input[name=type]:checked");
        if (!choisi) return;
        // data-pour : la ou les catégories (séparées par des espaces) pour lesquelles le bloc est montré.
        // Les blocs sont parcourus dans l'ordre de la page : un bloc dans un autre a le dernier mot.
        form.querySelectorAll("[data-pour]").forEach(function (bloc) {
            const visible = bloc.dataset.pour.split(" ").indexOf(choisi.value) !== -1;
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

    // Niveau de popularité choisi caché pour cette catégorie (ex. "Variées" pour les drapeaux) : le premier
    function majNiveau(form) {
        if (form.querySelector("input[name=niveau]:checked:enabled")) return;
        const premier = form.querySelector("input[name=niveau]:enabled");
        if (premier) premier.checked = true;
    }

    function maj(form) {
        majReglages(form);
        majNiveau(form);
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
        // Tri des cartes des catégories : les plus jouées, ou les dernières ajoutées au site (choix retenu)
        const grille = form.querySelector(".grille-categories");
        const boutons_tri = form.querySelectorAll("[data-tri]");
        function trier(tri) {
            if (!grille) return;
            const cle = tri === "recente" ? "rangRecente" : "rangPopulaire";
            Array.from(grille.children)
                .sort(function (a, b) { return Number(a.dataset[cle]) - Number(b.dataset[cle]); })
                .forEach(function (carte) { grille.appendChild(carte); });
            boutons_tri.forEach(function (b) {
                const actif = b.dataset.tri === tri;
                b.classList.toggle("active", actif);
                if (actif) b.setAttribute("aria-current", "true"); else b.removeAttribute("aria-current");
            });
            // Le bouton du filtre affiche le tri choisi
            const actuel = form.querySelector(".tri-actuel");
            const choisi = form.querySelector("[data-tri='" + tri + "']");
            if (actuel && choisi) actuel.textContent = choisi.textContent;
            try { localStorage.setItem("tri-categories", tri); } catch (e) {}
        }
        boutons_tri.forEach(function (b) {
            b.addEventListener("click", function () { trier(b.dataset.tri); });
        });
        let tri_retenu = null;
        try { tri_retenu = localStorage.getItem("tri-categories"); } catch (e) {}
        if (tri_retenu === "recente") trier("recente");
        maj(form);
    });

    return { maj: maj };
})();
