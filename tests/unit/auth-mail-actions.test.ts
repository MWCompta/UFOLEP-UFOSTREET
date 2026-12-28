import { beforeEach, describe, expect, it, vi } from "vitest";
import { sendMagicLink } from "@/app/(site)/connexion/actions";
import { signUpForAccess } from "@/app/(site)/demande-acces/actions";

const state = vi.hoisted(() => ({ exists: false, allowed: true, subjects: [] as string[] }));

vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ "x-forwarded-for": "203.0.113.7" }) }));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT ${url}`);
  },
}));
vi.mock("@/lib/auth/session", () => ({ getSessionUser: async () => null }));
vi.mock("@/lib/supabase/server", () => ({ createServerSupabase: async () => ({}) }));
vi.mock("@/lib/mail/mailer", () => ({
  getMailer: () => ({
    send: async (m: { subject: string }) => {
      state.subjects.push(m.subject);
    },
  }),
}));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminSupabase: () => ({
    rpc: async () => ({ data: state.allowed, error: null }),
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }) }),
    auth: {
      admin: {
        generateLink: async ({ type }: { type: string }) =>
          type === "signup" && state.exists
            ? { data: {}, error: { code: "email_exists" } }
            : { data: { properties: { hashed_token: "jeton" } }, error: null },
      },
    },
  }),
}));

function form(values: Record<string, string>) {
  const data = new FormData();
  for (const [k, v] of Object.entries(values)) data.set(k, v);
  return data;
}

const signup = () =>
  signUpForAccess(form({ firstName: "Léa", lastName: "Martin", email: "lea@example.org", password: "motdepasse-1" }));

beforeEach(() => {
  vi.stubEnv("APP_URL", "https://app.test");
  Object.assign(state, { exists: false, allowed: true, subjects: [] });
});

describe("réponses des formulaires d'e-mail", () => {
  it("demande d'accès : même redirection, adresse nouvelle, déjà inscrite ou limite atteinte", async () => {
    const done = "REDIRECT /demande-acces?inscription=envoyee";
    await expect(signup()).rejects.toThrow(done);
    state.exists = true;
    await expect(signup()).rejects.toThrow(done);
    state.allowed = false;
    await expect(signup()).rejects.toThrow(done);
    expect(state.subjects).toEqual(["Confirmez votre adresse e-mail", "Vous avez déjà un compte UFOSTREET"]);
  });

  it("lien de connexion : même redirection quand la limite est atteinte", async () => {
    state.allowed = false;
    await expect(sendMagicLink(form({ email: "lea@example.org" }))).rejects.toThrow("REDIRECT /connexion?lien=envoye");
    expect(state.subjects).toEqual([]);
  });
});
