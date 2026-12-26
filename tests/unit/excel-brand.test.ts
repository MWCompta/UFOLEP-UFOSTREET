import { readFileSync } from "node:fs";
import ExcelJS from "exceljs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { participantsWorkbook, qualifiedWorkbook, resultsWorkbook } from "@/lib/closure/excel";
import { addBrandTitle, loadExcelBrand, styleHeaderRow, type ExcelBrand } from "@/lib/excel/brand";
import { seasonWorkbook } from "@/lib/season/excel";
import { seasonView } from "@/lib/season/view";
import { seasonStats } from "../fixtures/season-stats";

const file = (name: string): ArrayBuffer => new Uint8Array(readFileSync(`public/brand/${name}`)).buffer;
const ufolep = file("ufolep-couleur.png");
const ufolep54 = file("ufolep54-couleur.png");
const brand: ExcelBrand = { ufolep, ufolep54, structure: null };
const withStructure: ExcelBrand = { ...brand, structure: ufolep };

const YELLOW = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFFD400" } };

async function reread(wb: ExcelJS.Workbook) {
  const out = new ExcelJS.Workbook();
  await out.xlsx.load((await wb.xlsx.writeBuffer()) as ArrayBuffer);
  return out;
}

describe("addBrandTitle", () => {
  it("sans logos : titre en A2, ligne suivante 4", () => {
    const wb = new ExcelJS.Workbook();
    const sheet = wb.addWorksheet("S");
    expect(addBrandTitle(wb, sheet, null, "Résultats")).toBe(4);
    expect(sheet.getCell("A2").value).toBe("Résultats");
    expect(sheet.getCell("A2").font).toMatchObject({ bold: true, size: 14 });
    expect(sheet.getImages()).toHaveLength(0);
    expect(sheet.addRow(["x"]).number).toBe(4);
  });

  it("avec logos : 2 images sans structure, 3 avec ; ligne 1 haute de 48", async () => {
    for (const [b, count] of [[brand, 2], [withStructure, 3]] as const) {
      const wb = new ExcelJS.Workbook();
      const sheet = wb.addWorksheet("S");
      addBrandTitle(wb, sheet, b, "Titre");
      expect(sheet.getImages()).toHaveLength(count);
      expect(sheet.getRow(1).height).toBe(48);
      expect((await reread(wb)).worksheets[0].getImages()).toHaveLength(count);
    }
  });

  it("logos dans l'ordre gauche, centre, droite, sans chevauchement sur une feuille étroite", () => {
    const wb = new ExcelJS.Workbook();
    const sheet = wb.addWorksheet("S");
    sheet.getColumn(1).width = 28;
    sheet.getColumn(2).width = 12;
    addBrandTitle(wb, sheet, withStructure, "Titre");
    const [left, right, centre] = sheet.getImages().map((i) => i.range.tl.nativeCol * 1e9 + i.range.tl.nativeColOff);
    expect(left).toBeLessThan(centre);
    expect(centre).toBeLessThan(right);
  });

  it("feuille large sans cellule encore écrite : UFOLEP 54 au bord droit, structure au centre", () => {
    // Largeur d'une colonne à l'écran : 7 px par caractère, plus 5.
    for (const [widths, banner] of [[[20, 20, 20, 20, 20], 725], [Array<number>(25).fill(20), 960]] as const) {
      const wb = new ExcelJS.Workbook();
      const sheet = wb.addWorksheet("S");
      widths.forEach((w, i) => (sheet.getColumn(i + 1).width = w));
      addBrandTitle(wb, sheet, withStructure, "Titre");
      const [, right, centre] = sheet.getImages().map(({ range }) => {
        const x = range.tl.nativeCol * 145 + range.tl.nativeColOff / 9525;
        return { x, width: (range as unknown as { ext: { width: number } }).ext.width };
      });
      expect(Math.abs(right.x - (banner - right.width))).toBeLessThanOrEqual(5);
      expect(Math.abs(centre.x + centre.width / 2 - banner / 2)).toBeLessThanOrEqual(1);
    }
  });

  it("un média par logo, partagé entre les feuilles", () => {
    const wb = new ExcelJS.Workbook();
    addBrandTitle(wb, wb.addWorksheet("A"), brand, "A");
    addBrandTitle(wb, wb.addWorksheet("B"), brand, "B");
    expect((wb as unknown as { media: unknown[] }).media).toHaveLength(2);
  });
});

describe("styleHeaderRow", () => {
  it("noir gras sur jaune, bordure fine", () => {
    const row = new ExcelJS.Workbook().addWorksheet("S").addRow(["a", "b"]);
    styleHeaderRow(row);
    expect(row.getCell(2).fill).toEqual(YELLOW);
    expect(row.getCell(2).font).toMatchObject({ bold: true, color: { argb: "FF111111" } });
    expect(row.getCell(2).border.bottom?.style).toBe("thin");
  });
});

describe("classeurs habillés", () => {
  const unit = { id: "u", label: "11-14 ans", categoryIds: ["c"], complete: false, finalRows: [], podium: [], gaps: { missingMatches: 1, finals: "none" as const } };

  it("chaque feuille : logos, titre, en-têtes jaunes, volets figés sous l'en-tête", async () => {
    const workbooks: [ExcelJS.Workbook, number[]][] = [
      [await participantsWorkbook([], ExcelJS, withStructure), [4]],
      [await qualifiedWorkbook([], ExcelJS, withStructure), [4]],
      [await resultsWorkbook({ units: [unit], proposals: [], matches: [] }, { excel: ExcelJS }, withStructure), [5, 4]],
      [await seasonWorkbook(seasonView(seasonStats()), { season: "2026-2027", scope: "National", excel: ExcelJS }, withStructure), [4, 4, 4]],
    ];
    for (const [wb, headers] of workbooks) {
      const book = await reread(wb);
      expect(book.worksheets).toHaveLength(headers.length);
      book.worksheets.forEach((sheet, i) => {
        expect(sheet.getImages()).toHaveLength(3);
        expect(sheet.getCell("A2").value).toBeTruthy();
        expect(sheet.getRow(headers[i]).getCell(1).fill).toEqual(YELLOW);
        expect(sheet.views[0]).toMatchObject({ state: "frozen", ySplit: headers[i] });
      });
    }
  });
});

describe("loadExcelBrand", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  const LOGO = "https://sb.test/t/logo-1.png";
  const stub = (answer: (url: string) => ArrayBuffer | null) => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const fetchMock = vi.fn(async (url: string) => {
      const body = answer(url);
      return new Response(body, { status: body ? 200 : 404 });
    });
    vi.stubGlobal("fetch", fetchMock);
    return fetchMock;
  };

  it("charge les deux logos UFOLEP et celui de la structure", async () => {
    const fetchMock = stub(() => ufolep);
    const loaded = await loadExcelBrand("https://site.test", LOGO);
    expect(loaded?.structure?.byteLength).toBe(ufolep.byteLength);
    expect(fetchMock.mock.calls.map((c) => c[0])).toEqual([
      "https://site.test/brand/ufolep-couleur.png",
      "https://site.test/brand/ufolep54-couleur.png",
      LOGO,
    ]);
  });

  it("logo UFOLEP introuvable ou réseau coupé : null, le classeur est produit quand même", async () => {
    stub((url) => (url.includes("ufolep54") ? null : ufolep));
    expect(await loadExcelBrand("https://site.test")).toBeNull();
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new TypeError("offline"))));
    const none = await loadExcelBrand("https://site.test", LOGO);
    expect(none).toBeNull();
    const wb = await qualifiedWorkbook([], ExcelJS, none);
    expect((await reread(wb)).worksheets[0].getImages()).toHaveLength(0);
  });

  it("logo de structure introuvable ou ni PNG ni JPEG : structure null", async () => {
    stub((url) => (url === LOGO ? null : ufolep));
    expect((await loadExcelBrand("https://site.test", LOGO))?.structure).toBeNull();
    stub((url) => (url === LOGO ? new TextEncoder().encode("<svg/>").buffer : ufolep));
    const loaded = await loadExcelBrand("https://site.test", LOGO);
    expect(loaded?.structure).toBeNull();
    const wb = await qualifiedWorkbook([], ExcelJS, loaded);
    expect((await reread(wb)).worksheets[0].getImages()).toHaveLength(2);
  });
});
