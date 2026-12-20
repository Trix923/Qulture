// Pseudo disponible ? Pendant la saisie (inscription, choix du pseudo, Mon compte), le serveur dit si le pseudo
// est libre, déjà pris ou non valide (/pseudo-libre?p=...), et c'est affiché sous le champ. Le pseudo du
// joueur connecté compte comme libre (il peut le garder ou changer ses majuscules).
(function () {
    document.querySelectorAll("input#pseudo").forEach(function (champ) {
        const zone = champ.parentElement.querySelector(".etat-pseudo");
        if (!zone || !window.fetch) return;
        const initial = champ.value.trim();
        let minuteur = null, numero = 0;
        function afficher(etat) {
            zone.classList.remove("libre", "pris", "invalide");
            if (!etat) { zone.textContent = ""; return; }
            zone.classList.add(etat);
            zone.textContent = (etat === "libre" ? "✓ " : "✗ ") + zone.dataset[etat];
        }
        champ.addEventListener("input", function () {
            clearTimeout(minuteur);
            const p = champ.value.trim();
            if (p === "" || p === initial) { afficher(null); return; }
            minuteur = setTimeout(function () {
                const n = ++numero;
                fetch("/pseudo-libre?p=" + encodeURIComponent(p), { credentials: "same-origin" })
                    .then(function (r) { return r.json(); })
                    .then(function (d) { if (n === numero && d.etat !== "inconnu") afficher(d.etat); })
                    .catch(function () {});
            }, 300);
        });
    });
})();
