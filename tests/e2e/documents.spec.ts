import { expect, test } from "@playwright/test";
import versions from "../../src/content/documents/versions.json";
import { login } from "./helpers";

const DOCUMENTS = [
  {
    title: "Document technique",
    file: "ufostreet-document-technique.pdf",
    type: "application/pdf",
    version: versions.technique,
  },
  {
    title: "Présentation partenaires",
    file: "ufostreet-presentation-partenaires.pptx",
    type: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    version: versions.presentation,
  },
];

test("l'architecte télécharge les deux documents depuis le menu « Documents »", async ({ page }) => {
  await login(page, "architecte@test.local");
  await page.goto("/admin/demandes");
  const link = page.getByRole("navigation", { name: "Administration" }).getByRole("link", { name: "Documents" });
  // La cible du parcours « administration » du didacticiel.
  await expect(link).toHaveAttribute("data-tour", "admin-documents");
  await link.click();
  await expect(page.getByRole("heading", { level: 1, name: "Documents" })).toBeVisible();

  for (const doc of DOCUMENTS) {
    const card = page.getByRole("article", { name: doc.title });
    await expect(card.getByText(`Version du ${doc.version.split("-").reverse().join("/")}`)).toBeVisible();
    const download = card.getByRole("link", { name: "Télécharger" });
    await expect(download).toHaveAttribute("href", `/documents/${doc.file}`);
    await expect(download).toHaveAttribute("download", "");
    const response = await page.request.get(`/documents/${doc.file}`);
    expect(response.status()).toBe(200);
    expect(response.headers()["content-type"]).toBe(doc.type);
  }

  const font = page.getByRole("link", { name: "police Bebas Neue" });
  await expect(font).toHaveAttribute("href", "/fonts/pdf/BebasNeue-Regular.ttf");
  expect((await page.request.get("/fonts/pdf/BebasNeue-Regular.ttf")).status()).toBe(200);
});

test("un·e chargé·e de tournoi non architecte obtient une 404 sur /admin/documents", async ({ page }) => {
  await login(page, "charge54@test.local");
  await page.goto("/admin/documents");
  // Le rendu en streaming renvoie déjà 200 : on vérifie la page 404 et l'absence du contenu admin.
  await expect(page.getByRole("heading", { name: "Page introuvable" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Documents" })).toHaveCount(0);
});
