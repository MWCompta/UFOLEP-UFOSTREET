import { expect, test } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";

// Garde-fou : chaque lecture avec embarquement utilisée par l'application reste non ambiguë.
// Une nouvelle table reliant deux tables déjà liées (ex. story_results entre tournaments et teams)
// rend `table(...)` ambigu : PostgREST renvoie PGRST201 et la page affichait une liste vide.
// Toute nouvelle lecture avec embarquement dans src/ doit être ajoutée ici.
const EMBEDS: [table: string, select: string][] = [
  ["tournaments", "id, name, starts_on, ends_on, location, status, teams!teams_tournament_id_fkey(count)"],
  [
    "access_requests",
    "id, function_title, message, status, decided_at, decision_note, created_at, profiles!access_requests_user_id_fkey(email, first_name, last_name), committees(code, name)",
  ],
  ["access_requests", "profiles!access_requests_user_id_fkey(email), committees(name)"],
  ["access_requests", "status, created_at, committees(name)"],
  ["role_assignments", "id, user_id, role, committee_id, committees(code, name)"],
  ["role_assignments", "profiles!role_assignments_user_id_fkey(email)"],
  ["teams", "id, number, name, organization, status, category_id, players(id, birth_date, gender, eligibility_waiver, in_qpv, in_frr)"],
  [
    "workshops",
    "id, label, location_label, rule, duration_minutes, in_rotation, closed_at, activities(family_id, rupture_format)",
  ],
  // Page Planning : forfaits déclarés d'avance (match_forfeits → match_teams, clé composée).
  [
    "matches",
    "id, phase, round, break_id, workshop_id, category_id, play_group_id, result_locked, match_teams(team_id, position, planned_at, match_forfeits(team_id))",
  ],
  // Module 5 : l'application lit la phase finale par RPC (public_finals), sans embarquement. Les nouvelles
  // tables relient teams et tournaments par des relations nommées : elles restent désignables sans ambiguïté.
  [
    "final_matches",
    "id, team_a:teams!final_matches_team_a_fkey(id), winner:teams!final_matches_winner_fkey(id), final_brackets!final_matches_bracket_fkey(category_id)",
  ],
];

test("les lectures avec embarquement ne sont pas ambiguës", async () => {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("NEXT_PUBLIC_SUPABASE_URL et SUPABASE_SERVICE_ROLE_KEY sont requis");
  const admin = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  for (const [table, select] of EMBEDS) {
    const { error } = await admin.from(table).select(select).limit(1);
    expect(error, `${table} : ${select}`).toBeNull();
  }
});
