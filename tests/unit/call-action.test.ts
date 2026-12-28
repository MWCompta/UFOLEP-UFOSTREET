import { afterEach, describe, expect, it, vi } from "vitest";
import { callAction, NETWORK_MESSAGE } from "@/lib/actions/call-action";

describe("callAction", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("renvoie le résultat de l'action quand elle réussit", async () => {
    await expect(callAction(async () => ({ ok: true as const, version: 3 }))).resolves.toEqual({
      ok: true,
      version: 3,
    });
  });

  it("garde les refus de l'action tels quels", async () => {
    const refusal = { ok: false as const, code: "RESULT_VERSION_CONFLICT", message: "Conflit" };
    await expect(callAction(async () => refusal)).resolves.toBe(refusal);
  });

  it("renvoie NETWORK quand l'envoi échoue (réseau coupé)", async () => {
    await expect(
      callAction(() => Promise.reject(new TypeError("Failed to fetch"))),
    ).resolves.toEqual({ ok: false, code: "NETWORK", message: NETWORK_MESSAGE });
  });

  it("laisse passer les erreurs transmises par le serveur ou le routeur (avec digest)", async () => {
    const redirect = Object.assign(new Error("NEXT_REDIRECT"), { digest: "NEXT_REDIRECT;push;/staff;307;" });
    await expect(callAction(() => Promise.reject(redirect))).rejects.toBe(redirect);
  });

  it("renvoie NETWORK quand l'action dépasse le délai (15 s par défaut)", async () => {
    vi.useFakeTimers();
    const result = callAction(() => new Promise<{ ok: true }>(() => {}));
    let settled = false;
    void result.then(() => (settled = true));
    await vi.advanceTimersByTimeAsync(14_999);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await expect(result).resolves.toEqual({ ok: false, code: "NETWORK", message: NETWORK_MESSAGE });
  });

  it("respecte un délai personnalisé", async () => {
    vi.useFakeTimers();
    const result = callAction(() => new Promise<{ ok: true }>(() => {}), { timeoutMs: 1_000 });
    await vi.advanceTimersByTimeAsync(1_000);
    await expect(result).resolves.toEqual({ ok: false, code: "NETWORK", message: NETWORK_MESSAGE });
  });

  it("annule le minuteur quand l'action répond à temps", async () => {
    vi.useFakeTimers();
    await callAction(async () => ({ ok: true as const }));
    expect(vi.getTimerCount()).toBe(0);
  });

  it("le message est celui attendu", () => {
    expect(NETWORK_MESSAGE).toBe("Pas de réseau : votre saisie est gardée. Réessayez dès que le réseau revient.");
  });
});
