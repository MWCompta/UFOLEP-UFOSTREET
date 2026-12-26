"use client";

import Link from "next/link";
import { useEffect } from "react";
import { BRAND } from "@/lib/brand/assets";
import { Button, buttonClass } from "./Button";
import { EmptyState } from "./EmptyState";
import { PageHero } from "./PageHero";

/**
 * Contenu des pages d'erreur (`error.tsx`) : haut noir « Un problème est survenu », bouton « Réessayer »
 * (relance le rendu du segment) et retour à l'accueil. `standalone` : hors de l'habillage commun
 * (erreur au-dessus des mises en page des groupes), le logo UFOSTREET League remplace l'en-tête.
 */
export function ErrorScreen({
  error,
  retry,
  standalone = false,
}: {
  error: unknown;
  retry: () => void;
  standalone?: boolean;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <main className="flex flex-1 flex-col">
      {standalone && (
        <div className="bg-wall border-t-4 border-secondary px-4 py-3">
          <Link href="/" aria-label="UFOSTREET League, accueil" className="inline-block">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={BRAND.league.white} alt="" className="h-8 w-auto md:h-10" />
          </Link>
        </div>
      )}
      <PageHero eyebrow="Erreur" title="Un problème est survenu" />
      <div className="mx-auto w-full max-w-xl px-4 pt-8 pb-14">
        <EmptyState
          title="La page n'a pas pu s'afficher"
          text="Réessayez dans un instant. Si le problème continue, revenez à l'accueil."
          action={
            <div className="flex flex-wrap gap-3">
              <Button type="button" onClick={() => retry()}>
                Réessayer
              </Button>
              <Link href="/" className={buttonClass("neutral")}>
                Retour à l&apos;accueil
              </Link>
            </div>
          }
        />
      </div>
    </main>
  );
}
