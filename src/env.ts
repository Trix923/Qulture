// Variables et bindings du worker (wrangler.jsonc, .dev.vars, wrangler secret put)
export interface Env {
  ASSETS: Fetcher;
  SECRET: string;   // signe les cookies de connexion (Google / Discord / Twitch)
  SALONS: DurableObjectNamespace<import("./salon/objet").SalonDO>;   // un Durable Object par salon (une partie)
  COMPTES: DurableObjectNamespace<import("./comptes/objet").ComptesDO>;   // les comptes (un seul objet)
  PRESENCE: DurableObjectNamespace<import("./presence").PresenceDO>;    // personnes en ligne (un seul objet)
  // Connexion avec Google / Discord / Twitch (facultatif : un service sans clés n'est pas proposé)
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  DISCORD_CLIENT_ID?: string;
  DISCORD_CLIENT_SECRET?: string;
  TWITCH_CLIENT_ID?: string;
  TWITCH_CLIENT_SECRET?: string;
  X_CLIENT_ID?: string;
  X_CLIENT_SECRET?: string;
  // E-mails (mot de passe oublié) envoyés par Brevo : clé de l'API et adresse d'envoi validée chez Brevo
  BREVO_CLE?: string;
  BREVO_EXPEDITEUR?: string;
}

