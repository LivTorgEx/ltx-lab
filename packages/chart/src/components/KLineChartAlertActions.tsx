import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";

import { useKLineChartDataAdapter } from "../context/dataAdapterContext";
import { CHART_ALERTS_QUERY_KEY } from "../hooks/api/alertHooks";
import { setPendingDrag, clearPendingDrag } from "../store/alertPendingStore";
import type {
  AlertDeleteDetail,
  AlertDraggedDetail,
} from "../types/chartEvents";

/**
 * The drag and delete of the alert lines (`overlays/alert.ts` window events, typed in
 * `types/chartEvents.d.ts`) through the adapter's `updateAlertPrice` and `deleteAlert`, then a
 * refetch of the lines. The events come from every chart of the page, so mount it once, inside
 * the adapter's provider.
 */
export function KLineChartAlertActions() {
  const adapter = useKLineChartDataAdapter();
  const queryClient = useQueryClient();

  useEffect(() => {
    const { updateAlertPrice, onAlertError } = adapter;
    if (updateAlertPrice === undefined) {
      return;
    }

    const handleAlertDragged = async (
      event: CustomEvent<AlertDraggedDetail>
    ) => {
      const { alertId, newPrice, oldPrice, lastPrice } = event.detail;
      if (newPrice === oldPrice) return;

      setPendingDrag(alertId, newPrice);

      const timeoutPromise = new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error("timeout")), 10_000)
      );

      const updateAndRefetch = (async () => {
        await updateAlertPrice(alertId, newPrice, lastPrice);
        await queryClient.refetchQueries({
          queryKey: [CHART_ALERTS_QUERY_KEY],
        });
      })();

      try {
        await Promise.race([updateAndRefetch, timeoutPromise]);
      } catch (err) {
        if (err instanceof Error && err.message === "timeout") {
          onAlertError?.(
            "Alert update timed out — reverting to original price."
          );
        } else {
          onAlertError?.("Failed to update alert price.");
        }
      } finally {
        clearPendingDrag(alertId);
      }
    };

    window.addEventListener("ltx-chart:alert-dragged", handleAlertDragged);
    return () => {
      window.removeEventListener("ltx-chart:alert-dragged", handleAlertDragged);
    };
  }, [adapter, queryClient]);

  useEffect(() => {
    const { deleteAlert, onAlertError } = adapter;
    if (deleteAlert === undefined) {
      return;
    }

    const handleAlertDelete = async (event: CustomEvent<AlertDeleteDetail>) => {
      const { alertId } = event.detail;

      try {
        await deleteAlert(alertId);
        await queryClient.refetchQueries({
          queryKey: [CHART_ALERTS_QUERY_KEY],
        });
      } catch {
        onAlertError?.("Failed to delete alert.");
      }
    };

    window.addEventListener("ltx-chart:alert-delete", handleAlertDelete);
    return () => {
      window.removeEventListener("ltx-chart:alert-delete", handleAlertDelete);
    };
  }, [adapter, queryClient]);

  return null;
}
