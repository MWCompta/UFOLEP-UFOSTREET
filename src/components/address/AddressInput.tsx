"use client";

import { useEffect, useId, useRef, useState } from "react";
import { banSearchUrl, parseBanResponse, type AddressSuggestion } from "@/domain/address/ban";
import { inputClass } from "@/components/ui/Field";

export type AddressValue = {
  streetNumber: string;
  street: string;
  postalCode: string;
  city: string;
  banId: string;
  /** Renseignés uniquement par le choix d'une suggestion ; effacés par toute saisie manuelle. */
  longitude: number | null;
  latitude: number | null;
  inseeCode: string;
};

export const NO_GEOLOCATION = { banId: "", longitude: null, latitude: null, inseeCode: "" } as const;

const DEBOUNCE_MS = 300;

/**
 * Saisie d'adresse avec suggestions de l'API Adresse (Géoplateforme), appelée
 * depuis le navigateur : seul le texte de recherche tapé est envoyé (jamais un nom).
 * La saisie libre reste toujours possible (réseau indisponible, adresse inconnue).
 */
export function AddressInput({
  value,
  onChange,
  label = "Adresse",
}: {
  value: AddressValue;
  onChange: (next: AddressValue) => void;
  label?: string;
}) {
  const uid = useId();
  const listId = `${uid}-list`;
  const [query, setQuery] = useState("");
  const [suggestions, setSuggestions] = useState<AddressSuggestion[]>([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [unavailable, setUnavailable] = useState(false);
  // Libellé choisi dans la liste : pas de nouvelle recherche tant que le texte n'a pas été modifié.
  const chosenLabel = useRef<string | null>(null);

  useEffect(() => {
    if (chosenLabel.current === query) return;
    const url = banSearchUrl(query);
    if (!url) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(url, {
          signal: controller.signal,
          credentials: "omit",
          referrerPolicy: "no-referrer",
        });
        if (!res.ok) throw new Error(String(res.status));
        const found = parseBanResponse(await res.json()).slice(0, 5);
        setUnavailable(false);
        setSuggestions(found);
        setActive(-1);
        setOpen(found.length > 0);
      } catch (e) {
        if ((e as { name?: string }).name === "AbortError") return;
        setSuggestions([]);
        setOpen(false);
        setUnavailable(true);
      }
    }, DEBOUNCE_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query]);

  function choose(s: AddressSuggestion) {
    chosenLabel.current = s.label;
    setQuery(s.label);
    setOpen(false);
    setActive(-1);
    onChange({
      streetNumber: s.streetNumber ?? "",
      street: s.street,
      postalCode: s.postalCode,
      city: s.city,
      banId: s.banId,
      longitude: s.longitude,
      latitude: s.latitude,
      inseeCode: s.inseeCode,
    });
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === "ArrowDown" && suggestions.length > 0) {
      e.preventDefault();
      setOpen(true);
      setActive((i) => (i + 1) % suggestions.length);
    } else if (e.key === "ArrowUp" && suggestions.length > 0) {
      e.preventDefault();
      setOpen(true);
      setActive((i) => (i <= 0 ? suggestions.length - 1 : i - 1));
    } else if (e.key === "Enter" && open && active >= 0) {
      e.preventDefault();
      choose(suggestions[active]);
    } else if (e.key === "Escape" && open) {
      e.preventDefault();
      setOpen(false);
    }
  }

  // Une modification manuelle invalide le lien avec l'adresse proposée.
  const edit = (patch: Partial<AddressValue>) => onChange({ ...value, ...patch, ...NO_GEOLOCATION });

  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="text-sm">{label}</legend>
      <div className="relative">
        <label className="flex flex-col gap-1 text-sm">
          <span>Rechercher l&apos;adresse (facultatif)</span>
          <input
            type="text"
            role="combobox"
            aria-expanded={open}
            aria-controls={listId}
            aria-autocomplete="list"
            aria-activedescendant={open && active >= 0 ? `${listId}-${active}` : undefined}
            autoComplete="off"
            maxLength={200}
            value={query}
            onChange={(e) => {
              chosenLabel.current = null;
              setQuery(e.target.value);
              if (!banSearchUrl(e.target.value)) setOpen(false);
            }}
            onKeyDown={onKeyDown}
            onBlur={() => setOpen(false)}
            className={inputClass}
          />
        </label>
        <ul
          id={listId}
          role="listbox"
          aria-label="Adresses proposées"
          hidden={!open}
          className="absolute z-10 mt-1 w-full rounded border border-muted bg-background text-sm shadow"
        >
          {suggestions.map((s, i) => (
            <li
              key={s.banId}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === active}
              onMouseDown={(e) => {
                e.preventDefault();
                choose(s);
              }}
              className={`cursor-pointer px-3 py-2 ${i === active ? "bg-primary text-on-primary" : ""}`}
            >
              {s.label}
            </li>
          ))}
        </ul>
      </div>
      <p role="status" className="text-xs text-muted">
        {unavailable
          ? "Les suggestions d'adresse sont indisponibles : saisissez l'adresse ci-dessous."
          : open
            ? `${suggestions.length} adresse${suggestions.length > 1 ? "s" : ""} proposée${suggestions.length > 1 ? "s" : ""}.`
            : ""}
      </p>
      <div className="grid grid-cols-3 gap-2">
        <label className="flex flex-col gap-1 text-sm">
          <span>N°</span>
          <input
            value={value.streetNumber}
            onChange={(e) => edit({ streetNumber: e.target.value })}
            maxLength={20}
            autoComplete="off"
            className={inputClass}
          />
        </label>
        <label className="col-span-2 flex flex-col gap-1 text-sm">
          <span>Voie</span>
          <input
            value={value.street}
            onChange={(e) => edit({ street: e.target.value })}
            required
            maxLength={200}
            autoComplete="off"
            className={inputClass}
          />
        </label>
      </div>
      <div className="grid grid-cols-3 gap-2">
        <label className="flex flex-col gap-1 text-sm">
          <span>Code postal</span>
          <input
            value={value.postalCode}
            onChange={(e) => edit({ postalCode: e.target.value })}
            required
            inputMode="numeric"
            pattern="[0-9]{5}"
            maxLength={5}
            title="5 chiffres"
            autoComplete="off"
            className={inputClass}
          />
        </label>
        <label className="col-span-2 flex flex-col gap-1 text-sm">
          <span>Ville</span>
          <input
            value={value.city}
            onChange={(e) => edit({ city: e.target.value })}
            required
            maxLength={100}
            autoComplete="off"
            className={inputClass}
          />
        </label>
      </div>
    </fieldset>
  );
}
