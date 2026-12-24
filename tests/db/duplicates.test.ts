import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { beginAsUser, createUser, db, expectDenied, expectRaise } from "./harness";

// Personnes en double possible (migration 20261228002300_duplicates_badges, spec module 6c § 6.4) :
// paires proposées entre deux fiches de tournois différents d'une saison et d'un périmètre,
// décisions « même personne » / « différentes » tracées et réversibles.

type Fixtures = {
  c54: string;
  c57: string;
  programId: string;
  otherProgramId: string;
  manager54: string;
  manager57: string;
  architect: string;
  outsider: string;
};

let f: Fixtures;

// Les décisions valent pour les clés, toutes saisons : noms propres à chaque test.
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

type Fiche = {
  playerId: string;
  firstName: string;
  lastName: string;
  birthDate: string;
  tournament: string;
  startsOn: string;
};
type Pair = { a: Fiche; b: Fiche };
type Decision = Pair & { same: boolean; decidedAt: string };

const candidates = async (userId: string | null, season: string, committee: string | null) =>
  (await callAs<{ r: Pair[] }>(userId, "select public.season_duplicate_candidates($1, $2) r", [season, committee]))[0]
    .r;
const decisions = async (userId: string | null, season: string, committee: string | null) =>
  (await callAs<{ r: Decision[] }>(userId, "select public.season_person_decisions($1, $2) r", [season, committee]))[0]
    .r;
const decide = (userId: string | null, a: string, b: string, same: boolean) =>
  callAs(userId, "select public.decide_person_pair($1, $2, $3)", [a, b, same]);
const undo = (userId: string | null, a: string, b: string) =>
  callAs(userId, "select public.undo_person_pair($1, $2)", [a, b]);

/** Paires réduites à des couples d'identifiants triés (comparaison sans ordre). */
const ids = (pairs: Pair[]) => pairs.map((p) => [p.a.playerId, p.b.playerId].sort().join("+")).sort();
const pairOf = (x: string, y: string) => [x, y].sort().join("+");

const newSeason = async () =>
  (
    await one<{ id: string }>(
      "insert into seasons (label, starts_on, ends_on) values ($1, '2042-09-01', '2043-08-31') returning id",
      [`D-${crypto.randomUUID().slice(0, 8)}`],
    )
  ).id;

type P = { last: string; first: string; birth: string };

/** Tournoi de la saison : une catégorie, une équipe par liste de joueur·ses. */
async function tournament(o: {
  season: string;
  committee?: string;
  program?: string;
  status?: string;
  teamStatus?: string;
  startsOn: string;
  name?: string;
  teams: P[][];
}): Promise<{ id: string; players: string[] }> {
  const t = await one<{ id: string }>(
    `insert into tournaments (committee_id, program_id, season_id, slug, name, event_type,
       starts_on, ends_on, settings, finals, status)
     values ($1, $2, $3, $4, $5, 'rdv', $6, $6, '{}', '{"mode":"final"}', $7)
     returning id`,
    [
      o.committee ?? f.c54,
      o.program ?? f.programId,
      o.season,
      `du-${crypto.randomUUID().slice(0, 12)}`,
      o.name ?? "Tournoi doublons",
      o.startsOn,
      o.status ?? "finished",
    ],
  );
  const category = (
    await one<{ id: string }>(
      "insert into tournament_categories (tournament_id, label, sort_order) values ($1, 'Mixte', 0) returning id",
      [t.id],
    )
  ).id;
  const players: string[] = [];
  let number = 0;
  for (const team of o.teams) {
    const tm = await one<{ id: string }>(
      `insert into teams (tournament_id, category_id, number, name, referent_name, referent_email, status, registered_via)
       values ($1, $2, $3, $4, 'Sam Durand', 'sam@example.org', $5, 'online') returning id`,
      [t.id, category, ++number, `Equipe ${number}`, o.teamStatus ?? "present"],
    );
    for (const p of team) {
      const row = await one<{ id: string }>(
        `insert into players (team_id, last_name, first_name, birth_date, gender, street, postal_code, city,
           parental_consent, image_consent, affiliation)
         values ($1, $2, $3, $4, 'M', '1 rue', '54000', 'Nancy', true, true, 'none') returning id`,
        [tm.id, p.last, p.first, p.birth],
      );
      players.push(row.id);
    }
  }
  return { id: t.id, players };
}

/** Deux tournois terminés de la saison (54) avec une fiche chacun. */
async function twoFiches(x: P, y: P, o: { committeeB?: string } = {}) {
  const season = await newSeason();
  const t1 = await tournament({ season, startsOn: "2042-10-10", name: "Tournoi Un", teams: [[x]] });
  const t2 = await tournament({
    season,
    committee: o.committeeB,
    startsOn: "2042-11-14",
    name: "Tournoi Deux",
    teams: [[y]],
  });
  return { season, t1, t2, a: t1.players[0], b: t2.players[0] };
}

beforeAll(async () => {
  const c54 = (await one<{ id: string }>("select id from committees where code = '54'")).id;
  const c57 = (await one<{ id: string }>("select id from committees where code = '57'")).id;
  const programId = (await one<{ id: string }>("select id from programs where slug = 'ufostreet'")).id;
  const otherProgramId = (
    await one<{ id: string }>(
      "insert into programs (slug, name, theme) values ($1, 'Autre dispositif', '{}') returning id",
      [`autre-${crypto.randomUUID().slice(0, 8)}`],
    )
  ).id;
  const manager54 = await createUser();
  await db.query("insert into role_assignments (user_id, role, committee_id) values ($1, 'tournament_manager', $2)", [
    manager54,
    c54,
  ]);
  const manager57 = await createUser();
  await db.query("insert into role_assignments (user_id, role, committee_id) values ($1, 'committee_manager', $2)", [
    manager57,
    c57,
  ]);
  const architect = await createUser();
  await db.query("insert into role_assignments (user_id, role) values ($1, 'architect')", [architect]);
  const outsider = await createUser();
  f = { c54, c57, programId, otherProgramId, manager54, manager57, architect, outsider };
});

describe("season_duplicate_candidates", () => {
  it("« Mohamed » / « Mohammed » même date : paire, avec la forme attendue", async () => {
    const s = await twoFiches(
      { last: `Benali${k}`, first: "Mohamed", birth: "2030-03-05" },
      { last: `BENALI${k}`, first: "Mohammed", birth: "2030-03-05" },
    );
    expect(await candidates(f.manager54, s.season, f.c54)).toEqual([
      {
        a: {
          playerId: s.a,
          firstName: "Mohamed",
          lastName: `Benali${k}`,
          birthDate: "2030-03-05",
          tournament: "Tournoi Un",
          startsOn: "2042-10-10",
        },
        b: {
          playerId: s.b,
          firstName: "Mohammed",
          lastName: `BENALI${k}`,
          birthDate: "2030-03-05",
          tournament: "Tournoi Deux",
          startsOn: "2042-11-14",
        },
      },
    ]);
  });

  it("deux lettres d'écart : paire ; trois : pas de paire", async () => {
    const two = await twoFiches(
      { last: `Dupont${k}`, first: "Lea", birth: "2030-01-01" },
      { last: `Dupond${k}`, first: "Leo", birth: "2030-01-01" },
    );
    expect(ids(await candidates(f.manager54, two.season, f.c54))).toEqual([pairOf(two.a, two.b)]);
    const three = await twoFiches(
      { last: `Dupont${k}`, first: "Lea", birth: "2030-01-01" },
      { last: `Dupond${k}`, first: "Lio", birth: "2030-01-01" },
    );
    expect(await candidates(f.manager54, three.season, f.c54)).toEqual([]);
  });

  it("noms de plus de 255 caractères : pas d'erreur (levenshtein), paires toujours proposées", async () => {
    const long = "x".repeat(300);
    const season = await newSeason();
    const t1 = await tournament({
      season,
      startsOn: "2042-10-10",
      teams: [
        [
          { last: `A${long}${k}`, first: "Lea", birth: "2030-01-01" },
          { last: `Dupont${k}`, first: "Lea", birth: "2030-02-02" },
        ],
      ],
    });
    const t2 = await tournament({
      season,
      startsOn: "2042-11-14",
      teams: [
        [
          { last: `B${long}${k}`, first: "Lea", birth: "2030-01-01" },
          { last: `Dupond${k}`, first: "Lea", birth: "2030-02-02" },
        ],
      ],
    });
    expect(ids(await candidates(f.manager54, season, f.c54))).toEqual(
      [pairOf(t1.players[0], t2.players[0]), pairOf(t1.players[1], t2.players[1])].sort(),
    );
  });

  it("mêmes noms, jour et mois inversés : paire", async () => {
    const s = await twoFiches(
      { last: `Martin${k}`, first: "Ines", birth: "2014-03-05" },
      { last: `martin${k}`, first: "inès", birth: "2014-05-03" },
    );
    expect(ids(await candidates(f.manager54, s.season, f.c54))).toEqual([pairOf(s.a, s.b)]);
  });

  it("mêmes noms, un seul chiffre d'écart : paire ; deux chiffres : pas de paire", async () => {
    const s = await twoFiches(
      { last: `Martin${k}`, first: "Ines", birth: "2014-03-05" },
      { last: `Martin${k}`, first: "Ines", birth: "2014-03-06" },
    );
    expect(ids(await candidates(f.manager54, s.season, f.c54))).toEqual([pairOf(s.a, s.b)]);
    const year = await twoFiches(
      { last: `Martin${k}`, first: "Ines", birth: "2014-03-05" },
      { last: `Martin${k}`, first: "Ines", birth: "2015-03-05" },
    );
    expect(ids(await candidates(f.manager54, year.season, f.c54))).toEqual([pairOf(year.a, year.b)]);
    const two = await twoFiches(
      { last: `Martin${k}`, first: "Ines", birth: "2014-03-05" },
      { last: `Martin${k}`, first: "Ines", birth: "2014-04-06" },
    );
    expect(await candidates(f.manager54, two.season, f.c54)).toEqual([]);
  });

  it("noms identiques après normalisation et même date : même personne, pas de paire", async () => {
    const s = await twoFiches(
      { last: `Martin-Durand${k}`, first: "Élodie", birth: "2030-05-05" },
      { last: `martin  durand${k}`, first: "elodie", birth: "2030-05-05" },
    );
    expect(await candidates(f.manager54, s.season, f.c54)).toEqual([]);
  });

  it("deux fiches du même tournoi, d'un autre dispositif ou d'une autre saison : pas de paire", async () => {
    const season = await newSeason();
    await tournament({
      season,
      startsOn: "2042-10-10",
      teams: [
        [{ last: `Benali${k}`, first: "Mohamed", birth: "2030-03-05" }],
        [{ last: `Benali${k}`, first: "Mohammed", birth: "2030-03-05" }],
      ],
    });
    await tournament({
      season,
      program: f.otherProgramId,
      startsOn: "2042-11-10",
      teams: [[{ last: `Benali${k}`, first: "Mohamad", birth: "2030-03-05" }]],
    });
    const other = await newSeason();
    await tournament({
      season: other,
      startsOn: "2042-12-10",
      teams: [[{ last: `Benali${k}`, first: "Mohammad", birth: "2030-03-05" }]],
    });
    expect(await candidates(f.architect, season, null)).toEqual([]);
  });

  it("brouillon et équipe refusée : fiches ignorées ; tournoi non terminé : inclus", async () => {
    const season = await newSeason();
    const x = { last: `Benali${k}`, first: "Mohamed", birth: "2030-03-05" };
    const y = { last: `Benali${k}`, first: "Mohammed", birth: "2030-03-05" };
    const open = await tournament({
      season,
      status: "registration_open",
      teamStatus: "pending",
      startsOn: "2042-10-10",
      teams: [[x]],
    });
    await tournament({ season, status: "draft", teamStatus: "pending", startsOn: "2042-10-11", teams: [[y]] });
    await tournament({ season, teamStatus: "rejected", startsOn: "2042-10-12", teams: [[y]] });
    expect(await candidates(f.manager54, season, f.c54)).toEqual([]);
    const done = await tournament({ season, startsOn: "2042-10-13", teams: [[y]] });
    expect(ids(await candidates(f.manager54, season, f.c54))).toEqual([pairOf(open.players[0], done.players[0])]);
  });

  it("périmètre : un comité ne voit pas une paire dont une fiche est dans un autre comité", async () => {
    const s = await twoFiches(
      { last: `Benali${k}`, first: "Mohamed", birth: "2030-03-05" },
      { last: `Benali${k}`, first: "Mohammed", birth: "2030-03-05" },
      { committeeB: f.c57 },
    );
    expect(await candidates(f.manager54, s.season, f.c54)).toEqual([]);
    expect(await candidates(f.manager57, s.season, f.c57)).toEqual([]);
    expect(await candidates(f.architect, s.season, f.c54)).toEqual([]);
    expect(ids(await candidates(f.architect, s.season, null))).toEqual([pairOf(s.a, s.b)]);
    await expectRaise(candidates(f.manager54, s.season, null), "FORBIDDEN");
    await expectRaise(candidates(f.manager54, s.season, f.c57), "FORBIDDEN");
    await expectRaise(candidates(f.outsider, s.season, f.c54), "FORBIDDEN");
    await expectRaise(decide(f.manager54, s.a, s.b, false), "FORBIDDEN");
    await expectRaise(decide(f.manager57, s.a, s.b, true), "FORBIDDEN");
    await expectRaise(undo(f.manager54, s.a, s.b), "FORBIDDEN");
    await expectRaise(decisions(f.manager54, s.season, null), "FORBIDDEN");
    const n = await one<{ n: number }>("select count(*)::int n from person_links where $1 in (player_a, player_b)", [
      s.a,
    ]);
    expect(n.n).toBe(0);
  });

  it("anon : refus sur toutes les fonctions", async () => {
    const s = await twoFiches(
      { last: `Benali${k}`, first: "Mohamed", birth: "2030-03-05" },
      { last: `Benali${k}`, first: "Mohammed", birth: "2030-03-05" },
    );
    await expectDenied(candidates(null, s.season, f.c54));
    await expectDenied(decisions(null, s.season, f.c54));
    await expectDenied(decide(null, s.a, s.b, true));
    await expectDenied(undo(null, s.a, s.b));
  });
});

describe("décisions", () => {
  it("« différentes » : la paire disparaît, tracée ; annuler la fait revenir", async () => {
    const s = await twoFiches(
      { last: `Benali${k}`, first: "Mohamed", birth: "2030-03-05" },
      { last: `Benali${k}`, first: "Mohammed", birth: "2030-03-05" },
    );
    // Ordre des arguments indifférent : la paire est enregistrée ordonnée.
    await decide(f.manager54, s.b, s.a, false);
    expect(await candidates(f.manager54, s.season, f.c54)).toEqual([]);
    const link = await one<{ player_a: string; player_b: string; same: boolean; decided_by: string }>(
      "select player_a, player_b, same, decided_by from person_links where $1 in (player_a, player_b)",
      [s.a],
    );
    expect(link).toEqual({
      player_a: [s.a, s.b].sort()[0],
      player_b: [s.a, s.b].sort()[1],
      same: false,
      decided_by: f.manager54,
    });
    const d = await decisions(f.manager54, s.season, f.c54);
    expect(d).toHaveLength(1);
    expect(d[0]).toMatchObject({
      a: { playerId: s.a, firstName: "Mohamed", tournament: "Tournoi Un" },
      b: { playerId: s.b, firstName: "Mohammed", tournament: "Tournoi Deux" },
      same: false,
    });
    expect(typeof d[0].decidedAt).toBe("string");
    // Nouvelle décision sur la même paire : remplace (upsert).
    await decide(f.architect, s.a, s.b, true);
    const again = await one<{ n: number; same: boolean; decided_by: string }>(
      "select count(*)::int n, bool_and(same) same, max(decided_by::text) decided_by from person_links where $1 in (player_a, player_b)",
      [s.a],
    );
    expect(again).toEqual({ n: 1, same: true, decided_by: f.architect });
    await undo(f.manager54, s.a, s.b);
    expect(ids(await candidates(f.manager54, s.season, f.c54))).toEqual([pairOf(s.a, s.b)]);
    expect(await decisions(f.manager54, s.season, f.c54)).toEqual([]);
  });

  it("« même personne » : la paire disparaît et la fidélisation compte une seule personne", async () => {
    const s = await twoFiches(
      { last: `Benali${k}`, first: "Mohamed", birth: "2030-03-05" },
      { last: `Benali${k}`, first: "Mohammed", birth: "2030-03-05" },
    );
    const loyalty = async () =>
      (
        await callAs<{ r: { loyalty: { distinctPersons: number; returningPersons: number } } }>(
          f.manager54,
          "select public.season_stats($1, $2) r",
          [s.season, f.c54],
        )
      )[0].r.loyalty;
    expect(await loyalty()).toEqual({ distinctPersons: 2, returningPersons: 0 });
    await decide(f.manager54, s.a, s.b, true);
    expect(await candidates(f.manager54, s.season, f.c54)).toEqual([]);
    expect(await loyalty()).toEqual({ distinctPersons: 1, returningPersons: 1 });
    const d = await decisions(f.architect, s.season, null);
    expect(d.map((x) => x.same)).toEqual([true]);
  });

  it("une décision vaut pour toutes les fiches de mêmes clés", async () => {
    const season = await newSeason();
    const x = { last: `Benali${k}`, first: "Mohamed", birth: "2030-03-05" };
    const y = { last: `Benali${k}`, first: "Mohammed", birth: "2030-03-05" };
    const t1 = await tournament({ season, startsOn: "2042-10-10", teams: [[x]] });
    const t2 = await tournament({ season, startsOn: "2042-11-10", teams: [[y]] });
    const t3 = await tournament({ season, startsOn: "2042-12-10", teams: [[{ ...x, last: `BENALI${k}` }]] });
    // Une seule paire par couple de clés (t1 ou t3 face à t2).
    const before = await candidates(f.manager54, season, f.c54);
    expect(before).toHaveLength(1);
    expect([t1.players[0], t3.players[0]]).toContain(
      before[0].a.playerId === t2.players[0] ? before[0].b.playerId : before[0].a.playerId,
    );
    // Décision sur t1 / t2 : la paire t3 / t2 (mêmes clés) est réglée aussi.
    await decide(f.manager54, t1.players[0], t2.players[0], false);
    expect(await candidates(f.manager54, season, f.c54)).toEqual([]);
  });

  it("paire invalide : même fiche ou fiche inconnue refusée", async () => {
    const s = await twoFiches(
      { last: `Benali${k}`, first: "Mohamed", birth: "2030-03-05" },
      { last: `Benali${k}`, first: "Mohammed", birth: "2030-03-05" },
    );
    await expectRaise(decide(f.architect, s.a, s.a, true), "FORBIDDEN");
    await expectRaise(decide(f.architect, s.a, crypto.randomUUID(), true), "FORBIDDEN");
    await expectRaise(decide(f.manager54, s.a, null as unknown as string, true), "FORBIDDEN");
    await expectRaise(decide(f.manager54, s.a, s.b, null as unknown as boolean), "FORBIDDEN");
  });

  it("décision prise dans une autre saison : listée et annulable depuis la saison courante", async () => {
    const x = { last: `Benali${k}`, first: "Mohamed", birth: "2030-03-05" };
    const y = { last: `Benali${k}`, first: "Mohammed", birth: "2030-03-05" };
    const s1 = await twoFiches(x, y);
    const s2 = await twoFiches({ ...x, last: `BENALI${k}` }, y);
    await decide(f.manager54, s1.a, s1.b, false);
    expect(await candidates(f.manager54, s2.season, f.c54)).toEqual([]);
    const d = await decisions(f.manager54, s2.season, f.c54);
    expect(d).toHaveLength(1);
    expect(d[0]).toMatchObject({
      a: { playerId: s2.a, lastName: `BENALI${k}` },
      b: { playerId: s2.b },
      same: false,
    });
    await undo(f.manager54, d[0].a.playerId, d[0].b.playerId);
    expect(ids(await candidates(f.manager54, s2.season, f.c54))).toEqual([pairOf(s2.a, s2.b)]);
    expect(ids(await candidates(f.manager54, s1.season, f.c54))).toEqual([pairOf(s1.a, s1.b)]);
    expect(await decisions(f.manager54, s1.season, f.c54)).toEqual([]);
  });

  it("décision d'un autre comité : listée pour le comité avec ses seules fiches", async () => {
    const season = await newSeason();
    const t57a = await tournament({
      season,
      committee: f.c57,
      startsOn: "2042-10-01",
      name: "Moselle Un",
      teams: [[{ last: `BÉNALI${k}`, first: "MOHAMED", birth: "2030-03-05" }]],
    });
    const t57b = await tournament({
      season,
      committee: f.c57,
      startsOn: "2042-10-02",
      name: "Moselle Deux",
      teams: [[{ last: `BÉNALI${k}`, first: "MOHAMMED", birth: "2030-03-05" }]],
    });
    const t54a = await tournament({
      season,
      startsOn: "2042-11-01",
      name: "Nancy Un",
      teams: [[{ last: `Benali${k}`, first: "Mohamed", birth: "2030-03-05" }]],
    });
    const t54b = await tournament({
      season,
      startsOn: "2042-11-02",
      name: "Nancy Deux",
      teams: [[{ last: `Benali${k}`, first: "Mohammed", birth: "2030-03-05" }]],
    });
    await decide(f.manager57, t57a.players[0], t57b.players[0], true);
    const d = await decisions(f.manager54, season, f.c54);
    expect(d).toHaveLength(1);
    expect(d[0]).toMatchObject({
      a: { playerId: t54a.players[0], tournament: "Nancy Un" },
      b: { playerId: t54b.players[0], tournament: "Nancy Deux" },
      same: true,
    });
    const json = JSON.stringify(d);
    for (const leak of ["BÉNALI", "MOHAM", "Moselle", t57a.players[0], t57b.players[0]])
      expect(json).not.toContain(leak);
  });

  it("annuler supprime toutes les décisions entre les deux clés", async () => {
    const season = await newSeason();
    const x = { last: `Benali${k}`, first: "Mohamed", birth: "2030-03-05" };
    const y = { last: `Benali${k}`, first: "Mohammed", birth: "2030-03-05" };
    const t1 = await tournament({ season, startsOn: "2042-10-10", teams: [[x]] });
    const t2 = await tournament({ season, startsOn: "2042-11-10", teams: [[y]] });
    const t3 = await tournament({ season, startsOn: "2042-12-10", teams: [[{ ...x, last: `BENALI${k}` }]] });
    const [a, b, a2] = [t1.players[0], t2.players[0], t3.players[0]];
    for (const [p, q, same] of [
      [a, b, false],
      [a2, b, true],
    ] as const)
      await db.query(
        "insert into person_links (player_a, player_b, same) values (least($1::uuid, $2::uuid), greatest($1::uuid, $2::uuid), $3)",
        [p, q, same],
      );
    const d = await decisions(f.manager54, season, f.c54);
    expect(d).toHaveLength(1);
    expect(d[0].same).toBe(true);
    await undo(f.manager54, a, b);
    const n = await one<{ n: number }>(
      "select count(*)::int n from person_links where player_a = any($1) or player_b = any($1)",
      [[a, b, a2]],
    );
    expect(n.n).toBe(0);
    expect(await candidates(f.manager54, season, f.c54)).toHaveLength(1);
    expect(await decisions(f.manager54, season, f.c54)).toEqual([]);
  });
});
