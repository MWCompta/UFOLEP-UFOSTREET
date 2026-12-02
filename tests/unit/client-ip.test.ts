import { afterEach, describe, expect, it, vi } from "vitest";
import { clientIpHash } from "@/lib/registration/client-ip";

afterEach(() => vi.unstubAllEnvs());

const h = (o: Record<string, string>) => new Headers(o);

describe("clientIpHash", () => {
  it("renvoie une empreinte SHA-256 hexadécimale qui ne contient pas l'adresse", async () => {
    const hash = await clientIpHash(h({ "cf-connecting-ip": "203.0.113.7" }), "sel");
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(hash).not.toContain("203");
  });

  it("préfère cf-connecting-ip, puis le premier x-forwarded-for", async () => {
    const a = await clientIpHash(h({ "cf-connecting-ip": "203.0.113.7", "x-forwarded-for": "1.1.1.1" }), "sel");
    const b = await clientIpHash(h({ "cf-connecting-ip": "203.0.113.7" }), "sel");
    expect(a).toBe(b);
    const c = await clientIpHash(h({ "x-forwarded-for": "198.51.100.2, 10.0.0.1" }), "sel");
    const d = await clientIpHash(h({ "x-forwarded-for": "198.51.100.2" }), "sel");
    expect(c).toBe(d);
  });

  it("dépend du sel et de l'adresse", async () => {
    const base = await clientIpHash(h({ "x-forwarded-for": "198.51.100.2" }), "sel");
    expect(await clientIpHash(h({ "x-forwarded-for": "198.51.100.2" }), "autre")).not.toBe(base);
    expect(await clientIpHash(h({ "x-forwarded-for": "198.51.100.3" }), "sel")).not.toBe(base);
  });

  it("gère l'absence d'adresse", async () => {
    expect(await clientIpHash(h({}), "sel")).toMatch(/^[0-9a-f]{64}$/);
  });

  it("en production : sel obligatoire et x-forwarded-for ignoré", async () => {
    vi.stubEnv("NODE_ENV", "production");
    await expect(clientIpHash(h({ "cf-connecting-ip": "203.0.113.7" }), undefined)).rejects.toThrow();
    const a = await clientIpHash(h({ "x-forwarded-for": "1.1.1.1" }), "sel");
    const b = await clientIpHash(h({ "x-forwarded-for": "2.2.2.2" }), "sel");
    expect(a).toBe(b);
    const c = await clientIpHash(h({ "cf-connecting-ip": "203.0.113.7", "x-forwarded-for": "1.1.1.1" }), "sel");
    expect(c).not.toBe(a);
  });
});
