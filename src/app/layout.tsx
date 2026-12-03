import type { Metadata } from "next";
import { ProgramTheme } from "@/components/theme/ProgramTheme";
import { SiteFooter } from "@/components/theme/SiteFooter";
import { SiteHeader } from "@/components/theme/SiteHeader";
import { isSignedIn } from "@/lib/auth/session";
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
  title: "UFO Street League · Tournois UFOLEP",
  description: "Tournois de foot de rue et défis cultures urbaines UFO Street League (UFOLEP).",
};

// Le thème vient de la base : la page ne doit pas être figée à la construction.
export const dynamic = "force-dynamic";

export default async function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const [theme, signedIn] = await Promise.all([loadSiteTheme(), isSignedIn()]);
  const logoUrl = programLogoUrl(theme.logoPath);
  return (
    <html lang="fr" className="antialiased">
      <ProgramTheme theme={theme}>
        <SiteHeader logoUrl={logoUrl} signedIn={signedIn} />
        <div className="flex flex-1 flex-col">{children}</div>
        <SiteFooter />
      </ProgramTheme>
    </html>
  );
}
