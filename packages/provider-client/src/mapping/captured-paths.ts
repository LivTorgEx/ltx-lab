import type { JsonValue } from "../types/json";
import { jsonObject } from "./json-object";

/**
 * Capture semantics for mapping rules with nested source wildcards: each `*` in the
 * source records the array index it visited, and the target's `*` segments take those
 * indexes in order. Source `items.*.levels.*.value` read at indexes (i, j) writes the
 * target `*.levels.*.price` at `i.levels.j.price`.
 */
export type CapturedMatch = {
  value: JsonValue;
  captures: number[];
};

export type EmptyWildcardMatch = {
  captures: number[];
  wildcardIndex: number;
};

const INDEX = /^\d+$/;

export function wildcardCount(parts: string[]): number {
  return parts.filter((part) => part === "*").length;
}

export function capturedMatches(
  value: JsonValue,
  parts: string[]
): CapturedMatch[] {
  const matches: CapturedMatch[] = [];
  collectMatches(value, parts, [], matches);
  return matches;
}

/** Source arrays that are empty, so the target receives an empty array at that level. */
export function emptyWildcardMatches(
  value: JsonValue,
  parts: string[]
): EmptyWildcardMatch[] {
  const matches: EmptyWildcardMatch[] = [];
  collectEmptyWildcards(value, parts, 0, [], matches);
  return matches;
}

/** Replaces each target wildcard with the next captured source index. */
export function instantiateTarget(
  target: string[],
  captures: number[],
  path: string
): string[] {
  let captureIndex = 0;
  return target.map((part) => {
    if (part !== "*") return part;
    const capture = captures[captureIndex];
    if (capture === undefined) {
      throw new Error(
        `Catalog mapping target wildcard has no source array: ${path}`
      );
    }
    captureIndex += 1;
    return String(capture);
  });
}

/** The target path up to its `wildcardIndex`-th wildcard, with earlier wildcards instantiated. */
export function targetArrayPrefix(
  target: string[],
  wildcardIndex: number,
  captures: number[],
  path: string
): string[] {
  const prefix: string[] = [];
  let captureIndex = 0;
  for (const part of target) {
    if (part === "*") {
      if (captureIndex === wildcardIndex) break;
      const capture = captures[captureIndex];
      if (capture === undefined) {
        throw new Error(
          `Catalog mapping target wildcard has no source array: ${path}`
        );
      }
      prefix.push(String(capture));
      captureIndex += 1;
      continue;
    }
    prefix.push(part);
  }
  return prefix;
}

/**
 * Writes a value at a concrete target path, creating objects for keys and arrays for
 * indexes. Containers on the path are changed in place, so the caller passes a value it owns.
 */
export function writeConcrete(
  root: JsonValue,
  parts: string[],
  value: JsonValue,
  path: string
): JsonValue {
  const [part, ...remaining] = parts;
  if (part === undefined) return value;

  if (INDEX.test(part)) {
    const array = Array.isArray(root) ? root : isUnset(root) ? [] : null;
    if (array === null)
      throw new Error(`Catalog mapping target expects an array: ${path}`);
    const index = Number(part);
    while (array.length <= index) array.push(null);
    array[index] = writeConcrete(array[index] ?? null, remaining, value, path);
    return array;
  }

  const object = jsonObject(root) ?? (root === null ? {} : null);
  if (object === null)
    throw new Error(`Catalog mapping target expects an object: ${path}`);
  object[part] = writeConcrete(object[part] ?? null, remaining, value, path);
  return object;
}

function collectMatches(
  value: JsonValue,
  parts: string[],
  captures: number[],
  matches: CapturedMatch[]
): void {
  const [part, ...remaining] = parts;
  if (part === undefined) {
    matches.push({ value, captures: [...captures] });
    return;
  }
  if (part === "*") {
    if (!Array.isArray(value)) return;
    value.forEach((child, index) =>
      collectMatches(child, remaining, [...captures, index], matches)
    );
    return;
  }
  const child = childAt(value, part);
  if (child !== undefined) collectMatches(child, remaining, captures, matches);
}

function collectEmptyWildcards(
  value: JsonValue,
  parts: string[],
  wildcardIndex: number,
  captures: number[],
  matches: EmptyWildcardMatch[]
): void {
  const [part, ...remaining] = parts;
  if (part === undefined) return;
  if (part === "*") {
    if (!Array.isArray(value)) return;
    if (value.length === 0) {
      matches.push({ captures: [...captures], wildcardIndex });
      return;
    }
    value.forEach((child, index) => {
      collectEmptyWildcards(
        child,
        remaining,
        wildcardIndex + 1,
        [...captures, index],
        matches
      );
    });
    return;
  }
  const child = childAt(value, part);
  if (child !== undefined)
    collectEmptyWildcards(child, remaining, wildcardIndex, captures, matches);
}

function childAt(value: JsonValue, part: string): JsonValue | undefined {
  if (part === "**") {
    throw new Error(
      "Catalog mapping `**` wildcards are not supported by this client version"
    );
  }
  if (INDEX.test(part))
    return Array.isArray(value) ? value[Number(part)] : undefined;
  return jsonObject(value)?.[part];
}

function isUnset(value: JsonValue): boolean {
  const object = jsonObject(value);
  return (
    value === null || (object !== null && Object.keys(object).length === 0)
  );
}
