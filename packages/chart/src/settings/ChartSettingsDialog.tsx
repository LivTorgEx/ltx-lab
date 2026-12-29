import { useEffect, useId, useMemo, useState, type ReactNode } from "react";
import {
  AlarmClock,
  ChartCandlestick,
  PenLine,
  Ruler,
  TextAlignStart,
} from "lucide-react";
import {
  Button,
  Dialog,
  DialogActions,
  Icon,
  Tab,
  Tabs,
} from "@livtorgex/ui-kit";

import { compareActive } from "../compare/compareSymbols";
import { useChart } from "../context/chart";
import { useChartSettings } from "../context/chartSettings";
import { useSymbolKey } from "../context/symbolKey";
import { readChartTheme } from "../display/chartTheme";
import type { ChartSettings } from "../types/client/chart";
import type { KLineChartNotice } from "../types/client/notice";
import { AlertsSettingsTab } from "./AlertsSettingsTab";
import { CanvasSettingsTab } from "./CanvasSettingsTab";
import { ScalesSettingsTab } from "./ScalesSettingsTab";
import { SettingsTemplateMenu } from "./SettingsTemplateMenu";
import { StatusLineSettingsTab } from "./StatusLineSettingsTab";
import { SymbolSettingsTab } from "./SymbolSettingsTab";
import { useSettingsDraft } from "./useSettingsDraft";

/** The tabs of the Settings dialog. */
export type ChartSettingsTab =
  | "symbol"
  | "status_line"
  | "scales"
  | "canvas"
  | "alerts";

/** The tabs in TradingView's order (Trading is the Display menu's; Events has no data). */
const TABS: readonly {
  id: ChartSettingsTab;
  label: string;
  icon: ReactNode;
}[] = [
  {
    id: "symbol",
    label: "Symbol",
    icon: <Icon icon={ChartCandlestick} size="sm" tone="current" />,
  },
  {
    id: "status_line",
    label: "Status line",
    icon: <Icon icon={TextAlignStart} size="sm" tone="current" />,
  },
  {
    id: "scales",
    label: "Scales and lines",
    icon: <Icon icon={Ruler} size="sm" tone="current" />,
  },
  {
    id: "canvas",
    label: "Canvas",
    icon: <Icon icon={PenLine} size="sm" tone="current" />,
  },
  {
    id: "alerts",
    label: "Alerts",
    icon: <Icon icon={AlarmClock} size="sm" tone="current" />,
  },
];

type Props = {
  /** Name of the stored chart settings (`loadChartSettings`). */
  name: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The tab shown when the dialog opens (More settings… opens Scales and lines). */
  initialTab?: ChartSettingsTab;
  /** The chart's alerts layer is mounted: the Alerts tab shows. */
  alertsAvailable?: boolean;
  /** The chart has an order-book feed: the Bid and ask rows can be chosen. */
  bidAskAvailable?: boolean;
  /** The price axis' current price to bar ratio, for Lock price to bar ratio. */
  priceToBarRatio?: () => number | null;
  /** "Template saved" and the template storage failures. */
  onNotice?: (notice: KLineChartNotice) => void;
  /**
   * The draft while the dialog is open, `null` once it closes: the chart shows the draft
   * (`settingsDialogPreview`) until Ok writes it or Cancel drops it.
   */
  onPreview?: (draft: ChartSettings | null) => void;
};

/**
 * The chart's Settings dialog: vertical tabs Symbol, Status line, Scales and lines, Canvas and
 * Alerts; footer Template, Cancel and Ok. It edits a draft of the settings stored under
 * `name`. Ok writes the draft with one partial update and one undo entry; Cancel, Esc and the
 * close button drop it.
 */
export function ChartSettingsDialog({
  name,
  open,
  onOpenChange,
  initialTab = "symbol",
  alertsAvailable = false,
  bidAskAvailable = false,
  priceToBarRatio,
  onNotice,
  onPreview,
}: Props) {
  const chart = useChart();
  const chartSettings = useChartSettings();
  const symbolKey = useSymbolKey();
  const { draft, revision, change, applyAppearance, commit } = useSettingsDraft(
    name,
    open
  );
  const theme = useMemo(() => readChartTheme(chart?.getDom() ?? null), [chart]);
  const baseId = useId();

  // Each opening starts on `initialTab`.
  const [tab, setTab] = useState(initialTab);
  const [shownOpen, setShownOpen] = useState(open);
  if (shownOpen !== open) {
    setShownOpen(open);
    if (open) {
      setTab(initialTab);
    }
  }

  useEffect(() => {
    onPreview?.(draft);
  }, [draft, onPreview]);

  const tabs = TABS.filter(({ id }) => id !== "alerts" || alertsAvailable);
  const current = tabs.some(({ id }) => id === tab) ? tab : "symbol";
  const tabId = (id: ChartSettingsTab) => `${baseId}-tab-${id}`;
  const panelId = `${baseId}-panel`;

  const ok = () => {
    commit();
    onOpenChange(false);
  };

  const panel = (settings: ChartSettings): ReactNode => {
    switch (current) {
      case "symbol":
        return (
          <SymbolSettingsTab
            settings={settings}
            onChange={change}
            chartType={chartSettings.chartType}
            theme={theme}
            revision={revision}
          />
        );
      case "status_line":
        return <StatusLineSettingsTab settings={settings} onChange={change} />;
      case "scales":
        return (
          <ScalesSettingsTab
            settings={settings}
            onChange={change}
            timeframe={chartSettings.timeframe}
            compareActive={compareActive(chartSettings.compare, symbolKey)}
            bidAskAvailable={bidAskAvailable}
            priceToBarRatio={priceToBarRatio}
            revision={revision}
          />
        );
      case "canvas":
        return (
          <CanvasSettingsTab
            settings={settings}
            onChange={change}
            theme={theme}
            revision={revision}
          />
        );
      case "alerts":
        return <AlertsSettingsTab settings={settings} onChange={change} />;
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Settings"
      size="lg"
      // One height on every tab, so the tab list stays under the pointer.
      height="fixed"
      fullScreen="auto"
      restoreFocus
      actions={
        draft === null ? undefined : (
          <DialogActions>
            <SettingsTemplateMenu
              draft={draft}
              onApply={applyAppearance}
              onNotice={onNotice}
            />
            <div className="flex-1" />
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => onOpenChange(false)}
            >
              Cancel
            </Button>
            <Button type="button" variant="primary" size="sm" onClick={ok}>
              Ok
            </Button>
          </DialogActions>
        )
      }
    >
      {draft === null ? null : (
        // The tab list stays in place and the tab's content scrolls beside it (under it below
        // `sm`, where the dialog is full screen).
        <div className="flex h-full min-h-0 gap-4 max-sm:flex-col">
          <div className="shrink-0">
            <Tabs ariaLabel="Settings sections" orientation="vertical">
              {tabs.map(({ id, label, icon }) => (
                <Tab
                  key={id}
                  id={tabId(id)}
                  aria-controls={panelId}
                  selected={id === current}
                  onClick={() => setTab(id)}
                >
                  <span className="flex items-center gap-2">
                    {icon}
                    {label}
                  </span>
                </Tab>
              ))}
            </Tabs>
          </div>
          {/* Keyed by the tab: another tab starts at its top. */}
          <div
            key={current}
            id={panelId}
            role="tabpanel"
            aria-labelledby={tabId(current)}
            className="min-h-0 min-w-0 flex-1 overflow-y-auto"
          >
            {panel(draft)}
          </div>
        </div>
      )}
    </Dialog>
  );
}
