import type { ReactNode } from "react";
import {
  ArrowBigDown,
  ArrowBigUp,
  Brush,
  Circle,
  Dot,
  Ellipse,
  Eraser,
  Flag,
  Highlighter,
  ImageIcon,
  MapPin,
  MessageCircle,
  MessageSquare,
  MousePointer2,
  MoveUpRight,
  RectangleHorizontal,
  Ruler,
  Signpost,
  Spline,
  StickyNote,
  Table,
  Tag,
  Triangle,
  Type,
  WandSparkles,
  ZoomIn,
} from "lucide-react";
import {
  AbcdPatternIcon,
  AnchoredVolumeProfileIcon,
  AnchoredVwapIcon,
  ArcIcon,
  ArrowMarkerIcon,
  BarsPatternIcon,
  Button,
  CrossCursorIcon,
  CrossLineIcon,
  CyclicLinesIcon,
  CypherPatternIcon,
  DateAndPriceRangeIcon,
  DateRangeIcon,
  DemonstrationCursorIcon,
  DisjointChannelIcon,
  DoubleCurveIcon,
  ElliottCorrectionWaveIcon,
  ElliottDoubleComboWaveIcon,
  ElliottImpulseWaveIcon,
  ElliottTriangleWaveIcon,
  ElliottTripleComboWaveIcon,
  ExtendedLineIcon,
  FibChannelIcon,
  FibCirclesIcon,
  FibRetracementIcon,
  FibSpeedResistanceArcsIcon,
  FibSpeedResistanceFanIcon,
  FibSpiralIcon,
  FibTimeZoneIcon,
  FibWedgeIcon,
  FixedRangeVolumeProfileIcon,
  FlatTopBottomIcon,
  ForecastIcon,
  GannBoxIcon,
  GannFanIcon,
  GannSquareFixedIcon,
  GannSquareIcon,
  GhostFeedIcon,
  HeadAndShouldersIcon,
  HorizontalCursorIcon,
  HorizontalLineIcon,
  HorizontalRayIcon,
  Icon,
  InfoLineIcon,
  InsidePitchforkIcon,
  LongPositionIcon,
  ModifiedSchiffPitchforkIcon,
  ParallelChannelIcon,
  PathIcon,
  PitchfanIcon,
  PitchforkIcon,
  PolylineIcon,
  PositionForecastIcon,
  PriceNoteIcon,
  PriceRangeIcon,
  RayIcon,
  RegressionTrendIcon,
  RotatedRectangleIcon,
  SchiffPitchforkIcon,
  SectorIcon,
  ShortPositionIcon,
  SineLineIcon,
  Text,
  ThreeDrivesPatternIcon,
  TimeCyclesIcon,
  TrendAngleIcon,
  TrendBasedFibExtensionIcon,
  TrendBasedFibTimeIcon,
  TrendLineIcon,
  TrianglePatternIcon,
  VerticalCursorIcon,
  VerticalLineIcon,
  XabcdPatternIcon,
  type ButtonSize,
  type IconComponent,
} from "@livtorgex/ui-kit";

import type { ChartDrawingCursor } from "../types/client/chart";
import { drawingIconGlyph } from "./DrawingIconsPanel";
import type { ChartDrawingToolbarItem, DrawingTool, GlyphTool } from "./types";

/** Icon of each saved tool, in the fly-outs, group buttons and favourites bar (UI kit story). */
export const DRAWING_TOOL_ICONS: Readonly<
  Record<Exclude<DrawingTool, GlyphTool>, IconComponent>
> = {
  trendLine: TrendLineIcon,
  ray: RayIcon,
  infoLine: InfoLineIcon,
  extendedLine: ExtendedLineIcon,
  trendAngle: TrendAngleIcon,
  horizontalLine: HorizontalLineIcon,
  horizontalRay: HorizontalRayIcon,
  verticalLine: VerticalLineIcon,
  crossLine: CrossLineIcon,
  parallelChannel: ParallelChannelIcon,
  regressionTrend: RegressionTrendIcon,
  flatTopBottom: FlatTopBottomIcon,
  disjointChannel: DisjointChannelIcon,
  pitchfork: PitchforkIcon,
  schiffPitchfork: SchiffPitchforkIcon,
  modifiedSchiffPitchfork: ModifiedSchiffPitchforkIcon,
  insidePitchfork: InsidePitchforkIcon,
  fibRetracement: FibRetracementIcon,
  trendBasedFibExtension: TrendBasedFibExtensionIcon,
  fibChannel: FibChannelIcon,
  fibTimeZone: FibTimeZoneIcon,
  fibSpeedResistanceFan: FibSpeedResistanceFanIcon,
  trendBasedFibTime: TrendBasedFibTimeIcon,
  fibCircles: FibCirclesIcon,
  fibSpiral: FibSpiralIcon,
  fibSpeedResistanceArcs: FibSpeedResistanceArcsIcon,
  fibWedge: FibWedgeIcon,
  pitchfan: PitchfanIcon,
  gannBox: GannBoxIcon,
  gannSquareFixed: GannSquareFixedIcon,
  gannSquare: GannSquareIcon,
  gannFan: GannFanIcon,
  xabcdPattern: XabcdPatternIcon,
  cypherPattern: CypherPatternIcon,
  headAndShoulders: HeadAndShouldersIcon,
  abcdPattern: AbcdPatternIcon,
  trianglePattern: TrianglePatternIcon,
  threeDrives: ThreeDrivesPatternIcon,
  elliottImpulse: ElliottImpulseWaveIcon,
  elliottCorrection: ElliottCorrectionWaveIcon,
  elliottTriangle: ElliottTriangleWaveIcon,
  elliottDoubleCombo: ElliottDoubleComboWaveIcon,
  elliottTripleCombo: ElliottTripleComboWaveIcon,
  cyclicLines: CyclicLinesIcon,
  timeCycles: TimeCyclesIcon,
  sineLine: SineLineIcon,
  longPosition: LongPositionIcon,
  shortPosition: ShortPositionIcon,
  positionForecast: PositionForecastIcon,
  barsPattern: BarsPatternIcon,
  ghostFeed: GhostFeedIcon,
  sector: SectorIcon,
  anchoredVwap: AnchoredVwapIcon,
  fixedRangeVolumeProfile: FixedRangeVolumeProfileIcon,
  anchoredVolumeProfile: AnchoredVolumeProfileIcon,
  priceRange: PriceRangeIcon,
  dateRange: DateRangeIcon,
  dateAndPriceRange: DateAndPriceRangeIcon,
  brush: Brush,
  highlighter: Highlighter,
  arrowMarker: ArrowMarkerIcon,
  arrow: MoveUpRight,
  arrowMarkUp: ArrowBigUp,
  arrowMarkDown: ArrowBigDown,
  rectangle: RectangleHorizontal,
  rotatedRectangle: RotatedRectangleIcon,
  path: PathIcon,
  circle: Circle,
  ellipse: Ellipse,
  polyline: PolylineIcon,
  triangle: Triangle,
  arc: ArcIcon,
  curve: Spline,
  doubleCurve: DoubleCurveIcon,
  textNote: Type,
  note: StickyNote,
  priceNote: PriceNoteIcon,
  pin: MapPin,
  table: Table,
  callout: MessageSquare,
  comment: MessageCircle,
  priceLabel: Tag,
  signpost: Signpost,
  flagMark: Flag,
  image: ImageIcon,
};

/** Icon of each cursor of the Cursors group (UI kit story). */
export const DRAWING_CURSOR_ICONS: Readonly<
  Record<ChartDrawingCursor, IconComponent>
> = {
  cross: CrossCursorIcon,
  horizontal: HorizontalCursorIcon,
  vertical: VerticalCursorIcon,
  dot: Dot,
  arrow: MousePointer2,
  demonstration: DemonstrationCursorIcon,
  magic: WandSparkles,
};

function iconOf(item: ChartDrawingToolbarItem): IconComponent | null {
  switch (item.kind) {
    case "cursor":
      return DRAWING_CURSOR_ICONS[item.cursor];
    case "tool":
      return DRAWING_TOOL_ICONS[item.tool];
    case "glyph":
      return item.tool === "icon"
        ? (drawingIconGlyph(item.glyph)?.icon ?? null)
        : null;
    case "eraser":
      return Eraser;
    case "forecast":
      return ForecastIcon;
    case "measure":
      return Ruler;
    case "zoom":
      return ZoomIn;
  }
}

/** The picture of `item` on a toolbar button or a fly-out row: its icon, or the emoji itself. */
export function toolbarItemIcon(item: ChartDrawingToolbarItem): ReactNode {
  const ItemIcon = iconOf(item);
  if (ItemIcon !== null) {
    return <Icon icon={ItemIcon} size="sm" tone="current" />;
  }
  return (
    <Text as="span" variant="body" aria-hidden>
      {item.kind === "glyph" ? item.glyph : ""}
    </Text>
  );
}

type Props = {
  item: ChartDrawingToolbarItem;
  /** Tooltip and accessible name. */
  title: string;
  /** The item is in effect (its tool is armed). */
  pressed: boolean;
  disabled?: boolean;
  size?: ButtonSize;
  onClick: () => void;
};

/** A toolbar button of one item (favourites bar, Measure, Zoom in): its icon, pressed while armed. */
export function DrawingToolButton({
  item,
  title,
  pressed,
  disabled = false,
  size = "sm",
  onClick,
}: Props) {
  return (
    <Button
      type="button"
      variant="icon-ghost"
      size={size}
      aria-label={title}
      title={title}
      pressed={pressed}
      disabled={disabled}
      onClick={onClick}
    >
      {toolbarItemIcon(item)}
    </Button>
  );
}
