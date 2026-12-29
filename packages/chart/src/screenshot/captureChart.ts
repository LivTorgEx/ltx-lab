import type { Bounding, Chart, Nullable, OverlayFilter } from "klinecharts";

import { TRADING_OVERLAY_GROUP_IDS } from "../display/displayGroups";
import {
  DISPLAY_ITEMS,
  type DisplayItemId,
  type DisplayRegistry,
} from "../display/displayItems";
import { isTransparentColor, type ChartTheme } from "../display/chartTheme";
import { CHART_TYPE_LABELS } from "../display/chartType";
import type { ChartShortcutId } from "../constants/shortcuts";
import {
  paneSequence,
  type PaneElement,
} from "../indicators/indicatorOperations";
import type { ChartType } from "../types/client/chart";
import type { ChartScreenshotOutcome } from "../types/client/screenshot";

/** Height of one caption line, in CSS pixels. */
const CAPTION_LINE_HEIGHT = 16;

/** Space above and below the caption lines, in CSS pixels: one line makes a 28 px strip. */
const CAPTION_PADDING_Y = 6;

/** Space left and right of the caption texts and between them, in CSS pixels. */
const CAPTION_PADDING = 12;

/** Caption font size in CSS pixels (the ui-kit caption size). */
const CAPTION_FONT_SIZE = 12;

const CAPTION_SEPARATOR = " · ";

const ELLIPSIS = "…";

/** Longest file name part built from the symbol key or the timeframe. */
const MAX_FILE_NAME_PART = 80;

/** Time a download link stays valid after its click, so the browser can start reading it. */
const DOWNLOAD_URL_LIFETIME_MS = 10_000;

/**
 * Overlays that follow a pointer, on this chart or synced from another one: a screenshot
 * never shows them.
 */
export const SCREENSHOT_HIDDEN_OVERLAYS: readonly OverlayFilter[] = [
  // `KLineCrossSync`: the crosshair of another chart.
  { id: "synced-crosshair-vertical-line" },
  { id: "synced-crosshair-horizontal-line" },
  // `KLineChartQuickAddButton`: the order button at the hovered price.
  { name: "quickAddButton" },
];

/**
 * The overlays a screenshot leaves out: the pointer overlays, and the overlays of every trading
 * group (orders, positions, executions) while "Orders and positions on screenshots" is off.
 */
export function screenshotHiddenOverlays(
  tradingOnScreenshots: boolean
): readonly OverlayFilter[] {
  return tradingOnScreenshots
    ? SCREENSHOT_HIDDEN_OVERLAYS
    : [
        ...SCREENSHOT_HIDDEN_OVERLAYS,
        ...TRADING_OVERLAY_GROUP_IDS.map((groupId) => ({ groupId })),
      ];
}

/** The Display row of the screenshot setting ("Orders and positions on screenshots"). */
export const SCREENSHOT_DISPLAY_ROW: DisplayItemId = "trading_on_screenshots";

/**
 * Whether the Display menu offers "Orders and positions on screenshots": while the chart draws
 * orders or positions, that is while a trading row other than this one is registered.
 */
export function screenshotDisplayRowShown(registry: DisplayRegistry): boolean {
  return DISPLAY_ITEMS.some(
    (item) =>
      item.trading &&
      item.id !== SCREENSHOT_DISPLAY_ROW &&
      registry.has(item.id)
  );
}

/** What the caption strip says about the chart. */
export type ScreenshotCaption = {
  /** Display name of the chart symbol. */
  symbol: string;
  /** Timeframe label, as the interval menu shows it (for example "1h"). */
  timeframe: string;
  chartType: ChartType;
  /** Display names of the compare symbols drawn on the chart, in order. */
  compares: readonly string[];
  /** Capture time (ms). */
  time: number;
  /** Time zone of the chart's time axis (`chart.getTimezone()`); "" = the runtime's zone. */
  timeZone: string;
};

/** The two caption texts: the chart on the left, the capture time on the right. */
export type CaptionText = {
  title: string;
  time: string;
};

type DateTimeField =
  | "year"
  | "month"
  | "day"
  | "hour"
  | "minute"
  | "second"
  | "timeZoneName";

type DateTimeParts = Readonly<Record<DateTimeField, string>>;

const DATE_TIME_OPTIONS: Intl.DateTimeFormatOptions = {
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
  timeZoneName: "short",
};

function dateTimeFormat(timeZone: string): Intl.DateTimeFormat {
  if (timeZone !== "") {
    try {
      return new Intl.DateTimeFormat("en-US", {
        ...DATE_TIME_OPTIONS,
        timeZone,
      });
    } catch {
      // An unknown zone: the runtime's own zone, as klinecharts falls back to it.
    }
  }
  return new Intl.DateTimeFormat("en-US", DATE_TIME_OPTIONS);
}

/** The calendar fields of `time` in `timeZone`. */
function dateTimeParts(time: number, timeZone: string): DateTimeParts {
  const parts = dateTimeFormat(timeZone).formatToParts(time);
  const field = (type: DateTimeField) =>
    parts.find((part) => part.type === type)?.value ?? "";
  return {
    year: field("year"),
    month: field("month"),
    day: field("day"),
    hour: field("hour"),
    minute: field("minute"),
    second: field("second"),
    timeZoneName: field("timeZoneName"),
  };
}

/** Capture time in the chart's time zone: "2026-12-22 14:39 GMT+2". */
export function formatCaptionTime(time: number, timeZone: string): string {
  const parts = dateTimeParts(time, timeZone);
  const date = `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}`;
  return parts.timeZoneName === "" ? date : `${date} ${parts.timeZoneName}`;
}

/** The title's parts: symbol, timeframe, chart type and compares; an empty part is left out. */
function captionParts(caption: ScreenshotCaption): string[] {
  return [
    caption.symbol,
    caption.timeframe,
    CHART_TYPE_LABELS[caption.chartType],
    ...(caption.compares.length > 0
      ? [`Compare: ${caption.compares.join(", ")}`]
      : []),
  ].filter((part) => part !== "");
}

/** The caption texts: symbol, timeframe, chart type and compares; the capture time. */
export function captionText(caption: ScreenshotCaption): CaptionText {
  return {
    title: captionParts(caption).join(CAPTION_SEPARATOR),
    time: formatCaptionTime(caption.time, caption.timeZone),
  };
}

/** One line of the caption strip: a text at its left and one at its right ("" for none). */
export type CaptionLine = {
  left: string;
  right: string;
};

/**
 * The title's `parts` in lines at most `maxWidth` wide: a line breaks between parts, and a part
 * wider than a line breaks at its spaces. Only a single word wider than a line is cut with an
 * ellipsis.
 */
function wrapCaptionParts(
  parts: readonly string[],
  maxWidth: number,
  measure: (text: string) => number
): string[] {
  const lines: string[] = [];
  let current = "";
  const add = (piece: string, separator: string) => {
    const joined = current === "" ? piece : `${current}${separator}${piece}`;
    if (measure(joined) <= maxWidth) {
      current = joined;
      return;
    }
    if (current !== "") {
      lines.push(current);
    }
    current = fitCaptionText(piece, maxWidth, measure);
  };
  for (const part of parts) {
    if (measure(part) <= maxWidth) {
      add(part, CAPTION_SEPARATOR);
      continue;
    }
    part
      .split(" ")
      .filter((word) => word !== "")
      .forEach((word, index) =>
        add(word, index === 0 ? CAPTION_SEPARATOR : " ")
      );
  }
  if (current !== "") {
    lines.push(current);
  }
  return lines;
}

/**
 * The caption strip's lines, at most `maxWidth` wide, with `gap` between a line's left and right
 * text. The title and the capture time share one line when both fit. Otherwise the title wraps
 * (`wrapCaptionParts`), so every part stays readable in full, and the time goes at the right of
 * the title's last line when it fits there, else on a line of its own.
 */
export function captionLines(
  caption: ScreenshotCaption,
  maxWidth: number,
  gap: number,
  measure: (text: string) => number
): CaptionLine[] {
  const { title, time } = captionText(caption);
  const fitsBesideTime = (left: string) =>
    (left === "" ? 0 : measure(left) + gap) + measure(time) <= maxWidth;
  if (fitsBesideTime(title)) {
    return [{ left: title, right: time }];
  }
  const titleLines = wrapCaptionParts(captionParts(caption), maxWidth, measure);
  const last = titleLines.pop();
  const lines = titleLines.map((left) => ({ left, right: "" }));
  if (last !== undefined && fitsBesideTime(last)) {
    return [...lines, { left: last, right: time }];
  }
  return [
    ...lines,
    ...(last === undefined ? [] : [{ left: last, right: "" }]),
    { left: "", right: fitCaptionText(time, maxWidth, measure) },
  ];
}

/**
 * `text` cut to `maxWidth` with an ellipsis; "" when not even the ellipsis fits. `measure`
 * returns the drawn width of a text.
 */
export function fitCaptionText(
  text: string,
  maxWidth: number,
  measure: (text: string) => number
): string {
  if (measure(text) <= maxWidth) {
    return text;
  }
  const characters = Array.from(text);
  // The longest prefix whose cut text fits; prefixes of length 0..characters.length - 1.
  let low = 0;
  let high = characters.length - 1;
  let fitting: string | null = null;
  while (low <= high) {
    const middle = Math.floor((low + high) / 2);
    const candidate = characters.slice(0, middle).join("").trimEnd() + ELLIPSIS;
    if (measure(candidate) <= maxWidth) {
      fitting = candidate;
      low = middle + 1;
    } else {
      high = middle - 1;
    }
  }
  return fitting ?? "";
}

/** A file name part: only `[A-Za-z0-9._-]`, no leading or trailing separators. */
function fileNamePart(value: string): string {
  return value
    .replace(/[^A-Za-z0-9._-]+/g, "_")
    .replace(/^[._-]+|[._-]+$/g, "")
    .slice(0, MAX_FILE_NAME_PART)
    .replace(/[._-]+$/, "");
}

/**
 * Download file name: symbol key, timeframe and capture time (chart time zone), for example
 * "EXCHANGE_BASE-QUOTE_SWAP_1H_2026-12-22_14-39-05.png". Only `[A-Za-z0-9._-]`; the key is
 * changed for the file name only.
 */
export function screenshotFileName(
  symbolKey: string,
  timeframe: string,
  time: number,
  timeZone: string
): string {
  const parts = dateTimeParts(time, timeZone);
  const stamp = `${parts.year}-${parts.month}-${parts.day}_${parts.hour}-${parts.minute}-${parts.second}`;
  const name = [fileNamePart(symbolKey) || "chart", fileNamePart(timeframe)]
    .filter((part) => part !== "")
    .join("_");
  return `${name}_${stamp}.png`;
}

/** The chart calls a capture makes. klinecharts' `Chart` has them. */
export type ChartPictureSource = {
  getStyles: () => { crosshair: { show: boolean } };
  setStyles: (styles: { crosshair: { show: boolean } }) => void;
  getOverlays: (
    filter: OverlayFilter
  ) => readonly { id: string; visible: boolean }[];
  overrideOverlay: (override: { id: string; visible: boolean }) => void;
  getConvertPictureUrl: (
    includeOverlay: boolean,
    type: "png",
    backgroundColor: string
  ) => string;
};

/**
 * Resolves once the chart has drawn its last changes: klinecharts lays out in a microtask
 * and paints in the next animation frame, before this frame callback.
 */
export function nextPaint(): Promise<void> {
  return Promise.resolve().then(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => resolve());
      })
  );
}

/** How the chart is drawn for a screenshot. */
export type ChartPictureOptions = {
  /** Colour behind the chart. */
  background: string;
  /** Overlays left out of the picture (`screenshotHiddenOverlays`). */
  hiddenOverlays: readonly OverlayFilter[];
};

/**
 * The chart as drawn, as a PNG data URL on `background`, with drawings and indicators, but
 * without the crosshair and the `hiddenOverlays` (the pointer overlays; the trading groups when
 * they are left out). The crosshair is hidden through its style for the capture, because
 * klinecharts has no call that clears it (`executeAction("onCrosshairChange", {})` puts it on
 * the last bar). Everything hidden comes back right after the capture, also when it fails.
 */
export async function chartPictureUrl(
  chart: ChartPictureSource,
  { background, hiddenOverlays }: ChartPictureOptions,
  waitForPaint: () => Promise<void> = nextPaint
): Promise<string> {
  const crosshairShown = chart.getStyles().crosshair.show;
  const hiddenIds = [
    ...new Set(
      hiddenOverlays
        .flatMap((filter) => chart.getOverlays(filter))
        .filter((overlay) => overlay.visible)
        .map((overlay) => overlay.id)
    ),
  ];

  if (crosshairShown) {
    chart.setStyles({ crosshair: { show: false } });
  }
  hiddenIds.forEach((id) => chart.overrideOverlay({ id, visible: false }));
  try {
    await waitForPaint();
    return chart.getConvertPictureUrl(true, "png", background);
  } finally {
    hiddenIds.forEach((id) => chart.overrideOverlay({ id, visible: true }));
    if (crosshairShown) {
      chart.setStyles({ crosshair: { show: true } });
    }
  }
}

async function decodeImage(url: string): Promise<HTMLImageElement> {
  const image = new Image();
  image.src = url;
  await image.decode();
  return image;
}

/**
 * Marks the element that holds a chart's legend (`legend/ChartLegend.tsx`) over its canvas. A
 * screenshot draws the visible text and filled boxes inside the marked element.
 */
export const CHART_LEGEND_ATTRIBUTE = "data-chart-legend";

/** A rectangle in CSS pixels, relative to the chart's top left. */
export type ScreenshotRect = {
  left: number;
  top: number;
  width: number;
  height: number;
};

/** The chart calls that find the panes a screenshot paints over. klinecharts' `Chart` has them. */
export type ScreenshotPaneSource = Pick<Chart, "getPaneOptions"> & {
  /** The element of a pane: its canvases and price axes. */
  getDom: (paneId: string) => Nullable<PaneElement>;
  /** Without `paneId` the chart's size; with it where the pane sits in the chart. */
  getSize: (
    paneId?: string
  ) => Nullable<Pick<Bounding, "width" | "top" | "height">>;
};

/**
 * The panes whose drawing the page hides, where klinecharts' picture draws them: each one's top
 * and height, across the chart's width. A collapsed pane keeps only its legend, so the pane
 * operations hide its element (`indicators/indicatorOperations.ts`), but klinecharts' picture
 * still draws every pane: its series, last price label and price axis. The screenshot paints
 * these rects with the background, as the page shows them.
 */
export function hiddenPaneRects(chart: ScreenshotPaneSource): ScreenshotRect[] {
  const width = chart.getSize()?.width ?? 0;
  return paneSequence(chart).flatMap((paneId): ScreenshotRect[] => {
    const bounding = chart.getSize(paneId);
    return bounding === null ||
      chart.getDom(paneId)?.style.visibility !== "hidden"
      ? []
      : [{ left: 0, top: bounding.top, width, height: bounding.height }];
  });
}

/** The font of a legend text, from its computed style. */
export type LegendFont = {
  style: string;
  weight: string;
  /** CSS pixels. */
  size: number;
  family: string;
};

/** One line of legend text, where and how the page shows it. */
export type LegendText = {
  text: string;
  /** The line's box. */
  rect: ScreenshotRect;
  /** What the boxes around the text leave visible of it (their overflow clipping). */
  clip: ScreenshotRect;
  /** The box that clips the text ends cut text with "…" (`text-overflow: ellipsis`). */
  ellipsis: boolean;
  font: LegendFont;
  /** The computed text colour; a transparent or missing one is drawn in the theme foreground. */
  color: string;
  /** The opacity of the text's element and of the elements around it, multiplied. */
  opacity: number;
};

/** A filled box of the legend, such as the Status line background behind its rows. */
export type LegendBox = {
  rect: ScreenshotRect;
  clip: ScreenshotRect;
  color: string;
  opacity: number;
};

/** What the legend shows, in page order: its filled boxes and its text lines. */
export type LegendPicture = {
  boxes: readonly LegendBox[];
  texts: readonly LegendText[];
};

export const NO_LEGEND: LegendPicture = { boxes: [], texts: [] };

/** Where the chart picture sits in the screenshot canvas. */
export type LegendFrame = {
  /** Device pixels above the chart picture (the caption strip). */
  top: number;
  /** Device pixels per CSS pixel. */
  ratio: number;
  /** Size of the chart in CSS pixels; legend parts outside it are not drawn. */
  width: number;
  height: number;
};

/** The canvas calls that drawing the legend makes. `CanvasRenderingContext2D` has them. */
export type LegendCanvas = {
  font: string;
  fillStyle: string | CanvasGradient | CanvasPattern;
  globalAlpha: number;
  textAlign: CanvasTextAlign;
  textBaseline: CanvasTextBaseline;
  save: () => void;
  restore: () => void;
  beginPath: () => void;
  rect: (x: number, y: number, width: number, height: number) => void;
  clip: () => void;
  fillRect: (x: number, y: number, width: number, height: number) => void;
  fillText: (text: string, x: number, y: number) => void;
  measureText: (text: string) => { width: number };
};

/** Overflow a cut text may show before "…" is drawn (sub-pixel layout rounding). */
const CLIP_TOLERANCE = 0.5;

function rectRight(rect: ScreenshotRect): number {
  return rect.left + rect.width;
}

function rectBottom(rect: ScreenshotRect): number {
  return rect.top + rect.height;
}

function intersectRects(a: ScreenshotRect, b: ScreenshotRect): ScreenshotRect {
  const left = Math.max(a.left, b.left);
  const top = Math.max(a.top, b.top);
  return {
    left,
    top,
    width: Math.max(0, Math.min(rectRight(a), rectRight(b)) - left),
    height: Math.max(0, Math.min(rectBottom(a), rectBottom(b)) - top),
  };
}

function isEmptyRect(rect: ScreenshotRect): boolean {
  return rect.width <= 0 || rect.height <= 0;
}

/**
 * Draws the legend over the chart picture: its boxes, then each text line at its page offset,
 * in its font and colour (the theme foreground for a transparent one), clipped as the page clips
 * it. A clipped `text-overflow: ellipsis` line ends with "…". Parts outside the chart are not
 * drawn.
 */
export function drawLegend(
  context: LegendCanvas,
  legend: LegendPicture,
  frame: LegendFrame,
  theme: ChartTheme
): void {
  const { ratio } = frame;
  const bounds: ScreenshotRect = {
    left: 0,
    top: 0,
    width: frame.width,
    height: frame.height,
  };
  const x = (value: number) => value * ratio;
  const y = (value: number) => frame.top + value * ratio;

  for (const box of legend.boxes) {
    const area = intersectRects(intersectRects(box.rect, box.clip), bounds);
    if (
      isEmptyRect(area) ||
      box.opacity <= 0 ||
      isTransparentColor(box.color)
    ) {
      continue;
    }
    context.save();
    context.globalAlpha = box.opacity;
    context.fillStyle = box.color;
    context.fillRect(
      x(area.left),
      y(area.top),
      area.width * ratio,
      area.height * ratio
    );
    context.restore();
  }

  for (const line of legend.texts) {
    const area = intersectRects(line.clip, bounds);
    if (
      isEmptyRect(intersectRects(line.rect, area)) ||
      line.opacity <= 0 ||
      line.text.trim() === ""
    ) {
      continue;
    }
    context.save();
    context.beginPath();
    context.rect(
      x(area.left),
      y(area.top),
      area.width * ratio,
      area.height * ratio
    );
    context.clip();
    context.globalAlpha = line.opacity;
    context.font = `${line.font.style} ${line.font.weight} ${line.font.size * ratio}px ${line.font.family}`;
    context.fillStyle = isTransparentColor(line.color)
      ? theme.foreground
      : line.color;
    context.textAlign = "left";
    context.textBaseline = "middle";
    const cut =
      line.ellipsis && rectRight(line.rect) > rectRight(area) + CLIP_TOLERANCE;
    const text = cut
      ? fitCaptionText(
          line.text,
          (rectRight(area) - line.rect.left) * ratio,
          (value) => context.measureText(value).width
        )
      : line.text;
    context.fillText(
      text,
      x(line.rect.left),
      y(line.rect.top + line.rect.height / 2)
    );
    context.restore();
  }
}

/**
 * The legend layer of the chart whose canvas container is `chartElement`: the nearest element
 * marked with `CHART_LEGEND_ATTRIBUTE` around it; `null` without one. A layer found further up
 * belongs to another chart; its rows lie outside this chart and are not drawn.
 */
export function findLegendLayer(chartElement: Element): Element | null {
  for (
    let node = chartElement.parentElement;
    node !== null;
    node = node.parentElement
  ) {
    const layer = node.querySelector(`[${CHART_LEGEND_ATTRIBUTE}]`);
    if (layer !== null) {
      return layer;
    }
  }
  return null;
}

function relativeRect(rect: DOMRect, origin: DOMRect): ScreenshotRect {
  return {
    left: rect.left - origin.left,
    top: rect.top - origin.top,
    width: rect.width,
    height: rect.height,
  };
}

/** How the boxes around an element show it: their clipping and opacity. */
type ElementView = {
  clip: ScreenshotRect;
  ellipsis: boolean;
  opacity: number;
};

/**
 * The view of `element` inside `layer`; `null` for a part of a row's hover actions (a
 * toolbar), which a screenshot leaves out.
 */
function elementView(
  element: Element,
  layer: Element,
  origin: DOMRect
): ElementView | null {
  let clip: ScreenshotRect = {
    left: 0,
    top: 0,
    width: origin.width,
    height: origin.height,
  };
  let ellipsis: boolean | null = null;
  let opacity = 1;
  for (
    let node: Element | null = element;
    node !== null;
    node = node.parentElement
  ) {
    if (node.getAttribute("role") === "toolbar") {
      return null;
    }
    const style = getComputedStyle(node);
    const nodeOpacity = Number.parseFloat(style.opacity);
    opacity *= Number.isFinite(nodeOpacity) ? nodeOpacity : 1;
    if (style.overflowX !== "visible") {
      clip = intersectRects(
        clip,
        relativeRect(node.getBoundingClientRect(), origin)
      );
      ellipsis ??= style.textOverflow === "ellipsis";
    }
    if (node === layer) {
      break;
    }
  }
  return { clip, ellipsis: ellipsis ?? false, opacity };
}

/** `text` as CSS shows it: collapsed white space and the text transform. */
function shownText(text: string, style: CSSStyleDeclaration): string {
  const collapsed = style.whiteSpace.startsWith("pre")
    ? text
    : text.replace(/\s+/g, " ");
  switch (style.textTransform) {
    case "uppercase":
      return collapsed.toUpperCase();
    case "lowercase":
      return collapsed.toLowerCase();
    case "capitalize":
      return collapsed.replace(/(?:^|\s)\p{L}/gu, (start: string) =>
        start.toUpperCase()
      );
    default:
      return collapsed;
  }
}

/** The lines of a text node as the page wraps it, with their boxes. */
function textNodeLines(
  node: Text,
  origin: DOMRect
): { text: string; rect: ScreenshotRect }[] {
  const range = document.createRange();
  range.selectNodeContents(node);
  if (range.getClientRects().length <= 1) {
    return [
      {
        text: node.data,
        rect: relativeRect(range.getBoundingClientRect(), origin),
      },
    ];
  }
  // A wrapped text: a new line starts at the first character below the current line.
  const lines: { text: string; rect: ScreenshotRect }[] = [];
  let start = -1;
  let lineTop = 0;
  const closeLine = (end: number) => {
    range.setStart(node, start);
    range.setEnd(node, end);
    lines.push({
      text: node.data.slice(start, end),
      rect: relativeRect(range.getBoundingClientRect(), origin),
    });
  };
  for (let index = 0; index < node.length; index += 1) {
    range.setStart(node, index);
    range.setEnd(node, index + 1);
    const box = range.getBoundingClientRect();
    if (box.width === 0 && box.height === 0) {
      continue;
    }
    if (start === -1) {
      start = index;
      lineTop = box.top;
    } else if (box.top >= lineTop + box.height / 2) {
      closeLine(index);
      start = index;
      lineTop = box.top;
    }
  }
  if (start !== -1) {
    closeLine(node.length);
  }
  return lines;
}

/**
 * The visible boxes and text lines of the legend `layer`, relative to the chart canvas
 * container `chartElement`, with their computed fonts and theme colours. Rows' hover actions
 * are left out.
 */
export function readLegendPicture(
  layer: Element,
  chartElement: Element
): LegendPicture {
  const origin = chartElement.getBoundingClientRect();
  const boxes: LegendBox[] = [];
  const texts: LegendText[] = [];

  for (const element of [layer, ...Array.from(layer.querySelectorAll("*"))]) {
    const style = getComputedStyle(element);
    if (
      style.visibility !== "visible" ||
      isTransparentColor(style.backgroundColor)
    ) {
      continue;
    }
    const rect = relativeRect(element.getBoundingClientRect(), origin);
    const view = isEmptyRect(rect) ? null : elementView(element, layer, origin);
    if (view !== null) {
      boxes.push({
        rect,
        clip: view.clip,
        color: style.backgroundColor,
        opacity: view.opacity,
      });
    }
  }

  const walker = document.createTreeWalker(layer, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    const element = node.parentElement;
    if (
      !(node instanceof Text) ||
      element === null ||
      node.data.trim() === ""
    ) {
      continue;
    }
    const style = getComputedStyle(element);
    const view =
      style.visibility === "visible"
        ? elementView(element, layer, origin)
        : null;
    if (view === null) {
      continue;
    }
    const font: LegendFont = {
      style: style.fontStyle,
      weight: style.fontWeight,
      size: Number.parseFloat(style.fontSize) || 12,
      family: style.fontFamily,
    };
    for (const line of textNodeLines(node, origin)) {
      if (isEmptyRect(line.rect)) {
        continue;
      }
      texts.push({
        text: shownText(line.text, style),
        rect: line.rect,
        clip: view.clip,
        ellipsis: view.ellipsis,
        font,
        color: style.color,
        opacity: view.opacity,
      });
    }
  }
  return { boxes, texts };
}

/**
 * The screenshot canvas: the caption strip (background, foreground text, a border line
 * below it) above the chart image, with the `hiddenPanes` painted with the background and the
 * legend drawn over the image. `ratio` is the image's device pixels per CSS pixel.
 */
function composeScreenshot(
  image: HTMLImageElement,
  caption: ScreenshotCaption,
  theme: ChartTheme,
  ratio: number,
  hiddenPanes: readonly ScreenshotRect[],
  legend: LegendPicture
): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d");
  if (context === null) {
    throw new Error("The browser cannot draw the screenshot.");
  }
  const line = Math.max(1, Math.round(ratio));
  const padding = CAPTION_PADDING * ratio;
  const lineHeight = CAPTION_LINE_HEIGHT * ratio;
  const font = `${CAPTION_FONT_SIZE * ratio}px ${theme.fontFamily}`;
  const measure = (text: string) => context.measureText(text).width;
  canvas.width = image.naturalWidth;
  // The caption's lines set the strip's height. Setting the canvas size resets the font, so it
  // is set again before the caption is drawn.
  context.font = font;
  const lines = captionLines(
    caption,
    canvas.width - 2 * padding,
    padding,
    measure
  );
  const strip = Math.round(
    (lines.length * CAPTION_LINE_HEIGHT + 2 * CAPTION_PADDING_Y) * ratio
  );
  canvas.height = image.naturalHeight + strip;

  context.fillStyle = theme.background;
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(image, 0, strip);
  hiddenPanes.forEach((rect) => {
    context.fillRect(
      rect.left * ratio,
      strip + rect.top * ratio,
      rect.width * ratio,
      rect.height * ratio
    );
  });
  drawLegend(
    context,
    legend,
    {
      top: strip,
      ratio,
      width: image.naturalWidth / ratio,
      height: image.naturalHeight / ratio,
    },
    theme
  );
  context.fillStyle = theme.border;
  context.fillRect(0, strip - line, canvas.width, line);

  context.font = font;
  context.textBaseline = "middle";
  context.fillStyle = theme.foreground;
  // The lines are centred above the border line, so a single line keeps its old place.
  const firstMiddle = (strip - line - (lines.length - 1) * lineHeight) / 2;
  lines.forEach(({ left, right }, index) => {
    const middle = firstMiddle + index * lineHeight;
    context.textAlign = "right";
    context.fillText(right, canvas.width - padding, middle);
    context.textAlign = "left";
    context.fillText(left, padding, middle);
  });
  return canvas;
}

function canvasToPngBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob === null) {
        reject(new Error("The browser could not encode the screenshot."));
      } else {
        resolve(blob);
      }
    }, "image/png");
  });
}

/** What a screenshot includes besides the chart canvas. */
export type ScreenshotOptions = {
  /** Display "Orders and positions on screenshots": the trading overlays are drawn. */
  tradingOnScreenshots: boolean;
};

/**
 * The screenshot as a PNG: the chart as drawn (`chartPictureUrl`) on the theme background,
 * without the panes the page hides (`hiddenPaneRects`), with its legend rows over it (both read
 * when the capture starts), under a caption strip.
 */
export async function captureChart(
  chart: Chart,
  caption: ScreenshotCaption,
  theme: ChartTheme,
  { tradingOnScreenshots }: ScreenshotOptions
): Promise<Blob> {
  const chartElement = chart.getDom();
  const layer = chartElement === null ? null : findLegendLayer(chartElement);
  const legend =
    chartElement === null || layer === null
      ? NO_LEGEND
      : readLegendPicture(layer, chartElement);
  const hiddenPanes = hiddenPaneRects(chart);
  const url = await chartPictureUrl(chart, {
    background: theme.background,
    hiddenOverlays: screenshotHiddenOverlays(tradingOnScreenshots),
  });
  const image = await decodeImage(url);
  const width = chart.getSize()?.width ?? 0;
  const ratio =
    width > 0 ? image.naturalWidth / width : window.devicePixelRatio || 1;
  return canvasToPngBlob(
    composeScreenshot(image, caption, theme, ratio, hiddenPanes, legend)
  );
}

/** Saves the PNG through a download link. */
export function downloadScreenshot(png: Blob, fileName: string): void {
  const url = URL.createObjectURL(png);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.rel = "noopener";
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), DOWNLOAD_URL_LIFETIME_MS);
}

/**
 * Whether the browser can put an image on the clipboard: the clipboard API exists only in
 * secure contexts, and `ClipboardItem` is missing in older browsers.
 */
export function canCopyImage(): boolean {
  return (
    typeof navigator !== "undefined" &&
    "clipboard" in navigator &&
    typeof navigator.clipboard.write === "function" &&
    typeof ClipboardItem === "function"
  );
}

/**
 * Puts the PNG on the clipboard. Call it synchronously in the click or key handler, with the
 * capture still running: the `ClipboardItem` takes the promise, so WebKit still sees the
 * user activation when the image is ready.
 */
export function copyScreenshot(png: Promise<Blob>): Promise<void> {
  return navigator.clipboard.write([new ClipboardItem({ "image/png": png })]);
}

/** The browser tab "Open in new tab" shows the screenshot in. `Window` has these members. */
export type ScreenshotTab = {
  location: { replace: (url: string) => void };
  close: () => void;
};

/**
 * Opens an empty tab for the screenshot; `null` when the browser blocks it. Call it
 * synchronously in the click: a tab opened after the capture would be blocked as a pop-up.
 */
export function openScreenshotTab(): ScreenshotTab | null {
  return window.open("", "_blank");
}

/**
 * Shows the PNG in `tab` once the capture is done. A failed capture closes the tab again; a
 * blocked tab (`null`) fails. The tab keeps the image's object URL while the chart page is open,
 * so it can be reloaded and saved.
 */
export async function showScreenshotInTab(
  png: Promise<Blob>,
  tab: ScreenshotTab | null,
  createObjectUrl: (blob: Blob) => string = (blob) => URL.createObjectURL(blob)
): Promise<void> {
  if (tab === null) {
    throw new Error("The browser blocked the new tab.");
  }
  try {
    tab.location.replace(createObjectUrl(await png));
  } catch (error) {
    tab.close();
    throw error;
  }
}

/** The snapshot rows' shortcuts in the chart's shortcut table (TradingView's keys). */
export const SCREENSHOT_SHORTCUTS = {
  download: "download_image",
  copy: "copy_image",
} as const satisfies Record<string, ChartShortcutId>;

/** What the snapshot menu does with the image. */
export type ScreenshotAction = "download" | "copy" | "open";

const SCREENSHOT_MESSAGES: Readonly<
  Record<ScreenshotAction, { done: string; failed: string }>
> = {
  download: {
    done: "Chart image saved",
    failed: "Could not save the chart image",
  },
  copy: {
    done: "Chart image copied",
    failed: "Could not copy the chart image",
  },
  open: {
    done: "Chart image opened in a new tab",
    failed: "Could not open the chart image",
  },
};

function screenshotDone(action: ScreenshotAction): ChartScreenshotOutcome {
  const message = SCREENSHOT_MESSAGES[action].done;
  switch (action) {
    case "download":
      return { kind: "saved", message };
    case "copy":
      return { kind: "copied", message };
    case "open":
      return { kind: "opened", message };
  }
}

/**
 * Runs a snapshot action and says what it did. `run` starts it synchronously (a copy or a new
 * tab needs the user's click or key) and returns `null` when nothing started, such as while
 * another capture runs; the outcome is then `null` too. A throw or a rejection is a failure,
 * with the error's text.
 */
export async function screenshotOutcome(
  action: ScreenshotAction,
  run: () => Promise<void> | null
): Promise<ChartScreenshotOutcome | null> {
  try {
    const running = run();
    if (running === null) {
      return null;
    }
    await running;
    return screenshotDone(action);
  } catch (error) {
    return {
      kind: "failed",
      message: SCREENSHOT_MESSAGES[action].failed,
      error:
        error instanceof Error && error.message !== "" ? error.message : null,
    };
  }
}
