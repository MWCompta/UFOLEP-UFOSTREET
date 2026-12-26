import type { GamificationInput, GamificationResult, GamificationSlot } from "@/domain/gamification/types";
import { UFOSTREET_DEFAULT_RULES, type ScoringRule } from "@/domain/scoring/rules";

export type SlotKey = `r${number}` | `b${number}`;

export type FixtureSpec = {
  teams: { id: string; group?: string }[];
  slots: SlotKey[];
  matches: { slot: SlotKey; workshop: string; teams: string[] }[];
  results: {
    slot: SlotKey;
    workshop: string;
    outcomes: Record<string, "W" | "D" | "L" | "N">;
    goals?: Record<string, number>;
    forfeit?: string[];
  }[];
  closed?: boolean;
  closedWorkshops?: string[];
  status?: Record<string, "confirmed" | "present" | "forfeit">;
};

const versus = UFOSTREET_DEFAULT_RULES.versus as Extract<ScoringRule, { type: "versus" }>;
const OUTCOMES = { W: "win", D: "draw", L: "loss", N: "none" } as const;
const POINTS = { win: versus.win, draw: versus.draw, loss: versus.loss, none: 0 };

/** « r2 » : tour 2 ; « b1 » : pause de rupture 1. */
function parseSlot(key: SlotKey) {
  const n = Number(key.slice(1));
  const rotation = key.startsWith("r");
  return {
    phase: rotation ? ("rotation" as const) : ("rupture" as const),
    round: rotation ? n : null,
    breakIndex: rotation ? null : n,
  };
}

/** Entrée de gamification d'un tournoi d'un seul jour, un créneau toutes les dix minutes. */
export function buildInput(spec: FixtureSpec): GamificationInput {
  const groupOf = new Map(spec.teams.map((t) => [t.id, t.group ?? "g1"]));
  const groups = [...new Set(groupOf.values())];
  const categories = groups.map((g) => ({ id: `c-${g}`, groupId: g }));
  const start = (i: number) => new Date(Date.UTC(2027, 5, 5, 8, i * 10)).toISOString();

  const slots: GamificationSlot[] = spec.slots.map((key, i) => {
    const { round, breakIndex } = parseSlot(key);
    return { dayIndex: 0, kind: round === null ? "break" : "round", round, breakIndex, start: start(i) };
  });
  const matches = spec.matches.map((m) => ({
    ...parseSlot(m.slot),
    workshopId: m.workshop,
    groupId: groupOf.get(m.teams[0])!,
    teamIds: m.teams,
  }));
  const results: GamificationResult[] = spec.results.map((r) => {
    const ids = Object.keys(r.outcomes);
    return {
      ...parseSlot(r.slot),
      workshopId: r.workshop,
      groupId: groupOf.get(ids[0])!,
      teams: ids.map((teamId) => {
        const forfeit = r.forfeit?.includes(teamId) ?? false;
        const outcome = OUTCOMES[r.outcomes[teamId]];
        const goalsFor = r.goals?.[teamId] ?? null;
        const other = ids.find((id) => id !== teamId);
        const goalsAgainst = other === undefined ? null : (r.goals?.[other] ?? null);
        return { teamId, outcome, goalsFor, goalsAgainst, forfeit, points: POINTS[outcome], score: goalsFor, card: null };
      }),
    };
  });

  const teams = spec.teams.map((t) => ({ teamId: t.id, categoryId: `c-${groupOf.get(t.id)}` }));
  const days = [{ dayIndex: 0, categoryIds: null }];
  const workshops = [...new Set(spec.matches.map((m) => m.workshop))];

  return {
    snapshot: { slots, matches, teams, categories, days, workshops: workshops.map((id) => ({ id, label: id })) },
    standings: {
      days,
      rounds: slots.flatMap((s, i) => (s.round === null ? [] : [{ round: s.round, dayIndex: 0, start: s.start, end: start(i + 1) }])),
      matches: matches.map((m) => ({
        phase: m.phase,
        round: m.round,
        groupId: m.groupId,
        teams: m.teamIds.map((teamId) => ({ teamId })),
      })),
      teams: spec.teams.map((t, i) => ({ teamId: t.id, number: i + 1, name: t.id, categoryId: `c-${groupOf.get(t.id)}` })),
      categories: categories.map((c) => ({ ...c, label: c.id })),
    },
    results: {
      results,
      story: [],
      teamStatus: { ...Object.fromEntries(spec.teams.map((t) => [t.id, "present" as const])), ...spec.status },
      forfeitSince: {},
      draws: {},
      classicWorkshopIds: [],
      tieBreakers: ["points"],
      bonus: {},
    },
    live: { launched: [], delays: [], closedWorkshopIds: spec.closedWorkshops ?? [] },
    presence: null,
    scoredWorkshopIds: workshops,
    closed: spec.closed ?? false,
  };
}
