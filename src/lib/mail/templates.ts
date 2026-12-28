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

export function loginLinkEmail(p: { url: string }): EmailContent {
  const subject = "Votre lien de connexion";
  const intro = "Cliquez sur le lien ci-dessous pour vous connecter à la plateforme de tournois UFOLEP :";
  const outro =
    "Ce lien ne sert qu'une fois et expire rapidement. Si vous n'êtes pas à l'origine de cette demande, ignorez ce message.";
  const text = [intro, "", p.url, "", outro].join("\n");
  const e = escapeHtml;
  const html = [`<p>${e(intro)}</p>`, `<p><a href="${e(p.url)}">Me connecter</a></p>`, `<p>${e(outro)}</p>`].join("\n");
  return { subject, text, html };
}

export function signupConfirmationEmail(p: { url: string }): EmailContent {
  const subject = "Confirmez votre adresse e-mail";
  const intro =
    "Bienvenue sur la plateforme de tournois UFOLEP. Pour confirmer votre adresse e-mail et activer votre compte, cliquez sur le lien ci-dessous :";
  const outro = "Si vous n'êtes pas à l'origine de cette demande, ignorez ce message.";
  const text = [intro, "", p.url, "", outro].join("\n");
  const e = escapeHtml;
  const html = [
    `<p>${e(intro)}</p>`,
    `<p><a href="${e(p.url)}">Confirmer mon adresse e-mail</a></p>`,
    `<p>${e(outro)}</p>`,
  ].join("\n");
  return { subject, text, html };
}

export function accountExistsEmail(p: { url: string }): EmailContent {
  const subject = "Vous avez déjà un compte UFOSTREET";
  const intro =
    "Une création de compte a été demandée avec votre adresse, mais vous avez déjà un compte UFOSTREET. Pour vous connecter, cliquez sur le lien ci-dessous :";
  const outro =
    "Ce lien ne sert qu'une fois et expire rapidement. Votre compte n'a pas été modifié. Si vous n'êtes pas à l'origine de cette demande, ignorez ce message.";
  const text = [intro, "", p.url, "", outro].join("\n");
  const e = escapeHtml;
  const html = [`<p>${e(intro)}</p>`, `<p><a href="${e(p.url)}">Me connecter</a></p>`, `<p>${e(outro)}</p>`].join("\n");
  return { subject, text, html };
}
