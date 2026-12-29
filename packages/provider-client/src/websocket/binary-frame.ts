/**
 * How a provider's binary frame becomes text, read from the catalog compression kind the same
 * way as the server's WebSocket client: `none` reads the bytes as UTF-8 text, and a compressed
 * kind is inflated first.
 */
export type BinaryFrameDecoding =
  { kind: "text" } | { kind: "decompress"; format: CompressionFormat };

/** A binary frame that could not be inflated with the catalog compression kind. */
export class BinaryFrameDecompressionError extends Error {}

/** A binary frame larger than the frame limit, before or after it is inflated. */
export class BinaryFrameLimitError extends Error {}

/**
 * Throws for a compression kind this client does not know, and for a compressed kind the
 * runtime's built-in `DecompressionStream` cannot inflate. The kind is never guessed.
 */
export function binaryFrameDecoding(compression: string): BinaryFrameDecoding {
  switch (compression) {
    case "none":
      return { kind: "text" };
    case "raw_deflate":
      return decompressWith("deflate-raw");
    case "gzip":
      return decompressWith("gzip");
    default:
      throw new Error(
        `Catalog WebSocket compression is not supported by this client: ${compression}`
      );
  }
}

/**
 * Returns the frame's text, or `undefined` when its bytes are not UTF-8 text (such a frame is
 * skipped like a text frame that is not JSON). Both the received bytes and the inflated bytes
 * must fit `maxFrameBytes`.
 */
export async function binaryFrameText(
  frame: Blob,
  decoding: BinaryFrameDecoding,
  maxFrameBytes: number
): Promise<string | undefined> {
  if (frame.size > maxFrameBytes) throw frameLimitError();

  const stream =
    decoding.kind === "text"
      ? frame.stream()
      : frame.stream().pipeThrough(new DecompressionStream(decoding.format));
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  for (;;) {
    let chunk: ReadableStreamReadResult<Uint8Array>;
    try {
      chunk = await reader.read();
    } catch {
      throw new BinaryFrameDecompressionError(
        "Direct provider WebSocket binary frame decompression failed"
      );
    }
    if (chunk.done) break;
    length += chunk.value.byteLength;
    if (length > maxFrameBytes) {
      await reader.cancel().catch(() => undefined);
      throw frameLimitError();
    }
    chunks.push(chunk.value);
  }

  const bytes = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return undefined;
  }
}

function decompressWith(format: CompressionFormat): BinaryFrameDecoding {
  if (typeof globalThis.DecompressionStream !== "function") {
    throw new Error(
      "Compressed WebSocket frames need a DecompressionStream, which this runtime does not have"
    );
  }
  // A runtime may have DecompressionStream without this format; it throws on construction.
  try {
    new DecompressionStream(format);
  } catch {
    throw new Error(`This runtime cannot inflate ${format} WebSocket frames`);
  }
  return { kind: "decompress", format };
}

function frameLimitError(): BinaryFrameLimitError {
  return new BinaryFrameLimitError(
    "Direct provider WebSocket frame exceeds the public feature limit"
  );
}
