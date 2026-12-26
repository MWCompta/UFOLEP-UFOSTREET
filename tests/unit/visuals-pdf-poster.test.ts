import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// pdfjs et la préparation WebP sont simulés : on vérifie la correspondance des erreurs
// et que seule la page 1 est chargée (le rendu réel demande un vrai navigateur).
const pdfjs = vi.hoisted(() => ({
  GlobalWorkerOptions: { workerSrc: "" },
  getDocument: vi.fn(),
}));
vi.mock("pdfjs-dist/legacy/build/pdf.mjs", () => pdfjs);
vi.mock("@/lib/visuals/prepare", async (orig) => ({
  ...(await orig<typeof import("@/lib/visuals/prepare")>()),
  preparePosterImage: vi.fn(async () => new Blob(["webp"], { type: "image/webp" })),
}));

import { renderPdfFirstPage } from "@/lib/visuals/pdf-poster";

const pdfFile = () => new File([new Uint8Array([37, 80, 68, 70])], "affiche.pdf", { type: "application/pdf" });

function loadingTask(promise: Promise<unknown>) {
  promise.catch(() => {});
  return { promise, destroy: vi.fn(async () => {}) };
}

beforeEach(() => {
  vi.stubGlobal("document", {
    createElement: () => ({
      width: 0,
      height: 0,
      toBlob: (cb: (b: Blob) => void) => cb(new Blob(["png"], { type: "image/png" })),
    }),
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  pdfjs.getDocument.mockReset();
});

describe("renderPdfFirstPage", () => {
  it("PDF protégé par mot de passe → PDF_UNREADABLE", async () => {
    const err = Object.assign(new Error("No password given"), { name: "PasswordException" });
    pdfjs.getDocument.mockReturnValue(loadingTask(Promise.reject(err)));
    await expect(renderPdfFirstPage(pdfFile())).rejects.toMatchObject({ message: "PDF_UNREADABLE", cause: err });
  });

  it("PDF corrompu → PDF_UNREADABLE", async () => {
    const err = Object.assign(new Error("Invalid PDF structure."), { name: "InvalidPDFException" });
    pdfjs.getDocument.mockReturnValue(loadingTask(Promise.reject(err)));
    await expect(renderPdfFirstPage(pdfFile())).rejects.toThrow("PDF_UNREADABLE");
  });

  it("échec du rendu de la page → PDF_UNREADABLE", async () => {
    const page = {
      getViewport: ({ scale }: { scale: number }) => ({ width: 595 * scale, height: 842 * scale }),
      render: () => ({ promise: Promise.reject(new Error("boom")) }),
    };
    pdfjs.getDocument.mockReturnValue(loadingTask(Promise.resolve({ numPages: 1, getPage: async () => page })));
    await expect(renderPdfFirstPage(pdfFile())).rejects.toThrow("PDF_UNREADABLE");
  });

  it("PDF de 40 pages : seule la page 1 est chargée, rendue à 1 600 px de haut", async () => {
    const render = vi.fn(() => ({ promise: Promise.resolve() }));
    const page = {
      getViewport: ({ scale }: { scale: number }) => ({ width: 595 * scale, height: 842 * scale }),
      render,
    };
    const getPage = vi.fn(async () => page);
    const task = loadingTask(Promise.resolve({ numPages: 40, getPage }));
    pdfjs.getDocument.mockReturnValue(task);

    const blob = await renderPdfFirstPage(pdfFile());

    expect(blob.type).toBe("image/webp");
    expect(getPage).toHaveBeenCalledTimes(1);
    expect(getPage).toHaveBeenCalledWith(1);
    expect(render).toHaveBeenCalledTimes(1);
    const { canvas } = (render.mock.calls[0] as unknown as [{ canvas: { height: number } }])[0];
    expect(canvas.height).toBe(1600);
    expect(task.destroy).toHaveBeenCalled();
    expect(pdfjs.GlobalWorkerOptions.workerSrc).toMatch(/legacy\/build\/pdf\.worker\.min\.mjs$/);
  });
});
