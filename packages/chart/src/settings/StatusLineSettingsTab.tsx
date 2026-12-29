import { Checkbox, SelectField, Slider, Text } from "@livtorgex/ui-kit";

import type {
  ChartSettings,
  ChartSettingsStatusLine,
} from "../types/client/chart";

type Props = {
  /** The dialog's draft. */
  settings: ChartSettings;
  onChange: (update: (draft: ChartSettings) => ChartSettings) => void;
};

type TitleFormat = ChartSettingsStatusLine["titleFormat"];

/** The title formats, as TradingView names them (`symbolTextSource`). */
const TITLE_FORMATS: readonly { value: TitleFormat; label: string }[] = [
  { value: "description", label: "Description" },
  { value: "ticker", label: "Ticker" },
  { value: "ticker_description", label: "Ticker and description" },
];

type StatusLineSwitch = Exclude<
  {
    [
      K in keyof ChartSettingsStatusLine
    ]: ChartSettingsStatusLine[K] extends boolean ? K : never;
  }[keyof ChartSettingsStatusLine],
  "collapsed" | "title" | "background"
>;

/** The symbol rows after the title, in TradingView's order. */
const SYMBOL_ROWS: readonly { key: StatusLineSwitch; label: string }[] = [
  { key: "ohlc", label: "Chart values" },
  { key: "change", label: "Bar change values" },
  { key: "volume", label: "Volume" },
  { key: "lastDayChange", label: "Last day change values" },
];

const INDICATOR_ROWS: readonly { key: StatusLineSwitch; label: string }[] = [
  { key: "indicatorTitles", label: "Titles" },
  { key: "indicatorInputs", label: "Inputs" },
  { key: "indicatorValues", label: "Values" },
];

/**
 * Settings → Status line: the symbol row (title and its format, chart values, bar change,
 * volume, last day change), the indicator rows (titles, inputs, values) and the legend
 * background with its opacity. "Collapsed" stays with the legend's own arrow.
 */
export function StatusLineSettingsTab({ settings, onChange }: Props) {
  const statusLine = settings.statusLine;

  const update = (patch: Partial<ChartSettingsStatusLine>) =>
    onChange((draft) => ({
      ...draft,
      statusLine: { ...draft.statusLine, ...patch },
    }));

  const switchRow = ({
    key,
    label,
  }: {
    key: StatusLineSwitch;
    label: string;
  }) => (
    <label key={key} className="flex items-center gap-2">
      <Checkbox
        checked={statusLine[key]}
        onChange={(event) => {
          const checked = event.currentTarget.checked;
          onChange((draft) => ({
            ...draft,
            statusLine: { ...draft.statusLine, [key]: checked },
          }));
        }}
      />
      <Text as="span" variant="body-sm">
        {label}
      </Text>
    </label>
  );

  return (
    <div className="flex flex-col gap-6">
      <section className="flex flex-col gap-3">
        <Text as="h3" variant="label" tone="muted">
          Symbol
        </Text>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <label className="flex items-center gap-2">
            <Checkbox
              checked={statusLine.title}
              onChange={(event) =>
                update({ title: event.currentTarget.checked })
              }
            />
            <Text as="span" variant="body-sm">
              Title
            </Text>
          </label>
          <div className="w-56">
            <SelectField
              aria-label="Title format"
              fieldSize="sm"
              disabled={!statusLine.title}
              value={statusLine.titleFormat}
              options={TITLE_FORMATS.map(({ value, label }) => ({
                value,
                label,
              }))}
              onChange={(event) => {
                const format = TITLE_FORMATS.find(
                  ({ value }) => value === event.target.value
                );
                if (format !== undefined) {
                  update({ titleFormat: format.value });
                }
              }}
            />
          </div>
        </div>
        {SYMBOL_ROWS.map(switchRow)}
      </section>
      <section className="flex flex-col gap-3">
        <Text as="h3" variant="label" tone="muted">
          Indicators
        </Text>
        {INDICATOR_ROWS.map(switchRow)}
      </section>
      <section className="flex flex-col gap-3">
        <Text as="h3" variant="label" tone="muted">
          Background
        </Text>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <label className="flex items-center gap-2">
            <Checkbox
              checked={statusLine.background}
              onChange={(event) =>
                update({ background: event.currentTarget.checked })
              }
            />
            <Text as="span" variant="body-sm">
              Background
            </Text>
          </label>
          <div className="w-64">
            <Slider
              aria-label="Background opacity"
              min={0}
              max={100}
              step={1}
              value={statusLine.backgroundOpacity}
              disabled={!statusLine.background}
              valueInput
              valueSuffix="%"
              onChange={(event) => {
                const opacity = Number(event.target.value);
                if (Number.isFinite(opacity)) {
                  update({
                    backgroundOpacity: Math.min(100, Math.max(0, opacity)),
                  });
                }
              }}
            />
          </div>
        </div>
      </section>
    </div>
  );
}
