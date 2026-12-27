import { describe, expect, it } from "vitest";
import { TAB_SLUGS } from "@/components/espace/TournamentTabs";
import { HELP_SECTIONS } from "@/content/aide/sections";
import { hasManagerRole, type AppRole, type SessionUser } from "@/lib/auth/session-model";

const user = (...roles: AppRole[]): SessionUser => ({
  id: "u",
  email: "u@example.org",
  firstName: null,
  lastName: null,
  roles: roles.map((role) => ({ role, committeeId: null, tournamentId: null })),
});

describe("HELP_SECTIONS", () => {
  it("ordre et titres exacts", () =>
    expect(HELP_SECTIONS.map((s) => s.title)).toEqual([
      "Avant de commencer", "Infos", "Catégories", "Ateliers", "Format", "Inscriptions", "Équipes",
      "Planning", "Plan du site", "Staff", "Le jour J", "Statistiques", "Résultats", "Après le tournoi",
    ]));
  it("ids dans l'ordre", () =>
    expect(HELP_SECTIONS.map((s) => s.id)).toEqual([
      "avant", "infos", "categories", "ateliers", "format", "inscriptions", "equipes",
      "planning", "plan", "staff", "jour-j", "statistiques", "resultats", "apres",
    ]));
  it("chaque onglet du tournoi a sa section", () => {
    const ids = HELP_SECTIONS.map((s) => s.id as string);
    expect(TAB_SLUGS.length).toBe(11);
    for (const slug of TAB_SLUGS) expect(ids).toContain(slug);
  });
  it("chaque section a au moins 3 questions et aucune réponse vide", () => {
    for (const s of HELP_SECTIONS) {
      expect(s.intro.trim().length, s.id).toBeGreaterThan(0);
      expect(s.faq.length, s.id).toBeGreaterThanOrEqual(3);
      expect(s.faq.length, s.id).toBeLessThanOrEqual(8);
      for (const f of s.faq) {
        expect(f.q.trim().length, s.id).toBeGreaterThan(0);
        expect(f.a.trim().length, `${s.id} : ${f.q}`).toBeGreaterThan(0);
      }
      for (const b of s.blockers) expect(b.trim().length, s.id).toBeGreaterThan(0);
    }
  });
  it("aucun secret ni réglage par sa valeur", () => {
    const text = JSON.stringify(HELP_SECTIONS);
    expect(text).not.toMatch(/eyJ|sk_|sbp_|arzaaffnwzaxrkzmnkti|https?:\/\//);
  });
});

describe("hasManagerRole", () => {
  it("aucun rôle ou staff seul : faux", () => {
    expect(hasManagerRole(user())).toBe(false);
    expect(hasManagerRole(user("staff"))).toBe(false);
  });
  it("architecte, responsable de comité, chargé·e de tournoi : vrai", () => {
    expect(hasManagerRole(user("tournament_manager"))).toBe(true);
    expect(hasManagerRole(user("committee_manager"))).toBe(true);
    expect(hasManagerRole(user("architect"))).toBe(true);
    expect(hasManagerRole(user("staff", "tournament_manager"))).toBe(true);
  });
});
