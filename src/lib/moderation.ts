export type ModerationStatus = 'pending' | 'published' | 'rejected';

export interface ModerationRow {
  status: ModerationStatus;
  reviewed_by: string | null;
  reviewed_at: string | null;
  reviewer_note: string | null;
}

/**
 * Construit exclusivement les champs de modération.
 * Un refus exige un motif ; un retour en attente efface toutes les anciennes
 * métadonnées de revue ; une publication efface un éventuel ancien motif.
 */
export function moderationRow(
  status: ModerationStatus,
  reviewerId: string,
  note: string | null,
  now = new Date().toISOString(),
): ModerationRow {
  if (status === 'rejected' && !note?.trim()) {
    throw new Error('La note du refus est obligatoire.');
  }
  if (status === 'pending') {
    return { status, reviewed_by: null, reviewed_at: null, reviewer_note: null };
  }
  return {
    status,
    reviewed_by: reviewerId,
    reviewed_at: now,
    reviewer_note: status === 'rejected' ? note!.trim() : null,
  };
}
