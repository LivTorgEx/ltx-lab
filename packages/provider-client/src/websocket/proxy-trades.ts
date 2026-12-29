import { serverRetryDelayMs } from "../api/server-retry";
import type { PublicTrade, PublicTradeProxyMessage } from "../types/trade";
import type {
  TransportStatus,
  WebSocketFactory,
  WebSocketLike,
} from "../types/websocket";

export type ProxyTradesOptions = {
  proxyUrl: string;
  symbolKey: string;
  createWebSocket: WebSocketFactory;
  onTrade: (trade: PublicTrade) => void;
  onStatus: (status: TransportStatus) => void;
};

export function connectProxyTrades(options: ProxyTradesOptions): () => void {
  let stopped = false;
  let reconnectTimer: ReturnType<typeof setTimeout> | undefined;
  let reconnectAttempt = 0;
  let socket: WebSocketLike | undefined;

  const scheduleReconnect = (reason: string) => {
    if (stopped) return;
    options.onStatus({ mode: "disconnected", reason });
    const delay = serverRetryDelayMs(reconnectAttempt);
    reconnectAttempt += 1;
    reconnectTimer = setTimeout(connect, delay);
  };

  const connect = () => {
    if (stopped) return;
    try {
      const current = options.createWebSocket(options.proxyUrl);
      socket = current;
      current.onopen = () => {
        // A socket stopped while it was connecting is closed now that it is open.
        if (stopped) {
          current.close();
          return;
        }
        if (socket !== current) return;
        reconnectAttempt = 0;
        options.onStatus({ mode: "proxy" });
        current.send(
          JSON.stringify({
            event: "Subscribe",
            param: { event: "Trade", symbol_key: options.symbolKey },
          })
        );
      };
      current.onmessage = (event) => {
        if (stopped || typeof event.data !== "string") return;
        let message: PublicTradeProxyMessage;
        try {
          message = JSON.parse(event.data) as PublicTradeProxyMessage;
        } catch {
          return;
        }
        if (
          message.event !== "Trade" ||
          message.symbol_key !== options.symbolKey
        )
          return;
        options.onTrade(message);
      };
      current.onerror = () => current.close();
      current.onclose = () => {
        if (socket === current) socket = undefined;
        scheduleReconnect("Proxy WebSocket closed; reconnecting");
      };
    } catch (error) {
      scheduleReconnect(errorMessage(error));
    }
  };

  connect();

  return () => {
    if (stopped) return;
    stopped = true;
    if (reconnectTimer !== undefined) clearTimeout(reconnectTimer);
    const current = socket;
    socket = undefined;
    if (!current) return;
    // A socket that is still connecting is closed when it opens, because closing it now
    // makes the browser report a failed connection.
    if (current.readyState === 0) return;
    if (current.readyState === 1) {
      current.send(
        JSON.stringify({
          event: "UnSubscribe",
          param: { event: "Trade", symbol_key: options.symbolKey },
        })
      );
    }
    current.close();
  };
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "Unknown WebSocket failure";
}
