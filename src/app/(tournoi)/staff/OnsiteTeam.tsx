"use client";

import Link from "next/link";
import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { TeamForm, type CategoryOption } from "@/components/registration/TeamForm";
import type { SubmitResult } from "@/app/(tournoi)/t/[slug]/(pages)/inscription/actions";
import type { RegistrationRules } from "@/lib/registration/forms";

/**
 * Inscription sur place : chaque nouvelle équipe repart d'un formulaire neuf
 * (nouvelle clé d'idempotence). Après une inscription réussie, rappel de
 * recalculer le planning.
 */
export function OnsiteTeam({
  slug,
  startsOn,
  categories,
  rules,
  submitAction,
  planningHref,
}: {
  slug: string;
  startsOn: string;
  categories: CategoryOption[];
  rules: RegistrationRules;
  submitAction: (input: unknown) => Promise<SubmitResult>;
  /** Page Planning, pour un chargé du tournoi seulement. */
  planningHref?: string;
}) {
  const [generation, setGeneration] = useState(0);
  const [added, setAdded] = useState(false);
  const submit = async (input: unknown) => {
    const result = await submitAction(input);
    if (result.ok) setAdded(true);
    return result;
  };
  return (
    <div className="flex flex-col gap-3">
      <TeamForm
        key={generation}
        slug={slug}
        startsOn={startsOn}
        categories={categories}
        rules={rules}
        submitAction={submit}
      />
      {added && <PlanningReminder planningHref={planningHref} />}
      <Button type="button" variant="neutral" className="w-fit" onClick={() => setGeneration((g) => g + 1)}>
        Inscrire une autre équipe (formulaire vierge)
      </Button>
    </div>
  );
}

/** Rappel après une inscription sur place ou un forfait : la suite du planning doit être recalculée. */
export function PlanningReminder({ planningHref }: { planningHref?: string }) {
  return (
    <div role="status" className="flex min-w-0 flex-col gap-2 border-2 border-l-8 border-primary border-l-accent bg-secondary p-3 text-sm text-on-secondary">
      <p className="font-semibold break-words">Le planning doit être recalculé : prévenez le ou la chargé·e du tournoi</p>
      {planningHref && (
        <Link href={planningHref} className="self-start font-semibold underline">
          Ouvrir la page Planning
        </Link>
      )}
    </div>
  );
}
