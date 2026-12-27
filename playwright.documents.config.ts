import { defineConfig, devices } from "@playwright/test";

// Captures des documents (module 9) : hors de la suite e2e (`playwright.config.ts`, dossier tests/e2e).
// Même adresse et mêmes options Chromium que la suite e2e ; base locale seulement.
const executablePath = process.env.PW_CHROMIUM_PATH;
const launchOptions = executablePath ? { executablePath } : {};

export default defineConfig({
  testDir: "tests/documents",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: "list",
  use: {
    baseURL: "http://localhost:3000",
    trace: "off",
    launchOptions,
  },
  projects: [{ name: "documents", use: { ...devices["Desktop Chrome"] } }],
});
