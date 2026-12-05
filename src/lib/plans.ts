/** Formules Premium : prix par mois, économie et rappel d'expiration. Tout est CALCULÉ à partir des prix saisis dans l'admin, jamais écrit à la main. */
export interface PlanLite { id: string; label: string; days: number; price: number; currency: string }

const MONTH = 30;
const DAY_MS = 86_400_000;

/** Prix ramené à un mois de 30 jours, arrondi. */
export function pricePerMonth(p: PlanLite): number {
  return Math.round(p.price / (p.days / MONTH));
}

/** Formule de référence pour comparer : la plus courte. */
function reference(plans: PlanLite[]): PlanLite | null {
  return plans.length ? plans.reduce((a, b) => (b.days < a.days ? b : a)) : null;
}

/** Économie (en %) par rapport à la formule la plus courte, au prix par mois. 0 si aucune. */
export function savingsPercent(p: PlanLite, plans: PlanLite[]): number {
  const ref = reference(plans);
  if (!ref || ref.id === p.id || ref.price <= 0 || p.days <= 0) return 0;
  const refMonthly = ref.price / (ref.days / MONTH);
  const monthly = p.price / (p.days / MONTH);
  return Math.max(0, Math.round((1 - monthly / refMonthly) * 100));
}

/** La formule la plus avantageuse (plus forte économie ; à égalité, la plus longue). null si aucune n'économise. */
export function bestValueId(plans: PlanLite[]): string | null {
  let best: PlanLite | null = null, bestPct = 0;
  for (const p of plans) {
    const pct = savingsPercent(p, plans);
    if (pct > bestPct || (pct === bestPct && pct > 0 && best && p.days > best.days)) { best = p; bestPct = pct; }
  }
  return best?.id ?? null;
}

/** Formule présélectionnée : la plus avantageuse, sinon la première. */
export function defaultPlanId(plans: PlanLite[]): string | null {
  return bestValueId(plans) ?? plans[0]?.id ?? null;
}

/** Jours restants (arrondis au jour supérieur), 0 si expiré, null si pas de date. */
export function daysLeft(until: string | null | undefined, now = Date.now()): number | null {
  if (!until) return null;
  const t = Date.parse(until);
  if (Number.isNaN(t)) return null;
  return Math.max(0, Math.ceil((t - now) / DAY_MS));
}

/** Rappel affiché quand la fin approche (7 jours ou moins) ; null sinon. */
export function renewalNote(left: number | null): string | null {
  if (left === null) return null;
  if (left === 0) return 'Votre Premium a pris fin. Prolongez-le pour retrouver une application sans publicité.';
  if (left <= 7) return `Plus que ${left} jour${left > 1 ? 's' : ''} : prolongez maintenant, la nouvelle période s’ajoute au temps restant.`;
  return null;
}

/** « dans 98 jours » */
export function remainingText(left: number | null): string {
  if (left === null) return '';
  if (left === 0) return 'aujourd’hui';
  return left === 1 ? 'demain' : `dans ${left} jours`;
}
