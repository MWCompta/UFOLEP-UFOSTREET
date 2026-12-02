import { describe, expect, it } from "vitest";
import { generateStaffToken, hashStaffToken } from "@/domain/staff/token";

describe("generateStaffToken", () => {
  it("produit 43 caractères base64url", () => {
    const token = generateStaffToken();
    expect(token).toHaveLength(43);
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });

  it("produit des jetons distincts", () => {
    expect(generateStaffToken()).not.toBe(generateStaffToken());
  });
});

describe("hashStaffToken", () => {
  it("calcule le SHA-256 hexadécimal", async () => {
    expect(await hashStaffToken("abc")).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
  });
});
