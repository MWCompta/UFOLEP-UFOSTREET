import { afterEach, describe, expect, it, vi } from "vitest";
import { clientIpHash, rateLimitKey } from "@/lib/registration/client-ip";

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

  it("IPv6 : deux adresses d'un même /64 donnent la même empreinte, pas deux /64 différents", async () => {
    const a = await clientIpHash(h({ "cf-connecting-ip": "2001:db8:1:2:aaaa:bbbb:cccc:dddd" }), "sel");
    const b = await clientIpHash(h({ "cf-connecting-ip": "2001:db8:1:2::1" }), "sel");
    const c = await clientIpHash(h({ "cf-connecting-ip": "2001:0DB8:0001:0002:0:0:0:ffff" }), "sel");
    expect(b).toBe(a);
    expect(c).toBe(a);
    expect(await clientIpHash(h({ "cf-connecting-ip": "2001:db8:1:3::1" }), "sel")).not.toBe(a);
    // Écriture abrégée au milieu du préfixe.
    const d = await clientIpHash(h({ "cf-connecting-ip": "2001:db8::1" }), "sel");
    expect(await clientIpHash(h({ "cf-connecting-ip": "2001:db8:0:0:9::" }), "sel")).toBe(d);
  });

  it("IPv4 : chaque adresse compte séparément, y compris écrite en IPv6 (::ffff:)", async () => {
    const a = await clientIpHash(h({ "cf-connecting-ip": "203.0.113.7" }), "sel");
    expect(await clientIpHash(h({ "cf-connecting-ip": "::ffff:203.0.113.7" }), "sel")).toBe(a);
    expect(await clientIpHash(h({ "cf-connecting-ip": "203.0.113.8" }), "sel")).not.toBe(a);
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

describe("rateLimitKey", () => {
  it("IPv6 réduite au /64, IPv4 inchangée, valeur illisible gardée telle quelle", () => {
    expect(rateLimitKey("2001:DB8::1")).toBe("2001:db8:0:0::/64");
    expect(rateLimitKey("fe80::1%eth0")).toBe("fe80:0:0:0::/64");
    expect(rateLimitKey("::ffff:198.51.100.2")).toBe("198.51.100.2");
    expect(rateLimitKey("198.51.100.2")).toBe("198.51.100.2");
    expect(rateLimitKey("unknown")).toBe("unknown");
    expect(rateLimitKey("1::2::3")).toBe("1::2::3");
    expect(rateLimitKey("1:2:3:4:5:6:7:8:9")).toBe("1:2:3:4:5:6:7:8:9");
    expect(rateLimitKey("::ffff:999.1.1.1")).toBe("::ffff:999.1.1.1");
  });
});
