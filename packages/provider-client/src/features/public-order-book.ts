import {
  CatalogRequestError,
  type CatalogApiClient,
} from "../api/catalog-api-client";
import { serverRetryDelayMs } from "../api/server-retry";
import type {
  PublicWebSocketFeatureInstructions,
  WebSocketFeatureSelector,
} from "../types/catalog";
import type { JsonValue } from "../types/json";
import type {
  OrderBookMode,
  OrderBookStatus,
  PublicOrderBook,
} from "../types/order-book";
import type { SymbolMetadataResolver } from "../types/symbol";
import type { WebSocketFactory } from "../types/websocket";
import {
  connectDirectFeature,
  type DirectFeatureFailure,
} from "../websocket/direct-feature";
import { OrderBook } from "./order-book";

export const PUBLIC_ORDER_BOOK_FEATURE = "market_decision.depth.v1";

export type PublicOrderBookOptions = {
  api: CatalogApiClient;
  providerCode: string;
  symbolKey: string;
  instrumentType?: string;
  createWebSocket: WebSocketFactory;
  symbolMetadata?: SymbolMetadataResolver;
  onBook: (book: PublicOrderBook) => void;
  onStatus?: (status: OrderBookStatus) => void;
};

/**
 * Streams the order book directly from the provider WebSocket described by the catalog.
 * There is no proxy fallback: a lost connection reconnects with the catalog reconnect
 * policy and subscribes again, and a feature request the server did not answer (network
 * error or 5xx) is sent again with the server retry delay. A 4xx answer, or instructions or
 * frames this client cannot handle, end the subscription as `unavailable`. The book is passed
 * on at most once per animation frame.
 */
export function subscribePublicOrderBook(
  options: PublicOrderBookOptions
): () => void {
  const book = new OrderBook();
  let stopped = false;
  let unavailable = false;
  let failedAttempts = 0;
  let featureRequestRetries = 0;
  let stopDirect: (() => void) | undefined;
  let reconnectTimer: ReturnType<typeof setTimeout> | undefined;
  let cancelPublish: (() => void) | undefined;

  const report = (mode: OrderBookMode, reason?: string) => {
    options.onStatus?.(reason === undefined ? { mode } : { mode, reason });
  };

  const publish = () => {
    if (cancelPublish !== undefined) return;
    cancelPublish = onNextFrame(() => {
      cancelPublish = undefined;
      if (!stopped) options.onBook(book.snapshot(options.symbolKey));
    });
  };

  const clearBook = () => {
    if (book.isEmpty) return;
    book.clear();
    publish();
  };

  const closeDirect = () => {
    stopDirect?.();
    stopDirect = undefined;
  };

  const markUnavailable = (reason: string) => {
    if (stopped || unavailable) return;
    unavailable = true;
    if (reconnectTimer !== undefined) clearTimeout(reconnectTimer);
    reconnectTimer = undefined;
    closeDirect();
    clearBook();
    report("unavailable", reason);
  };

  const reconnect = (
    instructions: PublicWebSocketFeatureInstructions,
    reason: string
  ) => {
    if (stopped || unavailable) return;
    closeDirect();
    clearBook();
    const policy = instructions.connection.reconnect;
    failedAttempts += 1;
    if (
      !policy.enabled ||
      (policy.max_attempts !== null && failedAttempts > policy.max_attempts)
    ) {
      markUnavailable(reason);
      return;
    }
    report("reconnecting", reason);
    const delay = Math.min(
      policy.initial_backoff_ms * 2 ** (failedAttempts - 1),
      policy.max_backoff_ms
    );
    reconnectTimer = setTimeout(() => {
      reconnectTimer = undefined;
      connect(instructions);
    }, delay);
  };

  const onFailure = (
    instructions: PublicWebSocketFeatureInstructions,
    failure: DirectFeatureFailure
  ) => {
    if (failure.kind === "transport") reconnect(instructions, failure.reason);
    else markUnavailable(failure.reason);
  };

  const connect = (instructions: PublicWebSocketFeatureInstructions) => {
    if (stopped || unavailable) return;
    clearBook();
    const input: JsonValue = { symbol_key: options.symbolKey };
    try {
      stopDirect = connectDirectFeature({
        instructions,
        requestedFeatureCode: PUBLIC_ORDER_BOOK_FEATURE,
        providerCode: options.providerCode,
        input,
        createWebSocket: options.createWebSocket,
        ...(options.symbolMetadata === undefined
          ? {}
          : { symbolMetadata: options.symbolMetadata }),
        output: {
          kind: "order_book",
          onOrderBook: (update) => {
            book.apply(update);
            publish();
          },
        },
        onOpen: () => {
          failedAttempts = 0;
          report("direct");
        },
        onFailure: (failure) => onFailure(instructions, failure),
      });
    } catch (error) {
      markUnavailable(
        error instanceof Error
          ? error.message
          : "Direct order book setup failed"
      );
    }
  };

  const start = async () => {
    if (stopped) return;
    const selector: WebSocketFeatureSelector =
      options.instrumentType === undefined
        ? { kind: "websocket", code: PUBLIC_ORDER_BOOK_FEATURE }
        : {
            kind: "websocket",
            code: PUBLIC_ORDER_BOOK_FEATURE,
            inst_type: options.instrumentType,
          };
    let instructions: PublicWebSocketFeatureInstructions | undefined;
    try {
      [instructions] = await options.api.getFeatures(options.providerCode, [
        selector,
      ]);
    } catch (error) {
      if (stopped) return;
      const reason =
        error instanceof Error
          ? error.message
          : "Public order book feature request failed";
      // A 4xx answer: the server has no order book instructions for this market.
      if (error instanceof CatalogRequestError && error.status < 500) {
        markUnavailable(reason);
        return;
      }
      // The server was not reached or failed: request the instructions again.
      report("reconnecting", reason);
      reconnectTimer = setTimeout(() => {
        reconnectTimer = undefined;
        void start();
      }, serverRetryDelayMs(featureRequestRetries));
      featureRequestRetries += 1;
      return;
    }
    if (stopped) return;
    if (instructions === undefined) {
      markUnavailable("Public order book feature was not resolved");
      return;
    }
    connect(instructions);
  };

  report("connecting");
  void start();

  return () => {
    if (stopped) return;
    stopped = true;
    if (reconnectTimer !== undefined) clearTimeout(reconnectTimer);
    reconnectTimer = undefined;
    cancelPublish?.();
    cancelPublish = undefined;
    closeDirect();
    report("disconnected");
  };
}

/** Runs the callback on the next animation frame, or on the next task where frames do not exist. */
function onNextFrame(callback: () => void): () => void {
  if (typeof globalThis.requestAnimationFrame === "function") {
    const handle = globalThis.requestAnimationFrame(() => callback());
    return () => globalThis.cancelAnimationFrame(handle);
  }
  const handle = setTimeout(callback, 0);
  return () => clearTimeout(handle);
}
