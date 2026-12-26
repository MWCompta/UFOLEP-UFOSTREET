import { beforeEach, describe, expect, it, vi } from "vitest";

const committeeId = "00000000-0000-4000-8000-000000000054";
const newId = "00000000-0000-4000-8000-0000000000aa";

let insertReply: { data: { id: string } | null; error: { code?: string; message?: string } | null };
const insert = vi.fn();
const revalidatePath = vi.fn();
const redirect = vi.fn((url: string) => {
  throw new Error(`REDIRECT ${url}`);
});

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath }));
vi.mock("next/navigation", () => ({ redirect }));
vi.mock("@/app/(tournoi)/espace/tournois/[id]/visuals-actions", () => ({ saveStructure: vi.fn() }));
vi.mock("@/lib/auth/session", () => ({
  getSessionUser: async () => ({ id: "u", roles: [{ role: "tournament_manager", committeeId }] }),
}));
vi.mock("@/lib/supabase/server", () => ({
  createServerSupabase: async () => ({
    from: (table: string) => {
      if (table === "tournaments") {
        return { insert: (row: unknown) => (insert(row), { select: () => ({ single: async () => insertReply }) }) };
      }
      const chain = { select: () => chain, eq: () => chain, maybeSingle: async () => ({ data: { id: `${table}-1` } }) };
      return chain;
    },
  }),
}));

const { createTournament } = await import("@/app/(site)/espace/tournois/actions");

function form(values: Record<string, string>) {
  const data = new FormData();
  for (const [k, v] of Object.entries(values)) data.set(k, v);
  return data;
}

const valid = {
  committeeId: "",
  name: "UFOSTREET Lunéville",
  eventType: "rdv",
  startsOn: "2027-04-23",
  endsOn: "2027-04-23",
  location: "Lunéville",
  description: "",
  nationalQualifier: "oui",
};

describe("createTournament", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    insertReply = { data: { id: newId }, error: null };
  });

  it("succès : rend l'identifiant, sans redirection", async () => {
    expect(await createTournament(form(valid))).toEqual({ ok: true, id: newId });
    expect(insert).toHaveBeenCalledWith(expect.objectContaining({ committee_id: committeeId, status: "draft" }));
    expect(redirect).not.toHaveBeenCalled();
  });

  it("formulaire invalide : messages par champ, rien d'inséré", async () => {
    const result = await createTournament(
      form({ ...valid, name: "ab", startsOn: "2027-04-24", endsOn: "2027-04-23", nationalQualifier: "" }),
    );
    expect(result).toEqual({
      ok: false,
      errors: [
        "Le nom du tournoi doit compter de 3 à 120 caractères.",
        "Répondez à la question « Finale nationale » : oui ou non.",
      ],
    });
    expect(insert).not.toHaveBeenCalled();
  });

  it("dates dans le désordre : message du contrôle croisé", async () => {
    expect(await createTournament(form({ ...valid, startsOn: "2027-04-24" }))).toEqual({
      ok: false,
      errors: ["La fin ne peut pas précéder le début."],
    });
  });

  it("refus de la base : message français", async () => {
    insertReply = { data: null, error: { code: "42501", message: "rls" } };
    expect(await createTournament(form(valid))).toEqual({ ok: false, errors: ["Action non autorisée."] });
  });
});
