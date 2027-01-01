import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deletePhoto } from './photoDelete.ts';

const ok = { error: null };
const fail = (message: string) => ({ error: { message } });

test('ordre transactionnel : la base est supprimée avant le stockage', async () => {
  const order: string[] = [];
  await deletePhoto(
    () => { order.push('db'); return Promise.resolve(ok); },
    () => { order.push('storage'); return Promise.resolve(ok); },
  );
  assert.deepEqual(order, ['db', 'storage']);
});

test('échec de suppression en base : exception, fichiers jamais touchés', async () => {
  let removed = false;
  await assert.rejects(
    () => deletePhoto(
      () => Promise.resolve(fail('row delete failed')),
      () => { removed = true; return Promise.resolve(ok); },
    ),
    /row delete failed/,
  );
  assert.equal(removed, false, 'aucune fiche ne doit pointer vers un fichier supprimé');
});

test('échec du stockage après la base : récupérable, fichier orphelin signalé', async () => {
  const r = await deletePhoto(
    () => Promise.resolve(ok),
    () => Promise.resolve(fail('storage unavailable')),
  );
  assert.equal(r.orphan, 'storage unavailable');
});

test('succès : aucun orphelin', async () => {
  const r = await deletePhoto(
    () => Promise.resolve(ok),
    () => Promise.resolve(ok),
  );
  assert.equal(r.orphan, null);
});

test('le Storage qui rejette (promesse rejetée) reste signalé comme orphelin, pas propagé', async () => {
  const r = await deletePhoto(
    () => Promise.resolve(ok),
    () => Promise.reject(new Error('network down')),
  );
  assert.equal(r.orphan, 'network down');
});

test('un rejet non-Error du Storage est aussi signalé', async () => {
  const r = await deletePhoto(
    () => Promise.resolve(ok),
    () => Promise.reject('boom'),
  );
  assert.equal(r.orphan, 'boom');
});
