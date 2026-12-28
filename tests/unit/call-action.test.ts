import { afterEach, describe, expect, it, vi } from "vitest";
import { callAction, NETWORK_ACTION_MESSAGE, NETWORK_MESSAGE, UPDATE_MESSAGE } from "@/lib/actions/call-action";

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

  it("renvoie UPDATE pour une autre erreur sans digest (action inconnue après une mise à jour du site)", async () => {
    class UnrecognizedActionError extends Error {}
    const stale = new UnrecognizedActionError('Server Action "abc" was not found on the server.');
    await expect(callAction(() => Promise.reject(stale))).resolves.toEqual({
      ok: false,
      code: "UPDATE",
      message: UPDATE_MESSAGE,
    });
    await expect(
      callAction(() => Promise.reject(new Error("An unexpected response was received from the server.")), {
        message: NETWORK_ACTION_MESSAGE,
      }),
    ).resolves.toEqual({ ok: false, code: "UPDATE", message: UPDATE_MESSAGE });
  });

  it("renvoie NETWORK pour les échecs d'envoi de chaque navigateur (TypeError)", async () => {
    for (const text of ["Failed to fetch", "Load failed", "NetworkError when attempting to fetch resource."]) {
      await expect(callAction(() => Promise.reject(new TypeError(text)))).resolves.toEqual({
        ok: false,
        code: "NETWORK",
        message: NETWORK_MESSAGE,
      });
    }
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

  it("les messages sont ceux attendus", () => {
    expect(UPDATE_MESSAGE).toBe("Le site a été mis à jour : notez votre saisie, puis rechargez la page.");
    expect(NETWORK_MESSAGE).toBe("Pas de réseau : votre saisie est gardée. Réessayez dès que le réseau revient.");
    expect(NETWORK_ACTION_MESSAGE).toBe(
      "Pas de réseau : l'action n'a pas été envoyée. Réessayez dès que le réseau revient.",
    );
  });

  it("utilise le message fourni en option (envoi échoué)", async () => {
    await expect(
      callAction(() => Promise.reject(new TypeError("Failed to fetch")), { message: NETWORK_ACTION_MESSAGE }),
    ).resolves.toEqual({ ok: false, code: "NETWORK", message: NETWORK_ACTION_MESSAGE });
  });

  it("utilise le message fourni en option (délai dépassé)", async () => {
    vi.useFakeTimers();
    const result = callAction(() => new Promise<{ ok: true }>(() => {}), { message: NETWORK_ACTION_MESSAGE });
    await vi.advanceTimersByTimeAsync(15_000);
    await expect(result).resolves.toEqual({ ok: false, code: "NETWORK", message: NETWORK_ACTION_MESSAGE });
  });
});
