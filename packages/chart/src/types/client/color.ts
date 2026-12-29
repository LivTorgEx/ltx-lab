/**
 * Theme colours a chart colour can follow. Each resolves to the ui-kit token of the same name
 * in `ChartTheme` (`display/chartTheme.ts`), so it follows a theme change.
 */
export const CHART_THEME_COLOR_TOKENS = [
  "primary",
  "long",
  "short",
  "foreground",
  "border",
  "background",
] as const;

export type ChartThemeColorToken = (typeof CHART_THEME_COLOR_TOKENS)[number];

/**
 * A colour of a chart style or a drawing: a theme token, or a palette colour the user picked
 * (a kit palette swatch or a custom colour). `opacity` is 0 (transparent) to 1 (opaque).
 * Resolved to a CSS colour by `resolveChartColor` (`display/chartColor.ts`).
 */
export type ChartColor =
  | { kind: "theme"; token: ChartThemeColorToken; opacity: number }
  /** `hex` is `#rrggbb`. */
  | { kind: "palette"; hex: string; opacity: number };
