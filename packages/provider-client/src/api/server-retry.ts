/**
 * Delay before retry `attempt` (counted from 0) of a connection or request to a LivTorgEx server:
 * 1 s, doubling up to 30 s. The market-data proxy reconnect and the public feature request use it.
 */
export function serverRetryDelayMs(attempt: number): number {
  return Math.min(1_000 * 2 ** attempt, 30_000);
}
