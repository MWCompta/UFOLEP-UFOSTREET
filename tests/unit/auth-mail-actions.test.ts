import { beforeEach, describe, expect, it, vi } from "vitest";
import { sendMagicLink } from "@/app/(site)/connexion/actions";
import { signUpForAccess } from "@/app/(site)/demande-acces/actions";

const state = vi.hoisted(() => ({
  exists: false,
  allowed: true,
  sendFails: false,
  subjects: [] as string[],
  tasks: [] as (() => Promise<void>)[],
}));

vi.mock("server-only", () => ({}));
vi.mock("next/server", () => ({
  after: (task: () => Promise<void>) => {
    state.tasks.push(task);
  },
}));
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
      if (state.sendFails) throw new Error("Resend a répondu 500");
      state.subjects.push(m.subject);
    },
  }),
}));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminSupabase: () => ({
    rpc: async () => ({ data: state.allowed, error: null }),
    from: () => ({
      select: () => ({
        eq: () => ({ maybeSingle: async () => ({ data: state.exists ? { id: "u1" } : null, error: null }) }),
      }),
    }),
    auth: {
      admin: {
        getUserById: async () => ({
          data: { user: { id: "u1", email_confirmed_at: "2026-01-01T00:00:00Z", last_sign_in_at: null } },
          error: null,
        }),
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
  Object.assign(state, { exists: false, allowed: true, sendFails: false, subjects: [], tasks: [] });
});

/** Exécute ce que les actions ont remis à après la réponse. */
const runAfter = async () => {
  for (const task of state.tasks.splice(0)) await task();
};

const sent = "REDIRECT /connexion?lien=envoye";
const signedUp = "REDIRECT /demande-acces?inscription=envoyee";
const login = () => sendMagicLink(form({ email: "lea@example.org" }));

describe("réponses des formulaires d'e-mail", () => {
  it("lien de connexion : même redirection pour une adresse connue ou inconnue, envoi après la réponse", async () => {
    state.exists = true;
    await expect(login()).rejects.toThrow(sent);
    expect(state.subjects).toEqual([]);
    expect(state.tasks).toHaveLength(1);
    await runAfter();
    expect(state.subjects).toEqual(["Votre lien de connexion"]);

    state.exists = false;
    await expect(login()).rejects.toThrow(sent);
    expect(state.tasks).toHaveLength(1);
    await runAfter();
    expect(state.subjects).toHaveLength(1);
  });

  it("demande d'accès : même redirection, adresse nouvelle, déjà inscrite ou limite atteinte", async () => {
    await expect(signup()).rejects.toThrow(signedUp);
    expect(state.subjects).toEqual([]);
    await runAfter();
    state.exists = true;
    await expect(signup()).rejects.toThrow(signedUp);
    await runAfter();
    state.allowed = false;
    await expect(signup()).rejects.toThrow(signedUp);
    await runAfter();
    expect(state.subjects).toEqual(["Confirmez votre adresse e-mail", "Vous avez déjà un compte UFOSTREET"]);
  });

  it("échec d'envoi : même réponse, journalisé sans lien", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    Object.assign(state, { exists: true, sendFails: true });
    await expect(login()).rejects.toThrow(sent);
    await expect(signup()).rejects.toThrow(signedUp);
    await runAfter();
    expect(log).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(log.mock.calls)).not.toMatch(/jeton|auth\/confirm|lea@example/);
    log.mockRestore();
  });

  it("lien de connexion : même redirection quand la limite est atteinte", async () => {
    state.allowed = false;
    await expect(login()).rejects.toThrow(sent);
    await runAfter();
    expect(state.subjects).toEqual([]);
  });
});
