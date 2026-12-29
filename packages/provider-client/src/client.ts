import { CatalogApiClient } from "./api/catalog-api-client";
import { subscribePublicOrderBook } from "./features/public-order-book";
import { subscribePublicTrades } from "./features/public-trades";
import { createGlobalWebSocket } from "./websocket/socket";
import type { PublicProviderClientOptions } from "./types/client";
import type {
  PublicWebSocketFeatureInstructions,
  WebSocketFeatureSelector,
} from "./types/catalog";
import type { OrderBookStatus, PublicOrderBook } from "./types/order-book";
import type { PublicTrade } from "./types/trade";
import type { TransportStatus, WebSocketFactory } from "./types/websocket";

export class PublicProviderClient {
  readonly catalogApi: CatalogApiClient;

  private readonly createWebSocket: WebSocketFactory;

  constructor(private readonly options: PublicProviderClientOptions) {
    this.catalogApi = new CatalogApiClient(options.apiBaseUrl, options.fetch);
    this.createWebSocket = options.createWebSocket ?? createGlobalWebSocket;
  }

  getFeatures(
    providerCode: string,
    features: WebSocketFeatureSelector[]
  ): Promise<PublicWebSocketFeatureInstructions[]> {
    return this.catalogApi.getFeatures(providerCode, features);
  }

  subscribeTrades(
    providerCode: string,
    symbolKey: string,
    instrumentType: string | undefined,
    onTrade: (trade: PublicTrade) => void,
    onStatus?: (status: TransportStatus) => void
  ): () => void {
    return subscribePublicTrades({
      api: this.catalogApi,
      providerCode,
      symbolKey,
      proxyWebSocketUrl: this.options.proxyWebSocketUrl,
      createWebSocket: this.createWebSocket,
      onTrade,
      ...(instrumentType === undefined ? {} : { instrumentType }),
      ...(onStatus === undefined ? {} : { onStatus }),
    });
  }

  /**
   * Streams the merged order book directly from the provider. The book never uses the
   * proxy; see `subscribePublicOrderBook` for reconnects and the `unavailable` status.
   */
  subscribeOrderBook(
    providerCode: string,
    symbolKey: string,
    instrumentType: string | undefined,
    onBook: (book: PublicOrderBook) => void,
    onStatus?: (status: OrderBookStatus) => void
  ): () => void {
    const { symbolMetadata } = this.options;
    return subscribePublicOrderBook({
      api: this.catalogApi,
      providerCode,
      symbolKey,
      createWebSocket: this.createWebSocket,
      onBook,
      ...(instrumentType === undefined ? {} : { instrumentType }),
      ...(symbolMetadata === undefined ? {} : { symbolMetadata }),
      ...(onStatus === undefined ? {} : { onStatus }),
    });
  }
}
