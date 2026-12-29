import { useChartHotkey } from "../hooks/ui/useChartHotkey";

import { shortcutCombo } from "../constants/shortcuts";
import { useUndo } from "../undo/undoContext";
import {
  changePriceScale,
  chartPriceScaleStore,
  priceScaleHotkeyChange,
  priceScaleHotkeyShortcut,
  type PriceScaleHotkey,
} from "./priceScaleMenuItems";

type Options = {
  /** Settings name of the chart (`chartSettingName`). */
  name: string;
  /** Keyboard shortcuts of this chart are on (the active chart). */
  enabled: boolean;
  /** A same-% compare forces Percent: Alt+P and Alt+L do nothing then. */
  compareActive: boolean;
};

/**
 * The price-scale keys of TradingView: Alt+I Invert scale, Alt+P Percent ↔ Regular,
 * Alt+L Logarithmic ↔ Regular. Each change is one undo entry.
 */
export function usePriceScaleHotkeys({
  name,
  enabled,
  compareActive,
}: Options): void {
  const { push } = useUndo();

  const run = (hotkey: PriceScaleHotkey) => (event: KeyboardEvent) => {
    const store = chartPriceScaleStore(name);
    const change = priceScaleHotkeyChange(hotkey, store.read(), compareActive);
    if (change === null) {
      return;
    }
    event.preventDefault();
    changePriceScale(store, change, push);
  };

  useChartHotkey(
    shortcutCombo(priceScaleHotkeyShortcut("invert")),
    run("invert"),
    {
      enabled,
    }
  );
  useChartHotkey(
    shortcutCombo(priceScaleHotkeyShortcut("percent")),
    run("percent"),
    { enabled }
  );
  useChartHotkey(shortcutCombo(priceScaleHotkeyShortcut("log")), run("log"), {
    enabled,
  });
}
