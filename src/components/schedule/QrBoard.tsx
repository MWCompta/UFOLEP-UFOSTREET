"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/Button";
import { NOTICE } from "@/components/ui/Notice";

export type QrItem = { key: string; title: string; subtitle: string; url: string };

/**
 * Planche de QR : les SVG sont générés dans le navigateur (le serveur ne fait
 * qu'une lecture), puis la page s'imprime en 3 colonnes.
 */
export function QrBoard({ items }: { items: QrItem[] }) {
  const [svgs, setSvgs] = useState<Record<string, string> | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let live = true;
    import("@/lib/qr")
      .then(({ qrSvg }) => Promise.all(items.map(async (i) => [i.key, await qrSvg(i.url)] as const)))
      .then((e) => live && setSvgs(Object.fromEntries(e)))
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [items]);

  return (
    <div className="flex flex-col gap-3">
      <Button type="button" variant="neutral" onClick={() => window.print()} className="w-fit print:hidden">
        Imprimer la planche
      </Button>
      {failed && (
        <p role="alert" className={`${NOTICE.inline} text-sm`}>
          Les QR n&apos;ont pas pu être préparés. Rechargez la page.
        </p>
      )}
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 print:grid-cols-3">
        {items.map((i) => (
          <li
            key={i.key}
            className="flex break-inside-avoid flex-col items-center gap-1 border-2 border-primary bg-background p-2 text-center"
          >
            <div
              role="img"
              aria-label={`QR code : ${i.title}`}
              className="aspect-square w-full max-w-40 bg-white [&>svg]:h-auto [&>svg]:w-full"
              dangerouslySetInnerHTML={{ __html: svgs?.[i.key] ?? "" }}
            />
            <p className="font-heading text-lg leading-tight break-words">{i.title}</p>
            {i.subtitle && <p className="text-xs">{i.subtitle}</p>}
            <p className="text-[10px] break-all">{i.url.replace(/^https?:\/\//, "")}</p>
          </li>
        ))}
      </ul>
    </div>
  );
}
