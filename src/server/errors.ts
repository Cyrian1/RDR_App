/** Erreur prévue, dont le message est montré tel quel à la personne. */
export class AppError extends Error {
  constructor(public status: number, message: string) { super(message); }
}
export const unauthorized = () => new AppError(401, "Votre session est terminée. Reconnectez-vous.");
