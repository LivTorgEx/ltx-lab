import {
  ArrowDown,
  ArrowUp,
  Bell,
  CircleAlert,
  CircleCheck,
  Clock,
  Coins,
  Flag,
  Flame,
  Heart,
  Info,
  Lightbulb,
  Lock,
  MapPin,
  Smile,
  Star,
  Target,
  ThumbsDown,
  ThumbsUp,
  TrendingDown,
  TrendingUp,
  Trophy,
  TriangleAlert,
  Zap,
} from "lucide-react";
import {
  Button,
  EmojiPicker,
  Icon,
  type EmojiPickerTab,
  type IconComponent,
} from "@livtorgex/ui-kit";

import type { GlyphTool } from "./types";

/** An icon of the Icons tab: its name (the icon drawing's glyph), label and picture. */
export type DrawingIconGlyph = {
  name: string;
  label: string;
  icon: IconComponent;
};

/**
 * The Icons tab, from the app's icon set (lucide) (unverified: the kit's Icons sample set). An icon
 * drawing stores the `name`; its overlay draws the icon of that name.
 */
export const DRAWING_ICON_GLYPHS: readonly DrawingIconGlyph[] = [
  { name: "arrow-up", label: "Arrow up", icon: ArrowUp },
  { name: "arrow-down", label: "Arrow down", icon: ArrowDown },
  { name: "trending-up", label: "Trending up", icon: TrendingUp },
  { name: "trending-down", label: "Trending down", icon: TrendingDown },
  { name: "target", label: "Target", icon: Target },
  { name: "flag", label: "Flag", icon: Flag },
  { name: "map-pin", label: "Map pin", icon: MapPin },
  { name: "star", label: "Star", icon: Star },
  { name: "heart", label: "Heart", icon: Heart },
  { name: "thumbs-up", label: "Thumbs up", icon: ThumbsUp },
  { name: "thumbs-down", label: "Thumbs down", icon: ThumbsDown },
  { name: "zap", label: "Lightning", icon: Zap },
  { name: "flame", label: "Flame", icon: Flame },
  { name: "bell", label: "Bell", icon: Bell },
  { name: "clock", label: "Clock", icon: Clock },
  { name: "lock", label: "Lock", icon: Lock },
  { name: "lightbulb", label: "Light bulb", icon: Lightbulb },
  { name: "trophy", label: "Trophy", icon: Trophy },
  { name: "coins", label: "Coins", icon: Coins },
  { name: "info", label: "Information", icon: Info },
  { name: "circle-check", label: "Check", icon: CircleCheck },
  { name: "circle-alert", label: "Alert", icon: CircleAlert },
  { name: "triangle-alert", label: "Warning", icon: TriangleAlert },
  { name: "smile", label: "Smile", icon: Smile },
];

/** The icon named `name`; `undefined` when the set has none. */
export function drawingIconGlyph(name: string): DrawingIconGlyph | undefined {
  return DRAWING_ICON_GLYPHS.find((glyph) => glyph.name === name);
}

type Props = {
  /** The emoji and icon tools whose overlays are registered. */
  tools: readonly GlyphTool[];
  /** The tab shown when the panel opens. */
  defaultTab: EmojiPickerTab;
  onTabChange: (tab: EmojiPickerTab) => void;
  /** An emoji (its text) or an icon (its name) picked. */
  onPick: (tool: GlyphTool, glyph: string) => void;
};

/**
 * The Icons group's panel, as in TradingView: the emoji picker (category row, emoji under section
 * headings) with the tabs Emojis and Icons. The Icons tab shows only while icon drawings are
 * drawn. The Stickers tab is not built.
 */
export function DrawingIconsPanel({
  tools,
  defaultTab,
  onTabChange,
  onPick,
}: Props) {
  const emoji = tools.includes("emoji");
  const icons = tools.includes("icon");
  // Eight columns; where the panel is narrower than eight buttons (beside the toolbar on a
  // phone), a button narrows to its column instead of running past the panel's edge.
  const iconGrid = () => (
    <div className="grid grid-cols-8 gap-1 p-2">
      {DRAWING_ICON_GLYPHS.map(({ name, label, icon: GlyphIcon }) => (
        <Button
          key={name}
          type="button"
          variant="icon-ghost"
          size="sm"
          className="w-full max-w-8"
          aria-label={label}
          title={label}
          onClick={() => onPick("icon", name)}
        >
          <Icon icon={GlyphIcon} size="md" tone="current" />
        </Button>
      ))}
    </div>
  );

  return (
    <EmojiPicker
      defaultTab={emoji ? defaultTab : "icons"}
      onTabChange={onTabChange}
      onSelect={({ emoji: glyph }) => {
        if (emoji) {
          onPick("emoji", glyph);
        }
      }}
      {...(icons ? { renderIcons: iconGrid } : {})}
    />
  );
}
