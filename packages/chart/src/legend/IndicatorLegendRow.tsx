import {
  useEffect,
  useState,
  type CSSProperties,
  type FocusEvent,
  type PointerEvent,
  type ReactNode,
} from "react";
import { Text } from "@livtorgex/ui-kit";

import { useLegendRowStyle } from "../context/legendBackground";
import { wrappingLegendTitleParts } from "./legendValues";

/** One value of a legend row, in the colour its figure is drawn in. */
export type LegendRowValue = { key: string; text: string; color: string };

/** The handlers a legend row element needs to know when its actions show. */
export type LegendRowProps = {
  ref: (element: HTMLDivElement | null) => void;
  onMouseEnter: () => void;
  onFocus: (event: FocusEvent<HTMLDivElement>) => void;
  onBlur: () => void;
  onPointerUp: (event: PointerEvent<HTMLDivElement>) => void;
};

/** Whether the viewport point (`x`, `y`) lies in the box of `element`. */
function boxHolds(element: Element, x: number, y: number): boolean {
  const box = element.getBoundingClientRect();
  return x >= box.left && x < box.right && y >= box.top && y < box.bottom;
}

/**
 * Whether a legend row shows its actions: while the pointer is over it, a key moved focus into
 * it, a tap opened them (touch), or one of its menus is open (the menu's trigger is
 * `aria-expanded`), so a menu stays anchored while the pointer moves onto it.
 * For a row whose own box lets the pointer through to the chart and whose items take it
 * (`SymbolLegendRow`), hover starts on an item and ends only when the pointer leaves the row's
 * box. Crossing a gap between the items or a wrapped line's free end keeps the actions: showing
 * them moves the values and can wrap the row, so hover that ended there would hide them, bring
 * a value back under the pointer and show them again, over and over.
 */
export function useLegendRowActive(): {
  active: boolean;
  rowProps: LegendRowProps;
} {
  const [row, setRow] = useState<HTMLDivElement | null>(null);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [tapped, setTapped] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    if (row === null) {
      return;
    }
    const observer = new MutationObserver(() => {
      setMenuOpen(row.querySelector('[aria-expanded="true"]') !== null);
    });
    observer.observe(row, {
      subtree: true,
      attributes: true,
      attributeFilter: ["aria-expanded"],
    });
    return () => observer.disconnect();
  }, [row]);

  useEffect(() => {
    if (!hovered || row === null) {
      return;
    }
    const leave = (event: MouseEvent) => {
      if (!boxHolds(row, event.clientX, event.clientY)) {
        setHovered(false);
      }
    };
    // Captured, so a handler under the pointer that stops the move cannot keep the actions.
    document.addEventListener("mousemove", leave, true);
    return () => document.removeEventListener("mousemove", leave, true);
  }, [hovered, row]);

  return {
    active: hovered || focused || tapped || menuOpen,
    rowProps: {
      ref: setRow,
      onMouseEnter: () => setHovered(true),
      onFocus: (event) => setFocused(event.target.matches(":focus-visible")),
      onBlur: () => setFocused(false),
      onPointerUp: (event) => {
        // A tap on the row shows or hides its actions; a tap on an action only runs it.
        const target = event.target;
        if (
          event.pointerType === "touch" &&
          !(target instanceof Element && target.closest("button") !== null)
        ) {
          setTapped((open) => !open);
        }
      },
    },
  };
}

type Props = {
  /** The name; `null` when the Status line hides indicator titles. */
  title: string | null;
  /** The inputs; `null` when hidden or empty. */
  inputs: string | null;
  values: readonly LegendRowValue[];
  /** The indicator is hidden: its name is dimmed. */
  hidden: boolean;
  /** The row's buttons (`LegendRowActions`); `null` for a read-only row. */
  actions: ReactNode | null;
};

/**
 * The name: two columns, the head (cut with an ellipsis, down to nothing) and the last word
 * (always whole). Its least width is the last word (`min-content`), and a line break counts only
 * that width (`flex-basis` 0), so the inputs, the row buttons and the first value go to the next
 * line only when they do not fit after the last word. On its line the name then grows up to its
 * full width (`max-content`), and the row buttons follow it.
 */
const WRAPPING_NAME: CSSProperties = {
  display: "grid",
  gridTemplateColumns: "minmax(0, max-content) auto",
  flexGrow: 1,
  flexShrink: 0,
  flexBasis: 0,
  minWidth: "min-content",
  maxWidth: "max-content",
};

/**
 * One legend row: name, inputs, the row's small buttons, then the values at the crosshair bar,
 * as the klinecharts indicator tooltip places its feature icons (after the name and inputs, in
 * the row's line, always shown). A read-only row has no buttons. Compare rows use it too.
 * The row is never wider than the legend (`max-w-full`), and it wraps, so nothing in it runs
 * past the legend under the price axis:
 * - The name, the inputs, the buttons and the first value stay together on the first line.
 *   When they do not fit there, the name's head is cut with an ellipsis first. Its last word
 *   stays whole (a one-word name whole, `wrappingLegendTitleParts`), so two "Bot PnL" lines
 *   still show their "#id". What still does not fit after the last word (the first value, then
 *   the buttons, then the inputs) goes to the next line. Only inputs wider than the whole legend
 *   are cut, with an ellipsis.
 * - The other values follow, each on the current line while it fits, else on the next one, as
 *   the klinecharts tooltip wraps its values. The name is not cut for them.
 * The buttons and the values are never cut. The row's width is its one-line width (`w-max`,
 * clamped by `max-w-full`), so the legend's least width stays its widest row on one line
 * (`PaneLegend`): that width, not the wrapped one, tells whether the pane buttons fit beside the
 * legend (`PaneTopRow`).
 * The name and the inputs clip (`overflow: hidden`). A page rule such as
 * `* { scrollbar-gutter: stable }` would keep a scrollbar's width free inside each of them: an
 * empty head before a one-word name, a gap after a cut head and after the inputs. Inside the
 * row no element keeps that room, so the name starts at the legend's left edge, as the symbol
 * row does.
 * Status line Background paints the row's own box (`useLegendRowStyle`).
 */
export function IndicatorLegendRow({
  title,
  inputs,
  values,
  hidden,
  actions,
}: Props) {
  const titleParts = title === null ? null : wrappingLegendTitleParts(title);
  const titleTone = hidden ? "muted" : "default";
  const rowStyle = useLegendRowStyle();
  const valueText = ({ key, text, color }: LegendRowValue) => (
    <Text
      key={key}
      as="span"
      variant="caption"
      style={{ color }}
      className="shrink-0"
    >
      {text}
    </Text>
  );
  return (
    <div
      className="pointer-events-auto flex w-max min-w-0 max-w-full flex-wrap items-center gap-x-1.5 [&_*]:[scrollbar-gutter:auto]!"
      style={rowStyle}
    >
      {/* One item of the row: on the first line whole when it fits, else alone, cut to the
          row's width and wrapping inside. */}
      <span className="flex min-w-0 flex-wrap items-center gap-x-1.5">
        {titleParts === null ? null : (
          <span className="overflow-hidden" style={WRAPPING_NAME}>
            <Text as="span" variant="caption" tone={titleTone} truncate>
              {titleParts.head}
            </Text>
            {titleParts.tail === "" ? null : (
              <Text
                as="span"
                variant="caption"
                tone={titleTone}
                className="whitespace-pre"
              >
                {titleParts.tail}
              </Text>
            )}
          </span>
        )}
        {inputs === null ? null : (
          <Text as="span" variant="caption" tone="muted" truncate>
            {inputs}
          </Text>
        )}
        {actions}
        {values.slice(0, 1).map(valueText)}
      </span>
      {values.slice(1).map(valueText)}
    </div>
  );
}
