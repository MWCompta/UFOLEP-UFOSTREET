import { describe, expect, it } from "vitest";
import { db } from "./harness";

// Garde-fou : les droits de table effectivement accordés correspondent à la politique voulue.
// (Les projets Supabase récents n'accordent rien par défaut : un oubli casse l'API en production.)
type Row = { relname: string; anon_sel: boolean; auth_sel: boolean; auth_ins: boolean; svc_sel: boolean };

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
      expect(r.auth_sel, `${r.relname} lisible par authenticated`).toBe(true);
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
      "tournaments",
      "workshops",
    ]);
    const authInsert = rows.filter((r) => r.auth_ins).map((r) => r.relname);
    expect(authInsert).toEqual([
      "activities",
      "activity_families",
      "committees",
      "programs",
      "tournament_categories",
      "tournaments",
      "workshops",
    ]);
  });
});
