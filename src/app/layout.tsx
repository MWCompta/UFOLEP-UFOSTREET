import type { Metadata } from "next";
import { ProgramTheme } from "@/components/theme/ProgramTheme";
import { PROVISIONAL_UFOSTREET_THEME } from "@/domain/theme/tokens";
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
      <body className="min-h-full flex flex-col">
        <ProgramTheme theme={PROVISIONAL_UFOSTREET_THEME}>{children}</ProgramTheme>
      </body>
    </html>
  );
}
