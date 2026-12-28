"use client";

import { useEffect, useId, useState } from "react";
import { Field, TextInput } from "@/components/ui/Field";
import { NOTICE } from "@/components/ui/Notice";
import type { HelpSection } from "@/content/aide/sections";
import { filterHelp } from "@/lib/aide/filter";

/** Guillemets français solidaires de leur contenu (espace insécable) : jamais seuls en bout de ligne. */
const nbsp = (text: string) => text.replace(/« /g, "«\u00a0").replace(/ »/g, "\u00a0»");

/**
 * Page Aide (spec module 9 § 7) : recherche, sommaire cliquable et sections. Chaque section a pour
 * ancre `#<id>` (lien « Aide » de la barre d'onglets du tournoi) ; la section visée par l'ancre prend
 * le bloc jaune de l'onglet actif (`aria-current="location"`). Une recherche déplie les questions trouvées.
 */
export function HelpBrowser({ sections }: { sections: HelpSection[] }) {
  const [query, setQuery] = useState("");
  const shown = filterHelp(sections, query);
  const searching = query.trim() !== "";
  const summaryId = useId();
  // Section visée par l'ancre : suivie ici, car `:target` ne change pas lors d'une navigation du site
  // (lien « Aide » de la barre d'onglets).
  const [activeId, setActiveId] = useState("");
  useEffect(() => {
    const read = () => setActiveId(decodeURIComponent(window.location.hash.slice(1)));
    read();
    window.addEventListener("hashchange", read);
    return () => window.removeEventListener("hashchange", read);
  }, []);

  return (
    <div className="flex min-w-0 flex-col gap-8">
      <div className="flex flex-col gap-4">
        <div role="search" className="max-w-xl">
          <Field label="Rechercher dans l'aide">
            <TextInput type="search" value={query} onChange={(e) => setQuery(e.target.value)} autoComplete="off" />
          </Field>
        </div>
        <p role="status" className={searching && shown.length === 0 ? NOTICE.info : "sr-only"}>
          {searching
            ? shown.length === 0
              ? "Aucune question ne correspond."
              : `${shown.length} section${shown.length > 1 ? "s" : ""} trouvée${shown.length > 1 ? "s" : ""}.`
            : ""}
        </p>
      </div>

      {shown.length > 0 && (
        <nav aria-labelledby={summaryId} className="panel flex flex-col gap-3 p-5">
          <h2 id={summaryId} className="font-heading text-3xl leading-none font-normal">
            Sommaire
          </h2>
          <ul className="flex flex-wrap gap-2">
            {shown.map((s) => (
              <li key={s.id}>
                <a
                  href={`#${s.id}`}
                  className="flex min-h-11 items-center border-2 border-primary bg-background px-3 pt-1.5 pb-1 font-heading text-lg leading-none tracking-wide hover:bg-secondary/40 focus-visible:outline-4 focus-visible:outline-offset-2 focus-visible:outline-accent"
                >
                  {s.title}
                </a>
              </li>
            ))}
          </ul>
        </nav>
      )}

      {shown.map((s) => (
        <section
          key={s.id}
          id={s.id}
          aria-labelledby={`${s.id}-titre`}
          aria-current={s.id === activeId ? "location" : undefined}
          className="panel flex min-w-0 scroll-mt-4 flex-col"
        >
          {/* Bande noire et titre Bebas, comme la barre d'onglets ; bloc jaune pour la section visée. */}
          <h2
            id={`${s.id}-titre`}
            className={`px-5 pt-3 pb-2 font-heading text-3xl leading-none font-normal tracking-wide break-words sm:text-4xl ${
              s.id === activeId ? "bg-secondary text-on-secondary" : "bg-primary text-on-primary"
            }`}
          >
            {s.title}
          </h2>
          <div className="flex min-w-0 flex-col gap-4 p-5">
            <p className="text-base">
              <span className="font-bold">À savoir : </span>
              {nbsp(s.intro)}
            </p>
            {s.blockers.length > 0 && (
              <div className={NOTICE.alert}>
                <h3 className="font-heading text-xl leading-none font-normal tracking-wide">Points bloquants</h3>
                <ul className="mt-2 flex list-disc flex-col gap-1.5 pl-5 font-normal break-words">
                  {s.blockers.map((b) => (
                    <li key={b}>{nbsp(b)}</li>
                  ))}
                </ul>
              </div>
            )}
            {s.checklist && (
              <div className="flex flex-col gap-3 border-2 border-primary p-4">
                <h3 className="font-heading text-2xl leading-none font-normal tracking-wide">{s.checklist.title}</h3>
                <div className="grid gap-4 md:grid-cols-2">
                  {s.checklist.steps.map((step) => (
                    <div key={step.title} className="flex min-w-0 flex-col gap-1.5">
                      <h4 className="font-bold">{step.title}</h4>
                      <ul className="flex list-disc flex-col gap-1.5 pl-5 text-sm break-words">
                        {step.items.map((item) => (
                          <li key={item}>{nbsp(item)}</li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>
              </div>
            )}
            <div className="flex flex-col border-t-2 border-primary/15">
              {s.faq.map((f) => (
                <details
                  key={`${f.q}-${searching}`}
                  open={searching || undefined}
                  className="group/q border-b-2 border-primary/15"
                >
                  <summary className="flex min-h-11 cursor-pointer items-center gap-3 py-2 font-semibold break-words focus-visible:outline-4 focus-visible:outline-offset-2 focus-visible:outline-accent">
                    <span
                      aria-hidden="true"
                      className="inline-block w-4 shrink-0 font-heading text-2xl leading-none group-open/q:rotate-45 motion-safe:transition-transform"
                    >
                      +
                    </span>
                    {nbsp(f.q)}
                  </summary>
                  <p className="pb-3 pl-7 text-sm break-words">{nbsp(f.a)}</p>
                </details>
              ))}
            </div>
          </div>
        </section>
      ))}
    </div>
  );
}
