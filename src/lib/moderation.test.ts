import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { SupabaseClient } from '@supabase/supabase-js';
import { deleteActivity, moderationRow, updateActivity } from './moderation.ts';

const reviewer = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';

test('publication : reviewer_note effacee, horodatage pose', () => {
  const row = moderationRow('published', reviewer, '  ancien motif  ', '2026-12-30T10:00:00.000Z');
  assert.deepEqual(row, {
    status: 'published', reviewed_by: reviewer, reviewed_at: '2026-12-30T10:00:00.000Z', reviewer_note: null,
  });
});
test('refus : note obligatoire', () => {
  assert.throws(() => moderationRow('rejected', reviewer, null), /note du refus/);
  assert.throws(() => moderationRow('rejected', reviewer, ''), /note du refus/);
  assert.throws(() => moderationRow('rejected', reviewer, '   '), /note du refus/);
});
test('refus : note conservee et nettoyee', () => {
  assert.equal(moderationRow('rejected', reviewer, '  Prix non vérifiable  ').reviewer_note, 'Prix non vérifiable');
});
test('retour en attente : toutes les métadonnées de revue sont effacées', () => {
  assert.deepEqual(moderationRow('pending', reviewer, 'ancien motif', '2026-12-30T10:00:00.000Z'), {
    status: 'pending', reviewed_by: null, reviewed_at: null, reviewer_note: null,
  });
});

// --- Audit PR #22 : corrections D1 (canWrite), D2 (verrou de statut), D3 (0 ligne) ---

interface MutationLog { op: 'update' | 'delete'; table: string; values?: unknown; eq: [string, unknown][]; select: string }
type RowResult = { data: { id: string }[] | null; error: { message: string } | null };

/** Faux client Supabase : enregistre la chaîne de requête et renvoie une réponse imposée. */
function fakeSb(result: RowResult): { sb: SupabaseClient; log: MutationLog[] } {
  const log: MutationLog[] = [];
  const link = (m: MutationLog) => {
    log.push(m);
    const chain = {
      eq: (column: string, value: unknown) => { m.eq.push([column, value]); return chain; },
      select: async (columns: string) => { m.select = columns; return result; },
    };
    return chain;
  };
  const sb = {
    from: (table: string) => ({
      update: (values: unknown) => link({ op: 'update', table, values, eq: [], select: '' }),
      delete: () => link({ op: 'delete', table, eq: [], select: '' }),
    }),
  };
  return { sb: sb as unknown as SupabaseClient, log };
}

test('D2 : la mise à jour de statut exige le statut initial attendu (verrou .eq status)', async () => {
  const { sb, log } = fakeSb({ data: [{ id: 'a1' }], error: null });
  await updateActivity(sb, moderationRow('published', reviewer, null), 'a1', 'pending', 'X');
  assert.equal(log.length, 1);
  assert.equal(log[0].table, 'place_activities');
  assert.deepEqual(log[0].eq, [['id', 'a1'], ['status', 'pending']]);
  assert.equal(log[0].select, 'id');
});

test('D2 : course entre modérateurs — 0 ligne touchée → erreur explicite, jamais un succès', async () => {
  const { sb } = fakeSb({ data: [], error: null });
  await assert.rejects(
    () => updateActivity(sb, moderationRow('published', reviewer, null), 'a1', 'rejected', 'Activité modifiée entre-temps : rechargez puis réessayez.'),
    /modifiée entre-temps/,
  );
});

test('D2/D3 : mise à jour de contenu sans verrou de statut (expectedStatus null)', async () => {
  const { sb, log } = fakeSb({ data: [{ id: 'a1' }], error: null });
  await updateActivity(sb, { name: 'Nouveau nom' }, 'a1', null, 'X');
  assert.deepEqual(log[0].eq, [['id', 'a1']]);
});

test('D3 : erreur serveur sur mise à jour propagée (aucun toast de succès possible)', async () => {
  const { sb } = fakeSb({ data: null, error: { message: 'permission denied for table place_activities' } });
  await assert.rejects(() => updateActivity(sb, { name: 'X' }, 'a1', null, 'X'), /permission denied/);
});

test('D3 : suppression réussie vérifie 1 ligne et renvoie l’id', async () => {
  const { sb, log } = fakeSb({ data: [{ id: 'a1' }], error: null });
  await deleteActivity(sb, 'a1');
  assert.equal(log[0].op, 'delete');
  assert.deepEqual(log[0].eq, [['id', 'a1']]);
  assert.equal(log[0].select, 'id');
});

test('D3 : suppression sans ligne affectée → erreur explicite, jamais un succès', async () => {
  const { sb } = fakeSb({ data: [], error: null });
  await assert.rejects(() => deleteActivity(sb, 'a1'), /déjà été supprimée/);
});

test('D3 : erreur serveur sur suppression propagée', async () => {
  const { sb } = fakeSb({ data: null, error: { message: 'row is locked' } });
  await assert.rejects(() => deleteActivity(sb, 'a1'), /row is locked/);
});

test('D1/D2/D3 : le composant passe par les helpers, avec canWrite en tête de moderate() et remove()', () => {
  const comp = readFileSync(new URL('../pages/Activities.tsx', import.meta.url), 'utf8');
  // D1 : contrôle canWrite explicite au début de moderate() et remove(), avant prompt/confirm.
  const guard = 'if (!canWrite) return toast(\'Droits insuffisants.\', true);';
  assert.equal(comp.split(guard).length - 1, 2, 'deux contrôles canWrite attendus');
  const moderateAt = comp.indexOf('const moderate = ');
  const removeAt = comp.indexOf('const remove = ');
  assert.ok(moderateAt >= 0 && comp.indexOf(guard, moderateAt) < comp.indexOf('window.prompt', moderateAt), 'canWrite avant le prompt de refus');
  assert.ok(removeAt >= 0 && comp.indexOf(guard, removeAt) < comp.indexOf('window.confirm', removeAt), 'canWrite avant le confirm de suppression');
  // D2 : le verrou de statut est bien celui de la ligne affichée.
  assert.match(comp, /updateActivity\(sb, moderationRow\(status, profile\.id, note\), a\.id, a\.status,/);
  // D3 : plus aucune mutation nue sans vérification de ligne.
  assert.ok(!/check\(await sb\.from\('place_activities'\)\.(update|delete)/.test(comp), 'aucune mutation nue update/delete');
  assert.match(comp, /\.insert\(\{ \.\.\.row, status: 'pending', created_by: profile\.id \}\)\.select\('id'\)/, 'insert vérifie la ligne créée');
  assert.match(comp, /deleteActivity\(sb, a\.id\)/);
});
