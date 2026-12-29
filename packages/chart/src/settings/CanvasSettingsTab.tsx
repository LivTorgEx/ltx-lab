import type { ReactNode } from "react";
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
} from "@livtorgex/ui-kit";

import type { ChartTheme } from "../display/chartTheme";
import {
  CHART_LINE_STYLES,
  type ChartButtonsVisibility,
  type ChartLineStyle,
  type ChartSettings,
  type ChartSettingsCanvas,
} from "../types/client/chart";
import { typedNumber } from "./SymbolSettingsTab";
import { chartColorPickerValue, pickedChartColor } from "./useSettingsDraft";

type Props = {
  /** The dialog's draft. */
  settings: ChartSettings;
  onChange: (update: (draft: ChartSettings) => ChartSettings) => void;
  theme: ChartTheme;
  /** Draft replacements so far (`useSettingsDraft`): number inputs start again on a change. */
  revision: number;
};

type GridLines = "both" | "vertical" | "horizontal" | "none";

/** The grid line choices, as TradingView names them (unverified). */
const GRID_OPTIONS: readonly { value: GridLines; label: string }[] = [
  { value: "both", label: "Vert and horz grid lines" },
  { value: "vertical", label: "Vert grid lines" },
  { value: "horizontal", label: "Horz grid lines" },
  { value: "none", label: "No grid lines" },
];

function gridLines(canvas: ChartSettingsCanvas): GridLines {
  if (canvas.gridVertical && canvas.gridHorizontal) {
    return "both";
  }
  if (canvas.gridVertical) {
    return "vertical";
  }
  return canvas.gridHorizontal ? "horizontal" : "none";
}

const CROSSHAIR_LABELS: Readonly<Record<ChartLineStyle, string>> = {
  solid: "Solid",
  dashed: "Dashed",
  dotted: "Dotted",
};

const CROSSHAIR_OPTIONS: readonly DropdownMenuOption<string>[] =
  CHART_LINE_STYLES.map((style) => ({
    value: style,
    label: CROSSHAIR_LABELS[style],
  }));

/** When the buttons show (TradingView docs: Canvas tab "Buttons"; the values are unverified). */
const BUTTONS_OPTIONS: readonly {
  value: ChartButtonsVisibility;
  label: string;
}[] = [
  { value: "hover", label: "Visible on mouse over" },
  { value: "always", label: "Always visible" },
  { value: "hidden", label: "Always invisible" },
];

type MarginKey = "marginTop" | "marginBottom" | "marginRightBars";

/** The margins: top and bottom in percent of the pane, right in bars. */
const MARGINS: readonly {
  key: MarginKey;
  label: string;
  max: number;
  unit: string;
}[] = [
  { key: "marginTop", label: "Top", max: 100, unit: "%" },
  { key: "marginBottom", label: "Bottom", max: 100, unit: "%" },
  { key: "marginRightBars", label: "Right", max: 500, unit: "bars" },
];

type ButtonsKey = "navigationButtons" | "paneButtons";

const BUTTONS: readonly { key: ButtonsKey; label: string }[] = [
  { key: "navigationButtons", label: "Navigation" },
  { key: "paneButtons", label: "Pane" },
];

/**
 * Settings → Canvas: grid lines, pane separators colour, crosshair line style, the symbol
 * watermark, when the navigation and pane buttons show, and the price pane margins. The
 * background and text colours stay with the kit theme.
 */
export function CanvasSettingsTab({
  settings,
  onChange,
  theme,
  revision,
}: Props) {
  const { canvas } = settings;
  const crosshair = CROSSHAIR_LABELS[canvas.crosshairStyle];

  const update = (patch: Partial<ChartSettingsCanvas>) =>
    onChange((draft) => ({ ...draft, canvas: { ...draft.canvas, ...patch } }));

  const label = (text: string): ReactNode => (
    <Text as="span" variant="body-sm">
      {text}
    </Text>
  );

  return (
    <div className="flex flex-col gap-6">
      <section className="flex flex-col gap-3">
        <Text as="h3" variant="label" tone="muted">
          Chart basic styles
        </Text>
        <div className="grid grid-cols-[minmax(0,12rem)_minmax(0,16rem)] items-center gap-x-4 gap-y-3">
          {label("Grid lines")}
          <SelectField
            aria-label="Grid lines"
            fieldSize="sm"
            value={gridLines(canvas)}
            options={GRID_OPTIONS.map(({ value, label: text }) => ({
              value,
              label: text,
            }))}
            onChange={(event) => {
              const grid = GRID_OPTIONS.find(
                ({ value }) => value === event.target.value
              );
              if (grid !== undefined) {
                update({
                  gridVertical:
                    grid.value === "both" || grid.value === "vertical",
                  gridHorizontal:
                    grid.value === "both" || grid.value === "horizontal",
                });
              }
            }}
          />
          {label("Pane separators")}
          <div className="flex items-center gap-2">
            <ColorPicker
              ariaLabel="Pane separators color"
              value={chartColorPickerValue(canvas.paneSeparatorColor, theme)}
              onChange={(picked) => {
                const color = pickedChartColor(
                  canvas.paneSeparatorColor,
                  picked,
                  theme
                );
                update({ paneSeparatorColor: color });
              }}
            />
          </div>
          {label("Crosshair")}
          <div className="flex items-center gap-2">
            <DropdownMenu
              value={canvas.crosshairStyle}
              options={CROSSHAIR_OPTIONS}
              menuLabel="Crosshair line style"
              onValueChange={(value) => {
                const style = CHART_LINE_STYLES.find(
                  (entry) => entry === value
                );
                if (style !== undefined) {
                  update({ crosshairStyle: style });
                }
              }}
              renderTrigger={() => (
                <Button
                  type="button"
                  variant="field"
                  size="xs"
                  aria-label={`Crosshair line style: ${crosshair}`}
                >
                  {crosshair}
                  <Icon icon={ChevronDown} size="xs" tone="current" />
                </Button>
              )}
            />
          </div>
        </div>
        <label className="flex items-center gap-2">
          <Checkbox
            checked={canvas.watermark}
            onChange={(event) =>
              update({ watermark: event.currentTarget.checked })
            }
          />
          {label("Symbol watermark")}
        </label>
      </section>
      <section className="flex flex-col gap-3">
        <Text as="h3" variant="label" tone="muted">
          Buttons
        </Text>
        <div className="grid grid-cols-[minmax(0,12rem)_minmax(0,16rem)] items-center gap-x-4 gap-y-3">
          {BUTTONS.flatMap(({ key, label: text }) => [
            <Text key={`${key}-label`} as="span" variant="body-sm">
              {text}
            </Text>,
            <SelectField
              key={key}
              aria-label={`${text} buttons`}
              fieldSize="sm"
              value={canvas[key]}
              options={BUTTONS_OPTIONS.map(({ value, label: option }) => ({
                value,
                label: option,
              }))}
              onChange={(event) => {
                const shown = BUTTONS_OPTIONS.find(
                  ({ value }) => value === event.target.value
                );
                if (shown !== undefined) {
                  onChange((draft) => ({
                    ...draft,
                    canvas: { ...draft.canvas, [key]: shown.value },
                  }));
                }
              }}
            />,
          ])}
        </div>
      </section>
      <section className="flex flex-col gap-3">
        <Text as="h3" variant="label" tone="muted">
          Margins
        </Text>
        <div className="grid grid-cols-[minmax(0,12rem)_minmax(0,16rem)] items-center gap-x-4 gap-y-3">
          {MARGINS.flatMap(({ key, label: text, max, unit }) => {
            const value = canvas[key];
            return [
              <Text key={`${key}-label`} as="span" variant="body-sm">
                {text}
              </Text>,
              <InputGroup key={key} size="sm" className="w-40">
                <TextField
                  key={`${key}-${revision}`}
                  type="number"
                  inputMode="numeric"
                  aria-label={`${text} margin`}
                  min={0}
                  max={max}
                  step={1}
                  defaultValue={String(value)}
                  onChange={(event) => {
                    const typed = typedNumber(event.target.value);
                    if (typed !== null) {
                      const margin = Math.min(
                        max,
                        Math.max(0, Math.round(typed))
                      );
                      onChange((draft) => ({
                        ...draft,
                        canvas: { ...draft.canvas, [key]: margin },
                      }));
                    }
                  }}
                  onBlur={(event) => {
                    event.currentTarget.value = String(value);
                  }}
                />
                <InputGroupAddon position="end" tone="muted">
                  {unit}
                </InputGroupAddon>
              </InputGroup>,
            ];
          })}
        </div>
      </section>
    </div>
  );
}
