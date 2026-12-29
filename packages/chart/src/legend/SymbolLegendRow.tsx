import { Ellipsis, Eye, EyeOff, Rewind, Settings } from "lucide-react";
import {
  ActionMenu,
  Button,
  Icon,
  Text,
  Tooltip,
  type TextTone,
} from "@livtorgex/ui-kit";

import { useLegendRowStyle } from "../context/legendBackground";
import { useLegendRowActive } from "./IndicatorLegendRow";
import type { BarDirection, SymbolRowParts } from "./legendValues";

function directionTone(direction: BarDirection): TextTone {
  switch (direction) {
    case "up":
      return "positive";
    case "down":
      return "negative";
    case "flat":
      return "muted";
    default: {
      const unexpected: never = direction;
      throw new Error(`Unexpected direction: ${String(unexpected)}`);
    }
  }
}

const OHLC_LABELS = [
  ["open", "O"],
  ["high", "H"],
  ["low", "L"],
  ["close", "C"],
] as const;

type Props = {
  parts: SymbolRowParts;
  /** The interval, as the interval menu writes it ("1D", "15m"). */
  interval: string;
  /** The symbol's source (its API provider); `null` when unknown. */
  source: string | null;
  /** A bar replay runs. */
  replay: boolean;
  mainSeriesVisible: boolean;
  onMainSeriesVisibleChange: (visible: boolean) => void;
  /** Opens the symbol search; omitted: the name is plain text. */
  onSymbolSearch?: () => void;
  /** Opens the interval menu; omitted: the interval is plain text. */
  onIntervalMenu?: () => void;
  /** Opens Settings on the Symbol tab; omitted: no "…" menu. */
  onOpenSettings?: () => void;
};

/**
 * Line 1 of the price pane's legend: "{name} · {interval} · {source}", the replay mark, then
 * O H L C, the change, the volume and the last day change of the crosshair bar. Hovering it
 * shows the eye (hide the main series) and "…" (Settings…) in the row's line right after the
 * title, as the indicator rows' buttons (`LegendRowActions`): 14 px icons, no box, so the values
 * move right and stay readable. They are their own item of the row, so they never widen the
 * title, the legend's least width (`PaneLegend`).
 * The row wraps and is never wider than the legend (`max-w-full`), as `IndicatorLegendRow`: a
 * part wider than the legend is cut with an ellipsis, so in a legend shrunk to the room left
 * of the pane buttons (`PaneTopRow`) no part runs under them.
 * Only the row's items take the pointer (`*:pointer-events-auto`). Once the row wraps, its box
 * is as wide as the legend; its free parts (a line's free end, the gaps between the items) let
 * the pointer through to the chart, so a fill or a line drawn there can be hovered and clicked,
 * as under our original canvas legend. The actions show from hovering an item until the pointer
 * leaves the row's box (`useLegendRowActive`).
 * Status line Background paints the row's own box (`useLegendRowStyle`).
 */
export function SymbolLegendRow({
  parts,
  interval,
  source,
  replay,
  mainSeriesVisible,
  onMainSeriesVisibleChange,
  onSymbolSearch,
  onIntervalMenu,
  onOpenSettings,
}: Props) {
  const { active, rowProps } = useLegendRowActive();
  const rowStyle = useLegendRowStyle();
  const { ohlc } = parts;
  const eyeLabel = mainSeriesVisible ? "Hide" : "Show";

  return (
    <div
      className="pointer-events-none flex min-w-0 max-w-full flex-wrap items-center gap-x-1.5 *:pointer-events-auto"
      style={rowStyle}
      {...rowProps}
    >
      {parts.title === null ? null : (
        <div className="flex min-w-0 items-center gap-1">
          {onSymbolSearch === undefined ? (
            <Text as="span" variant="body-sm" weight="medium" truncate>
              {parts.title}
            </Text>
          ) : (
            <Tooltip content="Symbol Search">
              <Button
                type="button"
                variant="text"
                size="xs"
                onClick={onSymbolSearch}
              >
                <Text as="span" variant="body-sm" weight="medium" truncate>
                  {parts.title}
                </Text>
              </Button>
            </Tooltip>
          )}
          <Text as="span" variant="body-sm" tone="muted">
            ·
          </Text>
          {onIntervalMenu === undefined ? (
            <Text as="span" variant="body-sm" weight="medium">
              {interval}
            </Text>
          ) : (
            <Tooltip content="Change Interval">
              <Button
                type="button"
                variant="text"
                size="xs"
                onClick={onIntervalMenu}
              >
                <Text as="span" variant="body-sm" weight="medium">
                  {interval}
                </Text>
              </Button>
            </Tooltip>
          )}
          {source === null ? null : (
            <>
              <Text as="span" variant="body-sm" tone="muted">
                ·
              </Text>
              <Text as="span" variant="body-sm" weight="medium" truncate>
                {source}
              </Text>
            </>
          )}
        </div>
      )}
      {parts.title !== null && active ? (
        <div
          role="group"
          aria-label="Main series actions"
          className="flex shrink-0 items-center gap-1"
        >
          <Tooltip content={eyeLabel}>
            <Button
              type="button"
              variant="text"
              size="xs"
              aria-label={eyeLabel}
              onClick={() => onMainSeriesVisibleChange(!mainSeriesVisible)}
            >
              {mainSeriesVisible ? (
                <Icon icon={Eye} size="xs" tone="current" />
              ) : (
                <Icon icon={EyeOff} size="xs" tone="current" />
              )}
            </Button>
          </Tooltip>
          {onOpenSettings === undefined ? null : (
            <ActionMenu
              label="More"
              align="start"
              items={[
                {
                  kind: "action",
                  id: "settings",
                  label: "Settings…",
                  icon: <Icon icon={Settings} size="sm" tone="current" />,
                  onSelect: onOpenSettings,
                },
              ]}
              renderTrigger={({ open }) => (
                <Button
                  type="button"
                  variant="text"
                  size="xs"
                  aria-label="More"
                  pressed={open}
                >
                  <Icon icon={Ellipsis} size="xs" tone="current" />
                </Button>
              )}
            />
          )}
        </div>
      ) : null}
      {replay ? (
        <Text
          as="span"
          variant="caption"
          tone="muted"
          role="img"
          aria-label="Bar replay"
        >
          <Icon icon={Rewind} size="xs" tone="current" />
        </Text>
      ) : null}
      {ohlc === null
        ? null
        : OHLC_LABELS.map(([key, label]) => (
            <Text key={key} as="span" variant="caption" truncate>
              {label}
              <Text
                as="span"
                variant="caption"
                tone={directionTone(ohlc.direction)}
              >
                {ohlc[key]}
              </Text>
            </Text>
          ))}
      {parts.change === null ? null : (
        <Text
          as="span"
          variant="caption"
          tone={directionTone(parts.change.direction)}
          truncate
        >
          {parts.change.text}
        </Text>
      )}
      {parts.volume === null ? null : (
        <Text as="span" variant="caption" truncate>
          Vol{" "}
          <Text
            as="span"
            variant="caption"
            tone={directionTone(parts.volume.direction)}
          >
            {parts.volume.text}
          </Text>
        </Text>
      )}
      {parts.lastDayChange === null ? null : (
        <Text
          as="span"
          variant="caption"
          tone={directionTone(parts.lastDayChange.direction)}
          truncate
        >
          {parts.lastDayChange.text}
        </Text>
      )}
    </div>
  );
}
