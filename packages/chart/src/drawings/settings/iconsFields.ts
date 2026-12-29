import type { GlyphTool } from "../types";
import type { DrawingField, DrawingFieldTable } from "./fieldTypes";

/** A glyph's size and turn. */
const GLYPH_STYLE: readonly DrawingField[] = [
  {
    kind: "number",
    path: ["size"],
    label: "Size",
    min: 1,
    step: 1,
    integer: true,
    unit: "px",
  },
  {
    kind: "number",
    path: ["angle"],
    label: "Angle",
    min: -360,
    max: 360,
    step: 1,
    unit: "°",
  },
];

/**
 * The Settings fields and floating toolbar of the Emoji and Icon tools. The toolbar:
 * the icon's colour only; an emoji has no colour of its own.
 */
export const ICON_FIELD_TABLES: {
  readonly [Tool in GlyphTool]: DrawingFieldTable;
} = {
  emoji: { inputs: [], style: GLYPH_STYLE, text: [], toolbar: [] },
  icon: {
    inputs: [],
    style: [{ kind: "color", path: ["color"], label: "Color" }, ...GLYPH_STYLE],
    text: [],
    toolbar: [{ kind: "color", path: ["color"], label: "Color" }],
  },
};
