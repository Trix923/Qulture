// Page "Mentions légales et confidentialité" (/legal) : qui édite et héberge le site, quelles données
// sont gardées, pourquoi, combien de temps, et comment les supprimer (RGPD). Lien dans le pied de page ;
// à accepter en créant un compte (pages/comptes.ts).
// Le texte est écrit ici directement (en français et en anglais) : il est long et ne sert qu'à cette page.

import type { Langue } from "../types";

const DEPOT = "https://github.com/Trix923/Qulture";

interface Section {
  titre: string;
  contenu: string;   // HTML (texte écrit ici, pas de données des joueurs)
}

const FR: { titre: string; maj: string; sections: Section[] } = {
  titre: "Mentions légales et confidentialité",
  maj: "Dernière mise à jour : 21 décembre 2026",
  sections: [
    {
      titre: "Qui édite le site",
      contenu: `<p>Qulture est un site personnel et non commercial, édité par <strong>Trix923</strong>.</p>
        <p>Pour toute question ou demande (données personnelles, contenu, problème), ouvre une « issue » sur le
        <a href="${DEPOT}/issues" target="_blank" rel="noopener">dépôt GitHub du projet</a>.</p>`,
    },
    {
      titre: "Qui héberge le site",
      contenu: `<p>Cloudflare, Inc., 101 Townsend St, San Francisco, CA 94107, États-Unis
        (<a href="https://www.cloudflare.com" target="_blank" rel="noopener">cloudflare.com</a>).
        Le site et ses données sont gérés par Cloudflare Workers.</p>`,
    },
    {
      titre: "Les données gardées",
      contenu: `<ul>
          <li><strong>Ton compte</strong> : ton pseudo ; ton adresse e-mail et ton mot de passe si tu t'inscris avec
          eux (le mot de passe n'est jamais gardé en clair, seulement une empreinte chiffrée) ; l'identifiant de ton
          compte Google, Discord, Twitch ou X si tu te connectes avec, et l'adresse de sa photo ; ta photo de profil si tu
          en ajoutes une.</li>
          <li><strong>Tes statistiques</strong> : les manches et les parties que tu joues (images trouvées, temps,
          points, scores), et pour tes 200 dernières parties leurs œuvres, dans l'ordre, avec ton temps sur chacune
          (historique du profil).</li>
          <li><strong>Les salons</strong> : les pseudos et photos des joueurs, les réponses et les messages de la
          discussion, le temps que le salon existe (il est effacé une heure après le départ du dernier joueur).</li>
          <li><strong>Tes amis</strong> : tes demandes d'ami et tes amis, les messages échangés avec chacun (les 300
          derniers par discussion) et tes invitations dans un salon. Seuls toi et l'ami concerné voient une discussion ;
          tes amis voient si tu es en ligne ou dans un salon (et lequel). Retirer un ami efface votre discussion.</li>
          <li><strong>Ta connexion</strong> : un cookie « session » qui te garde connecté (30 jours après ta dernière
          visite), et des cookies temporaires (15 minutes) pendant une connexion avec Google, Discord, Twitch ou X.
          Ce sont des cookies nécessaires au fonctionnement du site : ils ne demandent pas de consentement.</li>
          <li><strong>Tes préférences</strong> : la langue dans un cookie « langue » (1 an), le thème, le son et le volume
          dans ton navigateur.</li>
          <li><strong>Protection contre les robots</strong> : quand tu crées un compte, une empreinte de ton adresse IP
          (pas l'adresse elle-même) sert à limiter le nombre de comptes créés par heure ; elle est effacée au bout
          d'un jour.</li>
          <li><strong>Le compteur « en ligne »</strong> : un identifiant au hasard, gardé dans ton navigateur et sans
          lien avec ton compte, envoyé toutes les 5 secondes (20 en arrière-plan) pour compter les personnes sur le site ; le serveur
          l'oublie 15 secondes après ton départ (90 secondes si l'onglet était en arrière-plan). Si tu es connecté, ton
          pseudo et ta photo apparaissent pendant ce temps dans la liste « en ligne », que seuls les joueurs connectés
          peuvent voir. Le même envoi dit depuis combien de temps tu n'as pas touché au site (souris, clavier, écran) :
          les autres joueurs te voient « absent » au bout de 15 minutes ; rien d'autre n'est enregistré.</li>
          <li><strong>Ton profil public</strong> : ton pseudo, ta photo, ta date d'inscription, tes statistiques et tes
          dernières parties sont visibles par les autres joueurs (page de profil ouverte depuis un salon, la discussion
          ou la liste « en ligne »). Ton adresse e-mail ne l'est jamais.</li>
          <li><strong>Les e-mails</strong> : bienvenue, codes de confirmation (valables 15 minutes, seule leur empreinte
          est gardée), lien « mot de passe oublié » (1 heure) et avis quand ton compte change. Ils sont envoyés par
          <a href="https://www.brevo.com" target="_blank" rel="noopener">Brevo</a> (Sendinblue SAS, France), qui reçoit
          pour cela ton adresse e-mail et ton pseudo.</li>
        </ul>
        <p>Il n'y a <strong>ni publicité, ni traceur, ni mesure d'audience</strong>. Aucune donnée n'est vendue ; seule
        ton adresse e-mail est transmise à Brevo, uniquement pour t'envoyer les e-mails du site.</p>`,
    },
    {
      titre: "Pourquoi",
      contenu: `<p>Seulement pour faire fonctionner le jeu : te connecter, jouer en salon, afficher ton profil et tes
        statistiques. C'est le service que tu demandes en créant un compte (base légale : l'exécution de ce
        service).</p>`,
    },
    {
      titre: "Combien de temps",
      contenu: `<p>Tant que ton compte existe. Tu peux à tout moment :</p>
        <ul>
          <li>changer ton pseudo, ta photo ou ton mot de passe (page <a href="/compte">Mon compte</a>) ;</li>
          <li><strong>supprimer ton compte</strong> (page <a href="/compte">Mon compte</a>) : tout est effacé
          aussitôt (compte, photo, statistiques, amis et discussions, connexions).</li>
        </ul>`,
    },
    {
      titre: "Tes droits",
      contenu: `<p>Tu as le droit d'accéder à tes données, de les corriger, de les faire effacer, de les récupérer et de
        t'opposer à leur utilisation. La plupart se font directement sur le site (voir ci-dessus) ; pour le reste,
        demande-le sur le <a href="${DEPOT}/issues" target="_blank" rel="noopener">dépôt GitHub</a>.
        Tu peux aussi adresser une réclamation à la <a href="https://www.cnil.fr" target="_blank" rel="noopener">CNIL</a>.</p>
        <p>Si tu as moins de 15 ans, demande l'accord d'un parent avant de créer un compte.</p>`,
    },
    {
      titre: "Images et informations des œuvres",
      contenu: `<p>Les affiches, jaquettes, logos et informations des œuvres viennent de TMDB, MyAnimeList, IGDB, Wikipédia, Wikidata, Rolling Stone et Goodreads
        (voir les crédits en bas de page) et appartiennent à leurs ayants droit ; elles servent ici seulement
        d'illustration, sans but commercial. Les images sont relayées par le site : ces services ne voient pas ton adresse IP.</p>`,
    },
    {
      titre: "Bonne conduite",
      contenu: `<p>Choisis un pseudo et écris des messages respectueux. L'hôte d'un salon peut exclure un joueur ; un
        compte au pseudo ou aux messages offensants peut être supprimé.</p>`,
    },
  ],
};

const EN: typeof FR = {
  titre: "Legal notice and privacy",
  maj: "Last updated: December 21, 2026",
  sections: [
    {
      titre: "Who publishes the site",
      contenu: `<p>Qulture is a personal, non-commercial website published by <strong>Trix923</strong>.</p>
        <p>For any question or request (personal data, content, problem), open an issue on the
        <a href="${DEPOT}/issues" target="_blank" rel="noopener">project's GitHub repository</a>.</p>`,
    },
    {
      titre: "Who hosts the site",
      contenu: `<p>Cloudflare, Inc., 101 Townsend St, San Francisco, CA 94107, United States
        (<a href="https://www.cloudflare.com" target="_blank" rel="noopener">cloudflare.com</a>).
        The site and its data run on Cloudflare Workers.</p>`,
    },
    {
      titre: "Data we keep",
      contenu: `<ul>
          <li><strong>Your account</strong>: your nickname; your email address and password if you sign up with them
          (the password is never stored in plain text, only an encrypted fingerprint); your Google, Discord, Twitch or X
          account identifier if you log in with it, and the address of its picture; your profile picture if you add
          one.</li>
          <li><strong>Your stats</strong>: the rounds and games you play (images found, times, points, scores), and for your last 200 games their works, in order, with your time on each (game history).</li>
          <li><strong>Rooms</strong>: players' nicknames and pictures, answers and chat messages, for as long as the
          room exists (it is deleted one hour after the last player leaves).</li>
          <li><strong>Your friends</strong>: your friend requests and friends, the messages exchanged with each of them
          (the last 300 per chat) and your room invitations. Only you and that friend see a chat; your friends see
          whether you are online or in a room (and which one). Removing a friend erases your chat.</li>
          <li><strong>Your login</strong>: a "session" cookie that keeps you logged in (30 days after your last visit),
          and temporary cookies (15 minutes) while logging in with Google, Discord, Twitch or X. These cookies are
          needed for the site to work: they don't require consent.</li>
          <li><strong>Your preferences</strong>: the language in a "langue" cookie (1 year), the theme, sound and volume
          in your browser.</li>
          <li><strong>Protection against bots</strong>: when you create an account, a fingerprint of your IP address
          (not the address itself) is used to limit how many accounts are created per hour; it is erased after one
          day.</li>
          <li><strong>The "online" counter</strong>: a random identifier, kept in your browser and not linked to your
          account, sent every 5 seconds (20 in the background) to count the people on the site; the server forgets it 15 seconds after you
          leave (90 seconds if the tab was in the background). If you are logged in, your nickname and picture appear
          during that time in the "online" list, which only logged-in players can see. The same message says how long
          it has been since you last touched the site (mouse, keyboard, screen): other players see you as "away" after
          15 minutes; nothing else is recorded.</li>
          <li><strong>Your public profile</strong>: your nickname, picture, sign-up date, stats and latest games can be
          seen by other players (profile page opened from a room, the chat or the "online" list). Your email address
          never is.</li>
          <li><strong>Emails</strong>: welcome, confirmation codes (valid 15 minutes, only a fingerprint is kept),
          "forgot your password" link (1 hour) and notices when your account changes. They are sent by
          <a href="https://www.brevo.com" target="_blank" rel="noopener">Brevo</a> (Sendinblue SAS, France), which
          receives your email address and nickname for that purpose.</li>
        </ul>
        <p>There are <strong>no ads, no trackers and no analytics</strong>. No data is sold; only your email address is
        passed to Brevo, solely to send you the site's emails.</p>`,
    },
    {
      titre: "Why",
      contenu: `<p>Only to run the game: logging you in, playing in rooms, showing your profile and stats. It is the
        service you ask for when you create an account (legal basis: providing that service).</p>`,
    },
    {
      titre: "How long",
      contenu: `<p>As long as your account exists. At any time you can:</p>
        <ul>
          <li>change your nickname, picture or password (<a href="/compte">My account</a> page);</li>
          <li><strong>delete your account</strong> (<a href="/compte">My account</a> page): everything is erased
          right away (account, picture, stats, friends and chats, logins).</li>
        </ul>`,
    },
    {
      titre: "Your rights",
      contenu: `<p>You have the right to access, correct, erase and retrieve your data, and to object to its use. Most
        of this can be done directly on the site (see above); for the rest, ask on the
        <a href="${DEPOT}/issues" target="_blank" rel="noopener">GitHub repository</a>. You can also file a complaint
        with the <a href="https://www.cnil.fr/en" target="_blank" rel="noopener">CNIL</a> (French data protection
        authority).</p>
        <p>If you are under 15, ask a parent before creating an account.</p>`,
    },
    {
      titre: "Pictures and information about the works",
      contenu: `<p>Posters, covers, logos and information about the works come from TMDB, MyAnimeList, IGDB, Wikipedia, Wikidata, Rolling Stone and Goodreads (see
        the credits at the bottom of the page) and belong to their rights holders; they are only used here as
        illustrations, for no commercial purpose. Images are relayed by the site: these services don't see your IP address.</p>`,
    },
    {
      titre: "Good conduct",
      contenu: `<p>Choose a respectful nickname and write respectful messages. A room's host can kick a player; an
        account with an offensive nickname or messages may be deleted.</p>`,
    },
  ],
};

export const titre_legal = (langue: Langue) => (langue === "en" ? EN : FR).titre;

export function page_legal(langue: Langue): string {
  const texte = langue === "en" ? EN : FR;
  return `
<div class="container py-5">
  <div class="mx-auto page-legale">
    <h1 class="fw-bold mb-1">${texte.titre}</h1>
    <p class="text-body-secondary mb-4">${texte.maj}</p>
    ${texte.sections.map((s) => `
    <section class="card mb-4">
      <div class="card-body">
        <h2 class="h4 fw-bold mb-3">${s.titre}</h2>
        ${s.contenu}
      </div>
    </section>`).join("")}
  </div>
</div>`;
}
