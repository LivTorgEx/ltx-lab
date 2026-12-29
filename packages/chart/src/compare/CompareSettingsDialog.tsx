import { useState } from "react";
import {
  Button,
  Dialog,
  DialogActions,
  SelectField,
  Text,
} from "@livtorgex/ui-kit";

import type {
  ChartCompareMode,
  ChartComparePriceSource,
  ChartSettingsCompare,
} from "../types/client/chart";
import {
  COMPARE_MODES,
  COMPARE_MODE_LABELS,
  COMPARE_PRICE_SOURCES,
  COMPARE_PRICE_SOURCE_LABELS,
} from "./compareModes";

const MODE_OPTIONS = COMPARE_MODES.map((mode) => ({
  value: mode,
  label: COMPARE_MODE_LABELS[mode],
}));

const SOURCE_OPTIONS = COMPARE_PRICE_SOURCES.map((source) => ({
  value: source,
  label: COMPARE_PRICE_SOURCE_LABELS[source],
}));

/** What the dialog's Ok writes. */
export type CompareSettingsValues = {
  mode: ChartCompareMode;
  priceSource: ChartComparePriceSource;
};

type Props = {
  /** The compare being edited; `null` keeps the dialog closed. Remount it per compare (`key`). */
  item: ChartSettingsCompare | null;
  /** The compared symbol's name (the dialog title). */
  title: string;
  onClose: () => void;
  /** Ok: the edited values, written as one undo entry by the caller. */
  onSubmit: (values: CompareSettingsValues) => void;
};

/**
 * The settings of a compared symbol (legend gear, More → Settings…): its scale (Same % scale,
 * New price scale, New pane) and the bar value its line draws. Cancel leaves the compare as
 * it was; Ok writes both at once.
 */
export function CompareSettingsDialog({
  item,
  title,
  onClose,
  onSubmit,
}: Props) {
  const [mode, setMode] = useState<ChartCompareMode>(
    item?.mode ?? "same_percent"
  );
  const [priceSource, setPriceSource] = useState<ChartComparePriceSource>(
    item?.priceSource ?? "close"
  );

  return (
    <Dialog
      open={item !== null}
      onOpenChange={(open) => {
        if (!open) {
          onClose();
        }
      }}
      title={title}
      size="sm"
      fullScreen="auto"
      restoreFocus
      actions={
        <DialogActions>
          <Button type="button" variant="secondary" size="sm" onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="button"
            variant="primary"
            size="sm"
            onClick={() => onSubmit({ mode, priceSource })}
          >
            Ok
          </Button>
        </DialogActions>
      }
    >
      <div className="grid grid-cols-[minmax(0,8rem)_minmax(0,1fr)] items-center gap-x-4 gap-y-3">
        <Text as="span" variant="body-sm">
          Scale
        </Text>
        <SelectField
          aria-label="Scale"
          fieldSize="sm"
          value={mode}
          options={MODE_OPTIONS}
          onChange={(event) => {
            const next = COMPARE_MODES.find(
              (entry) => entry === event.target.value
            );
            if (next !== undefined) {
              setMode(next);
            }
          }}
        />
        <Text as="span" variant="body-sm">
          Price source
        </Text>
        <SelectField
          aria-label="Price source"
          fieldSize="sm"
          value={priceSource}
          options={SOURCE_OPTIONS}
          onChange={(event) => {
            const next = COMPARE_PRICE_SOURCES.find(
              (entry) => entry === event.target.value
            );
            if (next !== undefined) {
              setPriceSource(next);
            }
          }}
        />
      </div>
    </Dialog>
  );
}
