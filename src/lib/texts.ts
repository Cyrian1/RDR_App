/** Choix et textes partagés entre le serveur et l'interface. */
export const SUBJECTS = [
  "Un produit", "Un mélange", "Réduire ou faire une pause",
  "Matériel et analyse de produit", "Je m’inquiète pour quelqu’un", "Autre chose",
] as const;

export const MINOR_SUBJECT = "Moins de 18 ans, se dit en danger";

export const STATES = {
  ok: { label: "Ça va", staff: "Ça va", priority: 0 },
  bad: { label: "Je ne me sens pas bien", staff: "Ne se sent pas bien", priority: 1 },
  urgent: { label: "C’est urgent, j’ai besoin d’aide tout de suite", staff: "Urgent", priority: 2 },
} as const;
export type VisitorState = keyof typeof STATES;
export const STATE_KEYS = Object.keys(STATES) as [VisitorState, ...VisitorState[]];

export const OUTCOMES = [
  "La personne a eu ses réponses", "Je l’ai orientée vers une structure",
  "Je l’ai orientée vers un service pour jeunes", "Je l’ai orientée vers les secours",
  "La personne a quitté la discussion",
] as const;

export const RATINGS = ["Oui", "Un peu", "Non"] as const;

export const REPORT_REASONS = [
  "Propos jugeants", "Information dangereuse", "Demande déplacée", "Contact hors du site", "Autre",
] as const;

/** Contrôles à faire avant d'approuver un spécialiste. */
export const CHECKS = {
  identity: "Identité vérifiée",
  skills: "Diplôme ou expérience RDR vérifiés",
  structure: "Structure rappelée à son numéro public",
  interview: "Entretien fait, avis favorable",
  pledge: "Engagement signé",
} as const;
export type Check = keyof typeof CHECKS;
export const CHECK_KEYS = Object.keys(CHECKS) as [Check, ...Check[]];

export const MAX_MESSAGE = 2000;

export const greeting = (name: string) => `Bonjour, je suis ${name}. On avance à votre rythme.`;
export const urgentGreeting = (name: string) =>
  `Bonjour, je suis ${name}. Je reste avec vous. Si une vie est en danger, appelez le 15 ou le 112. `
  + "Si vous ne pouvez pas parler, envoyez un SMS au 114. Que se passe-t-il ?";
export const HANDOVER = "Cette personne n’est plus disponible. Quelqu’un d’autre peut prendre le relais.";

export const RESCUE_MESSAGE =
  "Si vous respirez mal, si vous vous sentez partir ou si quelqu’un ne répond plus, appelez tout de suite le 15 ou le 112. "
  + "Si vous ne pouvez pas parler, envoyez un SMS au 114.";

export const READY_REPLIES: [string, string][] = [
  ["Sécurité", "Est-ce que quelqu’un est avec vous en ce moment ? Respirez-vous normalement ?"],
  ["Déjà pris", "Avez-vous pris autre chose, même de l’alcool ou un médicament ?"],
  ["Réduire par étapes", "On peut avancer par étapes. Pour l’alcool et certains médicaments comme les benzodiazépines, arrêter d’un coup peut être dangereux : parlez-en d’abord à un médecin."],
  ["Moins de 18 ans", "Ce chat est fait pour les adultes, mais je ne vous laisse pas sans réponse. Êtes-vous en danger maintenant ? Si oui, je reste avec vous. Sinon, Fil Santé Jeunes vous écoute au 0 800 235 236, tous les jours de 9 h à 23 h, anonyme et gratuit."],
  ["Conclure", "Voulez-vous qu’on revienne sur un point avant de terminer ?"],
];
