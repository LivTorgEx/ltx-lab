import type { ReactNode, Ref } from "react";
import { ChevronDown, ChevronUp } from "lucide-react";
import { Button, Icon, Tooltip } from "@livtorgex/ui-kit";

import { LegendBackgroundContext } from "../context/legendBackground";

type Props = {
  /** The legend's element (the price pane's legend is measured, `useLegendArea`). */
  ref?: Ref<HTMLDivElement>;
  /** The rows of the pane, top to bottom. */
  children: ReactNode;
  /**
   * The price pane's collapse chevron (`statusLine.collapsed`); `null` on the other panes.
   * Collapsed, the price pane shows only its symbol row.
   */
  collapse: { collapsed: boolean; onToggle: () => void } | null;
  /**
   * Status line Background: the colour each row paints behind its own box
   * (`LegendBackgroundContext`), not one block behind all rows; `null` for none.
   */
  background: string | null;
};

/**
 * The legend of one pane at its top left: its rows, then on the price pane the collapse
 * chevron. Only the rows and buttons take the pointer, so the pane stays draggable around them.
 * It is the first item of the pane's top row (`PaneTopRow`) and takes the room left of the
 * pane buttons. Its least width is its min-content width (`w-min`: its widest indicator row on
 * one line, `IndicatorLegendRow` being `w-max`, or the symbol row's title), so when that does
 * not fit beside the pane buttons they wrap under the legend instead of covering its rows, when
 * the pane is tall enough for them there; `min-w-0` lets it shrink to the room left of them in
 * a shorter pane while they show, and to a pane narrower than that row. Its symbol and indicator
 * rows are never wider than it (`max-w-full`) and wrap, so they do not run under the pane
 * buttons or the price axis.
 * With Status line Background each row paints its own box, as wide as its text (the rows sit at
 * the column's start), with the rows' gap between the boxes; the column and the chevron paint
 * none.
 */
export function PaneLegend({ ref, children, collapse, background }: Props) {
  const collapseLabel =
    collapse?.collapsed === true
      ? "Show indicator legend"
      : "Hide indicator legend";
  return (
    <div
      ref={ref}
      className="pointer-events-none mr-1 flex w-min min-w-0 grow flex-col items-start gap-0.5"
    >
      <div className="flex max-w-full flex-col items-start gap-0.5">
        <LegendBackgroundContext.Provider value={background}>
          {children}
        </LegendBackgroundContext.Provider>
      </div>
      {collapse === null ? null : (
        <div className="pointer-events-auto">
          <Tooltip content={collapseLabel}>
            <Button
              type="button"
              variant="icon-ghost"
              size="xs"
              aria-label={collapseLabel}
              aria-expanded={!collapse.collapsed}
              onClick={collapse.onToggle}
            >
              {collapse.collapsed ? (
                <Icon icon={ChevronDown} size="sm" tone="current" />
              ) : (
                <Icon icon={ChevronUp} size="sm" tone="current" />
              )}
            </Button>
          </Tooltip>
        </div>
      )}
    </div>
  );
}
