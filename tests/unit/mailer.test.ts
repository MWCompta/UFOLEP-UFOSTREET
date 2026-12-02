import { afterEach, describe, expect, it, vi } from "vitest";
import { ConsoleMailer } from "@/lib/mail/console-mailer";
import { getMailer } from "@/lib/mail/mailer";
import { ResendMailer } from "@/lib/mail/resend-mailer";

const msg = { to: ["a@example.org", "b@example.org"], subject: "Sujet", text: "Corps secret", html: "<p>x</p>" };

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("getMailer", () => {
  it("renvoie ResendMailer quand RESEND_API_KEY est défini", () => {
    expect(getMailer({ RESEND_API_KEY: "re_123", MAIL_FROM: "x@y.fr" })).toBeInstanceOf(ResendMailer);
  });
  it("renvoie ConsoleMailer sans clé ou avec une clé vide", () => {
    expect(getMailer({})).toBeInstanceOf(ConsoleMailer);
    expect(getMailer({ RESEND_API_KEY: "  " })).toBeInstanceOf(ConsoleMailer);
  });
});

describe("ConsoleMailer", () => {
  it("journalise tout hors production", async () => {
    vi.stubEnv("NODE_ENV", "development");
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    await new ConsoleMailer().send(msg);
    expect(info.mock.calls[0][0]).toContain("a@example.org");
    expect(info.mock.calls[0][0]).toContain("Corps secret");
  });
  it("en production, journalise seulement l'objet et le nombre de destinataires", async () => {
    vi.stubEnv("NODE_ENV", "production");
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    await new ConsoleMailer().send(msg);
    const out = String(info.mock.calls[0][0]);
    expect(out).toContain("Sujet");
    expect(out).toContain("2 destinataire");
    expect(out).not.toContain("example.org");
    expect(out).not.toContain("Corps secret");
  });
});

describe("ResendMailer", () => {
  it("envoie la bonne requête", async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 200 });
    vi.stubGlobal("fetch", fetchMock);
    await new ResendMailer("re_key", "UFOLEP <noreply@example.org>").send(msg);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://api.resend.com/emails");
    expect(init.method).toBe("POST");
    expect(init.headers.Authorization).toBe("Bearer re_key");
    expect(JSON.parse(init.body)).toEqual({
      from: "UFOLEP <noreply@example.org>",
      to: msg.to,
      subject: "Sujet",
      text: "Corps secret",
      html: "<p>x</p>",
    });
  });
  it("lève si Resend répond hors 2xx", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false, status: 422 }));
    await expect(new ResendMailer("k", "x@y.fr").send(msg)).rejects.toThrow("422");
  });
  it("lève si MAIL_FROM est manquant, sans appeler le réseau", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    await expect(new ResendMailer("k", "").send(msg)).rejects.toThrow("MAIL_FROM");
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
