import { useChartHotkey } from "../hooks/ui/useChartHotkey";

import { shortcutCombo } from "../constants/shortcuts";
import { SCREENSHOT_SHORTCUTS } from "./captureChart";

type Options = {
  /** Keyboard shortcuts of this chart are on (the active chart). */
  enabled: boolean;
  /** The browser can put an image on the clipboard. */
  canCopy: boolean;
  onDownload: () => void;
  onCopy: () => void;
};

/**
 * Snapshot shortcuts of the active chart: Ctrl+Alt+S downloads the image, Ctrl+Shift+S copies
 * it (Cmd for Ctrl on Apple platforms). Both call `preventDefault`, so the browser's own
 * actions for the keys do not run; a held key does not repeat the snapshot. The copy runs
 * inside the key handler, which keeps the user activation the clipboard needs.
 */
export function useScreenshotHotkeys({
  enabled,
  canCopy,
  onDownload,
  onCopy,
}: Options) {
  const run = (action: () => void) => (event: KeyboardEvent) => {
    event.preventDefault();
    if (!event.repeat) {
      action();
    }
  };

  useChartHotkey(
    shortcutCombo(SCREENSHOT_SHORTCUTS.download),
    run(onDownload),
    {
      enabled,
    }
  );
  useChartHotkey(shortcutCombo(SCREENSHOT_SHORTCUTS.copy), run(onCopy), {
    enabled: enabled && canCopy,
  });
}
