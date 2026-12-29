import { useState } from "react";
import { ChevronDown } from "lucide-react";
import {
  ActionMenu,
  Button,
  Dialog,
  DialogActions,
  Icon,
  type ActionMenuEntry,
  type ButtonSize,
} from "@livtorgex/ui-kit";

import { intervalLabel } from "../components/intervalMenuOptions";
import { useChartSettings } from "../context/chartSettings";
import { useDrawingSession } from "../drawings/drawingSessionContext";
import {
  GoToDateForm,
  dateTimeFields,
  goToTarget,
  type GoToFormValue,
} from "../navigation/GoToDateForm";
import { formatChartTimestamp } from "../navigation/dateFormats";
import { effectiveTimeZone, zonedDateTime } from "../navigation/timeZones";
import { startReplayBarSelection, useReplaySession } from "./replayContext";

const DAY_SECONDS = 86_400;

type Props = {
  size: ButtonSize;
};

/**
 * The start point menu of the bar replay (a chevron), in the Replay button while a replay is
 * on and in the replay panel: Continue (the last session of this symbol), Select bar, Select
 * date, Select the first available day and Random bar, which also change the start during a
 * replay; "Replay on ▸ Current chart / All charts" on a chart of a layout that holds another
 * chart. Select date opens a date dialog.
 */
export function ReplayStartMenu({ size }: Props) {
  const session = useReplaySession();
  const drawings = useDrawingSession();
  const { timeScale } = useChartSettings();
  /** When the menu appeared (the replay turned on): the latest date Select date offers. */
  const [shownAt] = useState(() => Date.now());
  /** The Select date fields while its dialog is open. */
  const [dateValue, setDateValue] = useState<GoToFormValue | null>(null);
  if (session === null) {
    return null;
  }
  const timeZone = effectiveTimeZone(timeScale.timezone);
  const withTime = session.timeframe < DAY_SECONDS;
  const today = dateTimeFields(shownAt, timeZone).date;
  const target = dateValue === null ? null : goToTarget(dateValue, timeZone);
  const { lastSession, sync } = session;

  const openDate = () => {
    const fields = dateTimeFields(session.cursor ?? shownAt, timeZone);
    setDateValue({
      kind: "date",
      at: withTime ? fields : { date: fields.date, time: "" },
    });
  };
  const closeDate = () => setDateValue(null);
  const selectBar = () => startReplayBarSelection(session, drawings);

  const continueItems: ActionMenuEntry[] =
    lastSession === null
      ? []
      : [
          {
            kind: "action",
            id: "continue",
            label: "Continue",
            description: `${intervalLabel(lastSession.timeframe)}, ${formatChartTimestamp(
              zonedDateTime(lastSession.cursorTime, timeZone),
              lastSession.timeframe < DAY_SECONDS
                ? "YYYY-MM-DD HH:mm"
                : "YYYY-MM-DD",
              "crosshair",
              timeScale
            )}`,
            onSelect: session.continueLastSession,
          },
          { kind: "separator", id: "continue-separator" },
        ];
  const syncItems: ActionMenuEntry[] =
    sync === null
      ? []
      : [
          { kind: "separator", id: "replay-on-separator" },
          {
            kind: "submenu",
            id: "replay-on",
            label: "Replay on",
            items: [
              {
                kind: "radio",
                id: "current-chart",
                label: "Current chart",
                checked: sync.mode === "current_chart",
                onSelect: () => sync.setMode("current_chart"),
              },
              {
                kind: "radio",
                id: "all-charts",
                label: "All charts",
                checked: sync.mode === "all_charts",
                onSelect: () => sync.setMode("all_charts"),
              },
            ],
          },
        ];
  const items: ActionMenuEntry[] = [
    ...continueItems,
    {
      kind: "action",
      id: "select-bar",
      label: "Select bar",
      onSelect: selectBar,
    },
    {
      kind: "action",
      id: "select-date",
      label: "Select date…",
      onSelect: openDate,
    },
    {
      kind: "action",
      id: "first-available-day",
      label: "Select the first available day",
      disabled: session.findingFirstDay,
      onSelect: session.startAtFirstDay,
    },
    {
      kind: "action",
      id: "random-bar",
      label: "Random bar",
      onSelect: session.startAtRandomBar,
    },
    ...syncItems,
  ];

  return (
    <>
      <ActionMenu
        items={items}
        label="Replay start point"
        align="start"
        size="compact"
        renderTrigger={({ open }) => (
          <Button
            type="button"
            variant="icon-ghost"
            size={size}
            aria-label="Replay start point"
            title="Replay start point"
            aria-haspopup="menu"
            aria-expanded={open}
            disabled={session.unavailableReason !== null}
          >
            <Icon icon={ChevronDown} size="sm" tone="current" />
          </Button>
        )}
      />
      {dateValue === null ? null : (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open) {
              closeDate();
            }
          }}
          title="Select date"
          size="sm"
          fullScreen="auto"
          actions={
            <DialogActions>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={closeDate}
              >
                Cancel
              </Button>
              <Button
                type="button"
                variant="primary"
                size="sm"
                disabled={target === null || target.kind !== "date"}
                onClick={() => {
                  if (target !== null && target.kind === "date") {
                    session.startAtDate(target.time);
                    closeDate();
                  }
                }}
              >
                Select
              </Button>
            </DialogActions>
          }
        >
          <GoToDateForm
            value={dateValue}
            onChange={setDateValue}
            withTime={withTime}
            today={today}
          />
        </Dialog>
      )}
    </>
  );
}
