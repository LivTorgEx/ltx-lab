import type { ReactNode } from "react";
import { ChevronRight } from "lucide-react";
import {
  ActionMenu,
  Button,
  Icon,
  Popover,
  PopoverContent,
  PopoverTrigger,
  type ActionMenuEntry,
} from "@livtorgex/ui-kit";

/** What the chevron of a group button opens. */
export type DrawingGroupFlyout =
  /** The group's fly-out menu, to the right of the toolbar. */
  | { kind: "menu"; items: readonly ActionMenuEntry[] }
  /** A panel (the Icons picker), open while `open`. */
  | {
      kind: "panel";
      content: ReactNode;
      open: boolean;
      onOpenChange: (open: boolean) => void;
    };

type Props = {
  /** The group's name: the chevron's tooltip and the fly-out's accessible name. */
  label: string;
  /** The picture of the item the button arms (its last used item). */
  icon: ReactNode;
  /** Tooltip and accessible name of the button. */
  title: string;
  /** The button's item is in effect; unset for a button that only acts (Remove objects). */
  pressed?: boolean;
  disabled?: boolean;
  onClick: () => void;
  flyout: DrawingGroupFlyout;
};

/**
 * A group button of the left toolbar, as in TradingView: the icon arms the group's item (a
 * toggle for the utility groups), and the chevron at its right edge opens the fly-out to the
 * right of the toolbar.
 */
export function DrawingGroupButton({
  label,
  icon,
  title,
  pressed,
  disabled = false,
  onClick,
  flyout,
}: Props) {
  const chevron = (open: boolean) => (
    <Button
      type="button"
      variant="icon-ghost"
      size="sm"
      className="w-3"
      aria-label={label}
      title={label}
      aria-expanded={open}
    >
      <Icon icon={ChevronRight} size="2xs" tone="current" />
    </Button>
  );

  return (
    <div className="flex items-center">
      <Button
        type="button"
        variant="icon-ghost"
        size="sm"
        aria-label={title}
        title={title}
        pressed={pressed}
        disabled={disabled}
        onClick={onClick}
      >
        {icon}
      </Button>
      {flyout.kind === "menu" ? (
        <ActionMenu
          items={flyout.items}
          label={label}
          side="right"
          align="start"
          size="compact"
          renderTrigger={({ open }) => chevron(open)}
        />
      ) : (
        <Popover open={flyout.open} onOpenChange={flyout.onOpenChange}>
          <PopoverTrigger asChild aria-haspopup="dialog">
            {chevron(flyout.open)}
          </PopoverTrigger>
          <PopoverContent side="right" align="start" className="w-auto p-0">
            {flyout.content}
          </PopoverContent>
        </Popover>
      )}
    </div>
  );
}
