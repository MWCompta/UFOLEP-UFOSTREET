import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  // Le logo (1 Mo max, vérifié par logoExtension) dépasse la limite par défaut de 1 Mo des Server Actions.
  experimental: { serverActions: { bodySizeLimit: "2mb" } },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;

// Permet d'accéder aux bindings Cloudflare avec `next dev` (inutile pour build/tests).
if (process.env.NODE_ENV === "development") {
  void import("@opennextjs/cloudflare").then((m) => m.initOpenNextCloudflareForDev());
}
