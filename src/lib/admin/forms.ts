import { z } from "zod";
import { scoringRuleSchema } from "@/domain/scoring/rules";

const checkbox = z.preprocess(
  (v) => v === true || v === "on" || v === "true",
  z.boolean(),
);

export const settingsFormSchema = z.object({
  publicRefreshSeconds: z.coerce.number().int().min(3).max(120),
  committeeManagersEnabled: checkbox,
});

export const committeeFormSchema = z.object({
  code: z.string().trim().min(1).max(10),
  name: z.string().trim().min(1).max(200),
  department: z.string().trim().min(1).max(100),
  region: z.string().trim().max(100),
  isActive: checkbox,
});

export const activityFormSchema = z.object({
  programId: z.string().uuid(),
  familyId: z.string().trim().min(1).max(50),
  name: z.string().trim().min(1).max(120),
  description: z.string().trim().max(1000),
  durationMinutes: z.coerce.number().int().min(1).max(240),
  rule: scoringRuleSchema,
});

/** Attribution de rôle : architecte => comité forcé à null ; chargé·e de tournoi => comité obligatoire. */
export const roleGrantSchema = z
  .object({
    userId: z.string().uuid(),
    role: z.enum(["architect", "tournament_manager"]),
    committeeId: z.string().uuid().nullable(),
  })
  .superRefine((v, ctx) => {
    if (v.role === "tournament_manager" && v.committeeId === null) {
      ctx.addIssue({ code: "custom", path: ["committeeId"], message: "Comité obligatoire" });
    }
  })
  .transform((v) => (v.role === "architect" ? { ...v, committeeId: null } : v));

const num = (v: string) => (v.trim() === "" ? Number.NaN : Number(v));

/** Construit une règle de barème (non validée) à partir des champs du formulaire. */
export function ruleFromFields(get: (name: string) => string): unknown {
  const type = get("ruleType");
  const flag = get("ruleTieCountsAsWin") === "on";
  switch (type) {
    case "versus":
      return {
        type,
        win: num(get("ruleWin")),
        draw: num(get("ruleDraw")),
        loss: num(get("ruleLoss")),
        ...(flag ? { tieCountsAsWin: true } : {}),
      };
    case "cooperation":
      return { type, success: num(get("ruleSuccess")), failure: num(get("ruleFailure")) };
    case "winners":
      return {
        type,
        winner: num(get("ruleWinner")),
        other: num(get("ruleOther")),
        ...(flag ? { tieCountsAsWin: true } : {}),
      };
    case "ranking":
      return {
        type,
        places: get("rulePlaces")
          .split(/[,;\s]+/)
          .filter((s) => s !== "")
          .map(Number),
        others: num(get("ruleOthers")),
      };
    case "contract":
      return { type, fulfilled: num(get("ruleFulfilled")), failed: num(get("ruleFailed")) };
    default:
      return { type };
  }
}
