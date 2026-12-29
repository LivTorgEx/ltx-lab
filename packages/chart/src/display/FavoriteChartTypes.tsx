import { ChartArea, ChartCandlestick, ChartLine } from "lucide-react";
import {
  BaselineIcon,
  Button,
  ColumnsIcon,
  HeikinAshiIcon,
  HighLowIcon,
  HlcAreaIcon,
  HollowCandlesIcon,
  Icon,
  KagiIcon,
  LineBreakIcon,
  LineWithMarkersIcon,
  OhlcBarsIcon,
  PointAndFigureIcon,
  RenkoIcon,
  SessionVolumeProfileIcon,
  StepLineIcon,
  TimePriceOpportunityIcon,
  Tooltip,
  VolumeCandlesIcon,
  VolumeFootprintIcon,
  type ButtonSize,
  type IconComponent,
} from "@livtorgex/ui-kit";

import type { ChartType } from "../types/client/chart";
import { CHART_TYPE_LABELS } from "./chartType";

/** Icon of each chart type, in the chart type menu and the favourites beside it. */
export const CHART_TYPE_ICONS: Readonly<Record<ChartType, IconComponent>> = {
  bars: OhlcBarsIcon,
  candles: ChartCandlestick,
  hollow_candles: HollowCandlesIcon,
  volume_candles: VolumeCandlesIcon,
  line: ChartLine,
  line_with_markers: LineWithMarkersIcon,
  step_line: StepLineIcon,
  area: ChartArea,
  hlc_area: HlcAreaIcon,
  baseline: BaselineIcon,
  columns: ColumnsIcon,
  high_low: HighLowIcon,
  volume_footprint: VolumeFootprintIcon,
  tpo: TimePriceOpportunityIcon,
  session_volume_profile: SessionVolumeProfileIcon,
  heikin_ashi: HeikinAshiIcon,
  renko: RenkoIcon,
  line_break: LineBreakIcon,
  kagi: KagiIcon,
  point_and_figure: PointAndFigureIcon,
};

type Props = {
  /** The starred chart types, in the order they were starred. */
  favorites: readonly ChartType[];
  /** The chart's type: its button shows pressed. */
  current: ChartType;
  /** Why a type cannot be chosen now (its button is disabled); `null` when it can. */
  disabledReason: (chartType: ChartType) => string | null;
  onSelect: (chartType: ChartType) => void;
  size?: ButtonSize;
};

/**
 * The favourite chart types as icon buttons right of the chart type button (TradingView's
 * toolbar favourites); the current type shows pressed. Nothing renders without favourites.
 */
export function FavoriteChartTypes({
  favorites,
  current,
  disabledReason,
  onSelect,
  size = "sm",
}: Props) {
  if (favorites.length === 0) {
    return null;
  }
  return (
    <div
      className="flex items-center gap-0.5"
      role="group"
      aria-label="Favorite chart types"
    >
      {favorites.map((chartType) => {
        const ItemIcon = CHART_TYPE_ICONS[chartType];
        const label = CHART_TYPE_LABELS[chartType];
        const reason = disabledReason(chartType);
        return (
          <Tooltip key={chartType} content={reason ?? label}>
            <Button
              type="button"
              variant="icon-ghost"
              size={size}
              aria-label={label}
              pressed={chartType === current}
              aria-disabled={reason !== null}
              onClick={() => {
                if (reason === null && chartType !== current) {
                  onSelect(chartType);
                }
              }}
            >
              <Icon icon={ItemIcon} size="sm" tone="current" />
            </Button>
          </Tooltip>
        );
      })}
    </div>
  );
}
