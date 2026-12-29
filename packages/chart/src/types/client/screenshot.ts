/**
 * What a snapshot action did. The chart shows no notification of its own: it hands the
 * outcome to the consumer (`onScreenshot`), which shows `message` with its own notifications.
 */
export type ChartScreenshotOutcome =
  /** The chart image was downloaded as a PNG. */
  | { kind: "saved"; message: string }
  /** The chart image was copied to the clipboard. */
  | { kind: "copied"; message: string }
  /** The chart image was shown in a new browser tab ("Open in new tab"). */
  | { kind: "opened"; message: string }
  /** The download or the copy failed; `error` is the error's text, `null` when it has none. */
  | { kind: "failed"; message: string; error: string | null };
