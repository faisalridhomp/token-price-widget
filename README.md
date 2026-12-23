# token-price-widget

A small, dependency-free, embeddable widget that shows token prices in USD
with their 24h change (green/red), fetched from the CoinGecko public
[`simple/price`](https://docs.coingecko.com/demo/reference/simple-price) API.

One file — [`widget.js`](widget.js) — plus a demo page
([`index.html`](index.html)). No build step, no framework, no API key.

## Embed

```html
<div data-token-price-widget data-ids="bitcoin,ethereum,solana"></div>
<script type="module" src="./widget.js"></script>
```

- `data-ids` — comma-separated **CoinGecko coin ids** (`bitcoin`,
  `usd-coin`, …), not ticker symbols. Invalid/duplicate ids are dropped;
  if none are valid it defaults to `bitcoin,ethereum,solana`.
- `data-refresh-ms` — optional refresh interval (default `60000`,
  minimum `15000` so the widget does not burn the keyless rate limit).

Or mount it programmatically:

```js
import { mountTokenPriceWidget } from "./widget.js";

const widget = mountTokenPriceWidget(document.querySelector("#prices"), {
  ids: ["bitcoin", "ethereum"],
  refreshMs: 60_000,
});
// widget.refresh() forces an update; widget.destroy() stops the timer.
```

## Demo

ES modules do not load from `file://` in most browsers, so serve the folder:

```sh
python3 -m http.server 8000
# open http://localhost:8000
```

## How it works

- One request per refresh:
  `GET https://api.coingecko.com/api/v3/simple/price?ids=…&vs_currencies=usd&include_24hr_change=true&include_last_updated_at=true`
- Prices are formatted with `Intl.NumberFormat` (USD); sub-cent prices keep
  up to 8 decimals instead of collapsing to `$0.00`.
- Rendering uses `createElement`/`textContent` only — API data is never
  injected via `innerHTML`.
- Requests time out after 8 seconds (`AbortController`).

### Fallback data (labelled, never silent)

The keyless CoinGecko tier is rate-limited, so failures are expected. On any
failure — network error, timeout, or HTTP 429 — the widget displays built-in
**sample data under a visible banner** stating that the numbers are examples,
not live prices, and keeps retrying on the next refresh. It never presents
sample or stale numbers as if they were live.

## Tests

The format/parse logic (`formatPriceUSD`, `formatChange24h`,
`parseCoinGeckoResponse`, `buildApiUrl`, `normalizeIds`, `fetchPrices`
fallback behaviour, …) is pure and exported from `widget.js`, so it is tested
without a DOM, network, or any dependency:

```sh
node --test        # Node >= 18
```

## Honest limitations

- **Keyless API only.** No API key support; expect HTTP 429 under heavy use
  or shared IPs. For production traffic, proxy CoinGecko through your own
  backend (and keep any API key server-side — never commit one to a repo).
- **USD only**, and only the fields `simple/price` returns (price + 24h
  change). No charts, history, or market cap.
- Prices are whatever CoinGecko returns; the keyless tier is cached, so
  "live" means "as fresh as the public API", not tick-by-tick.
- Automated tests cover the pure logic and the fallback paths with a stubbed
  `fetch`. Browser rendering is exercised only by opening the demo page —
  there is no headless-browser test in this repo.
- Not financial advice; do not trade on a demo widget.

## License

[MIT](LICENSE)
