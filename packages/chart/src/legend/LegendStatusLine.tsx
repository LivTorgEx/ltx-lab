import { useContext, type ReactNode } from "react";

import {
  LegendBackgroundContext,
  legendRowStyle,
} from "../context/legendBackground";

type Props = {
  /** The line's own content (text and its elements). */
  children: ReactNode;
};

/**
 * One line of the consumer's status rows in the chart legend (`KLineChart` `chartInfo`). With
 * Status line Background the line paints its own box behind its text, as the legend's other
 * rows do, so a block of status lines gets one box per line, each as wide as its own text
 * (`w-fit`; a line wider than the legend wraps inside one box as wide as the legend). A line
 * after another line keeps the legend's row gap from it while it paints its box, so the boxes
 * stand apart; in block flow that gap collapses with the consumer's own margins between the
 * lines, so it never widens them. Without Status line Background, or outside a legend, it
 * paints nothing and adds no gap.
 */
export function LegendStatusLine({ children }: Props) {
  const background = useContext(LegendBackgroundContext);
  return (
    <div
      data-boxed={background !== null}
      className="w-fit max-w-full data-[boxed=true]:not-first:mt-0.5"
      style={legendRowStyle(background)}
    >
      {children}
    </div>
  );
}
