import { useContext, useEffect, useId, useMemo, useRef } from "react";

import { useChart } from "../context/chart";
import { useChartSettings } from "../context/chartSettings";
import { useSubscribeMarketDecision } from "../context/dataAdapterContext";
import { useMarketDecision } from "../context/marketDecision";
import { readChartTheme } from "../display/chartTheme";
import type { DisplayItemId } from "../display/displayItems";
import { DisplayItemsRegistrationContext } from "../display/displayItemsContext";
import { PAUSED_DURING_REPLAY_REASON } from "../position/tradingLabels";
import { useReplaySession } from "../replay/replayContext";
import {
  orderBookLines,
  orderBookSpreadBlock,
  syncOrderBookLines,
  syncOrderBookSpread,
  type DrawnOrderBookLines,
} from "./orderBookSync";

const NO_LINES: DrawnOrderBookLines = new Map();

/**
 * An order book Display row (`id`: "Order book lines" or "Spread") of a chart whose adapter
 * streams market decisions: usable while the live order book can be drawn, disabled with
 * "Paused during replay" during a bar replay of the market (the book is live data); no row
 * otherwise.
 */
function useOrderBookDisplayRow(
  id: Extract<DisplayItemId, "order_book" | "spread">,
  available: boolean,
  enabled: boolean
) {
  const registration = useContext(DisplayItemsRegistrationContext);
  const register = registration?.register;
  const unregister = registration?.unregister;
  const key = useId();
  const replay = useReplaySession();
  const marketReplay =
    replay !== null &&
    replay.state.status === "active" &&
    replay.range === null;
  const reason = !available
    ? undefined
    : enabled
      ? null
      : marketReplay
        ? PAUSED_DURING_REPLAY_REASON
        : undefined;

  useEffect(() => {
    if (
      reason === undefined ||
      register === undefined ||
      unregister === undefined
    ) {
      return;
    }
    register(id, key, {
      disabledReason: reason,
      disabledOptions: [],
    });
    return () => unregister(id, key);
  }, [id, reason, register, unregister, key]);
}

/**
 * The live order book of the chart's symbol, from the market decision stream: lines at its bid
 * and ask levels (Display "Order book lines") and the spread block at the current price row
 * (Display "Spread": the spread, its percent and the summed bid and ask amounts, while the best
 * ask and best bid prices are known). Each row shows and draws on its own; neither is drawn
 * during a bar replay. A book frame repaints the chart only when it changes what a row draws
 * (`orderBookSync.ts`), and a row that is off takes no part in the frames.
 */
export function KLineChartOrderBook({
  symbolKey,
  enabled,
}: {
  symbolKey?: string;
  enabled: boolean;
}) {
  const chart = useChart();
  const { orderBook, display } = useChartSettings();
  const decision = useMarketDecision();
  const drawnLines = useRef<DrawnOrderBookLines>(NO_LINES);
  const drawnSpread = useRef<string | null>(null);
  const streams = useSubscribeMarketDecision() !== undefined;
  const theme = useMemo(() => readChartTheme(chart?.getDom() ?? null), [chart]);

  useOrderBookDisplayRow("order_book", streams && Boolean(symbolKey), enabled);
  useOrderBookDisplayRow("spread", streams && Boolean(symbolKey), enabled);

  // The decision of the chart's symbol while the order book is drawn. A row that is off gets
  // `null` on every frame, so its effect does not run again.
  const shown =
    enabled &&
    Boolean(symbolKey) &&
    decision !== null &&
    decision.symbol_key === symbolKey
      ? decision
      : null;
  const linesBook = orderBook.show ? (shown?.order_book ?? null) : null;
  const spreadDecision = display.spread ? shown : null;

  useEffect(() => {
    if (!chart) {
      return;
    }
    drawnLines.current = syncOrderBookLines(
      chart,
      drawnLines.current,
      orderBookLines(linesBook)
    );
  }, [chart, linesBook]);

  useEffect(() => {
    if (!chart) {
      return;
    }
    drawnSpread.current = syncOrderBookSpread(
      chart,
      drawnSpread.current,
      orderBookSpreadBlock(chart, spreadDecision, theme)
    );
  }, [chart, spreadDecision, theme]);

  useEffect(
    () => () => {
      if (chart) {
        drawnLines.current = syncOrderBookLines(chart, drawnLines.current, []);
        drawnSpread.current = syncOrderBookSpread(
          chart,
          drawnSpread.current,
          null
        );
      }
    },
    [chart]
  );

  return null;
}
