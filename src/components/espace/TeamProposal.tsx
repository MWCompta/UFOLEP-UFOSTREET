"use client";

import { useState, useTransition } from "react";
import { createTeamsFromFreeAgents } from "@/app/espace/tournois/[id]/equipes/libres/actions";
import { Button } from "@/components/ui/Button";
import { Select, TextInput } from "@/components/ui/Field";
import { pickReferent, proposeTeams } from "@/domain/tournament/team-proposal";

type Agent = { id: string; categoryId: string; label: string; isMinor: boolean; contactName: string };
type Group = { key: number; categoryId: string; name: string; members: string[]; added?: boolean };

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
  // Vrai dès qu'une modification manuelle (déplacement, nom, groupe ajouté) serait perdue par un recalcul.
  const [edited, setEdited] = useState(false);
  const [nextKey, setNextKey] = useState(1000);
  const [pending, startTransition] = useTransition();
  const byId = new Map(agents.map((a) => [a.id, a]));
  const taken = new Set(existingNames.map((n) => n.toLowerCase()));

  const categoryRank = new Map(categories.map((c, i) => [c.id, i]));
  const agentRank = new Map(agents.map((a, i) => [a.id, i]));

  function propose() {
    if (groups && edited && !window.confirm("Recalculer la proposition efface vos modifications. Continuer ?")) return;
    // Catégories dans l'ordre configuré du tournoi (tri stable : l'ordre d'inscription est conservé dedans).
    const proposed = proposeTeams(agents.map((a) => ({ id: a.id, categoryId: a.categoryId })), minPlayers, maxPlayers).sort(
      (a, b) => (categoryRank.get(a.categoryId) ?? 0) - (categoryRank.get(b.categoryId) ?? 0),
    );
    const names = freeNames(proposed.length, taken);
    setError(null);
    setEdited(false);
    setGroups(proposed.map((g, i) => ({ key: i, categoryId: g.categoryId, name: names[i], members: g.members })));
  }

  function move(agentId: string, toKey: number) {
    setEdited(true);
    setGroups((current) =>
      (current ?? [])
        .map((g) => {
          if (g.key === toKey) return { ...g, members: [...g.members.filter((m) => m !== agentId), agentId] };
          return { ...g, members: g.members.filter((m) => m !== agentId) };
        })
        // Un groupe vidé disparaît de l'aperçu, sauf s'il a été ajouté à la main.
        .filter((g) => g.members.length > 0 || g.added),
    );
  }

  function rename(key: number, name: string) {
    setEdited(true);
    setGroups((current) => (current ?? []).map((g) => (g.key === key ? { ...g, name } : g)));
  }

  /** Ajoute un groupe vide dans une catégorie, pour y déplacer des personnes. */
  function addGroup(categoryId: string) {
    setEdited(true);
    setGroups((current) => {
      const all = current ?? [];
      const names = freeNames(1, new Set([...taken, ...all.map((g) => g.name.trim().toLowerCase())]));
      const group: Group = { key: nextKey, categoryId, name: names[0], members: [], added: true };
      // Après le dernier groupe de la même catégorie, sinon selon l'ordre des catégories.
      let at = all.length;
      for (let i = all.length - 1; i >= 0; i -= 1) {
        if ((categoryRank.get(all[i].categoryId) ?? 0) <= (categoryRank.get(categoryId) ?? 0)) {
          at = i + 1;
          break;
        }
        at = i;
      }
      return [...all.slice(0, at), group, ...all.slice(at)];
    });
    setNextKey((k) => k + 1);
  }

  /** Référent·e de l'équipe créée (même règle que la base) : adulte d'abord, sinon premier inscrit. */
  function referentLine(members: string[]): string | null {
    const ordered = members
      .map((id) => byId.get(id))
      .filter((a): a is Agent => a !== undefined)
      .sort((a, b) => (agentRank.get(a.id) ?? 0) - (agentRank.get(b.id) ?? 0));
    const ref = pickReferent(ordered);
    if (!ref) return null;
    return ref.isMinor ? `${ref.contactName}, responsable légal de ${ref.label}` : ref.contactName;
  }

  const lowerNames = (groups ?? []).map((g) => g.name.trim().toLowerCase());
  const problems = (groups ?? []).flatMap((g, i) => {
    const out: string[] = [];
    if (g.members.length === 0) return out;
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
        // Les groupes ajoutés mais restés vides ne créent aucune équipe.
        groups.filter((g) => g.members.length > 0).map((g) => ({ categoryId: g.categoryId, name: g.name.trim(), members: g.members })),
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
            Déplacez une personne vers un autre groupe de sa catégorie, ajoutez une équipe vide ou renommez une équipe, puis validez. Rien n&apos;est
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
                  {g.members.length > 0 && (
                    <p className="text-sm">
                      Référent·e de l&apos;équipe : <span className="font-semibold">{referentLine(g.members)}</span>
                    </p>
                  )}
                  {tooSmall && g.members.length > 0 && (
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

          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm">Ajouter une équipe vide :</span>
            {categories
              .filter((c) => agents.some((a) => a.categoryId === c.id))
              .map((c) => (
                <Button key={c.id} type="button" variant="secondary" className="px-2 py-1" onClick={() => addGroup(c.id)}>
                  {c.label}
                  <span className="sr-only"> : ajouter une équipe vide</span>
                </Button>
              ))}
          </div>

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
            <Button
              type="button"
              onClick={validate}
              disabled={pending || problems.length > 0 || !groups.some((g) => g.members.length > 0)}
            >
              {pending ? "Création en cours…" : "Valider la composition"}
            </Button>
          </div>
        </>
      )}
    </section>
  );
}
