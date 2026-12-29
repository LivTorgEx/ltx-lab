import { useState } from "react";
import { Button, Dialog, DialogActions, Tab, Tabs } from "@livtorgex/ui-kit";

import {
  GoToDateForm,
  dateTimeFields,
  goToTarget,
  type DateTimeFields,
  type GoToFormValue,
  type GoToTarget,
} from "./GoToDateForm";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The chart's time zone (IANA): the fields are its wall-clock time. */
  timeZone: string;
  /** The chart has intraday bars: the fields include the time. */
  withTime: boolean;
  /**
   * The first and last time in view, the start of a custom range: read when the dialog
   * mounts (mount it when it opens).
   */
  readVisible: () => { from: number; to: number };
  onGoTo: (target: GoToTarget) => void;
};

type GoToTab = "date" | "range";

/**
 * Go to (Alt+G), as TradingView: the Date tab goes to a date and time, the Custom range tab
 * shows a range; Cancel or Go to. Opens with now and the range in view.
 */
export function GoToDialog({
  open,
  onOpenChange,
  timeZone,
  withTime,
  readVisible,
  onGoTo,
}: Props) {
  const [tab, setTab] = useState<GoToTab>("date");
  const initialFields = (time: number): DateTimeFields => {
    const fields = dateTimeFields(time, timeZone);
    return withTime ? fields : { date: fields.date, time: "" };
  };
  const [now] = useState(() => Date.now());
  const [date, setDate] = useState<GoToFormValue>(() => ({
    kind: "date",
    at: initialFields(now),
  }));
  const [range, setRange] = useState<GoToFormValue>(() => {
    const visible = readVisible();
    return {
      kind: "range",
      from: initialFields(visible.from),
      to: initialFields(visible.to),
    };
  });
  const value = tab === "date" ? date : range;
  const target = goToTarget(value, timeZone);
  const today = dateTimeFields(now, timeZone).date;

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Go to"
      size="sm"
      fullScreen="auto"
      actions={
        <DialogActions>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => onOpenChange(false)}
          >
            Cancel
          </Button>
          <Button
            type="button"
            variant="primary"
            size="sm"
            disabled={target === null}
            onClick={() => {
              if (target !== null) {
                onGoTo(target);
                onOpenChange(false);
              }
            }}
          >
            Go to
          </Button>
        </DialogActions>
      }
    >
      <div className="flex flex-col gap-3">
        <Tabs ariaLabel="Go to">
          <Tab selected={tab === "date"} onClick={() => setTab("date")}>
            Date
          </Tab>
          <Tab selected={tab === "range"} onClick={() => setTab("range")}>
            Custom range
          </Tab>
        </Tabs>
        <GoToDateForm
          key={tab}
          value={value}
          onChange={tab === "date" ? setDate : setRange}
          withTime={withTime}
          today={today}
        />
      </div>
    </Dialog>
  );
}
