import { appBaseUrl } from "@/lib/app-url";
import { qrSvg } from "@/lib/qr";

/** QR de la page courante (URL absolue APP_URL + chemin) et téléchargement en SVG, sans JavaScript. */
export async function QrBlock({ path, label, fileName }: { path: string; label: string; fileName: string }) {
  const base = appBaseUrl(process.env);
  if (!base) return null;
  const url = `${base}${path}`;
  const svg = await qrSvg(url);
  return (
    <section aria-label="QR code de cette page" className="flex flex-col items-start gap-2">
      <div
        role="img"
        aria-label={`QR code : ${label}`}
        className="w-36 rounded border border-muted bg-white p-1 [&>svg]:h-auto [&>svg]:w-full"
        dangerouslySetInnerHTML={{ __html: svg }}
      />
      <a
        href={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`}
        download={`${fileName}.svg`}
        className="text-sm text-primary underline"
      >
        Télécharger le QR
      </a>
    </section>
  );
}
