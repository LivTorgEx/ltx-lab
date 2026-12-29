import {
  useEffect,
  useEffectEvent,
  useId,
  useLayoutEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  useSyncExternalStore,
  type PropsWithChildren,
} from "react";
import { useQueryClient } from "@tanstack/react-query";

import { useChart } from "../context/chart";
import { useChartSettings } from "../context/chartSettings";
import { useKLineChartDataAdapter } from "../context/dataAdapterContext";
import { useSymbolKey } from "../context/symbolKey";
import {
  intervalPlan,
  planSourceTimeframe,
  timeframesKey,
  timeframesOfKey,
  type IntervalPlan,
} from "../data/customIntervals";
import { fetchKLines } from "../data/klineQuery";
import { formatChartTimestamp } from "../navigation/dateFormats";
import { effectiveTimeZone, zonedDateTime } from "../navigation/timeZones";
import type { ChartReplaySession } from "../types/client/chart";
import { partialUpdateChartSettings } from "../utils/chart";
import { notifyChartSettingsUpdated } from "../utils/chartEvents";
import { firstAvailableDay } from "./firstAvailableDay";
import {
  ReplayFeedContext,
  ReplaySessionContext,
  createReplayFeedSlot,
  type ReplaySession,
} from "./replayContext";
import {
  replayBarEnd,
  replayUpdateIntervals,
  type ReplayStartPoint,
} from "./replayIntervals";
import {
  REPLAY_OFF,
  randomReplayBar,
  replayContinue,
  replayControls,
  replayCursor,
  replayDateStart,
  replayReducer,
  replaySessionOf,
  replayStartTime,
  replayStepDelay,
  replayStepInterval,
  replayStepTimeframe,
  type ReplayContinue,
  type ReplayRange,
  type ReplayState,
} from "./replayState";
import { replayAvailability } from "./replaySupport";
import {
  DEFAULT_REPLAY_SYNC_MODE,
  replaySyncAvailable,
  replaySyncHub,
  type ReplaySyncEvent,
  type ReplaySyncMode,
} from "./replaySync";
import { useReplayStartPicker } from "./useReplayStartPicker";

const DAY_SECONDS = 86_400;

function subscribeNothing(): () => void {
  return () => {};
}

function currentChartOnly(): ReplaySyncMode {
  return DEFAULT_REPLAY_SYNC_MODE;
}

/** Continue on another interval: it starts once the chart shows that interval. */
type PendingContinue = { start: ReplayContinue; from: number };

type Props = PropsWithChildren<{
  /** `features.replay` with a replay source: off ends a running replay and hides the controls. */
  enabled: boolean;
  /** Chart timeframe (s). A switch during a replay keeps the bars closed by the cursor bar's close. */
  timeframe: number;
  /** Keyboard shortcuts of this chart are on (the active chart, `useActiveChart`). */
  hotkeysEnabled: boolean;
  /**
   * A bounded source (backtest replay): the cursor stays in `[start, end)`, the update interval
   * is "Same as chart" only, and Jump to real-time chart shows the whole run. Omitted: market
   * replay.
   */
  range?: ReplayRange | null;
  /** The cursor (`ReplaySession.cursor`) changed; `null` when no replay is running. */
  onCursorChange?: (cursor: number | null) => void;
  /** The replay status changed; `off` also while replay is turned off. */
  onStatusChange?: (status: ReplayState["status"]) => void;
  /**
   * Storage name of the chart settings: the interval Continue switches to and the last session
   * it resumes (`replay.lastSession`). Omitted: no Continue.
   */
  settingsName?: string;
  /** The intervals the market source has (update intervals, Continue, the first available day). */
  supportedTimeframes?: readonly number[];
  /** The Simulation's forecast is passed to the chart: no replay controls. */
  forecast?: boolean;
  /**
   * The chart's layout: "Replay on ▸ Current chart / All charts" (`replay/replaySync.ts`),
   * shown while the layout holds another chart.
   */
  layoutId?: string;
  /** The key the bars load with, when it differs from the chart's symbol key. */
  dataSymbolKey?: string;
}>;

/**
 * Bar replay of the chart in `ChartContext`: the replay state (pure reducer), the start
 * points, play with the speed, the layout's replay sync, the last session for Continue and
 * the slot the replay data loader feeds through. A running replay ends when the chart or its
 * symbol changes, or replay is turned off, hidden or unavailable.
 */
export function ReplayProvider({
  enabled,
  timeframe,
  hotkeysEnabled,
  range = null,
  onCursorChange,
  onStatusChange,
  settingsName,
  supportedTimeframes = [],
  forecast = false,
  layoutId,
  dataSymbolKey,
  children,
}: Props) {
  const chart = useChart();
  const settings = useChartSettings();
  const symbolKey = useSymbolKey();
  const queryClient = useQueryClient();
  const adapter = useKLineChartDataAdapter();
  const [state, dispatch] = useReducer(replayReducer, REPLAY_OFF);

  const availability = replayAvailability({
    enabled,
    forecast,
    chartType: settings.chartType,
  });
  const shown = availability.kind !== "hidden";
  const available = availability.kind === "available";

  const [slot] = useState(() => createReplayFeedSlot(dispatch));
  // The layout's sync calls this chart outside rendering: it reads the latest render here.
  const onSyncEvent = useRef<(event: ReplaySyncEvent) => void>(() => {});

  const [pendingContinue, setPendingContinue] =
    useState<PendingContinue | null>(null);
  const [firstDaySearch, setFirstDaySearch] = useState(0);

  // A replay belongs to one chart and one symbol; turning replay off ends it.
  const [owner, setOwner] = useState({ chart, symbolKey });
  if (owner.chart !== chart || owner.symbolKey !== symbolKey) {
    setOwner({ chart, symbolKey });
    setPendingContinue(null);
    setFirstDaySearch(0);
    if (state.status !== "off") {
      dispatch({ type: "exit" });
    }
  } else if (!available && state.status !== "off") {
    dispatch({ type: "exit" });
  }
  // Continue on another interval starts once the chart shows it; another switch drops it.
  if (pendingContinue !== null) {
    if (pendingContinue.start.timeframe === timeframe) {
      setPendingContinue(null);
      if (available) {
        dispatch({
          type: "start",
          point: pendingContinue.start.point,
          timeframe,
        });
      }
    } else if (pendingContinue.from !== timeframe) {
      setPendingContinue(null);
    }
  }
  // Applied before the children render, so the replay loader never loads the bars of the new
  // timeframe with the old cursor.
  if (state.status === "active" && state.target.timeframe !== timeframe) {
    dispatch({ type: "timeframe", timeframe });
  }

  const rangeStart = range?.start ?? null;
  const rangeEnd = range?.end ?? null;
  const replayRange = useMemo<ReplayRange | null>(
    () =>
      rangeStart === null || rangeEnd === null
        ? null
        : { start: rangeStart, end: rangeEnd },
    [rangeStart, rangeEnd]
  );
  const supportedKey = timeframesKey(supportedTimeframes);
  const supported = useMemo(
    () => timeframesOfKey(supportedKey),
    [supportedKey]
  );
  const updateIntervals = useMemo(
    () => replayUpdateIntervals(timeframe, supported, replayRange !== null),
    [timeframe, supported, replayRange]
  );
  const loadSymbolKey = dataSymbolKey ?? symbolKey;

  // Continue: the last session of this symbol, stored with the chart settings.
  const storedSession =
    settingsName === undefined ? null : settings.replay.lastSession;
  const continueStart = replayContinue(
    storedSession,
    symbolKey,
    replayRange,
    supported
  );
  const saveName =
    settingsName !== undefined && replayRange === null && symbolKey !== ""
      ? settingsName
      : null;
  const savedKey = useRef<string | null>(null);
  const saveLastSession = (session: ChartReplaySession | null) => {
    if (saveName === null || session === null) {
      return;
    }
    const key = `${session.symbolKey}|${session.timeframe}|${session.cursorTime}`;
    if (savedKey.current === key) {
      return;
    }
    savedKey.current = key;
    partialUpdateChartSettings(saveName, { replay: { lastSession: session } });
    notifyChartSettingsUpdated(saveName);
  };
  const onSessionPaused = useEffectEvent(saveLastSession);
  // Saved whenever a loaded replay stands still (paused, stepped); while playing, on exit.
  const paused =
    state.status === "active" && !state.playing
      ? replaySessionOf(state, symbolKey)
      : null;
  const pausedSymbol = paused?.symbolKey ?? null;
  const pausedTimeframe = paused?.timeframe ?? null;
  const pausedCursor = paused?.cursorTime ?? null;
  useEffect(() => {
    if (
      pausedSymbol === null ||
      pausedTimeframe === null ||
      pausedCursor === null
    ) {
      return;
    }
    onSessionPaused({
      symbolKey: pausedSymbol,
      timeframe: pausedTimeframe,
      cursorTime: pausedCursor,
    });
  }, [pausedSymbol, pausedTimeframe, pausedCursor]);

  // Replay on all charts of the layout.
  const memberId = useId();
  const hub = useMemo(
    () => (layoutId === undefined ? null : replaySyncHub(layoutId)),
    [layoutId]
  );
  const syncMode = useSyncExternalStore(
    hub === null ? subscribeNothing : hub.subscribe,
    hub === null ? currentChartOnly : hub.mode,
    hub === null ? currentChartOnly : hub.mode
  );
  // "Replay on" shows from the layout's second chart on.
  const syncShown = () => replaySyncAvailable(hub);
  const syncAvailable = useSyncExternalStore(
    hub === null ? subscribeNothing : hub.subscribe,
    syncShown,
    syncShown
  );
  /** This chart drives the layout's replay: its steps reach the other charts. */
  const driving = useRef(false);
  /** The driver's newest edge (ms) this chart follows; `null` while it drives or follows none. */
  const followEdge = useRef<number | null>(null);
  const publish = (event: ReplaySyncEvent) => hub?.publish(memberId, event);
  useEffect(() => {
    if (hub === null) {
      return;
    }
    return hub.join(memberId, (event) => onSyncEvent.current(event));
  }, [hub, memberId]);

  /** A user action on this chart: it drives the layout's replay from now on. */
  const drive = () => {
    followEdge.current = null;
    if (!driving.current) {
      driving.current = true;
      publish({ type: "drive" });
    }
  };

  const startAt = (point: ReplayStartPoint) => {
    if (!available) {
      return;
    }
    drive();
    setPendingContinue(null);
    setFirstDaySearch(0);
    dispatch({ type: "start", point, timeframe });
  };

  // The feed's hooks and the sync member of the latest render.
  useLayoutEffect(() => {
    const onLoaded = (generation: number, cursor: number | null) => {
      if (state.status !== "active" || state.target.generation !== generation) {
        return;
      }
      if (driving.current) {
        publish({
          type: "start",
          edge: replayBarEnd(
            cursor ?? state.target.cursor,
            replayStepTimeframe(state.target)
          ),
          marker: state.start,
        });
        return;
      }
      // The driver may have moved on while this chart loaded its start.
      if (followEdge.current !== null) {
        slot.advanceTo(followEdge.current);
      }
    };
    const onAdvanced = (generation: number, cursor: number) => {
      if (
        driving.current &&
        state.status === "active" &&
        state.target.generation === generation
      ) {
        publish({
          type: "advance",
          edge: replayBarEnd(cursor, replayStepTimeframe(state.target)),
        });
      }
    };
    slot.setHooks({ onLoaded, onAdvanced });
    onSyncEvent.current = (event) => {
      switch (event.type) {
        case "start":
          if (!available) {
            return;
          }
          driving.current = false;
          followEdge.current = event.edge;
          setPendingContinue(null);
          setFirstDaySearch(0);
          dispatch({
            type: "start",
            point: { kind: "edge", edge: event.edge, marker: event.marker },
            timeframe,
          });
          return;
        case "advance":
          if (driving.current || state.status !== "active") {
            return;
          }
          followEdge.current = Math.max(
            followEdge.current ?? Number.NEGATIVE_INFINITY,
            event.edge
          );
          slot.advanceTo(event.edge);
          return;
        case "drive":
          driving.current = false;
          dispatch({ type: "pause" });
          return;
        case "jump":
          driving.current = false;
          followEdge.current = null;
          dispatch({ type: "jumpToRealtime" });
          return;
        case "exit":
          driving.current = false;
          followEdge.current = null;
          dispatch({ type: "exit" });
          return;
      }
    };
  });

  // Select the first available day: pages back through the symbol's day bars.
  const onFirstDay = useEffectEvent((open: number | null) => {
    setFirstDaySearch(0);
    if (open !== null) {
      startAt({ kind: "time", time: open });
    }
  });
  const firstDayPlan = useMemo<IntervalPlan>(
    () => intervalPlan(DAY_SECONDS, supported) ?? { kind: "native", timeframe },
    [supported, timeframe]
  );
  useEffect(() => {
    if (firstDaySearch === 0) {
      return;
    }
    let cancelled = false;
    void firstAvailableDay({
      load: (params) =>
        fetchKLines(queryClient, adapter.loadBars, loadSymbolKey, params),
      timeframe: planSourceTimeframe(firstDayPlan),
      now: Date.now(),
    }).then((open) => {
      if (!cancelled) {
        onFirstDay(open);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [
    firstDaySearch,
    queryClient,
    adapter.loadBars,
    loadSymbolKey,
    firstDayPlan,
  ]);

  const onPick = (time: number) => {
    if (chart === null) {
      return false;
    }
    const bars = chart.getDataList();
    const first = bars[0];
    const last = bars[bars.length - 1];
    const start = replayStartTime(
      time,
      first === undefined || last === undefined
        ? null
        : { first: first.timestamp, last: last.timestamp },
      replayRange,
      timeframe
    );
    if (start === null || !available) {
      return false;
    }
    startAt({ kind: "bar", open: start });
    return true;
  };
  const onPickCancel = () => dispatch({ type: "cancelPick" });
  const startTime = state.status === "active" ? state.start : null;
  useReplayStartPicker({
    chart,
    picking:
      available &&
      (state.status === "picking" ||
        (state.status === "active" && state.picking)),
    onPick,
    onCancel: onPickCancel,
    mark:
      startTime === null
        ? null
        : {
            time: startTime,
            label: formatChartTimestamp(
              zonedDateTime(
                startTime,
                effectiveTimeZone(settings.timeScale.timezone)
              ),
              timeframe < DAY_SECONDS ? "YYYY-MM-DD HH:mm" : "YYYY-MM-DD",
              "crosshair",
              settings.timeScale
            ),
          },
  });

  // Play: each step is scheduled after the chart drew the last one, so a slow frame never
  // queues steps.
  const playing = state.status === "active" && state.playing;
  const speed = state.status === "active" ? state.speed : null;
  useEffect(() => {
    if (!playing || speed === null) {
      return;
    }
    const interval = replayStepInterval(speed);
    let timer: ReturnType<typeof setTimeout> | undefined;
    let frame: number | undefined;
    const tick = () => {
      timer = undefined;
      const started = performance.now();
      const result = slot.step();
      if (result !== "stepped" && result !== "waiting") {
        return;
      }
      frame = requestAnimationFrame(() => {
        frame = undefined;
        timer = setTimeout(
          tick,
          replayStepDelay(interval, performance.now() - started)
        );
      });
    };
    timer = setTimeout(tick, interval);

    return () => {
      if (timer !== undefined) {
        clearTimeout(timer);
      }
      if (frame !== undefined) {
        cancelAnimationFrame(frame);
      }
    };
  }, [playing, speed, slot]);

  const cursor = replayCursor(state);
  const onCursorChangeRef = useRef(onCursorChange);
  useEffect(() => {
    onCursorChangeRef.current = onCursorChange;
  }, [onCursorChange]);
  useEffect(() => {
    onCursorChangeRef.current?.(available ? cursor : null);
  }, [available, cursor]);

  const status = available ? state.status : "off";
  const onStatusChangeRef = useRef(onStatusChange);
  useEffect(() => {
    onStatusChangeRef.current = onStatusChange;
  }, [onStatusChange]);
  useEffect(() => {
    onStatusChangeRef.current?.(status);
  }, [status]);

  const controls = replayControls(state);
  const leave = (type: "jumpToRealtime" | "exit") => {
    saveLastSession(replaySessionOf(state, symbolKey));
    setPendingContinue(null);
    setFirstDaySearch(0);
    driving.current = false;
    followEdge.current = null;
    publish({ type: type === "exit" ? "exit" : "jump" });
    dispatch({ type });
  };
  const play = () => {
    if (!controls.canPlay) {
      return;
    }
    drive();
    dispatch({ type: "play" });
  };

  const session: ReplaySession = {
    ...controls,
    state,
    timeframe,
    range: replayRange,
    cursor,
    hotkeysEnabled,
    unavailableReason:
      availability.kind === "disabled" ? availability.reason : null,
    supportedTimeframes: supported,
    updateIntervals,
    lastSession: continueStart === null ? null : storedSession,
    sync:
      hub === null || !syncAvailable
        ? null
        : { mode: syncMode, setMode: (mode) => hub.setMode(mode) },
    findingFirstDay: firstDaySearch !== 0,
    selectBar: () => {
      if (available) {
        dispatch({ type: "pick" });
      }
    },
    cancelPick: onPickCancel,
    startAtDate: (time) =>
      startAt({
        kind: "time",
        time: replayDateStart(time, replayRange, timeframe, Date.now()),
      }),
    startAtFirstDay: () => {
      if (!available) {
        return;
      }
      if (replayRange !== null) {
        startAt({ kind: "time", time: replayRange.start });
        return;
      }
      setFirstDaySearch((search) => search + 1);
    },
    startAtRandomBar: () => {
      const open = randomReplayBar(
        (chart?.getDataList() ?? []).map((bar) => bar.timestamp),
        replayRange,
        Math.random
      );
      if (open !== null) {
        startAt({ kind: "bar", open });
      }
    },
    continueLastSession: () => {
      if (continueStart === null || !available) {
        return;
      }
      if (continueStart.timeframe === timeframe) {
        startAt(continueStart.point);
        return;
      }
      if (settingsName === undefined) {
        return;
      }
      drive();
      setFirstDaySearch(0);
      setPendingContinue({ start: continueStart, from: timeframe });
      partialUpdateChartSettings(settingsName, {
        timeframe: continueStart.timeframe,
      });
      notifyChartSettingsUpdated(settingsName);
    },
    stepForward: () => {
      if (!controls.canStepForward) {
        return;
      }
      drive();
      slot.step();
    },
    play,
    pause: () => dispatch({ type: "pause" }),
    togglePlay: () => {
      if (state.status === "active" && state.playing) {
        dispatch({ type: "pause" });
        return;
      }
      play();
    },
    setSpeed: (value) => dispatch({ type: "setSpeed", speed: value }),
    setUpdateInterval: (updateInterval) => {
      if (
        updateInterval !== null &&
        !updateIntervals.includes(updateInterval)
      ) {
        return;
      }
      dispatch({ type: "setUpdateInterval", updateInterval });
    },
    jumpToRealtime: () => leave("jumpToRealtime"),
    exit: () => leave("exit"),
  };

  return (
    <ReplaySessionContext.Provider value={shown ? session : null}>
      <ReplayFeedContext.Provider value={shown ? slot : null}>
        {children}
      </ReplayFeedContext.Provider>
    </ReplaySessionContext.Provider>
  );
}
