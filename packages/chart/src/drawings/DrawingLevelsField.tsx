import { Checkbox, Text, TextField } from "@livtorgex/ui-kit";

import { storedChartColor } from "../display/chartColor";
import type { ChartTheme } from "../display/chartTheme";
import { typedNumber } from "../settings/SymbolSettingsTab";
import type { JsonObject } from "../types/client/json";
import { DrawingColorControl } from "./DrawingColorControl";

type Props = {
  label: string;
  /** `coeff`: levels with one coefficient; `ratio`: Gann levels `coeff1` x `coeff2`. */
  shape: "coeff" | "ratio";
  /** The stored levels, in their order. */
  levels: readonly JsonObject[];
  theme: ChartTheme;
  /** Whole-draft replacements so far: the typed coefficients start again on a change. */
  revision: number;
  disabled?: boolean;
  onChange: (levels: JsonObject[]) => void;
};

/** The coefficient keys of a level. */
function coefficientKeys(shape: Props["shape"]): readonly string[] {
  switch (shape) {
    case "coeff":
      return ["coeff"];
    case "ratio":
      return ["coeff1", "coeff2"];
  }
}

/**
 * The levels of a level tool (the whole width of the field grid), two per row as TradingView
 * shows them: each with its checkbox, coefficient (or ratio) and colour.
 */
export function DrawingLevelsField({
  label,
  shape,
  levels,
  theme,
  revision,
  disabled = false,
  onChange,
}: Props) {
  const keys = coefficientKeys(shape);
  const update = (index: number, patch: JsonObject) =>
    onChange(
      levels.map((level, at) => (at === index ? { ...level, ...patch } : level))
    );

  return (
    <section className="col-span-2 flex flex-col gap-2">
      <Text as="h3" variant="label" tone="muted">
        {label}
      </Text>
      <div className="grid grid-cols-1 gap-x-6 gap-y-2 sm:grid-cols-2">
        {levels.map((level, index) => {
          const visible = level["visible"] === true;
          const color = storedChartColor(level["color"]);
          const name = `${label} ${index + 1}`;
          return (
            <div key={index} className="flex items-center gap-2">
              <Checkbox
                aria-label={`${name} visible`}
                checked={visible}
                disabled={disabled}
                onChange={(event) =>
                  update(index, { visible: event.currentTarget.checked })
                }
              />
              {keys.map((key, part) => {
                const value = level[key];
                return (
                  <div key={key} className="flex w-20 items-center gap-1">
                    {part > 0 ? (
                      <Text as="span" variant="body-sm" tone="muted">
                        x
                      </Text>
                    ) : null}
                    <TextField
                      key={`${key}-${revision}`}
                      type="number"
                      inputMode="decimal"
                      fieldSize="sm"
                      aria-label={`${name} coefficient${part > 0 ? " 2" : ""}`}
                      step="any"
                      disabled={disabled || !visible}
                      defaultValue={
                        typeof value === "number" ? String(value) : ""
                      }
                      onChange={(event) => {
                        const typed = typedNumber(event.target.value);
                        if (typed !== null) {
                          update(index, { [key]: typed });
                        }
                      }}
                      onBlur={(event) => {
                        event.currentTarget.value =
                          typeof value === "number" ? String(value) : "";
                      }}
                    />
                  </div>
                );
              })}
              {color === null ? null : (
                <DrawingColorControl
                  ariaLabel={`${name} color`}
                  value={color}
                  theme={theme}
                  size="xs"
                  disabled={disabled || !visible}
                  onChange={(next) => update(index, { color: next })}
                />
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
