import type { ReactNode } from "react";

const SIZES = {
  h1: "text-5xl sm:text-6xl",
  h2: "text-3xl sm:text-4xl",
} as const;

/** Titre Bebas ; `brush` : mot clé posé sur le coup de pinceau jaune, après le texte. */
export function SectionTitle({
  children,
  as: Tag = "h2",
  brush,
  className = "",
  id,
}: {
  children: ReactNode;
  as?: "h1" | "h2";
  brush?: ReactNode;
  className?: string;
  id?: string;
}) {
  return (
    <Tag id={id} className={`font-heading leading-[0.95] font-normal ${SIZES[Tag]} ${className}`}>
      {children}
      {brush != null && (
        <>
          {" "}
          <span className="brush">{brush}</span>
        </>
      )}
    </Tag>
  );
}
