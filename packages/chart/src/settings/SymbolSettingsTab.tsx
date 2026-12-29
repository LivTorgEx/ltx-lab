import { Fragment, useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import {
  Button,
  Checkbox,
  ColorPicker,
  DropdownMenu,
  Icon,
  InputGroup,
  InputGroupAddon,
  SelectField,
  Text,
  TextField,
  type DropdownMenuOption,
  type SelectFieldOption,
} from "@livtorgex/ui-kit";

import type { ChartTheme } from "../display/chartTheme";
import { symbolTabSection } from "../chartTypes/symbolTabFields";
import {
  clockZoneLabel,
  selectedTimeZone,
  timeZoneOptions,
} from "../navigation/timeZones";
import {
  CHART_LINE_STYLES,
  CHART_LINE_WIDTHS,
  type ChartLineStyle,
  type ChartLineWidth,
  type ChartSettings,
  type ChartType,
  type ChartTypeStyles,
} from "../types/client/chart";
import type { ChartColor } from "../types/client/color";
import { MAX_PRICE_PRECISION } from "./appearanceSettings";
import { chartColorPickerValue, pickedChartColor } from "./useSettingsDraft";

type Props = {
  /** The dialog's draft. */
  settings: ChartSettings;
  onChange: (update: (draft: ChartSettings) => ChartSettings) => void;
  /** The chart type in effect: its section is shown. */
  chartType: ChartType;
  theme: ChartTheme;
  /** Draft replacements so far (`useSettingsDraft`): number inputs start again on a change. */
  revision: number;
};

const LINE_WIDTH_OPTIONS: readonly DropdownMenuOption<string>[] =
  CHART_LINE_WIDTHS.map((width) => ({
    value: String(width),
    label: `${width}px`,
  }));

const LINE_STYLE_LABELS: Readonly<Record<ChartLineStyle, string>> = {
  solid: "Solid",
  dashed: "Dashed",
  dotted: "Dotted",
};

const LINE_STYLE_OPTIONS: readonly DropdownMenuOption<string>[] =
  CHART_LINE_STYLES.map((style) => ({
    value: style,
    label: LINE_STYLE_LABELS[style],
  }));

const DEFAULT_PRECISION = "default";

/** The price step of `decimals` decimals, as TradingView lists it ("1", "0.1", "0.01"). */
function decimalStep(decimals: number): string {
  return decimals === 0 ? "1" : `0.${"0".repeat(decimals - 1)}1`;
}

/** Precision: Default (the symbol's own), then 0 to 10 decimals. */
const PRECISION_OPTIONS: readonly SelectFieldOption[] = [
  { value: DEFAULT_PRECISION, label: "Default" },
  ...Array.from({ length: MAX_PRICE_PRECISION + 1 }, (_, decimals) => ({
    value: String(decimals),
    label: decimalStep(decimals),
  })),
];

/** The time zone select of a setting (`""` = the runtime zone): its options and value. */
export type TimeZoneChoices = { value: string; options: SelectFieldOption[] };

/**
 * The time zone list at `now` ("UTC", then "(UTC±h) City") and the entry of `setting`. A zone
 * the list has no entry for (the runtime zone of an unlisted city) is added first, labelled
 * with its offset ("(UTC+1)"), so the select shows it.
 */
export function timeZoneChoices(setting: string, now: number): TimeZoneChoices {
  const options = timeZoneOptions(now);
  const selected = selectedTimeZone(setting, options);
  const listed = options.map(({ zone, label }) => ({ value: zone, label }));
  return selected === null
    ? {
        value: setting,
        options: [
          { value: setting, label: clockZoneLabel(setting, now) },
          ...listed,
        ],
      }
    : { value: selected, options: listed };
}

/** A typed number, or `null` while the text is not one. */
export function typedNumber(text: string): number | null {
  const value = Number(text);
  return text.trim() !== "" && Number.isFinite(value) ? value : null;
}

/**
 * Settings → Symbol: the section named after the chart type with its fields
 * (`chartTypes/symbolTabFields.ts`), then DATA MODIFICATION: Precision and Timezone.
 */
export function SymbolSettingsTab({
  settings,
  onChange,
  chartType,
  theme,
  revision,
}: Props) {
  const [now] = useState(() => Date.now());
  const section = symbolTabSection(chartType);
  const styles = settings.chartStyles;
  const timeZone = timeZoneChoices(settings.timeScale.timezone, now);

  const setStyles = (update: (current: ChartTypeStyles) => ChartTypeStyles) =>
    onChange((draft) => ({ ...draft, chartStyles: update(draft.chartStyles) }));

  const colorPicker = (
    label: string,
    color: ChartColor,
    pick: (next: ChartColor) => void
  ): ReactNode => (
    <ColorPicker
      ariaLabel={label}
      value={chartColorPickerValue(color, theme)}
      onChange={(picked) => pick(pickedChartColor(color, picked, theme))}
    />
  );

  const widthMenu = (
    label: string,
    width: ChartLineWidth,
    pick: (next: ChartLineWidth) => void
  ): ReactNode => (
    <DropdownMenu
      value={String(width)}
      options={LINE_WIDTH_OPTIONS}
      menuLabel={`${label} width`}
      onValueChange={(value) => {
        const next = CHART_LINE_WIDTHS.find((entry) => String(entry) === value);
        if (next !== undefined) {
          pick(next);
        }
      }}
      renderTrigger={() => (
        <Button
          type="button"
          variant="field"
          size="xs"
          aria-label={`${label} width: ${width}px`}
        >
          {`${width}px`}
          <Icon icon={ChevronDown} size="xs" tone="current" />
        </Button>
      )}
    />
  );

  const numberInput = (
    key: string,
    label: string,
    /** `null` while the field has no number (the option's own rule applies). */
    value: number | null,
    limits: { min: number; max: number; step: number; unit: string | null },
    commit: (next: number) => void,
    disabled: boolean = false
  ): ReactNode => (
    <InputGroup size="sm" className="w-32">
      <TextField
        key={`${key}-${revision}`}
        type="number"
        inputMode="decimal"
        aria-label={label}
        min={limits.min}
        max={limits.max}
        step={limits.step}
        disabled={disabled}
        defaultValue={value === null ? "" : String(value)}
        onChange={(event) => {
          const next = typedNumber(event.target.value);
          if (next !== null) {
            commit(next);
          }
        }}
        onBlur={(event) => {
          event.currentTarget.value = value === null ? "" : String(value);
        }}
      />
      {limits.unit === null ? null : (
        <InputGroupAddon position="end" tone="muted">
          {limits.unit}
        </InputGroupAddon>
      )}
    </InputGroup>
  );

  const rows = section.fields.map((field): ReactNode => {
    const label = (
      <Text as="span" variant="body-sm">
        {field.label}
      </Text>
    );
    switch (field.kind) {
      case "toggle": {
        const checked = field.get(styles);
        return (
          <label key={field.id} className="col-span-2 flex items-center gap-2">
            <Checkbox
              checked={checked}
              onChange={(event) => {
                const next = event.currentTarget.checked;
                setStyles((current) => field.set(current, next));
              }}
            />
            {label}
          </label>
        );
      }
      case "color": {
        const color = field.get(styles);
        return (
          <Fragment key={field.id}>
            {label}
            <div className="flex items-center gap-2">
              {colorPicker(field.label, color, (next) =>
                setStyles((current) => field.set(current, next))
              )}
            </div>
          </Fragment>
        );
      }
      case "candle_part": {
        const part = field.get(styles);
        return (
          <Fragment key={field.id}>
            <label className="flex items-center gap-2">
              <Checkbox
                checked={part.visible}
                onChange={(event) => {
                  const visible = event.currentTarget.checked;
                  setStyles((current) =>
                    field.set(current, { ...field.get(current), visible })
                  );
                }}
              />
              {label}
            </label>
            <div className="flex items-center gap-2">
              {colorPicker(`${field.label} up color`, part.up, (up) =>
                setStyles((current) =>
                  field.set(current, { ...field.get(current), up })
                )
              )}
              {colorPicker(`${field.label} down color`, part.down, (down) =>
                setStyles((current) =>
                  field.set(current, { ...field.get(current), down })
                )
              )}
            </div>
          </Fragment>
        );
      }
      case "colored_part": {
        const part = field.get(styles);
        return (
          <Fragment key={field.id}>
            <label className="flex items-center gap-2">
              <Checkbox
                checked={part.visible}
                onChange={(event) => {
                  const visible = event.currentTarget.checked;
                  setStyles((current) =>
                    field.set(current, { ...field.get(current), visible })
                  );
                }}
              />
              {label}
            </label>
            <div className="flex items-center gap-2">
              {colorPicker(field.label, part.color, (color) =>
                setStyles((current) =>
                  field.set(current, { ...field.get(current), color })
                )
              )}
            </div>
          </Fragment>
        );
      }
      case "line": {
        const line = field.get(styles);
        return (
          <Fragment key={field.id}>
            {label}
            <div className="flex items-center gap-2">
              {colorPicker(field.label, line.color, (color) =>
                setStyles((current) =>
                  field.set(current, { ...field.get(current), color })
                )
              )}
              {widthMenu(field.label, line.width, (width) =>
                setStyles((current) =>
                  field.set(current, { ...field.get(current), width })
                )
              )}
            </div>
          </Fragment>
        );
      }
      case "stroke": {
        const stroke = field.get(styles);
        return (
          <Fragment key={field.id}>
            {label}
            <div className="flex items-center gap-2">
              {colorPicker(field.label, stroke.line.color, (color) =>
                setStyles((current) => {
                  const latest = field.get(current);
                  return field.set(current, {
                    ...latest,
                    line: { ...latest.line, color },
                  });
                })
              )}
              {widthMenu(field.label, stroke.line.width, (width) =>
                setStyles((current) => {
                  const latest = field.get(current);
                  return field.set(current, {
                    ...latest,
                    line: { ...latest.line, width },
                  });
                })
              )}
              <DropdownMenu
                value={stroke.style}
                options={LINE_STYLE_OPTIONS}
                menuLabel={`${field.label} line style`}
                onValueChange={(value) => {
                  const style = CHART_LINE_STYLES.find(
                    (entry) => entry === value
                  );
                  if (style !== undefined) {
                    setStyles((current) =>
                      field.set(current, { ...field.get(current), style })
                    );
                  }
                }}
                renderTrigger={() => (
                  <Button
                    type="button"
                    variant="field"
                    size="xs"
                    aria-label={`${field.label} line style: ${LINE_STYLE_LABELS[stroke.style]}`}
                  >
                    {LINE_STYLE_LABELS[stroke.style]}
                    <Icon icon={ChevronDown} size="xs" tone="current" />
                  </Button>
                )}
              />
            </div>
          </Fragment>
        );
      }
      case "fill_gradient": {
        const fill = field.get(styles);
        return (
          <Fragment key={field.id}>
            {label}
            <div className="flex items-center gap-2">
              {colorPicker(`${field.label} top color`, fill.top, (top) =>
                setStyles((current) =>
                  field.set(current, { ...field.get(current), top })
                )
              )}
              {colorPicker(
                `${field.label} bottom color`,
                fill.bottom,
                (bottom) =>
                  setStyles((current) =>
                    field.set(current, { ...field.get(current), bottom })
                  )
              )}
            </div>
          </Fragment>
        );
      }
      case "choice": {
        return (
          <Fragment key={field.id}>
            {label}
            <SelectField
              aria-label={field.label}
              fieldSize="sm"
              value={field.get(styles)}
              options={[...field.options]}
              onChange={(event) => {
                const value = event.target.value;
                setStyles((current) => field.set(current, value));
              }}
            />
          </Fragment>
        );
      }
      case "number": {
        const value = field.get(styles);
        return (
          <Fragment key={field.id}>
            {label}
            {numberInput(field.id, field.label, value, field, (next) =>
              setStyles((current) => field.set(current, next))
            )}
          </Fragment>
        );
      }
      case "sized_choice": {
        const current = field.get(styles);
        const option = field.options.find(
          (entry) => entry.value === current.value
        );
        const amount = option?.amount ?? null;
        return (
          <Fragment key={field.id}>
            {label}
            <div className="flex flex-wrap items-center gap-2">
              <SelectField
                aria-label={field.label}
                fieldSize="sm"
                value={current.value}
                options={field.options.map(({ value, label: text }) => ({
                  value,
                  label: text,
                }))}
                onChange={(event) => {
                  const value = event.target.value;
                  setStyles((latest) =>
                    field.set(latest, { value, amount: null })
                  );
                }}
              />
              {amount === null
                ? null
                : numberInput(
                    `${field.id}-${current.value}`,
                    `${field.label}: ${amount.label}`,
                    current.amount,
                    amount,
                    (next) =>
                      setStyles((latest) =>
                        field.set(latest, {
                          value: current.value,
                          amount: next,
                        })
                      )
                  )}
            </div>
          </Fragment>
        );
      }
      case "toggle_number": {
        const value = field.get(styles);
        return (
          <Fragment key={field.id}>
            <label className="flex items-center gap-2">
              <Checkbox
                checked={value.visible}
                onChange={(event) => {
                  const visible = event.currentTarget.checked;
                  setStyles((latest) =>
                    field.set(latest, { ...field.get(latest), visible })
                  );
                }}
              />
              {label}
            </label>
            {numberInput(
              field.id,
              field.label,
              value.value,
              field,
              (next) =>
                setStyles((latest) =>
                  field.set(latest, { ...field.get(latest), value: next })
                ),
              !value.visible
            )}
          </Fragment>
        );
      }
    }
  });

  return (
    <div className="flex flex-col gap-6">
      <section className="flex flex-col gap-3">
        <Text as="h3" variant="label" tone="muted">
          {section.title}
        </Text>
        <div className="grid grid-cols-[minmax(0,12rem)_minmax(0,1fr)] items-center gap-x-4 gap-y-3">
          {rows}
        </div>
      </section>
      <section className="flex flex-col gap-3">
        <Text as="h3" variant="label" tone="muted">
          Data modification
        </Text>
        <div className="grid grid-cols-[minmax(0,12rem)_minmax(0,1fr)] items-center gap-x-4 gap-y-3">
          <Text as="span" variant="body-sm">
            Precision
          </Text>
          <SelectField
            aria-label="Precision"
            fieldSize="sm"
            value={
              settings.symbol.precision === "default"
                ? DEFAULT_PRECISION
                : String(settings.symbol.precision)
            }
            options={[...PRECISION_OPTIONS]}
            onChange={(event) => {
              const value = event.target.value;
              const decimals = typedNumber(value);
              onChange((draft) => ({
                ...draft,
                symbol: {
                  ...draft.symbol,
                  precision:
                    value === DEFAULT_PRECISION || decimals === null
                      ? "default"
                      : decimals,
                },
              }));
            }}
          />
          <Text as="span" variant="body-sm">
            Timezone
          </Text>
          <SelectField
            aria-label="Timezone"
            fieldSize="sm"
            value={timeZone.value}
            options={timeZone.options}
            onChange={(event) => {
              const timezone = event.target.value;
              onChange((draft) => ({
                ...draft,
                timeScale: { ...draft.timeScale, timezone },
              }));
            }}
          />
        </div>
      </section>
    </div>
  );
}
