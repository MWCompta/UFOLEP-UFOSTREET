import { beforeAll, describe, expect, it } from "vitest";
import { buildBracket } from "@/domain/finals/bracket";
import { buildSnapshot } from "@/domain/schedule/snapshot";
import type { ScheduleDraft } from "@/domain/schedule/types";
import { beginAsUser, createUser, db, expectDenied, expectRaise } from "./harness";

// Clôture du tournoi (migration 20261226001600_closure) : gel du classement d'un tournoi
// terminé, correction avec motif (correct_closed_*), qualification nationale.

type Fixtures = {
  manager54: string;
  c54: string;
  programId: string;
  seasonId: string;
  classicActivity: string;
};

type Seeded = {
  id: string;
  slug: string;
  mixte: string;
  feminine: string;
  /** 8 équipes Mixte (m[0..3] qualifiées en phase finale), 4 Féminine. */
  m: string[];
  w: string[];
  /** Féminine refusée (n'a pas pris part au tournoi). */
  rejected: string;
  /** Rencontres préliminaires : Mixte m0–m1 (catégorie qualifiée), Féminine w0–w1 (saisie, carte de w0). */
  mixteMatch: string;
  femMatch: string;
  /** Féminine w2–w3, sans résultat. */
  femOpen: string;
  /** Demi-finale 1 Mixte, terminée. */
  semi: { id: string; teamA: string; teamB: string };
};

let f: Fixtures;

async function one<T>(sql: string, params: unknown[] = []): Promise<T> {
  return (await db.query<T>(sql, params))[0];
}

async function callAs<T>(userId: string | null, sql: string, params: unknown[] = []): Promise<T[]> {
  const tx = await beginAsUser(userId);
  try {
    const rows = await tx.q<T>(sql, params);
    await tx.commit();
    return rows;
  } finally {
    await tx.rollback();
  }
}

type Entry = {
  teamId: string;
  score: number;
  points: number;
  outcome: string;
  goalsFor: number;
  goalsAgainst: number;
  forfeit: boolean;
  card: string | null;
  coachDuelWon?: boolean | null;
};

/** Duel a–b avec score : points 4 / 2 / 1. */
function duel(a: string, b: string, sa: number, sb: number, cards: { a?: string | null; b?: string | null } = {}): Entry[] {
  const res = (x: number, y: number) => (x > y ? ["win", 4] : x === y ? ["draw", 2] : ["loss", 1]) as [string, number];
  const [oa, pa] = res(sa, sb);
  const [ob, pb] = res(sb, sa);
  return [
    { teamId: a, score: sa, points: pa, outcome: oa, goalsFor: sa, goalsAgainst: sb, forfeit: false, card: cards.a ?? null },
    { teamId: b, score: sb, points: pb, outcome: ob, goalsFor: sb, goalsAgainst: sa, forfeit: false, card: cards.b ?? null },
  ];
}

/** a forfait, b gagne. */
function forfeit(a: string, b: string, cards: { a?: string | null; b?: string | null } = {}): Entry[] {
  return [
    { teamId: a, score: 0, points: 0, outcome: "loss", goalsFor: 0, goalsAgainst: 3, forfeit: true, card: cards.a ?? null },
    { teamId: b, score: 3, points: 4, outcome: "win", goalsFor: 3, goalsAgainst: 0, forfeit: false, card: cards.b ?? null },
  ];
}

const SAVE = "select public.save_match_result($1, $2, $3, $4) v";
const CORRECT = "select public.correct_closed_match_result($1, $2, $3, $4) v";
const CORRECT_PERIOD = "select public.correct_closed_final_period($1, $2, $3, $4, $5, $6)";
const CORRECT_FORFEIT = "select public.correct_closed_final_forfeit($1, $2, $3)";
const CONFIRM = "select public.confirm_national_qualification($1, $2, $3, $4, $5)";
const CANCEL = "select public.cancel_national_qualification($1, $2)";

const save = async (userId: string, matchId: string, expected: number, teams: unknown, reason: string | null = null) =>
  (await callAs<{ v: number }>(userId, SAVE, [matchId, expected, JSON.stringify(teams), reason]))[0].v;
const correct = async (userId: string, matchId: string, expected: number, teams: unknown, reason: string | null) =>
  (await callAs<{ v: number }>(userId, CORRECT, [matchId, expected, JSON.stringify(teams), reason]))[0].v;
const version = async (matchId: string) =>
  (await one<{ v: number } | undefined>("select version v from match_results where match_id = $1", [matchId]))?.v ?? 0;
const setStatus = (s: Seeded, status: string) => db.query("update tournaments set status = $2 where id = $1", [s.id, status]);

const hex64 = () => (crypto.randomUUID() + crypto.randomUUID()).replace(/-/g, "");

/** Accès staff actif (jeton + session anonyme), inséré directement. */
async function staff(s: Seeded, role: string): Promise<string> {
  const u = await createUser({ anonymous: true });
  const tok = await one<{ id: string }>(
    `insert into staff_tokens (tournament_id, token_hash, label, staff_role, workshop_ids, expires_at)
     values ($1, $2, 'Accès', $3, '{}', now() + interval '1 day') returning id`,
    [s.id, hex64(), role],
  );
  await db.query("insert into staff_grants (token_id, user_id, display_name) values ($1, $2, 'Samir')", [tok.id, u]);
  return u;
}

/**
 * Tournoi publié (catégories seules) : Mixte (8 équipes) qualifiée en demi-finales
 * (m0..m3), demi-finale 1 terminée ; Féminine (4 équipes) : rencontre w0–w1 saisie
 * (carte « cheh » pour w0), w2–w3 sans résultat. Statut final : `status` (défaut finished).
 */
async function seed(status = "finished"): Promise<Seeded> {
  const day = "2030-06-20";
  const settings = {
    registration: {
      online: true, closesAt: null, maxTeams: null, waitlist: true, minPlayers: 3, maxPlayers: 8,
      requireImageConsent: false, requireAffiliation: false, requireReferentPhone: false,
    },
    defaultDurationMinutes: 10, ruptures: 0, storyChallenge: true, coachCards: true, forfeitPoints: 0,
    tieBreakers: ["points", "draw"],
  };
  const finals = {
    format: "semis", qualifiers: null, seeding: "ranking", thirdPlace: false, placementMatches: false,
    tieBreak: "sudden_death",
  };
  const slug = `c-${crypto.randomUUID().slice(0, 12)}`;
  const t = await one<{ id: string }>(
    `insert into tournaments (committee_id, program_id, season_id, slug, name, event_type,
       starts_on, ends_on, settings, finals, status)
     values ($1, $2, $3, $4, 'Tournoi clôture', 'rdv', $5, $5, $6, $7, 'registration_closed')
     returning id`,
    [f.c54, f.programId, f.seasonId, slug, day, JSON.stringify(settings), JSON.stringify(finals)],
  );
  const cat = async (label: string, order: number) =>
    (
      await one<{ id: string }>(
        "insert into tournament_categories (tournament_id, label, sort_order) values ($1, $2, $3) returning id",
        [t.id, label, order],
      )
    ).id;
  const mixte = await cat("Mixte", 0);
  const feminine = await cat("Féminine", 1);
  const ws = async (label: string) =>
    (
      await one<{ id: string }>(
        `insert into workshops (tournament_id, activity_id, label, location_label, rule, duration_minutes, in_rotation)
         values ($1, $2, $3, 'Terrain 1', '{"type":"versus"}', 10, true) returning id`,
        [t.id, f.classicActivity, label],
      )
    ).id;
  const w1 = await ws("Foot");
  const w2 = await ws("Basket");
  let number = 0;
  const team = async (categoryId: string, teamStatus = "confirmed") =>
    (
      await one<{ id: string }>(
        `insert into teams (tournament_id, category_id, number, name, referent_name, referent_email, status, registered_via)
         values ($1, $2, $3, $4, 'Sam Durand', 'sam@example.org', $5, 'online') returning id`,
        [t.id, categoryId, ++number, `Équipe ${number} ${crypto.randomUUID().slice(0, 6)}`, teamStatus],
      )
    ).id;
  const m: string[] = [];
  for (let i = 0; i < 8; i++) m.push(await team(mixte));
  const w: string[] = [];
  for (let i = 0; i < 4; i++) w.push(await team(feminine));
  const rejected = await team(feminine, "rejected");

  const pair = (x: string, y: string) => [
    { teamId: x, position: 1 },
    { teamId: y, position: 2 },
  ];
  const draft: ScheduleDraft = {
    settings: { scenario: "single_day", oddTeamMode: "bye", seed: 1 },
    roundMinutes: 10,
    days: [{ dayIndex: 1, date: day, startTime: "09:00", targetEndTime: null, roundCount: 2, categoryIds: null }],
    breaks: [],
    matches: [
      { phase: "rotation", round: 1, workshopId: w1, groupId: mixte, teams: pair(m[0], m[1]) },
      { phase: "rotation", round: 1, workshopId: w2, groupId: feminine, teams: pair(w[0], w[1]) },
      { phase: "rotation", round: 2, workshopId: w2, groupId: feminine, teams: pair(w[2], w[3]) },
    ],
  };
  await callAs(f.manager54, "select public.save_schedule($1, 0, $2)", [t.id, JSON.stringify(draft)]);
  const wref = (id: string, label: string) => ({
    id, label, locationLabel: "Terrain 1", ruleType: "versus", durationMinutes: 10, inRotation: true,
    isRupture: false, ruptureFormat: "together" as const,
  });
  const allTeams = [...m.map((id) => [id, mixte]), ...w.map((id) => [id, feminine])];
  const snapshot = buildSnapshot(draft, {
    tournament: { id: t.id, name: "Tournoi clôture", slug, startsOn: day, endsOn: day },
    teams: allTeams.map(([id, categoryId], i) => ({
      id, number: i + 1, name: `Équipe ${i + 1}`, categoryId, groupId: categoryId, status: "confirmed",
    })),
    workshops: [wref(w1, "Foot"), wref(w2, "Basket")],
    categories: [
      { id: mixte, label: "Mixte", sortOrder: 0 },
      { id: feminine, label: "Féminine", sortOrder: 1 },
    ],
    groups: [],
    generatedAt: new Date().toISOString(),
  });
  snapshot.teams = allTeams.map(([id, categoryId], i) => ({ teamId: id, number: i + 1, name: `Équipe ${i + 1}`, categoryId }));
  await callAs(f.manager54, "select public.publish_schedule($1, 1, $2)", [t.id, JSON.stringify(snapshot)]);
  await db.query("update tournaments set status = 'in_progress' where id = $1", [t.id]);
  const rows = await db.query<{ id: string; round: number; workshop_id: string }>(
    "select id, round, workshop_id from matches where tournament_id = $1",
    [t.id],
  );
  const mixteMatch = rows.find((r) => r.workshop_id === w1)!.id;
  const femMatch = rows.find((r) => r.workshop_id === w2 && r.round === 1)!.id;
  const femOpen = rows.find((r) => r.workshop_id === w2 && r.round === 2)!.id;

  await save(f.manager54, mixteMatch, 0, duel(m[0], m[1], 2, 0));
  await save(f.manager54, femMatch, 0, duel(w[0], w[1], 2, 1, { a: "cheh" }));

  const semis = JSON.stringify(buildBracket("semis", 4, { thirdPlace: false, placementMatches: false }));
  await callAs(f.manager54, "select public.final_qualify($1, $2, $3, $4)", [t.id, mixte, [m[0], m[1], m[2], m[3]], semis]);
  const semi = await one<{ id: string; team_a: string; team_b: string }>(
    "select id, team_a, team_b from final_matches where tournament_id = $1 order by idx limit 1",
    [t.id],
  );
  const periods = await db.query<{ idx: number }>("select idx from final_periods where match_id = $1 order by idx", [
    semi.id,
  ]);
  for (const p of periods) {
    await callAs(f.manager54, "select public.final_save_period($1, $2, $3, $4, null, null)", [
      semi.id,
      p.idx,
      p.idx === 0 ? 3 : 0,
      p.idx === 0 ? 1 : 0,
    ]);
  }
  await callAs(f.manager54, "select public.final_finish($1, null, null, null, null)", [semi.id]);

  const s: Seeded = {
    id: t.id,
    slug,
    mixte,
    feminine,
    m,
    w,
    rejected,
    mixteMatch,
    femMatch,
    femOpen,
    semi: { id: semi.id, teamA: semi.team_a, teamB: semi.team_b },
  };
  if (status !== "in_progress") await setStatus(s, "finished");
  if (status === "archived") await setStatus(s, "archived");
  return s;
}

beforeAll(async () => {
  const c54 = (await one<{ id: string }>("select id from committees where code = '54'")).id;
  const programId = (await one<{ id: string }>("select id from programs where slug = 'ufostreet'")).id;
  const seasonId = (await one<{ id: string }>("select id from seasons where is_current")).id;
  const classicActivity = (
    await one<{ id: string }>(
      "select id from activities where program_id = $1 and family_id = 'classic' limit 1",
      [programId],
    )
  ).id;
  const manager54 = await createUser();
  await db.query("insert into role_assignments (user_id, role, committee_id) values ($1, 'tournament_manager', $2)", [
    manager54,
    c54,
  ]);
  f = { manager54, c54, programId, seasonId, classicActivity };
});

describe("gel du classement", () => {
  /** Équipe sans rencontre (la refusée) : bonus, statut, catégorie, suppression. */
  const teamWrites = (s: Seeded, categoryId: string) => [
    () => callAs(f.manager54, "update teams set bonus_points = 2 where id = $1", [s.rejected]),
    () => callAs(f.manager54, "select public.set_team_status($1, 'forfeit')", [s.rejected]),
    () => callAs(f.manager54, "update teams set category_id = $2 where id = $1", [s.rejected, categoryId]),
    () => callAs(f.manager54, "delete from teams where id = $1", [s.rejected]),
  ];
  const newCategory = async (s: Seeded) =>
    (
      await one<{ id: string }>(
        "insert into tournament_categories (tournament_id, label, sort_order) values ($1, 'U18', 2) returning id",
        [s.id],
      )
    ).id;

  it("tournoi terminé : bonus, statut, catégorie et suppression d'équipe refusés (TOURNAMENT_FINISHED)", async () => {
    const s = await seed();
    for (const write of teamWrites(s, await newCategory(s))) await expectRaise(write(), "TOURNAMENT_FINISHED");
    // Statut confirmée → présente aussi : tout changement de statut est figé.
    await expectRaise(callAs(f.manager54, "select public.set_team_status($1, 'present')", [s.w[2]]), "TOURNAMENT_FINISHED");
    expect(
      await one("select bonus_points, status, category_id from teams where id = $1", [s.rejected]),
    ).toEqual({ bonus_points: 0, status: "rejected", category_id: s.feminine });
    // Archivé : figé aussi.
    await setStatus(s, "archived");
    for (const write of teamWrites(s, s.mixte)) await expectRaise(write(), "TOURNAMENT_FINISHED");
  });

  it("tournoi terminé : coordonnées des joueur·ses et tirage au sort permis ; 11 Story et saisie fermées", async () => {
    const s = await seed();
    const player = await one<{ id: string }>(
      `insert into players (team_id, last_name, first_name, birth_date, street, postal_code, city, parental_consent, image_consent)
       values ($1, 'Martin', 'Lina', '2014-05-12', 'rue des Lilas', '54000', 'Nancy', true, true) returning id`,
      [s.w[0]],
    );
    await callAs(f.manager54, "update players set city = 'Metz' where id = $1", [player.id]);
    expect(await one("select city from players where id = $1", [player.id])).toEqual({ city: "Metz" });
    await callAs(f.manager54, "select public.set_tie_draw($1, $2, $3)", [s.id, s.feminine, [s.w[1], s.w[0]]]);
    expect(await db.query("select 1 from tie_draws where tournament_id = $1", [s.id])).toHaveLength(1);
    await expectRaise(
      callAs(f.manager54, "select public.save_story_result($1, $2, true, 3)", [s.id, s.w[0]]),
      "RESULTS_CLOSED",
    );
    await expectRaise(save(f.manager54, s.femOpen, 0, duel(s.w[2], s.w[3], 1, 0)), "RESULTS_CLOSED");
  });

  it("tournoi en cours : les mêmes écritures d'équipe restent permises", async () => {
    const s = await seed("in_progress");
    for (const write of teamWrites(s, await newCategory(s))) await write();
    expect(await db.query("select 1 from teams where id = $1", [s.rejected])).toEqual([]);
  });
});

describe("correct_closed_match_result", () => {
  it("motif vide ou absent : CORRECTION_REASON_REQUIRED", async () => {
    const s = await seed();
    for (const reason of [null, "", "   "]) {
      await expectRaise(correct(f.manager54, s.femMatch, 1, duel(s.w[0], s.w[1], 0, 1, { a: "cheh" }), reason), "CORRECTION_REASON_REQUIRED");
    }
  });

  it("tournoi en cours ou archivé : CORRECTION_NOT_FINISHED", async () => {
    for (const status of ["in_progress", "archived"]) {
      const s = await seed(status);
      await expectRaise(
        correct(f.manager54, s.femMatch, 1, duel(s.w[0], s.w[1], 0, 1, { a: "cheh" }), "Erreur de saisie"),
        "CORRECTION_NOT_FINISHED",
      );
    }
  });

  it("table de marque (staff non chargé) ou rencontre inconnue : FORBIDDEN", async () => {
    const s = await seed();
    const table = await staff(s, "scorekeeper");
    await expectRaise(
      correct(table, s.femMatch, 1, duel(s.w[0], s.w[1], 0, 1, { a: "cheh" }), "Erreur de saisie"),
      "FORBIDDEN",
    );
    await expectRaise(correct(f.manager54, crypto.randomUUID(), 1, [], "Erreur de saisie"), "FORBIDDEN");
    const outsider = await createUser();
    await expectRaise(
      correct(outsider, s.femMatch, 1, duel(s.w[0], s.w[1], 0, 1, { a: "cheh" }), "Erreur de saisie"),
      "FORBIDDEN",
    );
  });

  it("chargé avec motif : score enregistré, correction tracée ; passage à forfait permis", async () => {
    const s = await seed();
    expect(await correct(f.manager54, s.femMatch, 1, duel(s.w[0], s.w[1], 0, 1, { a: "cheh" }), " Erreur de saisie ")).toBe(2);
    expect(await one("select score from match_result_teams where match_id = $1 and team_id = $2", [s.femMatch, s.w[1]])).toEqual({
      score: 1,
    });
    const rows = await db.query<{ author: string; reason: string }>(
      "select author, reason from result_corrections where match_id = $1 order by at, id",
      [s.femMatch],
    );
    expect(rows).toEqual([{ author: f.manager54, reason: "Erreur de saisie" }]);
    // Résultat → forfait.
    expect(await correct(f.manager54, s.femMatch, 2, forfeit(s.w[1], s.w[0], { b: "cheh" }), "Forfait oublié")).toBe(3);
    expect(await one("select status from matches where id = $1", [s.femMatch])).toEqual({ status: "forfeit" });
    // Première saisie d'une rencontre restée sans résultat : tracée aussi (avant null).
    expect(await correct(f.manager54, s.femOpen, 0, duel(s.w[2], s.w[3], 1, 0), "Feuille retrouvée")).toBe(1);
    expect(
      await db.query("select before, reason from result_corrections where match_id = $1", [s.femOpen]),
    ).toEqual([{ before: null, reason: "Feuille retrouvée" }]);
    // Audit du résultat inchangé (identifiants seulement).
    expect(
      await one("select count(*)::int n from audit_log where action = 'result.saved' and entity_id = $1", [s.femMatch]),
    ).toEqual({ n: 3 });
  });

  it("carte coach différente de celle enregistrée : CORRECTION_CARDS_LOCKED", async () => {
    const s = await seed();
    // Carte retirée, carte ajoutée, carte changée.
    for (const cards of [{}, { a: "cheh", b: "double_point" }, { a: "double_point" }]) {
      await expectRaise(
        correct(f.manager54, s.femMatch, 1, duel(s.w[0], s.w[1], 0, 1, cards), "Erreur de saisie"),
        "CORRECTION_CARDS_LOCKED",
      );
    }
    // Rencontre sans résultat : aucune carte possible.
    await expectRaise(
      correct(f.manager54, s.femOpen, 0, duel(s.w[2], s.w[3], 1, 0, { a: "cheh" }), "Erreur de saisie"),
      "CORRECTION_CARDS_LOCKED",
    );
    expect(await version(s.femMatch)).toBe(1);
  });

  it("identifiant d'équipe malformé : RESULT_INVALID (pas d'erreur de conversion non traduite)", async () => {
    const s = await seed();
    const teams = duel(s.w[0], s.w[1], 0, 1, { a: "cheh" }).map((t, i) => (i === 1 ? { ...t, teamId: "pas-un-uuid" } : t));
    await expectRaise(correct(f.manager54, s.femMatch, 1, teams, "Erreur de saisie"), "RESULT_INVALID");
  });

  it("réglage de correction lié au tournoi : posé pour un autre tournoi, la saisie reste fermée", async () => {
    const s = await seed();
    const other = await seed();
    const tx = await beginAsUser(f.manager54);
    try {
      await tx.q("select set_config('ufostreet.closed_correction', $1, true)", [other.id]);
      await expectRaise(tx.q(SAVE, [s.femOpen, 0, JSON.stringify(duel(s.w[2], s.w[3], 1, 0)), "x"]), "RESULTS_CLOSED");
    } finally {
      await tx.rollback();
    }
    const tx2 = await beginAsUser(f.manager54);
    try {
      await tx2.q("select set_config('ufostreet.closed_correction', 'on', true)");
      await expectRaise(tx2.q(SAVE, [s.femOpen, 0, JSON.stringify(duel(s.w[2], s.w[3], 1, 0)), "x"]), "RESULTS_CLOSED");
    } finally {
      await tx2.rollback();
    }
  });

  it("rencontre préliminaire d'une catégorie qualifiée : CATEGORY_QUALIFIED (comme en cours de tournoi)", async () => {
    const s = await seed();
    await expectRaise(
      correct(f.manager54, s.mixteMatch, 1, duel(s.m[0], s.m[1], 0, 2), "Erreur de saisie"),
      "CATEGORY_QUALIFIED",
    );
  });

  it("le droit d'écriture ne fuit pas : save_match_result reste RESULTS_CLOSED, même transaction ou nouvelle", async () => {
    const s = await seed();
    const tx = await beginAsUser(f.manager54);
    try {
      await tx.q(CORRECT, [s.femMatch, 1, JSON.stringify(duel(s.w[0], s.w[1], 0, 1, { a: "cheh" })), "Erreur de saisie"]);
      expect(await tx.q("select current_setting('ufostreet.closed_correction', true) v")).toEqual([{ v: "off" }]);
      await expectRaise(tx.q(SAVE, [s.femOpen, 0, JSON.stringify(duel(s.w[2], s.w[3], 1, 0)), null]), "RESULTS_CLOSED");
    } finally {
      await tx.rollback();
    }
    await correct(f.manager54, s.femMatch, 1, duel(s.w[0], s.w[1], 0, 1, { a: "cheh" }), "Erreur de saisie");
    // Nouvelle transaction : réglage absent, saisie directe fermée.
    await expectRaise(save(f.manager54, s.femOpen, 0, duel(s.w[2], s.w[3], 1, 0)), "RESULTS_CLOSED");
    await expectRaise(save(f.manager54, s.femMatch, 2, duel(s.w[0], s.w[1], 3, 1, { a: "cheh" }), "x"), "RESULTS_CLOSED");
    // Réglage absent (null), ou vide sur une connexion qui l'a déjà vu : jamais « on ».
    const [{ v }] = await callAs<{ v: string | null }>(
      f.manager54,
      "select current_setting('ufostreet.closed_correction', true) v",
    );
    expect([null, ""]).toContain(v);
  });
});

describe("correct_closed_final_period / correct_closed_final_forfeit", () => {
  it("chargé avec motif sur un tournoi terminé : accepté et tracé ; sans motif : CORRECTION_REASON_REQUIRED", async () => {
    const s = await seed();
    await expectRaise(
      callAs(f.manager54, CORRECT_PERIOD, [s.semi.id, 0, 4, 1, null, null]),
      "CORRECTION_REASON_REQUIRED",
    );
    await expectRaise(callAs(f.manager54, CORRECT_FORFEIT, [s.semi.id, s.semi.teamA, " "]), "CORRECTION_REASON_REQUIRED");
    await callAs(f.manager54, CORRECT_PERIOD, [s.semi.id, 0, 4, 1, null, "Erreur de saisie"]);
    expect(await one("select score_a, score_b from final_periods where match_id = $1 and idx = 0", [s.semi.id])).toEqual({
      score_a: 4,
      score_b: 1,
    });
    await callAs(f.manager54, CORRECT_FORFEIT, [s.semi.id, s.semi.teamA, "Forfait oublié"]);
    expect(await one("select winner, decided_by from final_matches where id = $1", [s.semi.id])).toEqual({
      winner: s.semi.teamB,
      decided_by: "forfeit",
    });
    expect(
      await db.query<{ reason: string }>("select reason from final_corrections where match_id = $1 order by at, id", [
        s.semi.id,
      ]),
    ).toEqual([{ reason: "Erreur de saisie" }, { reason: "Forfait oublié" }]);
    // Saisie directe toujours fermée après coup.
    await expectRaise(
      callAs(f.manager54, "select public.final_save_period($1, 0, 5, 1, null, 'x')", [s.semi.id]),
      "RESULTS_CLOSED",
    );
  });

  it("correction qui laisse une rencontre terminée sans vainqueur : CORRECTION_FINAL_UNDECIDED, rien d'écrit", async () => {
    const s = await seed();
    // Demi-finale gagnée 3–1 (période 0), mort subite : 1–1 n'a plus de vainqueur.
    await expectRaise(
      callAs(f.manager54, CORRECT_PERIOD, [s.semi.id, 0, 1, 1, null, "Erreur de saisie"]),
      "CORRECTION_FINAL_UNDECIDED",
    );
    expect(await one("select score_a, score_b from final_periods where match_id = $1 and idx = 0", [s.semi.id])).toEqual({
      score_a: 3,
      score_b: 1,
    });
    expect(await one("select done, winner from final_matches where id = $1", [s.semi.id])).toEqual({
      done: true,
      winner: s.semi.teamA,
    });
    expect(await db.query("select 1 from final_corrections where match_id = $1", [s.semi.id])).toEqual([]);
  });

  it("table de marque : FORBIDDEN ; tournoi en cours ou archivé : CORRECTION_NOT_FINISHED", async () => {
    const s = await seed();
    const table = await staff(s, "scorekeeper");
    await expectRaise(callAs(table, CORRECT_PERIOD, [s.semi.id, 0, 4, 1, null, "Erreur"]), "FORBIDDEN");
    await expectRaise(callAs(table, CORRECT_FORFEIT, [s.semi.id, s.semi.teamA, "Erreur"]), "FORBIDDEN");
    for (const status of ["in_progress", "archived"]) {
      const o = await seed(status);
      await expectRaise(callAs(f.manager54, CORRECT_PERIOD, [o.semi.id, 0, 4, 1, null, "Erreur"]), "CORRECTION_NOT_FINISHED");
      await expectRaise(callAs(f.manager54, CORRECT_FORFEIT, [o.semi.id, o.semi.teamA, "Erreur"]), "CORRECTION_NOT_FINISHED");
    }
  });
});

describe("qualification nationale", () => {
  const rows = (s: Seeded) =>
    db.query("select category_id, team_id, designated, reason, decided_by from national_qualifications where tournament_id = $1", [
      s.id,
    ]);

  it("équipe d'une autre catégorie, d'un autre tournoi ou refusée : QUALIFICATION_INVALID_TEAM", async () => {
    const s = await seed();
    const other = await seed();
    for (const team of [s.m[0], s.rejected, other.w[0]]) {
      await expectRaise(callAs(f.manager54, CONFIRM, [s.id, s.feminine, team, false, null]), "QUALIFICATION_INVALID_TEAM");
    }
  });

  it("équipe désignée sans motif : QUALIFICATION_REASON_REQUIRED", async () => {
    const s = await seed();
    for (const reason of [null, "  "]) {
      await expectRaise(callAs(f.manager54, CONFIRM, [s.id, s.feminine, s.w[1], true, reason]), "QUALIFICATION_REASON_REQUIRED");
    }
  });

  it("tournoi en cours ou archivé : QUALIFICATION_CLOSED ; staff non chargé : FORBIDDEN", async () => {
    for (const status of ["in_progress", "archived"]) {
      const s = await seed(status);
      await expectRaise(callAs(f.manager54, CONFIRM, [s.id, s.feminine, s.w[0], false, null]), "QUALIFICATION_CLOSED");
      await expectRaise(callAs(f.manager54, CANCEL, [s.id, s.feminine]), "QUALIFICATION_CLOSED");
    }
    const s = await seed();
    const table = await staff(s, "scorekeeper");
    await expectRaise(callAs(table, CONFIRM, [s.id, s.feminine, s.w[0], false, null]), "FORBIDDEN");
    await expectRaise(callAs(table, CANCEL, [s.id, s.feminine]), "FORBIDDEN");
  });

  it("confirmation remplacée par une seconde, annulation, journal par identifiants, lecture publique", async () => {
    const s = await seed("in_progress");
    // Forfait : a pris part au tournoi.
    await callAs(f.manager54, "select public.set_team_status($1, 'forfeit')", [s.w[1]]);
    await setStatus(s, "finished");
    const pub = async (slug: string) =>
      (await callAs<{ p: unknown }>(null, "select public.public_national_qualifications($1) p", [slug]))[0].p;
    const inProgress = await seed("in_progress");
    expect(await pub(inProgress.slug)).toEqual([]);
    expect(await pub("inconnu")).toEqual([]);

    await callAs(f.manager54, CONFIRM, [s.id, s.feminine, s.w[0], false, null]);
    expect(await rows(s)).toEqual([
      { category_id: s.feminine, team_id: s.w[0], designated: false, reason: null, decided_by: f.manager54 },
    ]);
    // Équipe forfait désignée avec motif : remplace la première.
    await callAs(f.manager54, CONFIRM, [s.id, s.feminine, s.w[1], true, " Désistement "]);
    expect(await rows(s)).toEqual([
      { category_id: s.feminine, team_id: s.w[1], designated: true, reason: "Désistement", decided_by: f.manager54 },
    ]);
    await callAs(f.manager54, CONFIRM, [s.id, s.mixte, s.m[0], false, null]);
    const name = async (id: string) => (await one<{ name: string }>("select name from teams where id = $1", [id])).name;
    expect(await pub(s.slug)).toEqual([
      { categoryId: s.mixte, teamId: s.m[0], teamName: await name(s.m[0]) },
      { categoryId: s.feminine, teamId: s.w[1], teamName: await name(s.w[1]) },
    ]);
    // Le chargé lit la table ; anon non ; un autre utilisateur ne voit rien.
    expect(await callAs(f.manager54, "select team_id from national_qualifications where tournament_id = $1", [s.id])).toHaveLength(2);
    await expectDenied(callAs(null, "select * from national_qualifications"));
    expect(await callAs(await createUser(), "select * from national_qualifications where tournament_id = $1", [s.id])).toEqual([]);
    // Aucune écriture directe.
    await expectDenied(
      callAs(f.manager54, "delete from national_qualifications where tournament_id = $1", [s.id]),
    );

    await callAs(f.manager54, CANCEL, [s.id, s.feminine]);
    expect(await rows(s)).toEqual([
      { category_id: s.mixte, team_id: s.m[0], designated: false, reason: null, decided_by: f.manager54 },
    ]);
    // Annuler sans qualifiée : sans effet.
    await callAs(f.manager54, CANCEL, [s.id, s.feminine]);

    const audit = await db.query<{ action: string; actor_id: string; entity_id: string; details: Record<string, unknown> }>(
      `select action, actor_id, entity_id, details from audit_log
       where action like 'national_qualification_%' and details ->> 'tournament_id' = $1 order by id`,
      [s.id],
    );
    expect(audit.map((a) => a.action)).toEqual([
      "national_qualification_confirmed",
      "national_qualification_confirmed",
      "national_qualification_confirmed",
      "national_qualification_cancelled",
    ]);
    expect(audit[1]).toEqual({
      action: "national_qualification_confirmed",
      actor_id: f.manager54,
      entity_id: s.feminine,
      details: { tournament_id: s.id, category_id: s.feminine, team_id: s.w[1], designated: true },
    });
    expect(audit[3].details).toEqual({ tournament_id: s.id, category_id: s.feminine, team_id: s.w[1] });

    // Archivé : la page publique garde les qualifiées.
    await setStatus(s, "archived");
    expect(await pub(s.slug)).toHaveLength(1);
  });
});

describe("architecte", () => {
  it("corrige avec motif, décide la qualification et lit les joueur·ses (exports) comme le chargé", async () => {
    const architect = await createUser();
    await db.query("insert into role_assignments (user_id, role) values ($1, 'architect')", [architect]);
    const s = await seed();

    expect(await correct(architect, s.femMatch, 1, duel(s.w[0], s.w[1], 0, 1, { a: "cheh" }), "Erreur de saisie")).toBe(2);
    await callAs(architect, CORRECT_PERIOD, [s.semi.id, 0, 4, 1, null, "Erreur de saisie"]);
    expect(
      await db.query("select author from result_corrections where match_id = $1", [s.femMatch]),
    ).toEqual([{ author: architect }]);

    await callAs(architect, CONFIRM, [s.id, s.feminine, s.w[1], true, "Désistement"]);
    expect(
      await db.query("select team_id, decided_by from national_qualifications where tournament_id = $1", [s.id]),
    ).toEqual([{ team_id: s.w[1], decided_by: architect }]);
    await callAs(architect, CANCEL, [s.id, s.feminine]);
    expect(await db.query("select 1 from national_qualifications where tournament_id = $1", [s.id])).toEqual([]);

    // Exports Participants / Qualifiées : joueur·ses lu·es sous RLS.
    await db.query(
      `insert into players (team_id, last_name, first_name, birth_date, street, postal_code, city, parental_consent, image_consent)
       values ($1, 'Martin', 'Lina', '2014-05-12', 'rue des Lilas', '54000', 'Nancy', true, true)`,
      [s.w[0]],
    );
    const read = (userId: string) =>
      callAs<{ last_name: string }>(
        userId,
        "select p.last_name from players p join teams t on t.id = p.team_id where t.tournament_id = $1",
        [s.id],
      );
    expect(await read(architect)).toEqual([{ last_name: "Martin" }]);
    expect(await read(f.manager54)).toEqual([{ last_name: "Martin" }]);
    expect(await read(await createUser())).toEqual([]);
  });
});

describe("suppression", () => {
  it("un tournoi terminé supprimé (garde-fou des brouillons levé, purge) emporte ses équipes", async () => {
    const s = await seed();
    await callAs(f.manager54, CONFIRM, [s.id, s.feminine, s.w[0], false, null]);
    await db.query(`
      begin;
      alter table public.tournaments disable trigger tournaments_delete_guard;
      delete from public.tournaments where id = '${s.id}';
      alter table public.tournaments enable trigger tournaments_delete_guard;
      commit;
    `);
    expect(await db.query("select 1 from teams where tournament_id = $1", [s.id])).toEqual([]);
    expect(await db.query("select 1 from national_qualifications where tournament_id = $1", [s.id])).toEqual([]);
  });
});
