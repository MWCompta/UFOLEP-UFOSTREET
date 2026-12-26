import { appBaseUrl } from "@/lib/app-url";
import { qrSvg } from "@/lib/qr";
import { buttonClass } from "@/components/ui/Button";
import { SectionTitle } from "@/components/ui/SectionTitle";

/** Lien public du tournoi, QR (affichage) et téléchargement du QR en SVG. */
export async function PublicLink({ tournamentId, slug }: { tournamentId: string; slug: string }) {
  const path = `/t/${slug}`;
  const base = appBaseUrl(process.env);
  const url = base ? `${base}${path}` : null;
  const svg = url ? await qrSvg(url) : null;
  return (
    <section className="flex flex-col items-start gap-3">
      <SectionTitle>Lien public</SectionTitle>
      <p className="break-all">
        <a href={path} className="font-semibold underline">
          {url ?? path}
        </a>
      </p>
      {svg ? (
        <>
          <div
            role="img"
            aria-label={`QR code du lien public ${url}`}
            className="w-40 border-2 border-primary bg-white p-1 [&>svg]:h-auto [&>svg]:w-full"
            dangerouslySetInnerHTML={{ __html: svg }}
          />
          <a href={`/espace/tournois/${tournamentId}/qr`} download className={buttonClass("neutral")}>
            Télécharger le QR (SVG)
          </a>
        </>
      ) : (
        <p className="text-sm text-muted">QR indisponible : l&apos;adresse de l&apos;application (APP_URL) n&apos;est pas configurée.</p>
      )}
    </section>
  );
}
