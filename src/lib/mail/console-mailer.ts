import type { Mailer, MailMessage } from "./mailer";

/** Mailer de développement : journalise le message (texte uniquement). */
export class ConsoleMailer implements Mailer {
  async send(msg: MailMessage): Promise<void> {
    console.info(`[mail] À : ${msg.to.join(", ")}\nObjet : ${msg.subject}\n${msg.text}`);
  }
}
