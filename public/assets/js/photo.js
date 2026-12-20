// Page Mon compte : la photo choisie est recadrée en carré et réduite à 256 x 256 dans le navigateur, puis
// envoyée aussitôt (quelques dizaines de Ko au lieu de plusieurs Mo pour une photo de téléphone).
(function () {
    const form = document.getElementById("form-photo");
    const champ = document.getElementById("champ-photo");
    if (!form || !champ || !window.fetch || !window.FormData) return;   // sans tout ça : envoi normal du formulaire
    const aide = document.getElementById("aide-photo");
    const apercu = document.getElementById("apercu-photo");
    const TAILLE = 256;

    function charger(fichier) {
        return new Promise(function (ok, erreur) {
            const lecteur = new FileReader();   // adresse data: (autorisée par la politique de sécurité des images)
            lecteur.onload = function () {
                const image = new Image();
                image.onload = function () { ok(image); };
                image.onerror = erreur;
                image.src = lecteur.result;
            };
            lecteur.onerror = erreur;
            lecteur.readAsDataURL(fichier);
        });
    }

    function encoder(canvas, type, qualite) {
        return new Promise(function (ok) { canvas.toBlob(ok, type, qualite); });
    }

    async function reduire(fichier) {
        const image = await charger(fichier);
        const cote = Math.min(image.naturalWidth, image.naturalHeight);
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = TAILLE;
        const ctx = canvas.getContext("2d");
        ctx.imageSmoothingQuality = "high";
        // Carré pris au centre de la photo
        ctx.drawImage(image, (image.naturalWidth - cote) / 2, (image.naturalHeight - cote) / 2, cote, cote, 0, 0, TAILLE, TAILLE);
        let blob = await encoder(canvas, "image/webp", 0.85);
        if (!blob || blob.type !== "image/webp") blob = await encoder(canvas, "image/jpeg", 0.88);   // Safari ne sait pas faire de WebP
        return { blob: blob, apercu: canvas.toDataURL("image/jpeg", 0.8) };
    }

    champ.addEventListener("change", async function () {
        const fichier = champ.files && champ.files[0];
        if (!fichier) return;
        try {
            const r = await reduire(fichier);
            if (apercu) {
                const img = document.createElement("img");
                img.className = "avatar";
                img.alt = "";
                img.width = img.height = 72;
                img.style.width = img.style.height = "72px";
                img.src = r.apercu;
                apercu.replaceChildren(img);
            }
            if (aide) aide.textContent = aide.dataset.envoi;
            const donnees = new FormData();
            donnees.append("photo", r.blob, r.blob.type === "image/webp" ? "photo.webp" : "photo.jpg");
            const reponse = await fetch(form.action, { method: "POST", body: donnees, credentials: "same-origin" });
            // Dans la fenêtre par-dessus la page (salon...) : la page du compte s'y recharge ; sinon, toute la page
            if (typeof QultureSuperposition !== "undefined" && QultureSuperposition.dedans(form)) QultureSuperposition.ouvrir(reponse.url || "/compte");
            else window.location.href = reponse.url || "/compte";
        } catch (e) {
            // Image que le navigateur ne sait pas lire
            if (aide) aide.textContent = aide.dataset.erreur;
            champ.value = "";
        }
    });
})();
