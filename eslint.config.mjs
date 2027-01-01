import tsParser from "@typescript-eslint/parser";
import tsPlugin from "@typescript-eslint/eslint-plugin";
import prettierPlugin from "eslint-plugin-prettier";
import reactHooks from "eslint-plugin-react-hooks";

// Strict typing rules (CLAUDE.md §11) apply to the TA library, the engine,
// the backtest runner and the chart files and folders listed here (the chart
// feature folders hold only new code). Other chart code keeps the base rules
// until it is cleaned up.
const strictFiles = [
  "packages/ta/src/**/*.{ts,tsx}",
  "packages/engine/src/**/*.{ts,tsx}",
  "packages/backtest/src/**/*.{ts,tsx}",
  "packages/chart/src/{data,display,drawings,screenshot,compare,replay,forecast,legend,navigation,contextMenu,undo,chartTypes}/**/*.{ts,tsx}",
  "packages/chart/src/types/client/{chart,json,screenshot,notice,color,chartView,botPnl}.ts",
  "packages/chart/src/settings/{appearanceSettings,indicatorLibraryStorage,useSettingsDraft,settingsTemplateStorage,canvasStyles}{,.test}.ts",
  "packages/chart/src/settings/{ChartSettingsDialog,SettingsTemplateMenu,SymbolSettingsTab,StatusLineSettingsTab,ScalesSettingsTab,CanvasSettingsTab,AlertsSettingsTab,SymbolWatermark}.tsx",
  "packages/chart/src/settings/useCanvasStyles.ts",
  "packages/chart/src/components/{ChartMainMenu,QuickSearchDialog,ChartQuickSearch,KeyboardShortcutsDialog,SymbolLabel,AlertButton,IndicatorsButton,IndicatorsDialog,IndicatorFavoritesMenu,SaveIndicatorTemplateDialog,TableViewDialog,IndicatorSettingsDialog,IndicatorInputsTab,IndicatorStyleTab,IndicatorVisibilityTab,PositionInfoPopover}.tsx",
  "packages/chart/src/components/{intervalMenuOptions{,.test},indicatorDialogRows{,.test},orderBookSync{,.test},useChartHotkeys}.ts",
  "packages/chart/src/constants/{shortcuts,chartCommands}{,.test}.ts",
  "packages/chart/src/hooks/ui/{useFullscreen,useFullscreen.test,useLabelsFit,useLabelsFit.test}.ts",
  "packages/chart/src/hooks/ui/{useChartHotkey,useEscapeDiscardsDrag,chartKeyTarget,chartKeyTarget.test}.ts",
  "packages/chart/src/indicators/{indicatorOperations,indicatorInputs,indicatorSearchNames,indicatorVisibility,indicatorSettings,volumeProfiles,pnlSeries,indicatorCompanions,movingAverageConvergenceDivergence}{,.test}.ts",
  "packages/chart/src/indicators/mainSeries.ts",
  "packages/chart/src/overlays/{index,priceLevel,sessionBreaks,pointerEffect,zoomSelection,quickAddButton,lines,channels,pitchforks,fibonacci,gann,chartPatterns,elliottWaves,cycles,positionTools,forecasting,volumeTools,measurers,shapes,brushes,arrows,annotations,icons,imageFigure,overrideOverlayData,orderBookLine,orderBookSpread}{,.test}.ts",
  "packages/chart/src/overlays/{tradeOrder,tradePosition,tradeOrderHistory,tradePositionHistory,position,order,positionFilled,orderFilled,alert}.ts",
  "packages/chart/src/overlays/{alert,tradeOrder,tradePosition}.test.ts",
  "packages/chart/src/position/tradingLabels{,.test}.ts",
  "packages/chart/src/utils/jsonFields.ts",
  "packages/chart/src/types/client/features{,.test}.ts",
  "packages/chart/src/types/chartEvents.d.ts",
  "packages/chart/src/utils/chart{,.test}.ts",
  "packages/chart/src/utils/timeframe{,.test}.ts",
  "packages/chart/src/utils/chartEvents.ts",
  "packages/chart/src/utils/lastClosePrice{,.test}.ts",
  "packages/chart/src/utils/textSearch.ts",
  "packages/chart/src/store/activeChartStore{,.test}.ts",
  "packages/chart/src/hooks/ui/{useElementWidth,usePointerInput}.ts",
  "packages/chart/src/KLineChart.tsx",
  "packages/chart/src/KLineChartBacktest.tsx",
  "packages/chart/src/index.ts",
  "packages/chart/src/dataAdapter.ts",
  "packages/chart/src/components/{KLineChartHeaderControls,KLineChartViewport,KLineChartQuickAddButton,KLineDataLoader,TradingKLineChartControls,KLineCrossSync,KLineChartOrderBook,KLineChartAlerts,MountAfterPaint,KLineChartPaneDoubleClick}.tsx",
  "packages/chart/src/position/KLineChartTrading{OrderHistory,PositionLines,Positions,Orders,Preview}.tsx",
  "packages/chart/src/position/KLineChart{ProgressPositions,FinishedPositions,BotPositionsContent,WorkerPositionsContent}.tsx",
  "packages/chart/src/hooks/api/alertHooks.ts",
  "packages/chart/src/utils/effectiveChartSettings{,.test}.ts",
  "packages/chart/src/utils/retainEqualSettings{,.test}.ts",
  "packages/chart/src/utils/orderMarker{,.test}.ts",
  "packages/chart/src/indicators/compare.ts",
  "packages/chart/src/position/KLineChartBacktestPositions.tsx",
  "packages/chart/src/position/KLineChartRunArrivalCount.tsx",
  "packages/chart/src/components/KLineChartIndicators.tsx",
  "packages/chart/src/utils/indicatorTooltip.ts",
  "packages/chart/src/helpers/{backtestResult,backtestRunTrading}{,.test}.ts",
  "packages/chart/src/utils/tradeOrderFill{,.test}.ts",
  "packages/chart/src/utils/afterPaint{,.test}.ts",
  "packages/chart/src/position/KLineChartTradingPositionHistory.tsx",
  "packages/chart/src/position/positionHistoryOverlay{,.test}.ts",
  "packages/chart/src/position/orderHistoryWindow{,.test}.ts",
  "packages/chart/src/position/overlayPool{,.test}.ts",
  "packages/chart/src/types/backtest/**/*.ts",
  "packages/chart/src/components/{KLineChartPnlSeries,KLineChartBotPnl,PnlSeriesLineInputs}.tsx",
  "packages/chart/src/context/{pnlSeriesSettings,legendBackground,backtestPnlEntry,forecastSource}.ts",
  "packages/chart/src/agent/**/*.{ts,tsx}",
];

export default [
  {
    ignores: ["**/dist", "**/node_modules", ".verify"],
  },
  {
    files: ["packages/*/src/**/*.{ts,tsx,js,jsx}"],
    languageOptions: {
      parser: tsParser,
      ecmaVersion: 2022,
      sourceType: "module",
      parserOptions: {
        ecmaFeatures: { jsx: true },
      },
    },
    plugins: {
      "@typescript-eslint": tsPlugin,
      prettier: prettierPlugin,
    },
    rules: {
      ...tsPlugin.configs.recommended.rules,
      "prettier/prettier": "error",
      "@typescript-eslint/no-unused-vars": [
        "error",
        { varsIgnorePattern: "^_", argsIgnorePattern: "^_" },
      ],
    },
  },
  {
    files: ["packages/chart/src/**/*.{ts,tsx,js,jsx}"],
    plugins: {
      "react-hooks": reactHooks,
    },
    rules: {
      ...reactHooks.configs.recommended.rules,
      "react-hooks/exhaustive-deps": "warn",
    },
  },
  {
    files: strictFiles,
    rules: {
      "@typescript-eslint/no-explicit-any": "error",
      "@typescript-eslint/consistent-type-assertions": [
        "error",
        { assertionStyle: "never" },
      ],
      "@typescript-eslint/no-non-null-assertion": "error",
      "no-restricted-syntax": [
        "error",
        {
          selector: "TSUnknownKeyword",
          message:
            "`unknown` is forbidden. Use a precise type, a generic or a discriminated union.",
        },
        {
          selector:
            "TSTypePredicate > TSTypeAnnotation > TSTypeReference[typeName.name='Record']",
          message:
            "Record type guards (isRecord) are forbidden. Narrow into a discriminated union.",
        },
      ],
    },
  },
];
