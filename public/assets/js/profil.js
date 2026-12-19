// Profil : le bouton "Afficher 10 parties de plus" ajoute au tableau les 10 parties suivantes
// (plus anciennes), données par le serveur (/profil/parties?depuis=N). Il disparaît quand tout est affiché.
(function () {
    const bouton = document.getElementById("plus-parties");
    const corps = document.getElementById("lignes-parties");
    if (!bouton || !corps || !window.fetch) return;

    bouton.addEventListener("click", function () {
        const depuis = Number(bouton.dataset.depuis);
        bouton.disabled = true;
        fetch("/profil/parties?depuis=" + depuis, { credentials: "same-origin" })
            .then(function (r) { return r.ok ? r.json() : Promise.reject(); })
            .then(function (d) {
                corps.insertAdjacentHTML("beforeend", d.lignes);   // HTML fait par le serveur (dates, nombres)
                const suivant = depuis + d.n;
                bouton.dataset.depuis = String(suivant);
                if (d.n === 0 || suivant >= Number(bouton.dataset.total)) bouton.remove();
            })
            .catch(function () { /* réseau : on pourra recliquer */ })
            .finally(function () { bouton.disabled = false; });
    });
})();
