import { describe, expect, it } from "vitest";
import { countPriorityAreas } from "@/lib/tournaments/priority-areas";

describe("countPriorityAreas", () => {
  it("compte QPV, FRR (cumulables) et non déterminés", () => {
    expect(
      countPriorityAreas([
        { in_qpv: true, in_frr: false },
        { in_qpv: true, in_frr: true },
        { in_qpv: false, in_frr: true },
        { in_qpv: false, in_frr: false },
        { in_qpv: null, in_frr: null },
        { in_qpv: null, in_frr: false },
      ]),
    ).toEqual({ qpv: 2, frr: 2, unknown: 1 });
  });

  it("renvoie des zéros sans joueur·se", () => {
    expect(countPriorityAreas([])).toEqual({ qpv: 0, frr: 0, unknown: 0 });
  });
});
