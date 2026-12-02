"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { AddressInput, type AddressValue } from "@/components/address/AddressInput";
import { Button } from "@/components/ui/Button";
import { Field, Select, TextInput } from "@/components/ui/Field";
import {
  checkEligibility,
  ELIGIBILITY_MESSAGES,
  type CategoryRule,
  type GenderRule,
} from "@/domain/tournament/eligibility";
import { isMinorOn, type RegistrationRules } from "@/lib/registration/forms";
import { submitRegistration, type SubmitResult } from "@/app/t/[slug]/inscription/actions";

export type CategoryOption = {
  id: string;
  label: string;
  birthYearMin: number | null;
  birthYearMax: number | null;
  genderRule: GenderRule;
};

type PlayerState = AddressValue & {
  key: number;
  lastName: string;
  firstName: string;
  birthDate: string;
  gender: "" | "F" | "M" | "X";
  parentalConsent: boolean;
  imageConsent: boolean;
  affiliation: "none" | "ufopass" | "licence";
  licenceNumber: string;
};

const blankPlayer = (key: number): PlayerState => ({
  key,
  lastName: "",
  firstName: "",
  birthDate: "",
  gender: "",
  streetNumber: "",
  street: "",
  postalCode: "",
  city: "",
  banId: "",
  parentalConsent: false,
  imageConsent: false,
  affiliation: "none",
  licenceNumber: "",
});

const RGPD_TEXT =
  "Ces informations servent uniquement à l'organisation du tournoi. Elles sont visibles par l'organisateur de votre comité UFOLEP, jamais publiées, et supprimées 12 mois après le tournoi.";

const STATUS_TEXT: Record<string, string> = {
  pending: "En attente de validation par l'organisateur.",
  waitlisted: "Inscrite sur liste d'attente : l'organisateur vous contactera si une place se libère.",
  confirmed: "Inscription confirmée.",
  present: "Équipe déjà accueillie sur place.",
  rejected: "Cette inscription a été refusée par l'organisateur.",
  forfeit: "Cette équipe est déclarée forfait.",
};

function eligibilityWarnings(p: PlayerState, category: CategoryOption | undefined): string[] {
  if (!category || p.birthDate.length !== 10) return [];
  const rule: CategoryRule = {
    label: category.label,
    birthYearMin: category.birthYearMin ?? 0,
    birthYearMax: category.birthYearMax ?? 9999,
    genderRule: category.genderRule,
  };
  return checkEligibility({ birthDate: p.birthDate, gender: p.gender === "" ? null : p.gender }, rule, new Date()).map(
    (issue) => ELIGIBILITY_MESSAGES[issue],
  );
}

export function TeamForm({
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
  /**
   * Remplace l'envoi public (inscription manuelle par le chargé, session connectée) :
   * ni champ piège ni mention RGPD dans ce cas.
   */
  submitAction?: (input: unknown) => Promise<SubmitResult>;
}) {
  const nextKey = useRef(rules.minPlayers);
  // Clé d'idempotence : une par chargement du formulaire (nouvel essai sans doublon).
  const [idempotencyKey] = useState(() => crypto.randomUUID());
  const [contactFax, setContactFax] = useState("");
  const [team, setTeam] = useState({
    name: "",
    categoryId: categories.length === 1 ? categories[0].id : "",
    organization: "",
    priorityArea: "unknown",
    referentName: "",
    referentEmail: "",
    referentPhone: "",
    consentAttestation: false,
  });
  const [players, setPlayers] = useState<PlayerState[]>(() =>
    Array.from({ length: rules.minPlayers }, (_, i) => blankPlayer(i)),
  );
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<Extract<SubmitResult, { ok: true }> | null>(null);
  const [pending, startTransition] = useTransition();
  const errorRef = useRef<HTMLParagraphElement>(null);
  const doneRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (error) errorRef.current?.focus();
  }, [error]);
  useEffect(() => {
    if (done) doneRef.current?.focus();
  }, [done]);

  const category = categories.find((c) => c.id === team.categoryId);
  const setPlayer = (key: number, patch: Partial<PlayerState>) =>
    setPlayers((all) => all.map((p) => (p.key === key ? { ...p, ...patch } : p)));

  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    startTransition(async () => {
      try {
        const send = submitAction ?? ((input: unknown) => submitRegistration(slug, input));
        const result = await send({
          idempotencyKey,
          contact_fax: contactFax,
          team,
          players: players.map((p) => ({
            lastName: p.lastName,
            firstName: p.firstName,
            birthDate: p.birthDate,
            gender: p.gender,
            streetNumber: p.streetNumber,
            street: p.street,
            postalCode: p.postalCode,
            city: p.city,
            banId: p.banId,
            parentalConsent: p.parentalConsent,
            imageConsent: p.imageConsent,
            affiliation: p.affiliation,
            licenceNumber: p.licenceNumber,
          })),
        });
        if (result.ok) setDone(result);
        else setError(result.message);
      } catch {
        setError("Impossible d'envoyer l'inscription : vérifiez votre connexion et réessayez.");
      }
    });
  }

  if (done) {
    return (
      <section className="flex flex-col gap-3 rounded border border-primary bg-surface p-4">
        <h2 ref={doneRef} tabIndex={-1} className="font-heading text-2xl">
          Inscription enregistrée
        </h2>
        <p role="status">{STATUS_TEXT[done.status] ?? done.status}</p>
        <p>
          Votre référence : <strong className="font-mono text-xl">{done.reference}</strong>
        </p>
        <p className="text-sm text-muted">Notez cette référence : elle permet à l&apos;organisateur de retrouver votre équipe.</p>
      </section>
    );
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-6">
      <section className="flex flex-col gap-3">
        <h2 className="font-heading text-xl">Équipe</h2>
        <Field label="Nom de l'équipe">
          <TextInput
            value={team.name}
            onChange={(e) => setTeam({ ...team, name: e.target.value })}
            required
            minLength={2}
            maxLength={60}
          />
        </Field>
        <Field label="Catégorie">
          <Select
            value={team.categoryId}
            onChange={(e) => setTeam({ ...team, categoryId: e.target.value })}
            required
          >
            <option value="" disabled>
              Choisir une catégorie
            </option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Structure (facultatif)" hint="Association, centre social, club...">
          <TextInput
            value={team.organization}
            onChange={(e) => setTeam({ ...team, organization: e.target.value })}
            maxLength={120}
          />
        </Field>
        <Field label="Quartier prioritaire (QPV) ou zone rurale (ZRR)">
          <Select value={team.priorityArea} onChange={(e) => setTeam({ ...team, priorityArea: e.target.value })}>
            <option value="unknown">Je ne sais pas</option>
            <option value="qpv">Quartier prioritaire de la politique de la ville</option>
            <option value="zrr">Zone de revitalisation rurale</option>
            <option value="none">Aucun des deux</option>
          </Select>
        </Field>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="font-heading text-xl">Référent·e de l&apos;équipe</h2>
        <Field label="Nom et prénom">
          <TextInput
            value={team.referentName}
            onChange={(e) => setTeam({ ...team, referentName: e.target.value })}
            required
            maxLength={100}
            autoComplete="name"
          />
        </Field>
        <Field label="Adresse e-mail">
          <TextInput
            type="email"
            value={team.referentEmail}
            onChange={(e) => setTeam({ ...team, referentEmail: e.target.value })}
            required
            maxLength={254}
            autoComplete="email"
          />
        </Field>
        <Field label={rules.requireReferentPhone ? "Téléphone" : "Téléphone (facultatif)"}>
          <TextInput
            type="tel"
            value={team.referentPhone}
            onChange={(e) => setTeam({ ...team, referentPhone: e.target.value })}
            required={rules.requireReferentPhone}
            maxLength={30}
            autoComplete="tel"
          />
        </Field>
      </section>

      <section className="flex flex-col gap-4">
        <h2 className="font-heading text-xl">
          Joueur·ses ({players.length}, de {rules.minPlayers} à {rules.maxPlayers})
        </h2>
        {players.map((p, index) => {
          const warnings = eligibilityWarnings(p, category);
          const minor = p.birthDate.length === 10 && isMinorOn(p.birthDate, startsOn);
          return (
            <fieldset key={p.key} className="flex flex-col gap-3 rounded border border-muted bg-surface p-3">
              <legend className="px-1 font-semibold">Joueur·se {index + 1}</legend>
              <Field label="Nom">
                <TextInput
                  value={p.lastName}
                  onChange={(e) => setPlayer(p.key, { lastName: e.target.value })}
                  required
                  maxLength={100}
                  autoComplete="off"
                />
              </Field>
              <Field label="Prénom">
                <TextInput
                  value={p.firstName}
                  onChange={(e) => setPlayer(p.key, { firstName: e.target.value })}
                  required
                  maxLength={100}
                  autoComplete="off"
                />
              </Field>
              <Field label="Date de naissance">
                <TextInput
                  type="date"
                  value={p.birthDate}
                  onChange={(e) => setPlayer(p.key, { birthDate: e.target.value })}
                  required
                  min="1900-01-01"
                  autoComplete="off"
                />
              </Field>
              <Field label="Genre (facultatif)">
                <Select
                  value={p.gender}
                  onChange={(e) => setPlayer(p.key, { gender: e.target.value as PlayerState["gender"] })}
                >
                  <option value="">Non précisé</option>
                  <option value="F">Féminin</option>
                  <option value="M">Masculin</option>
                  <option value="X">Autre</option>
                </Select>
              </Field>
              {warnings.length > 0 && (
                <ul role="status" className="rounded border border-primary p-2 text-sm">
                  {warnings.map((w) => (
                    <li key={w}>
                      Attention : {w} L&apos;organisateur pourra tout de même examiner l&apos;inscription.
                    </li>
                  ))}
                </ul>
              )}
              <AddressInput
                label="Adresse"
                value={p}
                onChange={(a) => setPlayer(p.key, a)}
              />
              <Field label="Affiliation">
                <Select
                  value={p.affiliation}
                  onChange={(e) => setPlayer(p.key, { affiliation: e.target.value as PlayerState["affiliation"] })}
                  required={rules.requireAffiliation}
                >
                  <option value="none">Aucune</option>
                  <option value="ufopass">UFOPASS</option>
                  <option value="licence">Licence UFOLEP</option>
                </Select>
              </Field>
              {p.affiliation === "licence" && (
                <Field label="Numéro de licence">
                  <TextInput
                    value={p.licenceNumber}
                    onChange={(e) => setPlayer(p.key, { licenceNumber: e.target.value })}
                    required
                    maxLength={50}
                    autoComplete="off"
                  />
                </Field>
              )}
              <label className="flex items-start gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={p.parentalConsent}
                  onChange={(e) => setPlayer(p.key, { parentalConsent: e.target.checked })}
                  required={minor}
                  className="mt-1 size-5"
                />
                <span>
                  Autorisation parentale{minor ? " (obligatoire : joueur·se mineur·e)" : " (obligatoire pour les mineur·es)"}
                </span>
              </label>
              <label className="flex items-start gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={p.imageConsent}
                  onChange={(e) => setPlayer(p.key, { imageConsent: e.target.checked })}
                  required={rules.requireImageConsent}
                  className="mt-1 size-5"
                />
                <span>Droit à l&apos;image{rules.requireImageConsent ? " (obligatoire)" : ""}</span>
              </label>
              {players.length > rules.minPlayers && (
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => setPlayers((all) => all.filter((x) => x.key !== p.key))}
                >
                  Retirer le/la joueur·se {index + 1}
                </Button>
              )}
            </fieldset>
          );
        })}
        {players.length < rules.maxPlayers && (
          <Button
            type="button"
            variant="secondary"
            onClick={() => setPlayers((all) => [...all, blankPlayer(nextKey.current++)])}
          >
            Ajouter un·e joueur·se
          </Button>
        )}
      </section>

      <label className="flex items-start gap-2 text-sm">
        <input
          type="checkbox"
          checked={team.consentAttestation}
          onChange={(e) => setTeam({ ...team, consentAttestation: e.target.checked })}
          required
          className="mt-1 size-5"
        />
        <span>J&apos;atteste détenir l&apos;autorisation écrite du responsable légal de chaque joueur·se mineur·e.</span>
      </label>

      {/* Champ piège : invisible pour les humains, rempli par les robots. */}
      {!submitAction && (
        <div aria-hidden="true" className="absolute -left-[10000px] h-0 w-0 overflow-hidden">
          <label>
            Ne pas remplir
            <input
              type="text"
              name="contact_fax"
              tabIndex={-1}
              autoComplete="off"
              value={contactFax}
              onChange={(e) => setContactFax(e.target.value)}
            />
          </label>
        </div>
      )}

      {error && (
        <p ref={errorRef} tabIndex={-1} role="alert" className="rounded border border-primary bg-surface p-3 text-sm">
          {error}
        </p>
      )}
      <Button type="submit" disabled={pending} className="py-3 text-base">
        {pending ? "Envoi en cours..." : "Envoyer l'inscription"}
      </Button>
      {!submitAction && <p className="text-xs text-muted">{RGPD_TEXT}</p>}
    </form>
  );
}
