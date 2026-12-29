import { useState } from "react";
import { Text } from "@livtorgex/ui-kit";

import { intervalLabel } from "../components/intervalMenuOptions";
import { useChart } from "../context/chart";
import { useChartSettings } from "../context/chartSettings";
import { useSymbolKey } from "../context/symbolKey";
import { CANDLE_PANE_ID } from "../indicators/indicatorOperations";
import { symbolLegendTitle } from "../legend/legendValues";
import { usePaneBounds } from "../legend/usePaneBounds";
import type { SymbolType } from "../types/client/symbol";

type Props = {
  /** The chart's symbol; `null` while none is loaded (the symbol key is shown). */
  symbol: Pick<SymbolType, "symbol" | "name" | "market_label"> | null;
};

/**
 * Settings → Canvas → Symbol watermark: the ticker and interval ("BTCUSDT, 1h") and the
 * symbol's description in large muted text at the centre of the price pane, text only (no
 * logos). Shown while `canvas.watermark` is on. Mount it in the chart's positioned container
 * before the chart canvas, so the series draws over it; it never takes pointer events.
 */
export function SymbolWatermark({ symbol }: Props) {
  const chart = useChart();
  const settings = useChartSettings();
  const symbolKey = useSymbolKey();
  const [root, setRoot] = useState<HTMLDivElement | null>(null);
  const pane = usePaneBounds(chart, root).find(
    ({ paneId }) => paneId === CANDLE_PANE_ID
  );

  if (!settings.canvas.watermark) {
    return null;
  }

  const ticker = symbolLegendTitle(symbol, symbolKey, "ticker");
  const description = symbolLegendTitle(symbol, symbolKey, "description");

  return (
    <div
      ref={setRoot}
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 overflow-hidden"
    >
      {pane === undefined ? null : (
        <div
          className="absolute flex flex-col justify-center gap-1 overflow-hidden px-4"
          style={{
            top: pane.top,
            left: pane.left,
            width: pane.width,
            height: pane.height,
          }}
        >
          <Text
            as="span"
            variant="display"
            tone="subtle"
            weight="semibold"
            align="center"
            truncate
          >
            {`${ticker}, ${intervalLabel(settings.timeframe)}`}
          </Text>
          {description === ticker ? null : (
            <Text
              as="span"
              variant="title"
              tone="subtle"
              align="center"
              truncate
            >
              {description}
            </Text>
          )}
        </div>
      )}
    </div>
  );
}
