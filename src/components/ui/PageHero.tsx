import type { ReactNode } from "react";

/** Haut de page noir texturé (mur), texte blanc, filet jaune en bas. */
export function PageHero({
  eyebrow,
  title,
  children,
  actions,
}: {
  eyebrow?: ReactNode;
  title: ReactNode;
  children?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <section className="bg-wall border-b-[6px] border-secondary text-on-primary">
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-3 px-4 pt-8 pb-7 sm:pt-10">
        {eyebrow != null && (
          <span className="tag-tilt self-start bg-secondary px-2.5 pt-1 pb-0.5 font-heading text-xl leading-none text-on-secondary">
            {eyebrow}
          </span>
        )}
        <h1 className="font-heading text-5xl leading-[0.9] font-normal break-words sm:text-7xl">{title}</h1>
        {children != null && <div className="max-w-3xl text-base text-on-primary/85">{children}</div>}
        {actions != null && <div className="mt-2 flex flex-wrap gap-3">{actions}</div>}
      </div>
    </section>
  );
}
