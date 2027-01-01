/** Message unique de confirmation des modifications non enregistrées. */
export const UNSAVED_MSG = 'Quitter sans enregistrer ? Les modifications seront perdues.';

export type NavDecision = 'same-page' | 'blocked' | 'leave';

/**
 * Décision de navigation protégée par l'état « non enregistré ».
 * - La page déjà ouverte renvoie 'same-page' SANS consommer la confirmation :
 *   la page n'est pas re-montée, les éditions survivraient au reset du garde.
 * - dirty sans confirmation acceptée → 'blocked' (on reste).
 */
export function navDecision(from: string, to: string, dirty: boolean, confirm: (msg: string) => boolean): NavDecision {
  if (from === to) return 'same-page';
  if (dirty && !confirm(UNSAVED_MSG)) return 'blocked';
  return 'leave';
}
