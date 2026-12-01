import type { Mailer, MailMessage } from "./mailer";

/**
 * Mailer de développement : journalise le message.
 * En production (sans clé Resend), seuls l'objet et le nombre de destinataires sont journalisés.
 */
export class ConsoleMailer implements Mailer {
  async send(msg: MailMessage): Promise<void> {
    if (process.env.NODE_ENV === "production") {
      console.info(`[mail] Objet : ${msg.subject} (${msg.to.length} destinataire(s))`);
      return;
    }
    console.info(`[mail] À : ${msg.to.join(", ")}\nObjet : ${msg.subject}\n${msg.text}`);
  }
}
