import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  // Le logo (1 Mo max) et le plan du site (2 Mo max) sont vérifiés dans leurs actions (logoExtension,
  // sitePlanExtension) ; la limite des Server Actions laisse de la marge pour l'enveloppe multipart.
  experimental: { serverActions: { bodySizeLimit: "3mb" } },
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
