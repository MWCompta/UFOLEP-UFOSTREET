import { describe, expect, it } from "vitest";
import { qrSvg } from "@/lib/qr";

describe("qrSvg", () => {
  it("produit un SVG avec viewBox", async () => {
    const svg = await qrSvg("https://exemple.test/t/abc");
    expect(svg.startsWith("<svg")).toBe(true);
    expect(svg).toContain("viewBox");
  });
});
