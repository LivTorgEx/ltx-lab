import { createContext, useContext, type CSSProperties } from "react";

/**
 * Status line Background: the colour each legend row paints behind its own box, so every row
 * gets its own box that ends with its text; `null` for none. The pane's legend (`PaneLegend`)
 * provides it. A row outside a legend paints none.
 */
export const LegendBackgroundContext = createContext<string | null>(null);

/** The inline style of a legend row's own box: `background` behind it, or none (`null`). */
export function legendRowStyle(
  background: string | null
): CSSProperties | undefined {
  return background === null ? undefined : { backgroundColor: background };
}

/** The inline style of a legend row's own box inside a pane's legend (`legendRowStyle`). */
export function useLegendRowStyle(): CSSProperties | undefined {
  return legendRowStyle(useContext(LegendBackgroundContext));
}
