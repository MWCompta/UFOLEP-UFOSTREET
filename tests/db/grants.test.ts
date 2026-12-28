import { describe, expect, it } from "vitest";
import { db } from "./harness";

// Garde-fou : les droits de table effectivement accordés correspondent à la politique voulue.
// (Les projets Supabase récents n'accordent rien par défaut : un oubli casse l'API en production.)
type Row = { relname: string; anon_sel: boolean; auth_sel: boolean; auth_ins: boolean; svc_sel: boolean };

// Module 8 (gamification) : figement, contrôles, retards relevés, trophées, lus par public_gamification seulement.
const INTERNAL_TABLES = [
  "auth_mail_attempts",
  "registration_attempts",
  "tournament_import_salts",
  "presence_freezes",
  "presence_checks",
  "round_launch_delays",
  "team_trophies",
  "tournament_challenges",
];
// Lecture authenticated colonne par colonne (une colonne réservée aux RPC) : vérifiées plus bas.
const COLUMN_GRANTED_TABLES = ["staff_tokens", "tournaments", "workshops"];

describe("droits de table explicites", () => {
  it("chaque table publique est lisible par les utilisateurs connectés et le rôle de service", async () => {
    const rows = await db.query<Row>(`
      select c.relname,
        has_table_privilege('anon', c.oid, 'select') anon_sel,
        has_table_privilege('authenticated', c.oid, 'select') auth_sel,
        has_table_privilege('authenticated', c.oid, 'insert') auth_ins,
        has_table_privilege('service_role', c.oid, 'select') svc_sel
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind = 'r' order by 1`);
    expect(rows.length).toBeGreaterThan(0);
    for (const r of rows) {
      // registration_attempts : table interne (limitation de débit), rôle de service uniquement.
      if (INTERNAL_TABLES.includes(r.relname)) continue;
      if (!COLUMN_GRANTED_TABLES.includes(r.relname)) expect(r.auth_sel, `${r.relname} lisible par authenticated`).toBe(true);
      expect(r.svc_sel, `${r.relname} lisible par service_role`).toBe(true);
    }
    const anonReadable = rows.filter((r) => r.anon_sel).map((r) => r.relname);
    expect(anonReadable).toEqual([
      "activities",
      "activity_families",
      "category_templates",
      "committees",
      "platform_settings",
      "programs",
      "seasons",
      "tournament_categories",
    ]);
    // tournaments / workshops : lecture anon colonne par colonne (voir plus bas).
    // teams, players : données personnelles, jamais anon (le public passe par la vue public_teams).
    expect(anonReadable).not.toContain("teams");
    expect(anonReadable).not.toContain("players");
    const authInsert = rows.filter((r) => r.auth_ins).map((r) => r.relname);
    expect(authInsert).toEqual([
      "activities",
      "activity_families",
      "committees",
      "programs",
      "tournament_categories",
      "tournaments",
      "tutorial_views",
    ]);
    // workshops : insert / update colonne par colonne (voir plus bas).
  });

  it("teams / players : aucun droit anon, aucun insert direct ; vue public_teams en lecture seule", async () => {
    const rows = await db.query<{ relname: string; anon_any: boolean; auth_ins: boolean; svc_ins: boolean }>(`
      select c.relname,
        has_any_column_privilege('anon', c.oid, 'select')
          or has_table_privilege('anon', c.oid, 'insert, update, delete, truncate, references, trigger') anon_any,
        has_table_privilege('authenticated', c.oid, 'insert') auth_ins,
        has_table_privilege('service_role', c.oid, 'insert') svc_ins
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relname in ('teams', 'players') order by 1`);
    expect(rows).toEqual([
      { relname: "players", anon_any: false, auth_ins: false, svc_ins: true },
      { relname: "teams", anon_any: false, auth_ins: false, svc_ins: true },
    ]);
    const view = await db.query<{ anon_sel: boolean; anon_write: boolean; auth_write: boolean }>(`
      select has_table_privilege('anon', 'public.public_teams', 'select') anon_sel,
        has_table_privilege('anon', 'public.public_teams', 'insert, update, delete') anon_write,
        has_table_privilege('authenticated', 'public.public_teams', 'insert, update, delete') auth_write`);
    expect(view).toEqual([{ anon_sel: true, anon_write: false, auth_write: false }]);
  });

  it("staff_tokens / staff_grants : aucun droit anon ; authenticated en lecture seule (écritures par RPC)", async () => {
    const rows = await db.query<{ relname: string; anon_any: boolean; auth_sel: boolean; auth_write: boolean }>(`
      select c.relname,
        has_any_column_privilege('anon', c.oid, 'select')
          or has_table_privilege('anon', c.oid, 'insert, update, delete, truncate, references, trigger') anon_any,
        has_any_column_privilege('authenticated', c.oid, 'select') auth_sel,
        has_any_column_privilege('authenticated', c.oid, 'insert, update')
          or has_table_privilege('authenticated', c.oid, 'delete, truncate, references, trigger') auth_write
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relname in ('staff_tokens', 'staff_grants') order by 1`);
    expect(rows).toEqual([
      { relname: "staff_grants", anon_any: false, auth_sel: true, auth_write: false },
      { relname: "staff_tokens", anon_any: false, auth_sel: true, auth_write: false },
    ]);
    // Lien chiffré : lisible seulement par la RPC staff_token_ciphertext (chargé, accès actif).
    const cols = await db.query<{ attname: string; auth_sel: boolean; svc_sel: boolean }>(`
      select a.attname,
        has_column_privilege('authenticated', 'public.staff_tokens', a.attname, 'select') auth_sel,
        has_column_privilege('service_role', 'public.staff_tokens', a.attname, 'select') svc_sel
      from pg_attribute a
      where a.attrelid = 'public.staff_tokens'::regclass and a.attnum > 0 and not a.attisdropped
      order by a.attnum`);
    expect(cols.filter((c) => !c.auth_sel).map((c) => c.attname)).toEqual(["token_ciphertext"]);
    expect(cols.every((c) => c.svc_sel)).toBe(true);
    const fn = await db.query<{ anon_x: boolean; auth_x: boolean }>(`
      select has_function_privilege('anon', 'public.staff_token_ciphertext(uuid)', 'execute') anon_x,
        has_function_privilege('authenticated', 'public.staff_token_ciphertext(uuid)', 'execute') auth_x`);
    expect(fn).toEqual([{ anon_x: false, auth_x: true }]);
  });

  it("registration_attempts : service_role uniquement (aucun droit anon ni authenticated)", async () => {
    const rows = await db.query<{ anon_any: boolean; auth_any: boolean; svc_sel: boolean; rls: boolean }>(`
      select
        has_any_column_privilege('anon', c.oid, 'select, insert, update, references')
          or has_table_privilege('anon', c.oid, 'delete, truncate, trigger') anon_any,
        has_any_column_privilege('authenticated', c.oid, 'select, insert, update, references')
          or has_table_privilege('authenticated', c.oid, 'delete, truncate, trigger') auth_any,
        has_table_privilege('service_role', c.oid, 'select') svc_sel,
        c.relrowsecurity rls
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relname = 'registration_attempts'`);
    expect(rows).toEqual([{ anon_any: false, auth_any: false, svc_sel: true, rls: true }]);
    const fn = await db.query<{ anon_x: boolean; auth_x: boolean }>(`
      select has_function_privilege('anon', 'public.check_registration_rate(text, text)', 'execute') anon_x,
        has_function_privilege('authenticated', 'public.check_registration_rate(text, text)', 'execute') auth_x`);
    expect(fn).toEqual([{ anon_x: false, auth_x: false }]);
    const svc = await db.query<{ rate: boolean; submit: boolean; open_to_public: boolean }>(`
      select has_function_privilege('service_role', 'public.check_registration_rate(text, text)', 'execute') rate,
        has_function_privilege('service_role', 'public.submit_team_registration(text, uuid, jsonb, jsonb)', 'execute') submit,
        has_function_privilege('anon', 'public.submit_team_registration(text, uuid, jsonb, jsonb)', 'execute')
          or has_function_privilege('authenticated', 'public.submit_team_registration(text, uuid, jsonb, jsonb)', 'execute') open_to_public`);
    expect(svc).toEqual([{ rate: true, submit: true, open_to_public: false }]);
  });

  it("auth_mail_attempts : service_role uniquement (aucun droit anon ni authenticated)", async () => {
    const rows = await db.query<{ anon_any: boolean; auth_any: boolean; svc_sel: boolean; rls: boolean }>(`
      select
        has_any_column_privilege('anon', c.oid, 'select, insert, update, references')
          or has_table_privilege('anon', c.oid, 'delete, truncate, trigger') anon_any,
        has_any_column_privilege('authenticated', c.oid, 'select, insert, update, references')
          or has_table_privilege('authenticated', c.oid, 'delete, truncate, trigger') auth_any,
        has_table_privilege('service_role', c.oid, 'select') svc_sel,
        c.relrowsecurity rls
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relname = 'auth_mail_attempts'`);
    expect(rows).toEqual([{ anon_any: false, auth_any: false, svc_sel: true, rls: true }]);
    const fn = await db.query<{ anon_x: boolean; auth_x: boolean; svc_x: boolean }>(`
      select has_function_privilege('anon', 'public.check_auth_mail_rate(text, text)', 'execute') anon_x,
        has_function_privilege('authenticated', 'public.check_auth_mail_rate(text, text)', 'execute') auth_x,
        has_function_privilege('service_role', 'public.check_auth_mail_rate(text, text)', 'execute') svc_x`);
    expect(fn).toEqual([{ anon_x: false, auth_x: false, svc_x: true }]);
  });

  it("import_teams : authenticated seulement ; _register_team reste interne", async () => {
    const rows = await db.query<{ anon_x: boolean; auth_x: boolean; svc_x: boolean; reg_x: boolean }>(`
      select has_function_privilege('anon', 'public.import_teams(uuid, jsonb)', 'execute') anon_x,
        has_function_privilege('authenticated', 'public.import_teams(uuid, jsonb)', 'execute') auth_x,
        has_function_privilege('service_role', 'public.import_teams(uuid, jsonb)', 'execute') svc_x,
        has_function_privilege('authenticated', 'public._register_team(uuid, uuid, jsonb, jsonb, text, text)', 'execute') reg_x`);
    expect(rows).toEqual([{ anon_x: false, auth_x: true, svc_x: false, reg_x: false }]);
  });

  it("create_teams_from_free_agents : authenticated seulement", async () => {
    const rows = await db.query<{ anon_x: boolean; auth_x: boolean; svc_x: boolean }>(`
      select has_function_privilege('anon', 'public.create_teams_from_free_agents(uuid, jsonb)', 'execute') anon_x,
        has_function_privilege('authenticated', 'public.create_teams_from_free_agents(uuid, jsonb)', 'execute') auth_x,
        has_function_privilege('service_role', 'public.create_teams_from_free_agents(uuid, jsonb)', 'execute') svc_x`);
    expect(rows).toEqual([{ anon_x: false, auth_x: true, svc_x: false }]);
  });

  it("free_agents : aucun droit anon, aucun insert direct ; submit_free_agent réservée au rôle de service", async () => {
    const rows = await db.query<{ anon_any: boolean; auth_sel: boolean; auth_ins: boolean; svc_ins: boolean; rls: boolean }>(`
      select has_table_privilege('anon', c.oid, 'select, insert, update, delete') anon_any,
        has_table_privilege('authenticated', c.oid, 'select') auth_sel,
        has_table_privilege('authenticated', c.oid, 'insert') auth_ins,
        has_table_privilege('service_role', c.oid, 'insert') svc_ins,
        c.relrowsecurity rls
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relname = 'free_agents'`);
    expect(rows).toEqual([{ anon_any: false, auth_sel: true, auth_ins: false, svc_ins: true, rls: true }]);
    const fn = await db.query<{ anon_x: boolean; auth_x: boolean; svc_x: boolean }>(`
      select has_function_privilege('anon', 'public.submit_free_agent(text, uuid, jsonb)', 'execute') anon_x,
        has_function_privilege('authenticated', 'public.submit_free_agent(text, uuid, jsonb)', 'execute') auth_x,
        has_function_privilege('service_role', 'public.submit_free_agent(text, uuid, jsonb)', 'execute') svc_x`);
    expect(fn).toEqual([{ anon_x: false, auth_x: false, svc_x: true }]);
    const cols = await db.query<{ attname: string }>(`
      select a.attname from pg_attribute a
      where a.attrelid = 'public.free_agents'::regclass and a.attnum > 0 and not a.attisdropped
        and has_column_privilege('authenticated', 'public.free_agents', a.attname, 'update')
      order by 1`);
    const updatable = cols.map((c) => c.attname);
    for (const forbidden of ["team_id", "tournament_id", "in_qpv", "qpv_code", "in_frr", "idempotency_key", "street"]) {
      expect(updatable).not.toContain(forbidden);
    }
    expect(updatable).toContain("status");
  });

  it("qpv_areas / frr_communes : lecture authenticated seulement, écriture service_role", async () => {
    const rows = await db.query<{ relname: string; anon_any: boolean; auth_sel: boolean; auth_write: boolean; svc_ins: boolean; rls: boolean }>(`
      select c.relname,
        has_any_column_privilege('anon', c.oid, 'select, insert, update, references')
          or has_table_privilege('anon', c.oid, 'delete, truncate, trigger') anon_any,
        has_table_privilege('authenticated', c.oid, 'select') auth_sel,
        has_any_column_privilege('authenticated', c.oid, 'insert, update')
          or has_table_privilege('authenticated', c.oid, 'delete, truncate, references, trigger') auth_write,
        has_table_privilege('service_role', c.oid, 'insert') svc_ins,
        c.relrowsecurity rls
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relname in ('qpv_areas', 'frr_communes') order by 1`);
    expect(rows).toEqual([
      { relname: "frr_communes", anon_any: false, auth_sel: true, auth_write: false, svc_ins: true, rls: true },
      { relname: "qpv_areas", anon_any: false, auth_sel: true, auth_write: false, svc_ins: true, rls: true },
    ]);
    const fn = await db.query<{ anon_x: boolean; auth_x: boolean; svc_x: boolean }>(`
      select has_function_privilege('anon', 'public.locate_priority_areas(double precision, double precision, text)', 'execute') anon_x,
        has_function_privilege('authenticated', 'public.locate_priority_areas(double precision, double precision, text)', 'execute') auth_x,
        has_function_privilege('service_role', 'public.locate_priority_areas(double precision, double precision, text)', 'execute') svc_x`);
    expect(fn).toEqual([{ anon_x: false, auth_x: true, svc_x: true }]);
  });

  it("players : localisation lisible par le chargé ; seules les coordonnées sont modifiables, pas le résultat", async () => {
    const rows = await db.query<{ attname: string; anon_sel: boolean; auth_sel: boolean; auth_upd: boolean }>(`
      select a.attname,
        has_column_privilege('anon', 'public.players', a.attname, 'select') anon_sel,
        has_column_privilege('authenticated', 'public.players', a.attname, 'select') auth_sel,
        has_column_privilege('authenticated', 'public.players', a.attname, 'update') auth_upd
      from pg_attribute a
      where a.attrelid = 'public.players'::regclass
        and a.attname in ('longitude', 'latitude', 'insee_code', 'in_qpv', 'qpv_code', 'in_frr')
      order by a.attname`);
    expect(rows).toEqual([
      { attname: "in_frr", anon_sel: false, auth_sel: true, auth_upd: false },
      { attname: "in_qpv", anon_sel: false, auth_sel: true, auth_upd: false },
      { attname: "insee_code", anon_sel: false, auth_sel: true, auth_upd: true },
      { attname: "latitude", anon_sel: false, auth_sel: true, auth_upd: true },
      { attname: "longitude", anon_sel: false, auth_sel: true, auth_upd: true },
      { attname: "qpv_code", anon_sel: false, auth_sel: true, auth_upd: false },
    ]);
    const priority = await db.query(
      "select 1 from pg_attribute where attrelid = 'public.teams'::regclass and attname = 'priority_area' and not attisdropped",
    );
    expect(priority).toHaveLength(0);
  });

  it("workshops : anon lit les colonnes publiques mais pas educators", async () => {
    const r = await db.query<{ label: boolean; educators: boolean }>(
      `select has_column_privilege('anon', 'public.workshops', 'label', 'select') label,
              has_column_privilege('anon', 'public.workshops', 'educators', 'select') educators`);
    expect(r[0]).toEqual({ label: true, educators: false });
  });

  it("tournaments : anon lit les colonnes des pages publiques mais pas created_by", async () => {
    const rows = await db.query<{ attname: string; anon_sel: boolean }>(
      `select a.attname, has_column_privilege('anon', 'public.tournaments', a.attname, 'select') anon_sel
       from pg_attribute a
       where a.attrelid = 'public.tournaments'::regclass and a.attnum > 0 and not a.attisdropped
       order by a.attnum`);
    const readable = rows.filter((r) => r.anon_sel).map((r) => r.attname);
    expect(rows.filter((r) => !r.anon_sel).map((r) => r.attname)).toEqual(["created_by"]);
    // Colonnes lues par les pages publiques : TOURNAMENT_COLUMNS (src/lib/tournaments/access.ts).
    const publicColumns =
      "id, committee_id, program_id, season_id, slug, name, event_type, starts_on, ends_on, location, description, status, settings, finals, structure_logo_path, structure_name, poster_image_path, poster_pdf_path";
    for (const column of publicColumns.split(", ")) {
      expect(readable, `tournaments.${column} lisible par anon`).toContain(column);
    }
  });

  it("tournaments / workshops : aucun droit d'écriture anon (révocation de table avant les droits par colonne)", async () => {
    const rows = await db.query<{ relname: string; anon_table: boolean; anon_write: boolean }>(`
      select c.relname,
        has_table_privilege('anon', c.oid, 'select') anon_table,
        has_any_column_privilege('anon', c.oid, 'insert, update, references')
          or has_table_privilege('anon', c.oid, 'delete, truncate, trigger') anon_write
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relname in ('tournaments', 'workshops') order by 1`);
    expect(rows).toEqual([
      { relname: "tournaments", anon_table: false, anon_write: false },
      { relname: "workshops", anon_table: false, anon_write: false },
    ]);
  });
  it("planning : six tables sans aucun droit anon ni écriture directe ; RPC réservées aux utilisateurs connectés", async () => {
    const rows = await db.query<{ relname: string; anon_any: boolean; auth_sel: boolean; auth_write: boolean; svc_sel: boolean; svc_write: boolean; rls: boolean }>(`
      select c.relname,
        has_any_column_privilege('anon', c.oid, 'select, insert, update, references')
          or has_table_privilege('anon', c.oid, 'delete, truncate, trigger') anon_any,
        has_table_privilege('authenticated', c.oid, 'select') auth_sel,
        has_any_column_privilege('authenticated', c.oid, 'insert, update, references')
          or has_table_privilege('authenticated', c.oid, 'delete, truncate, trigger') auth_write,
        has_table_privilege('service_role', c.oid, 'select') svc_sel,
        has_any_column_privilege('service_role', c.oid, 'insert, update')
          or has_table_privilege('service_role', c.oid, 'delete') svc_write,
        c.relrowsecurity rls
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public'
        and c.relname in ('schedules', 'schedule_days', 'schedule_breaks', 'matches', 'match_teams', 'play_groups')
      order by 1`);
    expect(rows.map((r) => r.relname)).toEqual([
      "match_teams", "matches", "play_groups", "schedule_breaks", "schedule_days", "schedules",
    ]);
    // matches.request_id (rejeu des rencontres libres) : écrit par create_free_match seulement.
    const [reqCol] = await db.query<Record<string, boolean>>(`
      select
        has_column_privilege('anon', 'public.matches', 'request_id', 'select') anon_sel,
        has_column_privilege('authenticated', 'public.matches', 'request_id', 'insert, update') auth_write,
        has_column_privilege('service_role', 'public.matches', 'request_id', 'insert, update') svc_write,
        to_regprocedure('public.create_free_match(uuid, uuid, uuid, uuid[])') is null old_gone`);
    expect(reqCol).toEqual({ anon_sel: false, auth_write: false, svc_write: false, old_gone: true });
    for (const r of rows) {
      expect(r, r.relname).toMatchObject({ anon_any: false, auth_sel: true, auth_write: false, svc_sel: true, svc_write: false, rls: true });
    }
    const fn = await db.query<Record<string, boolean>>(`
      select
        has_function_privilege('anon', 'public.save_schedule(uuid, int, jsonb)', 'execute') save_anon,
        has_function_privilege('authenticated', 'public.save_schedule(uuid, int, jsonb)', 'execute') save_auth,
        has_function_privilege('service_role', 'public.save_schedule(uuid, int, jsonb)', 'execute') save_svc,
        has_function_privilege('anon', 'public.publish_schedule(uuid, int, jsonb)', 'execute') pub_anon,
        has_function_privilege('authenticated', 'public.publish_schedule(uuid, int, jsonb)', 'execute') pub_auth,
        has_function_privilege('service_role', 'public.publish_schedule(uuid, int, jsonb)', 'execute') pub_svc,
        has_function_privilege('anon', 'public.unpublish_schedule(uuid)', 'execute') unpub_anon,
        has_function_privilege('authenticated', 'public.unpublish_schedule(uuid)', 'execute') unpub_auth,
        has_function_privilege('service_role', 'public.unpublish_schedule(uuid)', 'execute') unpub_svc,
        has_function_privilege('anon', 'public.public_schedule(text)', 'execute') pubread_anon,
        has_function_privilege('authenticated', 'public.public_schedule(text)', 'execute') pubread_auth,
        has_function_privilege('anon', 'public.staff_schedule(uuid)', 'execute') staff_anon,
        has_function_privilege('authenticated', 'public.staff_schedule(uuid)', 'execute') staff_auth,
        has_function_privilege('service_role', 'public.staff_schedule(uuid)', 'execute') staff_svc,
        has_function_privilege('anon', 'public.set_play_groups(uuid, jsonb, boolean)', 'execute') groups_anon,
        has_function_privilege('authenticated', 'public.set_play_groups(uuid, jsonb, boolean)', 'execute') groups_auth,
        has_function_privilege('service_role', 'public.set_play_groups(uuid, jsonb, boolean)', 'execute') groups_svc`);
    expect(fn).toEqual([
      {
        save_anon: false, save_auth: true, save_svc: false,
        pub_anon: false, pub_auth: true, pub_svc: false,
        unpub_anon: false, unpub_auth: true, unpub_svc: false,
        pubread_anon: true, pubread_auth: true,
        staff_anon: false, staff_auth: true, staff_svc: false,
        groups_anon: false, groups_auth: true, groups_svc: false,
      },
    ]);
  });
  it("résultats : six tables sans droit anon ni écriture directe ; anon n'exécute que public_results", async () => {
    const tables = ["match_forfeits", "match_result_teams", "match_results", "result_corrections", "story_results", "tie_draws"];
    const rows = await db.query<{ relname: string; anon_any: boolean; auth_sel: boolean; auth_write: boolean; svc_sel: boolean; svc_write: boolean; rls: boolean }>(`
      select c.relname,
        has_any_column_privilege('anon', c.oid, 'select, insert, update, references')
          or has_table_privilege('anon', c.oid, 'delete, truncate, trigger') anon_any,
        has_table_privilege('authenticated', c.oid, 'select') auth_sel,
        has_any_column_privilege('authenticated', c.oid, 'insert, update, references')
          or has_table_privilege('authenticated', c.oid, 'delete, truncate, trigger') auth_write,
        has_table_privilege('service_role', c.oid, 'select') svc_sel,
        has_any_column_privilege('service_role', c.oid, 'insert, update')
          or has_table_privilege('service_role', c.oid, 'delete') svc_write,
        c.relrowsecurity rls
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relname = any ($1) order by 1`, [tables]);
    expect(rows.map((r) => r.relname)).toEqual(tables);
    for (const r of rows) {
      expect(r, r.relname).toMatchObject({ anon_any: false, auth_sel: true, auth_write: false, svc_sel: true, svc_write: false, rls: true });
    }
    const fns: [string, boolean][] = [
      ["public.public_results(text)", true],
      ["public.staff_results(uuid)", false],
      ["public.save_match_result(uuid, int, jsonb, text)", false],
      ["public.create_free_match(uuid, uuid, uuid, uuid[], uuid)", false],
      ["public.save_story_result(uuid, uuid, boolean, int)", false],
      ["public.set_tie_draw(uuid, uuid, uuid[])", false],
      ["public.declare_day_forfeit(uuid)", false],
      ["public.mark_forfeit(uuid)", false],
    ];
    for (const [fn, anon] of fns) {
      const [r] = await db.query<{ anon: boolean; auth: boolean; svc: boolean }>(
        `select has_function_privilege('anon', $1, 'execute') anon,
           has_function_privilege('authenticated', $1, 'execute') auth,
           has_function_privilege('service_role', $1, 'execute') svc`,
        [fn],
      );
      expect(r, fn).toEqual({ anon, auth: true, svc: false });
    }
    for (const fn of [
      "public._result_deadline(uuid)",
      "public._match_start(uuid)",
      "public._break_index(uuid)",
      "public._can_score_table(uuid)",
      "public._forfeit_team_matches(uuid)",
      "public._match_timeline_entry(uuid)",
      "public._results_open(uuid)",
      "public._canonical_result(jsonb)",
      "public._stored_result(uuid)",
      "public._author_name(uuid, uuid)",
      "public._results_payload(uuid, boolean)",
      "public.teams_forfeit_at()",
    ]) {
      const [r] = await db.query<{ anon: boolean; auth: boolean; svc: boolean }>(
        `select has_function_privilege('anon', $1, 'execute') anon,
           has_function_privilege('authenticated', $1, 'execute') auth,
           has_function_privilege('service_role', $1, 'execute') svc`,
        [fn],
      );
      expect(r, fn).toEqual({ anon: false, auth: false, svc: false });
    }
  });
  it("déroulé en direct : deux tables sans droit anon ni écriture directe ; anon n'exécute que public_live", async () => {
    const tables = ["day_delays", "live_state"];
    const rows = await db.query<{ relname: string; anon_any: boolean; auth_sel: boolean; auth_write: boolean; svc_sel: boolean; svc_write: boolean; rls: boolean }>(`
      select c.relname,
        has_any_column_privilege('anon', c.oid, 'select, insert, update, references')
          or has_table_privilege('anon', c.oid, 'delete, truncate, trigger') anon_any,
        has_table_privilege('authenticated', c.oid, 'select') auth_sel,
        has_any_column_privilege('authenticated', c.oid, 'insert, update, references')
          or has_table_privilege('authenticated', c.oid, 'delete, truncate, trigger') auth_write,
        has_table_privilege('service_role', c.oid, 'select') svc_sel,
        has_any_column_privilege('service_role', c.oid, 'insert, update')
          or has_table_privilege('service_role', c.oid, 'delete') svc_write,
        c.relrowsecurity rls
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relname = any ($1) order by 1`, [tables]);
    expect(rows.map((r) => r.relname)).toEqual(tables);
    for (const r of rows) {
      expect(r, r.relname).toMatchObject({ anon_any: false, auth_sel: true, auth_write: false, svc_sel: true, svc_write: false, rls: true });
    }
    const fns: [string, boolean][] = [
      ["public.public_live(text)", true],
      ["public.live_launch(uuid, int, text, int, int, int, int)", false],
      ["public.live_pause(uuid)", false],
      ["public.live_resume(uuid)", false],
      ["public.live_stop(uuid)", false],
      ["public.live_set_delay(uuid, int, int, timestamptz)", false],
      ["public.set_workshop_closed(uuid, boolean, text)", false],
      ["public.set_screen(uuid, text, text)", false],
    ];
    for (const [fn, anon] of fns) {
      const [r] = await db.query<{ anon: boolean; auth: boolean; svc: boolean }>(
        `select has_function_privilege('anon', $1, 'execute') anon,
           has_function_privilege('authenticated', $1, 'execute') auth,
           has_function_privilege('service_role', $1, 'execute') svc`,
        [fn],
      );
      expect(r, fn).toEqual({ anon, auth: true, svc: false });
    }
    for (const fn of [
      "public._shift(uuid, int, timestamptz)",
      "public._notify_live(uuid)",
      "public._live_signal_by_match()",
      "public._live_signal_by_tournament()",
      "public._live_signal_row()",
      "public._workshop_closed_guard()",
      "public._live_guard(uuid)",
      "public._live_lock(uuid)",
      "public._live_slot_entry(uuid, int, text, int, int)",
    ]) {
      const [r] = await db.query<{ anon: boolean; auth: boolean; svc: boolean }>(
        `select has_function_privilege('anon', $1, 'execute') anon,
           has_function_privilege('authenticated', $1, 'execute') auth,
           has_function_privilege('service_role', $1, 'execute') svc`,
        [fn],
      );
      expect(r, fn).toEqual({ anon: false, auth: false, svc: false });
    }
  });
  it("phase finale : quatre tables sans droit anon ni écriture directe ; anon n'exécute que public_finals", async () => {
    const tables = ["final_brackets", "final_corrections", "final_matches", "final_periods"];
    const rows = await db.query<{ relname: string; anon_any: boolean; auth_sel: boolean; auth_write: boolean; svc_sel: boolean; svc_write: boolean; rls: boolean }>(`
      select c.relname,
        has_any_column_privilege('anon', c.oid, 'select, insert, update, references')
          or has_table_privilege('anon', c.oid, 'delete, truncate, trigger') anon_any,
        has_table_privilege('authenticated', c.oid, 'select') auth_sel,
        has_any_column_privilege('authenticated', c.oid, 'insert, update, references')
          or has_table_privilege('authenticated', c.oid, 'delete, truncate, trigger') auth_write,
        has_table_privilege('service_role', c.oid, 'select') svc_sel,
        has_any_column_privilege('service_role', c.oid, 'insert, update')
          or has_table_privilege('service_role', c.oid, 'delete') svc_write,
        c.relrowsecurity rls
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relname = any ($1) order by 1`, [tables]);
    expect(rows.map((r) => r.relname)).toEqual(tables);
    for (const r of rows) {
      expect(r, r.relname).toMatchObject({ anon_any: false, auth_sel: true, auth_write: false, svc_sel: true, svc_write: false, rls: true });
    }
    const fns: [string, boolean][] = [
      ["public.public_finals(text)", true],
      ["public.final_qualify(uuid, uuid, uuid[], jsonb)", false],
      ["public.final_cancel(uuid, uuid)", false],
      ["public.final_set_periods(uuid, jsonb)", false],
      ["public.final_save_period(uuid, int, int, int, text, text)", false],
      ["public.final_add_extra(uuid)", false],
      ["public.final_finish(uuid, uuid, int, int, text)", false],
      ["public.final_forfeit(uuid, uuid, text)", false],
      ["public.final_reopen(uuid, text)", false],
      ["public.live_launch_final(uuid, int, jsonb)", false],
    ];
    for (const [fn, anon] of fns) {
      const [r] = await db.query<{ anon: boolean; auth: boolean; svc: boolean }>(
        `select has_function_privilege('anon', $1, 'execute') anon,
           has_function_privilege('authenticated', $1, 'execute') auth,
           has_function_privilege('service_role', $1, 'execute') svc`,
        [fn],
      );
      expect(r, fn).toEqual({ anon, auth: true, svc: false });
    }
    for (const fn of [
      "public._category_qualified(uuid, uuid)",
      "public._finals_lock_by_match()",
      "public._finals_lock_by_team()",
      "public._finals_lock_by_category()",
      "public._finals_lock_team_row()",
      "public._finals_lock_workshop()",
      "public._finals_lock_new_match()",
      "public._live_signal_by_final_match()",
      "public._finals_guard(uuid, boolean)",
      "public._final_tie_rule(uuid)",
      "public._final_score(uuid)",
      "public._final_decide(int, int, text, int, int, text, boolean)",
      "public._final_prelim_rank(uuid, uuid)",
      "public._final_match_state(uuid)",
      "public._final_match_started(uuid)",
      "public._final_propagate(uuid)",
      "public._final_match_for_update(uuid)",
      "public._final_reason(text)",
      "public._final_default_templates()",
      "public._final_write_periods(uuid, jsonb, boolean)",
      "public._final_check_plan(jsonb, int, text)",
      // Unités de qualification (20261225001500).
      "public._unit_of_category(uuid)",
      "public._unit_categories(uuid, uuid)",
      "public._final_bracket_unit()",
      "public._category_delete_qualified()",
      "public._draw_projection(uuid[], uuid[])",
      "public._group_qualified(uuid, uuid)",
    ]) {
      const [r] = await db.query<{ anon: boolean; auth: boolean; svc: boolean }>(
        `select has_function_privilege('anon', $1, 'execute') anon,
           has_function_privilege('authenticated', $1, 'execute') auth,
           has_function_privilege('service_role', $1, 'execute') svc`,
        [fn],
      );
      expect(r, fn).toEqual({ anon: false, auth: false, svc: false });
    }
  });
  it("workshops : droits authenticated colonne par colonne ; motif illisible, fermeture par RPC seulement", async () => {
    // Toute colonne de workshops (y compris une colonne ajoutée plus tard) est lisible et
    // modifiable par authenticated, sauf le motif (closed_reason, jamais lisible) et la
    // fermeture (closed_at, closed_reason : set_workshop_closed seulement).
    const rows = await db.query<{ attname: string; sel: boolean; ins: boolean; upd: boolean; anon: boolean; svc: boolean }>(`
      select a.attname,
        has_column_privilege('authenticated', 'public.workshops', a.attname, 'select') sel,
        has_column_privilege('authenticated', 'public.workshops', a.attname, 'insert') ins,
        has_column_privilege('authenticated', 'public.workshops', a.attname, 'update') upd,
        has_column_privilege('anon', 'public.workshops', a.attname, 'select') anon,
        has_column_privilege('service_role', 'public.workshops', a.attname, 'select') svc
      from pg_attribute a
      where a.attrelid = 'public.workshops'::regclass and a.attnum > 0 and not a.attisdropped
      order by a.attnum`);
    const all = rows.map((r) => r.attname);
    expect(all).toContain("closed_at");
    expect(all).toContain("closed_reason");
    // educators : servi aux personnes du tournoi par workshop_educators, écrit par le chargé.
    expect(rows.filter((r) => r.sel).map((r) => r.attname)).toEqual(
      all.filter((c) => c !== "closed_reason" && c !== "educators"),
    );
    expect(rows.find((r) => r.attname === "educators")).toMatchObject({ sel: false, ins: true, upd: true, anon: false, svc: true });
    const writable = all.filter((c) => c !== "closed_at" && c !== "closed_reason");
    expect(rows.filter((r) => r.ins).map((r) => r.attname)).toEqual(writable);
    expect(rows.filter((r) => r.upd).map((r) => r.attname)).toEqual(writable);
    expect(rows.find((r) => r.attname === "closed_reason")).toMatchObject({ anon: false, svc: true });
    expect(rows.find((r) => r.attname === "closed_at")).toMatchObject({ anon: false });
    const [t] = await db.query<{ sel: boolean; ins: boolean; upd: boolean; del: boolean }>(`
      select has_table_privilege('authenticated', 'public.workshops', 'select') sel,
        has_table_privilege('authenticated', 'public.workshops', 'insert') ins,
        has_table_privilege('authenticated', 'public.workshops', 'update') upd,
        has_table_privilege('authenticated', 'public.workshops', 'delete') del`);
    expect(t).toEqual({ sel: false, ins: false, upd: false, del: true });
  });
  it("tournaments : authenticated lit tout sauf created_by ; écriture de table inchangée", async () => {
    const rows = await db.query<{ attname: string; sel: boolean; svc: boolean }>(`
      select a.attname,
        has_column_privilege('authenticated', 'public.tournaments', a.attname, 'select') sel,
        has_column_privilege('service_role', 'public.tournaments', a.attname, 'select') svc
      from pg_attribute a
      where a.attrelid = 'public.tournaments'::regclass and a.attnum > 0 and not a.attisdropped
      order by a.attnum`);
    const all = rows.map((r) => r.attname);
    expect(all).toContain("created_by");
    expect(rows.filter((r) => r.sel).map((r) => r.attname)).toEqual(all.filter((c) => c !== "created_by"));
    expect(rows.every((r) => r.svc)).toBe(true);
    const [t] = await db.query<{ sel: boolean; ins: boolean; upd: boolean; del: boolean }>(`
      select has_table_privilege('authenticated', 'public.tournaments', 'select') sel,
        has_table_privilege('authenticated', 'public.tournaments', 'insert') ins,
        has_table_privilege('authenticated', 'public.tournaments', 'update') upd,
        has_table_privilege('authenticated', 'public.tournaments', 'delete') del`);
    expect(t).toEqual({ sel: false, ins: true, upd: true, del: true });
  });
  it("workshop_educators : réservée aux utilisateurs connectés", async () => {
    const [r] = await db.query<{ anon: boolean; auth: boolean; svc: boolean }>(`
      select has_function_privilege('anon', 'public.workshop_educators(uuid)', 'execute') anon,
        has_function_privilege('authenticated', 'public.workshop_educators(uuid)', 'execute') auth,
        has_function_privilege('service_role', 'public.workshop_educators(uuid)', 'execute') svc`);
    expect(r).toEqual({ anon: false, auth: true, svc: false });
  });
  it("plan du site : anon lit public_site_plan, pas les écritures", async () => {
    const r = await db.query<{ read: boolean; pos: boolean; plan: boolean; auth_pos: boolean; auth_plan: boolean }>(`
      select has_function_privilege('anon', 'public.public_site_plan(text)', 'execute') read,
        has_function_privilege('anon', 'public.set_workshop_plan_position(uuid, numeric, numeric)', 'execute') pos,
        has_function_privilege('anon', 'public.set_site_plan(uuid, text)', 'execute') plan,
        has_function_privilege('authenticated', 'public.set_workshop_plan_position(uuid, numeric, numeric)', 'execute') auth_pos,
        has_function_privilege('authenticated', 'public.set_site_plan(uuid, text)', 'execute') auth_plan`);
    expect(r).toEqual([{ read: true, pos: false, plan: false, auth_pos: true, auth_plan: true }]);
  });
  it("recalcul de la suite : save_schedule_rest réservée aux utilisateurs connectés ; premier tour lisible, jamais écrit en direct", async () => {
    const [r] = await db.query<{ anon: boolean; auth: boolean; svc: boolean }>(`
      select has_function_privilege('anon', 'public.save_schedule_rest(uuid, int, int, jsonb, jsonb)', 'execute') anon,
        has_function_privilege('authenticated', 'public.save_schedule_rest(uuid, int, int, jsonb, jsonb)', 'execute') auth,
        has_function_privilege('service_role', 'public.save_schedule_rest(uuid, int, int, jsonb, jsonb)', 'execute') svc`);
    expect(r).toEqual({ anon: false, auth: true, svc: false });
    for (const fn of [
      "public._first_recalculable_round(uuid)",
      "public._schedule_break_order(uuid)",
      "public._frozen_break_indexes(uuid)",
      "public._check_schedule_snapshot(uuid, jsonb)",
    ]) {
      const [x] = await db.query<{ anon: boolean; auth: boolean; svc: boolean }>(
        `select has_function_privilege('anon', $1, 'execute') anon,
           has_function_privilege('authenticated', $1, 'execute') auth,
           has_function_privilege('service_role', $1, 'execute') svc`,
        [fn],
      );
      expect(x, fn).toEqual({ anon: false, auth: false, svc: false });
    }
    const [c] = await db.query<Record<string, boolean>>(`
      select has_column_privilege('anon', 'public.teams', 'schedule_from_round', 'select, insert, update') anon_any,
        has_column_privilege('authenticated', 'public.teams', 'schedule_from_round', 'select') auth_sel,
        has_column_privilege('authenticated', 'public.teams', 'schedule_from_round', 'insert') auth_ins,
        has_column_privilege('authenticated', 'public.teams', 'schedule_from_round', 'update') auth_upd`);
    expect(c).toEqual({ anon_any: false, auth_sel: true, auth_ins: false, auth_upd: false });
  });
});
