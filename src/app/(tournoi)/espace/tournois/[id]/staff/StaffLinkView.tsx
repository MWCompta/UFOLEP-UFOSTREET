"use client";

import { useState } from "react";
import { Button } from "@/components/ui/Button";

/** Lien d'accès staff, bouton de copie et QR code (SVG généré côté serveur). */
export function StaffLinkView({ link, svg }: { link: string; svg: string }) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  return (
    <>
      <p data-testid="staff-link" className="break-all font-mono text-sm">{link}</p>
      <Button type="button" variant="neutral" onClick={copy} className="w-fit">
        Copier le lien
      </Button>
      <p role="status" className="text-sm">
        {copied ? "Lien copié." : ""}
      </p>
      <div
        role="img"
        aria-label="QR code du lien d'accès staff"
        className="w-48 border-2 border-primary bg-white p-1 [&>svg]:h-auto [&>svg]:w-full"
        dangerouslySetInnerHTML={{ __html: svg }}
      />
    </>
  );
}
