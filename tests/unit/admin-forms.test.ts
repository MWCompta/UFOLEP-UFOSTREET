import { describe, expect, it } from "vitest";
import { UFOSTREET_DEFAULT_RULES } from "@/domain/scoring/rules";
import { adminErrorMessage } from "@/lib/admin/errors";
import {
  activityFormSchema,
  committeeFormSchema,
  ruleFromFields,
  settingsFormSchema,
} from "@/lib/admin/forms";

const PROGRAM = "0b5f1c7e-8f6e-4f0a-9d3a-1d2f3a4b5c6d";

describe("settingsFormSchema", () => {
  it("refuse 2 secondes", () => {
    expect(() => settingsFormSchema.parse({ publicRefreshSeconds: "2", committeeManagersEnabled: "off" })).toThrow();
  });
  it("refuse 121 secondes", () => {
    expect(() => settingsFormSchema.parse({ publicRefreshSeconds: "121" })).toThrow();
  });
  it("accepte 10 et donne un nombre", () => {
    const r = settingsFormSchema.parse({ publicRefreshSeconds: "10", committeeManagersEnabled: "on" });
    expect(r).toEqual({ publicRefreshSeconds: 10, committeeManagersEnabled: true });
  });
  it("interrupteur absent ou « off » = faux", () => {
    expect(settingsFormSchema.parse({ publicRefreshSeconds: "10" }).committeeManagersEnabled).toBe(false);
    expect(
      settingsFormSchema.parse({ publicRefreshSeconds: "10", committeeManagersEnabled: "off" }).committeeManagersEnabled,
    ).toBe(false);
  });
});

describe("activityFormSchema", () => {
  const valid = {
    programId: PROGRAM,
    familyId: "classic",
    name: "Football",
    description: "",
    durationMinutes: "10",
    rule: UFOSTREET_DEFAULT_RULES.versus,
  };
  it("accepte le barème affrontement par défaut", () => {
    expect(activityFormSchema.parse(valid).rule).toEqual(UFOSTREET_DEFAULT_RULES.versus);
  });
  it("refuse un nom vide", () => {
    expect(() => activityFormSchema.parse({ ...valid, name: "  " })).toThrow();
  });
  it("refuse une durée inférieure à 1", () => {
    expect(() => activityFormSchema.parse({ ...valid, durationMinutes: "0" })).toThrow();
  });
  it("refuse un barème invalide", () => {
    expect(() => activityFormSchema.parse({ ...valid, rule: { type: "versus", win: -1, draw: 0, loss: 0 } })).toThrow();
  });
});

describe("committeeFormSchema", () => {
  const valid = { code: "75", name: "Comité 75", department: "Paris", region: "", isActive: "on" };
  it("accepte un comité valide", () => {
    expect(committeeFormSchema.parse(valid).isActive).toBe(true);
  });
  it("refuse un code vide", () => {
    expect(() => committeeFormSchema.parse({ ...valid, code: " " })).toThrow();
  });
});

describe("ruleFromFields", () => {
  const from = (o: Record<string, string>) => (n: string) => o[n] ?? "";
  it("reconstruit chaque type de barème", () => {
    expect(ruleFromFields(from({ ruleType: "versus", ruleWin: "4", ruleDraw: "2", ruleLoss: "2" }))).toEqual(
      UFOSTREET_DEFAULT_RULES.versus,
    );
    expect(ruleFromFields(from({ ruleType: "ranking", rulePlaces: "6, 4, 3", ruleOthers: "2" }))).toEqual(
      UFOSTREET_DEFAULT_RULES.ranking,
    );
    expect(ruleFromFields(from({ ruleType: "contract", ruleFulfilled: "6", ruleFailed: "0" }))).toEqual(
      UFOSTREET_DEFAULT_RULES.contract,
    );
  });
  it("un champ vide donne une règle invalide", () => {
    const rule = ruleFromFields(from({ ruleType: "cooperation", ruleSuccess: "", ruleFailure: "2" }));
    expect(() => activityFormSchema.shape.rule.parse(rule)).toThrow();
  });
});

describe("adminErrorMessage", () => {
  it.each([
    ["LAST_ARCHITECT", "Impossible de retirer le dernier architecte de la plateforme."],
    ["CANNOT_MODIFY_OWN_ROLES", "Vous ne pouvez pas modifier vos propres rôles."],
    ["REQUEST_ALREADY_DECIDED", "Cette demande a déjà été traitée."],
    ["CANNOT_DECIDE_OWN_REQUEST", "Vous ne pouvez pas traiter votre propre demande."],
    ["FORBIDDEN", "Action non autorisée."],
    ["TEXT_TOO_LONG", "Texte trop long."],
    ["COMMITTEE_NOT_FOUND", "Comité introuvable ou inactif."],
    ["INVALID_TARGET", "Ce compte ne peut pas recevoir ce rôle."],
    ["INVALID_SCOPE", "Une erreur est survenue, réessayez."],
    ["toString", "Une erreur est survenue, réessayez."],
    ["", "Une erreur est survenue, réessayez."],
  ])("%s", (code, expected) => {
    expect(adminErrorMessage(code)).toBe(expected);
  });
});

describe("logoExtension", () => {
  it("accepte png/jpeg/webp jusqu'à 1 Mo", async () => {
    const { logoExtension } = await import("@/lib/admin/logo");
    expect(logoExtension({ type: "image/png", size: 1024 })).toBe("png");
    expect(logoExtension({ type: "image/jpeg", size: 1024 * 1024 })).toBe("jpg");
    expect(logoExtension({ type: "image/webp", size: 5 })).toBe("webp");
  });
  it("refuse un type inconnu, un fichier vide ou trop gros", async () => {
    const { logoExtension } = await import("@/lib/admin/logo");
    expect(logoExtension({ type: "image/svg+xml", size: 10 })).toBeNull();
    expect(logoExtension({ type: "toString", size: 10 })).toBeNull();
    expect(logoExtension({ type: "image/png", size: 0 })).toBeNull();
    expect(logoExtension({ type: "image/png", size: 1024 * 1024 + 1 })).toBeNull();
  });
});
