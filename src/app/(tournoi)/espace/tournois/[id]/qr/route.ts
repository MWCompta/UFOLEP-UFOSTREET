import { appBaseUrl } from "@/lib/app-url";
import { qrSvg } from "@/lib/qr";
import { requireTournamentManager } from "@/lib/tournaments/access";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { tournament } = await requireTournamentManager(id);
  const base = appBaseUrl(process.env);
  if (!base) return new Response("APP_URL non configurée", { status: 503 });
  const svg = await qrSvg(`${base}/t/${tournament.slug}`);
  return new Response(svg, {
    headers: {
      "Content-Type": "image/svg+xml; charset=utf-8",
      "Content-Disposition": `attachment; filename="qr-${tournament.slug}.svg"`,
      "Cache-Control": "private, no-store",
    },
  });
}
