import { Text, TextField } from "@livtorgex/ui-kit";

import { typedNumber } from "../settings/SymbolSettingsTab";
import {
  drawingCoordinates,
  pointsAtCoordinates,
  type BarTimeline,
  type DrawingCoordinate,
} from "./coordinates";
import { drawingAtPoints } from "./serialize";
import type { Drawing } from "./types";

type Props = {
  /** The dialog's edited drawing. */
  drawing: Drawing;
  /** The name of each point's row (`drawingPointNames`); a point without one is "#n". */
  names: readonly string[];
  /** The chart's loaded bars; `null` when one bar cannot be told (then prices only). */
  timeline: BarTimeline | null;
  /** Decimals of the price fields: the chart's price precision, as the axis labels them. */
  pricePrecision: number;
  onChange: (drawing: Drawing) => void;
  /** Whole-draft replacements so far: the typed values start again on a change. */
  revision: number;
};

/**
 * The Coordinates tab: one row per point, under its name, with its price and its bar number
 * among the loaded bars. A new bar number moves the point to that bar's open time (past the
 * last bar too); an unchanged one keeps the exact time. A price shows rounded to
 * `pricePrecision`; the point keeps its exact price until a new one is typed.
 */
export function DrawingCoordinatesTab({
  drawing,
  names,
  timeline,
  pricePrecision,
  onChange,
  revision,
}: Props) {
  const rows: DrawingCoordinate[] =
    timeline === null
      ? drawing.points.map(({ value }) => ({ price: value, bar: 0 }))
      : drawingCoordinates(drawing.points, timeline);

  const update = (index: number, patch: Partial<DrawingCoordinate>) => {
    const edited = rows.map((row, at) =>
      at === index ? { ...row, ...patch } : row
    );
    const points =
      timeline === null
        ? drawing.points.map((point, at) => ({
            timestamp: point.timestamp,
            value: edited[at]?.price ?? point.value,
          }))
        : pointsAtCoordinates(drawing.points, edited, timeline);
    const next = drawingAtPoints(drawing, points);
    if (next !== null) {
      onChange(next);
    }
  };

  return (
    <div className="grid grid-cols-[minmax(4rem,max-content)_minmax(0,10rem)_minmax(0,8rem)] items-center gap-x-4 gap-y-3">
      {rows.flatMap((row, index) => {
        const name = names[index] ?? `#${index + 1}`;
        return [
          <Text key={`${index}-label`} as="span" variant="body-sm">
            {name}
          </Text>,
          <TextField
            key={`${index}-price-${revision}`}
            type="number"
            inputMode="decimal"
            fieldSize="sm"
            aria-label={`${name} price`}
            step="any"
            defaultValue={row.price.toFixed(pricePrecision)}
            onChange={(event) => {
              const price = typedNumber(event.target.value);
              if (price !== null) {
                update(index, { price });
              }
            }}
            onBlur={(event) => {
              event.currentTarget.value = row.price.toFixed(pricePrecision);
            }}
          />,
          timeline === null ? (
            <span key={`${index}-bar`} />
          ) : (
            <TextField
              key={`${index}-bar-${revision}`}
              type="number"
              inputMode="numeric"
              fieldSize="sm"
              aria-label={`${name} bar`}
              step={1}
              defaultValue={String(row.bar)}
              onChange={(event) => {
                const bar = typedNumber(event.target.value);
                if (bar !== null && Number.isInteger(bar)) {
                  update(index, { bar });
                }
              }}
              onBlur={(event) => {
                event.currentTarget.value = String(row.bar);
              }}
            />
          ),
        ];
      })}
    </div>
  );
}
