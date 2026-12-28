import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { TOURNAMENT_GENERIC_ERROR, tournamentErrorMessage } from "@/lib/tournaments/errors";

describe("tournamentErrorMessage", () => {
  it.each([
    ["REGISTRATION_CLOSED", "Les inscriptions sont fermées pour ce tournoi."],
    ["REGISTRATION_FULL", "Le tournoi est complet."],
    ["TEAM_NAME_TAKEN", "Ce nom d'équipe est déjà pris dans ce tournoi."],
    ["INVALID_TOKEN", "Ce lien d'accès n'est plus valable. Demandez-en un nouveau à l'organisateur."],
    ["RATE_LIMITED", "Trop de tentatives, réessayez dans quelques minutes."],
    [
      "REGISTRATION_BURST",
      "Trop d'inscriptions en peu de temps sur ce tournoi. Réessayez dans une heure ou contactez l'organisateur·rice.",
    ],
    ["toString", TOURNAMENT_GENERIC_ERROR],
    ["UNKNOWN_CODE", TOURNAMENT_GENERIC_ERROR],
  ])("%s", (code, expected) => {
    expect(tournamentErrorMessage(code)).toBe(expected);
  });

  it("catégorie non supprimable (23503) : équipes ou planning", () => {
    expect(tournamentErrorMessage("CATEGORY_HAS_TEAMS")).toBe(
      "Impossible de supprimer une catégorie qui contient des équipes ou qui est utilisée dans le planning.",
    );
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
    "TOURNAMENT_STARTED",
    "TOURNAMENT_ARCHIVED",
    "INVALID_PATH",
    "INVALID_TOURNAMENT",
    "INVALID_SLUG",
    "SLUG_TAKEN",
    "INVALID_REASON",
    "FORBIDDEN",
    "INVALID_FORM",
    "NO_CURRENT_SEASON",
    "WORKSHOP_IN_SCHEDULE",
    "SCHEDULE_STALE",
    "SCHEDULE_INVALID",
    "SCHEDULE_EMPTY",
    "SCHEDULE_TEAM_INVALID",
    "SCHEDULE_TEAM_TWICE_IN_ROUND",
    "SCHEDULE_WORKSHOP_TWICE_IN_ROUND",
    "SCHEDULE_CATEGORY_MIX",
    "SCHEDULE_WORKSHOP_INVALID",
    "SCHEDULE_TRIO_NOT_ALLOWED",
    "SCHEDULE_DAY_OUT_OF_RANGE",
    "SCHEDULE_ROUND_OUT_OF_RANGE",
    "SCHEDULE_RESULTS_LOCKED",
    "SCHEDULE_TOURNAMENT_CLOSED",
    "SCHEDULE_TOURNAMENT_DRAFT",
    "NO_ROTATION_WORKSHOP",
    "GENERATION_FAILED",
    "RESULTS_CLOSED",
    "RESULT_VERSION_CONFLICT",
    "RESULT_DEADLINE_PASSED",
    "REASON_REQUIRED",
    "COACH_CARD_USED",
    "RESULT_TEAMS_MISMATCH",
    "RESULT_INVALID",
    "FREE_MATCH_INVALID",
    "RESULT_INCOMPLETE",
    "STORY_DISABLED",
  ])("%s a un message dédié", (code) => {
    expect(tournamentErrorMessage(code)).not.toBe(TOURNAMENT_GENERIC_ERROR);
  });

  it("module 4a : chaque code levé par la migration des résultats a un message dédié", () => {
    const sql = readFileSync(path.resolve(__dirname, "../../supabase/migrations/20261210001000_results.sql"), "utf8");
    const codes = [...new Set([...sql.matchAll(/raise exception '([A-Z_]+)'/g)].map((m) => m[1]))];
    expect(codes.length).toBeGreaterThan(5);
    for (const code of codes) expect(tournamentErrorMessage(code), code).not.toBe(TOURNAMENT_GENERIC_ERROR);
  });

  it("module 4b : chaque code levé par la migration du déroulé en direct a un message dédié", () => {
    const sql = readFileSync(path.resolve(__dirname, "../../supabase/migrations/20261213001100_live.sql"), "utf8");
    const codes = [...new Set([...sql.matchAll(/raise exception '([A-Z_]+)'/g)].map((m) => m[1]))];
    expect(codes).toEqual(
      expect.arrayContaining([
        "WORKSHOP_CLOSED",
        "LIVE_INVALID_SLOT",
        "LIVE_NOT_RUNNING",
        "LIVE_NOT_PAUSED",
        "DELAY_INVALID",
        "SCREEN_INVALID",
      ]),
    );
    for (const code of codes) expect(tournamentErrorMessage(code), code).not.toBe(TOURNAMENT_GENERIC_ERROR);
  });

  it("module 5 : chaque code levé par la migration de la phase finale a un message dédié", () => {
    const sql = readFileSync(path.resolve(__dirname, "../../supabase/migrations/20261223001200_finals.sql"), "utf8");
    const codes = [...new Set([...sql.matchAll(/raise exception '([A-Z_]+)'/g)].map((m) => m[1]))];
    expect(codes).toEqual(expect.arrayContaining(["CATEGORY_QUALIFIED", "FINAL_NEXT_STARTED", "CORRECTION_REASON_REQUIRED"]));
    for (const code of codes) expect(tournamentErrorMessage(code), code).not.toBe(TOURNAMENT_GENERIC_ERROR);
    expect(tournamentErrorMessage("CATEGORY_QUALIFIED")).toBe(
      "Annulez d'abord la qualification de la catégorie ou d'une catégorie de son groupe de rencontre.",
    );
    expect(tournamentErrorMessage("PLAY_GROUPS_CLOSED")).toBe(
      "Le tournoi est terminé : les groupes de rencontre ne peuvent plus changer.",
    );
    expect(tournamentErrorMessage("FINALS_GROUP_OPEN")).toBe(
      "Non qualifiable : toutes les rencontres du groupe de rencontre doivent d'abord être saisies.",
    );
  });

  it("recalcul de la suite : chaque code levé par la migration a un message dédié", () => {
    const sql = readFileSync(path.resolve(__dirname, "../../supabase/migrations/20261224001300_schedule_rest.sql"), "utf8");
    const codes = [...new Set([...sql.matchAll(/raise exception '([A-Z_]+)'/g)].map((m) => m[1]))];
    expect(codes).toEqual(expect.arrayContaining(["SCHEDULE_ROUND_STARTED", "SCHEDULE_NOTHING_TO_RECALCULATE"]));
    for (const code of codes) expect(tournamentErrorMessage(code), code).not.toBe(TOURNAMENT_GENERIC_ERROR);
    expect(tournamentErrorMessage("SCHEDULE_ROUND_STARTED")).toBe(
      "Un tour a commencé pendant le calcul : relancez le recalcul.",
    );
    expect(tournamentErrorMessage("SCHEDULE_NOTHING_TO_RECALCULATE")).toBe(
      "Tous les tours ont commencé : rien à recalculer.",
    );
  });
  it("groupes de rencontre : chaque code levé par la migration a un message dédié", () => {
    const sql = readFileSync(path.resolve(__dirname, "../../supabase/migrations/20261225001400_play_groups.sql"), "utf8");
    const codes = [...new Set([...sql.matchAll(/raise exception '([A-Z_]+)'/g)].map((m) => m[1]))];
    expect(codes).toEqual(
      expect.arrayContaining([
        "PLAY_GROUPS_INVALID",
        "PLAY_GROUPS_SCHEDULE_EXISTS",
        "PLAY_GROUPS_LOCKED",
        "PLAY_GROUPS_QUALIFIED",
        "SCHEDULE_GROUP_SPLIT_DAY",
        "SCHEDULE_CATEGORY_MIX",
      ]),
    );
    for (const code of codes) expect(tournamentErrorMessage(code), code).not.toBe(TOURNAMENT_GENERIC_ERROR);
    expect(tournamentErrorMessage("PLAY_GROUPS_INVALID")).toBe(
      "Composition des groupes invalide : chaque catégorie doit appartenir à un seul groupe.",
    );
    expect(tournamentErrorMessage("PLAY_GROUPS_SCHEDULE_EXISTS")).toBe(
      "Un planning est enregistré : confirmez sa suppression pour changer les groupes.",
    );
    expect(tournamentErrorMessage("PLAY_GROUPS_LOCKED")).toBe(
      "Le tournoi a commencé (résultat saisi ou créneau lancé) : les groupes ne peuvent plus changer.",
    );
    expect(tournamentErrorMessage("PLAY_GROUPS_QUALIFIED")).toBe(
      "Une catégorie de ce groupe est qualifiée pour la phase finale : l'option de fusion ne peut plus changer.",
    );
    expect(tournamentErrorMessage("SCHEDULE_GROUP_SPLIT_DAY")).toBe(
      "Les catégories d'un même groupe doivent jouer les mêmes jours.",
    );
    expect(tournamentErrorMessage("SCHEDULE_CATEGORY_MIX")).toBe(
      "Une rencontre ne respecte pas les groupes de rencontre ou les catégories du jour.",
    );
    expect(tournamentErrorMessage("FREE_MATCH_INVALID")).toBe(
      "Rencontre libre impossible : choisissez un bloc de rupture libre et des équipes présentes d'un même groupe.",
    );
  });
  it("clôture du tournoi : chaque code levé par la migration a un message dédié", () => {
    const sql = readFileSync(path.resolve(__dirname, "../../supabase/migrations/20261226001600_closure.sql"), "utf8");
    const codes = [...new Set([...sql.matchAll(/raise exception '([A-Z_]+)'/g)].map((m) => m[1]))];
    expect(codes).toEqual(
      expect.arrayContaining([
        "TOURNAMENT_FINISHED",
        "CORRECTION_NOT_FINISHED",
        "CORRECTION_REASON_REQUIRED",
        "CORRECTION_CARDS_LOCKED",
        "CORRECTION_FINAL_UNDECIDED",
        "QUALIFICATION_REASON_REQUIRED",
        "QUALIFICATION_INVALID_TEAM",
        "QUALIFICATION_CLOSED",
      ]),
    );
    for (const code of codes) expect(tournamentErrorMessage(code), code).not.toBe(TOURNAMENT_GENERIC_ERROR);
    expect(tournamentErrorMessage("TOURNAMENT_FINISHED")).toBe(
      "Le tournoi est terminé : le classement ne peut plus changer (seule la correction d'un score avec motif reste possible, onglet Résultats).",
    );
    expect(tournamentErrorMessage("CORRECTION_NOT_FINISHED")).toBe(
      "La correction avec motif ne concerne qu'un tournoi terminé.",
    );
    expect(tournamentErrorMessage("CORRECTION_REASON_REQUIRED")).toBe("Indiquez le motif de la correction.");
    expect(tournamentErrorMessage("CORRECTION_CARDS_LOCKED")).toBe(
      "Les cartes coachs ne se corrigent pas après la fin du tournoi.",
    );
    expect(tournamentErrorMessage("CORRECTION_FINAL_UNDECIDED")).toBe(
      "Cette correction laisserait la rencontre sans vainqueur : corrigez le score pour qu'une équipe l'emporte.",
    );
    expect(tournamentErrorMessage("QUALIFICATION_REASON_REQUIRED")).toBe(
      "Indiquez le motif : l'équipe désignée n'est pas celle proposée.",
    );
    expect(tournamentErrorMessage("QUALIFICATION_INVALID_TEAM")).toBe(
      "Cette équipe n'appartient pas à la catégorie ou n'a pas pris part au tournoi.",
    );
    expect(tournamentErrorMessage("QUALIFICATION_CLOSED")).toBe(
      "La qualification nationale se décide sur un tournoi terminé, non archivé.",
    );
  });
});
