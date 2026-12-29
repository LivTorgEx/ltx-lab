import { useMemo, useState } from "react";
import type { Chart } from "klinecharts";
import { ChevronDown, Plus, Trash2 } from "lucide-react";
import {
  Button,
  Icon,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Tab,
  Tabs,
  Text,
  type ButtonSize,
} from "@livtorgex/ui-kit";

import { useChart } from "../context/chart";
import { useChartSettings } from "../context/chartSettings";
import {
  CANDLE_PANE_ID,
  chartSettingsIndicatorStore,
  indicatorOperations,
  useIndicatorOperations,
} from "../indicators/indicatorOperations";
import { indicatorStyleOf } from "../indicators/indicatorSettings";
import {
  useIndicatorLibrary,
  withIndicatorTemplate,
  withoutIndicatorTemplate,
  type IndicatorLibraryTemplate,
} from "../settings/indicatorLibraryStorage";
import type { KLineChartNotice } from "../types/client/notice";
import { useUndo } from "../undo/undoContext";
import type { UndoEntry } from "../undo/undoStack";
import { loadChartSettings } from "../utils/chart";
import {
  addCatalogIndicator,
  isUserIndicator,
  useIndicatorCatalog,
} from "./IndicatorsDialog";
import { SaveIndicatorTemplateDialog } from "./SaveIndicatorTemplateDialog";

/**
 * Applies `template` as TradingView does: the chart's indicators are replaced by the
 * template's, as one undo entry ("Apply indicator template …").
 */
export function applyIndicatorTemplate(
  chart: Chart,
  settingsName: string,
  template: IndicatorLibraryTemplate,
  push: (entry: UndoEntry) => void
): void {
  const steps: UndoEntry[] = [];
  const operations = indicatorOperations({
    chart,
    store: chartSettingsIndicatorStore(settingsName),
    push: (entry) => steps.push(entry),
  });
  const current = loadChartSettings(settingsName)
    .indicators.filter((item) => isUserIndicator(item.indicator.name))
    .map((item) => item.id);
  if (current.length > 0) {
    operations.remove(current);
  }
  for (const item of template.indicators) {
    operations.create({
      indicator: item.indicator,
      placement:
        item.paneOptions?.id === CANDLE_PANE_ID
          ? { kind: "candle" }
          : { kind: "new" },
      ...(item.pin === undefined ? {} : { pin: item.pin }),
      ...(item.style === undefined ? {} : { style: item.style }),
      ...(item.visibility === undefined ? {} : { visibility: item.visibility }),
    });
  }
  if (steps.length > 0) {
    push({
      label: `Apply indicator template ${template.name}`,
      undo: () => {
        [...steps].reverse().forEach((step) => step.undo());
      },
      redo: () => {
        steps.forEach((step) => step.redo());
      },
    });
  }
}

type FavoritesTab = "indicators" | "templates";

type Props = {
  /** Settings name of the chart (`chartSettingName`). */
  name: string;
  /** "Template saved", and the reads and writes of the library that failed. */
  onNotice?: (notice: KLineChartNotice) => void;
  disabled?: boolean;
  size?: ButtonSize;
};

/**
 * The "Favorite indicators and templates" chevron next to Indicators, as TradingView's: the
 * Indicators tab adds a starred indicator; the Templates tab applies or removes a saved
 * template and saves the chart's indicators as a new one.
 */
export function IndicatorFavoritesMenu({
  name,
  onNotice,
  disabled = false,
  size = "sm",
}: Props) {
  const chart = useChart();
  const settings = useChartSettings();
  // A stored indicator is drawn with its Style tab values (`IndicatorSettingsDialog`).
  const styleOf = useMemo(
    () => (chart === null ? undefined : indicatorStyleOf(chart)),
    [chart]
  );
  const operations = useIndicatorOperations(
    name,
    styleOf === undefined ? {} : { styleOf }
  );
  const { push } = useUndo();
  const { library, update } = useIndicatorLibrary(onNotice);
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<FavoritesTab>("indicators");
  const [saving, setSaving] = useState(false);
  const catalog = useIndicatorCatalog(open);

  const favorites = library.favorites.flatMap((favorite) => {
    const entry = catalog.find((item) => item.name === favorite);
    return entry === undefined ? [] : [entry];
  });
  const hasIndicators = settings.indicators.some((item) =>
    isUserIndicator(item.indicator.name)
  );

  const saveTemplate = (templateName: string) => {
    const indicators = loadChartSettings(name).indicators.filter((item) =>
      isUserIndicator(item.indicator.name)
    );
    const saved = update((current) =>
      withIndicatorTemplate(current, { name: templateName, indicators })
    );
    if (saved) {
      onNotice?.({ kind: "done", message: "Template saved" });
    }
  };

  return (
    <>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button
            type="button"
            variant="icon-ghost"
            size={size}
            disabled={disabled}
            aria-label="Favorite indicators and templates"
            title="Favorite indicators and templates"
          >
            <Icon icon={ChevronDown} size="sm" tone="current" />
          </Button>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-72 p-2">
          <div className="flex flex-col gap-2">
            <Tabs ariaLabel="Favorite indicators and templates">
              <Tab
                selected={tab === "indicators"}
                onClick={() => setTab("indicators")}
              >
                Indicators
              </Tab>
              <Tab
                selected={tab === "templates"}
                onClick={() => setTab("templates")}
              >
                Templates
              </Tab>
            </Tabs>
            {tab === "indicators" ? (
              favorites.length === 0 ? (
                <Text variant="body-sm" tone="muted">
                  No favorite indicators added yet
                </Text>
              ) : (
                <ul className="flex flex-col">
                  {favorites.map((entry) => (
                    <li key={entry.name}>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="w-full justify-start"
                        disabled={chart === null || operations === null}
                        onClick={() => {
                          if (chart !== null && operations !== null) {
                            addCatalogIndicator(
                              chart,
                              operations,
                              library,
                              entry
                            );
                            setOpen(false);
                          }
                        }}
                      >
                        {entry.label}
                      </Button>
                    </li>
                  ))}
                </ul>
              )
            ) : (
              <div className="flex flex-col gap-1">
                {library.templates.length === 0 ? (
                  <Text variant="body-sm" tone="muted">
                    No indicator templates saved yet
                  </Text>
                ) : (
                  <ul className="flex flex-col">
                    {library.templates.map((template) => (
                      <li key={template.name} className="flex items-center">
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="min-w-0 flex-1 justify-start"
                          disabled={chart === null}
                          onClick={() => {
                            if (chart !== null) {
                              applyIndicatorTemplate(
                                chart,
                                name,
                                template,
                                push
                              );
                              setOpen(false);
                            }
                          }}
                        >
                          {template.name}
                        </Button>
                        <Button
                          type="button"
                          variant="icon-ghost"
                          size="xs"
                          aria-label={`Remove template ${template.name}`}
                          title="Remove template"
                          onClick={() =>
                            update((current) =>
                              withoutIndicatorTemplate(current, template.name)
                            )
                          }
                        >
                          <Icon icon={Trash2} size="xs" tone="current" />
                        </Button>
                      </li>
                    ))}
                  </ul>
                )}
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="w-full justify-start"
                  disabled={!hasIndicators}
                  onClick={() => {
                    setOpen(false);
                    setSaving(true);
                  }}
                >
                  <Icon icon={Plus} size="sm" tone="current" />
                  Save indicator template…
                </Button>
              </div>
            )}
          </div>
        </PopoverContent>
      </Popover>
      <SaveIndicatorTemplateDialog
        open={saving}
        onOpenChange={setSaving}
        existingNames={library.templates.map((template) => template.name)}
        onSave={saveTemplate}
      />
    </>
  );
}
