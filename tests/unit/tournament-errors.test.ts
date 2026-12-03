import { describe, expect, it } from "vitest";
import { TOURNAMENT_GENERIC_ERROR, tournamentErrorMessage } from "@/lib/tournaments/errors";

describe("tournamentErrorMessage", () => {
  it.each([
    ["REGISTRATION_CLOSED", "Les inscriptions sont fermées pour ce tournoi."],
    ["REGISTRATION_FULL", "Le tournoi est complet."],
    ["TEAM_NAME_TAKEN", "Ce nom d'équipe est déjà pris dans ce tournoi."],
    [
      "INVALID_TOKEN",
      "Ce lien d'accès n'est plus valable. Demandez-en un nouveau à l'organisateur.",
    ],
    ["RATE_LIMITED", "Trop de tentatives, réessayez dans quelques minutes."],
    ["toString", TOURNAMENT_GENERIC_ERROR],
    ["UNKNOWN_CODE", TOURNAMENT_GENERIC_ERROR],
  ])("%s", (code, expected) => {
    expect(tournamentErrorMessage(code)).toBe(expected);
  });

  it.each([
    "PLAYER_COUNT",
    "PARENTAL_CONSENT_REQUIRED",
    "CONSENT_ATTESTATION_REQUIRED",
    "IMAGE_CONSENT_REQUIRED",
    "INVALID_PLAYER",
    "INVALID_TEAM",
    "AFFILIATION_REQUIRED",
    "CATEGORY_NOT_FOUND",
    "IDEMPOTENCY_CONFLICT",
    "INVALID_STATUS",
    "INVALID_SETTINGS",
    "INVALID_REGISTRATION_MODE",
    "ANONYMOUS_SESSION_REQUIRED",
    "INVALID_WORKSHOP",
    "ACTIVITY_NOT_AVAILABLE",
    "INVALID_EXPIRY",
    "INVALID_TOKEN_HASH",
    "INVALID_TOKEN_ID",
    "INVALID_TOKEN_CIPHERTEXT",
    "INVALID_ROLE",
    "INVALID_LABEL",
    "INVALID_DISPLAY_NAME",
    "INVALID_STATUS_TRANSITION",
    "TOURNAMENT_NOT_DRAFT",
    "INVALID_TOURNAMENT",
    "INVALID_SLUG",
    "SLUG_TAKEN",
    "INVALID_REASON",
    "FORBIDDEN",
    "INVALID_FORM",
    "NO_CURRENT_SEASON",
  ])("%s a un message dédié", (code) => {
    expect(tournamentErrorMessage(code)).not.toBe(TOURNAMENT_GENERIC_ERROR);
  });
});
