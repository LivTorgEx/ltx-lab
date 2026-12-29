import { CalendarRange } from "lucide-react";
import {
  Button,
  DropdownMenu,
  Icon,
  ToolbarGroup,
  Tooltip,
} from "@livtorgex/ui-kit";

import type { DateRangeId, DateRangeState } from "./dateRanges";

type Props = {
  /** Every range with its interval and state (`dateRangeStates`). */
  states: readonly DateRangeState[];
  onSelect: (state: DateRangeState) => void;
  /** A narrow chart: the ranges are one menu. */
  compact: boolean;
};

/**
 * TradingView's date range buttons, 1D to All, each with its tooltip ("1 day in 1 minute
 * intervals"). A disabled range says why when it can ("Not available in Simulation").
 */
export function DateRangeButtons({ states, onSelect, compact }: Props) {
  if (compact) {
    return (
      <DropdownMenu<DateRangeId | "">
        value=""
        size="compact"
        menuLabel="Date range"
        options={states.map((state) => ({
          value: state.range.id,
          label: state.range.id,
          description: state.reason ?? state.range.tooltip,
          disabled: state.disabled,
        }))}
        onValueChange={(id) => {
          const state = states.find((entry) => entry.range.id === id);
          if (state !== undefined && !state.disabled) {
            onSelect(state);
          }
        }}
        renderTrigger={() => (
          <Button
            type="button"
            variant="icon-ghost"
            size="xs"
            aria-label="Date range"
          >
            <Icon icon={CalendarRange} size="sm" tone="current" />
          </Button>
        )}
      />
    );
  }

  return (
    <ToolbarGroup ariaLabel="Date range">
      {states.map((state) => (
        <Tooltip
          key={state.range.id}
          content={state.reason ?? state.range.tooltip}
        >
          <span className="inline-flex">
            <Button
              type="button"
              variant="ghost"
              size="xs"
              disabled={state.disabled}
              onClick={() => onSelect(state)}
            >
              {state.range.id}
            </Button>
          </span>
        </Tooltip>
      ))}
    </ToolbarGroup>
  );
}
