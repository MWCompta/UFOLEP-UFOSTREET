import type { ReactNode } from "react";
import { SiteChrome } from "@/components/theme/SiteChrome";
import { isSignedIn } from "@/lib/auth/session";

/** Pages générales : habillage commun, sans logo de structure. */
export default async function SiteLayout({ children }: { children: ReactNode }) {
  return <SiteChrome signedIn={await isSignedIn()}>{children}</SiteChrome>;
}
