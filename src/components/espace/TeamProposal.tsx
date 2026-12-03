"use client";

import { useState, useTransition } from "react";
import { createTeamsFromFreeAgents } from "@/app/espace/tournois/[id]/equipes/libres/actions";
import { Button } from "@/components/ui/Button";
import { Select, TextInput } from "@/components/ui/Field";
import { proposeTeams } from "@/domain/tournament/team-proposal";

type Agent = { id: string; categoryId: string; label: string };
type Group = { key: number; categoryId: string; name: string; members: string[] };

/** Premiers « Équipe libre N » libres (noms déjà pris ou déjà dans l'aperçu exclus). */
function freeNames(count: number, taken: Set<string>): string[] {
  const out: string[] = [];
  for (let n = 1; out.length < count; n += 1) {
    const name = `Équipe libre ${n}`;
    if (!taken.has(name.toLowerCase())) out.push(name);
  }
  return out;
}

/**
 * Aperçu modifiable de la composition : proposition automatique (pure, côté navigateur),
 * déplacement d'un·e joueur·se d'un groupe à l'autre, renommage, puis validation (la base
 * revérifie tout : disponibilité, catégories, noms).
 */
export function TeamProposal({
  tournamentId,
  categories,
  agents,
  minPlayers,
  maxPlayers,
  existingNames,
}: {
  tournamentId: string;
  categories: { id: string; label: string }[];
  agents: Agent[];
  minPlayers: number;
  maxPlayers: number;
  existingNames: string[];
}) {
  const [groups, setGroups] = useState<Group[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const byId = new Map(agents.map((a) => [a.id, a]));
  const taken = new Set(existingNames.map((n) => n.toLowerCase()));

  function propose() {
    const proposed = proposeTeams(agents.map((a) => ({ id: a.id, categoryId: a.categoryId })), minPlayers, maxPlayers);
    const names = freeNames(proposed.length, taken);
    setError(null);
    setGroups(proposed.map((g, i) => ({ key: i, categoryId: g.categoryId, name: names[i], members: g.members })));
  }

  function move(agentId: string, toKey: number) {
    setGroups((current) =>
      (current ?? [])
        .map((g) => {
          if (g.key === toKey) return { ...g, members: [...g.members.filter((m) => m !== agentId), agentId] };
          return { ...g, members: g.members.filter((m) => m !== agentId) };
        })
        // Un groupe vidé disparaît de l'aperçu.
        .filter((g) => g.members.length > 0),
    );
  }

  function rename(key: number, name: string) {
    setGroups((current) => (current ?? []).map((g) => (g.key === key ? { ...g, name } : g)));
  }

  const lowerNames = (groups ?? []).map((g) => g.name.trim().toLowerCase());
  const problems = (groups ?? []).flatMap((g, i) => {
    const out: string[] = [];
    const name = g.name.trim();
    if (name.length < 2) out.push(`Le nom du groupe ${i + 1} est trop court.`);
    else if (taken.has(name.toLowerCase()) || lowerNames.indexOf(name.toLowerCase()) !== i)
      out.push(`Le nom « ${name} » est déjà pris.`);
    if (g.members.length > maxPlayers) out.push(`« ${name} » dépasse ${maxPlayers} joueur·ses.`);
    return out;
  });

  function validate() {
    if (!groups) return;
    setError(null);
    startTransition(async () => {
      const result = await createTeamsFromFreeAgents(
        tournamentId,
        groups.map((g) => ({ categoryId: g.categoryId, name: g.name.trim(), members: g.members })),
      );
      // En cas de succès l'action redirige : seul l'échec revient ici.
      if (result && !result.ok) setError(result.error);
    });
  }

  return (
    <section aria-labelledby="proposal-title" className="flex flex-col gap-3 rounded border border-primary p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 id="proposal-title" className="font-heading text-lg">
          Composition des équipes
        </h3>
        <Button type="button" variant={groups ? "secondary" : "primary"} onClick={propose} disabled={pending}>
          {groups ? "Recalculer la proposition" : "Proposer des équipes"}
        </Button>
      </div>

      {groups && (
        <>
          <p className="text-sm text-muted">
            Déplacez une personne vers un autre groupe de sa catégorie ou renommez une équipe, puis validez. Rien n&apos;est
            créé avant la validation.
          </p>
          <ul className="flex flex-col gap-3">
            {groups.map((g) => {
              const category = categories.find((c) => c.id === g.categoryId);
              const sameCategory = groups.filter((o) => o.categoryId === g.categoryId);
              const tooSmall = g.members.length < minPlayers;
              return (
                <li key={g.key} className="flex flex-col gap-2 rounded border border-muted bg-surface p-3">
                  <div className="flex flex-wrap items-end justify-between gap-2">
                    <label className="flex flex-col gap-1 text-sm">
                      Nom de l&apos;équipe
                      <TextInput value={g.name} maxLength={60} onChange={(e) => rename(g.key, e.target.value)} />
                    </label>
                    <p className="text-sm text-muted">
                      {category?.label ?? "Catégorie"} · {g.members.length} joueur·se{g.members.length > 1 ? "s" : ""}
                    </p>
                  </div>
                  {tooSmall && (
                    <p className="w-fit rounded border border-text px-2 py-0.5 text-sm font-semibold">
                      <span aria-hidden="true">⚠ </span>
                      Moins de {minPlayers} joueur·ses (minimum du tournoi)
                    </p>
                  )}
                  <ul className="flex flex-col gap-1">
                    {g.members.map((m) => (
                      <li key={m} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                        <span>{byId.get(m)?.label ?? m}</span>
                        {sameCategory.length > 1 && (
                          <label className="flex items-center gap-1">
                            <span className="sr-only">Déplacer {byId.get(m)?.label}</span>
                            <Select value={g.key} onChange={(e) => move(m, Number(e.target.value))}>
                              {sameCategory.map((o) => (
                                <option key={o.key} value={o.key}>
                                  {o.name || "(sans nom)"}
                                </option>
                              ))}
                            </Select>
                          </label>
                        )}
                      </li>
                    ))}
                  </ul>
                </li>
              );
            })}
          </ul>

          {problems.length > 0 && (
            <ul role="alert" className="list-disc pl-5 text-sm">
              {problems.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
          )}
          {error && (
            <p role="alert" className="rounded border border-primary bg-surface p-3 text-sm">
              {error}
            </p>
          )}
          <div>
            <Button type="button" onClick={validate} disabled={pending || problems.length > 0}>
              {pending ? "Création en cours…" : "Valider la composition"}
            </Button>
          </div>
        </>
      )}
    </section>
  );
}
