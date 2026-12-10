"use client";

import { pdfFileName, type PdfTournament, type Snapshot } from "@/lib/pdf/common";
import { PdfButton } from "./PdfButton";

type Common = {
  /** Sous-ensemble de l'instantané publié (`teamSubset` / `workshopSubset`). */
  snapshot: Snapshot;
  version: number;
  publishedAt: string;
  tournament: PdfTournament;
  /** URL absolue de la page (QR) ; null sans APP_URL : pas de QR. */
  url: string | null;
};

const qrOf = async (url: string | null) => (url ? (await import("@/lib/qr")).qrSvg(url) : undefined);

/** « Télécharger le PDF » de la page publique d'une équipe. */
export function TeamSheetPdf({ teamNumber, ...p }: Common & { teamNumber: number }) {
  return (
    <PdfButton
      label="Télécharger le PDF"
      fileName={pdfFileName("equipe", teamNumber, p.tournament.name)}
      build={async () => {
        const [{ teamSheetsDoc }, svg] = await Promise.all([import("@/lib/pdf/team-sheets"), qrOf(p.url)]);
        return teamSheetsDoc({
          ...p,
          teamNumbers: [teamNumber],
          urls: p.url ? { [teamNumber]: p.url } : {},
          qr: svg ? { [teamNumber]: svg } : {},
        });
      }}
    />
  );
}

/** « Télécharger le PDF » de la page publique d'un atelier : jamais d'éducateur·rice. */
export function WorkshopSheetPdf({ workshopId, label, ...p }: Common & { workshopId: string; label: string }) {
  return (
    <PdfButton
      label="Télécharger le PDF"
      fileName={pdfFileName("atelier", label, p.tournament.name)}
      build={async () => {
        const [{ workshopSheetsDoc }, svg] = await Promise.all([import("@/lib/pdf/workshop-sheets"), qrOf(p.url)]);
        return workshopSheetsDoc({
          ...p,
          workshopIds: [workshopId],
          urls: p.url ? { [workshopId]: p.url } : {},
          qr: svg ? { [workshopId]: svg } : {},
        });
      }}
    />
  );
}
