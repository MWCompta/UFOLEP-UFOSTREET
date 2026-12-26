/**
 * Messages : encadrés d'erreur (bord rouge), de succès (jaune), d'information (bord noir), et erreur en
 * ligne sous un champ ou un bouton (`inline`, taille de texte au choix de l'appelant). Le texte des
 * erreurs reste de la couleur du texte : le rouge du thème n'atteint pas 4.5:1 sur le fond papier.
 */
export const NOTICE = {
  alert: "border-2 border-l-8 border-accent bg-background px-4 py-3 text-sm font-semibold text-text",
  ok: "border-2 border-primary bg-secondary px-4 py-3 text-sm font-semibold text-on-secondary",
  info: "border-2 border-l-8 border-primary border-l-secondary bg-background px-4 py-3 text-sm text-text",
  inline: "border-l-4 border-accent pl-2 font-semibold text-text",
} as const;
