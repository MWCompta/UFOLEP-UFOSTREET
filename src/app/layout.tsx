import type { Metadata } from "next";
import { ProgramTheme } from "@/components/theme/ProgramTheme";
import { loadSiteTheme, programLogoUrl } from "@/lib/theme/program-theme";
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

// Le thème vient de la base : la page ne doit pas être figée à la construction.
export const dynamic = "force-dynamic";

export default async function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const theme = await loadSiteTheme();
  const logoUrl = programLogoUrl(theme.logoPath);
  return (
    <html lang="fr" className="h-full antialiased">
      <ProgramTheme theme={theme}>
        {logoUrl && (
          <header className="border-b border-muted bg-surface px-4 py-2">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={logoUrl} alt="Logo du dispositif" className="h-10 w-auto" />
          </header>
        )}
        {children}
      </ProgramTheme>
    </html>
  );
}
