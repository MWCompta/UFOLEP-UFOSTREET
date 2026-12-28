const DEV_FALLBACK_SALT = "ufolep-registration-rate-limit-dev";

/** Huit groupes de 16 bits d'une adresse IPv6 écrite (avec « :: » et IPv4 finale), ou null. */
function ipv6Groups(ip: string): number[] | null {
  let text = ip.toLowerCase().split("%")[0];
  const v4 = /(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(text);
  if (v4) {
    const b = v4.slice(1).map(Number);
    if (b.some((n) => n > 255)) return null;
    text = `${text.slice(0, v4.index)}${((b[0] << 8) | b[1]).toString(16)}:${((b[2] << 8) | b[3]).toString(16)}`;
  }
  const halves = text.split("::");
  if (halves.length > 2) return null;
  const part = (h: string) => (h === "" ? [] : h.split(":"));
  const head = part(halves[0]);
  const tail = halves.length === 2 ? part(halves[1]) : [];
  const missing = 8 - head.length - tail.length;
  if (halves.length === 2 ? missing < 1 : missing !== 0) return null;
  const all = [...head, ...Array<string>(halves.length === 2 ? missing : 0).fill("0"), ...tail];
  if (!all.every((g) => /^[0-9a-f]{1,4}$/.test(g))) return null;
  return all.map((g) => Number.parseInt(g, 16));
}

/**
 * Clé de limitation d'une adresse : une adresse IPv4 telle quelle (y compris écrite
 * « ::ffff:a.b.c.d ») ; une adresse IPv6 réduite à son préfixe /64, attribué en général à
 * un seul abonnement. Toute autre valeur est gardée telle quelle.
 */
export function rateLimitKey(ip: string): string {
  if (!ip.includes(":")) return ip;
  const g = ipv6Groups(ip);
  if (!g) return ip;
  if (g.slice(0, 5).every((n) => n === 0) && g[5] === 0xffff) {
    return [g[6] >> 8, g[6] & 0xff, g[7] >> 8, g[7] & 0xff].join(".");
  }
  return `${g.slice(0, 4).map((n) => n.toString(16)).join(":")}::/64`;
}

/**
 * Empreinte SHA-256 (hex) de l'adresse IP du client, salée. Sert uniquement à la
 * limitation de débit : l'adresse brute n'est ni stockée ni journalisée.
 * En production : cf-connecting-ip uniquement (posé par Cloudflare, non falsifiable)
 * et RATE_LIMIT_SALT obligatoire (erreur sinon). Hors production : x-forwarded-for
 * accepté et sel de repli. Une adresse IPv6 compte pour son /64 (rateLimitKey).
 */
export async function clientIpHash(headers: Headers, salt: string | undefined): Promise<string> {
  const production = process.env.NODE_ENV === "production";
  const cf = headers.get("cf-connecting-ip")?.trim();
  const forwarded = production ? undefined : headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  const ip = cf || forwarded || "unknown";
  return saltedHash(rateLimitKey(ip), salt);
}

/** SHA-256 (hex) salé d'une valeur ; en production, RATE_LIMIT_SALT est obligatoire. */
export async function saltedHash(value: string, salt: string | undefined): Promise<string> {
  if (process.env.NODE_ENV === "production" && !salt) throw new Error("RATE_LIMIT_SALT est manquant");
  const data = new TextEncoder().encode(`${salt || DEV_FALLBACK_SALT}:${value}`);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}
