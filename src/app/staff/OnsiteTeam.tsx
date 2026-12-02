"use client";

import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { TeamForm, type CategoryOption } from "@/components/registration/TeamForm";
import type { SubmitResult } from "@/app/t/[slug]/inscription/actions";
import type { RegistrationRules } from "@/lib/registration/forms";

/** Inscription sur place : chaque nouvelle équipe repart d'un formulaire neuf (nouvelle clé d'idempotence). */
export function OnsiteTeam({
  slug,
  startsOn,
  categories,
  rules,
  submitAction,
}: {
  slug: string;
  startsOn: string;
  categories: CategoryOption[];
  rules: RegistrationRules;
  submitAction: (input: unknown) => Promise<SubmitResult>;
}) {
  const [generation, setGeneration] = useState(0);
  return (
    <div className="flex flex-col gap-3">
      <TeamForm
        key={generation}
        slug={slug}
        startsOn={startsOn}
        categories={categories}
        rules={rules}
        submitAction={submitAction}
      />
      <Button type="button" variant="secondary" className="w-fit" onClick={() => setGeneration((g) => g + 1)}>
        Inscrire une autre équipe (formulaire vierge)
      </Button>
    </div>
  );
}
