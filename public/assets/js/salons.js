// Page /salon : créer ou rejoindre un salon multijoueur. Le pseudo est gardé dans le navigateur (localStorage)
// pour ne pas le redemander ; salon.js le lit en arrivant dans le salon.
(function () {
    const CLE_PSEUDO = "qulture_pseudo";
    let pseudo = "";
    try { pseudo = localStorage.getItem(CLE_PSEUDO) || ""; } catch (e) {}

    document.querySelectorAll(".champ-pseudo").forEach(function (champ) {
        champ.value = pseudo;
        champ.form.addEventListener("submit", function () {
            try { localStorage.setItem(CLE_PSEUDO, champ.value.trim()); } catch (e) {}
        });
    });

    // Code en majuscules pendant la saisie ("abcd" -> "ABCD")
    const code = document.getElementById("code-salon");
    if (code) {
        code.addEventListener("input", function () {
            code.value = code.value.toUpperCase().replace(/[^A-Z]/g, "");
        });
    }
})();
