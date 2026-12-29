import type { Coordinate } from "klinecharts";

import type { DrawingPrimitive } from "../figures";
import type {
  DrawingStroke,
  DrawingTextStyle,
  ElliottProperties,
  ElliottTool,
} from "../types";
import { isTopPoint, POINT_LABEL_GAP, wavePrimitives } from "./chartPatterns";

/** How a degree writes the wave numbers: 1 2 3 4 5, i ii iii iv v or I II III IV V. */
export type ElliottNumerals = "arabic" | "roman_lower" | "roman_upper";

/** How a degree decorates its labels: plain, in parentheses, or in a circle. */
export type ElliottDecoration = "none" | "parentheses" | "circle";

/** An Elliott wave degree and its label notation. */
export type ElliottDegree = {
  name: string;
  numerals: ElliottNumerals;
  /** The case of the letters (A B C, W X Y). */
  letters: "upper" | "lower";
  decoration: ElliottDecoration;
};

/** The smallest degree, the last of `ELLIOTT_DEGREES`. */
const SMALLEST_DEGREE: ElliottDegree = {
  name: "Miniscule",
  numerals: "arabic",
  letters: "upper",
  decoration: "none",
};

/**
 * TradingView's Elliott wave degrees, largest first; a wave's `degree` is its index here (the
 * default 7 is Intermediate, TradingView docs). The notation (unverified, from TradingView's
 * wave label tables): the degrees go in threes (plain, parentheses, circle from the smallest
 * up), and each three has one numeral set and one letter case. The nine middle degrees give
 * the standard notation: Primary ①, Intermediate (1), Minor 1, Minute ⓘ, Cycle I and so on.
 */
export const ELLIOTT_DEGREES: readonly ElliottDegree[] = [
  {
    name: "Supermillennium",
    numerals: "arabic",
    letters: "upper",
    decoration: "circle",
  },
  {
    name: "Millennium",
    numerals: "arabic",
    letters: "upper",
    decoration: "parentheses",
  },
  {
    name: "Submillennium",
    numerals: "arabic",
    letters: "upper",
    decoration: "none",
  },
  {
    name: "Grand Supercycle",
    numerals: "roman_upper",
    letters: "lower",
    decoration: "circle",
  },
  {
    name: "Supercycle",
    numerals: "roman_upper",
    letters: "lower",
    decoration: "parentheses",
  },
  {
    name: "Cycle",
    numerals: "roman_upper",
    letters: "lower",
    decoration: "none",
  },
  {
    name: "Primary",
    numerals: "arabic",
    letters: "upper",
    decoration: "circle",
  },
  {
    name: "Intermediate",
    numerals: "arabic",
    letters: "upper",
    decoration: "parentheses",
  },
  { name: "Minor", numerals: "arabic", letters: "upper", decoration: "none" },
  {
    name: "Minute",
    numerals: "roman_lower",
    letters: "lower",
    decoration: "circle",
  },
  {
    name: "Minuette",
    numerals: "roman_lower",
    letters: "lower",
    decoration: "parentheses",
  },
  {
    name: "Subminuette",
    numerals: "roman_lower",
    letters: "lower",
    decoration: "none",
  },
  { name: "Micro", numerals: "arabic", letters: "upper", decoration: "circle" },
  {
    name: "Submicro",
    numerals: "arabic",
    letters: "upper",
    decoration: "parentheses",
  },
  SMALLEST_DEGREE,
];

/** The degree of a stored `degree` index; an index past the list is the smallest degree. */
export function elliottDegreeOf(degree: number): ElliottDegree {
  return ELLIOTT_DEGREES[Math.max(0, Math.floor(degree))] ?? SMALLEST_DEGREE;
}

/** A wave point's mark: the origin, a wave number (1 to 5) or a letter. */
export type ElliottMark =
  | { kind: "origin" }
  | { kind: "number"; value: number }
  | { kind: "letter"; letter: string };

const ORIGIN: ElliottMark = { kind: "origin" };
const numbers = (...values: number[]): ElliottMark[] =>
  values.map((value) => ({ kind: "number", value }));
const letters = (...items: string[]): ElliottMark[] =>
  items.map((letter) => ({ kind: "letter", letter }));

/** The marks of each wave's points, in click order (the first point is the origin). */
export const ELLIOTT_WAVE_MARKS: {
  readonly [Tool in ElliottTool]: readonly ElliottMark[];
} = {
  elliottImpulse: [ORIGIN, ...numbers(1, 2, 3, 4, 5)],
  elliottCorrection: [ORIGIN, ...letters("A", "B", "C")],
  elliottTriangle: [ORIGIN, ...letters("A", "B", "C", "D", "E")],
  elliottDoubleCombo: [ORIGIN, ...letters("W", "X", "Y")],
  elliottTripleCombo: [ORIGIN, ...letters("W", "X", "Y", "X", "Z")],
};

const ROMAN = ["0", "I", "II", "III", "IV", "V"] as const;

function numeral(value: number, numerals: ElliottNumerals): string {
  const roman = ROMAN[value] ?? String(value);
  switch (numerals) {
    case "arabic":
      return String(value);
    case "roman_upper":
      return roman;
    case "roman_lower":
      return roman.toLowerCase();
  }
}

/** The text of a mark in a degree's notation, without its circle. */
export function elliottMarkText(
  mark: ElliottMark,
  degree: ElliottDegree
): string {
  let text: string;
  switch (mark.kind) {
    case "origin":
      text = "0";
      break;
    case "number":
      text = numeral(mark.value, degree.numerals);
      break;
    case "letter":
      text =
        degree.letters === "upper"
          ? mark.letter.toUpperCase()
          : mark.letter.toLowerCase();
      break;
  }
  return degree.decoration === "parentheses" ? `(${text})` : text;
}

/** Font size of the wave labels (px, unverified). */
export const ELLIOTT_LABEL_SIZE = 12;

/** Space between a circled label and its circle (px, unverified). */
const CIRCLE_PADDING = 3;

/** Width (px) of a text in a style; the overlay measures on a canvas. */
export type ElliottTextMeasure = (
  text: string,
  style: DrawingTextStyle
) => number;

/** What a wave's labels need besides its points. */
export type ElliottWaveOptions = {
  /**
   * Show the origin's "0": TradingView shows it only while the anchors show (the drawing is
   * selected or being drawn; unverified).
   */
  showOrigin: boolean;
  measure: ElliottTextMeasure;
};

/**
 * What an Elliott wave draws: the line through its points (while `showWave` is on) and each
 * point's label in the notation of its degree, above a top and below any other point, in the
 * wave's colour. A circled degree draws a circle around the label.
 */
export function elliottWavePrimitives(
  tool: ElliottTool,
  properties: ElliottProperties,
  coordinates: readonly Coordinate[],
  options: ElliottWaveOptions
): DrawingPrimitive[] {
  const degree = elliottDegreeOf(properties.degree);
  const style: DrawingTextStyle = {
    color: properties.stroke.color,
    size: ELLIOTT_LABEL_SIZE,
    bold: false,
    italic: false,
  };
  const ring: DrawingStroke = {
    color: properties.stroke.color,
    width: 1,
    style: "solid",
  };
  const labels = ELLIOTT_WAVE_MARKS[tool].flatMap(
    (mark, index): DrawingPrimitive[] => {
      const at = coordinates[index];
      if (at === undefined || (mark.kind === "origin" && !options.showOrigin)) {
        return [];
      }
      const text = elliottMarkText(mark, degree);
      const radius =
        degree.decoration === "circle"
          ? Math.max(options.measure(text, style), style.size) / 2 +
            CIRCLE_PADDING
          : null;
      const half = radius ?? style.size / 2;
      const above = isTopPoint(coordinates, index);
      const center = {
        x: at.x,
        y: above
          ? at.y - POINT_LABEL_GAP - half
          : at.y + POINT_LABEL_GAP + half,
      };
      const label: DrawingPrimitive = {
        kind: "text",
        key: `label:${index}`,
        at: center,
        text,
        style,
        align: "center",
        baseline: "middle",
        background: null,
        border: null,
        padding: 0,
        events: false,
      };
      return radius === null
        ? [label]
        : [
            {
              kind: "circle",
              key: `ring:${index}`,
              center,
              radius,
              fill: null,
              border: ring,
              events: false,
            },
            label,
          ];
    }
  );
  return [
    ...(properties.showWave
      ? wavePrimitives("wave", coordinates, properties.stroke)
      : []),
    ...labels,
  ];
}
