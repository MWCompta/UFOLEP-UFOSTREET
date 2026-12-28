import type { Metadata } from "next";
import { LegalPage } from "@/components/legal/LegalPage";
import { DONNEES_SECTIONS } from "@/content/legal/donnees";

export const metadata: Metadata = { title: "Données personnelles" };

export default function DonneesPersonnellesPage() {
  return <LegalPage title="Données personnelles" sections={DONNEES_SECTIONS} />;
}
