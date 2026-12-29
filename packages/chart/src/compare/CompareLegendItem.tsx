import { Eye, EyeOff, Settings, Trash2 } from "lucide-react";
import { Icon, type ActionMenuEntry } from "@livtorgex/ui-kit";

import { IndicatorLegendRow } from "../legend/IndicatorLegendRow";
import { LegendRowActions } from "../legend/LegendRowActions";
import type { LegendRowActionSet } from "../legend/legendValues";
import type { ChartSettingsCompare } from "../types/client/chart";
import {
  COMPARE_MODES,
  COMPARE_MODE_LABELS,
  type CompareChange,
} from "./compareModes";

/** A compare row offers every action: Hide, Settings, Remove and More. */
const COMPARE_ROW_ACTIONS: LegendRowActionSet = {
  hide: true,
  settings: true,
  remove: true,
  more: true,
};

/**
 * The More menu of a compare row (unverified: TradingView's compare legend is gated): Pin to
 * scale ▸ with the three modes (the mode can change later), then Settings…, Hide and Remove as on
 * an indicator row.
 */
function compareMenuEntries(
  item: ChartSettingsCompare,
  onChange: (change: CompareChange) => void,
  onSettings: () => void
): ActionMenuEntry[] {
  const { symbolKey, visible } = item;
  return [
    {
      kind: "submenu",
      id: "pin-to-scale",
      label: "Pin to scale",
      items: COMPARE_MODES.map(
        (mode): ActionMenuEntry => ({
          kind: "radio",
          id: `mode-${mode}`,
          label: COMPARE_MODE_LABELS[mode],
          checked: item.mode === mode,
          onSelect: () => onChange({ kind: "mode", symbolKey, mode }),
        })
      ),
    },
    { kind: "separator", id: "separator" },
    {
      kind: "action",
      id: "settings",
      label: "Settings…",
      icon: <Icon icon={Settings} size="sm" tone="current" />,
      onSelect: onSettings,
    },
    {
      kind: "action",
      id: "hide",
      label: visible ? "Hide" : "Show",
      icon: visible ? (
        <Icon icon={Eye} size="sm" tone="current" />
      ) : (
        <Icon icon={EyeOff} size="sm" tone="current" />
      ),
      onSelect: () =>
        onChange({ kind: "visible", symbolKey, visible: !visible }),
    },
    {
      kind: "action",
      id: "remove",
      label: "Remove",
      tone: "danger",
      icon: <Icon icon={Trash2} size="sm" tone="current" />,
      onSelect: () => onChange({ kind: "remove", symbolKey }),
    },
  ];
}

type Props = {
  /** The stored compare. */
  item: ChartSettingsCompare;
  /** The symbol's name. */
  label: string;
  /** Why the line shows nothing ("Not shown on Renko", "No data in range", …); `null` when it shows. */
  note: string | null;
  /** The value at the crosshair bar (percent on the same % scale, else the price); `null` without one. */
  value: string | null;
  /** The line colour. */
  color: string;
  onChange: (change: CompareChange) => void;
  /** Opens the compare settings (row gear, More → Settings…). */
  onSettings: () => void;
};

/**
 * The legend row of one compared symbol: its name, a note when it has no line or no data, and
 * its value at the crosshair bar in the line colour. The eye, gear, trash and More follow the
 * name and note, as on an indicator row.
 */
export function CompareLegendItem({
  item,
  label,
  note,
  value,
  color,
  onChange,
  onSettings,
}: Props) {
  const { symbolKey, visible } = item;
  return (
    <IndicatorLegendRow
      title={label}
      inputs={note}
      values={value === null ? [] : [{ key: "value", text: value, color }]}
      hidden={!visible}
      actions={
        <LegendRowActions
          name={label}
          hidden={!visible}
          actions={COMPARE_ROW_ACTIONS}
          onToggleHidden={() =>
            onChange({ kind: "visible", symbolKey, visible: !visible })
          }
          onSettings={onSettings}
          onRemove={() => onChange({ kind: "remove", symbolKey })}
          moreItems={compareMenuEntries(item, onChange, onSettings)}
        />
      }
    />
  );
}
