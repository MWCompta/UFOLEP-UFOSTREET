import { useId } from "react";
import { buttonClass } from "@/components/ui/Button";
import { SectionTitle } from "@/components/ui/SectionTitle";
import versions from "@/content/documents/versions.json";
import { requireArchitect } from "@/lib/auth/session";

const dateFr = new Intl.DateTimeFormat("fr-FR", { timeZone: "UTC" });

function DocumentCard({
  title,
  format,
  audience,
  version,
  file,
}: {
  title: string;
  format: string;
  audience: string;
  version: string;
  file: string;
}) {
  const titleId = useId();
  return (
    <article aria-labelledby={titleId} className="panel flex min-w-0 flex-col gap-3 p-5">
      <SectionTitle id={titleId}>{title}</SectionTitle>
      <p className="text-sm">
        {format}, {audience}.
      </p>
      <p className="text-sm font-semibold">Version du {dateFr.format(new Date(version))}</p>
      <a href={`/documents/${file}`} download className={`${buttonClass()} mt-auto self-start`}>
        Télécharger
      </a>
    </article>
  );
}

/**
 * « Documents » (module 9, spec § 8) : les deux fichiers fabriqués à l'avance par `scripts/documents/`,
 * avec la date de version écrite par ces scripts. Leur adresse est publique : ils ne contiennent aucun secret.
 */
export default async function DocumentsPage() {
  await requireArchitect();
  return (
    <>
      <SectionTitle as="h1">Documents</SectionTitle>
      <div className="grid gap-6 lg:grid-cols-2">
        <DocumentCard
          title="Document technique"
          format="PDF"
          audience="pour les partenaires techniques et les développeur·ses"
          version={versions.technique}
          file="ufostreet-document-technique.pdf"
        />
        <div className="flex min-w-0 flex-col gap-3">
          <DocumentCard
            title="Présentation partenaires"
            format="PowerPoint"
            audience="pour les financeurs et partenaires"
            version={versions.presentation}
            file="ufostreet-presentation-partenaires.pptx"
          />
          <p className="text-sm">
            Pour un affichage fidèle, installez la{" "}
            <a href="/fonts/pdf/BebasNeue-Regular.ttf" download className="font-semibold underline">
              police Bebas Neue
            </a>
            .
          </p>
        </div>
      </div>
    </>
  );
}
