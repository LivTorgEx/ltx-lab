import { useId, useMemo, useState } from "react";
import { ChevronDown } from "lucide-react";
import { getSupportedIndicators } from "klinecharts";
import {
  ActionMenu,
  Button,
  Dialog,
  DialogActions,
  Icon,
  Tab,
  Tabs,
  Text,
  type ActionMenuEntry,
} from "@livtorgex/ui-kit";

import { useChart } from "../context/chart";
import { useChartSettings } from "../context/chartSettings";
import { usePnlSeriesSettings } from "../context/pnlSeriesSettings";
import { readChartTheme } from "../display/chartTheme";
import { indicatorInputs } from "../indicators/indicatorInputs";
import { useIndicatorOperations } from "../indicators/indicatorOperations";
import {
  indicatorDefaultsOfDraft,
  indicatorSettingsDraft,
  indicatorSettingsDraftOfDefaults,
  indicatorSettingsSession,
  indicatorStyleOf,
  numericParams,
  templateCalcParams,
  type IndicatorSettingsDraft,
} from "../indicators/indicatorSettings";
import { indicatorVisibilityFilter } from "../indicators/indicatorVisibility";
import {
  BACKTEST_PNL_DESCRIPTION,
  BOT_PNL_DESCRIPTION,
  DEFAULT_BOT_PNL_SETTINGS,
  DEFAULT_PNL_SERIES_SETTINGS,
  type PnlSeriesSettings,
} from "../indicators/pnlSeries";
import {
  INDICATOR_DEFAULTS_SAVED,
  indicatorDefaultsOf,
  useIndicatorLibrary,
  withIndicatorDefaults,
} from "../settings/indicatorLibraryStorage";
import type { KLineChartNotice } from "../types/client/notice";
import { useUndo } from "../undo/undoContext";
import { indicatorLegendTitle } from "../utils/indicatorTooltip";
import { IndicatorInputsTab } from "./IndicatorInputsTab";
import { indicatorCatalog } from "./IndicatorsDialog";
import { IndicatorStyleTab } from "./IndicatorStyleTab";
import { IndicatorVisibilityTab } from "./IndicatorVisibilityTab";

type Props = {
  /** Settings name of the chart (`chartSettingName`). */
  name: string;
  /** The indicator whose settings are shown (a stored indicator or a PnL series). */
  indicatorId: string;
  onClose: () => void;
  /** The chart's timeframe (seconds): the Visibility preview on its interval. */
  timeframe?: number | null;
  /** "Defaults saved" and the storage failures of Save as default. */
  onNotice?: (notice: KLineChartNotice) => void;
};

type TabId = "inputs" | "style" | "visibility";

const TAB_LABELS: Readonly<Record<TabId, string>> = {
  inputs: "Inputs",
  style: "Style",
  visibility: "Visibility",
};

function samePnlSettings(
  left: PnlSeriesSettings,
  right: PnlSeriesSettings
): boolean {
  return (
    left.hidden.length === right.hidden.length &&
    left.hidden.every((line) => right.hidden.includes(line))
  );
}

/**
 * An indicator's Settings dialog (TradingView's): the indicator's name as the title, the
 * Inputs (its calc params under their input names), Style (each line, bar and circle) and
 * Visibility (the intervals it is drawn on) tabs, and Defaults (Reset settings, Save as
 * default), Cancel and Ok. Every change is drawn at once; Cancel draws the indicator as it
 * was, Ok stores it in one undo entry. A PnL series ("Backtest PnL", "Bot PnL") has the Style
 * tab only: the checkboxes of its lines.
 */
export function IndicatorSettingsDialog({
  name,
  indicatorId,
  onClose,
  timeframe = null,
  onNotice,
}: Props) {
  const chart = useChart();
  const settings = useChartSettings();
  const pnl = usePnlSeriesSettings(indicatorId);
  const { push } = useUndo();
  const styleOf = useMemo(
    () => (chart === null ? undefined : indicatorStyleOf(chart)),
    [chart]
  );
  const operations = useIndicatorOperations(
    name,
    styleOf === undefined ? {} : { styleOf }
  );
  const { library, update: updateLibrary } = useIndicatorLibrary(onNotice);
  const theme = useMemo(() => readChartTheme(chart?.getDom() ?? null), [chart]);
  const baseId = useId();
  const tabId = (id: TabId) => `${baseId}-tab-${id}`;
  const panelId = `${baseId}-panel`;

  // What the dialog opened with: the stored indicator on the chart and its preview session.
  const [opened] = useState(() => {
    const item = settings.indicators.find((entry) => entry.id === indicatorId);
    if (
      pnl !== undefined ||
      chart === null ||
      operations === null ||
      item === undefined
    ) {
      return null;
    }
    const live = chart.getIndicators({ id: item.id })[0];
    const catalogLabel = indicatorCatalog(getSupportedIndicators()).find(
      (entry) => entry.name === item.indicator.name
    )?.label;
    const legendTitle = indicatorLegendTitle({
      name: item.indicator.name,
      shortName: live?.shortName ?? item.indicator.name,
    });
    const shown = indicatorVisibilityFilter({
      timeframe,
      indicatorsVisible: settings.drawings.indicatorsVisible,
    });
    return {
      item,
      title: catalogLabel ?? legendTitle,
      session: indicatorSettingsSession({
        chart,
        item,
        operations,
        label: `Change ${legendTitle} settings`,
        shown,
      }),
      draft: indicatorSettingsDraft(
        item,
        live === undefined ? [] : (numericParams(live.calcParams) ?? [])
      ),
    };
  });
  const [pnlOpened] = useState(() => pnl?.settings ?? null);

  const [draft, setDraft] = useState<IndicatorSettingsDraft | null>(
    opened?.draft ?? null
  );
  const [pnlDraft, setPnlDraft] = useState<PnlSeriesSettings | null>(pnlOpened);
  const [tab, setTab] = useState<TabId | null>(null);
  const [revision, setRevision] = useState(0);

  const edit = (next: IndicatorSettingsDraft, replaced: boolean = false) => {
    opened?.session.preview(next);
    setDraft(next);
    if (replaced) {
      setRevision((previous) => previous + 1);
    }
  };

  const editPnl = (next: PnlSeriesSettings) => {
    pnl?.onChange(next);
    setPnlDraft(next);
  };

  const cancel = () => {
    if (pnl !== undefined && pnlOpened !== null && pnlDraft !== null) {
      if (!samePnlSettings(pnlDraft, pnlOpened)) {
        pnl.onChange(pnlOpened);
      }
    } else {
      opened?.session.cancel();
    }
    onClose();
  };

  const ok = () => {
    if (pnl !== undefined && pnlOpened !== null && pnlDraft !== null) {
      if (!samePnlSettings(pnlDraft, pnlOpened)) {
        const apply = pnl.onChange;
        const before = pnlOpened;
        const after = pnlDraft;
        push({
          label: `Change ${pnl.name} settings`,
          undo: () => apply(before),
          redo: () => apply(after),
        });
      }
    } else if (opened !== null && draft !== null) {
      opened.session.commit(draft);
    }
    onClose();
  };

  const resetSettings = () => {
    if (pnl !== undefined) {
      editPnl(
        pnl.kind === "report"
          ? DEFAULT_BOT_PNL_SETTINGS
          : DEFAULT_PNL_SERIES_SETTINGS
      );
      return;
    }
    if (opened === null || draft === null || chart === null) {
      return;
    }
    const templateName = opened.item.indicator.name;
    const factory =
      indicatorCatalog(getSupportedIndicators()).find(
        (entry) => entry.name === templateName
      )?.calcParams ??
      templateCalcParams(chart, templateName) ??
      draft.calcParams;
    edit(
      indicatorSettingsDraftOfDefaults(
        indicatorDefaultsOf(library, templateName),
        factory
      ),
      true
    );
  };

  const saveAsDefault = () => {
    if (opened === null || draft === null) {
      return;
    }
    const templateName = opened.item.indicator.name;
    const defaults = indicatorDefaultsOfDraft(draft);
    if (
      updateLibrary((saved) =>
        withIndicatorDefaults(saved, templateName, defaults)
      )
    ) {
      onNotice?.({ kind: "done", message: INDICATOR_DEFAULTS_SAVED });
    }
  };

  const defaultsItems: ActionMenuEntry[] = [
    {
      kind: "action",
      id: "reset_settings",
      label: "Reset settings",
      onSelect: resetSettings,
    },
  ];
  if (pnl === undefined) {
    defaultsItems.push({
      kind: "action",
      id: "save_as_default",
      label: "Save as default",
      onSelect: saveAsDefault,
    });
  }

  const inputs =
    opened === null || draft === null
      ? []
      : indicatorInputs(opened.item.indicator.name, draft.calcParams.length);
  const figures =
    opened === null || draft === null ? [] : opened.session.figures(draft);
  const tabs: TabId[] = [];
  if (pnl !== undefined) {
    tabs.push("style");
  } else if (opened !== null) {
    if (inputs.length > 0) {
      tabs.push("inputs");
    }
    if (figures.length > 0) {
      tabs.push("style");
    }
    tabs.push("visibility");
  }
  const current = tab !== null && tabs.includes(tab) ? tab : (tabs[0] ?? null);

  const panel = () => {
    if (pnl !== undefined) {
      return pnlDraft === null ? null : (
        <IndicatorStyleTab
          kind="pnl_lines"
          settings={pnlDraft}
          onChange={editPnl}
        />
      );
    }
    if (draft === null || current === null) {
      return (
        <Text variant="body-sm" tone="muted">
          This indicator has no settings.
        </Text>
      );
    }
    switch (current) {
      case "inputs":
        return (
          <IndicatorInputsTab
            inputs={inputs}
            calcParams={draft.calcParams}
            onChange={(calcParams) => edit({ ...draft, calcParams })}
            theme={theme}
            revision={revision}
          />
        );
      case "style":
        return (
          <IndicatorStyleTab
            kind="figures"
            figures={figures}
            style={draft.style}
            onChange={(style) => edit({ ...draft, style })}
            theme={theme}
            revision={revision}
          />
        );
      case "visibility":
        return (
          <IndicatorVisibilityTab
            value={draft.visibility}
            onChange={(visibility) => edit({ ...draft, visibility })}
          />
        );
    }
  };

  const editable = pnl !== undefined || opened !== null;

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) {
          cancel();
        }
      }}
      title={pnl?.name ?? opened?.title ?? "Indicator settings"}
      description={
        pnl === undefined
          ? undefined
          : pnl.kind === "report"
            ? BOT_PNL_DESCRIPTION
            : BACKTEST_PNL_DESCRIPTION
      }
      size="md"
      fullScreen="auto"
      restoreFocus
      actions={
        <DialogActions>
          {editable ? (
            <ActionMenu
              label="Defaults"
              align="start"
              side="top"
              items={defaultsItems}
              renderTrigger={() => (
                <Button type="button" variant="secondary" size="sm">
                  Defaults
                  <Icon icon={ChevronDown} size="sm" tone="current" />
                </Button>
              )}
            />
          ) : null}
          <div className="flex-1" />
          <Button type="button" variant="secondary" size="sm" onClick={cancel}>
            Cancel
          </Button>
          {editable ? (
            <Button type="button" variant="primary" size="sm" onClick={ok}>
              Ok
            </Button>
          ) : null}
        </DialogActions>
      }
    >
      <div className="flex min-h-0 flex-col gap-4">
        {tabs.length > 1 ? (
          <Tabs ariaLabel="Indicator settings sections">
            {tabs.map((id) => (
              <Tab
                key={id}
                id={tabId(id)}
                aria-controls={panelId}
                selected={id === current}
                onClick={() => setTab(id)}
              >
                {TAB_LABELS[id]}
              </Tab>
            ))}
          </Tabs>
        ) : null}
        <div
          id={panelId}
          role="tabpanel"
          {...(current === null ? {} : { "aria-labelledby": tabId(current) })}
          className="min-w-0"
        >
          {panel()}
        </div>
      </div>
    </Dialog>
  );
}
