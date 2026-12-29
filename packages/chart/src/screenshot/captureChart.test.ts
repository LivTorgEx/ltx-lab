import assert from "node:assert/strict";
import { test } from "node:test";

import type { OverlayFilter } from "klinecharts";

import { resolveShortcut, type ShortcutKeyEvent } from "../constants/shortcuts";
import { DEFAULT_CHART_THEME } from "../display/chartTheme";
import {
  TRADING_OVERLAY_GROUPS,
  type TradingOverlayGroup,
} from "../display/displayGroups";
import {
  EMPTY_DISPLAY_REGISTRY,
  registerDisplayItem,
  type DisplayItemId,
} from "../display/displayItems";
import {
  SCREENSHOT_DISPLAY_ROW,
  SCREENSHOT_SHORTCUTS,
  captionLines,
  captionText,
  chartPictureUrl,
  drawLegend,
  fitCaptionText,
  formatCaptionTime,
  hiddenPaneRects,
  screenshotDisplayRowShown,
  screenshotFileName,
  screenshotHiddenOverlays,
  screenshotOutcome,
  showScreenshotInTab,
  type ChartPictureSource,
  type LegendCanvas,
  type LegendFrame,
  type LegendText,
  type ScreenshotCaption,
  type ScreenshotPaneSource,
  type ScreenshotTab,
} from "./captureChart";

/** 2026-12-22 12:39:05 UTC. */
const TIME = Date.UTC(2026, 11, 22, 12, 39, 5);

const CAPTION: ScreenshotCaption = {
  symbol: "BASE-QUOTE",
  timeframe: "1H",
  chartType: "candles",
  compares: [],
  time: TIME,
  timeZone: "UTC",
};

test("caption: symbol, timeframe and chart type, then the time in the chart zone", () => {
  assert.deepEqual(captionText(CAPTION), {
    title: "BASE-QUOTE · 1H · Candles",
    time: "2026-12-22 12:39 UTC",
  });
});

test("caption names Heikin Ashi and lists the compares in order", () => {
  assert.equal(
    captionText({
      ...CAPTION,
      chartType: "heikin_ashi",
      compares: ["ALT-QUOTE", "OTHER-QUOTE"],
    }).title,
    "BASE-QUOTE · 1H · Heikin Ashi · Compare: ALT-QUOTE, OTHER-QUOTE"
  );
});

test("caption leaves out an empty symbol", () => {
  assert.equal(
    captionText({ ...CAPTION, symbol: "", chartType: "line" }).title,
    "1H · Line"
  );
});

test("caption time follows the chart's time zone, 24-hour clock", () => {
  assert.equal(
    formatCaptionTime(TIME, "Europe/Kyiv"),
    "2026-12-22 14:39 GMT+2"
  );
  assert.equal(
    formatCaptionTime(Date.UTC(2026, 11, 22, 5, 0), "America/New_York"),
    "2026-12-22 00:00 EST"
  );
  assert.equal(
    formatCaptionTime(TIME, "Asia/Kolkata"),
    "2026-12-22 18:09 GMT+5:30"
  );
});

test("an unknown time zone falls back to the runtime's zone", () => {
  const runtime = Intl.DateTimeFormat().resolvedOptions().timeZone;
  assert.equal(
    formatCaptionTime(TIME, "Not/AZone"),
    formatCaptionTime(TIME, runtime)
  );
  assert.equal(formatCaptionTime(TIME, ""), formatCaptionTime(TIME, runtime));
});

test("file name: symbol key, timeframe and time, only [A-Za-z0-9._-]", () => {
  assert.equal(
    screenshotFileName("EXCHANGE#BASE-QUOTE#SWAP", "1H", TIME, "UTC"),
    "EXCHANGE_BASE-QUOTE_SWAP_1H_2026-12-22_12-39-05.png"
  );
  assert.equal(
    screenshotFileName("EXCHANGE#BASE-QUOTE#SWAP", "1H", TIME, "Europe/Kyiv"),
    "EXCHANGE_BASE-QUOTE_SWAP_1H_2026-12-22_14-39-05.png"
  );
  const name = screenshotFileName(
    '../ex change#bäse/quote:*?"<>|#swap ',
    "15m",
    TIME,
    "UTC"
  );
  assert.equal(name, "ex_change_b_se_quote_swap_15m_2026-12-22_12-39-05.png");
  assert.match(name, /^[A-Za-z0-9._-]+$/);
});

test("file name without a usable symbol key starts with 'chart'", () => {
  assert.equal(
    screenshotFileName("###", "1D", TIME, "UTC"),
    "chart_1D_2026-12-22_12-39-05.png"
  );
  assert.equal(
    screenshotFileName("", "", TIME, "UTC"),
    "chart_2026-12-22_12-39-05.png"
  );
});

test("file name parts are capped at 80 characters", () => {
  const name = screenshotFileName("A".repeat(300), "1H", TIME, "UTC");
  assert.equal(name, `${"A".repeat(80)}_1H_2026-12-22_12-39-05.png`);
});

/** One unit per character. */
const width = (text: string) => Array.from(text).length;

test("caption text that fits stays whole", () => {
  assert.equal(fitCaptionText("BASE · 1H", 9, width), "BASE · 1H");
});

test("caption text that does not fit is cut with an ellipsis", () => {
  assert.equal(fitCaptionText("BASE-QUOTE · 1H", 8, width), "BASE-QU…");
  // No space before the ellipsis.
  assert.equal(fitCaptionText("BASE · 1H · Candles", 8, width), "BASE ·…");
  assert.equal(fitCaptionText("BASE", 1, width), "…");
});

test("caption text is empty when not even the ellipsis fits", () => {
  assert.equal(fitCaptionText("BASE", 0, width), "");
  assert.equal(fitCaptionText("BASE", -10, width), "");
});

/** The time text of `CAPTION`: 20 characters. */
const CAPTION_TIME = "2026-12-22 12:39 UTC";

const COMPARED: ScreenshotCaption = {
  ...CAPTION,
  compares: ["ALT-QUOTE"],
};

test("caption lines: title and time share one line when both fit", () => {
  // "BASE-QUOTE · 1H · Candles" (25) + gap 2 + time (20).
  assert.deepEqual(captionLines(CAPTION, 47, 2, width), [
    { left: "BASE-QUOTE · 1H · Candles", right: CAPTION_TIME },
  ]);
});

test("caption lines: a title too long beside the time keeps its compare whole", () => {
  // "BASE-QUOTE · 1H · Candles · Compare: ALT-QUOTE" is 46 wide: it fits a line alone.
  assert.deepEqual(captionLines(COMPARED, 50, 2, width), [
    { left: "BASE-QUOTE · 1H · Candles · Compare: ALT-QUOTE", right: "" },
    { left: "", right: CAPTION_TIME },
  ]);
});

test("caption lines: the title wraps between its parts, the time joins the last line", () => {
  assert.deepEqual(captionLines(COMPARED, 40, 2, width), [
    { left: "BASE-QUOTE · 1H · Candles", right: "" },
    { left: "Compare: ALT-QUOTE", right: CAPTION_TIME },
  ]);
});

test("caption lines: a part wider than a line wraps at its spaces", () => {
  const lines = captionLines(
    { ...CAPTION, compares: ["ALT-QUOTE", "OTHER-QUOTE", "THIRD-QUOTE"] },
    25,
    2,
    width
  );
  assert.deepEqual(lines, [
    { left: "BASE-QUOTE · 1H · Candles", right: "" },
    { left: "Compare: ALT-QUOTE,", right: "" },
    { left: "OTHER-QUOTE, THIRD-QUOTE", right: "" },
    { left: "", right: CAPTION_TIME },
  ]);
  // Every name is there in full.
  const text = lines.map((line) => line.left).join(" ");
  ["BASE-QUOTE", "ALT-QUOTE", "OTHER-QUOTE", "THIRD-QUOTE"].forEach((name) =>
    assert.ok(text.includes(name), name)
  );
});

test("caption lines: only a word wider than the whole line is cut", () => {
  assert.deepEqual(
    captionLines({ ...CAPTION, symbol: "VERY-LONG-BASE-QUOTE" }, 12, 2, width),
    [
      { left: "VERY-LONG-B…", right: "" },
      { left: "1H · Candles", right: "" },
      { left: "", right: "2026-12-22…" },
    ]
  );
});

type Call =
  | { kind: "setStyles"; show: boolean }
  | { kind: "overrideOverlay"; id: string; visible: boolean }
  | { kind: "paint" }
  | { kind: "capture"; background: string };

type FakeOverlay = {
  id: string;
  name: string;
  visible: boolean;
  groupId?: string;
};

type FakeChart = ChartPictureSource & { calls: Call[] };

function fakeChart(
  overlays: FakeOverlay[],
  crosshairShown = true,
  failCapture = false
): FakeChart {
  const calls: Call[] = [];
  let show = crosshairShown;
  // klinecharts' rule: an id filter matches the id only; otherwise group and name.
  const matches = (overlay: FakeOverlay, filter: OverlayFilter) =>
    filter.id !== undefined
      ? filter.id === overlay.id
      : (filter.groupId === undefined || filter.groupId === overlay.groupId) &&
        (filter.name === undefined || filter.name === overlay.name);
  return {
    calls,
    getStyles: () => ({ crosshair: { show } }),
    setStyles: (styles) => {
      show = styles.crosshair.show;
      calls.push({ kind: "setStyles", show });
    },
    getOverlays: (filter) =>
      overlays.filter((overlay) => matches(overlay, filter)),
    overrideOverlay: ({ id, visible }) => {
      overlays
        .filter((overlay) => overlay.id === id)
        .forEach((overlay) => {
          overlay.visible = visible;
        });
      calls.push({ kind: "overrideOverlay", id, visible });
    },
    getConvertPictureUrl: (includeOverlay, type, background) => {
      assert.equal(includeOverlay, true);
      assert.equal(type, "png");
      calls.push({ kind: "capture", background });
      if (failCapture) {
        throw new Error("capture failed");
      }
      return "data:image/png;base64,AAAA";
    },
  };
}

/** The picture options of a screenshot with or without the trading overlays. */
function picture(tradingOnScreenshots: boolean) {
  return {
    background: "#000000",
    hiddenOverlays: screenshotHiddenOverlays(tradingOnScreenshots),
  };
}

test("capture hides the crosshair and the pointer overlays, waits a paint, then restores them", async () => {
  const overlays: FakeOverlay[] = [
    {
      id: "synced-crosshair-vertical-line",
      name: "verticalStraightLine",
      visible: true,
    },
    {
      id: "synced-crosshair-horizontal-line",
      name: "horizontalStraightLine",
      visible: true,
    },
    { id: "quickAddButton_hover", name: "quickAddButton", visible: true },
    { id: "drawing-1", name: "verticalStraightLine", visible: true },
    { id: "position_1", name: "positionFilled", visible: true },
  ];
  const chart = fakeChart(overlays);
  const url = await chartPictureUrl(chart, picture(true), async () => {
    chart.calls.push({ kind: "paint" });
  });

  assert.equal(url, "data:image/png;base64,AAAA");
  assert.deepEqual(chart.calls, [
    { kind: "setStyles", show: false },
    {
      kind: "overrideOverlay",
      id: "synced-crosshair-vertical-line",
      visible: false,
    },
    {
      kind: "overrideOverlay",
      id: "synced-crosshair-horizontal-line",
      visible: false,
    },
    { kind: "overrideOverlay", id: "quickAddButton_hover", visible: false },
    { kind: "paint" },
    { kind: "capture", background: "#000000" },
    {
      kind: "overrideOverlay",
      id: "synced-crosshair-vertical-line",
      visible: true,
    },
    {
      kind: "overrideOverlay",
      id: "synced-crosshair-horizontal-line",
      visible: true,
    },
    { kind: "overrideOverlay", id: "quickAddButton_hover", visible: true },
    { kind: "setStyles", show: true },
  ]);
  // Drawings and trading overlays were never touched.
  assert.ok(overlays.every((overlay) => overlay.visible));
});

test("capture leaves a hidden crosshair and hidden overlays hidden", async () => {
  const overlays: FakeOverlay[] = [
    { id: "quickAddButton_hover", name: "quickAddButton", visible: false },
  ];
  const chart = fakeChart(overlays, false);
  await chartPictureUrl(chart, picture(true), async () => {
    chart.calls.push({ kind: "paint" });
  });

  assert.deepEqual(chart.calls, [
    { kind: "paint" },
    { kind: "capture", background: "#000000" },
  ]);
  assert.equal(overlays[0]?.visible, false);
});

test("a failed capture still restores the crosshair and the overlays", async () => {
  const overlays: FakeOverlay[] = [
    { id: "quickAddButton_hover", name: "quickAddButton", visible: true },
  ];
  const chart = fakeChart(overlays, true, true);
  await assert.rejects(
    chartPictureUrl(chart, picture(true), async () => undefined),
    /capture failed/
  );

  assert.equal(chart.getStyles().crosshair.show, true);
  assert.equal(overlays[0]?.visible, true);
});

test("a failed paint wait restores before rejecting, without capturing", async () => {
  const overlays: FakeOverlay[] = [
    { id: "quickAddButton_hover", name: "quickAddButton", visible: true },
  ];
  const chart = fakeChart(overlays);
  await assert.rejects(
    chartPictureUrl(chart, picture(true), async () => {
      throw new Error("chart removed");
    }),
    /chart removed/
  );

  assert.ok(chart.calls.every((call) => call.kind !== "capture"));
  assert.equal(chart.getStyles().crosshair.show, true);
  assert.equal(overlays[0]?.visible, true);
});

/** One overlay of every trading group, plus a drawing and a pointer overlay. */
function tradingOverlays(): FakeOverlay[] {
  const groups: readonly TradingOverlayGroup[] = Object.values(
    TRADING_OVERLAY_GROUPS
  );
  return [
    ...groups.map((groupId) => ({
      id: `trading-${groupId}`,
      name: "tradeOrder",
      groupId,
      visible: true,
    })),
    { id: "drawing-1", name: "segment", groupId: "drawings", visible: true },
    { id: "quickAddButton_hover", name: "quickAddButton", visible: true },
  ];
}

test("with Orders and positions on screenshots off, every trading group is hidden for the capture and shown again", async () => {
  const overlays = tradingOverlays();
  const chart = fakeChart(overlays, false);
  const shownAtCapture: string[] = [];
  await chartPictureUrl(chart, picture(false), async () => {
    shownAtCapture.push(
      ...overlays
        .filter((overlay) => overlay.visible)
        .map((overlay) => overlay.id)
    );
  });

  // Only the drawing is drawn; every trading group and the pointer overlay are left out.
  assert.deepEqual(shownAtCapture, ["drawing-1"]);
  assert.ok(overlays.every((overlay) => overlay.visible));
});

test("with Orders and positions on screenshots on, the trading overlays stay in the capture", async () => {
  const overlays = tradingOverlays();
  const chart = fakeChart(overlays, false);
  const shownAtCapture: string[] = [];
  await chartPictureUrl(chart, picture(true), async () => {
    shownAtCapture.push(
      ...overlays
        .filter((overlay) => overlay.visible)
        .map((overlay) => overlay.id)
    );
  });

  assert.deepEqual(
    shownAtCapture,
    overlays
      .filter((overlay) => overlay.name !== "quickAddButton")
      .map((overlay) => overlay.id)
  );
});

test("a trading overlay hidden before the capture stays hidden after it", async () => {
  const overlays: FakeOverlay[] = [
    {
      id: "order-1",
      name: "tradeOrder",
      groupId: TRADING_OVERLAY_GROUPS.openOrders,
      visible: false,
    },
    {
      id: "position-1",
      name: "tradePosition",
      groupId: TRADING_OVERLAY_GROUPS.positions,
      visible: true,
    },
  ];
  const chart = fakeChart(overlays, false);
  await chartPictureUrl(chart, picture(false), async () => undefined);

  assert.equal(overlays[0]?.visible, false);
  assert.equal(overlays[1]?.visible, true);
  assert.ok(
    chart.calls.every(
      (call) => call.kind !== "overrideOverlay" || call.id !== "order-1"
    )
  );
});

type FakePane = {
  id: string;
  top: number;
  height: number;
  /** The pane element's `style.visibility`: "hidden" while the pane is collapsed. */
  visibility: string;
};

const CHART_WIDTH = 788;

/** A chart whose panes sit at `top`, with their elements hidden as the pane operations hide them. */
function paneChart(panes: readonly FakePane[]): ScreenshotPaneSource {
  const find = (paneId?: string) => panes.find((pane) => pane.id === paneId);
  return {
    getPaneOptions: () =>
      panes.map(({ id, height, visibility }, order) => ({
        id,
        height,
        minHeight: 46,
        dragEnabled: true,
        order,
        state: visibility === "hidden" ? "minimize" : "normal",
      })),
    getDom: (paneId) => {
      const pane = find(paneId);
      return pane === undefined
        ? null
        : { style: { visibility: pane.visibility } };
    },
    getSize: (paneId) => {
      if (paneId === undefined) {
        return { width: CHART_WIDTH, top: 0, height: 403 };
      }
      const pane = find(paneId);
      return pane === undefined
        ? null
        : { width: CHART_WIDTH, top: pane.top, height: pane.height };
    },
  };
}

test("a collapsed pane is painted over across the chart width, where its drawing sits; shown panes and the time axis stay", () => {
  const chart = paneChart([
    { id: "candle_pane", top: 0, height: 46, visibility: "hidden" },
    { id: "pane_rsi", top: 47, height: 326, visibility: "" },
    { id: "x_axis_pane", top: 373, height: 30, visibility: "" },
  ]);

  assert.deepEqual(hiddenPaneRects(chart), [
    { left: 0, top: 0, width: CHART_WIDTH, height: 46 },
  ]);
});

test("every collapsed pane is painted over; with every pane shown the picture stays whole", () => {
  assert.deepEqual(
    hiddenPaneRects(
      paneChart([
        { id: "candle_pane", top: 0, height: 311, visibility: "" },
        { id: "pane_rsi", top: 312, height: 46, visibility: "hidden" },
        { id: "pane_macd", top: 359, height: 46, visibility: "hidden" },
      ])
    ),
    [
      { left: 0, top: 312, width: CHART_WIDTH, height: 46 },
      { left: 0, top: 359, width: CHART_WIDTH, height: 46 },
    ]
  );
  assert.deepEqual(
    hiddenPaneRects(
      paneChart([
        { id: "candle_pane", top: 0, height: 326, visibility: "" },
        { id: "pane_rsi", top: 327, height: 46, visibility: "" },
      ])
    ),
    []
  );
});

function registryOf(ids: readonly DisplayItemId[]) {
  return ids.reduce(
    (registry, id, index) =>
      registerDisplayItem(registry, id, `layer-${index}`, {
        disabledReason: null,
        disabledOptions: [],
      }),
    EMPTY_DISPLAY_REGISTRY
  );
}

test("the screenshot Display row shows while the chart draws orders or positions", () => {
  assert.equal(screenshotDisplayRowShown(registryOf(["open_orders"])), true);
  assert.equal(
    screenshotDisplayRowShown(registryOf(["order_book", "historical_orders"])),
    true
  );
  assert.equal(screenshotDisplayRowShown(registryOf(["tp_sl"])), true);
});

test("the screenshot Display row is not offered without a trading layer", () => {
  assert.equal(screenshotDisplayRowShown(EMPTY_DISPLAY_REGISTRY), false);
  assert.equal(
    screenshotDisplayRowShown(
      registryOf(["order_book", "price_alerts", "countdown"])
    ),
    false
  );
  // Its own registration does not keep it shown.
  assert.equal(
    screenshotDisplayRowShown(registryOf([SCREENSHOT_DISPLAY_ROW])),
    false
  );
});

type CanvasCall =
  | {
      kind: "fillText";
      text: string;
      x: number;
      y: number;
      font: string;
      fillStyle: string;
      globalAlpha: number;
      clip: readonly number[] | null;
    }
  | {
      kind: "fillRect";
      x: number;
      y: number;
      width: number;
      height: number;
      fillStyle: string;
    };

type FakeCanvas = LegendCanvas & { calls: CanvasCall[] };

/** A canvas that records what is drawn; text is 1 unit per character per device pixel of font size / 2. */
function fakeCanvas(): FakeCanvas {
  const calls: CanvasCall[] = [];
  let pendingRect: number[] | null = null;
  let clip: readonly number[] | null = null;
  const saved: (readonly number[] | null)[] = [];
  const canvas: FakeCanvas = {
    calls,
    font: "",
    fillStyle: "",
    globalAlpha: 1,
    textAlign: "start",
    textBaseline: "alphabetic",
    save: () => {
      saved.push(clip);
    },
    restore: () => {
      clip = saved.pop() ?? null;
      canvas.globalAlpha = 1;
    },
    beginPath: () => {
      pendingRect = null;
    },
    rect: (x, y, width, height) => {
      pendingRect = [x, y, width, height];
    },
    clip: () => {
      clip = pendingRect;
    },
    fillRect: (x, y, width, height) => {
      calls.push({
        kind: "fillRect",
        x,
        y,
        width,
        height,
        fillStyle: String(canvas.fillStyle),
      });
    },
    fillText: (text, x, y) => {
      calls.push({
        kind: "fillText",
        text,
        x,
        y,
        font: canvas.font,
        fillStyle: String(canvas.fillStyle),
        globalAlpha: canvas.globalAlpha,
        clip,
      });
    },
    measureText: (text) => ({ width: Array.from(text).length * 10 }),
  };
  return canvas;
}

/** A 400 x 300 CSS-pixel chart at 2 device pixels per CSS pixel, under a 56-pixel caption. */
const FRAME: LegendFrame = { top: 56, ratio: 2, width: 400, height: 300 };

const WHOLE_CHART = { left: 0, top: 0, width: 400, height: 300 };

function legendText(
  text: string,
  left: number,
  top: number,
  overrides: Partial<LegendText> = {}
): LegendText {
  return {
    text,
    rect: { left, top, width: Array.from(text).length * 5, height: 16 },
    clip: WHOLE_CHART,
    ellipsis: false,
    font: { style: "normal", weight: "500", size: 12, family: "Inter" },
    color: "rgb(240, 240, 240)",
    opacity: 1,
    ...overrides,
  };
}

function drawnTexts(canvas: FakeCanvas) {
  return canvas.calls.flatMap((call) =>
    call.kind === "fillText" ? [call] : []
  );
}

test("legend rows are drawn at their page offsets below the caption, in their font and colour", () => {
  const canvas = fakeCanvas();
  drawLegend(
    canvas,
    {
      boxes: [],
      texts: [
        legendText("BASE-QUOTE", 8, 4),
        legendText("O", 90, 4, { color: "rgb(52, 211, 153)" }),
        legendText("RSI 14", 8, 210, {
          font: { style: "italic", weight: "400", size: 11, family: "Inter" },
        }),
      ],
    },
    FRAME,
    DEFAULT_CHART_THEME
  );

  const texts = drawnTexts(canvas);
  assert.deepEqual(
    texts.map(({ text, x, y, font, fillStyle }) => ({
      text,
      x,
      y,
      font,
      fillStyle,
    })),
    [
      // x = left * 2; y = 56 + (top + height / 2) * 2.
      {
        text: "BASE-QUOTE",
        x: 16,
        y: 80,
        font: "normal 500 24px Inter",
        fillStyle: "rgb(240, 240, 240)",
      },
      {
        text: "O",
        x: 180,
        y: 80,
        font: "normal 500 24px Inter",
        fillStyle: "rgb(52, 211, 153)",
      },
      {
        text: "RSI 14",
        x: 16,
        y: 492,
        font: "italic 400 22px Inter",
        fillStyle: "rgb(240, 240, 240)",
      },
    ]
  );
  // Each text is clipped to the chart picture.
  assert.ok(texts.every((call) => call.clip?.join() === "0,56,800,600"));
});

test("a legend text without its own colour is drawn in the theme foreground", () => {
  const canvas = fakeCanvas();
  drawLegend(
    canvas,
    {
      boxes: [],
      texts: [
        legendText("Vol", 8, 24, { color: "" }),
        legendText("1.2K", 40, 24, { color: "rgba(0, 0, 0, 0)" }),
      ],
    },
    FRAME,
    DEFAULT_CHART_THEME
  );

  assert.deepEqual(
    drawnTexts(canvas).map((call) => call.fillStyle),
    [DEFAULT_CHART_THEME.foreground, DEFAULT_CHART_THEME.foreground]
  );
});

test("a cut legend text ends with an ellipsis inside its box, as the page shows it", () => {
  const canvas = fakeCanvas();
  const box = { left: 8, top: 4, width: 30, height: 16 };
  drawLegend(
    canvas,
    {
      boxes: [],
      texts: [
        // 12 characters, 60 CSS pixels wide, in a 30-pixel truncating box.
        legendText("LONGSYMBOLXY", 8, 4, { clip: box, ellipsis: true }),
        // The same text in a box that clips without an ellipsis.
        legendText("LONGSYMBOLXY", 8, 30, {
          clip: { ...box, top: 30 },
          ellipsis: false,
        }),
      ],
    },
    FRAME,
    DEFAULT_CHART_THEME
  );

  const [cut, clipped] = drawnTexts(canvas);
  // 30 CSS pixels = 60 device pixels = 6 measured characters including the ellipsis.
  assert.equal(cut?.text, "LONGS…");
  assert.equal(cut?.clip?.join(), "16,64,60,32");
  assert.equal(clipped?.text, "LONGSYMBOLXY");
  assert.equal(clipped?.clip?.join(), "16,116,60,32");
});

test("legend parts outside the chart, hidden by opacity or blank are not drawn", () => {
  const canvas = fakeCanvas();
  drawLegend(
    canvas,
    {
      boxes: [
        {
          rect: { left: 500, top: 4, width: 100, height: 20 },
          clip: { left: 0, top: 0, width: 1000, height: 300 },
          color: "rgb(3, 7, 18)",
          opacity: 1,
        },
      ],
      texts: [
        // Another chart's legend to the right of this one.
        legendText("OTHER", 420, 4, {
          clip: { left: 0, top: 0, width: 1000, height: 300 },
        }),
        legendText("FADED", 8, 4, { opacity: 0 }),
        legendText("   ", 8, 24),
        legendText("SHOWN", 8, 44),
      ],
    },
    FRAME,
    DEFAULT_CHART_THEME
  );

  assert.deepEqual(
    canvas.calls.map((call) =>
      call.kind === "fillText" ? call.text : call.kind
    ),
    ["SHOWN"]
  );
});

test("a legend box is filled behind the rows, clipped to the chart and drawn with its opacity", () => {
  const canvas = fakeCanvas();
  drawLegend(
    canvas,
    {
      boxes: [
        {
          rect: { left: 4, top: 2, width: 500, height: 40 },
          clip: { left: 0, top: 0, width: 1000, height: 1000 },
          color: "rgba(3, 7, 18, 0.5)",
          opacity: 1,
        },
        {
          rect: { left: 4, top: 50, width: 40, height: 20 },
          clip: WHOLE_CHART,
          color: "transparent",
          opacity: 1,
        },
      ],
      texts: [legendText("BASE-QUOTE", 8, 4)],
    },
    FRAME,
    DEFAULT_CHART_THEME
  );

  assert.deepEqual(canvas.calls[0], {
    kind: "fillRect",
    // Cut at the chart's right edge: (400 - 4) * 2 device pixels wide.
    x: 8,
    y: 60,
    width: 792,
    height: 80,
    fillStyle: "rgba(3, 7, 18, 0.5)",
  });
  assert.deepEqual(
    canvas.calls.map((call) => call.kind),
    ["fillRect", "fillText"]
  );
});

/** A tab that records what it was asked to do. */
function fakeTab(): ScreenshotTab & { shown: string[]; closed: boolean } {
  const tab = {
    shown: new Array<string>(),
    closed: false,
    location: {
      replace: (url: string) => {
        tab.shown.push(url);
      },
    },
    close: () => {
      tab.closed = true;
    },
  };
  return tab;
}

const PNG = new Blob(["png"], { type: "image/png" });

test("Open in new tab: the tab opens in the click and shows the image when the capture is done", async () => {
  const tab = fakeTab();
  let finishCapture: (png: Blob) => void = () => undefined;
  const png = new Promise<Blob>((resolve) => {
    finishCapture = resolve;
  });
  let opened = false;

  const outcome = screenshotOutcome("open", () => {
    opened = true;
    return showScreenshotInTab(png, tab, (blob) =>
      blob === PNG ? "blob:chart-image" : "blob:other"
    );
  });
  // Opened synchronously, before the image exists.
  assert.equal(opened, true);
  assert.deepEqual(tab.shown, []);

  finishCapture(PNG);
  assert.deepEqual(await outcome, {
    kind: "opened",
    message: "Chart image opened in a new tab",
  });
  assert.deepEqual(tab.shown, ["blob:chart-image"]);
  assert.equal(tab.closed, false);
});

test("Open in new tab: a failed capture closes the tab and reports the error", async () => {
  const tab = fakeTab();
  const outcome = await screenshotOutcome("open", () =>
    showScreenshotInTab(Promise.reject(new Error("chart removed")), tab)
  );

  assert.deepEqual(outcome, {
    kind: "failed",
    message: "Could not open the chart image",
    error: "chart removed",
  });
  assert.equal(tab.closed, true);
  assert.deepEqual(tab.shown, []);
});

test("Open in new tab: a blocked tab is reported as a failure", async () => {
  const png = Promise.resolve(PNG);
  const outcome = await screenshotOutcome("open", () =>
    showScreenshotInTab(png, null)
  );

  assert.deepEqual(outcome, {
    kind: "failed",
    message: "Could not open the chart image",
    error: "The browser blocked the new tab.",
  });
});

test("download and copy report saved, copied or their failure", async () => {
  assert.equal(
    (await screenshotOutcome("download", () => Promise.resolve()))?.kind,
    "saved"
  );
  assert.equal(
    (await screenshotOutcome("copy", () => Promise.resolve()))?.kind,
    "copied"
  );
  assert.deepEqual(
    await screenshotOutcome("copy", () =>
      Promise.reject(new Error("Document is not focused."))
    ),
    {
      kind: "failed",
      message: "Could not copy the chart image",
      error: "Document is not focused.",
    }
  );
  // A synchronous throw (no clipboard) and an error without text.
  assert.deepEqual(
    await screenshotOutcome("download", () => {
      throw new Error("");
    }),
    {
      kind: "failed",
      message: "Could not save the chart image",
      error: null,
    }
  );
});

test("no outcome while no capture started (no chart, or a capture is running)", async () => {
  assert.equal(await screenshotOutcome("open", () => null), null);
});

function keyEvent(
  key: string,
  modifiers: Partial<
    Pick<ShortcutKeyEvent, "ctrlKey" | "metaKey" | "altKey" | "shiftKey">
  >
): ShortcutKeyEvent {
  return {
    key,
    code: "KeyS",
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    shiftKey: false,
    ...modifiers,
  };
}

test("snapshot keys are TradingView's: Ctrl+Alt+S downloads, Ctrl+Shift+S copies", () => {
  const resolved = (event: ShortcutKeyEvent, apple = false) =>
    resolveShortcut(event, ["chart"], apple)?.id ?? null;

  assert.equal(
    resolved(keyEvent("s", { ctrlKey: true, altKey: true })),
    SCREENSHOT_SHORTCUTS.download
  );
  assert.equal(
    resolved(keyEvent("S", { ctrlKey: true, shiftKey: true })),
    SCREENSHOT_SHORTCUTS.copy
  );
  // Apple: Cmd for Ctrl; Option+S types "ß", matched by the physical key.
  assert.equal(
    resolved(keyEvent("ß", { metaKey: true, altKey: true }), true),
    SCREENSHOT_SHORTCUTS.download
  );
  assert.equal(
    resolved(keyEvent("S", { metaKey: true, shiftKey: true }), true),
    SCREENSHOT_SHORTCUTS.copy
  );
});

test("the old snapshot keys Alt+S and Alt+Shift+S no longer take a snapshot", () => {
  const snapshotIds: readonly string[] = Object.values(SCREENSHOT_SHORTCUTS);
  for (const event of [
    keyEvent("s", { altKey: true }),
    keyEvent("S", { altKey: true, shiftKey: true }),
  ]) {
    const id = resolveShortcut(event, ["chart"], false)?.id ?? null;
    assert.ok(id === null || !snapshotIds.includes(id));
  }
});
