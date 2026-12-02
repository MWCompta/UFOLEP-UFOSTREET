import { describe, expect, it } from "vitest";
import { appBaseUrl } from "@/lib/app-url";

describe("appBaseUrl", () => {
  it("renvoie null en production sans APP_URL", () => {
    expect(appBaseUrl({ NODE_ENV: "production" })).toBeNull();
    expect(appBaseUrl({ NODE_ENV: "production", APP_URL: "  " })).toBeNull();
  });
  it("normalise le slash final", () => {
    expect(appBaseUrl({ NODE_ENV: "production", APP_URL: "https://x.fr//" })).toBe("https://x.fr");
  });
  it("utilise localhost en développement sans APP_URL", () => {
    expect(appBaseUrl({ NODE_ENV: "development" })).toBe("http://localhost:3000");
  });
});
