/**
 * Outcome of the static checks. A failure carries the live error text and the
 * UTF-8 byte offset of the source line that failed (the start of the
 * statement, field, annotation or function header after its indentation), or
 * null when the checker has no source for the program.
 */
export type CheckError = {
  readonly message: string;
  readonly offset: number | null;
};

export type CheckResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: CheckError };

export function checkOk<T>(value: T): CheckResult<T> {
  return { ok: true, value };
}

export function checkFail<T>(error: CheckError): CheckResult<T> {
  return { ok: false, error };
}
