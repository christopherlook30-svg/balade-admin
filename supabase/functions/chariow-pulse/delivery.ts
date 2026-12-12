const TERMINAL_OUTCOMES = new Set([
  'processed:completed',
  'processed:mismatch',
  'processed:failed',
  'processed:abandoned',
  'processed:unknown',
  'ignored',
]);

/** A delivery is final only after a terminal outcome; received/error/pending outcomes are retryable. */
export function isTerminalDeliveryOutcome(outcome: unknown): boolean {
  return TERMINAL_OUTCOMES.has(String(outcome ?? ''));
}
