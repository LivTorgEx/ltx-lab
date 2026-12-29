import { createContext, useContext } from "react";

import type { PnlSeriesPane, PnlSeriesSettings } from "../indicators/pnlSeries";

/**
 * A PnL series indicator with a settings dialog, the "Backtest PnL" pane or a "Bot PnL" line:
 * the lines it draws. A "Bot PnL" line also has its pane, switched by the legend's Move to.
 */
export type PnlSeriesSettingsEntry =
  | {
      readonly kind: "report";
      /** The legend name, the dialog's title. */
      readonly name: string;
      readonly settings: PnlSeriesSettings;
      /** The dialog was saved. */
      readonly onChange: (settings: PnlSeriesSettings) => void;
      readonly pane: PnlSeriesPane;
      /** The legend's Move to picked a pane. */
      readonly onPaneChange: (pane: PnlSeriesPane) => void;
    }
  | {
      readonly kind: "run";
      readonly name: string;
      readonly settings: PnlSeriesSettings;
      readonly onChange: (settings: PnlSeriesSettings) => void;
    };

const NO_ENTRIES: ReadonlyMap<string, PnlSeriesSettingsEntry> = new Map();

/** The PnL series indicators of a chart with settings, by indicator id. */
export const PnlSeriesSettingsContext =
  createContext<ReadonlyMap<string, PnlSeriesSettingsEntry>>(NO_ENTRIES);

/** The settings of the PnL series indicator `indicatorId`; `undefined` for any other indicator. */
export function usePnlSeriesSettings(
  indicatorId: string | null
): PnlSeriesSettingsEntry | undefined {
  const entries = useContext(PnlSeriesSettingsContext);
  return indicatorId === null ? undefined : entries.get(indicatorId);
}
