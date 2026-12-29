/** Colours and font for what the chart draws itself (canvas overlays, captions). */
export type ChartTheme = {
  /** Colour behind the chart: the nearest non-transparent background, else `--background`. */
  background: string;
  /** `--foreground` */
  foreground: string;
  /** `--border` */
  border: string;
  /** `--brand-primary` */
  primary: string;
  /** `--trading-long-color` */
  long: string;
  /** `--trading-short-color` */
  short: string;
  /** Computed `font-family` of the chart element. */
  fontFamily: string;
};

/** The ui-kit dark token values (the chart canvas is dark), used for a missing token. */
export const DEFAULT_CHART_THEME: Readonly<ChartTheme> = {
  background: "#030712",
  foreground: "#f9fafb",
  border: "#1f2937",
  primary: "#14b8a6",
  long: "#34d399",
  short: "#f87171",
  fontFamily: '"Inter", ui-sans-serif, system-ui, sans-serif',
};

/** The part of a computed style the theme reads. */
export type ChartThemeStyle = Pick<CSSStyleDeclaration, "getPropertyValue">;

/** Whether a computed CSS colour is fully transparent. */
export function isTransparentColor(color: string): boolean {
  const value = color.trim().toLowerCase();
  return (
    value === "" ||
    value === "transparent" ||
    /^rgba\(.*,\s*0(\.0*)?\)$/.test(value) ||
    /\/\s*0(\.0*)?%?\)$/.test(value)
  );
}

function property(style: ChartThemeStyle, name: string, fallback: string) {
  const value = style.getPropertyValue(name).trim();
  return value === "" ? fallback : value;
}

/**
 * The theme from computed styles: the chart element first, then its ancestors up to the
 * root. Tokens come from the element; the background is the first non-transparent
 * `background-color` on the way up.
 */
export function chartThemeFromStyles(
  styles: Iterable<ChartThemeStyle>
): ChartTheme {
  let element: ChartThemeStyle | null = null;
  let background: string | null = null;

  for (const style of styles) {
    if (element === null) {
      element = style;
    }
    const color = style.getPropertyValue("background-color").trim();
    if (!isTransparentColor(color)) {
      background = color;
      break;
    }
  }

  if (element === null) {
    return { ...DEFAULT_CHART_THEME };
  }

  return {
    background:
      background ??
      property(element, "--background", DEFAULT_CHART_THEME.background),
    foreground: property(
      element,
      "--foreground",
      DEFAULT_CHART_THEME.foreground
    ),
    border: property(element, "--border", DEFAULT_CHART_THEME.border),
    primary: property(element, "--brand-primary", DEFAULT_CHART_THEME.primary),
    long: property(element, "--trading-long-color", DEFAULT_CHART_THEME.long),
    short: property(
      element,
      "--trading-short-color",
      DEFAULT_CHART_THEME.short
    ),
    fontFamily: property(
      element,
      "font-family",
      DEFAULT_CHART_THEME.fontFamily
    ),
  };
}

function* computedStyles(element: Element): Generator<CSSStyleDeclaration> {
  for (
    let node: Element | null = element;
    node !== null;
    node = node.parentElement
  ) {
    yield getComputedStyle(node);
  }
}

/** The theme of the chart element (its root or canvas container); the defaults without one. */
export function readChartTheme(element: Element | null): ChartTheme {
  return element === null
    ? { ...DEFAULT_CHART_THEME }
    : chartThemeFromStyles(computedStyles(element));
}
