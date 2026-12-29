/** The parts of `crypto` a drawing id uses. */
export type DrawingIdSource = Pick<Crypto, "getRandomValues"> &
  Partial<Pick<Crypto, "randomUUID">>;

function hex(bytes: Uint8Array, from: number, to: number): string {
  return Array.from(bytes.slice(from, to), (byte) =>
    byte.toString(16).padStart(2, "0")
  ).join("");
}

/** A random version 4 UUID from `getRandomValues`. */
function uuidFromRandomValues(source: DrawingIdSource): string {
  const bytes = source.getRandomValues(new Uint8Array(16));
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x40;
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;
  return [
    hex(bytes, 0, 4),
    hex(bytes, 4, 6),
    hex(bytes, 6, 8),
    hex(bytes, 8, 10),
    hex(bytes, 10, 16),
  ].join("-");
}

/**
 * A new drawing id (`drawing_<uuid>`). `crypto.randomUUID` exists only in secure contexts,
 * so a page opened over plain http uses `getRandomValues`, which every context has.
 */
export function createDrawingId(
  source: DrawingIdSource = globalThis.crypto
): string {
  const uuid =
    typeof source.randomUUID === "function"
      ? source.randomUUID()
      : uuidFromRandomValues(source);
  return `drawing_${uuid}`;
}
