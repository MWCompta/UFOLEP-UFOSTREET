import type { Metadata } from "next";
import Link from "next/link";
import { LegalPage } from "@/components/legal/LegalPage";
import { MENTIONS_SECTIONS } from "@/content/legal/mentions";

export const metadata: Metadata = { title: "Mentions légales" };

export default function MentionsLegalesPage() {
  return (
    <LegalPage title="Mentions légales" sections={MENTIONS_SECTIONS}>
      <p>
        Voir aussi la page{" "}
        <Link href="/donnees-personnelles" className="font-semibold underline">
          Données personnelles
        </Link>
        .
      </p>
    </LegalPage>
  );
}
