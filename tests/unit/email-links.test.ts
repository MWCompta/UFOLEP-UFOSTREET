import { afterEach, describe, expect, it, vi } from "vitest";
import { sendLoginLink, sendSignupConfirmation } from "@/lib/auth/email-links";
import type { MailMessage } from "@/lib/mail/mailer";

vi.mock("server-only", () => ({}));

const origin = "https://app.test";
const ipHash = "empreinte-ip";

type Options = {
  known?: boolean;
  lookupError?: { message: string };
  linkError?: { code: string; message: string };
  sendError?: Error;
  allowed?: boolean;
  signupError?: { code: string; message: string };
  rateError?: { message: string };
};

function fakes({ known = true, lookupError, linkError, sendError, allowed = true, signupError, rateError }: Options = {}) {
  const rpc = vi.fn(async () => ({ data: rateError ? null : allowed, error: rateError ?? null }));
  const generateLink = vi.fn(async ({ type }: { type: string }) =>
    linkError || (type === "signup" && signupError)
      ? { data: { properties: null, user: null }, error: (type === "signup" && signupError) || linkError }
      : { data: { properties: { hashed_token: "jeton-123", action_link: "https://ailleurs.test" } }, error: null },
  );
  const createUser = vi.fn();
  const eq = vi.fn(() => ({
    maybeSingle: async () => ({ data: known ? { id: "u1" } : null, error: lookupError ?? null }),
  }));
  const from = vi.fn(() => ({ select: () => ({ eq }) }));
  const sent: MailMessage[] = [];
  const send = vi.fn(async (msg: MailMessage) => {
    if (sendError) throw sendError;
    sent.push(msg);
  });
  const updateUserById = vi.fn();
  const admin = { rpc, from, auth: { admin: { generateLink, createUser, updateUserById } } };
  const deps = { admin: admin as never, mailer: { send }, origin };
  return { deps, rpc, generateLink, createUser, updateUserById, from, eq, sent };
}

const signup = { email: "lea@example.org", password: "motdepasse-1", firstName: "Léa", lastName: "Martin", ipHash };

afterEach(() => vi.restoreAllMocks());

function spyLogs() {
  return (["log", "info", "warn", "error", "debug"] as const).map((m) => vi.spyOn(console, m).mockImplementation(() => {}));
}

describe("sendLoginLink", () => {
  it("compte existant : un lien magiclink, un seul e-mail, rien dans les journaux", async () => {
    const logs = spyLogs();
    const f = fakes();
    await sendLoginLink("Lea@Example.org", ipHash, f.deps);
    expect(f.from).toHaveBeenCalledWith("profiles");
    expect(f.eq).toHaveBeenCalledWith("email", "lea@example.org");
    expect(f.generateLink).toHaveBeenCalledWith({ type: "magiclink", email: "lea@example.org" });
    expect(f.sent).toHaveLength(1);
    const link = `${origin}/auth/confirm?token_hash=jeton-123&type=magiclink`;
    expect(f.sent[0].to).toEqual(["lea@example.org"]);
    expect(f.sent[0].text).toContain(link);
    expect(f.sent[0].html).toContain(link.replace("&", "&amp;"));
    expect(f.sent[0].text + f.sent[0].html).not.toContain("ailleurs.test");
    for (const log of logs) expect(log).not.toHaveBeenCalled();
  });

  it("adresse inconnue : aucun lien généré, aucun compte créé, aucun e-mail", async () => {
    const f = fakes({ known: false });
    await expect(sendLoginLink("inconnu@example.org", ipHash, f.deps)).resolves.toBeUndefined();
    expect(f.generateLink).not.toHaveBeenCalled();
    expect(f.createUser).not.toHaveBeenCalled();
    expect(f.sent).toHaveLength(0);
  });

  it("« user not found » à la génération : aucun e-mail, pas d'exception", async () => {
    const f = fakes({ linkError: { code: "user_not_found", message: "User with this email not found" } });
    await expect(sendLoginLink("lea@example.org", ipHash, f.deps)).resolves.toBeUndefined();
    expect(f.sent).toHaveLength(0);
  });

  it("panne de lecture, de génération ou d'envoi : exception, sans jeton dans le message", async () => {
    await expect(sendLoginLink("a@b.fr", ipHash, fakes({ lookupError: { message: "base" } }).deps)).rejects.toThrow();
    await expect(
      sendLoginLink("a@b.fr", ipHash, fakes({ linkError: { code: "unexpected_failure", message: "boum" } }).deps),
    ).rejects.toThrow("unexpected_failure");
    await expect(sendLoginLink("a@b.fr", ipHash, fakes({ sendError: new Error("Resend a répondu 500") }).deps)).rejects.toThrow(
      "Resend",
    );
  });
});

describe("sendSignupConfirmation", () => {
  it("génère le lien signup avec les noms et envoie le lien de confirmation", async () => {
    const logs = spyLogs();
    const f = fakes();
    await sendSignupConfirmation(signup, f.deps);
    expect(f.generateLink).toHaveBeenCalledWith({
      type: "signup",
      email: "lea@example.org",
      password: "motdepasse-1",
      options: { data: { first_name: "Léa", last_name: "Martin" } },
    });
    const link = `${origin}/auth/confirm?token_hash=jeton-123&type=signup&next=/demande-acces`;
    expect(f.sent).toHaveLength(1);
    expect(f.sent[0].to).toEqual(["lea@example.org"]);
    expect(f.sent[0].text).toContain(link);
    expect(f.sent[0].text + f.sent[0].html).not.toContain("motdepasse-1");
    for (const log of logs) expect(log).not.toHaveBeenCalled();
  });

  it.each(["email_exists", "user_already_exists"])(
    "adresse déjà inscrite (%s) : e-mail « vous avez déjà un compte » avec lien de connexion, compte inchangé",
    async (code) => {
      const f = fakes({ signupError: { code, message: "already registered" } });
      await sendSignupConfirmation(signup, f.deps);
      expect(f.generateLink).toHaveBeenLastCalledWith({ type: "magiclink", email: "lea@example.org" });
      expect(f.createUser).not.toHaveBeenCalled();
      expect(f.updateUserById).not.toHaveBeenCalled();
      expect(f.sent).toHaveLength(1);
      expect(f.sent[0].subject).toBe("Vous avez déjà un compte UFOSTREET");
      expect(f.sent[0].text).toContain(`${origin}/auth/confirm?token_hash=jeton-123&type=magiclink`);
      expect(f.sent[0].text + f.sent[0].html).not.toContain("motdepasse-1");
    },
  );

  it("autre erreur : exception", async () => {
    const f = fakes({ linkError: { code: "weak_password", message: "faible" } });
    await expect(sendSignupConfirmation(signup, f.deps)).rejects.toThrow("weak_password");
  });
});

describe("limite d'envoi", () => {
  it("compte par adresse (empreinte, sans l'adresse en clair) et par provenance", async () => {
    const f = fakes();
    await sendLoginLink(" Lea@Example.org ", ipHash, f.deps);
    await sendSignupConfirmation(signup, f.deps);
    const calls = f.rpc.mock.calls as unknown as [string, { p_email_hash: string; p_ip_hash: string }][];
    expect(calls.map((c) => c[0])).toEqual(["check_auth_mail_rate", "check_auth_mail_rate"]);
    expect(calls[0][1].p_ip_hash).toBe(ipHash);
    expect(calls[0][1].p_email_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(calls[1][1].p_email_hash).toBe(calls[0][1].p_email_hash);
  });

  it("au-delà : même issue, aucun compte créé, aucun e-mail", async () => {
    const f = fakes({ allowed: false });
    await expect(sendLoginLink("lea@example.org", ipHash, f.deps)).resolves.toBeUndefined();
    await expect(sendSignupConfirmation(signup, f.deps)).resolves.toBeUndefined();
    expect(f.from).not.toHaveBeenCalled();
    expect(f.generateLink).not.toHaveBeenCalled();
    expect(f.sent).toHaveLength(0);
  });

  it("limite illisible : rien n'est envoyé", async () => {
    const f = fakes({ rateError: { message: "base" } });
    await expect(sendLoginLink("lea@example.org", ipHash, f.deps)).rejects.toThrow();
    await expect(sendSignupConfirmation(signup, f.deps)).rejects.toThrow();
    expect(f.generateLink).not.toHaveBeenCalled();
  });
});
