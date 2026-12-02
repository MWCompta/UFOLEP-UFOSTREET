import { describe, expect, it } from "vitest";
import { PROVISIONAL_UFOSTREET_THEME } from "@/domain/theme/tokens";
import { db } from "./harness";

describe("thème du dispositif seedé", () => {
  it("correspond exactement à PROVISIONAL_UFOSTREET_THEME", async () => {
    const rows = await db.query<{ theme: unknown }>("select theme from programs where slug = 'ufostreet'");
    expect(rows[0].theme).toEqual(PROVISIONAL_UFOSTREET_THEME);
  });
});
