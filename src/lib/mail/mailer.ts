import { ConsoleMailer } from "./console-mailer";
import { ResendMailer } from "./resend-mailer";

export interface MailMessage {
  to: string[];
  subject: string;
  text: string;
  html: string;
}

export interface Mailer {
  send(msg: MailMessage): Promise<void>;
}

export function getMailer(env: Record<string, string | undefined> = process.env): Mailer {
  const key = env.RESEND_API_KEY?.trim();
  if (key) return new ResendMailer(key, env.MAIL_FROM?.trim() || "");
  return new ConsoleMailer();
}
