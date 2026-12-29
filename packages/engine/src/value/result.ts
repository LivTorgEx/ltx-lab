/**
 * Outcome of an operation that can fail with a user-facing message, such as
 * a path lookup or a typed comparison. Messages match the live engine texts so
 * diagnostics read the same in the browser and in live bots.
 */
export type ValueResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly message: string };

export function ok<T>(value: T): ValueResult<T> {
  return { ok: true, value };
}

export function fail<T>(message: string): ValueResult<T> {
  return { ok: false, message };
}
