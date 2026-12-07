import { describe, expect, it } from "vitest";
import { defaultInRotation, workshopWriteErrorCode } from "@/lib/tournaments/workshop-rules";

describe("defaultInRotation", () => {
  it("false pour la famille rupture et la règle contract, true sinon", () => {
    expect(defaultInRotation("rupture", { type: "winners" })).toBe(false);
    expect(defaultInRotation("social", { type: "contract" })).toBe(false);
    expect(defaultInRotation("classic", { type: "versus" })).toBe(true);
    expect(defaultInRotation("urban", { type: "ranking" })).toBe(true);
  });
});

describe("workshopWriteErrorCode", () => {
  it("traduit les codes SQL", () => {
    expect(workshopWriteErrorCode({ code: "23503" })).toBe("WORKSHOP_IN_SCHEDULE");
    expect(workshopWriteErrorCode({ code: "23505" })).toBe("ACTIVITY_NAME_TAKEN");
    expect(workshopWriteErrorCode({ code: "42501" })).toBe("FORBIDDEN");
    expect(workshopWriteErrorCode({ code: "XX000" })).toBeNull();
  });
});
