export type EmailContent = { subject: string; text: string; html: string };

export function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export function newAccessRequestEmail(p: {
  requesterName: string;
  requesterEmail: string;
  committeeName: string;
  functionTitle: string;
  message: string | null;
  reviewUrl: string;
}): EmailContent {
  const subject = `Nouvelle demande d'accès – ${p.committeeName}`;
  const text = [
    "Une nouvelle demande d'accès chargé·e de tournoi a été déposée.",
    "",
    `Demandeur·se : ${p.requesterName} (${p.requesterEmail})`,
    `Comité : ${p.committeeName}`,
    `Fonction : ${p.functionTitle}`,
    ...(p.message ? ["", `Message : ${p.message}`] : []),
    "",
    `Examiner la demande : ${p.reviewUrl}`,
  ].join("\n");
  const e = escapeHtml;
  const html = [
    "<p>Une nouvelle demande d'accès chargé·e de tournoi a été déposée.</p>",
    "<ul>",
    `<li>Demandeur·se : ${e(p.requesterName)} (${e(p.requesterEmail)})</li>`,
    `<li>Comité : ${e(p.committeeName)}</li>`,
    `<li>Fonction : ${e(p.functionTitle)}</li>`,
    "</ul>",
    ...(p.message ? [`<p>Message : ${e(p.message)}</p>`] : []),
    `<p><a href="${e(p.reviewUrl)}">Examiner la demande</a></p>`,
  ].join("\n");
  return { subject, text, html };
}

export function accessRequestDecisionEmail(p: {
  approved: boolean;
  committeeName: string;
  note: string | null;
  appUrl: string;
}): EmailContent {
  const subject = p.approved
    ? `Demande d'accès acceptée – ${p.committeeName}`
    : `Demande d'accès refusée – ${p.committeeName}`;
  const headline = p.approved
    ? `Votre demande d'accès pour le comité ${p.committeeName} a été acceptée.`
    : `Votre demande d'accès pour le comité ${p.committeeName} a été refusée.`;
  const text = [headline, ...(p.note ? ["", `Remarque : ${p.note}`] : []), "", `Accéder à l'application : ${p.appUrl}`].join("\n");
  const e = escapeHtml;
  const html = [
    `<p>${e(headline)}</p>`,
    ...(p.note ? [`<p>Remarque : ${e(p.note)}</p>`] : []),
    `<p><a href="${e(p.appUrl)}">Accéder à l'application</a></p>`,
  ].join("\n");
  return { subject, text, html };
}
