import { useState } from "react";
import { Calendar, Input } from "@livtorgex/ui-kit";

import { zonedDateTime, zonedTimeToUtc } from "./timeZones";

/** A date and a time as the fields hold them: "yyyy-MM-dd" and "HH:mm". */
export type DateTimeFields = { date: string; time: string };

/** What the form edits: one date (Go to a date) or a custom range. */
export type GoToFormValue =
  | { kind: "date"; at: DateTimeFields }
  | { kind: "range"; from: DateTimeFields; to: DateTimeFields };

/** The times the form stands for, in ms. */
export type GoToTarget =
  | { kind: "date"; time: number }
  | { kind: "range"; from: number; to: number };

function twoDigits(value: number): string {
  return String(value).padStart(2, "0");
}

/** The fields of `time` in `zone`. */
export function dateTimeFields(time: number, zone: string): DateTimeFields {
  const local = zonedDateTime(time, zone);
  return {
    date: `${local.year}-${twoDigits(local.month)}-${twoDigits(local.day)}`,
    time: `${twoDigits(local.hour)}:${twoDigits(local.minute)}`,
  };
}

/** The time of `fields` in `zone`; `null` when a field is not a valid date or time. */
export function fieldsTime(
  fields: DateTimeFields,
  zone: string
): number | null {
  const date = /^(\d{4})-(\d{2})-(\d{2})$/.exec(fields.date);
  const time =
    fields.time === "" ? null : /^(\d{2}):(\d{2})$/.exec(fields.time);
  if (date === null || (fields.time !== "" && time === null)) {
    return null;
  }
  const year = Number(date[1]);
  const month = Number(date[2]);
  const day = Number(date[3]);
  const hour = time === null ? 0 : Number(time[1]);
  const minute = time === null ? 0 : Number(time[2]);
  const check = new Date(Date.UTC(year, month - 1, day));
  if (
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day ||
    hour > 23 ||
    minute > 59
  ) {
    return null;
  }
  return zonedTimeToUtc({ year, month, day, hour, minute }, zone);
}

/** The target of a form value in `zone`; `null` while a field is invalid or a range is reversed. */
export function goToTarget(
  value: GoToFormValue,
  zone: string
): GoToTarget | null {
  switch (value.kind) {
    case "date": {
      const time = fieldsTime(value.at, zone);
      return time === null ? null : { kind: "date", time };
    }
    case "range": {
      const from = fieldsTime(value.from, zone);
      const to = fieldsTime(value.to, zone);
      return from === null || to === null || from > to
        ? null
        : { kind: "range", from, to };
    }
    default: {
      const unexpected: never = value;
      throw new Error(`Unexpected Go to value: ${String(unexpected)}`);
    }
  }
}

/** The first day of the month of a "yyyy-MM-dd" date (today's month for an invalid one). */
function monthOf(date: string): Date {
  const match = /^(\d{4})-(\d{2})-\d{2}$/.exec(date);
  return match === null
    ? new Date()
    : new Date(Number(match[1]), Number(match[2]) - 1, 1);
}

type Field = "at" | "from" | "to";

type Props = {
  value: GoToFormValue;
  onChange: (value: GoToFormValue) => void;
  /** Shows the time fields (intraday intervals). */
  withTime: boolean;
  /** Today as "yyyy-MM-dd": later days are disabled. */
  today: string;
};

/**
 * The date fields of Go to: a date and a time with a month calendar, or the start and end of a
 * custom range (the calendar edits the field that was focused last). Weeks start on Monday;
 * days after today are disabled. Bar replay's "Select date" uses it too.
 */
export function GoToDateForm({ value, onChange, withTime, today }: Props) {
  const [active, setActive] = useState<Field>(
    value.kind === "date" ? "at" : "from"
  );
  const fieldsOf = (field: Field): DateTimeFields => {
    switch (value.kind) {
      case "date":
        return value.at;
      case "range":
        return field === "to" ? value.to : value.from;
      default: {
        const unexpected: never = value;
        throw new Error(`Unexpected Go to value: ${String(unexpected)}`);
      }
    }
  };
  const [month, setMonth] = useState(() => monthOf(fieldsOf(active).date));

  const update = (field: Field, fields: DateTimeFields) => {
    switch (value.kind) {
      case "date":
        onChange({ kind: "date", at: fields });
        return;
      case "range":
        onChange(
          field === "to" ? { ...value, to: fields } : { ...value, from: fields }
        );
        return;
      default: {
        const unexpected: never = value;
        throw new Error(`Unexpected Go to value: ${String(unexpected)}`);
      }
    }
  };
  const focus = (field: Field) => {
    setActive(field);
    setMonth(monthOf(fieldsOf(field).date));
  };

  const rows: readonly { field: Field; label: string }[] =
    value.kind === "date"
      ? [{ field: "at", label: "Date" }]
      : [
          { field: "from", label: "Start date" },
          { field: "to", label: "End date" },
        ];
  // The end of a range before its start marks the end fields.
  const reversed =
    value.kind === "range" &&
    (value.to.date < value.from.date ||
      (value.to.date === value.from.date && value.to.time < value.from.time));

  return (
    <div className="flex flex-col gap-3">
      {rows.map(({ field, label }) => {
        const current = fieldsOf(field);
        const invalid = reversed && field === "to";
        return (
          <div key={field} className="flex gap-2">
            <Input
              type="date"
              label={label}
              value={current.date}
              max={today}
              error={invalid}
              onFocus={() => focus(field)}
              onChange={(event) => {
                update(field, { ...current, date: event.target.value });
                setMonth(monthOf(event.target.value));
              }}
            />
            {withTime ? (
              <Input
                type="time"
                label="Time"
                value={current.time}
                error={invalid}
                onFocus={() => focus(field)}
                onChange={(event) =>
                  update(field, { ...current, time: event.target.value })
                }
              />
            ) : null}
          </div>
        );
      })}
      <Calendar
        ariaLabel="Date"
        month={month}
        onMonthChange={setMonth}
        value={fieldsOf(active).date}
        onChange={(date) => update(active, { ...fieldsOf(active), date })}
        max={today}
        weekStartsOn={1}
        showOutsideDays={false}
      />
    </div>
  );
}
