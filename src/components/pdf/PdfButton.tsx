"use client";

import { useState } from "react";
import type { TDocumentDefinitions } from "pdfmake/interfaces";
import { Button } from "@/components/ui/Button";
import { downloadPdf } from "@/lib/pdf/download";
import { loadPdfMake } from "@/lib/pdf/load-pdfmake";
import { NOTICE } from "@/components/ui/Notice";

/**
 * Génère un PDF dans le navigateur au clic (pdfmake chargé à ce moment-là,
 * jamais côté serveur) et le télécharge.
 */
export function PdfButton({
  build,
  fileName,
  label,
  variant = "secondary",
}: {
  build: () => Promise<TDocumentDefinitions>;
  fileName: string;
  label: string;
  variant?: "primary" | "secondary" | "neutral";
}) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  async function generate() {
    setBusy(true);
    setFailed(false);
    try {
      const pdfMake = await loadPdfMake();
      await downloadPdf(pdfMake, build, fileName.endsWith(".pdf") ? fileName : `${fileName}.pdf`);
    } catch (e) {
      console.error("PDF", e);
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-1">
      <Button type="button" variant={variant} onClick={generate} disabled={busy} aria-busy={busy} className="w-fit">
        {busy ? "Préparation…" : label}
      </Button>
      {failed && (
        <p role="alert" className={`${NOTICE.inline} text-sm`}>
          Le PDF n&apos;a pas pu être préparé. Réessayez ; si le problème persiste, rechargez la page.
        </p>
      )}
    </div>
  );
}
