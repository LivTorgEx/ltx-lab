// "Replay on ▸ Current chart / All charts": the charts of one layout (`layoutId`)
// follow one replay cursor. The chart the user acts on drives: its start and its steps reach
// every other chart of the layout, which reveals the bars that closed by the same time.

/** Which charts of the layout a replay runs on. */
export type ReplaySyncMode = "current_chart" | "all_charts";

export const DEFAULT_REPLAY_SYNC_MODE: ReplaySyncMode = "current_chart";

/**
 * What the driving chart tells the others:
 * - `start`: it started; reveal what closed by `edge` (ms), with the start line at `marker`.
 * - `advance`: its cursor moved; reveal what closed by `edge`.
 * - `drive`: it drives from now on; stop playing.
 * - `jump`: it jumped to the real-time chart.
 * - `exit`: it left the replay.
 */
export type ReplaySyncEvent =
  | { type: "start"; edge: number; marker: number }
  | { type: "advance"; edge: number }
  | { type: "drive" }
  | { type: "jump" }
  | { type: "exit" };

/** A chart of the layout: it receives the events of the others. */
export type ReplaySyncMember = (event: ReplaySyncEvent) => void;

/** The replay sync of one layout. */
export type ReplaySyncHub = {
  mode: () => ReplaySyncMode;
  setMode: (mode: ReplaySyncMode) => void;
  /** The number of charts in the layout (joined and not left yet). */
  chartCount: () => number;
  /**
   * Calls `listener` after every mode change and every chart that joins or leaves; returns
   * the unsubscribe.
   */
  subscribe: (listener: () => void) => () => void;
  /** Adds the chart `id`; returns the function that removes it. */
  join: (id: string, member: ReplaySyncMember) => () => void;
  /** Sends `event` from chart `from` to every other chart, only with "All charts". */
  publish: (from: string, event: ReplaySyncEvent) => void;
};

export function createReplaySyncHub(): ReplaySyncHub {
  let mode: ReplaySyncMode = DEFAULT_REPLAY_SYNC_MODE;
  const members = new Map<string, ReplaySyncMember>();
  const listeners = new Set<() => void>();
  const changed = () => listeners.forEach((listener) => listener());

  return {
    mode: () => mode,
    setMode: (next) => {
      if (next === mode) {
        return;
      }
      mode = next;
      changed();
    },
    chartCount: () => members.size,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    join: (id, member) => {
      members.set(id, member);
      changed();
      return () => {
        if (members.get(id) === member) {
          members.delete(id);
          changed();
        }
      };
    },
    publish: (from, event) => {
      if (mode !== "all_charts") {
        return;
      }
      // A copy: a member that leaves or joins while handling the event changes nothing here.
      [...members].forEach(([id, member]) => {
        if (id !== from) {
          member(event);
        }
      });
    },
  };
}

const HUBS = new Map<string, ReplaySyncHub>();

/** The replay sync of the layout `layoutId`, shared by every chart that passes it. */
export function replaySyncHub(layoutId: string): ReplaySyncHub {
  const existing = HUBS.get(layoutId);
  if (existing !== undefined) {
    return existing;
  }
  const hub = createReplaySyncHub();
  HUBS.set(layoutId, hub);
  return hub;
}

/**
 * Whether the chart offers "Replay on ▸ Current chart / All charts": its layout holds another
 * chart. Outside a layout (`null`), or alone in it (the trade page before "Add chart"), there
 * is nothing to sync, so the start menu has no "Replay on" row.
 */
export function replaySyncAvailable(hub: ReplaySyncHub | null): boolean {
  return hub !== null && hub.chartCount() > 1;
}
