import type { SupabaseClient } from '@supabase/supabase-js';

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

type MutationResult = { data: { id: string }[] | null; error: { message: string } | null };

/**
 * D2/D3 : mise à jour sécurisée. Exige le statut initial attendu (deux
 * modérateurs simultanés : la deuxième écriture ne réceptionne plus 0 ligne
 * silencieusement) et au moins une ligne touchée — PostgREST ne signale pas un
 * UPDATE à 0 ligne, qui deviendrait sinon un toast de succès fictif.
 */
export async function updateActivity(
  sb: SupabaseClient,
  values: ModerationRow | Record<string, unknown>,
  id: string,
  expectedStatus: ModerationStatus | null,
  failure: string,
): Promise<void> {
  let q = sb.from('place_activities').update(values).eq('id', id);
  if (expectedStatus !== null) q = q.eq('status', expectedStatus);
  const { data, error } = (await q.select('id')) as MutationResult;
  if (error) throw new Error(error.message);
  if (!data?.length) throw new Error(failure);
}

/** D3 : suppression vérifiée — 0 ligne supprimée = erreur explicite, jamais un succès. */
export async function deleteActivity(sb: SupabaseClient, id: string): Promise<void> {
  const { data, error } = (await sb.from('place_activities').delete().eq('id', id).select('id')) as MutationResult;
  if (error) throw new Error(error.message);
  if (!data?.length) throw new Error('Aucune activité supprimée : elle a peut-être déjà été supprimée.');
}
