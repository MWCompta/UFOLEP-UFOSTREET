import type { ComponentPropsWithRef } from "react";

const VARIANTS = {
  primary: "bg-secondary text-on-secondary sticker",
  secondary: "bg-primary text-on-primary sticker-accent",
  neutral: "bg-background text-text",
  danger: "bg-accent text-white sticker",
} as const;

const SIZES = {
  md: "min-h-11 px-5 pt-2.5 pb-1.5 text-xl",
  lg: "min-h-14 px-7 pt-3 pb-2 text-2xl",
} as const;

export type ButtonVariant = keyof typeof VARIANTS;
export type ButtonSize = keyof typeof SIZES;

/**
 * Classes d'un bouton « urbain » (libellé Bebas, bord noir, ombre décalée) ; aussi pour styliser un `<Link>`.
 * Focus : contour rouge décalé, visible sur fond clair comme sur fond noir. Au survol le bouton s'enfonce un peu, au clic complètement (coupé si l'appareil réduit les animations).
 */
export function buttonClass(variant: ButtonVariant = "primary", size: ButtonSize = "md"): string {
  return [
    "inline-flex items-center justify-center gap-2 border-2 border-primary font-heading leading-none tracking-wide",
    "transition-transform duration-100 hover:translate-x-px hover:translate-y-px",
    "active:translate-x-1 active:translate-y-1 active:[box-shadow:none]",
    "motion-reduce:transition-none motion-reduce:hover:translate-none motion-reduce:active:translate-none",
    "focus-visible:outline-4 focus-visible:outline-offset-4 focus-visible:outline-accent",
    "disabled:cursor-not-allowed disabled:opacity-50 disabled:translate-none disabled:hover:translate-none",
    VARIANTS[variant],
    SIZES[size],
  ].join(" ");
}

type Props = ComponentPropsWithRef<"button"> & { variant?: ButtonVariant; size?: ButtonSize };

export function Button({ variant = "primary", size = "md", className = "", type = "submit", ...rest }: Props) {
  return <button type={type} className={`${buttonClass(variant, size)} ${className}`} {...rest} />;
}
