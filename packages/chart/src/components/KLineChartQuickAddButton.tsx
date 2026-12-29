import { useEffect, useEffectEvent, useId, useMemo, useState } from "react";
import { ContextMenu, type ActionMenuEntry } from "@livtorgex/ui-kit";
import type { Chart, MouseTouchEvent, Nullable } from "klinecharts";

import { shortcutText } from "../constants/shortcuts";
import { useChart } from "../context/chart";
import { useChartSettings } from "../context/chartSettings";
import { useSymbolKey } from "../context/symbolKey";
import { readChartTheme } from "../display/chartTheme";
import {
  plusButtonHidden,
  plusHorizontalLine,
  plusIsBuy,
  plusMenuItems,
  plusPrice,
  plusShortcutRow,
} from "../display/plusMenuItems";
import {
  DEFAULT_PRICE_PRECISION,
  formatAxisPrice,
} from "../display/priceScaleLabels";
import { subscribeChartView } from "../display/usePriceScaleAuto";
import { useDrawingSession } from "../drawings/drawingSessionContext";
import { lastRealBar } from "../forecast/forecastData";
import { useSymbolKeyFromAll } from "../hooks/api/symbolHooks";
import { CANDLE_PANE_ID } from "../indicators/indicatorOperations";
import {
  QUICK_ADD_BUTTON_OVERLAY,
  QUICK_ADD_BUTTON_Z_LEVEL,
  type QuickAddButtonExtendData,
} from "../overlays/quickAddButton";
import { useReplaySession } from "../replay/replayContext";
import type {
  KLineChartAlertRequest,
  KLineChartPlusMenuRequest,
} from "../types/client/dataAdapter";
import { lastClosePrice } from "../utils/lastClosePrice";
import { isTypingTarget, useApplePlatform } from "./useChartHotkeys";

/** How long a touch keeps the button after the finger lifts, so it can be tapped, ms. */
const TOUCH_KEEP_MS = 1_500;

/** A point in viewport coordinates. */
type ViewportPoint = { x: number; y: number };

type Props = {
  /**
   * "Draw horizontal line at {price}"; without it the chart's drawing session adds a stored
   * horizontal line (the row is disabled where the chart has no saved drawings).
   */
  onDrawHorizontalLine?: (price: number) => void;
  /** "Add alert at {price}…": the app's alert form. */
  onCreateAlert?: (request: KLineChartAlertRequest) => void;
  /**
   * The consumer's own rows after the chart's rows (the trade page's order rows). A row with a
   * `shortcut` also runs from that key while the button shows, at the button's price.
   */
  plusMenuItems?: (
    request: KLineChartPlusMenuRequest
  ) => readonly ActionMenuEntry[];
  /** The price of the button while it shows (`plusPrice`, as its rows act); `null` when it hides. */
  onHoverPriceChange?: (price: number | null) => void;
};

/** The viewport point of an overlay click: its page point, or its chart point on the root. */
function viewportPoint(
  chart: Chart,
  event: Partial<Pick<MouseTouchEvent, "pageX" | "pageY" | "x" | "y">>
): ViewportPoint | undefined {
  if (event.pageX !== undefined && event.pageY !== undefined) {
    return { x: event.pageX - window.scrollX, y: event.pageY - window.scrollY };
  }
  const root = chart.getDom();
  if (root === null || event.x === undefined || event.y === undefined) {
    return undefined;
  }
  const rect = root.getBoundingClientRect();
  return { x: rect.left + event.x, y: rect.top + event.y };
}

/**
 * The price at a pointer `clientY` while it is over the candle pane (its plot and its price
 * axis); `null` elsewhere.
 */
function candlePanePrice(
  chart: Chart,
  clientX: number,
  clientY: number
): number | null {
  const root = chart.getDom();
  const pane = chart.getSize(CANDLE_PANE_ID);
  if (root === null || pane === null) {
    return null;
  }
  const rect = root.getBoundingClientRect();
  const x = clientX - rect.left;
  const y = clientY - rect.top - pane.top;
  if (x < 0 || x > rect.width || y < 0 || y > pane.height) {
    return null;
  }
  const point = chart.convertFromPixel([{ y }], { paneId: CANDLE_PANE_ID });
  const value = Array.isArray(point) ? point[0]?.value : point.value;
  return value !== undefined && Number.isFinite(value) ? value : null;
}

/** The open time of the chart's last real bar; `null` before the bars load. */
function lastBarTime(chart: Chart): number | null {
  return lastRealBar(chart.getDataList())?.timestamp ?? null;
}

/**
 * The pointer price over the candle pane, while `active`. A touch keeps it for a moment after
 * the finger lifts, so the button can be tapped; a mouse that leaves the chart clears it. Like
 * the crosshair, it stays at the pointer's height when the price axis changes under it.
 */
function useCandlePanePointerPrice(
  chart: Nullable<Chart>,
  active: boolean
): number | null {
  const [price, setPrice] = useState<number | null>(null);

  useEffect(() => {
    const root = chart?.getDom() ?? null;
    if (chart === null || root === null || !active) {
      return;
    }
    let touchTimer: ReturnType<typeof setTimeout> | null = null;
    const clearTouchTimer = () => {
      if (touchTimer !== null) {
        clearTimeout(touchTimer);
        touchTimer = null;
      }
    };
    // The viewport point the price is read at; `null` once the pointer has left.
    let pointer: ViewportPoint | null = null;
    const follow = (next: ViewportPoint | null) => {
      pointer = next;
      setPrice(next === null ? null : candlePanePrice(chart, next.x, next.y));
    };
    const onMove = (event: PointerEvent) => {
      clearTouchTimer();
      follow({ x: event.clientX, y: event.clientY });
    };
    const onLeave = (event: PointerEvent) => {
      clearTouchTimer();
      if (event.pointerType === "touch") {
        touchTimer = setTimeout(() => {
          touchTimer = null;
          follow(null);
        }, TOUCH_KEEP_MS);
        return;
      }
      follow(null);
    };
    // A wheel zoom, a scroll, a pane drag or new ticks refit the price axis without a pointer
    // event. The crosshair keeps its height, so the price is read at the pointer again.
    const unsubscribeView = subscribeChartView(chart, () => {
      if (pointer !== null) {
        follow(pointer);
      }
    });
    root.addEventListener("pointermove", onMove);
    root.addEventListener("pointerdown", onMove);
    root.addEventListener("pointerleave", onLeave);
    return () => {
      clearTouchTimer();
      unsubscribeView();
      root.removeEventListener("pointermove", onMove);
      root.removeEventListener("pointerdown", onMove);
      root.removeEventListener("pointerleave", onLeave);
      setPrice(null);
    };
  }, [chart, active]);

  return active ? price : null;
}

/** The open Plus menu: where it opens and the pointer price it was opened at. */
type OpenMenu = { point: ViewportPoint; price: number };

/**
 * The Plus button on the price axis side at the crosshair price. A click
 * opens the chart's Plus menu: "Draw horizontal line at {price}", "Add alert at {price}…" with
 * `onCreateAlert`, then the consumer's `plusMenuItems`. While the button shows and the menu is
 * closed, the key a consumer row shows runs that row at the button's price, as a click on it
 * would (`plusShortcutRow`). The button is drawn at the pointer, next to the crosshair label;
 * the menu, its rows and keys use that price on the symbol's price tick (`plusPrice`). It
 * hides with Settings → Plus button off, while any tool is armed, and while a bar replay is
 * chosen or runs, so neither a click nor a key places an order then. The chart mounts it on
 * every surface.
 */
export function KLineChartQuickAddButton({
  onDrawHorizontalLine,
  onCreateAlert,
  plusMenuItems: consumerItems,
  onHoverPriceChange,
}: Props) {
  const chart = useChart();
  const { scale } = useChartSettings();
  const symbolKey = useSymbolKey();
  const symbol = useSymbolKeyFromAll(symbolKey);
  const drawings = useDrawingSession();
  const replay = useReplaySession();
  const apple = useApplePlatform();
  const overlayId = `quickAddButton_${useId()}`;
  const [menu, setMenu] = useState<OpenMenu | null>(null);

  const hidden =
    plusButtonHidden({
      plusButton: scale.plusButton,
      armed: drawings?.armed ?? null,
      replayOn: replay !== null && replay.state.status !== "off",
    }) !== null;
  const pointerPrice = useCandlePanePointerPrice(chart, !hidden);
  // While the menu is open the button stays at the price it was opened at.
  const shownPrice = hidden ? null : (menu?.price ?? pointerPrice);
  // The price the menu shows and its rows and keys act at: the button's price on the symbol's
  // price tick, else its own price precision (the chart's before the symbol loads).
  const actionPrice = (price: number) =>
    plusPrice(
      price,
      symbol?.price_tick_size ?? null,
      symbol?.price_precision ??
        chart?.getSymbol()?.pricePrecision ??
        DEFAULT_PRICE_PRECISION
    );
  const hoverPrice = shownPrice === null ? null : actionPrice(shownPrice);
  const theme = useMemo(() => readChartTheme(chart?.getDom() ?? null), [chart]);
  const side = scale.position;

  useEffect(() => {
    onHoverPriceChange?.(hoverPrice);
  }, [hoverPrice, onHoverPriceChange]);

  useEffect(() => {
    if (chart === null || shownPrice === null) {
      return;
    }
    const price = shownPrice;
    const extendData: QuickAddButtonExtendData = {
      price,
      side,
      fill: theme.background,
      border: theme.border,
      text: theme.foreground,
    };
    const onClick = (event: Partial<MouseTouchEvent>) => {
      const point = viewportPoint(chart, event);
      if (point !== undefined) {
        setMenu({ point, price });
      }
    };
    const points = [{ value: price }];
    if (chart.getOverlays({ id: overlayId }).length > 0) {
      chart.overrideOverlay({ id: overlayId, points, extendData, onClick });
    } else {
      // klinecharts gives a new overlay the pane's overlay count as its z-level unless one is
      // passed; the button stays above every other overlay.
      chart.createOverlay({
        name: QUICK_ADD_BUTTON_OVERLAY,
        id: overlayId,
        paneId: CANDLE_PANE_ID,
        lock: true,
        zLevel: QUICK_ADD_BUTTON_Z_LEVEL,
        points,
        extendData,
        onClick,
      });
    }
  }, [chart, shownPrice, side, theme, overlayId]);

  useEffect(() => {
    if (chart === null || shownPrice !== null) {
      return;
    }
    chart.removeOverlay({ id: overlayId });
  }, [chart, shownPrice, overlayId]);

  useEffect(() => {
    if (chart === null) {
      return;
    }
    return () => {
      chart.removeOverlay({ id: overlayId });
    };
  }, [chart, overlayId]);

  // A consumer row's key, while the button shows and its menu is closed: the rows are built at
  // the button's price and the last price at the moment of the key, as the menu builds them.
  const runRowShortcut = useEffectEvent((event: KeyboardEvent) => {
    if (
      chart === null ||
      shownPrice === null ||
      consumerItems === undefined ||
      event.defaultPrevented ||
      event.isComposing ||
      event.repeat ||
      isTypingTarget(event.target)
    ) {
      return;
    }
    const price = actionPrice(shownPrice);
    const row = plusShortcutRow(
      consumerItems({
        symbolKey,
        price,
        isBuy: plusIsBuy(price, lastClosePrice(chart)),
      }),
      event,
      apple
    );
    if (row !== null) {
      event.preventDefault();
      row.onSelect();
    }
  });
  const rowKeysOn =
    shownPrice !== null && menu === null && consumerItems !== undefined;

  useEffect(() => {
    if (!rowKeysOn) {
      return;
    }
    const listener = (event: KeyboardEvent) => runRowShortcut(event);
    document.addEventListener("keydown", listener);
    return () => document.removeEventListener("keydown", listener);
  }, [rowKeysOn]);

  // The drawing session adds the line where the chart keeps saved drawings.
  const drawHorizontalLine =
    onDrawHorizontalLine ??
    (chart === null ||
    drawings === null ||
    !drawings.drawingsEnabled ||
    !drawings.toolAvailable("horizontalLine")
      ? undefined
      : (price: number) => {
          const time = lastBarTime(chart);
          if (time !== null) {
            drawings.addDrawings(plusHorizontalLine(price, time));
          }
        });

  const menuPrice = menu === null ? null : actionPrice(menu.price);
  const items =
    chart === null || menuPrice === null
      ? []
      : plusMenuItems({
          symbolKey,
          price: menuPrice,
          priceText: formatAxisPrice(chart, menuPrice),
          lastPrice: lastClosePrice(chart),
          onDrawHorizontalLine: drawHorizontalLine,
          onCreateAlert,
          plusMenuItems: consumerItems,
          alertShortcut: shortcutText("create_alert", apple),
        });

  return (
    <ContextMenu
      open={menu !== null && !hidden}
      onOpenChange={(open) => {
        if (!open) {
          setMenu(null);
        }
      }}
      point={menu?.point ?? null}
      items={items}
      label="Plus menu"
    />
  );
}
