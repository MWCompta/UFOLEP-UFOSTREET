import type { ReactNode } from "react";
import { Card } from "@/components/ui/Card";
import { PageHero } from "@/components/ui/PageHero";
import { LEGAL_CONTACT, type LegalSection } from "@/content/legal/mentions";

/** Page de texte légal : titre, une carte de rubriques, puis le contact et un complément éventuel. */
export function LegalPage({ title, sections, children }: { title: string; sections: LegalSection[]; children?: ReactNode }) {
  return (
    <main className="flex flex-1 flex-col">
      <PageHero title={title} />
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-5 px-4 pt-8 pb-14">
        <Card className="flex flex-col gap-6">
          {sections.map((s) => (
            <section key={s.title} className="flex flex-col gap-2">
              <h2 className="font-heading text-3xl leading-none font-normal">{s.title}</h2>
              {s.paragraphs?.map((p) => <p key={p}>{p}</p>)}
              {s.items && (
                <ul className="flex list-disc flex-col gap-1 pl-5">
                  {s.items.map((i) => (
                    <li key={i}>{i}</li>
                  ))}
                </ul>
              )}
            </section>
          ))}
          <p className="break-words">
            Contact :{" "}
            <a href={`mailto:${LEGAL_CONTACT}`} className="font-semibold underline">
              {LEGAL_CONTACT}
            </a>
          </p>
          {children}
        </Card>
      </div>
    </main>
  );
}
