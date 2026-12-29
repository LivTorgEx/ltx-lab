# @ltx-lab/provider-client

Catalog-driven public WebSocket subscriptions for LivTorgEx provider APIs. The supported features are public trades and the order book. The client requests feature instructions from the common public catalog endpoint and connects to the provider WebSocket directly. Public trades fall back to the existing market-data proxy when direct setup or connection fails; the order book never uses the proxy.

The client requests only the feature codes it needs. It does not download or enumerate a provider's full catalog.

## Install

The package ships TypeScript source; the consumer compiles it (for example via Next.js `transpilePackages`, or the Vite config). Install it as a git subdirectory dependency, at the same ref as the other `@ltx-lab` packages. It depends on no other `@ltx-lab` package.

```json
{
  "@ltx-lab/provider-client": "github:LivTorgEx/ltx-lab#main::path:packages/provider-client"
}
```

## Subscribe to public trades

```ts
import { PublicProviderClient } from "@ltx-lab/provider-client";

const provider = new PublicProviderClient({
  apiBaseUrl: "https://api.livtorgex.com",
  proxyWebSocketUrl: "wss://market-data.livtorgex.com/ws",
});

const unsubscribe = provider.subscribeTrades(
  "provider-code",
  "configured-symbol-key",
  "spot",
  (trade) => console.log(trade.price),
  (status) => console.log(status.mode, status.reason)
);

// Call when the view or consumer no longer needs the stream.
unsubscribe();
```

`apiBaseUrl` is the root of the LivTorgEx public HTTP API. `provider-code` selects the provider catalog, `configured-symbol-key` is the symbol key used by the market-data proxy, and `spot` is the optional catalog instrument type used to select the matching mapping. Pass `undefined` when the catalog has a default route. `proxyWebSocketUrl` is the market-data WebSocket used as the fallback. A Node runtime without a global `WebSocket` can pass a `createWebSocket` factory.

The subscription status callback reports `connecting`, `direct`, `proxy`, and `disconnected`. When direct setup or transport fails, the client switches to the proxy and reports the reason. Proxy reconnects use exponential backoff.

## Subscribe to the order book

```ts
const provider = new PublicProviderClient({
  apiBaseUrl: "https://api.livtorgex.com",
  proxyWebSocketUrl: "wss://market-data.livtorgex.com/ws",
  // Symbol data for catalog symbol functions, for example the contract size.
  symbolMetadata: (symbolKey) => symbols.get(symbolKey),
});

const unsubscribe = provider.subscribeOrderBook(
  "provider-code",
  "configured-symbol-key",
  "swap",
  (book) => console.log(book.bids[0], book.asks[0]),
  (status) => console.log(status.mode, status.reason)
);
```

The order book is read only from the provider WebSocket; no LivTorgEx server relays it. The catalog mapping turns each frame into changed levels of `{ price, quantity }` numbers. The client merges them: quantity 0 removes a price, a known price takes the new quantity, and a new price is added. The book starts empty at every subscribe, and the callback receives the merged book (bids by price descending, asks by price ascending) at most once per animation frame. `symbolMetadata` returns `{ contract_size }` for a symbol key; mappings that convert contracts with `symbol.contract_to_quantity` need it, and the mapping alone decides whether a size is converted.

The status callback reports `connecting`, `direct`, `reconnecting`, `unavailable`, and `disconnected`. A lost connection clears the book and reconnects with the catalog reconnect policy, then subscribes again. A feature request that gets no answer (network error) or a 5xx answer reports `reconnecting` and is sent again after 1 s, doubling up to 30 s, the same backoff as the proxy reconnect. When the feature is not available for the market (the answer has no instructions for it, or a 4xx answer), or its instructions or frames cannot be handled by this client (for example a missing contract size), the subscription reports `unavailable` and stops. Stopping sends the catalog's unsubscribe step and closes the socket.

## Public feature catalog endpoint

The client sends `POST /api/catalogs/{provider_code}/features` with only the requested feature selectors:

```json
{
  "features": [
    {
      "kind": "websocket",
      "code": "kline.public_trades.v1",
      "inst_type": "spot"
    }
  ]
}
```

The response contains only the requested public feature mappings and the connection instructions needed to run them. The API answers 404 when the provider does not offer a requested feature for the selected market. The response does not include the full catalog, credentials, authentication details, signing configuration, or internal runtime policies. The API rejects features that require credentials or outbound signing data, including hashes or checksums. Public trades use the proxy fallback when the API rejects a feature, does not offer it, or direct setup fails.

The endpoint returns credential-free `wss:` connection instructions, including the WebSocket reconnect policy, the heartbeat idle timeout, the compression of inbound binary frames and the provider's application ping with its reply. The client sends text frames. It reads inbound frames the way the server's WebSocket client does: a binary frame is inflated with the browser's built-in `DecompressionStream` for the catalog compression kind (`raw_deflate` or `gzip`; `none` reads the bytes as UTF-8 text) before the mapping sees it, and a text frame is read as it is. When the heartbeat is enabled, a frame equal to the provider's application ping is answered with the catalog reply and is not mapped, and a frame equal to the reply is skipped. A compression kind the client does not know, or a compressed kind in a runtime without `DecompressionStream`, makes the direct feature unavailable: public trades use the proxy and the order book reports `unavailable`. Frames are handled in arrival order. A direct socket that receives no frame of any kind for the idle timeout (the same limit the server's WebSocket client applies) counts as a lost connection: public trades fall back to the proxy and the order book reconnects. Stopping sends the unsubscribe and logout steps only while the socket is open, and a socket that is still connecting, direct or proxy, is closed once it opens. The endpoint is a common catalog route and can accept a batch of feature selectors; this client sends one feature selector per subscription.

## Package structure

- `src/types` contains the public API, catalog, mapping, trade, and WebSocket types.
- `src/api` handles HTTP catalog requests.
- `src/features` composes feature-specific subscriptions, fallback behavior, and the order book merge.
- `src/websocket` contains direct and proxy transports.
- `src/mapping` applies catalog mapping rules.
- `src/client.ts` is the small public client facade.

## Current mapping support

The client executes catalog mapping rules that use source paths and static values, single expressions, and multi-line programs with `const`, `if` / `else`, and `return`. Expressions support arithmetic (`+`, `-`, `*`, `/`) and the client's allowlisted functions, including `str.contains` and `symbol.contract_to_quantity`. Sources with nested `*` wildcards fill the matching target wildcards by index. Match conditions can read `$.context.lifecycle`: the requests the subscription's before-lifecycle operations sent, in sequence order (`$.context.lifecycle.0.<field>`). The client reports unsupported mapping operations or routing expressions as a direct setup failure before the socket opens; public trades then fall back to the proxy and the order book reports `unavailable`. The client has no signing, hash, or checksum generation support.

## Development

Inside `packages/provider-client`:

```sh
pnpm run typecheck
```

Lint, the consumer-settings type check and the other checks run from the workspace root (see the root `README.md`).

## Security

Do not use this client for private streams or pass credentials in public feature requests. In browsers, the market-data service must validate the WebSocket handshake's `Origin` against its allowed LivTorgEx web origins; the client cannot set that header. Report vulnerabilities through the repository's GitHub Security tab.

## License

MIT. See [LICENSE](../../LICENSE).
