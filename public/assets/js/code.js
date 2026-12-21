// Boutons "Renvoyer le code" et "Renvoyer un lien" (mot de passe oublié) : grisés pendant 15 secondes après l'arrivée sur la page (le temps que l'e-mail
// arrive), avec le décompte dans le bouton, puis cliquable
(function () {
    document.querySelectorAll(".bouton-renvoyer[data-attente]").forEach(function (bouton) {
        let reste = Number(bouton.dataset.attente) || 15;
        bouton.disabled = true;
        function maj() {
            if (!bouton.isConnected) { clearInterval(minuteur); return; }
            if (reste <= 0) {
                clearInterval(minuteur);
                bouton.disabled = false;
                bouton.textContent = bouton.dataset.texte;
                return;
            }
            bouton.textContent = bouton.dataset.decompte.replace("{n}", reste);
            reste--;
        }
        const minuteur = setInterval(maj, 1000);
        maj();
    });
})();
