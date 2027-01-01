import type { Chart } from "klinecharts";

import type { IndicatorCatalogEntry } from "../components/IndicatorsDialog";
import {
  CANDLE_PANE_ID,
  type IndicatorOperations,
  type IndicatorView,
} from "../indicators/indicatorOperations";
import {
  indicatorSettingsDraft,
  indicatorSettingsSession,
  numericParams,
} from "../indicators/indicatorSettings";
import type { ChartSettingsIndicator } from "../types/client/chart";
import { indicatorLegendTitle } from "../utils/indicatorTooltip";
import { commandFailed, commandOk } from "./chartCommandResult";
import type {
  AgentIndicatorOp,
  ChartAgentIndicator,
  ChartCommandResult,
} from "./chartCommandTypes";

/** What the indicator commands read and call on the chart now. */
export type AgentIndicatorContext = {
  /** The chart's indicator operations; `null` until the chart exists. */
  operations: Pick<
    IndicatorOperations,
    "remove" | "setHidden" | "moveToPane" | "pinToScale" | "setVisualOrder"
  > | null;
  /** The stored indicators now (the chart settings' `indicators`). */
  stored: () => readonly ChartSettingsIndicator[];
  /** Lock indicators is on: the legend offers no Remove and no Settings. */
  locked: boolean;
  /** The Indicators dialog's catalog now. */
  catalog: () => readonly IndicatorCatalogEntry[];
  /** Adds a catalog row as the Indicators dialog does; its id, `null` without its template. */
  add: (entry: IndicatorCatalogEntry) => string | null;
  /**
   * The Inputs tab's Ok of a stored indicator with `calcParams`; `false` when the indicator
   * does not take them (another count of inputs).
   */
  saveInputs: (
    item: ChartSettingsIndicator,
    calcParams: readonly number[]
  ) => boolean;
};

/**
 * An indicator action, as the Indicators dialog, the legend and the Settings dialog make it.
 * `create` returns the new indicator's id; the others return the indicator's id.
 */
export function agentIndicator(
  context: AgentIndicatorContext,
  op: AgentIndicatorOp
): ChartCommandResult<{ id: string | null }> {
  const { operations } = context;
  if (operations === null) {
    return commandFailed("not_available");
  }
  if (op.kind === "create") {
    const entry = context.catalog().find(({ name }) => name === op.name);
    if (entry === undefined) {
      return commandFailed("unknown_indicator");
    }
    const id = context.add(entry);
    return id === null ? commandFailed("unknown_indicator") : commandOk({ id });
  }
  const item = context.stored().find(({ id }) => id === op.id);
  if (item === undefined) {
    return commandFailed("unknown_indicator");
  }
  const done = (changed: boolean): ChartCommandResult<{ id: string | null }> =>
    changed ? commandOk({ id: item.id }) : commandFailed("not_available");
  switch (op.kind) {
    case "remove":
      return context.locked
        ? commandFailed("not_available")
        : done(operations.remove([item.id]));
    case "hide":
      // An indicator already in that state stays as it is.
      return (item.indicator.visible === false) === op.hidden
        ? commandOk({ id: item.id })
        : done(operations.setHidden(item.id, op.hidden));
    case "inputs":
      if (context.locked) {
        return commandFailed("not_available");
      }
      return op.calcParams.every(Number.isFinite) &&
        context.saveInputs(item, op.calcParams)
        ? commandOk({ id: item.id })
        : commandFailed("unknown_field");
    case "move":
      return done(operations.moveToPane(item.id, op.move));
    case "pin":
      return done(operations.pinToScale(item.id, op.pin));
    case "order":
      return done(operations.setVisualOrder(item.id, op.order));
  }
}

/**
 * The Inputs tab's Ok on the chart (`IndicatorSettingsDialog`): `calcParams` in place of the
 * stored ones, one undo entry labelled as the dialog labels it. `false` when the indicator
 * takes another count of inputs.
 */
export function saveIndicatorInputs(
  chart: Chart,
  operations: IndicatorOperations,
  item: ChartSettingsIndicator,
  calcParams: readonly number[],
  shown: (item: ChartSettingsIndicator) => boolean
): boolean {
  const live = chart.getIndicators({ id: item.id })[0];
  const draft = indicatorSettingsDraft(
    item,
    live === undefined ? [] : (numericParams(live.calcParams) ?? [])
  );
  if (
    draft.calcParams.length > 0 &&
    draft.calcParams.length !== calcParams.length
  ) {
    return false;
  }
  const title = indicatorLegendTitle({
    name: item.indicator.name,
    shortName: live?.shortName ?? item.indicator.name,
  });
  indicatorSettingsSession({
    chart,
    item,
    operations,
    label: `Change ${title} settings`,
    shown,
  }).commit({ ...draft, calcParams: [...calcParams] });
  return true;
}

/** The stored indicators as the state lists them, with their names and panes. */
export function agentIndicators(
  stored: readonly ChartSettingsIndicator[],
  live: readonly Pick<IndicatorView, "id" | "paneId">[],
  catalog: readonly IndicatorCatalogEntry[]
): ChartAgentIndicator[] {
  return stored.map((item) => {
    const { name } = item.indicator;
    const paneId =
      live.find(({ id }) => id === item.id)?.paneId ??
      item.paneOptions?.id ??
      CANDLE_PANE_ID;
    const params = item.indicator.calcParams;
    return {
      id: item.id,
      name,
      label: catalog.find((entry) => entry.name === name)?.label ?? name,
      calcParams: params === undefined ? null : numericParams(params),
      pane: paneId === CANDLE_PANE_ID ? "candle" : paneId,
      hidden: item.indicator.visible === false,
    };
  });
}
