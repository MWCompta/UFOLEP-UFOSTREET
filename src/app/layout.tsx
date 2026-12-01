import type { Metadata } from "next";
import { ProgramTheme } from "@/components/theme/ProgramTheme";
import { PROVISIONAL_UFOSTREET_THEME } from "@/domain/theme/tokens";
import "@fontsource/inter/latin-400.css";
import "@fontsource/inter/latin-600.css";
import "@fontsource/inter/latin-700.css";
import "@fontsource/montserrat/latin-400.css";
import "@fontsource/montserrat/latin-600.css";
import "@fontsource/montserrat/latin-700.css";
import "@fontsource/poppins/latin-400.css";
import "@fontsource/poppins/latin-600.css";
import "@fontsource/poppins/latin-700.css";
import "@fontsource/roboto/latin-400.css";
import "@fontsource/roboto/latin-500.css";
import "@fontsource/roboto/latin-700.css";
import "@fontsource/oswald/latin-400.css";
import "@fontsource/oswald/latin-600.css";
import "@fontsource/oswald/latin-700.css";
import "@fontsource/bebas-neue/latin-400.css";
import "./globals.css";

export const metadata: Metadata = {
  title: "Plateforme de tournois UFOLEP",
  description: "Gestion de tournois UFOLEP",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  // Thème provisoire : il sera chargé depuis le dispositif en base dans une tâche suivante.
  return (
    <html lang="fr" className="h-full antialiased">
      <ProgramTheme theme={PROVISIONAL_UFOSTREET_THEME}>{children}</ProgramTheme>
    </html>
  );
}
