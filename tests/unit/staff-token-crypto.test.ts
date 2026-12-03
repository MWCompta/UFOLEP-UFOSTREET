import { describe, expect, it } from "vitest";
import { generateStaffToken } from "@/domain/staff/token";
import { decryptStaffToken, encryptStaffToken, isValidStaffTokenKey } from "@/lib/staff/token-crypto";
import { STAFF_ROLE_DESCRIPTIONS, STAFF_ROLE_LABELS, STAFF_ROLES } from "@/lib/tournaments/staff";

function randomKey(): string {
  return btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))));
}

const KEY = randomKey();
const ID = "6f1c2f4e-3c1b-4d7a-9e55-0a1b2c3d4e5f";

describe("chiffrement du jeton staff (AES-GCM 256)", () => {
  it("aller-retour : déchiffre le jeton d'origine", async () => {
    const token = generateStaffToken();
    const ciphertext = await encryptStaffToken(token, KEY, ID);
    expect(await decryptStaffToken(ciphertext, KEY, ID)).toBe(token);
  });

  it("format v1.<iv base64url>.<chiffré base64url>, IV de 12 octets, jamais le jeton en clair", async () => {
    const token = generateStaffToken();
    const ciphertext = await encryptStaffToken(token, KEY, ID);
    expect(ciphertext).toMatch(/^v1\.[A-Za-z0-9_-]{16}\.[A-Za-z0-9_-]+$/);
    expect(ciphertext).not.toContain(token);
    // IV aléatoire : deux chiffrements du même jeton diffèrent.
    expect(await encryptStaffToken(token, KEY, ID)).not.toBe(ciphertext);
  });

  it("mauvaise clé → erreur", async () => {
    const ciphertext = await encryptStaffToken(generateStaffToken(), KEY, ID);
    await expect(decryptStaffToken(ciphertext, randomKey(), ID)).rejects.toThrow("STAFF_TOKEN_DECRYPT_FAILED");
  });

  it("chiffré lié à l'identifiant de l'accès : autre identifiant → erreur", async () => {
    const ciphertext = await encryptStaffToken(generateStaffToken(), KEY, ID);
    await expect(decryptStaffToken(ciphertext, KEY, crypto.randomUUID())).rejects.toThrow("STAFF_TOKEN_DECRYPT_FAILED");
  });

  it("chiffré altéré ou mal formé → erreur", async () => {
    const ciphertext = await encryptStaffToken(generateStaffToken(), KEY, ID);
    const last = ciphertext.at(-2) === "A" ? "B" : "A";
    const tampered = `${ciphertext.slice(0, -2)}${last}${ciphertext.at(-1)}`;
    for (const bad of [tampered, "v2" + ciphertext.slice(2), "v1.abc", "", "v1..", ciphertext.replace(".", "")]) {
      await expect(decryptStaffToken(bad, KEY, ID)).rejects.toThrow("STAFF_TOKEN_DECRYPT_FAILED");
    }
  });

  it("clé absente ou invalide (pas 32 octets en base64) → refus", async () => {
    expect(isValidStaffTokenKey(KEY)).toBe(true);
    for (const bad of [undefined, "", "abc", btoa("x".repeat(16)), btoa("x".repeat(33)), `${KEY.slice(0, -2)}!=`]) {
      expect(isValidStaffTokenKey(bad)).toBe(false);
    }
    await expect(encryptStaffToken("jeton", btoa("x".repeat(16)), ID)).rejects.toThrow("INVALID_STAFF_TOKEN_KEY");
    await expect(decryptStaffToken("v1.a.b", "", ID)).rejects.toThrow("INVALID_STAFF_TOKEN_KEY");
  });
});

describe("rôle staff complet", () => {
  it("rôle full : libellé et description", () => {
    expect(STAFF_ROLES).toContain("full");
    expect(STAFF_ROLE_LABELS.full).toBe("Staff complet");
    expect(STAFF_ROLE_DESCRIPTIONS.full).toBe(
      "Staff complet : accueil, saisie des scores et table de marque — tous les droits staff du tournoi.",
    );
  });
});
