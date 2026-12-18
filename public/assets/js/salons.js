// Page /salon : créer ou rejoindre un salon multijoueur (le joueur joue avec le pseudo de son compte).
(function () {
    // Code en majuscules pendant la saisie ("abcd" -> "ABCD")
    const code = document.getElementById("code-salon");
    if (code) {
        code.addEventListener("input", function () {
            code.value = code.value.toUpperCase().replace(/[^A-Z]/g, "");
        });
    }
})();
