import { afterEach, describe, expect, it, vi } from "vitest";
import { sendLoginLink, sendSignupConfirmation } from "@/lib/auth/email-links";
import type { MailMessage } from "@/lib/mail/mailer";

vi.mock("server-only", () => ({}));

const origin = "https://app.test";

type Options = {
  known?: boolean;
  lookupError?: { message: string };
  linkError?: { code: string; message: string };
  sendError?: Error;
};

function fakes({ known = true, lookupError, linkError, sendError }: Options = {}) {
  const generateLink = vi.fn(async () =>
    linkError
      ? { data: { properties: null, user: null }, error: linkError }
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
  const admin = { from, auth: { admin: { generateLink, createUser } } };
  const deps = { admin: admin as never, mailer: { send }, origin };
  return { deps, generateLink, createUser, from, eq, sent };
}

const signup = { email: "lea@example.org", password: "motdepasse-1", firstName: "Léa", lastName: "Martin" };

afterEach(() => vi.restoreAllMocks());

function spyLogs() {
  return (["log", "info", "warn", "error", "debug"] as const).map((m) => vi.spyOn(console, m).mockImplementation(() => {}));
}

describe("sendLoginLink", () => {
  it("compte existant : un lien magiclink, un seul e-mail, rien dans les journaux", async () => {
    const logs = spyLogs();
    const f = fakes();
    await sendLoginLink("Lea@Example.org", f.deps);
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
    await expect(sendLoginLink("inconnu@example.org", f.deps)).resolves.toBeUndefined();
    expect(f.generateLink).not.toHaveBeenCalled();
    expect(f.createUser).not.toHaveBeenCalled();
    expect(f.sent).toHaveLength(0);
  });

  it("« user not found » à la génération : aucun e-mail, pas d'exception", async () => {
    const f = fakes({ linkError: { code: "user_not_found", message: "User with this email not found" } });
    await expect(sendLoginLink("lea@example.org", f.deps)).resolves.toBeUndefined();
    expect(f.sent).toHaveLength(0);
  });

  it("panne de lecture, de génération ou d'envoi : exception, sans jeton dans le message", async () => {
    await expect(sendLoginLink("a@b.fr", fakes({ lookupError: { message: "base" } }).deps)).rejects.toThrow();
    await expect(
      sendLoginLink("a@b.fr", fakes({ linkError: { code: "unexpected_failure", message: "boum" } }).deps),
    ).rejects.toThrow("unexpected_failure");
    await expect(sendLoginLink("a@b.fr", fakes({ sendError: new Error("Resend a répondu 500") }).deps)).rejects.toThrow(
      "Resend",
    );
  });
});

describe("sendSignupConfirmation", () => {
  it("génère le lien signup avec les noms et envoie le lien de confirmation", async () => {
    const logs = spyLogs();
    const f = fakes();
    await expect(sendSignupConfirmation(signup, f.deps)).resolves.toBe("sent");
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

  it.each(["email_exists", "user_already_exists"])("adresse déjà inscrite (%s) : exists, aucun e-mail", async (code) => {
    const f = fakes({ linkError: { code, message: "already registered" } });
    await expect(sendSignupConfirmation(signup, f.deps)).resolves.toBe("exists");
    expect(f.sent).toHaveLength(0);
  });

  it("autre erreur : exception", async () => {
    const f = fakes({ linkError: { code: "weak_password", message: "faible" } });
    await expect(sendSignupConfirmation(signup, f.deps)).rejects.toThrow("weak_password");
  });
});
