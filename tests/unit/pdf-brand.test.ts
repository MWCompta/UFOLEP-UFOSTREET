import { describe, expect, it, vi } from "vitest";
import type { Content, TDocumentDefinitions } from "pdfmake/interfaces";
import { FILL_HEADER, baseDoc, brandHeader, footer, pdfImages, withoutStructureLogo } from "@/lib/pdf/common";
import { downloadPdf } from "@/lib/pdf/download";
import { bilanDoc } from "@/lib/pdf/bilan";
import { registrationFormDoc } from "@/lib/pdf/registration-form";
import { managerStatsView } from "@/lib/stats/manager-view";
import { input } from "../fixtures/manager-stats";

const LOGO = "https://sb.test/storage/v1/object/public/tournament-assets/t1/logo-1.png";
const tournament = { name: "UFO Street Nancy", location: "Nancy", dates: "20 juin 2026" };

const json = (c: unknown) => JSON.stringify(c);

describe("pdfImages", () => {
  it("logos fixes servis par l'origine de la page", () => {
    const images = pdfImages("https://o");
    expect(images.ufolep).toBe("https://o/brand/ufolep-couleur.png");
    expect(images.ufolep54).toBe("https://o/brand/ufolep54-couleur.png");
    expect(images.ufostreet).toBe("https://o/brand/ufostreet-noir.png");
    expect(images.league).toBe("https://o/brand/ufostreet-league-noir.png");
    expect(images).not.toHaveProperty("structure");
  });

  it("logo de structure ajouté s'il est PNG ou JPEG, ignoré sinon", () => {
    expect(pdfImages("https://o", LOGO).structure).toBe(LOGO);
    expect(pdfImages("https://o", "https://sb.test/x/logo.JPG").structure).toBe("https://sb.test/x/logo.JPG");
    expect(pdfImages("https://o", "https://sb.test/x/logo.webp")).not.toHaveProperty("structure");
    expect(pdfImages("https://o", "https://sb.test/x/logo.svg?v=1")).not.toHaveProperty("structure");
    expect(pdfImages("https://o", null)).not.toHaveProperty("structure");
  });
});

describe("brandHeader", () => {
  it("sans structure : logos UFOLEP, UFOSTREET, League, trait jaune ; jamais l'image de structure", () => {
    const text = json(brandHeader(tournament, "BILAN"));
    for (const key of ['"ufolep"', '"ufolep54"', '"ufostreet"', '"league"']) expect(text).toContain(key);
    expect(text).not.toContain('"structure"');
    expect(text).toContain("#FFD400");
    expect(text).toContain("BILAN");
    expect(text).toContain("UFO Street Nancy · 20 juin 2026 · Nancy");
  });

  it("avec structure : l'image de structure au centre", () => {
    const text = json(brandHeader({ ...tournament, structureLogoUrl: LOGO }, "BILAN"));
    expect(text).toContain('"image":"structure"');
  });

  it("structure non PNG/JPEG : pas de référence (pdfmake ne la lirait pas)", () => {
    const text = json(brandHeader({ ...tournament, structureLogoUrl: "https://sb.test/logo.webp" }, "BILAN"));
    expect(text).not.toContain('"structure"');
  });
});

describe("footer", () => {
  it("« Fais vivre le ballon », version et tournoi, page X/Y", () => {
    const f = footer("Bilan", "UFO Street Nancy")(1, 3, { width: 595, height: 842, orientation: "portrait" });
    const text = json(f);
    expect(text).toContain("Fais vivre le ballon");
    expect(text).toContain("Bilan · UFO Street Nancy");
    expect(text).toContain("page 1/3");
  });
});

describe("baseDoc", () => {
  it("images de la marque, en-tête de logos en tête si `heading`, en-têtes de tableau jaunes", () => {
    const doc = baseDoc({
      title: "Bilan",
      versionLabel: "Bilan",
      tournament: { ...tournament, structureLogoUrl: LOGO },
      heading: "BILAN",
      content: [{ text: "corps" }],
      origin: "https://o",
    });
    expect(doc.images).toMatchObject({ ufolep: "https://o/brand/ufolep-couleur.png", structure: LOGO });
    const content = doc.content as Content[];
    expect(json(content[0])).toContain('"image":"ufolep"');
    expect(json(content[1])).toContain("corps");
    expect(FILL_HEADER).toBe("#FFD400");
  });
});

describe("documents habillés", () => {
  const t = { ...tournament, structureLogoUrl: LOGO };

  it("bilan : en-tête de logos en premier, logo de structure, pied commun", () => {
    const doc = bilanDoc(managerStatsView(input({})), { tournament: t });
    const first = json((doc.content as Content[])[0]);
    expect(first).toContain('"image":"structure"');
    expect(first).toContain("BILAN");
    expect(doc.images).toHaveProperty("structure", LOGO);
    expect(json((doc.footer as (p: number, c: number) => Content)(1, 2))).toContain("Fais vivre le ballon");
  });

  it("fiche d'inscription (paysage) : trait jaune sur la largeur utile du paysage", () => {
    const rules = { minPlayers: 3, maxPlayers: 5, requireImageConsent: false, requireAffiliation: false, requireReferentPhone: false };
    const doc = registrationFormDoc({ tournament: t, categories: ["11-14 ans"], rules });
    expect(doc.pageOrientation).toBe("landscape");
    expect(json((doc.content as Content[])[0])).toMatch(/"x2":769\.8/);
  });
});

/** Faux pdfmake : échoue tant que le document charge le logo de structure. */
function fakePdfMake(failWithStructure: boolean) {
  const seen: TDocumentDefinitions[] = [];
  const download = vi.fn<(name: string) => Promise<void>>(async () => {});
  const pdfMake = {
    createPdf: (doc: TDocumentDefinitions) => {
      seen.push(doc);
      const images = (doc.images ?? {}) as Record<string, unknown>;
      return {
        download: async (name: string) => {
          if (failWithStructure && "structure" in images) {
            throw new Error(`Network request failed (url: "${LOGO}", error: Failed to fetch (status code: 404))`);
          }
          await download(name);
        },
      };
    },
  };
  return { pdfMake, seen, download };
}

const build = () =>
  baseDoc({
    title: "T",
    versionLabel: "V",
    tournament: { ...tournament, structureLogoUrl: LOGO },
    heading: "BILAN",
    content: [],
    origin: "https://o",
  });

describe("downloadPdf", () => {
  it("logo de structure introuvable : regénéré une fois sans lui", async () => {
    const { pdfMake, seen, download } = fakePdfMake(true);
    await downloadPdf(pdfMake, build, "bilan.pdf");
    expect(seen).toHaveLength(2);
    expect(seen[1].images).not.toHaveProperty("structure");
    expect(json(seen[1].content)).not.toContain('"structure"');
    expect(json(seen[1].content)).toContain('"image":"ufolep"');
    expect(download).toHaveBeenCalledWith("bilan.pdf");
  });

  it("aucune erreur : une seule génération, avec le logo", async () => {
    const { pdfMake, seen } = fakePdfMake(false);
    await downloadPdf(pdfMake, build, "bilan.pdf");
    expect(seen).toHaveLength(1);
    expect(seen[0].images).toHaveProperty("structure");
  });

  it("échec sans logo de structure : l'erreur remonte, pas de nouvel essai", async () => {
    const pdfMake = {
      createPdf: vi.fn(() => ({
        download: async () => {
          throw new Error("police");
        },
      })),
    };
    const noLogo = () => baseDoc({ title: "T", versionLabel: "V", tournament, content: [], origin: "https://o" });
    await expect(downloadPdf(pdfMake, noLogo, "x.pdf")).rejects.toThrow("police");
    expect(pdfMake.createPdf).toHaveBeenCalledTimes(1);
  });

  it("withoutStructureLogo : retire l'image et ses références", () => {
    const doc = withoutStructureLogo(build());
    expect(doc.images).not.toHaveProperty("structure");
    expect(json(doc.content)).not.toContain('"structure"');
  });
});
