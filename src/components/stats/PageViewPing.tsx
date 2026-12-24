"use client";

import { useEffect, useRef } from "react";
import { createBrowserSupabase } from "@/lib/supabase/browser";

/**
 * Compteur de consultations (spec module 6b § 6.5) : +1 au compteur du jour du tournoi à chaque
 * ouverture d'une page publique, depuis le navigateur ; ni cookie ni identifiant. Erreurs ignorées
 * (la page n'en dépend pas). La référence évite un second appel quand React (mode strict, en
 * développement) rejoue l'effet sur la même instance.
 */
export function PageViewPing({ slug }: { slug: string }) {
  const sent = useRef<string | null>(null);
  useEffect(() => {
    if (sent.current === slug) return;
    sent.current = slug;
    try {
      createBrowserSupabase()
        .rpc("record_page_view", { p_slug: slug })
        .then(
          () => {},
          () => {},
        );
    } catch {
      // Client indisponible : la consultation n'est pas comptée.
    }
  }, [slug]);
  return null;
}
