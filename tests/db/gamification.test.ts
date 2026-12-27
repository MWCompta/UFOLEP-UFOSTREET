import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { beginAsServiceRole, beginAsUser, createUser, db, expectRaise } from "./harness";

// Module 8 (migration 20261231002600_gamification) : figement 24 h de la liste des équipes
// retenues, contrôle de présence et retard relevés au lancement de chaque tour (déclencheur
// différé sur live_state), trophées écrits par le rôle de service, lecture publique unique.

type Fixtures = {
  c54: string;
  c57: string;
  programId: string;
  activity: string;
  manager54: string;
};

let f: Fixtures;

// Personnes reconnues par leurs clés, toutes saisons : noms propres à chaque test.
let k = "";
beforeEach(() => {
  k = Array.from(crypto.getRandomValues(new Uint8Array(6)), (x) => String.fromCharCode(97 + (x % 26))).join("");
});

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

async function asService<T>(sql: string, params: unknown[] = []): Promise<T[]> {
  const tx = await beginAsServiceRole();
  try {
    const rows = await tx.q<T>(sql, params);
    await tx.commit();
    return rows;
  } finally {
    await tx.rollback();
  }
}

async function expectCode(p: Promise<unknown>, code: string): Promise<void> {
  try {
    await p;
  } catch (err) {
    expect((err as { code?: string }).code).toBe(code);
    return;
  }
  throw new Error(`Erreur ${code} attendue, mais la requête a réussi`);
}

async function newSeason(): Promise<string> {
  return (
    await one<{ id: string }>(
      "insert into seasons (label, starts_on, ends_on) values ($1, '2059-09-01', '2060-08-31') returning id",
      [`G-${crypto.randomUUID().slice(0, 8)}`],
    )
  ).id;
}

type P = { last: string; first: string; birth: string };
type TeamSpec = { status: string; category?: string; players?: P[] };

/** Tournoi : catégories par libellé (la première par défaut), une équipe par spécification. */
async function tournament(o: {
  status: string;
  committee?: string;
  season?: string;
  startsOn?: string;
  categories?: string[];
  teams: TeamSpec[];
}): Promise<{ id: string; slug: string; cat: Record<string, string>; teams: string[] }> {
  const slug = `ga-${crypto.randomUUID().slice(0, 12)}`;
  const t = await one<{ id: string }>(
    `insert into tournaments (committee_id, program_id, season_id, slug, name, event_type,
       starts_on, ends_on, settings, finals, status)
     values ($1, $2, coalesce($3, (select id from seasons where is_current)), $4, 'Tournoi défis', 'rdv', $5, $5,
       '{}', '{"mode":"final"}', $6)
     returning id`,
    [
      o.committee ?? f.c54,
      f.programId,
      o.season ?? null,
      slug,
      o.startsOn ?? "2060-06-10",
      o.status === "archived" ? "finished" : o.status,
    ],
  );
  const cat: Record<string, string> = {};
  for (const [i, label] of (o.categories ?? ["Mixte"]).entries()) {
    cat[label] = (
      await one<{ id: string }>(
        "insert into tournament_categories (tournament_id, label, sort_order) values ($1, $2, $3) returning id",
        [t.id, label, i],
      )
    ).id;
  }
  const first = Object.values(cat)[0];
  const teams: string[] = [];
  for (const [i, spec] of o.teams.entries()) {
    const tm = await one<{ id: string }>(
      `insert into teams (tournament_id, category_id, number, name, referent_name, referent_email, status, registered_via)
       values ($1, $2, $3, $4, 'Sam Durand', 'sam@example.org', $5, 'online') returning id`,
      [t.id, spec.category ? cat[spec.category] : first, i + 1, `Équipe ${i + 1}`, spec.status],
    );
    for (const p of spec.players ?? []) {
      await db.query(
        `insert into players (team_id, last_name, first_name, birth_date, gender, street, postal_code, city,
           parental_consent, image_consent, affiliation)
         values ($1, $2, $3, $4, 'M', '1 rue', '54000', 'Nancy', true, true, 'none')`,
        [tm.id, p.last, p.first, p.birth],
      );
    }
    teams.push(tm.id);
  }
  if (o.status === "archived") await db.query("update tournaments set status = 'archived' where id = $1", [t.id]);
  return { id: t.id, slug, cat, teams };
}

const iso = (ms: number) => new Date(Math.floor(ms / 1000) * 1000).toISOString();
const H = 3_600_000;

type Entry = { dayIndex: number; kind: "round" | "rupture"; round?: number; breakIndex?: number; start: string; end: string };

/** Planning publié (écrit directement) : déroulé et jours de l'instantané. */
async function publish(
  tournamentId: string,
  // unknown[] : les tests de robustesse publient aussi des instantanés mal formés.
  o: { publishedAt: string; timeline: unknown[]; days?: unknown[] },
) {
  const days = o.days ?? [{ dayIndex: 0, categoryIds: null }];
  await db.query(
    `insert into schedules (tournament_id, scenario, round_minutes, status, published_version, published_at, published_snapshot)
     values ($1, 'single_day', 10, 'published', 1, $2, $3)`,
    [tournamentId, o.publishedAt, JSON.stringify({ days, timeline: o.timeline })],
  );
}

const round = (dayIndex: number, r: number, startMs: number, minutes = 10): Entry => ({
  dayIndex,
  kind: "round",
  round: r,
  start: iso(startMs),
  end: iso(startMs + minutes * 60_000),
});

const freeze = async () => (await one<{ n: number }>("select public.freeze_tournament_presence() n")).n;

const frozen = async (tournamentId: string) =>
  (await db.query<{ team_ids: string[] }>("select team_ids from presence_freezes where tournament_id = $1", [tournamentId]))[0]
    ?.team_ids ?? null;

const checks = (tournamentId: string) =>
  db.query<{ day_index: number; ok: boolean }>(
    "select day_index, ok from presence_checks where tournament_id = $1 order by day_index",
    [tournamentId],
  );

const delays = (tournamentId: string) =>
  db.query<{ day_index: number; round: number; seconds: number }>(
    "select day_index, round, seconds from round_launch_delays where tournament_id = $1 order by day_index, round",
    [tournamentId],
  );

const launch = (tournamentId: string, dayIndex: number, r: number) =>
  callAs(f.manager54, "select public.live_launch($1, $2, 'round', $3, null, 600, 600)", [tournamentId, dayIndex, r]);

type Gamification = {
  badges: { teamId: string; previous: number[] }[];
  scoredWorkshopIds: string[];
  freeze: { teamIds: string[] } | null;
  checks: { dayIndex: number; ok: boolean }[];
  launchDelays: { dayIndex: number; round: number; seconds: number }[];
  trophies: null | {
    teams: { teamId: string; code: string; workshopId: string | null }[];
    collective: { code: string; state: string }[];
    rarity: { scope: string; teams: number; counts: Record<string, number> };
  };
};

const gamification = async (slug: string) =>
  (await callAs<{ r: Gamification | null }>(null, "select public.public_gamification($1) r", [slug]))[0].r;

const store = (tournamentId: string, teams: unknown[], collective: unknown[]) =>
  asService("select public.store_tournament_trophies($1, $2, $3)", [
    tournamentId,
    JSON.stringify(teams),
    JSON.stringify(collective),
  ]);

const workshop = async (tournamentId: string, rule: string) =>
  (
    await one<{ id: string }>(
      `insert into workshops (tournament_id, activity_id, label, location_label, rule, duration_minutes)
       values ($1, $2, 'Atelier', 'Terrain 1', $3, 10) returning id`,
      [tournamentId, f.activity, rule],
    )
  ).id;

beforeAll(async () => {
  const c54 = (await one<{ id: string }>("select id from committees where code = '54'")).id;
  const c57 = (await one<{ id: string }>("select id from committees where code = '57'")).id;
  const programId = (await one<{ id: string }>("select id from programs where slug = 'ufostreet'")).id;
  const activity = (
    await one<{ id: string }>("select id from activities where program_id = $1 and family_id = 'classic' limit 1", [programId])
  ).id;
  const manager54 = await createUser();
  await db.query("insert into role_assignments (user_id, role, committee_id) values ($1, 'tournament_manager', $2)", [
    manager54,
    c54,
  ]);
  f = { c54, c57, programId, activity, manager54 };
});

describe("freeze_tournament_presence", () => {
  it("freeze : planning publié à T−30 h, now dans [T−24 h, T) → figé avec les équipes confirmed/present seulement", async () => {
    const t = await tournament({
      status: "registration_closed",
      teams: [{ status: "confirmed" }, { status: "present" }, { status: "pending" }, { status: "waitlisted" }, { status: "forfeit" }, { status: "rejected" }],
    });
    const T = Date.now() + 2 * H;
    await publish(t.id, { publishedAt: iso(T - 30 * H), timeline: [round(0, 2, T + 600_000), round(0, 1, T)] });
    expect(await freeze()).toBeGreaterThanOrEqual(1);
    expect([...((await frozen(t.id)) ?? [])].sort()).toEqual([t.teams[0], t.teams[1]].sort());
    // Une seconde passe ne refige pas.
    await db.query("update teams set status = 'confirmed' where id = $1", [t.teams[2]]);
    await freeze();
    expect((await frozen(t.id))?.length).toBe(2);
  });

  it("freeze : publié à T−10 h → rien ; déjà figé → rien ; T passé → rien", async () => {
    const T = Date.now() + 2 * H;
    const late = await tournament({ status: "registration_closed", teams: [{ status: "confirmed" }] });
    await publish(late.id, { publishedAt: iso(T - 10 * H), timeline: [round(0, 1, T)] });
    const already = await tournament({ status: "registration_closed", teams: [{ status: "confirmed" }] });
    await publish(already.id, { publishedAt: iso(T - 30 * H), timeline: [round(0, 1, T)] });
    await db.query("insert into presence_freezes (tournament_id, team_ids) values ($1, '{}')", [already.id]);
    const past = await tournament({ status: "in_progress", teams: [{ status: "confirmed" }] });
    await publish(past.id, { publishedAt: iso(Date.now() - 48 * H), timeline: [round(0, 1, Date.now() - H)] });
    const early = await tournament({ status: "registration_closed", teams: [{ status: "confirmed" }] });
    await publish(early.id, { publishedAt: iso(Date.now() - 48 * H), timeline: [round(0, 1, Date.now() + 30 * H)] });
    const draft = await tournament({ status: "draft", teams: [{ status: "confirmed" }] });
    await publish(draft.id, { publishedAt: iso(T - 30 * H), timeline: [round(0, 1, T)] });
    await freeze();
    expect(await frozen(late.id)).toBeNull();
    expect(await frozen(already.id)).toEqual([]);
    expect(await frozen(past.id)).toBeNull();
    expect(await frozen(early.id)).toBeNull();
    expect(await frozen(draft.id)).toBeNull();
  });

  it("freeze : tournois terminés ou archivés et instantané null exclus ; un début illisible n'arrête pas les autres", async () => {
    const T = Date.now() + 2 * H;
    const published = { publishedAt: iso(T - 30 * H), timeline: [round(0, 1, T)] };
    const finished = await tournament({ status: "finished", teams: [{ status: "present" }] });
    await publish(finished.id, published);
    // Planning publié avant l'archivage (un tournoi archivé n'est plus modifiable).
    const archived = await tournament({ status: "finished", teams: [{ status: "present" }] });
    await publish(archived.id, published);
    await db.query("update tournaments set status = 'archived' where id = $1", [archived.id]);
    const unpublished = await tournament({ status: "registration_closed", teams: [{ status: "confirmed" }] });
    await db.query(
      `insert into schedules (tournament_id, scenario, round_minutes, status, published_at, published_snapshot)
       values ($1, 'single_day', 10, 'draft', $2, null)`,
      [unpublished.id, iso(T - 30 * H)],
    );
    const broken = await tournament({ status: "registration_closed", teams: [{ status: "confirmed" }] });
    await publish(broken.id, {
      publishedAt: iso(T - 30 * H),
      timeline: [{ dayIndex: 0, kind: "round", round: 1, start: "pas une date", end: "x" }],
    });
    const fine = await tournament({ status: "registration_closed", teams: [{ status: "confirmed" }] });
    await publish(fine.id, published);
    expect(await freeze()).toBeGreaterThanOrEqual(1);
    expect(await frozen(finished.id)).toBeNull();
    expect(await frozen(archived.id)).toBeNull();
    expect(await frozen(unpublished.id)).toBeNull();
    expect(await frozen(broken.id)).toBeNull();
    expect(await frozen(fine.id)).toEqual([fine.teams[0]]);
  });

  it("freeze : tournoi dont un tour a été lancé avant l'horaire prévu → rien ; direct sans lancement → figé", async () => {
    const T = Date.now() + 2 * H;
    const published = { publishedAt: iso(T - 30 * H), timeline: [round(0, 1, T)] };
    const started = await tournament({ status: "in_progress", teams: [{ status: "present" }] });
    await publish(started.id, published);
    await db.query("insert into live_state (tournament_id, launched) values ($1, $2)", [
      started.id,
      JSON.stringify([{ kind: "round", dayIndex: 0, round: 1, breakIndex: null }]),
    ]);
    const idle = await tournament({ status: "in_progress", teams: [{ status: "present" }] });
    await publish(idle.id, published);
    await db.query("insert into live_state (tournament_id) values ($1)", [idle.id]);
    await freeze();
    expect(await frozen(started.id)).toBeNull();
    expect(await frozen(idle.id)).toEqual([idle.teams[0]]);
  });

  it("freeze : tâche planifiée toutes les heures", async () => {
    const [job] = await db.query<{ schedule: string; command: string }>(
      "select schedule, command from cron.job where jobname = 'freeze-tournament-presence'",
    );
    expect(job).toEqual({ schedule: "7 * * * *", command: "select public.freeze_tournament_presence()" });
  });
});

describe("contrôle de présence et retard au lancement", () => {
  /** Tournoi en cours, planning publié, figé avec ses équipes confirmed/present. */
  async function live(teams: TeamSpec[], o: { categories?: string[]; days?: (cat: Record<string, string>) => unknown[]; timeline?: Entry[]; frozen?: boolean } = {}) {
    const t = await tournament({ status: "in_progress", categories: o.categories, teams });
    const now = Date.now();
    await publish(t.id, {
      publishedAt: iso(now - 48 * H),
      days: o.days?.(t.cat),
      timeline: o.timeline ?? [round(0, 1, now - 60_000), round(0, 2, now + 600_000)],
    });
    if (o.frozen !== false) {
      await db.query(
        `insert into presence_freezes (tournament_id, team_ids)
         select $1, array_agg(id) from teams where tournament_id = $1 and status in ('confirmed', 'present')`,
        [t.id],
      );
    }
    return t;
  }

  it("check : lancement du tour 1 jour 0, toutes figées present → ok true ; une confirmed → ok false ; second lancement du jour → pas de 2e ligne", async () => {
    const ok = await live([{ status: "present" }, { status: "present" }, { status: "pending" }]);
    await launch(ok.id, 0, 1);
    expect(await checks(ok.id)).toEqual([{ day_index: 0, ok: true }]);
    const [d] = await db.query<{ seconds: number }>("select seconds from day_delays where tournament_id = $1 and day_index = 0", [ok.id]);
    expect(await delays(ok.id)).toEqual([{ day_index: 0, round: 1, seconds: d.seconds }]);
    expect(d.seconds).toBeGreaterThanOrEqual(55);
    expect(d.seconds).toBeLessThan(120);

    // Un retrait après le lancement ne modifie pas le contrôle ; le tour 2 relève son retard.
    await db.query("update teams set status = 'confirmed' where id = $1", [ok.teams[0]]);
    await launch(ok.id, 0, 2);
    expect(await checks(ok.id)).toEqual([{ day_index: 0, ok: true }]);
    const tour2 = (await delays(ok.id)).find((x) => x.round === 2);
    expect(tour2?.seconds).toBeLessThan(-500);
    // Relancer le tour 1 : son retard enregistré n'est pas écrasé.
    await launch(ok.id, 0, 1);
    expect((await delays(ok.id)).find((x) => x.round === 1)?.seconds).toBe(d.seconds);

    const ko = await live([{ status: "present" }, { status: "confirmed" }]);
    await launch(ko.id, 0, 1);
    expect(await checks(ko.id)).toEqual([{ day_index: 0, ok: false }]);
  });

  it("check : jour 1 limité à la catégorie U13 → seules les équipes U13 comptent", async () => {
    const now = Date.now();
    const t = await live(
      [
        { status: "present", category: "U13" },
        { status: "confirmed", category: "U11" },
      ],
      {
        categories: ["U13", "U11"],
        days: (cat) => [
          { dayIndex: 0, categoryIds: null },
          { dayIndex: 1, categoryIds: [cat.U13] },
        ],
        timeline: [round(0, 1, now - 120_000), round(1, 2, now - 60_000)],
      },
    );
    await launch(t.id, 1, 2);
    expect(await checks(t.id)).toEqual([{ day_index: 1, ok: true }]);
    await launch(t.id, 0, 1);
    expect(await checks(t.id)).toEqual([
      { day_index: 0, ok: false },
      { day_index: 1, ok: true },
    ]);
  });

  it("check : équipe figée supprimée depuis → ok false ; jour aux catégories [] → aucune équipe ne compte", async () => {
    const removed = await live([{ status: "present" }, { status: "present" }]);
    await db.query("delete from teams where id = $1", [removed.teams[1]]);
    await launch(removed.id, 0, 1);
    expect(await checks(removed.id)).toEqual([{ day_index: 0, ok: false }]);

    const none = await live([{ status: "present" }, { status: "confirmed" }], {
      days: () => [{ dayIndex: 0, categoryIds: [] }],
    });
    await launch(none.id, 0, 1);
    expect(await checks(none.id)).toEqual([{ day_index: 0, ok: true }]);
  });

  it("check : catégories du jour mal formées → lancement réussi ; non-tableau = toutes, identifiants non uuid ignorés", async () => {
    // categoryIds n'est pas un tableau : toutes les catégories jouent (l'équipe confirmed compte).
    const notArray = await live([{ status: "present" }, { status: "confirmed" }], {
      days: () => [{ dayIndex: 0, categoryIds: "U13" }, "pas un jour"],
    });
    await launch(notArray.id, 0, 1);
    expect(await checks(notArray.id)).toEqual([{ day_index: 0, ok: false }]);

    // Identifiant non uuid ignoré, sans erreur de conversion : seule la catégorie U13 joue.
    const junk = await live(
      [
        { status: "present", category: "U13" },
        { status: "confirmed", category: "U11" },
      ],
      { categories: ["U13", "U11"], days: (cat) => [{ dayIndex: 0, categoryIds: ["pas-un-uuid", 12, cat.U13] }] },
    );
    await launch(junk.id, 0, 1);
    expect(await checks(junk.id)).toEqual([{ day_index: 0, ok: true }]);
  });

  it("check : une erreur dans le déclencheur ne fait jamais échouer live_launch (aucun relevé)", async () => {
    const t = await live([{ status: "present" }]);
    // Erreur provoquée à l'écriture des deux relevés pour ce seul tournoi.
    await db.query(`alter table presence_checks add constraint gtest_fail check (tournament_id <> '${t.id}')`);
    await db.query(`alter table round_launch_delays add constraint gtest_fail check (tournament_id <> '${t.id}')`);
    try {
      await launch(t.id, 0, 1);
    } finally {
      await db.query("alter table presence_checks drop constraint gtest_fail");
      await db.query("alter table round_launch_delays drop constraint gtest_fail");
    }
    const [state] = await db.query<{ status: string; launched: unknown[] }>(
      "select status, launched from live_state where tournament_id = $1",
      [t.id],
    );
    expect(state.status).toBe("running");
    expect(state.launched).toHaveLength(1);
    expect(await checks(t.id)).toEqual([]);
    expect(await delays(t.id)).toEqual([]);
  });

  it("check : sans figement → aucune ligne (le retard est relevé quand même)", async () => {
    const t = await live([{ status: "present" }], { frozen: false });
    await launch(t.id, 0, 1);
    expect(await checks(t.id)).toEqual([]);
    expect(await delays(t.id)).toHaveLength(1);
  });
});

describe("store_tournament_trophies", () => {
  it("store_tournament_trophies : authenticated refusé (42501) ; service_role remplace les lignes", async () => {
    const t = await tournament({ status: "in_progress", teams: [{ status: "present" }, { status: "present" }] });
    const w = await workshop(t.id, '{"type":"versus"}');
    await expectCode(
      callAs(f.manager54, "select public.store_tournament_trophies($1, '[]', '[]')", [t.id]),
      "42501",
    );
    await store(
      t.id,
      [
        { teamId: t.teams[0], code: "serie", workshopId: null },
        { teamId: t.teams[0], code: "meilleure_attaque", workshopId: w },
      ],
      [{ code: "zero_forfait", state: "won" }],
    );
    await store(t.id, [{ teamId: t.teams[1], code: "invaincus", workshopId: null }], [{ code: "suspense", state: "failed" }]);
    expect(
      await db.query("select team_id, code, workshop_id from team_trophies where tournament_id = $1", [t.id]),
    ).toEqual([{ team_id: t.teams[1], code: "invaincus", workshop_id: null }]);
    expect(await db.query("select code, state from tournament_challenges where tournament_id = $1", [t.id])).toEqual([
      { code: "suspense", state: "failed" },
    ]);
  });

  it("store_tournament_trophies : équipe d'un autre tournoi → TROPHY_TEAM_INVALID", async () => {
    const t = await tournament({ status: "in_progress", teams: [{ status: "present" }] });
    const other = await tournament({ status: "in_progress", teams: [{ status: "present" }] });
    const otherWorkshop = await workshop(other.id, '{"type":"versus"}');
    await store(t.id, [{ teamId: t.teams[0], code: "serie", workshopId: null }], []);
    const invalid = async (teams: unknown[]) => {
      const tx = await beginAsServiceRole();
      try {
        await expectRaise(
          tx.q("select public.store_tournament_trophies($1, $2, '[]')", [t.id, JSON.stringify(teams)]),
          "TROPHY_TEAM_INVALID",
        );
      } finally {
        await tx.rollback();
      }
    };
    await invalid([{ teamId: other.teams[0], code: "serie", workshopId: null }]);
    await invalid([{ teamId: t.teams[0], code: "meilleure_attaque", workshopId: otherWorkshop }]);
    // Rien n'a été remplacé.
    expect(await db.query("select code from team_trophies where tournament_id = $1", [t.id])).toEqual([{ code: "serie" }]);
  });
});

describe("store_tournament_trophies (archivé)", () => {
  it("store_tournament_trophies : tournoi archivé → TROPHY_ARCHIVED, trophées inchangés", async () => {
    const t = await tournament({ status: "finished", season: await newSeason(), teams: [{ status: "present" }] });
    await store(t.id, [{ teamId: t.teams[0], code: "serie", workshopId: null }], [{ code: "zero_forfait", state: "won" }]);
    await db.query("update tournaments set status = 'archived' where id = $1", [t.id]);
    const tx = await beginAsServiceRole();
    try {
      await expectRaise(tx.q("select public.store_tournament_trophies($1, '[]', '[]')", [t.id]), "TROPHY_ARCHIVED");
    } finally {
      await tx.rollback();
    }
    expect(await db.query("select code from team_trophies where tournament_id = $1", [t.id])).toEqual([{ code: "serie" }]);
    expect(await db.query("select code from tournament_challenges where tournament_id = $1", [t.id])).toEqual([
      { code: "zero_forfait" },
    ]);
  });
});

describe("public_gamification", () => {
  it("public_gamification : draft → null ; anon lit badges [3,1] sans other_committee ni nom", async () => {
    const draft = await tournament({ status: "draft", teams: [{ status: "confirmed" }] });
    expect(await gamification(draft.slug)).toBeNull();
    expect(await gamification(`inconnu-${k}`)).toBeNull();

    const lea: P = { last: `Martin${k}`, first: "Léa", birth: "2045-04-02" };
    const tom: P = { last: `Petit${k}`, first: "Tom", birth: "2045-02-02" };
    const zoe: P = { last: `Neuf${k}`, first: "Zoé", birth: "2045-01-01" };
    await tournament({ status: "finished", startsOn: "2058-05-01", teams: [{ status: "present", players: [lea, tom] }] });
    await tournament({ status: "archived", startsOn: "2059-05-01", teams: [{ status: "present", players: [lea] }] });
    await tournament({ status: "finished", committee: f.c57, startsOn: "2059-06-01", teams: [{ status: "present", players: [lea] }] });

    const cur = await tournament({
      status: "registration_open",
      teams: [
        { status: "confirmed", players: [zoe, tom, lea] },
        { status: "pending", players: [{ ...lea, first: "Lea" }] },
        { status: "forfeit", players: [zoe] },
      ],
    });
    const versus = await workshop(cur.id, '{"type":"versus"}');
    await workshop(cur.id, '{"type":"winners","winner":3,"other":0}');
    const r = await gamification(cur.slug);
    expect(r).toEqual({
      badges: [
        { teamId: cur.teams[0], previous: [3, 1] },
        { teamId: cur.teams[2], previous: [] },
      ],
      scoredWorkshopIds: [versus],
      freeze: null,
      checks: [],
      launchDelays: [],
      trophies: null,
    });
    const text = JSON.stringify(r);
    expect(text).not.toContain(k);
    expect(text).not.toContain("otherCommittee");
  });

  it("public_gamification : figement, contrôles et retards relevés", async () => {
    const t = await tournament({ status: "in_progress", teams: [{ status: "present" }] });
    await db.query("insert into presence_freezes (tournament_id, team_ids) values ($1, $2)", [t.id, [t.teams[0]]]);
    await db.query("insert into presence_checks (tournament_id, day_index, ok) values ($1, 1, false), ($1, 0, true)", [t.id]);
    await db.query(
      "insert into round_launch_delays (tournament_id, day_index, round, seconds) values ($1, 0, 3, 420), ($1, 0, 1, -30)",
      [t.id],
    );
    const r = await gamification(t.slug);
    expect(r?.freeze).toEqual({ teamIds: [t.teams[0]] });
    expect(r?.checks).toEqual([
      { dayIndex: 0, ok: true },
      { dayIndex: 1, ok: false },
    ]);
    expect(r?.launchDelays).toEqual([
      { dayIndex: 0, round: 1, seconds: -30 },
      { dayIndex: 0, round: 3, seconds: 420 },
    ]);
  });

  it("public_gamification : trophies null tant que in_progress ; présent une fois finished", async () => {
    const t = await tournament({ status: "in_progress", season: await newSeason(), teams: [{ status: "present" }, { status: "present" }] });
    await store(t.id, [{ teamId: t.teams[1], code: "remontada", workshopId: null }], [{ code: "zero_forfait", state: "won" }]);
    expect((await gamification(t.slug))?.trophies).toBeNull();
    await db.query("update tournaments set status = 'finished' where id = $1", [t.id]);
    expect((await gamification(t.slug))?.trophies).toEqual({
      teams: [{ teamId: t.teams[1], code: "remontada", workshopId: null }],
      collective: [{ code: "zero_forfait", state: "won" }],
      rarity: { scope: "tournament", teams: 2, counts: { remontada: 1 } },
    });
  });

  it("public_gamification : rareté tournoi puis saison au 3e tournoi clos du même comité", async () => {
    const season = await newSeason();
    const closed = async (teams: TeamSpec[], trophies: (ids: string[]) => unknown[], committee = f.c54) => {
      const t = await tournament({ status: "finished", season, committee, teams });
      await store(t.id, trophies(t.teams), [{ code: "zero_forfait", state: "won" }]);
      return t;
    };
    // Deux ateliers gagnés par la même équipe : Meilleure attaque compte une fois.
    const a = await tournament({
      status: "finished",
      season,
      teams: [{ status: "present" }, { status: "present" }, { status: "forfeit" }, { status: "rejected" }],
    });
    const [wa, wb] = [await workshop(a.id, '{"type":"versus"}'), await workshop(a.id, '{"type":"versus"}')];
    await store(
      a.id,
      [
        { teamId: a.teams[0], code: "meilleure_attaque", workshopId: wa },
        { teamId: a.teams[0], code: "meilleure_attaque", workshopId: wb },
        { teamId: a.teams[0], code: "serie", workshopId: null },
      ],
      [{ code: "zero_forfait", state: "won" }],
    );
    expect((await gamification(a.slug))?.trophies?.rarity).toEqual({
      scope: "tournament",
      teams: 3,
      counts: { meilleure_attaque: 1, serie: 1 },
    });

    // Autre comité, tournoi en cours, tournoi clos sans défis enregistrés : hors périmètre.
    await closed([{ status: "present" }], (ids) => [{ teamId: ids[0], code: "serie", workshopId: null }], f.c57);
    const open = await tournament({ status: "in_progress", season, teams: [{ status: "present" }] });
    await store(open.id, [{ teamId: open.teams[0], code: "serie", workshopId: null }], [{ code: "suspense", state: "won" }]);
    await tournament({ status: "finished", season, teams: [{ status: "present" }] });
    const b = await closed([{ status: "present" }, { status: "present" }], (ids) => [
      { teamId: ids[0], code: "serie", workshopId: null },
      { teamId: ids[1], code: "serie", workshopId: null },
    ]);
    expect((await gamification(b.slug))?.trophies?.rarity.scope).toBe("tournament");

    const c = await closed([{ status: "confirmed" }], (ids) => [{ teamId: ids[0], code: "muraille", workshopId: null }]);
    await db.query("update tournaments set status = 'archived' where id = $1", [c.id]);
    const expected = { scope: "season", teams: 6, counts: { meilleure_attaque: 1, serie: 3, muraille: 1 } };
    expect((await gamification(c.slug))?.trophies?.rarity).toEqual(expected);
    expect((await gamification(a.slug))?.trophies?.rarity).toEqual(expected);
  });
});

describe("droits", () => {
  it("fonctions : lecture publique anon ; écriture des trophées service_role seulement ; internes sans droit", async () => {
    const fns: [string, { anon: boolean; auth: boolean; svc: boolean }][] = [
      ["public.public_gamification(text)", { anon: true, auth: true, svc: false }],
      ["public.store_tournament_trophies(uuid, jsonb, jsonb)", { anon: false, auth: false, svc: true }],
      ["public.freeze_tournament_presence()", { anon: false, auth: false, svc: false }],
      ["public._player_history(uuid)", { anon: false, auth: false, svc: false }],
      ["public._live_launch_gamification()", { anon: false, auth: false, svc: false }],
      ["public.tournament_player_badges(uuid)", { anon: false, auth: true, svc: false }],
    ];
    for (const [fn, expected] of fns) {
      const [r] = await db.query<{ anon: boolean; auth: boolean; svc: boolean }>(
        `select has_function_privilege('anon', $1, 'execute') anon,
           has_function_privilege('authenticated', $1, 'execute') auth,
           has_function_privilege('service_role', $1, 'execute') svc`,
        [fn],
      );
      expect(r, fn).toEqual(expected);
    }
  });

  it("tables : RLS sans politique, aucun droit anon ni authenticated", async () => {
    const tables = ["presence_checks", "presence_freezes", "round_launch_delays", "team_trophies", "tournament_challenges"];
    const rows = await db.query<{ relname: string; anon_any: boolean; auth_any: boolean; svc_write: boolean; rls: boolean; policies: number }>(`
      select c.relname,
        has_any_column_privilege('anon', c.oid, 'select, insert, update, references')
          or has_table_privilege('anon', c.oid, 'delete, truncate, trigger') anon_any,
        has_any_column_privilege('authenticated', c.oid, 'select, insert, update, references')
          or has_table_privilege('authenticated', c.oid, 'delete, truncate, trigger') auth_any,
        has_any_column_privilege('service_role', c.oid, 'insert, update')
          or has_table_privilege('service_role', c.oid, 'delete') svc_write,
        c.relrowsecurity rls,
        (select count(*)::int from pg_policies p where p.schemaname = 'public' and p.tablename = c.relname) policies
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relname = any ($1) order by 1`, [tables]);
    expect(rows.map((r) => r.relname)).toEqual(tables);
    for (const r of rows) {
      expect(r, r.relname).toMatchObject({ anon_any: false, auth_any: false, svc_write: false, rls: true, policies: 0 });
    }
  });
});
