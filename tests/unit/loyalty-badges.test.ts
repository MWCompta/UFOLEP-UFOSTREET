import { describe, expect, it } from "vitest";
import {
  LOYALTY_TIERS,
  OTHER_COMMITTEE_LABEL,
  loyaltyLabel,
  loyaltyTier,
  playerBadgesSchema,
  readPlayerBadges,
} from "@/lib/loyalty/badges";
import type { SupabaseClient } from "@supabase/supabase-js";

describe("badges de fidélité", () => {
  it("paliers", () => {
    expect(LOYALTY_TIERS).toEqual([1, 2, 3, 4, 5, 7, 10, 15, 20]);
  });

  it("loyaltyTier : plus haut palier atteint", () => {
    expect(loyaltyTier(0)).toBeNull();
    expect(loyaltyTier(1)).toBe(1);
    expect(loyaltyTier(2)).toBe(2);
    expect(loyaltyTier(6)).toBe(5);
    expect(loyaltyTier(7)).toBe(7);
    expect(loyaltyTier(9)).toBe(7);
    expect(loyaltyTier(14)).toBe(10);
    expect(loyaltyTier(15)).toBe(15);
    expect(loyaltyTier(20)).toBe(20);
    expect(loyaltyTier(25)).toBe(20);
  });

  it("libellés exacts", () => {
    expect(loyaltyLabel(1)).toBe("1 UFOSTREET déjà fait");
    expect(loyaltyLabel(2)).toBe("2 UFOSTREET déjà faits");
    expect(loyaltyLabel(20)).toBe("20 UFOSTREET déjà faits");
    expect(OTHER_COMMITTEE_LABEL).toBe("Déjà venu·e à un UFOSTREET dans un autre département");
  });

  it("schéma de la réponse", () => {
    expect(playerBadgesSchema.safeParse([{ playerId: "p", previous: 3, otherCommittee: true }]).success).toBe(true);
    expect(playerBadgesSchema.safeParse([{ playerId: "p", previous: -1, otherCommittee: true }]).success).toBe(false);
    expect(playerBadgesSchema.safeParse([{ playerId: "p", previous: 1.5, otherCommittee: false }]).success).toBe(false);
    expect(playerBadgesSchema.safeParse({}).success).toBe(false);
  });

  it("readPlayerBadges : une lecture, par joueur·se ; erreur ou forme invalide : aucun badge", async () => {
    const client = (reply: unknown) => {
      const calls: unknown[] = [];
      const c = {
        calls,
        rpc: async (...args: unknown[]) => {
          calls.push(args);
          if (reply instanceof Error) throw reply;
          return reply;
        },
      };
      return c;
    };
    const ok = client({ data: [{ playerId: "p1", previous: 4, otherCommittee: false }], error: null });
    const map = await readPlayerBadges(ok as unknown as SupabaseClient, "t1");
    expect(ok.calls).toEqual([["tournament_player_badges", { p_tournament_id: "t1" }]]);
    expect(map.get("p1")).toEqual({ playerId: "p1", previous: 4, otherCommittee: false });

    const errors = console.error;
    console.error = () => {};
    try {
      for (const reply of [
        { data: null, error: { message: "FORBIDDEN" } },
        { data: [{ playerId: "p1" }], error: null },
        new Error("réseau"),
      ]) {
        expect((await readPlayerBadges(client(reply) as unknown as SupabaseClient, "t1")).size).toBe(0);
      }
    } finally {
      console.error = errors;
    }
  });
});
