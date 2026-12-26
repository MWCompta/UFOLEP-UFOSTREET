import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { buildTodos, type TournamentFacts } from "@/lib/espace/dashboard";

const facts = (over: Partial<TournamentFacts>): TournamentFacts => ({
  id: "t1",
  name: "UFOSTREET Toul",
  status: "draft",
  pendingTeams: 0,
  scheduleDone: false,
  qualificationPending: false,
  ...over,
});

describe("buildTodos", () => {
  it("inscriptions en attente : nombre et lien vers les équipes en attente", () => {
    expect(buildTodos([facts({ status: "registration_open", pendingTeams: 3, scheduleDone: true })])).toEqual([
      {
        kind: "pending_registrations",
        tournamentId: "t1",
        tournamentName: "UFOSTREET Toul",
        count: 3,
        href: "/espace/tournois/t1/equipes?statut=pending",
      },
    ]);
  });

  it("planning à publier : inscriptions ouvertes ou closes, planning non publié", () => {
    for (const status of ["registration_open", "registration_closed"] as const) {
      expect(buildTodos([facts({ status })])).toEqual([
        {
          kind: "publish_schedule",
          tournamentId: "t1",
          tournamentName: "UFOSTREET Toul",
          href: "/espace/tournois/t1/planning",
        },
      ]);
    }
  });

  it("qualification nationale à confirmer", () => {
    expect(buildTodos([facts({ status: "finished", scheduleDone: true, qualificationPending: true })])).toEqual([
      {
        kind: "confirm_qualification",
        tournamentId: "t1",
        tournamentName: "UFOSTREET Toul",
        href: "/espace/tournois/t1/resultats",
      },
    ]);
  });

  it("brouillon sans équipe en attente : rien à faire", () => {
    expect(buildTodos([facts({ status: "draft" })])).toEqual([]);
  });

  it("planning déjà publié : pas de « planning à publier »", () => {
    expect(buildTodos([facts({ status: "registration_closed", scheduleDone: true })])).toEqual([]);
  });

  it("plusieurs tournois : toutes les tâches, dans l'ordre des tournois", () => {
    const todos = buildTodos([
      facts({ id: "a", name: "A", status: "registration_open", pendingTeams: 1 }),
      facts({ id: "b", name: "B", status: "finished", scheduleDone: true, qualificationPending: true }),
    ]);
    expect(todos.map((t) => `${t.tournamentId}:${t.kind}`)).toEqual([
      "a:pending_registrations",
      "a:publish_schedule",
      "b:confirm_qualification",
    ]);
  });
});
