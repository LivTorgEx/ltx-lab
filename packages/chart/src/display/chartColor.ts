import {
  CHART_THEME_COLOR_TOKENS,
  type ChartColor,
  type ChartThemeColorToken,
} from "../types/client/color";
import { jsonObject, type JsonValue } from "../types/client/json";
import type { ChartTheme } from "./chartTheme";
import { colorWithAlpha } from "./chartType";

/** A colour that follows the theme token `token`. */
export function themeColor(
  token: ChartThemeColorToken,
  opacity: number = 1
): ChartColor {
  return { kind: "theme", token, opacity };
}

/** A colour the user picked, `hex` as `#rrggbb`. */
export function paletteColor(hex: string, opacity: number = 1): ChartColor {
  return { kind: "palette", hex, opacity };
}

/**
 * The CSS colour of `color` in `theme`. A theme colour reads the token on every call, so a
 * chart that resolves its colours again after a theme change follows the new theme.
 */
export function resolveChartColor(
  color: ChartColor,
  theme: ChartTheme
): string {
  const base = color.kind === "theme" ? theme[color.token] : color.hex;
  return color.opacity >= 1 ? base : colorWithAlpha(base, color.opacity);
}

const HEX_COLOR = /^#[0-9a-f]{6}$/i;

/** A stored chart colour, or `null` when the value is not a valid one. */
export function storedChartColor(
  value: JsonValue | undefined
): ChartColor | null {
  const item = jsonObject(value);
  const opacity = item?.["opacity"];
  if (
    item === null ||
    typeof opacity !== "number" ||
    !Number.isFinite(opacity) ||
    opacity < 0 ||
    opacity > 1
  ) {
    return null;
  }

  switch (item["kind"]) {
    case "theme": {
      const token = CHART_THEME_COLOR_TOKENS.find(
        (entry) => entry === item["token"]
      );
      return token === undefined ? null : themeColor(token, opacity);
    }
    case "palette": {
      const hex = item["hex"];
      return typeof hex === "string" && HEX_COLOR.test(hex)
        ? paletteColor(hex, opacity)
        : null;
    }
    default:
      return null;
  }
}

/** A stored chart colour, or `fallback` when the value is not a valid one. */
export function decodeChartColor(
  value: JsonValue | undefined,
  fallback: ChartColor
): ChartColor {
  return storedChartColor(value) ?? fallback;
}
