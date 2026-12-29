/**
 * Exhaustiveness guard for `switch` statements over discriminated unions.
 * Call it in the `default` branch; the compiler rejects the call as soon as a
 * union member is left unhandled.
 */
export function assertNever(value: never): never {
  throw new Error(`Unhandled variant: ${JSON.stringify(value)}`);
}
