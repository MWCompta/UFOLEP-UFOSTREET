const FALLBACK_SALT = "ufolep-registration-rate-limit";

/**
 * Empreinte SHA-256 (hex) de l'adresse IP du client, salée. Sert uniquement à la
 * limitation de débit : l'adresse brute n'est ni stockée ni journalisée.
 * cf-connecting-ip (Cloudflare) prime ; sinon premier élément de x-forwarded-for.
 */
export async function clientIpHash(headers: Headers, salt?: string): Promise<string> {
  const cf = headers.get("cf-connecting-ip")?.trim();
  const forwarded = headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  const ip = cf || forwarded || "unknown";
  const data = new TextEncoder().encode(`${salt || FALLBACK_SALT}:${ip}`);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}
