import { describe, expect, it } from "vitest";
import { accessRequestErrorMessage, rpcErrorCode } from "@/lib/access-requests/errors";

describe("accessRequestErrorMessage", () => {
  it.each([
    ["REQUEST_ALREADY_PENDING", "Une demande est déjà en cours d'examen."],
    ["EMAIL_NOT_CONFIRMED", "Confirmez d'abord votre adresse e-mail (lien reçu par e-mail)."],
    ["ALREADY_GRANTED", "Vous êtes déjà chargé·e de tournoi pour ce comité."],
    ["INVALID_FUNCTION_TITLE", "Indiquez votre fonction (120 caractères maximum)."],
    ["COMMITTEE_NOT_FOUND", "Comité introuvable ou inactif."],
    ["TEXT_TOO_LONG", "Votre message est trop long (2000 caractères maximum)."],
    ["FORBIDDEN", "Une erreur est survenue, réessayez."],
    ["toString", "Une erreur est survenue, réessayez."],
  ])("%s", (code, expected) => {
    expect(accessRequestErrorMessage(code)).toBe(expected);
  });
});

describe("rpcErrorCode", () => {
  it("renvoie le message d'une erreur P0001", () => {
    expect(rpcErrorCode({ code: "P0001", message: "ALREADY_GRANTED" })).toBe("ALREADY_GRANTED");
  });
  it("ignore les autres erreurs", () => {
    expect(rpcErrorCode({ code: "42501", message: "denied" })).toBe("");
    expect(rpcErrorCode(null)).toBe("");
  });
});
