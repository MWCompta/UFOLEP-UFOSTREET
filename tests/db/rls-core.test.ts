import { beforeAll, describe, expect, it } from "vitest";
import { asServiceRole, asUser, createUser, db, expectDenied } from "./harness";

type Fixtures = {
  architect: string;
  manager54: string;
  manager57: string;
  noRole: string;
  c54: string;
  c57: string;
};

let f: Fixtures;

async function committeeId(code: string): Promise<string> {
  const rows = await db.query<{ id: string }>(
    "select id from committees where code = $1",
    [code],
  );
  return rows[0].id;
}

beforeAll(async () => {
  const c54 = await committeeId("54");
  const c57 = await committeeId("57");
  const architect = await createUser();
  const manager54 = await createUser();
  const manager57 = await createUser();
  const noRole = await createUser();
  await db.query(
    "insert into role_assignments (user_id, role) values ($1, 'architect')",
    [architect],
  );
  await db.query(
    `insert into role_assignments (user_id, role, committee_id)
     values ($1, 'tournament_manager', $2), ($3, 'tournament_manager', $4)`,
    [manager54, c54, manager57, c57],
  );
  f = { architect, manager54, manager57, noRole, c54, c57 };
});

describe("RLS cœur — anon", () => {
  it("lit les comités et le dispositif actif", async () => {
    const committees = await asUser(null, (q) => q("select id from committees"));
    expect(committees).toHaveLength(101);
    const programs = await asUser(null, (q) =>
      q<{ slug: string }>("select slug from programs"),
    );
    expect(programs.map((p) => p.slug)).toContain("ufostreet");
  });

  it("ne lit pas un dispositif inactif ; l'architecte si", async () => {
    await db.query(
      `insert into programs (slug, name, theme, is_active)
       values ('rls-inactif', 'Inactif', '{}', false) on conflict (slug) do nothing`,
    );
    const anon = await asUser(null, (q) =>
      q("select 1 from programs where slug = 'rls-inactif'"),
    );
    expect(anon).toHaveLength(0);
    const arch = await asUser(f.architect, (q) =>
      q("select 1 from programs where slug = 'rls-inactif'"),
    );
    expect(arch).toHaveLength(1);
  });

  it("ne lit aucun profil, aucun rôle, aucun journal", async () => {
    // anon n'a aucun droit de lecture sur ces tables (refus avant même la RLS).
    await expectDenied(asUser(null, (q) => q("select id from profiles")));
    await expectDenied(asUser(null, (q) => q("select id from role_assignments")));
    await expectDenied(asUser(null, (q) => q("select id from audit_log")));
  });

  it("n'écrit nulle part", async () => {
    await expectDenied(asUser(null, (q) => q("update platform_settings set public_refresh_seconds = 30")));
    await expectDenied(asUser(null, (q) => q("update programs set name = 'X'")));
    await expectDenied(
      asUser(null, (q) =>
        q("insert into committees (code, name, department) values ('ZZ', 'Z', 'Z')"),
      ),
    );
  });
});

describe("RLS cœur — écritures interdites", () => {
  it("un utilisateur sans rôle ne s'attribue pas le rôle architecte", async () => {
    await expectDenied(
      asUser(f.noRole, (q) =>
        q("insert into role_assignments (user_id, role) values (auth.uid(), 'architect')"),
      ),
    );
  });

  it("aucune écriture directe sur role_assignments, même pour l'architecte", async () => {
    await expectDenied(
      asUser(f.architect, (q) =>
        q("insert into role_assignments (user_id, role) values ($1, 'architect')", [f.noRole]),
      ),
    );
    await expectDenied(
      asUser(f.manager54, (q) =>
        q("update role_assignments set committee_id = $1 where user_id = auth.uid()", [f.c57]),
      ),
    );
    await expectDenied(
      asUser(f.manager54, (q) => q("delete from role_assignments where user_id = auth.uid()")),
    );
  });

  it("aucune écriture directe sur audit_log", async () => {
    await expectDenied(
      asUser(f.architect, (q) =>
        q("insert into audit_log (action, entity) values ('x', 'y')"),
      ),
    );
    await expectDenied(asUser(f.architect, (q) => q("delete from audit_log")));
  });

  it("TRUNCATE refusé sur toutes les tables (la RLS ne s'y applique pas)", async () => {
    for (const t of [
      "programs",
      "committees",
      "profiles",
      "role_assignments",
      "platform_settings",
      "audit_log",
    ]) {
      await expectDenied(asUser(f.architect, (q) => q(`truncate ${t} cascade`)));
    }
  });

  it("le chargé 54 ne modifie pas le dispositif ni les comités", async () => {
    const updated = await asUser(f.manager54, (q) =>
      q("update programs set name = 'X' returning *"),
    );
    expect(updated).toHaveLength(0);
    await expectDenied(
      asUser(f.manager54, (q) =>
        q("insert into committees (code, name, department) values ('ZZ', 'Z', 'Z')"),
      ),
    );
  });

  it("le chargé 54 ne modifie pas les paramètres de la plateforme", async () => {
    const updated = await asUser(f.manager54, (q) =>
      q("update platform_settings set committee_managers_enabled = true returning *"),
    );
    expect(updated).toHaveLength(0);
  });

  it("l'architecte modifie les paramètres de la plateforme (journalisé)", async () => {
    const rows = await asUser(f.architect, async (q) => {
      await q("update platform_settings set public_refresh_seconds = 15");
      return q<{ actor_id: string; details: { old: { public_refresh_seconds: number }; new: { public_refresh_seconds: number } } }>(
        "select actor_id, details from audit_log where action = 'settings.updated' and actor_id = auth.uid()",
      );
    });
    expect(rows).toHaveLength(1);
    expect(rows[0].actor_id).toBe(f.architect);
    expect(rows[0].details.old.public_refresh_seconds).toBe(10);
    expect(rows[0].details.new.public_refresh_seconds).toBe(15);
  });
});

describe("RLS cœur — profils", () => {
  it("le chargé 54 ne voit pas le profil du chargé 57 ; l'architecte voit les deux", async () => {
    const asM54 = await asUser(f.manager54, (q) =>
      q<{ id: string }>("select id from profiles where id in ($1, $2)", [f.manager54, f.manager57]),
    );
    expect(asM54.map((r) => r.id)).toEqual([f.manager54]);
    const asArch = await asUser(f.architect, (q) =>
      q<{ id: string }>("select id from profiles where id in ($1, $2)", [f.manager54, f.manager57]),
    );
    expect(asArch.map((r) => r.id).sort()).toEqual([f.manager54, f.manager57].sort());
  });

  it("un utilisateur sans rôle ne voit que son propre profil", async () => {
    const rows = await asUser(f.noRole, (q) => q<{ id: string }>("select id from profiles"));
    expect(rows.map((r) => r.id)).toEqual([f.noRole]);
  });

  it("un·e responsable de comité voit les profils de son comité seulement si la fonction est activée", async () => {
    const cm = await createUser();
    await db.query(
      "insert into role_assignments (user_id, role, committee_id) values ($1, 'committee_manager', $2)",
      [cm, f.c54],
    );
    const sql = "select id from profiles where id in ($1, $2)";
    const disabled = await asUser(cm, (q) => q(sql, [f.manager54, f.manager57]));
    expect(disabled).toHaveLength(0);
    await db.query("update platform_settings set committee_managers_enabled = true");
    try {
      const enabled = await asUser(cm, (q) =>
        q<{ id: string }>(sql, [f.manager54, f.manager57]),
      );
      expect(enabled.map((r) => r.id)).toEqual([f.manager54]);
    } finally {
      await db.query("update platform_settings set committee_managers_enabled = false");
    }
  });

  it("le chargé 54 modifie son prénom", async () => {
    const rows = await asUser(f.manager54, (q) =>
      q<{ first_name: string }>(
        "update profiles set first_name = 'Camille' where id = auth.uid() returning first_name",
      ),
    );
    expect(rows).toEqual([{ first_name: "Camille" }]);
  });

  it("le chargé 54 ne modifie pas le profil d'un autre (0 ligne)", async () => {
    const rows = await asUser(f.manager54, (q) =>
      q("update profiles set first_name = 'X' where id = $1 returning *", [f.manager57]),
    );
    expect(rows).toHaveLength(0);
  });

  it("l'e-mail n'est pas modifiable (privilège de colonne), ni le sien ni celui d'un autre", async () => {
    await expectDenied(
      asUser(f.manager54, (q) =>
        q("update profiles set email = 'x@x.fr' where id = $1 returning *", [f.manager57]),
      ),
    );
    await expectDenied(
      asUser(f.manager54, (q) =>
        q("update profiles set email = 'x@x.fr' where id = auth.uid()"),
      ),
    );
    await expectDenied(
      asUser(f.manager54, (q) =>
        q("update profiles set is_anonymous = true where id = auth.uid()"),
      ),
    );
  });

  it("aucune création ni suppression directe de profil", async () => {
    await expectDenied(asUser(f.noRole, (q) => q("delete from profiles where id = auth.uid()")));
    await expectDenied(
      asUser(f.noRole, (q) =>
        q("insert into profiles (id, email) values (gen_random_uuid(), 'x@x.fr')"),
      ),
    );
  });
});

describe("RLS cœur — rôles", () => {
  it("chacun ne lit que ses propres rôles ; l'architecte lit tout", async () => {
    const mine = await asUser(f.manager54, (q) =>
      q<{ user_id: string }>("select user_id from role_assignments"),
    );
    expect(mine.map((r) => r.user_id)).toEqual([f.manager54]);
    const all = await asUser(f.architect, (q) =>
      q<{ user_id: string }>("select user_id from role_assignments where user_id in ($1, $2)", [
        f.manager54,
        f.manager57,
      ]),
    );
    expect(all).toHaveLength(2);
  });
});

describe("RLS cœur — fonctions d'accès", () => {
  it("is_architect() vrai pour l'architecte seulement", async () => {
    for (const [id, expected] of [
      [f.architect, true],
      [f.manager54, false],
      [f.manager57, false],
      [f.noRole, false],
      [null, false],
    ] as const) {
      const rows = await asUser(id, (q) => q<{ v: boolean }>("select public.is_architect() v"));
      expect(rows[0].v).toBe(expected);
    }
  });

  it("has_committee_role(54, tournament_manager) vrai pour le chargé 54 seulement", async () => {
    for (const [id, expected] of [
      [f.architect, false],
      [f.manager54, true],
      [f.manager57, false],
      [f.noRole, false],
      [null, false],
    ] as const) {
      const rows = await asUser(id, (q) =>
        q<{ v: boolean }>(
          "select public.has_committee_role($1, '{tournament_manager}') v",
          [f.c54],
        ),
      );
      expect(rows[0].v).toBe(expected);
    }
  });

  it("can_manage_committee_access : architecte oui, chargé de tournoi non", async () => {
    const arch = await asUser(f.architect, (q) =>
      q<{ v: boolean }>("select public.can_manage_committee_access($1) v", [f.c54]),
    );
    expect(arch[0].v).toBe(true);
    const m54 = await asUser(f.manager54, (q) =>
      q<{ v: boolean }>("select public.can_manage_committee_access($1) v", [f.c54]),
    );
    expect(m54[0].v).toBe(false);
  });

  it("les fonctions security definer ont un search_path vide", async () => {
    const rows = await db.query<{ proname: string }>(
      `select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'public' and p.prosecdef
         and not coalesce(p.proconfig @> array['search_path=""'], false)`,
    );
    expect(rows).toEqual([]);
  });
});

describe("RLS cœur — contrôles globaux", () => {
  it("la RLS est activée sur toutes les tables publiques", async () => {
    const rows = await db.query(
      "select tablename from pg_tables where schemaname = 'public' and not rowsecurity",
    );
    expect(rows).toEqual([]);
  });

  it("chaque table publique a au moins une politique (hors tables internes du rôle de service)", async () => {
    const rows = await db.query(
      `select t.tablename from pg_tables t
       where t.schemaname = 'public'
         -- RLS sans politique : service_role uniquement, ou lecture par une RPC (module 8, gamification)
         and t.tablename not in ('auth_mail_attempts', 'registration_attempts', 'tournament_import_salts', 'presence_freezes', 'presence_checks',
                                 'round_launch_delays', 'team_trophies', 'tournament_challenges')
         and not exists (select 1 from pg_policies p
                         where p.schemaname = 'public' and p.tablename = t.tablename)`,
    );
    expect(rows).toEqual([]);
  });

  it("l'architecte modifie le thème du dispositif → audit program.updated", async () => {
    const rows = await asUser(f.architect, async (q) => {
      const updated = await q(
        `update programs set theme = jsonb_set(theme, '{colors,accent}', '"#FF0000"')
         where slug = 'ufostreet' returning id`,
      );
      expect(updated).toHaveLength(1);
      return q<{
        actor_id: string;
        entity: string;
        details: { old_theme: { colors: { accent: string } }; new_theme: { colors: { accent: string } } };
      }>(
        "select actor_id, entity, details from audit_log where action = 'program.updated' and actor_id = auth.uid()",
      );
    });
    expect(rows).toHaveLength(1);
    expect(rows[0].actor_id).toBe(f.architect);
    expect(rows[0].entity).toBe("program");
    expect(rows[0].details.old_theme.colors.accent).toBe("#E4002B");
    expect(rows[0].details.new_theme.colors.accent).toBe("#FF0000");
  });
  it("l'architecte crée puis supprime un dispositif → audit program.created / program.deleted", async () => {
    const rows = await asUser(f.architect, async (q) => {
      const [{ id }] = await q<{ id: string }>(
        `insert into programs (slug, name, theme) values ('rls-audit', 'Audit', '{}') returning id`,
      );
      await q("delete from programs where id = $1", [id]);
      return q<{ action: string; actor_id: string; entity_id: string }>(
        `select action, actor_id, entity_id from audit_log
         where action in ('program.created', 'program.deleted') and entity_id = $1
         order by id`,
        [id],
      );
    });
    expect(rows.map((r) => r.action)).toEqual(["program.created", "program.deleted"]);
    expect(rows.every((r) => r.actor_id === f.architect)).toBe(true);
  });

  it("aucune table publique n'accorde TRUNCATE, REFERENCES ou TRIGGER à anon/authenticated", async () => {
    const rows = await db.query(
      `select c.relname, r.rolname, p.priv
       from pg_class c
       join pg_namespace n on n.oid = c.relnamespace
       cross join (values ('anon'), ('authenticated')) r(rolname)
       cross join (values ('TRUNCATE'), ('REFERENCES'), ('TRIGGER')) p(priv)
       where n.nspname = 'public' and c.relkind in ('r', 'p')
         and has_table_privilege(r.rolname, c.oid, p.priv)`,
    );
    expect(rows).toEqual([]);
  });

  it("anon/authenticated n'ont pas d'usage sur la séquence du journal", async () => {
    const rows = await db.query<{ anon: boolean; auth: boolean }>(
      `select has_sequence_privilege('anon', pg_get_serial_sequence('public.audit_log', 'id'), 'USAGE') anon,
              has_sequence_privilege('authenticated', pg_get_serial_sequence('public.audit_log', 'id'), 'USAGE') auth`,
    );
    expect(rows).toEqual([{ anon: false, auth: false }]);
  });

  it("handle_new_user n'est exécutable ni par anon ni par authenticated", async () => {
    const rows = await db.query<{ anon: boolean; auth: boolean }>(
      `select has_function_privilege('anon', 'public.handle_new_user()', 'EXECUTE') anon,
              has_function_privilege('authenticated', 'public.handle_new_user()', 'EXECUTE') auth`,
    );
    expect(rows).toEqual([{ anon: false, auth: false }]);
  });

  it("service_role (BYPASSRLS) lit le journal et modifie les paramètres", async () => {
    const res = await asServiceRole(async (q) => {
      await q("select id from audit_log limit 1");
      const n = await q<{ n: string }>("select count(*) n from audit_log");
      const updated = await q<{ public_refresh_seconds: number }>(
        "update platform_settings set public_refresh_seconds = 20 returning public_refresh_seconds",
      );
      return { n: Number(n[0].n), updated };
    });
    const total = await db.query<{ n: string }>("select count(*) n from audit_log");
    expect(res.n).toBe(Number(total[0].n));
    expect(res.updated).toEqual([{ public_refresh_seconds: 20 }]);
  });
});
