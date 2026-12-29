import { useEffect, useMemo, useState, useSyncExternalStore } from "react";

import type { KLineChartNotice } from "../../types/client/notice";

/** Text of the notice when the browser refuses fullscreen. */
export const FULLSCREEN_UNAVAILABLE = "Fullscreen is not available";

/** The parts of `document` fullscreen mode uses. */
export type FullscreenDocument = {
  readonly fullscreenElement: object | null;
  readonly documentElement: { requestFullscreen: () => Promise<void> };
  exitFullscreen: () => Promise<void>;
  addEventListener: (type: "fullscreenchange", listener: () => void) => void;
  removeEventListener: (type: "fullscreenchange", listener: () => void) => void;
};

/** Fullscreen mode of one chart: whether it is on, and the commands. */
export type FullscreenController = {
  isActive: () => boolean;
  subscribe: (listener: () => void) => () => void;
  /** Enters fullscreen mode, or leaves it while it is on. */
  toggle: () => Promise<void>;
  exit: () => Promise<void>;
};

/**
 * Fullscreen mode of the main menu and Shift+F: the document goes fullscreen (so kit portals
 * and the app's toasts stay visible); the chart keeps its place in the page. A refused request
 * sends "Fullscreen is not available" to `notify` and leaves the mode off; leaving fullscreen
 * (Esc) turns it off.
 */
export function fullscreenController(
  documentOf: () => FullscreenDocument,
  notify: (notice: KLineChartNotice) => void
): FullscreenController {
  let active = false;
  const listeners = new Set<() => void>();
  const set = (value: boolean) => {
    if (active !== value) {
      active = value;
      listeners.forEach((listener) => listener());
    }
  };
  const onChange = () => {
    if (documentOf().fullscreenElement === null) {
      set(false);
    }
  };
  const enter = async () => {
    try {
      await documentOf().documentElement.requestFullscreen();
    } catch (error) {
      notify({
        kind: "failed",
        message: FULLSCREEN_UNAVAILABLE,
        error: error instanceof Error ? error.message : null,
      });
      return;
    }
    set(true);
  };
  const exit = async () => {
    set(false);
    const document = documentOf();
    if (document.fullscreenElement === null) {
      return;
    }
    try {
      await document.exitFullscreen();
    } catch {
      // The document already left fullscreen.
    }
  };
  return {
    isActive: () => active,
    subscribe: (listener) => {
      listeners.add(listener);
      if (listeners.size === 1) {
        documentOf().addEventListener("fullscreenchange", onChange);
      }
      return () => {
        listeners.delete(listener);
        if (listeners.size === 0) {
          documentOf().removeEventListener("fullscreenchange", onChange);
        }
      };
    },
    toggle: () => (active ? exit() : enter()),
    exit,
  };
}

const notActive = () => false;

/** Fullscreen mode of a chart: `active` while the document is fullscreen. */
export type FullscreenState = {
  active: boolean;
  toggle: () => void;
  exit: () => void;
};

/**
 * Fullscreen mode (main menu, Shift+F) of the chart that calls it. A refused request goes to
 * `onNotice`; without it the chart stays silent. The state is the same object until `active`
 * changes, so a memoized toolbar that takes it keeps its props.
 */
export function useFullscreen(
  onNotice?: (notice: KLineChartNotice) => void
): FullscreenState {
  const [fullscreen] = useState(() => {
    let notify: ((notice: KLineChartNotice) => void) | undefined;
    return {
      controller: fullscreenController(
        () => document,
        (notice) => notify?.(notice)
      ),
      setNotify: (next: ((notice: KLineChartNotice) => void) | undefined) => {
        notify = next;
      },
    };
  });
  useEffect(() => {
    fullscreen.setNotify(onNotice);
  }, [fullscreen, onNotice]);
  const { controller } = fullscreen;
  const active = useSyncExternalStore(
    controller.subscribe,
    controller.isActive,
    notActive
  );
  return useMemo(
    () => ({
      active,
      toggle: () => {
        void controller.toggle();
      },
      exit: () => {
        void controller.exit();
      },
    }),
    [active, controller]
  );
}
