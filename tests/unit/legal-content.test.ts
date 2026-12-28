import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import DonneesPage from "@/app/(site)/donnees-personnelles/page";
import MentionsPage from "@/app/(site)/mentions-legales/page";
import { SoloForm } from "@/components/registration/SoloForm";
import { TeamForm } from "@/components/registration/TeamForm";
import { SiteFooter } from "@/components/theme/SiteFooter";

vi.mock("@/app/(tournoi)/t/[slug]/(pages)/inscription/actions", () => ({
  submitSoloRegistration: vi.fn(),
  submitTeamRegistration: vi.fn(),
}));

/** Texte affiché, sans balises ni échappements. */
const text = (html: string) =>
  html
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/[\s\u00a0\u202f]+/g, " ");

const PRIVACY_LINK = 'href="/donnees-personnelles"';

describe("page Mentions légales", () => {
  const html = renderToStaticMarkup(createElement(MentionsPage));

  it("un titre de niveau 1", () => {
    expect(html.match(/<h1[\s>]/g)).toHaveLength(1);
    expect(text(html)).toContain("Mentions légales");
  });

  it("éditeur, directeur de la publication, contact et hébergement", () => {
    for (const value of [
      "UFOLEP 54",
      "49 rue Isabey",
      "54000 Nancy",
      "Valentin Daux, chargé de projets et éducateur sportif APA",
      "valentin.daux@ligue54.org",
      "Cloudflare, Inc. (États-Unis)",
      "Supabase",
      "Irlande",
      "Resend",
    ])
      expect(text(html)).toContain(value);
    expect(html).toContain('href="mailto:valentin.daux@ligue54.org"');
    expect(html).toContain(PRIVACY_LINK);
  });
});

describe("page Données personnelles", () => {
  const html = renderToStaticMarkup(createElement(DonneesPage));

  it("un titre de niveau 1", () => {
    expect(html.match(/<h1[\s>]/g)).toHaveLength(1);
    expect(text(html)).toContain("Données personnelles");
  });

  it("demandes par e-mail, traitées sous un mois", () => {
    expect(text(html)).toContain(
      "sont envoyées par e-mail à valentin.daux@ligue54.org ; l'administrateur·rice de la plateforme les traite dans un délai d'un mois.",
    );
  });

  it.each([
    ["responsable", ["Responsable de traitement", "UFOLEP 54", "49 rue Isabey", "54000 Nancy"]],
    ["finalités", ["organisation des tournois", "statistiques de participation", "QPV", "FRR", "TIPO", "position du domicile"]],
    ["base légale", ["Base légale", "intérêt légitime", "consentement"]],
    ["destinataires", ["organisateur·rice de votre comité", "architecte de la plateforme"]],
    ["sous-traitants", ["Supabase", "Irlande (Union européenne)", "Cloudflare, Inc. (États-Unis)", "Resend (États-Unis)"]],
    ["durée", ["conservées pour l'instant ; durée définitive à fixer avec l'UFOLEP"]],
    ["droits", ["accès", "rectification", "effacement", "opposition", "CNIL", "valentin.daux@ligue54.org"]],
  ])("%s", (_, values) => {
    for (const value of values) expect(text(html)).toContain(value);
  });
});

describe("liens vers les pages légales", () => {
  it("bas de page", () => {
    const html = renderToStaticMarkup(createElement(SiteFooter, { contact: null, signedIn: false }));
    expect(html).toContain('href="/mentions-legales"');
    expect(html).toContain(PRIVACY_LINK);
  });

  const rules = {
    minPlayers: 1,
    maxPlayers: 5,
    requireReferentPhone: false,
    requireAffiliation: false,
    requireImageConsent: false,
  };
  const props = { slug: "t", categories: [], rules, startsOn: "2027-05-15" };

  it.each([
    ["inscription seule", SoloForm],
    ["inscription d'équipe", TeamForm],
  ])("%s", (_, Form) => {
    const html = renderToStaticMarkup(createElement(Form as unknown as typeof SoloForm, props as never));
    expect(html).toContain(PRIVACY_LINK);
    expect(text(html)).toContain(
      "servent à l'organisation du tournoi et aux statistiques de participation de l'UFOLEP.",
    );
    expect(text(html)).toContain("Voir la page Données personnelles .");
  });
});
