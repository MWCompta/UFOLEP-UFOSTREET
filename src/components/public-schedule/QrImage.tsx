"use client";

import { useEffect, useState } from "react";

/**
 * QR généré dans le navigateur, avec téléchargement en SVG. Avant l'hydratation, un cadre de même taille
 * (carré blanc) évite tout décalage de mise en page.
 */
export function QrImage({ url, label, fileName }: { url: string; label: string; fileName: string }) {
  const [svg, setSvg] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let live = true;
    import("@/lib/qr")
      .then(({ qrSvg }) => qrSvg(url))
      .then((s) => live && setSvg(s))
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [url]);

  return (
    <section aria-label="QR code de cette page" className="flex flex-col items-start gap-2">
      <div
        role="img"
        aria-label={`QR code : ${label}`}
        className="aspect-square w-36 rounded border border-muted bg-white p-1 [&>svg]:h-auto [&>svg]:w-full"
        dangerouslySetInnerHTML={{ __html: svg ?? "" }}
      />
      {failed ? (
        <p role="alert" className="text-sm">
          Le QR n&apos;a pas pu être préparé. Rechargez la page.
        </p>
      ) : (
        <a
          href={svg ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}` : undefined}
          download={`${fileName}.svg`}
          aria-disabled={svg ? undefined : true}
          className="text-sm text-primary underline"
        >
          Télécharger le QR
        </a>
      )}
    </section>
  );
}
