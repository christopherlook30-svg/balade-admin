export type ModerationStatus = 'pending' | 'published' | 'rejected';

/**
 * Ligne d'update pour modérer une activité : le refus exige une note du
 * modérateur (reviewer_note), la publication l'efface pour ne pas laisser
 * traîner l'ancien motif d'un refus antérieur.
 */
export function moderationRow(
  status: 'published' | 'rejected',
  reviewerId: string,
  note: string | null,
  now = new Date().toISOString(),
): { status: ModerationStatus; reviewed_by: string; reviewed_at: string; reviewer_note: string | null } {
  if (status === 'rejected' && !note?.trim()) throw new Error('La note du refus est obligatoire.');
  return {
    status,
    reviewed_by: reviewerId,
    reviewed_at: now,
    reviewer_note: status === 'rejected' ? note!.trim() : null,
  };
}
