"use client";

import { PdfButton } from "@/components/pdf/PdfButton";
import { pdfFileName } from "@/lib/pdf/common";
import type { RegistrationRules } from "@/lib/registration/forms";

/** Fiche d'inscription papier VIERGE, construite dans le navigateur (aucune donnée d'équipe). */
export function RegistrationFormButton({
  tournament,
  categories,
  rules,
}: {
  tournament: { name: string; location: string; dates: string };
  categories: string[];
  rules: RegistrationRules;
}) {
  return (
    <PdfButton
      label="Fiche d'inscription papier (PDF vierge)"
      fileName={pdfFileName("fiche-inscription", tournament.name)}
      build={async () => {
        const { registrationFormDoc } = await import("@/lib/pdf/registration-form");
        return registrationFormDoc({ tournament, categories, rules });
      }}
    />
  );
}
