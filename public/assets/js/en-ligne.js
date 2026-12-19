// Nombre de personnes sur le site, dans le menu : le navigateur se signale toutes les 45 s (avec un identifiant
// au hasard, gardé dans le navigateur pour qu'un même navigateur avec plusieurs onglets ne compte qu'une fois)
// et affiche le nombre que renvoie le serveur (src/presence.ts).
(function () {
    const zone = document.getElementById("en-ligne");
    const texte = document.getElementById("en-ligne-texte");
    if (!zone || !texte || !window.fetch) return;

    function identifiant() {
        const nouveau = Array.from(crypto.getRandomValues(new Uint8Array(12)), function (o) {
            return o.toString(36).padStart(2, "0");
        }).join("").slice(0, 24);
        try {
            let id = localStorage.getItem("visiteur");
            if (!id || !/^[a-z0-9]{16,40}$/.test(id)) {
                id = nouveau;
                localStorage.setItem("visiteur", id);
            }
            return id;
        } catch (e) {
            return nouveau;   // stockage refusé : un identifiant pour cette page seulement
        }
    }
    const id = identifiant();

    function signaler() {
        fetch("/en-ligne?id=" + id, { method: "POST", credentials: "same-origin" })
            .then(function (r) { return r.ok ? r.json() : null; })
            .then(function (d) {
                if (!d || typeof d.n !== "number") return;
                texte.textContent = (d.n > 1 ? zone.dataset.plusieurs : zone.dataset.un).replace("{n}", d.n);
                zone.classList.remove("d-none");
            })
            .catch(function () { /* hors ligne : on réessaiera */ });
    }
    signaler();
    setInterval(signaler, 45000);
    // De retour sur l'onglet : le nombre est remis à jour tout de suite
    document.addEventListener("visibilitychange", function () { if (!document.hidden) signaler(); });
})();
