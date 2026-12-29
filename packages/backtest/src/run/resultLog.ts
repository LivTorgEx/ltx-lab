/**
 * Markers and diagnostics of a run.
 *
 * Diagnostics:
 * - Occurrences with the same kind and message are one entry: the first
 *   occurrence's time, the last occurrence's time (`last_time`) and a count.
 *   A program that hits the same problem on every bar of a year therefore
 *   leaves one entry, not one per bar.
 * - Every different entry is listed; the list has no cap.
 * - Run-level notices (`notice`, e.g. the events a handler chain could not
 *   dispatch) are always listed.
 *
 * Markers:
 * - A marker repeats when the same alert (severity and message), the same
 *   report payload or the same handler error (handler and message) comes
 *   again within `repeatWindow` of its previous occurrence. A repeat extends
 *   the latest marker of its kind instead of adding one: `count` goes up and
 *   `last_time` moves on. The window is one cycle of the slowest handler, so
 *   something that fires at every bar is one marker per streak, while
 *   occasional events keep a marker each. Scenario markers never repeat.
 *
 * Marker ids are unique and increase in listing order. A marker carries the
 * bar of its first occurrence (`bar_time`) and of its last (`last_bar_time`),
 * from `barClock`.
 */
import { assertNever } from "../assertNever";
import { BarClock } from "../sim/barClock";
import type {
  BacktestDiagnostic,
  BacktestDiagnosticDraft,
  BacktestMarker,
} from "../result";
import type { BacktestMarkerDraft, RunLog } from "./apply";

export type ResultLogOptions = {
  /** Milliseconds within which a marker repeats its previous occurrence. */
  readonly repeatWindow: number;
  /** The bar the run is processing; by default a marker's bar is its time. */
  readonly barClock?: BarClock;
};

/** What the log contributes to the run result. */
export type ResultLogEntries = {
  readonly markers: BacktestMarker[];
  readonly diagnostics: BacktestDiagnostic[];
};

/** The repeat identity of a marker; null for markers that never repeat. */
export function markerRepeatKey(marker: BacktestMarkerDraft): string | null {
  switch (marker.kind) {
    case "scenario":
      return null;
    case "alert":
      return `alert\u0000${marker.severity}\u0000${marker.message}`;
    case "report":
      return `report\u0000${JSON.stringify(marker.payload)}`;
    case "handler_error":
      return `handler_error\u0000${marker.handler}\u0000${marker.message}`;
    default:
      return assertNever(marker);
  }
}

function diagnosticKey(diagnostic: BacktestDiagnosticDraft): string {
  return `${diagnostic.kind}\u0000${diagnostic.message}`;
}

/** Collects the markers and diagnostics of a run (see the module rules). */
export class ResultLog implements RunLog {
  private readonly repeatWindow: number;
  private readonly barClock: BarClock;
  private readonly listedMarkers: BacktestMarker[] = [];
  /** The latest marker of each repeat key. */
  private readonly latestByKey = new Map<string, BacktestMarker>();
  private readonly diagnosticsByKey = new Map<string, BacktestDiagnostic>();
  private readonly notices = new Map<string, BacktestDiagnostic>();
  private nextMarkerId = 1;

  constructor(options: ResultLogOptions) {
    this.repeatWindow = options.repeatWindow;
    this.barClock = options.barClock ?? new BarClock();
  }

  marker(marker: BacktestMarkerDraft): void {
    const barTime = this.barClock.barOf(marker.time);
    const key = markerRepeatKey(marker);
    if (key !== null) {
      const latest = this.latestByKey.get(key);
      if (
        latest !== undefined &&
        marker.time - latest.last_time <= this.repeatWindow
      ) {
        latest.count += 1;
        latest.last_time = Math.max(latest.last_time, marker.time);
        latest.last_bar_time = Math.max(latest.last_bar_time, barTime);
        return;
      }
    }
    const listed: BacktestMarker = {
      ...marker,
      id: this.nextMarkerId,
      count: 1,
      last_time: marker.time,
      bar_time: barTime,
      last_bar_time: barTime,
    };
    this.nextMarkerId += 1;
    this.listedMarkers.push(listed);
    if (key !== null) {
      this.latestByKey.set(key, listed);
    }
  }

  diagnostic(diagnostic: BacktestDiagnosticDraft): void {
    const key = diagnosticKey(diagnostic);
    const known = this.diagnosticsByKey.get(key);
    if (known !== undefined) {
      repeat(known, diagnostic);
      return;
    }
    this.diagnosticsByKey.set(key, first(diagnostic));
  }

  /** A run-level diagnostic that is always listed (after the others). */
  notice(diagnostic: BacktestDiagnosticDraft): void {
    const key = diagnosticKey(diagnostic);
    const known = this.notices.get(key);
    if (known === undefined) {
      this.notices.set(key, first(diagnostic));
    } else {
      repeat(known, diagnostic);
    }
  }

  /** The listed markers and diagnostics (the notices last). */
  entries(): ResultLogEntries {
    const diagnostics = [
      ...this.diagnosticsByKey.values(),
      ...this.notices.values(),
    ];
    return { markers: this.listedMarkers, diagnostics };
  }
}

function first(diagnostic: BacktestDiagnosticDraft): BacktestDiagnostic {
  return { ...diagnostic, last_time: diagnostic.time, count: 1 };
}

function repeat(
  known: BacktestDiagnostic,
  diagnostic: BacktestDiagnosticDraft
): void {
  known.count += 1;
  if (diagnostic.time !== null) {
    known.last_time =
      known.last_time === null
        ? diagnostic.time
        : Math.max(known.last_time, diagnostic.time);
  }
}
