// The search rules of the chart's search fields.
// - Quick search (`searchTerms`, `matchRank`): a row is found when every typed word is part of
//   its text as typed (no letters scattered over the text), in any case; the rows whose text
//   starts with the typed text come first.
// - Indicators (`fuzzyMatchRank`): a fuzzy search over a row's names, with partial words, any
//   word order and small typos; the best matches come first.

/** A character that is part of a word (a letter or a digit). */
const WORD_CHARACTER = /[\p{L}\p{N}]/u;

/** A word of a text: a run of letters and digits. */
const WORD = /[\p{L}\p{N}]+/gu;

/** The typed words of a search field, lower case; none while nothing is typed. */
export function searchTerms(query: string): string[] {
  return query.toLowerCase().split(/\s+/).filter(Boolean);
}

/**
 * Where `typed` stands in `text` (both lower case): 0 at the start of the text, 1 at the start
 * of a later word, 2 inside a word or not as one piece.
 */
export function matchRank(text: string, typed: string): number {
  if (text.startsWith(typed)) {
    return 0;
  }
  for (
    let index = text.indexOf(typed);
    index > 0;
    index = text.indexOf(typed, index + 1)
  ) {
    if (!WORD_CHARACTER.test(text.charAt(index - 1))) {
      return 1;
    }
  }
  return 2;
}

// The ranks of `fuzzyMatchRank`, best first.
/** The typed text starts a name. */
const TYPED_AT_START = 0;
/** The typed text starts a later word of a name. */
const TYPED_AT_WORD = 1;
/** Every typed word starts a word of the names, in any order. */
const WORD_STARTS = 2;
/**
 * Every typed word is part of a word of the names, or of a name as typed. With typos, the
 * number of edits is added to it.
 */
const INSIDE_WORDS = 3;

/** The words of `text`, lower case. */
function textWords(text: string): string[] {
  return text.toLowerCase().match(WORD) ?? [];
}

/**
 * The typos a typed word may have: none up to 3 letters (short names such as "rsi" match only
 * as typed), one from 4 letters, two from 8 letters.
 */
function allowedTypos(word: string): number {
  if (word.length < 4) {
    return 0;
  }
  return word.length < 8 ? 1 : 2;
}

/**
 * The edits (a missing, extra or wrong letter, or two neighbours swapped) that turn `from` into
 * `to`.
 */
function editDistance(from: string, to: string): number {
  let beforePrevious: number[] = [];
  let previous = Array.from({ length: to.length + 1 }, (_, index) => index);
  for (let row = 1; row <= from.length; row += 1) {
    const current = [row];
    for (let column = 1; column <= to.length; column += 1) {
      const letter = from.charAt(row - 1);
      const other = to.charAt(column - 1);
      let edits = Math.min(
        (previous[column] ?? row) + 1,
        (current[column - 1] ?? column) + 1,
        (previous[column - 1] ?? row) + (letter === other ? 0 : 1)
      );
      if (
        row > 1 &&
        column > 1 &&
        letter === to.charAt(column - 2) &&
        from.charAt(row - 2) === other
      ) {
        edits = Math.min(edits, (beforePrevious[column - 2] ?? row) + 1);
      }
      current.push(edits);
    }
    beforePrevious = previous;
    previous = current;
  }
  return previous[to.length] ?? from.length;
}

/**
 * The fewest edits that turn `typed` into the start of `word` (a partial word with typos),
 * over the starts that are at most `allowed` letters shorter or longer than `typed`.
 */
function startEdits(typed: string, word: string, allowed: number): number {
  let fewest = Number.POSITIVE_INFINITY;
  const longest = Math.min(word.length, typed.length + allowed);
  for (
    let length = Math.max(1, typed.length - allowed);
    length <= longest;
    length += 1
  ) {
    fewest = Math.min(fewest, editDistance(typed, word.slice(0, length)));
  }
  return fewest;
}

/** The rank of the typed words `typed` against the words of a row's names; `null`: no match. */
function wordsRank(
  typed: readonly string[],
  words: readonly string[]
): number | null {
  let inside = false;
  let edits = 0;
  for (const piece of typed) {
    if (words.some((word) => word.startsWith(piece))) {
      continue;
    }
    if (words.some((word) => word.includes(piece))) {
      inside = true;
      continue;
    }
    const allowed = allowedTypos(piece);
    if (allowed === 0) {
      return null;
    }
    const fewest = words.reduce(
      (best, word) => Math.min(best, startEdits(piece, word, allowed)),
      Number.POSITIVE_INFINITY
    );
    if (fewest > allowed) {
      return null;
    }
    edits += fewest;
  }
  if (edits > 0) {
    return INSIDE_WORDS + edits;
  }
  return inside ? INSIDE_WORDS : WORD_STARTS;
}

/** The rank of the typed text `typed` (its words `terms`) as typed in `name`; `null`: not in it. */
function typedRank(
  name: string,
  terms: readonly string[],
  typed: string
): number | null {
  const text = name.toLowerCase();
  if (!terms.every((term) => text.includes(term))) {
    return null;
  }
  switch (matchRank(text, typed)) {
    case 0:
      return TYPED_AT_START;
    case 1:
      return TYPED_AT_WORD;
    default:
      return INSIDE_WORDS;
  }
}

/**
 * How well the search `query` finds a row named `names` (its shown name and the other names it
 * is found by): 0 is the best, `null` is not found; 0 while nothing is typed. Ranks, best first:
 * the typed text starts a name (0) or a later word of a name (1); every typed word starts a
 * word of the names, in any order (2); every typed word is part of a word of the names (3);
 * every typed word starts a word of the names with small typos (3 + the number of edits). A
 * typed word is a run of letters and digits; a word with no letters or digits ("%") is found
 * only as typed. Letters scattered over a name never match.
 */
export function fuzzyMatchRank(
  names: readonly string[],
  query: string
): number | null {
  const terms = searchTerms(query);
  if (terms.length === 0) {
    return TYPED_AT_START;
  }
  const typed = terms.join(" ");
  const typedWords = textWords(query);
  const ranks = [
    ...names.map((name) => typedRank(name, terms, typed)),
    typedWords.length === 0
      ? null
      : wordsRank(typedWords, names.flatMap(textWords)),
  ].flatMap((rank) => (rank === null ? [] : [rank]));
  return ranks.length === 0 ? null : Math.min(...ranks);
}
