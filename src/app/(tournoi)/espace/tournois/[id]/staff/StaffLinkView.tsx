"use client";

import { useState } from "react";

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
      <button
        type="button"
        onClick={copy}
        className="w-fit rounded border border-primary px-3 py-2 text-sm font-semibold text-primary"
      >
        Copier le lien
      </button>
      <p role="status" className="text-sm">
        {copied ? "Lien copié." : ""}
      </p>
      <div
        role="img"
        aria-label="QR code du lien d'accès staff"
        className="w-48 rounded border border-muted bg-white p-1 [&>svg]:h-auto [&>svg]:w-full"
        dangerouslySetInnerHTML={{ __html: svg }}
      />
    </>
  );
}
