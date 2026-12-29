import { useState, type ReactNode } from "react";
import {
  Checkbox,
  SelectField,
  Text,
  TextField,
  type ActionMenuEntry,
} from "@livtorgex/ui-kit";

import {
  COMPARE_PERCENT_REASON,
  PRICE_SCALE_LABELS,
  PRICE_SCALE_MODES,
  effectivePriceScale,
} from "../display/priceScale";
import {
  PREVIOUS_CLOSE_REASON,
  applyPriceScaleChange,
  formatLockRatio,
  priceScaleLabelItems,
  priceScaleLineItems,
  type PriceScaleChange,
  type PriceScaleMenuActions,
  type PriceScaleMenuState,
} from "../display/priceScaleMenuItems";
import {
  LOCK_RATIO_REASON,
  lockRatioApplies,
} from "../display/priceScaleRange";
import { CHART_DATE_FORMATTERS } from "../navigation/dateFormats";
import { sessionBreaksAvailable } from "../navigation/timeScaleActions";
import {
  CHART_DATE_FORMATS,
  type ChartSettings,
  type ChartSettingsScale,
  type ChartSettingsTimeScale,
} from "../types/client/chart";
import { timeZoneChoices, typedNumber } from "./SymbolSettingsTab";

type Props = {
  /** The dialog's draft. */
  settings: ChartSettings;
  onChange: (update: (draft: ChartSettings) => ChartSettings) => void;
  /** Interval of the chart, seconds. */
  timeframe: number;
  /** A same-% compare forces Percent. */
  compareActive: boolean;
  /** The chart has an order-book feed (bid and ask prices). */
  bidAskAvailable: boolean;
  /**
   * The price axis' current price to bar ratio, read when the lock turns on; without it
   * the lock can only be turned off.
   */
  priceToBarRatio?: () => number | null;
  /** Draft replacements so far (`useSettingsDraft`): number inputs start again on a change. */
  revision: number;
};

/** The sample day of the Date format list (TradingView's list shows one date in each format). */
const SAMPLE_DATE = { year: 1997, month: 9, day: 29 };

const DATE_FORMAT_OPTIONS = CHART_DATE_FORMATS.map((format) => ({
  value: format,
  label: CHART_DATE_FORMATTERS[format](SAMPLE_DATE),
}));

const HOURS_OPTIONS: readonly {
  value: ChartSettingsTimeScale["hours"];
  label: string;
}[] = [
  { value: "24", label: "24-hours" },
  { value: "12", label: "12-hours" },
];

const PLACEMENT_OPTIONS: readonly {
  value: ChartSettingsScale["position"];
  label: string;
}[] = [
  { value: "right", label: "Right" },
  { value: "left", label: "Left" },
];

const PRICE_SCALE_OPTIONS = PRICE_SCALE_MODES.map((mode) => ({
  value: mode,
  label: PRICE_SCALE_LABELS[mode],
}));

/**
 * Settings → Scales and lines: the price scale (Auto, Lock price to bar ratio, Scale price
 * chart only, Invert scale, the scale mode, placement, Plus button), its Labels and Lines (the
 * price-axis menu's rows), and the time scale (time zone, session breaks, date format, time
 * hours format, day of week on labels).
 */
export function ScalesSettingsTab({
  settings,
  onChange,
  timeframe,
  compareActive,
  bidAskAvailable,
  priceToBarRatio,
  revision,
}: Props) {
  const [now] = useState(() => Date.now());
  const { scale, timeScale } = settings;
  const mode = effectivePriceScale(settings.priceScale, compareActive);
  const lockApplies = lockRatioApplies(mode);
  const locked = lockApplies && scale.lockRatio !== null;
  const timeZone = timeZoneChoices(timeScale.timezone, now);
  const breaksAvailable = sessionBreaksAvailable(timeframe);

  const change = (priceScaleChange: PriceScaleChange) =>
    onChange((draft) => ({
      ...draft,
      ...applyPriceScaleChange(
        { priceScale: draft.priceScale, scale: draft.scale },
        priceScaleChange
      ),
    }));

  const updateScale = (patch: Partial<ChartSettingsScale>) =>
    onChange((draft) => ({ ...draft, scale: { ...draft.scale, ...patch } }));

  const updateTimeScale = (patch: Partial<ChartSettingsTimeScale>) =>
    onChange((draft) => ({
      ...draft,
      timeScale: { ...draft.timeScale, ...patch },
    }));

  // The Labels and Lines rows are the price-axis menu's, so both show the same rows, names
  // and reasons. Auto, the ratio and the axis count are not read by these rows.
  const menuState: PriceScaleMenuState = {
    settings: { priceScale: settings.priceScale, scale },
    compareActive,
    auto: scale.auto,
    ratio: null,
    axisCount: 1,
    timeframe,
    bidAskAvailable,
    countdownReason: null,
    shortcut: () => undefined,
  };
  const menuActions: PriceScaleMenuActions = {
    change,
    setAuto: (auto) => updateScale({ auto }),
  };

  const checkRow = (
    key: string,
    label: ReactNode,
    checked: boolean,
    onCheckedChange: (checked: boolean) => void,
    reason: ReactNode = null,
    disabled: boolean = reason !== null
  ): ReactNode => (
    <label key={key} className="flex items-start gap-2">
      <Checkbox
        checked={checked}
        disabled={disabled}
        onChange={(event) => onCheckedChange(event.currentTarget.checked)}
      />
      <span className="flex min-w-0 flex-col gap-0.5">
        <Text as="span" variant="body-sm" tone={disabled ? "muted" : "default"}>
          {label}
        </Text>
        {reason === null ? null : (
          <Text as="span" variant="caption" tone="muted">
            {reason}
          </Text>
        )}
      </span>
    </label>
  );

  const menuRows = (entries: readonly ActionMenuEntry[]): ReactNode[] =>
    entries.map((entry) => {
      switch (entry.kind) {
        case "checkbox":
        case "toggle":
          return checkRow(
            entry.id,
            entry.label,
            entry.checked,
            entry.onCheckedChange,
            entry.description ?? null,
            entry.disabled ?? false
          );
        case "separator":
        case "label":
        case "action":
        case "link":
        case "radio":
        case "submenu":
          return null;
      }
    });

  const turnLock = (on: boolean) => {
    if (!on) {
      change({ kind: "lock_ratio", lockRatio: null });
      return;
    }
    const ratio = priceToBarRatio?.() ?? null;
    if (ratio !== null && ratio > 0) {
      change({ kind: "lock_ratio", lockRatio: ratio });
    }
  };

  return (
    <div className="flex flex-col gap-6">
      <section className="flex flex-col gap-3">
        <Text as="h3" variant="label" tone="muted">
          Price scale
        </Text>
        {checkRow(
          "auto",
          "Auto (fits data to screen)",
          scale.auto && !locked,
          (on) =>
            onChange((draft) => ({
              ...draft,
              scale: {
                ...draft.scale,
                auto: on,
                lockRatio: on ? null : draft.scale.lockRatio,
              },
            }))
        )}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          {checkRow(
            "lock_ratio",
            "Lock price to bar ratio",
            locked,
            turnLock,
            lockApplies ? null : LOCK_RATIO_REASON,
            !lockApplies || (!locked && priceToBarRatio === undefined)
          )}
          <div className="w-40">
            <TextField
              key={`lock-ratio-${revision}-${locked ? "on" : "off"}`}
              type="number"
              inputMode="decimal"
              aria-label="Price to bar ratio"
              fieldSize="sm"
              min={0}
              step="any"
              disabled={!locked}
              defaultValue={
                scale.lockRatio === null ? "" : formatLockRatio(scale.lockRatio)
              }
              onChange={(event) => {
                const ratio = typedNumber(event.target.value);
                if (ratio !== null && ratio > 0) {
                  change({ kind: "lock_ratio", lockRatio: ratio });
                }
              }}
              onBlur={(event) => {
                event.currentTarget.value =
                  scale.lockRatio === null
                    ? ""
                    : formatLockRatio(scale.lockRatio);
              }}
            />
          </div>
        </div>
        {checkRow(
          "main_series_only",
          "Scale price chart only",
          scale.mainSeriesOnly,
          (on) => change({ kind: "main_series_only", on })
        )}
        {checkRow("invert", "Invert scale", scale.invert, (invert) =>
          change({ kind: "invert", invert })
        )}
        <div className="grid grid-cols-[minmax(0,12rem)_minmax(0,16rem)] items-center gap-x-4 gap-y-3">
          <Text as="span" variant="body-sm">
            Scale mode
          </Text>
          <SelectField
            aria-label="Scale mode"
            fieldSize="sm"
            value={mode}
            disabled={compareActive}
            hint={compareActive ? COMPARE_PERCENT_REASON : undefined}
            options={PRICE_SCALE_OPTIONS}
            onChange={(event) => {
              const next = PRICE_SCALE_MODES.find(
                (entry) => entry === event.target.value
              );
              if (next !== undefined) {
                change({ kind: "mode", mode: next });
              }
            }}
          />
          <Text as="span" variant="body-sm">
            Scales placement
          </Text>
          <SelectField
            aria-label="Scales placement"
            fieldSize="sm"
            value={scale.position}
            options={PLACEMENT_OPTIONS.map(({ value, label }) => ({
              value,
              label,
            }))}
            onChange={(event) => {
              const next = PLACEMENT_OPTIONS.find(
                ({ value }) => value === event.target.value
              );
              if (next !== undefined) {
                change({ kind: "position", position: next.value });
              }
            }}
          />
        </div>
        {checkRow("plus_button", "Plus button", scale.plusButton, (on) =>
          change({ kind: "plus_button", on })
        )}
      </section>
      <section className="flex flex-col gap-3">
        <Text as="h3" variant="label" tone="muted">
          Labels
        </Text>
        {menuRows(priceScaleLabelItems(menuState, menuActions))}
      </section>
      <section className="flex flex-col gap-3">
        <Text as="h3" variant="label" tone="muted">
          Lines
        </Text>
        {menuRows(priceScaleLineItems(menuState, menuActions))}
      </section>
      <section className="flex flex-col gap-3">
        <Text as="h3" variant="label" tone="muted">
          Time scale
        </Text>
        <div className="grid grid-cols-[minmax(0,12rem)_minmax(0,16rem)] items-center gap-x-4 gap-y-3">
          <Text as="span" variant="body-sm">
            Time zone
          </Text>
          <SelectField
            aria-label="Time zone"
            fieldSize="sm"
            value={timeZone.value}
            options={timeZone.options}
            onChange={(event) =>
              updateTimeScale({ timezone: event.target.value })
            }
          />
          <Text as="span" variant="body-sm">
            Date format
          </Text>
          <SelectField
            aria-label="Date format"
            fieldSize="sm"
            value={timeScale.dateFormat}
            options={DATE_FORMAT_OPTIONS}
            onChange={(event) => {
              const format = CHART_DATE_FORMATS.find(
                (entry) => entry === event.target.value
              );
              if (format !== undefined) {
                updateTimeScale({ dateFormat: format });
              }
            }}
          />
          <Text as="span" variant="body-sm">
            Time hours format
          </Text>
          <SelectField
            aria-label="Time hours format"
            fieldSize="sm"
            value={timeScale.hours}
            options={HOURS_OPTIONS.map(({ value, label }) => ({
              value,
              label,
            }))}
            onChange={(event) => {
              const hours = HOURS_OPTIONS.find(
                ({ value }) => value === event.target.value
              );
              if (hours !== undefined) {
                updateTimeScale({ hours: hours.value });
              }
            }}
          />
        </div>
        {checkRow(
          "session_breaks",
          "Session breaks",
          breaksAvailable && timeScale.sessionBreaks,
          (sessionBreaks) => updateTimeScale({ sessionBreaks }),
          breaksAvailable ? null : PREVIOUS_CLOSE_REASON
        )}
        {checkRow(
          "day_of_week",
          "Day of week on labels",
          timeScale.dayOfWeek,
          (dayOfWeek) => updateTimeScale({ dayOfWeek })
        )}
      </section>
    </div>
  );
}
