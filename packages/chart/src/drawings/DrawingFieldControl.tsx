import { useEffect, useRef, useState, type ReactNode } from "react";
import { Bold, Italic } from "lucide-react";
import {
  Button,
  Checkbox,
  FileInput,
  GroupButton,
  Icon,
  InputGroup,
  InputGroupAddon,
  SelectField,
  Slider,
  Text,
  TextareaField,
  TextField,
} from "@livtorgex/ui-kit";

import type { ChartTheme } from "../display/chartTheme";
import { typedNumber } from "../settings/SymbolSettingsTab";
import type { JsonObject, JsonValue } from "../types/client/json";
import { DrawingColorControl } from "./DrawingColorControl";
import { DrawingFillField, type DrawingFillPatch } from "./DrawingFillField";
import { DrawingFontSizeMenu } from "./DrawingFontSizeMenu";
import { DrawingLevelsField } from "./DrawingLevelsField";
import {
  DrawingStrokeField,
  type DrawingStrokePatch,
} from "./DrawingStrokeField";
import { DrawingVisibilityTab } from "./DrawingVisibilityTab";
import { useDrawingSession } from "./drawingSessionContext";
import {
  fieldCells,
  fieldColor,
  fieldFlag,
  fieldImage,
  fieldItems,
  fieldLineStyle,
  fieldNumber,
  fieldNumberInput,
  fieldOption,
  fieldText,
  fieldVisibility,
  MAX_SEED,
  parseSeed,
  readImageDataUrl,
  storeDrawingImage,
  withFieldValue,
  type DrawingField,
  type DrawingFieldPath,
} from "./settings/fieldTypes";
import type { DrawingImageSource, DrawingTool } from "./types";

/** The drawing's tool, for a `tool` field (the Settings dialog of one saved drawing). */
export type DrawingToolChoice = {
  value: DrawingTool;
  /** Switches the drawing to `tool` in place. */
  onChange: (tool: DrawingTool) => void;
};

/** The drawing's point prices, for a `point_price` field (the Settings dialog of one saved drawing). */
export type DrawingPointPrices = {
  /** The price of each point, in point order. */
  prices: readonly number[];
  /** Decimals of the shown prices: the chart's price precision, as the axis labels them. */
  pricePrecision: number;
  /** Moves point `point` to `price`. */
  onChange: (point: number, price: number) => void;
};

type Props = {
  field: DrawingField;
  /** All values of the drawing (its properties) or of the transient drawing (its fields). */
  values: JsonObject;
  /** The values with this field's change. */
  onChange: (values: JsonObject) => void;
  theme: ChartTheme;
  /** Whole-value replacements so far (a template): typed inputs start again on a change. */
  revision: number;
  /**
   * `row` (default): label and control as two cells of the field grid (wide controls span
   * both); `toolbar`: the control alone, compact, for the floating toolbar and the forecast
   * bar. A number, seed or button group field gets a muted caption with its label there, and
   * a number or seed input is only as wide as its values need.
   */
  layout?: "row" | "toolbar";
  /** The drawing's tool: a `tool` field shows only with it. */
  tool?: DrawingToolChoice;
  /** The drawing's point prices: a `point_price` field shows only with them. */
  points?: DrawingPointPrices;
};

/** Text of the seed error (the seed is a uint32). */
const SEED_ERROR = `Enter a whole number from 0 to ${MAX_SEED}`;

function subPath(path: DrawingFieldPath, key: string): DrawingFieldPath {
  return [...path, key];
}

/** Outside a drawing session: a data URL, and nobody to tell about a failure. */
function storeWithoutSession(image: Blob): Promise<DrawingImageSource | null> {
  return storeDrawingImage(image, {}, readImageDataUrl, () => undefined, null);
}

/**
 * One field of a drawing's Settings dialog (or floating toolbar), whatever its kind: it reads
 * the value at the field's path and gives back all values with the change. A number input keeps
 * the typed text while it has the focus (until it is a number) and shows the stored value
 * otherwise, so an edit elsewhere (the forecast bar and the path's floating toolbar show the
 * same fields) shows at once; a seed is committed on blur or Enter, and a seed that is
 * not a uint32 shows an error and changes nothing. A picked image is kept through the drawing
 * session (`storeImage`) and written when it is stored; a failure goes to the session's storage
 * error handler and changes nothing. A point price shows rounded to the chart's precision and
 * keeps the typed text until blur, as the Coordinates tab. The indicator Settings dialog uses
 * it too.
 */
export function DrawingFieldControl({
  field,
  values,
  onChange,
  theme,
  revision,
  layout = "row",
  tool,
  points,
}: Props) {
  const [typedNumberText, setTypedNumberText] = useState<string | null>(null);
  const [typedSeed, setTypedSeed] = useState<string | null>(null);
  const [seedError, setSeedError] = useState<string | null>(null);
  const [storingImage, setStoringImage] = useState(false);
  const session = useDrawingSession();
  // A stored image arrives later: it is written into the values of that moment, and dropped
  // once the field is gone (the dialog closed).
  const latest = useRef({ values, onChange });
  const mounted = useRef(false);
  useEffect(() => {
    latest.current = { values, onChange };
  });
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const toolbar = layout === "toolbar";
  const disabled =
    field.enabledBy !== undefined &&
    fieldFlag(values, field.enabledBy) === false;
  const set = (path: DrawingFieldPath, value: JsonValue) =>
    onChange(withFieldValue(values, path, value));
  const inputKey = `${field.path.join(".")}-${revision}`;

  const label = (text: string): ReactNode =>
    toolbar ? null : (
      <Text as="span" variant="body-sm">
        {text}
      </Text>
    );
  const row = (control: ReactNode): ReactNode =>
    toolbar ? (
      control
    ) : (
      <>
        {label(field.label)}
        <div className="flex min-w-0 items-center gap-2">{control}</div>
      </>
    );
  // The toolbar has no row labels: a muted caption names the control (Volatility, Swings, …).
  // The caption sits closer to its own control than to the item before it, and it never
  // wraps, so a floating toolbar sized to its items counts the whole caption.
  const captioned = (control: ReactNode): ReactNode =>
    row(
      toolbar ? (
        <div className="flex items-center gap-1 px-1">
          <Text
            as="span"
            variant="caption"
            tone="muted"
            className="whitespace-nowrap"
          >
            {field.label}
          </Text>
          {control}
        </div>
      ) : (
        control
      )
    );

  switch (field.kind) {
    case "number": {
      const value = fieldNumber(values, field.path);
      const shown = value === null ? "" : String(value);
      const input = (
        <TextField
          key={inputKey}
          type="number"
          inputMode="decimal"
          fieldSize="sm"
          aria-label={field.label}
          min={field.min}
          max={field.max}
          step={field.step ?? "any"}
          disabled={disabled}
          value={typedNumberText ?? shown}
          onChange={(event) => {
            setTypedNumberText(event.target.value);
            const typed = fieldNumberInput(field, event.target.value);
            if (typed.kind === "value") {
              set(field.path, typed.value);
            }
          }}
          onBlur={() => setTypedNumberText(null)}
        />
      );
      const control =
        field.unit === undefined ? (
          input
        ) : (
          <InputGroup size="sm">
            {input}
            <InputGroupAddon position="end" tone="muted">
              {field.unit}
            </InputGroupAddon>
          </InputGroup>
        );
      // A toolbar number is a short whole number (the forecast's Swings, from 0).
      return captioned(
        toolbar ? (
          <div className="w-16">{control}</div>
        ) : (
          <div className="w-32">{control}</div>
        )
      );
    }
    case "seed": {
      const stored = fieldNumber(values, field.path);
      const shown = stored === null ? "" : String(stored);
      const commit = () => {
        if (typedSeed === null || typedSeed === shown) {
          setTypedSeed(null);
          setSeedError(null);
          return;
        }
        const seed = parseSeed(typedSeed);
        if (seed === null) {
          setSeedError(SEED_ERROR);
          return;
        }
        setTypedSeed(null);
        setSeedError(null);
        set(field.path, seed);
      };
      const input = (
        <TextField
          inputMode="numeric"
          fieldSize="sm"
          aria-label={field.label}
          disabled={disabled}
          value={typedSeed ?? shown}
          error={seedError ?? undefined}
          onChange={(event) => {
            setTypedSeed(event.target.value);
            setSeedError(null);
          }}
          onBlur={commit}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              commit();
            }
          }}
        />
      );
      // A toolbar seed is as wide as its longest value (10 digits).
      return captioned(
        toolbar ? (
          <div className="w-28">{input}</div>
        ) : (
          <div className="w-32">{input}</div>
        )
      );
    }
    case "opacity": {
      const opacity = fieldNumber(values, field.path) ?? 1;
      return row(
        <div className="w-56">
          <Slider
            aria-label={field.label}
            min={0}
            max={100}
            step={1}
            value={Math.round(Math.min(1, Math.max(0, opacity)) * 100)}
            disabled={disabled}
            valueInput
            valueSuffix="%"
            onChange={(event) => {
              const percent = Number(event.target.value);
              if (Number.isFinite(percent)) {
                set(field.path, Math.min(100, Math.max(0, percent)) / 100);
              }
            }}
          />
        </div>
      );
    }
    case "text":
      return row(
        <div className="min-w-0 flex-1">
          <TextField
            fieldSize="sm"
            aria-label={field.label}
            maxLength={field.maxLength}
            disabled={disabled}
            value={fieldText(values, field.path) ?? ""}
            onChange={(event) => set(field.path, event.target.value)}
          />
        </div>
      );
    case "multiline_text":
      return (
        <div className="col-span-2">
          <TextareaField
            label={field.label}
            maxLength={field.maxLength}
            autoResize={{ minRows: 3, maxRows: 12 }}
            disabled={disabled}
            value={fieldText(values, field.path) ?? ""}
            onChange={(event) => set(field.path, event.target.value)}
          />
        </div>
      );
    case "choice": {
      const current = fieldOption(values, field.path, field.options);
      return row(
        <div className="w-48">
          <SelectField
            aria-label={field.label}
            fieldSize="sm"
            disabled={disabled}
            value={current === null ? "" : String(current.value)}
            options={field.options.map((option) => ({
              value: String(option.value),
              label: option.label,
            }))}
            onChange={(event) => {
              const picked = field.options.find(
                (option) => String(option.value) === event.target.value
              );
              if (picked !== undefined) {
                set(field.path, picked.value);
              }
            }}
          />
        </div>
      );
    }
    case "group_choice": {
      const current = fieldOption(values, field.path, field.options);
      return captioned(
        <GroupButton
          ariaLabel={field.label}
          size="xs"
          disabled={disabled}
          value={current === null ? "" : String(current.value)}
          options={field.options.map((option) => ({
            value: String(option.value),
            label: option.label,
          }))}
          onChange={(value) => {
            const picked = field.options.find(
              (option) => String(option.value) === value
            );
            if (picked !== undefined) {
              set(field.path, picked.value);
            }
          }}
        />
      );
    }
    case "color": {
      const color = fieldColor(values, field.path);
      return color === null
        ? null
        : row(
            <DrawingColorControl
              ariaLabel={field.label}
              value={color}
              theme={theme}
              size={toolbar ? "xs" : "sm"}
              disabled={disabled}
              onChange={(next) => set(field.path, next)}
            />
          );
    }
    case "toggle": {
      const checked = fieldFlag(values, field.path) ?? false;
      return toolbar ? (
        <Button
          type="button"
          variant="ghost"
          size="xs"
          pressed={checked}
          disabled={disabled}
          onClick={() => set(field.path, !checked)}
        >
          {field.label}
        </Button>
      ) : (
        <label className="col-span-2 flex items-center gap-2">
          <Checkbox
            checked={checked}
            disabled={disabled}
            onChange={(event) => set(field.path, event.currentTarget.checked)}
          />
          <Text as="span" variant="body-sm">
            {field.label}
          </Text>
        </label>
      );
    }
    case "stroke": {
      const stroke =
        field.shape === "toggled" ? subPath(field.path, "stroke") : field.path;
      const update = (patch: DrawingStrokePatch) => {
        let next = values;
        if (patch.color !== undefined) {
          next = withFieldValue(next, subPath(stroke, "color"), patch.color);
        }
        if (patch.width !== undefined) {
          next = withFieldValue(next, subPath(stroke, "width"), patch.width);
        }
        if (patch.style !== undefined) {
          next = withFieldValue(next, subPath(stroke, "style"), patch.style);
        }
        if (patch.visible !== undefined) {
          next = withFieldValue(
            next,
            subPath(field.path, "visible"),
            patch.visible
          );
        }
        onChange(next);
      };
      const width = fieldNumber(values, subPath(stroke, "width"));
      const style = fieldLineStyle(values, subPath(stroke, "style"));
      if (width === null || style === null) {
        return null;
      }
      return (
        <DrawingStrokeField
          label={field.label}
          color={
            field.shape === "width_style"
              ? null
              : fieldColor(values, subPath(stroke, "color"))
          }
          width={width}
          style={style}
          visible={
            field.shape === "toggled"
              ? (fieldFlag(values, subPath(field.path, "visible")) ?? true)
              : null
          }
          theme={theme}
          disabled={disabled}
          onChange={update}
        />
      );
    }
    case "fill": {
      const update = (patch: DrawingFillPatch) => {
        let next = values;
        if (patch.visible !== undefined) {
          next = withFieldValue(
            next,
            subPath(field.path, "visible"),
            patch.visible
          );
        }
        if (patch.color !== undefined) {
          next = withFieldValue(
            next,
            subPath(field.path, "color"),
            patch.color
          );
        }
        if (patch.opacity !== undefined) {
          next = withFieldValue(
            next,
            subPath(field.path, "opacity"),
            patch.opacity
          );
        }
        onChange(next);
      };
      return (
        <DrawingFillField
          label={field.label}
          visible={fieldFlag(values, subPath(field.path, "visible")) ?? false}
          color={
            field.shape === "color"
              ? fieldColor(values, subPath(field.path, "color"))
              : null
          }
          opacity={
            field.shape === "opacity"
              ? (fieldNumber(values, subPath(field.path, "opacity")) ?? 0)
              : null
          }
          theme={theme}
          disabled={disabled}
          onChange={update}
        />
      );
    }
    case "text_style": {
      const color = fieldColor(values, subPath(field.path, "color"));
      const bold = fieldFlag(values, subPath(field.path, "bold")) ?? false;
      const italic = fieldFlag(values, subPath(field.path, "italic")) ?? false;
      const fontSize = fieldNumber(values, subPath(field.path, "size"));
      return row(
        <>
          {color === null ? null : (
            <DrawingColorControl
              ariaLabel={`${field.label} color`}
              value={color}
              theme={theme}
              disabled={disabled}
              onChange={(next) => set(subPath(field.path, "color"), next)}
            />
          )}
          {fontSize === null ? null : (
            <DrawingFontSizeMenu
              appearance="field"
              size="xs"
              value={fontSize}
              disabled={disabled}
              onChange={(size) => set(subPath(field.path, "size"), size)}
            />
          )}
          <Button
            type="button"
            variant="icon"
            size="xs"
            aria-label="Bold"
            title="Bold"
            pressed={bold}
            disabled={disabled}
            onClick={() => set(subPath(field.path, "bold"), !bold)}
          >
            <Icon icon={Bold} size="sm" tone="current" />
          </Button>
          <Button
            type="button"
            variant="icon"
            size="xs"
            aria-label="Italic"
            title="Italic"
            pressed={italic}
            disabled={disabled}
            onClick={() => set(subPath(field.path, "italic"), !italic)}
          >
            <Icon icon={Italic} size="sm" tone="current" />
          </Button>
        </>
      );
    }
    case "levels":
      return (
        <DrawingLevelsField
          label={field.label}
          shape={field.shape}
          levels={fieldItems(values, field.path)}
          theme={theme}
          revision={revision}
          disabled={disabled}
          onChange={(levels) => set(field.path, levels)}
        />
      );
    case "cells": {
      const cells = fieldCells(values, field.path);
      return (
        <div className="col-span-2 flex flex-col gap-2">
          <Text as="span" variant="body-sm">
            {field.label}
          </Text>
          {cells.map((cellRow, rowIndex) => (
            <div key={rowIndex} className="flex gap-2">
              {cellRow.map((cell, columnIndex) => (
                <div key={columnIndex} className="min-w-0 flex-1">
                  <TextField
                    fieldSize="sm"
                    aria-label={`Row ${rowIndex + 1}, column ${columnIndex + 1}`}
                    disabled={disabled}
                    value={cell}
                    onChange={(event) => {
                      const text = event.target.value;
                      set(
                        field.path,
                        cells.map((rowCells, at) =>
                          at === rowIndex
                            ? rowCells.map((entry, column) =>
                                column === columnIndex ? text : entry
                              )
                            : rowCells
                        )
                      );
                    }}
                  />
                </div>
              ))}
            </div>
          ))}
        </div>
      );
    }
    case "visibility":
      return (
        <DrawingVisibilityTab
          value={fieldVisibility(values, field.path)}
          disabled={disabled}
          onChange={(visibility) => set(field.path, visibility)}
        />
      );
    case "font_size": {
      const fontSize = fieldNumber(values, field.path);
      return fontSize === null
        ? null
        : row(
            <DrawingFontSizeMenu
              appearance={toolbar ? "toolbar" : "field"}
              size={toolbar ? "xs" : "sm"}
              value={fontSize}
              disabled={disabled}
              onChange={(size) => set(field.path, size)}
            />
          );
    }
    case "image": {
      const path = field.path;
      const pick = (image: File) => {
        setStoringImage(true);
        (session?.storeImage ?? storeWithoutSession)(image).then((source) => {
          if (!mounted.current) {
            return;
          }
          setStoringImage(false);
          if (source !== null) {
            const now = latest.current;
            now.onChange(withFieldValue(now.values, path, source));
          }
        });
      };
      return row(
        <FileInput
          accept="image/*"
          variant="secondary"
          size="sm"
          disabled={disabled || storingImage}
          onFiles={([image]) => {
            if (image !== undefined) {
              pick(image);
            }
          }}
        >
          {fieldImage(values, path) === null ? "Choose image" : "Change image"}
        </FileInput>
      );
    }
    case "tool": {
      if (tool === undefined) {
        return null;
      }
      return row(
        <div className="w-48">
          <SelectField
            aria-label={field.label}
            fieldSize="sm"
            disabled={disabled}
            value={tool.value}
            options={field.options.map((option) => ({
              value: option.value,
              label: option.label,
            }))}
            onChange={(event) => {
              const picked = field.options.find(
                (option) => option.value === event.target.value
              );
              if (picked !== undefined && picked.value !== tool.value) {
                tool.onChange(picked.value);
              }
            }}
          />
        </div>
      );
    }
    case "point_price": {
      const price: number | undefined = points?.prices[field.point];
      if (points === undefined || price === undefined) {
        return null;
      }
      const shown = price.toFixed(points.pricePrecision);
      return row(
        <div className="w-32">
          <TextField
            key={inputKey}
            type="number"
            inputMode="decimal"
            fieldSize="sm"
            aria-label={field.label}
            step="any"
            disabled={disabled}
            defaultValue={shown}
            onChange={(event) => {
              const typed = typedNumber(event.target.value);
              if (typed !== null) {
                points.onChange(field.point, typed);
              }
            }}
            onBlur={(event) => {
              event.currentTarget.value = shown;
            }}
          />
        </div>
      );
    }
  }
}
