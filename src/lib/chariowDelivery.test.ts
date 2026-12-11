import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isTerminalDeliveryOutcome } from '../../supabase/functions/chariow-pulse/delivery.ts';

test('Chariow Pulse retries deliveries interrupted before a terminal outcome', () => {
  for (const outcome of [null, undefined, 'received', 'error', 'processed:awaiting_payment']) {
    assert.equal(isTerminalDeliveryOutcome(outcome), false, String(outcome));
  }
});

test('Chariow Pulse ignores only deliveries with terminal outcomes', () => {
  for (const outcome of [
    'processed:completed',
    'processed:mismatch',
    'processed:failed',
    'processed:abandoned',
    'processed:unknown',
    'ignored',
  ]) {
    assert.equal(isTerminalDeliveryOutcome(outcome), true, outcome);
  }
});
