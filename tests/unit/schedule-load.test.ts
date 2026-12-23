import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({ createServerSupabase: vi.fn() }));
vi.mock("@/lib/tournaments/access", () => ({ requireTournamentManager: vi.fn() }));

const {
  scheduleState,
  toParisOffsetIso,
  toPlayGroups,
  toScheduleDraft,
  toTeamRefs,
  toWorkshopRefs,
} = await import("@/lib/schedule/load");

describe("toPlayGroups", () => {
  it("garde les groupes d'au moins deux catégories, catégories et groupes dans l'ordre des catégories", () => {
    const categories = [
      { id: "u18", label: "U18", play_group_id: "g2" },
      { id: "mixte", label: "Mixte", play_group_id: "g1" },
      { id: "fem", label: "Féminine", play_group_id: "g1" },
      { id: "u12", label: "U12", play_group_id: "g2" },
      { id: "u15", label: "U15", play_group_id: "u15" },
    ];
    const groups = [
      { id: "g1", finals_merged: true },
      { id: "u15", finals_merged: false },
      { id: "g2", finals_merged: false },
    ];
    expect(toPlayGroups(categories, groups)).toEqual([
      { id: "g2", categoryIds: ["u18", "u12"], finalsMerged: false },
      { id: "g1", categoryIds: ["mixte", "fem"], finalsMerged: true },
    ]);
    expect(toPlayGroups(categories.slice(4), groups.slice(1, 2))).toEqual([]);
  });
});

describe("toTeamRefs", () => {
  it("garde identifiant, numéro, nom, catégorie et statut, sans autre donnée", () => {
    const refs = toTeamRefs([
      {
        id: "t1",
        number: 3,
        name: "Les Lions",
        category_id: "c1",
        status: "confirmed",
        organization: "Club",
        players: [{ id: "p1" }],
      },
      { id: "t2", number: null, name: "Sans numéro", category_id: "c2", status: "forfeit" },
    ]);
    expect(refs).toStrictEqual([
      { id: "t1", number: 3, name: "Les Lions", categoryId: "c1", groupId: "c1", status: "confirmed" },
      { id: "t2", number: null, name: "Sans numéro", categoryId: "c2", groupId: "c2", status: "forfeit" },
    ]);
  });
});

describe("toWorkshopRefs", () => {
  it("lit la règle, la rotation, la famille rupture et le format par défaut de l'activité", () => {
    const refs = toWorkshopRefs([
      {
        id: "w1",
        label: "Foot",
        location_label: "Terrain A",
        rule: { type: "versus", win: 3 },
        duration_minutes: 10,
        in_rotation: true,
        activities: { family_id: "classic", rupture_format: "together" },
      },
      {
        id: "w2",
        label: "1 contre 1",
        location_label: "",
        rule: { type: "winners" },
        duration_minutes: 15,
        in_rotation: false,
        activities: [{ family_id: "rupture", rupture_format: "duels" }],
      },
      {
        id: "w3",
        label: "Sans activité lisible",
        location_label: "",
        rule: null,
        duration_minutes: 8,
        in_rotation: true,
        activities: null,
      },
    ]);
    expect(refs).toStrictEqual([
      {
        id: "w1",
        label: "Foot",
        locationLabel: "Terrain A",
        ruleType: "versus",
        durationMinutes: 10,
        inRotation: true,
        isRupture: false,
        ruptureFormat: "together",
      },
      {
        id: "w2",
        label: "1 contre 1",
        locationLabel: "",
        ruleType: "winners",
        durationMinutes: 15,
        inRotation: false,
        isRupture: true,
        ruptureFormat: "duels",
      },
      {
        id: "w3",
        label: "Sans activité lisible",
        locationLabel: "",
        // Règle illisible : traitée comme un duel (jamais de rencontre à trois).
        ruleType: "versus",
        durationMinutes: 8,
        inRotation: true,
        isRupture: false,
        ruptureFormat: "together",
      },
    ]);
  });
});

describe("toParisOffsetIso", () => {
  it("exprime un instant en heure de Paris avec son décalage", () => {
    expect(toParisOffsetIso("2026-06-20T11:42:00+00:00")).toBe("2026-06-20T13:42:00+02:00");
    expect(toParisOffsetIso("2026-12-05T09:05:00Z")).toBe("2026-12-05T10:05:00+01:00");
  });
});

describe("toScheduleDraft", () => {
  const schedule = {
    settings: { scenario: "split_two_days", oddTeamMode: "trio", seed: 42, extra: "ignoré" },
    scenario: "split_two_days",
    round_minutes: 12,
    odd_team_mode: "trio",
    seed: 42,
  };
  const days = [
    { day_index: 2, date: "2026-06-21", start_time: "09:00:00", target_end_time: null, round_count: 4, category_ids: null },
    { day_index: 1, date: "2026-06-20", start_time: "13:30:00", target_end_time: "17:00:00", round_count: 4, category_ids: ["c1"] },
  ];
  const breaks = [
    {
      id: "b-snack",
      day_index: 1,
      after_round: 3,
      kind: "snack",
      label: "Goûter",
      minutes: 20,
      sort_order: 1,
      workshop_id: null,
      rupture_format: null,
    },
    {
      id: "b-rupture",
      day_index: 1,
      after_round: 2,
      kind: "rupture",
      label: "1 contre 1",
      minutes: 15,
      sort_order: 0,
      workshop_id: "wr",
      rupture_format: "duels",
    },
  ];
  const matches = [
    {
      id: "m2",
      phase: "rupture",
      round: null,
      break_id: "b-rupture",
      workshop_id: "wr",
      category_id: "c1",
      match_teams: [
        { team_id: "t2", position: 2, planned_at: null },
        { team_id: "t1", position: 1, planned_at: "2026-06-20T12:00:00+00:00" },
      ],
    },
    {
      id: "m1",
      phase: "rotation",
      round: 1,
      break_id: null,
      workshop_id: "w1",
      category_id: "c1",
      match_teams: [
        { team_id: "t1", position: 1, planned_at: null },
        { team_id: "t2", position: 2, planned_at: null },
      ],
    },
  ];

  it("renvoie null sans planning enregistré", () => {
    expect(toScheduleDraft({ schedule: null, days: [], breaks: [], matches: [] })).toBeNull();
  });

  it("reconstruit le brouillon : jours triés, heures HH:MM, blocs indexés, rencontres ordonnées", () => {
    const draft = toScheduleDraft({ schedule, days, breaks, matches });
    expect(draft).toStrictEqual({
      settings: { scenario: "split_two_days", oddTeamMode: "trio", seed: 42 },
      roundMinutes: 12,
      days: [
        { dayIndex: 1, date: "2026-06-20", startTime: "13:30", targetEndTime: "17:00", roundCount: 4, categoryIds: ["c1"] },
        { dayIndex: 2, date: "2026-06-21", startTime: "09:00", targetEndTime: null, roundCount: 4, categoryIds: null },
      ],
      // Ordre : jour, tour, ordre d'affichage.
      breaks: [
        { dayIndex: 1, afterRound: 2, kind: "rupture", label: "1 contre 1", minutes: 15, sortOrder: 0, workshopId: "wr", ruptureFormat: "duels" },
        { dayIndex: 1, afterRound: 3, kind: "snack", label: "Goûter", minutes: 20, sortOrder: 1 },
      ],
      // Rotation d'abord (par tour), puis ruptures (par bloc) ; équipes par position.
      matches: [
        {
          phase: "rotation",
          round: 1,
          workshopId: "w1",
          groupId: "c1",
          teams: [
            { teamId: "t1", position: 1 },
            { teamId: "t2", position: 2 },
          ],
        },
        {
          phase: "rupture",
          breakIndex: 0,
          workshopId: "wr",
          groupId: "c1",
          teams: [
            { teamId: "t1", position: 1, plannedAt: "2026-06-20T14:00:00+02:00" },
            { teamId: "t2", position: 2 },
          ],
        },
      ],
    });
  });

  it("reprend les colonnes du planning quand les réglages enregistrés sont incomplets", () => {
    const draft = toScheduleDraft({ schedule: { ...schedule, settings: {} }, days, breaks: [], matches: [] });
    expect(draft?.settings).toStrictEqual({ scenario: "split_two_days", oddTeamMode: "trio", seed: 42 });
  });
});

describe("scheduleState", () => {
  it("« none » sans planning, révision 0", () => {
    expect(scheduleState(null, false)).toStrictEqual({
      revision: 0,
      publishedVersion: 0,
      publishedAt: null,
      publishedRevision: null,
      status: "none",
    });
  });

  it("publié : version et date ; dépublié : statut brouillon et pas de date", () => {
    const row = {
      revision: 4,
      status: "published",
      published_version: 2,
      published_at: "2026-06-01T08:00:00+00:00",
      published_revision: 4,
    };
    expect(scheduleState(row, true)).toStrictEqual({
      revision: 4,
      publishedVersion: 2,
      publishedAt: "2026-06-01T08:00:00+00:00",
      publishedRevision: 4,
      status: "published",
    });
    expect(scheduleState({ ...row, status: "draft" }, false)).toStrictEqual({
      revision: 4,
      publishedVersion: 2,
      publishedAt: null,
      publishedRevision: null,
      status: "draft",
    });
  });

  it("modifié depuis la publication : la révision publiée reste celle de la version en ligne", () => {
    const row = { revision: 6, status: "draft", published_version: 2, published_at: "2026-06-01T08:00:00+00:00", published_revision: 4 };
    expect(scheduleState(row, true)).toMatchObject({ revision: 6, publishedRevision: 4, status: "draft" });
  });
});

describe("loadScheduleContext (au-delà de max_rows)", () => {
  /** PostgREST tronque toute réponse à max_rows (1000 en local comme en production). */
  const MAX_ROWS = 1000;

  type Call = { table: string; head: boolean; single: boolean; range: [number, number] | null };

  /** Client factice : chaque requête renvoie au plus MAX_ROWS lignes de sa plage. */
  function fakeSupabase(tables: Record<string, unknown[]>) {
    const calls: Call[] = [];
    const from = (table: string) => {
      const call: Call = { table, head: false, single: false, range: null };
      calls.push(call);
      const builder: Record<string, unknown> = {};
      const chain = () => builder;
      for (const name of ["eq", "order", "not", "in", "is"]) builder[name] = chain;
      builder.select = (_columns: string, options?: { head?: boolean }) => {
        call.head = options?.head === true;
        return builder;
      };
      builder.range = (lo: number, hi: number) => {
        call.range = [lo, hi];
        return builder;
      };
      builder.maybeSingle = () => {
        call.single = true;
        return builder;
      };
      builder.then = (resolve: (value: unknown) => unknown) => {
        const rows = tables[table] ?? [];
        if (call.head) return Promise.resolve({ data: null, error: null, count: 0 }).then(resolve);
        if (call.single) return Promise.resolve({ data: rows[0] ?? null, error: null }).then(resolve);
        const [lo, hi] = call.range ?? [0, rows.length - 1];
        return Promise.resolve({ data: rows.slice(lo, Math.min(hi + 1, lo + MAX_ROWS)), error: null }).then(resolve);
      };
      return builder;
    };
    return { client: { from }, calls };
  }

  it("lit toutes les rencontres et toutes les équipes, page par page", async () => {
    const { createServerSupabase } = await import("@/lib/supabase/server");
    const { requireTournamentManager } = await import("@/lib/tournaments/access");
    const { loadScheduleContext } = await import("@/lib/schedule/load");

    const teams = Array.from({ length: 1200 }, (_, i) => ({
      id: `t${i}`,
      number: i + 1,
      name: `Équipe ${i + 1}`,
      category_id: "c1",
      status: "confirmed",
    }));
    const matches = Array.from({ length: 2400 }, (_, i) => ({
      id: `m${String(i).padStart(5, "0")}`,
      phase: "rotation",
      round: Math.floor(i / 30) + 1,
      break_id: null,
      workshop_id: `w${i % 30}`,
      category_id: "c1",
      match_teams: [
        { team_id: `t${(2 * i) % 1200}`, position: 1, planned_at: null },
        { team_id: `t${(2 * i + 1) % 1200}`, position: 2, planned_at: null },
      ],
    }));
    const { client, calls } = fakeSupabase({
      teams,
      workshops: [],
      tournament_categories: [{ id: "c1", label: "11-14 ans" }],
      schedules: [
        {
          settings: { scenario: "single_day", oddTeamMode: "bye", seed: 1 },
          scenario: "single_day",
          round_minutes: 12,
          odd_team_mode: "bye",
          seed: 1,
          revision: 3,
          status: "draft",
          published_version: 0,
          published_at: null,
          published_revision: 0,
        },
      ],
      schedule_days: [
        { day_index: 1, date: "2027-04-10", start_time: "09:00:00", target_end_time: null, round_count: 80, category_ids: null },
      ],
      schedule_breaks: [],
      matches,
    });
    vi.mocked(createServerSupabase).mockResolvedValue(client as never);
    vi.mocked(requireTournamentManager).mockResolvedValue({
      user: {} as never,
      tournament: {
        id: "11111111-1111-4111-8111-111111111111",
        name: "T",
        slug: "t",
        status: "registration_closed",
        starts_on: "2027-04-10",
        ends_on: "2027-04-10",
        settings: { ruptures: 0, storyChallenge: false },
      } as never,
    });

    const ctx = await loadScheduleContext("11111111-1111-4111-8111-111111111111");
    expect(ctx.teams).toHaveLength(1200);
    expect(ctx.draft?.matches).toHaveLength(2400);
    expect(new Set(ctx.draft?.matches.map((m) => `${m.round}|${m.workshopId}`)).size).toBe(2400);
    expect(calls.filter((c) => c.table === "matches").length).toBeGreaterThanOrEqual(3);
  });
});
