import { useEffect, useRef, useState } from "react";
import {
  Button,
  DescriptionList,
  Icon,
  Popover,
  PopoverAnchor,
  PopoverContent,
  Text,
} from "@livtorgex/ui-kit";
import { X } from "lucide-react";

import { useChart } from "../context/chart";
import { formatAxisPrice } from "../display/priceScaleLabels";
import { fillDetailRows, fillSideLabel } from "../position/tradingLabels";
import type { FilledOrderSelectedDetail } from "../types/chartEvents";
import type { PositionOrder } from "../types/client/order";

/** What the popover is anchored to: a point in the viewport. */
type Anchor = { getBoundingClientRect: () => DOMRect };

/**
 * The viewport point of a fill popover: where the marker was clicked, or the chart's top left
 * corner when it was selected without a pointer.
 */
function anchorPoint(
  detail: FilledOrderSelectedDetail,
  chartElement: HTMLElement | null
): DOMRect {
  if (detail.anchor !== null) {
    return new DOMRect(
      detail.anchor.pageX - window.scrollX,
      detail.anchor.pageY - window.scrollY,
      0,
      0
    );
  }
  const box = chartElement?.getBoundingClientRect();
  return new DOMRect(box?.left ?? 0, box?.top ?? 0, 0, 0);
}

/**
 * The details of a clicked fill marker of this chart (side, type, prices, quantities, PnL, fee,
 * status, time and ids), in a popover at the marker; closed with its ✖, Escape or a click
 * outside. The markers send `"ltx-chart:filled-order-selected"`.
 */
export function PositionInfoPopover() {
  const chart = useChart();
  const [order, setOrder] = useState<PositionOrder | null>(null);
  const point = useRef<DOMRect | null>(null);
  const anchor = useRef<Anchor>({
    getBoundingClientRect: () => point.current ?? DOMRect.fromRect(),
  });

  useEffect(() => {
    if (chart === null) {
      return;
    }
    const chartId = chart.id;
    const chartElement = chart.getDom();
    function onSelected(
      event: WindowEventMap["ltx-chart:filled-order-selected"]
    ) {
      if (event.detail.chartId !== chartId) {
        return;
      }
      point.current = anchorPoint(event.detail, chartElement);
      setOrder(event.detail.order);
    }
    window.addEventListener("ltx-chart:filled-order-selected", onSelected);
    return () =>
      window.removeEventListener("ltx-chart:filled-order-selected", onSelected);
  }, [chart]);

  const side = order === null ? null : fillSideLabel(order);

  return (
    <Popover
      open={order !== null}
      onOpenChange={(open) => {
        if (!open) {
          setOrder(null);
        }
      }}
    >
      <PopoverAnchor virtualRef={anchor} />
      {order === null || chart === null ? null : (
        <PopoverContent side="bottom" align="start" sideOffset={8}>
          <div className="flex items-center justify-between gap-2 px-2 pt-1">
            <Text
              variant="body-sm"
              weight="semibold"
              tone={side === "Buy" ? "positive" : "negative"}
            >
              {side}
            </Text>
            <Button
              type="button"
              variant="icon-ghost"
              size="xs"
              aria-label="Close"
              onClick={() => setOrder(null)}
            >
              <Icon icon={X} size="sm" tone="current" />
            </Button>
          </div>
          <div className="px-2 pb-2">
            <DescriptionList
              layout="inline"
              density="compact"
              items={fillDetailRows(order, (price) =>
                formatAxisPrice(chart, price)
              ).map((row) => ({
                id: row.id,
                term: row.label,
                description: row.value,
              }))}
            />
          </div>
        </PopoverContent>
      )}
    </Popover>
  );
}
