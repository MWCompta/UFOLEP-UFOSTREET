import { beforeAll, describe, expect, it } from "vitest";
import {
  asServiceRole,
  asUser,
  beginAsServiceRole,
  beginAsUser,
  createUser,
  db,
  expectDenied,
  expectRaise,
  waitForLockWait,
  type Query,
} from "./harness";

type Fixtures = {
  architect: string;
  manager54: string;
  manager57: string;
  c54: string;
  programId: string;
  seasonId: string;
};

let f: Fixtures;

type Registration = {
  online: boolean;
  closesAt: string | null;
  maxTeams: number | null;
  waitlist: boolean;
  minPlayers: number;
  maxPlayers: number;
  requireImageConsent: boolean;
  requireAffiliation: boolean;
  requireReferentPhone: boolean;
};

const defaultRegistration: Registration = {
  online: true,
  closesAt: null,
  maxTeams: null,
  waitlist: true,
  minPlayers: 3,
  maxPlayers: 8,
  requireImageConsent: false,
  requireAffiliation: false,
  requireReferentPhone: true,
};

type Seeded = { id: string; slug: string; categoryId: string };

async function one<T>(sql: string, params: unknown[] = []): Promise<T> {
  return (await db.query<T>(sql, params))[0];
}

/** Tournoi du comité 54 (début 2027-04-10) avec une catégorie. */
async function seedTournament(
  opts: { status?: string; registration?: Partial<Registration> } = {},
): Promise<Seeded> {
  const slug = `t-${crypto.randomUUID().slice(0, 12)}`;
  const settings = {
    registration: { ...defaultRegistration, ...opts.registration },
    defaultDurationMinutes: 10,
    ruptures: 2,
    storyChallenge: true,
    coachCards: true,
    forfeitPoints: 0,
    tieBreakers: ["points"],
  };
  const t = await one<{ id: string }>(
    `insert into tournaments (committee_id, program_id, season_id, slug, name, event_type,
       starts_on, ends_on, settings, finals, status)
     values ($1, $2, $3, $4, 'Tournoi test', 'rdv', '2027-04-10', '2027-04-10', $5, '{"mode":"final"}', $6)
     returning id`,
    [f.c54, f.programId, f.seasonId, slug, JSON.stringify(settings), opts.status ?? "registration_open"],
  );
  const c = await one<{ id: string }>(
    "insert into tournament_categories (tournament_id, label) values ($1, '11-14 ans') returning id",
    [t.id],
  );
  return { id: t.id, slug, categoryId: c.id };
}

function player(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    last_name: "Martin",
    first_name: "Lina",
    birth_date: "2014-05-12",
    gender: "F",
    street_number: "12",
    street: "rue des Lilas",
    postal_code: "54000",
    city: "Nancy",
    ban_id: "54395_1234_00012",
    parental_consent: true,
    image_consent: true,
    affiliation: "none",
    licence_number: null,
    ...over,
  };
}

function team(t: Seeded, over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    category_id: t.categoryId,
    name: `Équipe ${crypto.randomUUID().slice(0, 8)}`,
    organization: "Centre social",
    priority_area: "qpv",
    referent_name: "Sam Durand",
    referent_email: "sam@example.org",
    referent_phone: "06 12 34 56 78",
    consent_attestation: true,
    ...over,
  };
}

const players3 = () => [player(), player({ first_name: "Noé", gender: "M" }), player({ first_name: "Ali", gender: "X" })];

type Result = { team_id: string; status: string; reference: string };

const SUBMIT = "select public.submit_team_registration($1, $2, $3, $4) r";

async function submit(
  q: Query,
  t: Seeded,
  opts: { key?: string; team?: unknown; players?: unknown } = {},
): Promise<Result> {
  const rows = await q<{ r: Result }>(SUBMIT, [
    t.slug,
    opts.key ?? crypto.randomUUID(),
    JSON.stringify("team" in opts ? opts.team : team(t)),
    JSON.stringify("players" in opts ? opts.players : players3()),
  ]);
  return rows[0].r;
}

/** Soumission publique (la server action passe par le rôle de service), validée (commit). */
async function submitCommitted(t: Seeded, opts: { team?: unknown; players?: unknown } = {}): Promise<Result> {
  const tx = await beginAsServiceRole();
  try {
    const r = await submit(tx.q, t, opts);
    await tx.commit();
    return r;
  } finally {
    await tx.rollback();
  }
}

/** Appel RPC sous un utilisateur, validé (commit). */
async function callCommitted<T>(userId: string, sql: string, params: unknown[]): Promise<T[]> {
  const tx = await beginAsUser(userId);
  try {
    const rows = await tx.q<T>(sql, params);
    await tx.commit();
    return rows;
  } finally {
    await tx.rollback();
  }
}

beforeAll(async () => {
  const c54 = (await one<{ id: string }>("select id from committees where code = '54'")).id;
  const c57 = (await one<{ id: string }>("select id from committees where code = '57'")).id;
  const programId = (await one<{ id: string }>("select id from programs where slug = 'ufostreet'")).id;
  const seasonId = (await one<{ id: string }>("select id from seasons where is_current")).id;
  const architect = await createUser();
  const manager54 = await createUser();
  const manager57 = await createUser();
  await db.query("insert into role_assignments (user_id, role) values ($1, 'architect')", [architect]);
  await db.query(
    `insert into role_assignments (user_id, role, committee_id)
     values ($1, 'tournament_manager', $2), ($3, 'tournament_manager', $4)`,
    [manager54, c54, manager57, c57],
  );
  f = { architect, manager54, manager57, c54, programId, seasonId };
});

describe("submit_team_registration : cas nominal", () => {
  it("anon inscrit une équipe : pending, joueur·ses créé·es, audit sans donnée personnelle", async () => {
    const t = await seedTournament();
    const r = await submitCommitted(t);
    expect(r.status).toBe("pending");
    expect(r.reference).toBe(r.team_id.slice(0, 8).toUpperCase());

    const teams = await db.query<{ id: string; registered_via: string; number: number | null; status: string }>(
      "select id, registered_via, number, status from teams where tournament_id = $1",
      [t.id],
    );
    expect(teams).toEqual([{ id: r.team_id, registered_via: "online", number: null, status: "pending" }]);
    const n = await one<{ n: number }>("select count(*)::int n from players where team_id = $1", [r.team_id]);
    expect(n.n).toBe(3);

    const audit = await db.query<{ actor_id: string | null; details: Record<string, unknown> }>(
      "select actor_id, details from audit_log where action = 'team.registered' and entity_id = $1",
      [r.team_id],
    );
    expect(audit).toHaveLength(1);
    expect(audit[0].actor_id).toBeNull();
    const text = JSON.stringify(audit[0].details);
    for (const personal of ["Martin", "Lina", "sam@example.org", "06 12", "Lilas", "2014-05-12", "Sam Durand"]) {
      expect(text).not.toContain(personal);
    }
    expect(audit[0].details).toMatchObject({ tournament_id: t.id, status: "pending", player_count: 3 });
  });

  it("même clé d'idempotence : même résultat, une seule équipe", async () => {
    const t = await seedTournament();
    const key = crypto.randomUUID();
    await asServiceRole(async (q) => {
      const a = await submit(q, t, { key });
      const b = await submit(q, t, { key, team: team(t, { name: "Autre nom" }) });
      expect(b).toEqual(a);
      const n = await q<{ n: number }>("select count(*)::int n from public.public_teams where tournament_id = $1", [t.id]);
      expect(n[0].n).toBe(0);
    });
  });

  it("même clé réutilisée pour un autre tournoi → IDEMPOTENCY_CONFLICT", async () => {
    const a = await seedTournament();
    const b = await seedTournament();
    const key = crypto.randomUUID();
    await expectRaise(
      asServiceRole(async (q) => {
        await submit(q, a, { key });
        await submit(q, b, { key });
      }),
      "IDEMPOTENCY_CONFLICT",
    );
  });

  it("anon et authenticated n'ont pas le droit d'exécuter la RPC (42501) : seul le serveur l'appelle", async () => {
    const t = await seedTournament();
    const u = await createUser();
    for (const who of [null, u]) {
      await expect(asUser(who, (q) => submit(q, t))).rejects.toMatchObject({ code: "42501" });
    }
  });
});

describe("fenêtre d'inscription", () => {
  it("brouillon, fermé, inconnu, en ligne désactivé, date limite passée → REGISTRATION_CLOSED", async () => {
    const draft = await seedTournament({ status: "draft" });
    const closed = await seedTournament({ status: "registration_closed" });
    const offline = await seedTournament({ registration: { online: false } });
    const past = await seedTournament({ registration: { closesAt: "2020-01-01T00:00:00Z" } });
    for (const t of [draft, closed, offline, past]) {
      await expectRaise(asServiceRole((q) => submit(q, t)), "REGISTRATION_CLOSED");
    }
    const unknown = { ...draft, slug: "inconnu-xyz" };
    await expectRaise(asServiceRole((q) => submit(q, unknown)), "REGISTRATION_CLOSED");
  });

  it("date limite future → accepté", async () => {
    const t = await seedTournament({ registration: { closesAt: "2099-01-01T00:00:00Z" } });
    expect((await asServiceRole((q) => submit(q, t))).status).toBe("pending");
  });
});

describe("capacité", () => {
  it("maxTeams = 2 : 2 pending, la 3e waitlisted ; sans liste d'attente → REGISTRATION_FULL", async () => {
    const t = await seedTournament({ registration: { maxTeams: 2 } });
    await asServiceRole(async (q) => {
      expect((await submit(q, t)).status).toBe("pending");
      expect((await submit(q, t)).status).toBe("pending");
      expect((await submit(q, t)).status).toBe("waitlisted");
    });
    const nw = await seedTournament({ registration: { maxTeams: 2, waitlist: false } });
    await expectRaise(
      asServiceRole(async (q) => {
        await submit(q, nw);
        await submit(q, nw);
        await submit(q, nw);
      }),
      "REGISTRATION_FULL",
    );
  });

  it("les équipes refusées ou en liste d'attente ne comptent pas dans la capacité", async () => {
    const t = await seedTournament({ registration: { maxTeams: 1 } });
    const first = await submitCommitted(t);
    await db.query("update teams set status = 'rejected' where id = $1", [first.team_id]);
    expect((await asServiceRole((q) => submit(q, t))).status).toBe("pending");
  });

  it("deux soumissions concurrentes pour la dernière place : une pending, une waitlisted", async () => {
    const t = await seedTournament({ registration: { maxTeams: 2 } });
    await submitCommitted(t);
    const t1 = await beginAsServiceRole();
    const t2 = await beginAsServiceRole();
    try {
      const r1 = await submit(t1.q, t);
      expect(r1.status).toBe("pending");
      const second = submit(t2.q, t);
      second.catch(() => undefined);
      await waitForLockWait();
      await t1.commit();
      const r2 = await second;
      expect(r2.status).toBe("waitlisted");
      await t2.commit();
    } finally {
      await t1.rollback();
      await t2.rollback();
    }
    const rows = await db.query<{ status: string; n: number }>(
      "select status, count(*)::int n from teams where tournament_id = $1 group by status order by status",
      [t.id],
    );
    expect(rows).toEqual([
      { status: "pending", n: 2 },
      { status: "waitlisted", n: 1 },
    ]);
  });
});

describe("validation", () => {
  it("attestation globale d'autorisation parentale : obligatoire et horodatée", async () => {
    const t = await seedTournament();
    for (const consent_attestation of [false, "true", null, undefined]) {
      await expectRaise(
        asServiceRole((q) => submit(q, t, { team: team(t, { consent_attestation }) })),
        "CONSENT_ATTESTATION_REQUIRED",
      );
    }
    const r = await submitCommitted(t);
    const row = await one<{ recent: boolean }>(
      "select consent_attested_at between now() - interval '1 minute' and now() recent from teams where id = $1",
      [r.team_id],
    );
    expect(row.recent).toBe(true);
    // Ni le chargé ni personne d'autre que les RPC ne peut la modifier.
    await expectDenied(
      asUser(f.manager54, (q) => q("update teams set consent_attested_at = now() where id = $1", [r.team_id])),
    );
  });

  it("mineur·e sans autorisation parentale → PARENTAL_CONSENT_REQUIRED", async () => {
    const t = await seedTournament();
    await expectRaise(
      asServiceRole((q) => submit(q, t, { players: [...players3(), player({ parental_consent: false })] })),
      "PARENTAL_CONSENT_REQUIRED",
    );
  });

  it("majorité à la date de début du tournoi (2027-04-10)", async () => {
    const t = await seedTournament();
    // 18 ans le jour même : majeur·e.
    const adult = player({ birth_date: "2009-04-10", parental_consent: false });
    expect((await asServiceRole((q) => submit(q, t, { players: [...players3(), adult] }))).status).toBe("pending");
    // 18 ans le lendemain : mineur·e.
    const minor = player({ birth_date: "2009-04-11", parental_consent: false });
    await expectRaise(
      asServiceRole((q) => submit(q, t, { players: [...players3(), minor] })),
      "PARENTAL_CONSENT_REQUIRED",
    );
  });

  it("joueur·se invalide → INVALID_PLAYER", async () => {
    const t = await seedTournament();
    const bad = [
      player({ postal_code: "5430" }),
      player({ last_name: "" }),
      player({ first_name: null }),
      player({ street: "   " }),
      player({ city: undefined }),
      player({ birth_date: "2099-01-01" }),
      player({ birth_date: "1899-12-31" }),
      player({ birth_date: "2014-02-30" }),
      player({ birth_date: "12/05/2014" }),
      player({ birth_date: 20140512 }),
      player({ gender: "Z" }),
      player({ parental_consent: "true" }),
      player({ image_consent: null }),
      player({ affiliation: "autre" }),
      player({ affiliation: "licence", licence_number: null }),
      player({ last_name: "x".repeat(101) }),
      player({ last_name: 42 }),
    ];
    for (const p of bad) {
      await expectRaise(asServiceRole((q) => submit(q, t, { players: [player(), player(), p] })), "INVALID_PLAYER");
    }
    for (const shape of [{}, "x", [1, 2, 3], [player(), player(), "x"], null]) {
      await expectRaise(asServiceRole((q) => submit(q, t, { players: shape })), "INVALID_PLAYER");
    }
  });

  it("les valeurs enregistrées sont les valeurs normalisées (une seule extraction)", async () => {
    const t = await seedTournament();
    const raw = player({
      last_name: "  Martin ",
      city: " Nancy ",
      street_number: "",
      gender: null,
      affiliation: null,
      ban_id: undefined,
    });
    const r = await submitCommitted(t, { players: [player(), player(), raw] });
    const rows = await db.query<Record<string, unknown>>(
      `select last_name, city, street_number, gender, affiliation, ban_id, birth_date::text birth_date, parental_consent
       from players where team_id = $1 and last_name = 'Martin' and city = 'Nancy' and street_number is null`,
      [r.team_id],
    );
    expect(rows).toEqual([
      {
        last_name: "Martin",
        city: "Nancy",
        street_number: null,
        gender: null,
        affiliation: "none",
        ban_id: null,
        birth_date: "2014-05-12",
        parental_consent: true,
      },
    ]);
  });

  it("licence avec numéro → accepté", async () => {
    const t = await seedTournament();
    const p = player({ affiliation: "licence", licence_number: "54-123456" });
    expect((await asServiceRole((q) => submit(q, t, { players: [player(), player(), p] }))).status).toBe("pending");
  });

  it("nombre de joueur·ses hors bornes → PLAYER_COUNT", async () => {
    const t = await seedTournament({ registration: { minPlayers: 3, maxPlayers: 4 } });
    await expectRaise(asServiceRole((q) => submit(q, t, { players: [player(), player()] })), "PLAYER_COUNT");
    await expectRaise(
      asServiceRole((q) => submit(q, t, { players: Array.from({ length: 5 }, () => player()) })),
      "PLAYER_COUNT",
    );
  });

  it("droit à l'image exigé → IMAGE_CONSENT_REQUIRED", async () => {
    const t = await seedTournament({ registration: { requireImageConsent: true } });
    await expectRaise(
      asServiceRole((q) => submit(q, t, { players: [player(), player(), player({ image_consent: false })] })),
      "IMAGE_CONSENT_REQUIRED",
    );
  });

  it("affiliation exigée → AFFILIATION_REQUIRED", async () => {
    const t = await seedTournament({ registration: { requireAffiliation: true } });
    await expectRaise(asServiceRole((q) => submit(q, t)), "AFFILIATION_REQUIRED");
    const ok = players3().map((p) => ({ ...p, affiliation: "ufopass" }));
    expect((await asServiceRole((q) => submit(q, t, { players: ok }))).status).toBe("pending");
  });

  it("équipe invalide → INVALID_TEAM", async () => {
    const t = await seedTournament();
    const bad = [
      team(t, { name: "A" }),
      team(t, { name: "x".repeat(61) }),
      team(t, { referent_name: "" }),
      team(t, { referent_email: "pas-un-email" }),
      team(t, { referent_email: null }),
      team(t, { referent_phone: null }),
      team(t, { referent_phone: "abc" }),
      team(t, { priority_area: "ailleurs" }),
      team(t, { organization: 12 }),
    ];
    for (const tm of bad) {
      await expectRaise(asServiceRole((q) => submit(q, t, { team: tm })), "INVALID_TEAM");
    }
    for (const shape of ["x", [1], null]) {
      await expectRaise(asServiceRole((q) => submit(q, t, { team: shape })), "INVALID_TEAM");
    }
  });

  it("téléphone facultatif si le réglage le permet", async () => {
    const t = await seedTournament({ registration: { requireReferentPhone: false } });
    const r = await asServiceRole((q) => submit(q, t, { team: team(t, { referent_phone: null }) }));
    expect(r.status).toBe("pending");
  });

  it("catégorie absente ou d'un autre tournoi → CATEGORY_NOT_FOUND", async () => {
    const t = await seedTournament();
    const other = await seedTournament();
    for (const categoryId of [other.categoryId, crypto.randomUUID(), "pas-un-uuid", null]) {
      await expectRaise(
        asServiceRole((q) => submit(q, t, { team: team(t, { category_id: categoryId }) })),
        "CATEGORY_NOT_FOUND",
      );
    }
  });

  it("nom d'équipe déjà pris (casse ignorée) → TEAM_NAME_TAKEN", async () => {
    const t = await seedTournament();
    // (Casse ASCII : la base de test tourne en locale C, où lower() ne replie pas « É ».)
    await submitCommitted(t, { team: team(t, { name: "Les Etoiles" }) });
    await expectRaise(
      asServiceRole((q) => submit(q, t, { team: team(t, { name: "  les ETOILES " }) })),
      "TEAM_NAME_TAKEN",
    );
    // Le même nom reste libre dans un autre tournoi.
    const other = await seedTournament();
    expect((await asServiceRole((q) => submit(q, other, { team: team(other, { name: "Les Etoiles" }) }))).status).toBe(
      "pending",
    );
  });

  it("clé d'idempotence absente → INVALID_TEAM", async () => {
    const t = await seedTournament();
    await expectRaise(
      asServiceRole((q) => q(SUBMIT, [t.slug, null, JSON.stringify(team(t)), JSON.stringify(players3())])),
      "INVALID_TEAM",
    );
  });
});

describe("confidentialité et droits", () => {
  it("anon ne lit ni teams ni players ; public_teams ne montre que les équipes confirmées", async () => {
    const t = await seedTournament();
    const pending = await submitCommitted(t);
    const confirmed = await submitCommitted(t);
    await callCommitted(f.manager54, "select public.set_team_status($1, 'confirmed')", [confirmed.team_id]);

    await expectDenied(asUser(null, (q) => q("select * from teams")));
    await expectDenied(asUser(null, (q) => q("select * from players")));
    await expectDenied(asUser(null, (q) => q("select referent_email from teams")));

    const pub = await asUser(null, (q) =>
      q<Record<string, unknown>>("select * from public_teams where tournament_id = $1", [t.id]),
    );
    expect(pub).toHaveLength(1);
    expect(pub[0].id).toBe(confirmed.team_id);
    expect(pub.map((r) => r.id)).not.toContain(pending.team_id);
    expect(Object.keys(pub[0]).sort()).toEqual(["category_id", "id", "name", "number", "status", "tournament_id"]);
  });

  it("public_teams : rien pour un brouillon ; present et forfeit visibles ; pas d'écriture", async () => {
    const draft = await seedTournament({ status: "draft" });
    await db.query(
      `insert into teams (tournament_id, category_id, name, referent_name, referent_email, status, registered_via, number)
       values ($1, $2, 'Brouillon', 'R', 'r@example.org', 'confirmed', 'onsite', 1)`,
      [draft.id, draft.categoryId],
    );
    const open = await seedTournament();
    await db.query(
      `insert into teams (tournament_id, category_id, name, referent_name, referent_email, status, registered_via, number)
       values ($1, $2, 'Présente', 'R', 'r@example.org', 'present', 'onsite', 1),
              ($1, $2, 'Forfait', 'R', 'r@example.org', 'forfeit', 'onsite', 2),
              ($1, $2, 'Refusée', 'R', 'r@example.org', 'rejected', 'online', null),
              ($1, $2, 'Attente', 'R', 'r@example.org', 'waitlisted', 'online', null)`,
      [open.id, open.categoryId],
    );
    const sel = "select name from public_teams where tournament_id = any($1) order by name";
    expect(await asUser(null, (q) => q(sel, [[draft.id, open.id]]))).toEqual([
      { name: "Forfait" },
      { name: "Présente" },
    ]);
    // Aucun droit d'écriture : FOR UPDATE exige le droit UPDATE sur la vue (42501).
    // (delete/insert/update échouent même avant, la vue à jointure n'étant pas modifiable.)
    await expectDenied(asUser(null, (q) => q("select * from public_teams for update")));
    await expectDenied(asUser(f.manager54, (q) => q("select * from public_teams for update")));
    const opts = await one<{ reloptions: string[] }>(
      "select reloptions from pg_class where oid = 'public.public_teams'::regclass",
    );
    expect(opts.reloptions).toEqual(expect.arrayContaining(["security_barrier=true"]));
  });

  it("aucune inscription directe dans teams/players, même pour le chargé", async () => {
    const t = await seedTournament();
    await expectDenied(
      asUser(f.manager54, (q) =>
        q(
          `insert into teams (tournament_id, category_id, name, referent_name, referent_email, registered_via)
           values ($1, $2, 'Directe', 'R', 'r@example.org', 'online')`,
          [t.id, t.categoryId],
        ),
      ),
    );
    await expectDenied(asUser(null, (q) => q("select public._register_team(null, null, null, null, null, null)")));
    await expectDenied(asUser(f.architect, (q) => q("select public._register_team(null, null, null, null, null, null)")));
  });

  it("le chargé 57 ne lit pas les équipes du 54 et ne change pas leur statut", async () => {
    const t = await seedTournament();
    const r = await submitCommitted(t);
    expect(await asUser(f.manager57, (q) => q("select id from teams where id = $1", [r.team_id]))).toHaveLength(0);
    expect(await asUser(f.manager57, (q) => q("select id from players where team_id = $1", [r.team_id]))).toHaveLength(0);
    expect(
      await asUser(f.manager57, (q) => q("update teams set name = 'Piraté' where id = $1 returning id", [r.team_id])),
    ).toHaveLength(0);
    expect(
      await asUser(f.manager57, (q) => q("delete from players where team_id = $1 returning id", [r.team_id])),
    ).toHaveLength(0);
    await expectRaise(
      asUser(f.manager57, (q) => q("select public.set_team_status($1, 'confirmed')", [r.team_id])),
      "FORBIDDEN",
    );
    await expectDenied(asUser(null, (q) => q("select public.set_team_status($1, 'confirmed')", [r.team_id])));
  });

  it("le chargé 54 lit et corrige l'équipe, mais pas statut / numéro / tournoi ni dérogation en direct", async () => {
    const t = await seedTournament();
    const r = await submitCommitted(t);
    await asUser(f.manager54, async (q) => {
      expect(await q("select referent_email from teams where id = $1", [r.team_id])).toEqual([
        { referent_email: "sam@example.org" },
      ]);
      expect(await q("select id from players where team_id = $1", [r.team_id])).toHaveLength(3);
      expect(
        await q("update teams set name = 'Nouveau nom' where id = $1 returning name", [r.team_id]),
      ).toEqual([{ name: "Nouveau nom" }]);
      expect(
        await q("update players set city = 'Metz' where team_id = $1 returning id", [r.team_id]),
      ).toHaveLength(3);
    });
    for (const sql of [
      "update teams set status = 'confirmed' where id = $1",
      "update teams set number = 9 where id = $1",
      "update teams set tournament_id = gen_random_uuid() where id = $1",
      "update teams set idempotency_key = gen_random_uuid() where id = $1",
      "update teams set registered_via = 'onsite' where id = $1",
      "update players set eligibility_waiver = 'x' where team_id = $1",
      "update players set team_id = gen_random_uuid() where team_id = $1",
    ]) {
      await expectDenied(asUser(f.manager54, (q) => q(sql, [r.team_id])));
    }
  });

  it("le chargé ne déplace pas une équipe vers la catégorie d'un autre tournoi", async () => {
    const t = await seedTournament();
    const other = await seedTournament();
    const r = await submitCommitted(t);
    await expectRaise(
      asUser(f.manager54, (q) => q("update teams set category_id = $2 where id = $1", [r.team_id, other.categoryId])),
      "CATEGORY_NOT_FOUND",
    );
  });

  it("un brouillon avec équipes reste supprimable (cascade)", async () => {
    const t = await seedTournament({ status: "draft" });
    await db.query(
      `insert into teams (tournament_id, category_id, name, referent_name, referent_email, registered_via)
       values ($1, $2, 'Equipe', 'R', 'r@example.org', 'onsite')`,
      [t.id, t.categoryId],
    );
    const del = await asUser(f.manager54, (q) => q("delete from tournaments where id = $1 returning id", [t.id]));
    expect(del).toHaveLength(1);
  });
});

describe("set_team_status, promote_waitlist", () => {
  it("le chargé 54 confirme deux équipes → numéros 1 et 2, avec audit", async () => {
    const t = await seedTournament();
    const a = await submitCommitted(t);
    const b = await submitCommitted(t);
    await callCommitted(f.manager54, "select public.set_team_status($1, 'confirmed')", [a.team_id]);
    await callCommitted(f.manager54, "select public.set_team_status($1, 'confirmed')", [b.team_id]);
    // Repasser par confirmed ne change pas le numéro.
    await callCommitted(f.manager54, "select public.set_team_status($1, 'present')", [a.team_id]);
    const rows = await db.query<{ id: string; number: number; status: string }>(
      "select id, number, status from teams where tournament_id = $1 order by number",
      [t.id],
    );
    expect(rows).toEqual([
      { id: a.team_id, number: 1, status: "present" },
      { id: b.team_id, number: 2, status: "confirmed" },
    ]);
    const audit = await db.query<{ actor_id: string; details: Record<string, unknown> }>(
      "select actor_id, details from audit_log where action = 'team.status_changed' and entity_id = $1 order by id",
      [a.team_id],
    );
    expect(audit.map((x) => x.details)).toEqual([
      expect.objectContaining({ from: "pending", to: "confirmed", number: 1 }),
      expect.objectContaining({ from: "confirmed", to: "present", number: 1 }),
    ]);
    expect(audit[0].actor_id).toBe(f.manager54);
  });

  it("statut inconnu → INVALID_STATUS ; équipe inconnue → FORBIDDEN", async () => {
    const t = await seedTournament();
    const r = await submitCommitted(t);
    await expectRaise(
      asUser(f.manager54, (q) => q("select public.set_team_status($1, 'bidon')", [r.team_id])),
      "INVALID_STATUS",
    );
    await expectRaise(
      asUser(f.architect, (q) => q("select public.set_team_status($1, 'confirmed')", [crypto.randomUUID()])),
      "FORBIDDEN",
    );
  });

  it("promote_waitlist confirme les plus anciennes dans la limite des places", async () => {
    const t = await seedTournament({ registration: { maxTeams: 2 } });
    const a = await submitCommitted(t);
    await submitCommitted(t);
    const w1 = await submitCommitted(t);
    const w2 = await submitCommitted(t);
    const w3 = await submitCommitted(t);
    expect([w1.status, w2.status, w3.status]).toEqual(["waitlisted", "waitlisted", "waitlisted"]);

    // Aucune place libre.
    const none = await callCommitted<{ n: number }>(f.manager54, "select public.promote_waitlist($1) n", [t.id]);
    expect(none[0].n).toBe(0);

    await callCommitted(f.manager54, "select public.set_team_status($1, 'rejected')", [a.team_id]);
    await db.query(
      "update tournaments set settings = jsonb_set(settings, '{registration,maxTeams}', '3') where id = $1",
      [t.id],
    );
    const promoted = await callCommitted<{ n: number }>(f.manager54, "select public.promote_waitlist($1) n", [t.id]);
    expect(promoted[0].n).toBe(2);
    const rows = await db.query<{ id: string; status: string; number: number | null }>(
      "select id, status, number from teams where id = any($1)",
      [[w1.team_id, w2.team_id, w3.team_id]],
    );
    const byId = Object.fromEntries(rows.map((r) => [r.id, r]));
    expect(byId[w1.team_id]).toMatchObject({ status: "confirmed", number: 1 });
    expect(byId[w2.team_id]).toMatchObject({ status: "confirmed", number: 2 });
    expect(byId[w3.team_id]).toMatchObject({ status: "waitlisted", number: null });

    await expectRaise(
      asUser(f.manager57, (q) => q("select public.promote_waitlist($1)", [t.id])),
      "FORBIDDEN",
    );
  });
});

describe("waive_eligibility", () => {
  it("raison 3..300 caractères ; chargé du comité seulement ; audit sans la raison", async () => {
    const t = await seedTournament();
    const r = await submitCommitted(t);
    const p = await one<{ id: string }>("select id from players where team_id = $1 limit 1", [r.team_id]);
    await expectRaise(
      asUser(f.manager54, (q) => q("select public.waive_eligibility($1, 'ab')", [p.id])),
      "INVALID_REASON",
    );
    await expectRaise(
      asUser(f.manager54, (q) => q("select public.waive_eligibility($1, $2)", [p.id, "x".repeat(301)])),
      "INVALID_REASON",
    );
    await expectRaise(
      asUser(f.manager57, (q) => q("select public.waive_eligibility($1, 'Accord du comité')", [p.id])),
      "FORBIDDEN",
    );
    await callCommitted(f.manager54, "select public.waive_eligibility($1, 'Accord du comité')", [p.id]);
    const w = await one<{ eligibility_waiver: string }>("select eligibility_waiver from players where id = $1", [p.id]);
    expect(w.eligibility_waiver).toBe("Accord du comité");
    const audit = await db.query<{ details: Record<string, unknown> }>(
      "select details from audit_log where action = 'player.eligibility_waived' and entity_id = $1",
      [p.id],
    );
    expect(audit).toHaveLength(1);
    expect(audit[0].details).toEqual({ team_id: r.team_id, tournament_id: t.id });
  });
});

describe("réglages invalides", () => {
  it("maxTeams / maxPlayers hors bornes ou non numériques → INVALID_SETTINGS", async () => {
    for (const registration of [
      { maxTeams: 1e20 },
      { maxPlayers: 1e20 },
      { minPlayers: 2.5 },
      { maxTeams: -1 },
    ] as Partial<Registration>[]) {
      const t = await seedTournament({ registration });
      await expectRaise(asServiceRole((q) => submit(q, t)), "INVALID_SETTINGS");
    }
    const t = await seedTournament();
    await db.query(
      `update tournaments set settings = jsonb_set(settings, '{registration,maxTeams}', '"2"') where id = $1`,
      [t.id],
    );
    await expectRaise(asServiceRole((q) => submit(q, t)), "INVALID_SETTINGS");
    await expectRaise(asUser(f.manager54, (q) => q("select public.promote_waitlist($1)", [t.id])), "INVALID_SETTINGS");
  });
});

describe("corrections directes du chargé", () => {
  /** Équipe validée avec une mineure (2014), un majeur (2000) ; renvoie les ids. */
  async function seedPlayers(registration: Partial<Registration> = {}) {
    const t = await seedTournament({ registration });
    const r = await submitCommitted(t, {
      team: team(t),
      players: [
        player({ first_name: "Mineure", birth_date: "2014-05-12" }),
        player({ first_name: "Majeur", birth_date: "2000-01-01", parental_consent: false }),
        player(),
      ],
    });
    const rows = await db.query<{ id: string; first_name: string }>(
      "select id, first_name from players where team_id = $1",
      [r.team_id],
    );
    const id = (name: string) => rows.find((x) => x.first_name === name)!.id;
    return { t, teamId: r.team_id, minor: id("Mineure"), adult: id("Majeur") };
  }

  it("mineur·e : retirer l'autorisation parentale ou rajeunir sans autorisation → PARENTAL_CONSENT_REQUIRED", async () => {
    const s = await seedPlayers();
    await expectRaise(
      asUser(f.manager54, (q) => q("update players set parental_consent = false where id = $1", [s.minor])),
      "PARENTAL_CONSENT_REQUIRED",
    );
    await expectRaise(
      asUser(f.manager54, (q) => q("update players set birth_date = '2012-01-01' where id = $1", [s.adult])),
      "PARENTAL_CONSENT_REQUIRED",
    );
    // Majeur·e : l'autorisation parentale n'est pas exigée.
    await asUser(f.manager54, (q) =>
      q("update players set birth_date = '1999-01-01', parental_consent = false where id = $1", [s.adult]),
    );
  });

  it("date de naissance modifiée : la dérogation d'éligibilité est effacée, sinon conservée", async () => {
    const s = await seedPlayers();
    await callCommitted(f.manager54, "select public.waive_eligibility($1, 'Accord du comité')", [s.minor]);
    await callCommitted(f.manager54, "update players set city = 'Metz', birth_date = birth_date where id = $1", [s.minor]);
    const kept = await one<{ eligibility_waiver: string | null }>("select eligibility_waiver from players where id = $1", [s.minor]);
    expect(kept.eligibility_waiver).toBe("Accord du comité");
    await callCommitted(f.manager54, "update players set birth_date = '2013-06-01' where id = $1", [s.minor]);
    const cleared = await one<{ eligibility_waiver: string | null }>("select eligibility_waiver from players where id = $1", [s.minor]);
    expect(cleared.eligibility_waiver).toBeNull();
  });

  it("date de début avancée : un·e majeur·e sans autorisation devenu·e mineur·e → PARENTAL_CONSENT_REQUIRED", async () => {
    // Majeur·e le 2027-04-10 (18 ans le jour même), sans autorisation parentale.
    const t = await seedTournament();
    await submitCommitted(t, {
      players: [...players3(), player({ first_name: "Juste", birth_date: "2009-04-10", parental_consent: false })],
    });
    // La veille, il/elle serait mineur·e.
    await expectRaise(
      asUser(f.manager54, (q) => q("update tournaments set starts_on = '2027-04-09' where id = $1", [t.id])),
      "PARENTAL_CONSENT_REQUIRED",
    );
    // Repousser la date ou modifier autre chose reste possible.
    await asUser(f.manager54, (q) =>
      q("update tournaments set starts_on = '2027-04-11', ends_on = '2027-04-11' where id = $1", [t.id]),
    );
    await asUser(f.manager54, (q) => q("update tournaments set name = 'Renommé', starts_on = starts_on where id = $1", [t.id]));
    // Avec l'autorisation, avancer la date est accepté.
    await db.query(
      "update players set parental_consent = true where team_id in (select id from teams where tournament_id = $1)",
      [t.id],
    );
    await asUser(f.manager54, (q) => q("update tournaments set starts_on = '2027-04-09' where id = $1", [t.id]));
  });

  it("droit à l'image exigé : le retirer → IMAGE_CONSENT_REQUIRED", async () => {
    const s = await seedPlayers({ requireImageConsent: true });
    await expectRaise(
      asUser(f.manager54, (q) => q("update players set image_consent = false where id = $1", [s.minor])),
      "IMAGE_CONSENT_REQUIRED",
    );
    const free = await seedPlayers();
    await asUser(f.manager54, (q) => q("update players set image_consent = false where id = $1", [free.minor]));
  });

  it("modifications et suppressions journalisées : identifiants et noms de colonnes, sans valeurs", async () => {
    const s = await seedPlayers();
    await callCommitted(f.manager54, "update teams set name = 'Renommée', referent_email = 'neuf@example.org' where id = $1", [
      s.teamId,
    ]);
    await callCommitted(f.manager54, "update players set city = 'Metz', street = 'rue Neuve' where id = $1", [s.minor]);
    await callCommitted(f.manager54, "update players set city = city where id = $1", [s.adult]); // aucun changement
    await callCommitted(f.manager54, "select public.set_team_status($1, 'confirmed')", [s.teamId]);
    await callCommitted(f.manager54, "delete from players where id = $1", [s.adult]);
    await callCommitted(f.manager54, "delete from teams where id = $1", [s.teamId]);

    const rows = await db.query<{ action: string; entity_id: string; actor_id: string; details: unknown }>(
      `select action, entity_id, actor_id, details from audit_log
       where entity_id = any($1) and action <> 'team.registered' order by id`,
      [[s.teamId, s.minor, s.adult]],
    );
    expect(rows.map((r) => r.actor_id).every((a) => a === f.manager54)).toBe(true);
    expect(rows.map(({ action, entity_id, details }) => ({ action, entity_id, details }))).toEqual([
      {
        action: "team.updated",
        entity_id: s.teamId,
        details: { tournament_id: s.t.id, columns: ["name", "referent_email"] },
      },
      { action: "player.updated", entity_id: s.minor, details: { team_id: s.teamId, columns: ["city", "street"] } },
      {
        action: "team.status_changed",
        entity_id: s.teamId,
        details: expect.objectContaining({ from: "pending", to: "confirmed" }),
      },
      { action: "player.deleted", entity_id: s.adult, details: { team_id: s.teamId } },
      { action: "team.deleted", entity_id: s.teamId, details: { tournament_id: s.t.id } },
      // Suppression de l'équipe : la joueuse restante part en cascade.
      { action: "player.deleted", entity_id: s.minor, details: { team_id: s.teamId } },
    ]);
    const text = JSON.stringify(rows);
    for (const value of ["Metz", "Neuve", "neuf@example.org"]) expect(text).not.toContain(value);
  });
});
