"use client";

import Link from "next/link";
import { SectionTitle } from "@/components/ui/SectionTitle";
import { loadDocumentsData, type DocumentsData } from "@/app/(tournoi)/espace/tournois/[id]/planning/actions";
import { PdfButton } from "@/components/pdf/PdfButton";
import type { PlayGroup } from "@/domain/schedule/groups";
import { buildSnapshot } from "@/domain/schedule/snapshot";
import type { ScheduleDraft, TeamRef, WorkshopRef } from "@/domain/schedule/types";
import { pdfFileName, publicTeamPath, publicWorkshopPath, type Snapshot } from "@/lib/pdf/common";
import { publishedScheduleSchema } from "@/lib/schedule/published";
import { workshopsWithSheet } from "@/lib/schedule/views";

type Props = {
  tournament: { id: string; name: string; slug: string; startsOn: string; endsOn: string };
  draft: ScheduleDraft;
  teams: TeamRef[];
  workshops: WorkshopRef[];
  categories: { id: string; label: string }[];
  groups: PlayGroup[];
  /** Numéro de la version en ligne ; null si rien n'est publié. */
  publishedVersion: number | null;
};

type Source = { snapshot: Snapshot; version: number | null; publishedAt: string | null; data: DocumentsData };

/** Échec de préparation (session expirée, lecture refusée) : le bouton affiche son message générique. */
async function documentsData(tournamentId: string, withPublished: boolean): Promise<DocumentsData> {
  const r = await loadDocumentsData(tournamentId, withPublished);
  if (!r.ok) throw new Error(r.message);
  return r;
}

async function qrFor(urls: Record<string | number, string>): Promise<Record<string, string>> {
  const { qrSvg } = await import("@/lib/qr");
  const entries = await Promise.all(Object.entries(urls).map(async ([k, url]) => [k, await qrSvg(url)] as const));
  return Object.fromEntries(entries);
}

/**
 * Section « Documents » de l'onglet Planning : feuilles d'équipe et fiches
 * d'atelier (avec éducateur·rices et barème) de la version publiée et du
 * brouillon courant (pied « BROUILLON »). Tout est construit dans le navigateur.
 */
export function PlanningDocuments(props: Props) {
  const { tournament } = props;

  async function source(kind: "published" | "draft"): Promise<Source> {
    const data = await documentsData(tournament.id, kind === "published");
    if (kind === "published") {
      const parsed = publishedScheduleSchema.safeParse(data.published);
      if (!parsed.success) throw new Error("Version publiée illisible ou dépubliée.");
      return {
        snapshot: parsed.data.snapshot,
        version: parsed.data.version,
        publishedAt: parsed.data.publishedAt,
        data,
      };
    }
    const snapshot = buildSnapshot(props.draft, {
      tournament: {
        id: tournament.id,
        name: tournament.name,
        slug: tournament.slug,
        startsOn: tournament.startsOn,
        endsOn: tournament.endsOn,
      },
      teams: props.teams,
      workshops: props.workshops,
      categories: props.categories,
      groups: props.groups,
      generatedAt: new Date().toISOString(),
    });
    return { snapshot, version: null, publishedAt: null, data };
  }

  const header = (d: DocumentsData) => ({
    name: tournament.name,
    location: d.location,
    dates: d.dates,
    structureLogoUrl: d.structureLogoUrl,
  });

  async function teamSheets(kind: "published" | "draft") {
    const [{ teamSheetsDoc }, src] = await Promise.all([import("@/lib/pdf/team-sheets"), source(kind)]);
    const teamNumbers = src.snapshot.teams
      .map((t) => t.number)
      .filter((n): n is number => n !== null)
      .sort((a, b) => a - b);
    const base = src.data.appUrl;
    const urls: Record<number, string> = base
      ? Object.fromEntries(teamNumbers.map((n) => [n, `${base}${publicTeamPath(tournament.slug, n)}`]))
      : {};
    return teamSheetsDoc({
      snapshot: src.snapshot,
      version: src.version,
      publishedAt: src.publishedAt,
      tournament: header(src.data),
      teamNumbers,
      urls,
      qr: await qrFor(urls),
    });
  }

  async function workshopSheets(kind: "published" | "draft") {
    const [{ workshopSheetsDoc }, src] = await Promise.all([import("@/lib/pdf/workshop-sheets"), source(kind)]);
    // Ateliers sans rencontre ni rupture accueillie : pas de fiche.
    const workshopIds = workshopsWithSheet(src.snapshot).map((w) => w.id);
    const base = src.data.appUrl;
    const urls: Record<string, string> = base
      ? Object.fromEntries(workshopIds.map((id) => [id, `${base}${publicWorkshopPath(tournament.slug, id)}`]))
      : {};
    return workshopSheetsDoc({
      snapshot: src.snapshot,
      version: src.version,
      publishedAt: src.publishedAt,
      tournament: header(src.data),
      workshopIds,
      urls,
      qr: await qrFor(urls),
      educators: src.data.educators,
      ruleSummary: src.data.ruleSummary,
    });
  }

  async function globalGrid(kind: "published" | "draft", perCategory: boolean) {
    const [{ globalGridDoc }, src] = await Promise.all([import("@/lib/pdf/global-grid"), source(kind)]);
    return globalGridDoc({
      snapshot: src.snapshot,
      version: src.version,
      publishedAt: src.publishedAt,
      tournament: header(src.data),
      categoryId: null,
      perCategory,
    });
  }

  const versions: { kind: "published" | "draft"; title: string; suffix: string; hint: string }[] = [
    ...(props.publishedVersion !== null
      ? [
          {
            kind: "published" as const,
            title: `Version publiée (${props.publishedVersion})`,
            suffix: `version ${props.publishedVersion}`,
            hint: "Ce que voient le public et le staff.",
          },
        ]
      : []),
    {
      kind: "draft",
      title: "Brouillon en cours",
      suffix: "BROUILLON",
      hint: "Le planning affiché sur cette page, même non enregistré ; pied de page « BROUILLON ».",
    },
  ];

  return (
    <section aria-labelledby="documents-titre" className="panel flex flex-col gap-4 p-5">
      <SectionTitle id="documents-titre">Documents</SectionTitle>
      <p className="text-sm">
        PDF à imprimer, préparés dans votre navigateur. Les fiches d&apos;atelier portent les prénoms des
        éducateur·rices : ne les diffusez pas en ligne.
      </p>
      {props.publishedVersion !== null && (
        <p className="text-sm">
          <Link href={`/espace/tournois/${tournament.id}/planning/qr`} className="font-semibold underline">
            Planche de QR à imprimer
          </Link>{" "}
          (une vignette par équipe et par atelier, version publiée).
        </p>
      )}
      {versions.map((v) => (
        <div key={v.kind} className="flex flex-col gap-2 border-t-2 border-primary/15 pt-3">
          <h3 className="font-heading text-2xl leading-none tracking-wide">{v.title}</h3>
          <p className="text-xs text-muted">{v.hint}</p>
          <div className="flex flex-wrap gap-3">
            <PdfButton
              variant="neutral"
              label={`Toutes les feuilles d'équipe (${v.suffix})`}
              fileName={pdfFileName("feuilles-equipes", tournament.name, v.suffix)}
              build={() => teamSheets(v.kind)}
            />
            <PdfButton
              variant="neutral"
              label={`Toutes les fiches d'atelier (${v.suffix})`}
              fileName={pdfFileName("fiches-ateliers", tournament.name, v.suffix)}
              build={() => workshopSheets(v.kind)}
            />
            <PdfButton
              variant="neutral"
              label={`Planning global (toutes catégories) (${v.suffix})`}
              fileName={pdfFileName("planning-global", tournament.name, v.suffix)}
              build={() => globalGrid(v.kind, false)}
            />
            <PdfButton
              variant="neutral"
              label={`Planning global par catégorie (${v.suffix})`}
              fileName={pdfFileName("planning-global-categories", tournament.name, v.suffix)}
              build={() => globalGrid(v.kind, true)}
            />
          </div>
        </div>
      ))}
    </section>
  );
}
