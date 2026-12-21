// E-mails envoyés avec Brevo (https://www.brevo.com, offre gratuite : 300 e-mails par jour) : bienvenue,
// mot de passe oublié, et un avis à chaque changement important du compte (adresse, mot de passe, pseudo,
// suppression). Il faut deux secrets : BREVO_CLE (clé de l'API) et BREVO_EXPEDITEUR (adresse d'envoi validée
// chez Brevo). Sans eux, aucun e-mail n'est envoyé (et la réinitialisation du mot de passe n'est pas proposée).
import type { Env } from "../env";
import type { Langue } from "../types";
import { esc } from "../pages/layout";

export const email_possible = (env: Env) => Boolean(env.BREVO_CLE && env.BREVO_EXPEDITEUR);

interface Message {
  sujet: string;
  paragraphes: string[];   // texte brut (échappé dans la version HTML)
  bouton?: { texte: string; lien: string };
  code?: string;           // code de confirmation, affiché en grand
  note?: string;           // petite ligne en bas
}

// Envoie un e-mail aux couleurs du site (version HTML + version texte). Renvoie true si Brevo l'a accepté.
// site : adresse du site (https://...), pour le logo (image PNG : les messageries n'affichent pas le SVG)
export async function envoyer_email(env: Env, destinataire: string, pseudo: string, m: Message, site: string): Promise<boolean> {
  if (!email_possible(env)) return false;
  const texte = [...m.paragraphes, m.code ?? "", m.bouton ? `${m.bouton.texte} : ${m.bouton.lien}` : "", m.note ?? "", "Qulture"].filter(Boolean).join("\n\n");
  const html = `<!DOCTYPE html><html><body style="margin:0;padding:24px;background:#fbf1e1;font-family:Arial,Helvetica,sans-serif;color:#111">
  <div style="max-width:480px;margin:0 auto;background:#fff8ec;border:2px solid #111;border-radius:12px;box-shadow:6px 6px 0 #111;padding:24px">
    <p style="margin:0 0 18px"><img src="${esc(site)}/assets/img/logo-email.png" width="180" height="54" alt="Qulture" style="display:block;border:0;width:180px;height:auto"></p>
    ${m.paragraphes.map((p) => `<p style="margin:0 0 14px;line-height:1.45">${esc(p).replace(/\*\*(.+?)\*\*/g, "<b>$1</b>")}</p>`).join("\n    ")}
    ${m.code ? `<p style="margin:20px 0;text-align:center"><span style="display:inline-block;background:#fff;border:2px solid #111;border-radius:10px;box-shadow:4px 4px 0 #111;padding:12px 22px;font-size:32px;font-weight:900;letter-spacing:8px;font-family:Consolas,Menlo,monospace">${esc(m.code)}</span></p>` : ""}
    ${m.bouton ? `<p style="margin:20px 0"><a href="${esc(m.bouton.lien)}" style="display:inline-block;background:#ea8909;color:#000;font-weight:800;text-decoration:none;border:2px solid #111;border-radius:8px;box-shadow:4px 4px 0 #111;padding:10px 18px">${esc(m.bouton.texte)}</a></p>` : ""}
    ${m.note ? `<p style="margin:16px 0 0;font-size:13px;color:#555">${esc(m.note)}</p>` : ""}
  </div></body></html>`;
  try {
    const r = await fetch("https://api.brevo.com/v3/smtp/email", {
      method: "POST",
      headers: { "api-key": env.BREVO_CLE!, "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({
        sender: { name: "Qulture", email: env.BREVO_EXPEDITEUR },
        to: [{ email: destinataire, name: pseudo }],
        subject: m.sujet,
        textContent: texte.replace(/\*\*/g, ""),
        htmlContent: html,
      }),
    });
    if (!r.ok) console.error("Brevo :", r.status, await r.text());
    return r.ok;
  } catch (e) {
    console.error("Brevo injoignable :", e);
    return false;
  }
}

// ---------- Les e-mails du site (français ou anglais, selon la langue de la page) ----------
const PAS_TOI_FR = "Ce n'était pas toi ? Change ton mot de passe tout de suite (page « Mot de passe oublié ? » si besoin).";
const PAS_TOI_EN = "Wasn't you? Change your password right away (use “Forgot your password?” if needed).";

export type ButCode = "inscription" | "mdp" | "email";

export const emails = {
  code: (l: Langue, pseudo: string, code: string, but: ButCode): Message => {
    const quoi = l === "en"
      ? { inscription: "confirm the creation of your account", mdp: "confirm your new password", email: "confirm your new email address" }[but]
      : { inscription: "confirmer la création de ton compte", mdp: "confirmer ton nouveau mot de passe", email: "confirmer ta nouvelle adresse e-mail" }[but];
    return l === "en" ? {
      sujet: `Qulture: your code is ${code}`,
      paragraphes: [`Hi **${pseudo}**,`, `Here is your code to ${quoi} (valid for 15 minutes):`],
      code,
      note: "Didn't ask for this? Ignore this email: nothing changes.",
    } : {
      sujet: `Qulture : ton code est ${code}`,
      paragraphes: [`Bonjour **${pseudo}**,`, `Voici ton code pour ${quoi} (valable 15 minutes) :`],
      code,
      note: "Tu n'as rien demandé ? Ignore cet e-mail : rien ne change.",
    };
  },
  bienvenue: (l: Langue, pseudo: string, site: string): Message => l === "en" ? {
    sujet: `Welcome to Qulture, ${pseudo}!`,
    paragraphes: [`Hi **${pseudo}**,`, "Welcome to Qulture! A picture appears in big pixels and gets sharper every second: the sooner you recognize it, the more points you score.", "Movies, series, video games, anime, flags, football clubs, albums, books, esports teams… play alone or with friends in a room."],
    bouton: { texte: "Start a game", lien: site + "/salon" },
    note: "You get this email because an account was created with this address on Qulture.",
  } : {
    sujet: `Bienvenue sur Qulture, ${pseudo} !`,
    paragraphes: [`Bonjour **${pseudo}**,`, "Bienvenue sur Qulture ! Une image apparaît en gros pixels et se précise seconde après seconde : plus tu la reconnais vite, plus tu marques de points.", "Films, séries, jeux vidéo, animés, drapeaux, clubs de foot, albums, livres, équipes esport… joue seul ou avec tes amis dans un salon."],
    bouton: { texte: "Lancer une partie", lien: site + "/salon" },
    note: "Tu reçois cet e-mail car un compte a été créé avec cette adresse sur Qulture.",
  },
  mdp_oublie: (l: Langue, pseudo: string, lien: string): Message => l === "en" ? {
    sujet: "Qulture: choose a new password",
    paragraphes: [`Hi **${pseudo}**,`, "To choose a new password, click the button (the link is valid for 1 hour):"],
    bouton: { texte: "Choose a new password", lien },
    note: "Didn't ask for this? Ignore this email: your password stays the same.",
  } : {
    sujet: "Qulture : choisis un nouveau mot de passe",
    paragraphes: [`Bonjour **${pseudo}**,`, "Pour choisir un nouveau mot de passe, clique sur le bouton (le lien est valable 1 heure) :"],
    bouton: { texte: "Choisir un nouveau mot de passe", lien },
    note: "Tu n'as rien demandé ? Ignore cet e-mail : ton mot de passe ne change pas.",
  },
  mdp_change: (l: Langue, pseudo: string): Message => l === "en" ? {
    sujet: "Qulture: your password was changed",
    paragraphes: [`Hi **${pseudo}**,`, "The password of your Qulture account was just changed. Your other devices have been logged out."],
    note: PAS_TOI_EN,
  } : {
    sujet: "Qulture : ton mot de passe a été changé",
    paragraphes: [`Bonjour **${pseudo}**,`, "Le mot de passe de ton compte Qulture vient d'être changé. Tes autres appareils ont été déconnectés."],
    note: PAS_TOI_FR,
  },
  email_ancien: (l: Langue, pseudo: string, nouvelle: string): Message => l === "en" ? {
    sujet: "Qulture: your email address was changed",
    paragraphes: [`Hi **${pseudo}**,`, `The email address of your Qulture account was just changed to **${nouvelle}**. This address will no longer receive emails from Qulture.`],
    note: PAS_TOI_EN,
  } : {
    sujet: "Qulture : ton adresse e-mail a été changée",
    paragraphes: [`Bonjour **${pseudo}**,`, `L'adresse e-mail de ton compte Qulture vient d'être remplacée par **${nouvelle}**. Cette adresse-ci ne recevra plus d'e-mails de Qulture.`],
    note: PAS_TOI_FR,
  },
  email_nouveau: (l: Langue, pseudo: string): Message => l === "en" ? {
    sujet: "Qulture: this is your new email address",
    paragraphes: [`Hi **${pseudo}**,`, "This address is now the one of your Qulture account: use it to log in from now on."],
  } : {
    sujet: "Qulture : c'est ta nouvelle adresse e-mail",
    paragraphes: [`Bonjour **${pseudo}**,`, "Cette adresse est maintenant celle de ton compte Qulture : c'est avec elle que tu te connectes désormais."],
  },
  pseudo_change: (l: Langue, ancien: string, nouveau: string): Message => l === "en" ? {
    sujet: "Qulture: your username was changed",
    paragraphes: [`Hi **${nouveau}**,`, `Your Qulture username was changed from **${ancien}** to **${nouveau}**. Usernames are unique: ${ancien} is now free for other players.`],
    note: PAS_TOI_EN,
  } : {
    sujet: "Qulture : ton pseudo a été changé",
    paragraphes: [`Bonjour **${nouveau}**,`, `Ton pseudo Qulture est passé de **${ancien}** à **${nouveau}**. Les pseudos sont uniques : ${ancien} est maintenant libre pour les autres joueurs.`],
    note: PAS_TOI_FR,
  },
  suppression: (l: Langue, pseudo: string): Message => l === "en" ? {
    sujet: "Qulture: your account was deleted",
    paragraphes: [`Hi **${pseudo}**,`, "Your Qulture account and all its statistics have been deleted. Thanks for playing!", "You can create a new account whenever you like."],
  } : {
    sujet: "Qulture : ton compte a été supprimé",
    paragraphes: [`Bonjour **${pseudo}**,`, "Ton compte Qulture et toutes ses statistiques ont été supprimés. Merci d'avoir joué !", "Tu peux recréer un compte quand tu veux."],
  },
};
