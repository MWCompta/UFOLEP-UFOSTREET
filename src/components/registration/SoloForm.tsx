"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { PrivacyLink } from "@/components/legal/PrivacyLink";
import { AddressInput, NO_GEOLOCATION, type AddressValue } from "@/components/address/AddressInput";
import { Button } from "@/components/ui/Button";
import { Field, Select, TextInput } from "@/components/ui/Field";
import { AFFILIATION_LABELS, AFFILIATIONS, isMinorOn, type Affiliation, type RegistrationRules } from "@/lib/registration/forms";
import { submitSoloRegistration, type SubmitResult } from "@/app/(tournoi)/t/[slug]/(pages)/inscription/actions";
import { eligibilityWarnings, type CategoryOption } from "@/components/registration/TeamForm";
import { NOTICE } from "@/components/ui/Notice";

type PersonState = AddressValue & {
  lastName: string;
  firstName: string;
  birthDate: string;
  gender: "" | "F" | "M" | "X";
  parentalConsent: boolean;
  imageConsent: boolean;
  affiliation: Affiliation;
  licenceNumber: string;
};

const RGPD_TEXT =
  "Ces informations servent à l'organisation du tournoi et aux statistiques de participation de l'UFOLEP. Elles sont visibles par l'organisateur·rice de votre comité UFOLEP et l'administrateur·rice de la plateforme, et ne sont jamais publiées.";

/** Formulaire d'inscription d'une personne seule : l'organisateur la placera dans une équipe. */
export function SoloForm({
  slug,
  startsOn,
  categories,
  rules,
}: {
  slug: string;
  startsOn: string;
  categories: CategoryOption[];
  rules: RegistrationRules;
}) {
  // Clé d'idempotence : une par chargement du formulaire (nouvel essai sans doublon).
  const [idempotencyKey] = useState(() => crypto.randomUUID());
  const [contactFax, setContactFax] = useState("");
  const [categoryId, setCategoryId] = useState(categories.length === 1 ? categories[0].id : "");
  const [person, setPerson] = useState<PersonState>({
    lastName: "",
    firstName: "",
    birthDate: "",
    gender: "",
    streetNumber: "",
    street: "",
    postalCode: "",
    city: "",
    ...NO_GEOLOCATION,
    parentalConsent: false,
    imageConsent: false,
    affiliation: "none",
    licenceNumber: "",
  });
  const [contact, setContact] = useState({ name: "", email: "", phone: "" });
  const [consentAttestation, setConsentAttestation] = useState(false);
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

  const minor = person.birthDate.length === 10 && isMinorOn(person.birthDate, startsOn);
  const warnings = eligibilityWarnings(person, categories.find((c) => c.id === categoryId));
  const patch = (p: Partial<PersonState>) => setPerson((cur) => ({ ...cur, ...p }));

  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    startTransition(async () => {
      try {
        const result = await submitSoloRegistration(slug, {
          idempotencyKey,
          contact_fax: contactFax,
          categoryId,
          player: {
            lastName: person.lastName,
            firstName: person.firstName,
            birthDate: person.birthDate,
            gender: person.gender,
            streetNumber: person.streetNumber,
            street: person.street,
            postalCode: person.postalCode,
            city: person.city,
            banId: person.banId,
            longitude: person.longitude,
            latitude: person.latitude,
            inseeCode: person.inseeCode,
            parentalConsent: person.parentalConsent,
            imageConsent: person.imageConsent,
            affiliation: person.affiliation,
            licenceNumber: person.licenceNumber,
          },
          // Majeur·e : la personne est son propre contact.
          contact: {
            name: minor ? contact.name : `${person.firstName} ${person.lastName}`.trim().slice(0, 100),
            email: contact.email,
            phone: contact.phone,
          },
          consentAttestation: minor ? consentAttestation : false,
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
      <section className="flex flex-col gap-3 border-2 border-primary bg-background p-4">
        <h2 ref={doneRef} tabIndex={-1} className="font-heading text-2xl">
          Inscription enregistrée
        </h2>
        <p role="status">
          Vous êtes inscrit·e comme joueur·se seul·e : l&apos;organisateur vous placera dans une équipe et vous contactera.
        </p>
        <p>
          Votre référence : <strong className="font-mono text-xl">{done.reference}</strong>
        </p>
        <p className="text-sm text-muted">Notez cette référence : elle permet à l&apos;organisateur de retrouver votre inscription.</p>
      </section>
    );
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-6">
      <section className="flex flex-col gap-3">
        <h2 className="font-heading text-xl">Catégorie</h2>
        <Field label="Catégorie">
          <Select value={categoryId} onChange={(e) => setCategoryId(e.target.value)} required>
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
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="font-heading text-xl">Vous</h2>
        <Field label="Nom">
          <TextInput value={person.lastName} onChange={(e) => patch({ lastName: e.target.value })} required maxLength={100} autoComplete="family-name" />
        </Field>
        <Field label="Prénom">
          <TextInput value={person.firstName} onChange={(e) => patch({ firstName: e.target.value })} required maxLength={100} autoComplete="given-name" />
        </Field>
        <Field label="Date de naissance">
          <TextInput type="date" value={person.birthDate} onChange={(e) => patch({ birthDate: e.target.value })} required min="1900-01-01" autoComplete="bday" />
        </Field>
        <Field label="Genre (facultatif)">
          <Select value={person.gender} onChange={(e) => patch({ gender: e.target.value as PersonState["gender"] })}>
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
        <AddressInput label="Adresse" value={person} onChange={(a) => patch(a)} />
        <Field label="Affiliation">
          <Select
            value={person.affiliation}
            onChange={(e) => patch({ affiliation: e.target.value as PersonState["affiliation"] })}
            required={rules.requireAffiliation}
          >
            {AFFILIATIONS.map((a) => (
              <option key={a} value={a}>
                {AFFILIATION_LABELS[a]}
              </option>
            ))}
          </Select>
        </Field>
        {person.affiliation === "licence" && (
          <Field label="Numéro de licence">
            <TextInput value={person.licenceNumber} onChange={(e) => patch({ licenceNumber: e.target.value })} required maxLength={50} autoComplete="off" />
          </Field>
        )}
        <label className="flex items-start gap-2 text-sm">
          <input
            type="checkbox"
            checked={person.imageConsent}
            onChange={(e) => patch({ imageConsent: e.target.checked })}
            required={rules.requireImageConsent}
            className="mt-1 size-5"
          />
          <span>Droit à l&apos;image{rules.requireImageConsent ? " (obligatoire)" : ""}</span>
        </label>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="font-heading text-xl">{minor ? "Responsable légal" : "Vos coordonnées"}</h2>
        {minor && (
          <Field label="Nom et prénom du responsable légal">
            <TextInput value={contact.name} onChange={(e) => setContact({ ...contact, name: e.target.value })} required maxLength={100} autoComplete="off" />
          </Field>
        )}
        <Field label="Adresse e-mail">
          <TextInput
            type="email"
            value={contact.email}
            onChange={(e) => setContact({ ...contact, email: e.target.value })}
            required
            maxLength={254}
            autoComplete="email"
          />
        </Field>
        <Field label={rules.requireReferentPhone ? "Téléphone" : "Téléphone (facultatif)"}>
          <TextInput
            type="tel"
            value={contact.phone}
            onChange={(e) => setContact({ ...contact, phone: e.target.value })}
            required={rules.requireReferentPhone}
            maxLength={30}
            autoComplete="tel"
          />
        </Field>
      </section>

      {minor && (
        <section className="flex flex-col gap-3">
          <p role="status" className="rounded border border-primary p-2 text-sm">
            Vous êtes mineur·e : l&apos;autorisation d&apos;un responsable légal est obligatoire.
          </p>
          <label className="flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              checked={person.parentalConsent}
              onChange={(e) => patch({ parentalConsent: e.target.checked })}
              required
              className="mt-1 size-5"
            />
            <span>Autorisation parentale (obligatoire : joueur·se mineur·e)</span>
          </label>
          <label className="flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              checked={consentAttestation}
              onChange={(e) => setConsentAttestation(e.target.checked)}
              required
              className="mt-1 size-5"
            />
            <span>J&apos;atteste détenir l&apos;autorisation écrite du responsable légal.</span>
          </label>
        </section>
      )}

      {/* Champ piège : invisible pour les humains, rempli par les robots. */}
      <div aria-hidden="true" className="absolute -left-[10000px] h-0 w-0 overflow-hidden">
        <label>
          Ne pas remplir
          <input type="text" name="contact_fax" tabIndex={-1} autoComplete="off" value={contactFax} onChange={(e) => setContactFax(e.target.value)} />
        </label>
      </div>

      {error && (
        <p ref={errorRef} tabIndex={-1} role="alert" className={NOTICE.alert}>
          {error}
        </p>
      )}
      <Button type="submit" disabled={pending} className="py-3 text-base">
        {pending ? "Envoi en cours..." : "Envoyer mon inscription"}
      </Button>
      <p className="text-xs text-muted">
        {RGPD_TEXT} Voir la page <PrivacyLink />.
      </p>
    </form>
  );
}
