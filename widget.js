// token-price-widget — embeddable token price widget (single file, no dependencies).
//
// Usage (browser):
//   <div data-token-price-widget data-ids="bitcoin,ethereum,solana"></div>
//   <script type="module" src="./widget.js"></script>
//
// Or programmatically:
//   import { mountTokenPriceWidget } from "./widget.js";
//   const widget = mountTokenPriceWidget(document.querySelector("#prices"), {
//     ids: ["bitcoin", "ethereum"],
//     refreshMs: 60_000,
//   });
//   // later: widget.destroy();
//
// Data source: CoinGecko public API, GET /api/v3/simple/price
//   ?ids=bitcoin,ethereum&vs_currencies=usd
//   &include_24hr_change=true&include_last_updated_at=true
// No API key is used. The keyless tier is rate-limited; when a request fails
// (network error, HTTP 429, timeout, ...) the widget shows clearly labelled
// sample data instead of pretending the numbers are live.
//
// The pure format/parse helpers below are exported and have no DOM or network
// dependency, so they can be unit-tested with `node --test`.

export const COINGECKO_API_BASE = "https://api.coingecko.com/api/v3";
export const DEFAULT_IDS = ["bitcoin", "ethereum", "solana"];
export const DEFAULT_REFRESH_MS = 60_000;
// Refreshing faster than this only burns the keyless rate limit; CoinGecko
// caches keyless responses anyway.
export const MIN_REFRESH_MS = 15_000;
export const REQUEST_TIMEOUT_MS = 8_000;

// Sample data shown ONLY when the live API cannot be reached. These numbers
// are illustrative placeholders, not real prices, and the UI labels them as
// sample/fallback data whenever they are displayed.
export const FALLBACK_PRICES = Object.freeze([
  Object.freeze({ id: "bitcoin", priceUsd: 67_432.51, change24h: 2.34 }),
  Object.freeze({ id: "ethereum", priceUsd: 3_521.08, change24h: -1.12 }),
  Object.freeze({ id: "solana", priceUsd: 171.44, change24h: 0.58 }),
]);

const COIN_ID_PATTERN = /^[a-z0-9][a-z0-9-]*$/;

/** True when `id` looks like a CoinGecko coin id (e.g. "bitcoin", "usd-coin"). */
export function isValidCoinId(id) {
  return typeof id === "string" && COIN_ID_PATTERN.test(id);
}

/**
 * Normalise a user-supplied id list: accepts an array or a comma-separated
 * string, trims, lower-cases, drops invalid/duplicate entries.
 * Falls back to DEFAULT_IDS when nothing valid remains.
 */
export function normalizeIds(input) {
  const raw = Array.isArray(input)
    ? input
    : typeof input === "string"
      ? input.split(",")
      : [];
  const seen = new Set();
  const ids = [];
  for (const entry of raw) {
    if (typeof entry !== "string") continue;
    const id = entry.trim().toLowerCase();
    if (!isValidCoinId(id) || seen.has(id)) continue;
    seen.add(id);
    ids.push(id);
  }
  return ids.length > 0 ? ids : [...DEFAULT_IDS];
}

/** Build the CoinGecko simple/price URL for the given coin ids (USD). */
export function buildApiUrl(ids, baseUrl = COINGECKO_API_BASE) {
  const params = new URLSearchParams({
    ids: normalizeIds(ids).join(","),
    vs_currencies: "usd",
    include_24hr_change: "true",
    include_last_updated_at: "true",
  });
  return `${baseUrl.replace(/\/+$/, "")}/simple/price?${params.toString()}`;
}

function toFiniteNumber(value) {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/**
 * Parse a CoinGecko simple/price response into a flat list, preserving the
 * requested id order. Coins missing from the response (unknown id, stale
 * data) come back with null price/change instead of throwing.
 *
 * Input:  { bitcoin: { usd: 67432.51, usd_24h_change: 2.34, last_updated_at: 1700000000 } }
 * Output: [{ id: "bitcoin", priceUsd: 67432.51, change24h: 2.34, lastUpdatedAt: 1700000000 }]
 */
export function parseCoinGeckoResponse(json, ids) {
  const wanted = normalizeIds(ids);
  const source = json !== null && typeof json === "object" ? json : {};
  return wanted.map((id) => {
    const entry = source[id];
    const record = entry !== null && typeof entry === "object" ? entry : {};
    return {
      id,
      priceUsd: toFiniteNumber(record.usd),
      change24h: toFiniteNumber(record.usd_24h_change),
      lastUpdatedAt: toFiniteNumber(record.last_updated_at),
    };
  });
}

/**
 * Format a USD price. Large prices get 2 decimals, sub-cent prices keep up to
 * 8 significant decimals so they do not all collapse to "$0.00".
 * Returns "—" for missing/invalid values.
 */
export function formatPriceUSD(value) {
  const price = toFiniteNumber(value);
  if (price === null) return "—";
  const abs = Math.abs(price);
  const maxFractionDigits = abs >= 1 ? 2 : abs >= 0.01 ? 4 : 8;
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
    maximumFractionDigits: maxFractionDigits,
  }).format(price);
}

/** "positive" | "negative" | "neutral" for a 24h change value. */
export function changeDirection(change24h) {
  const change = toFiniteNumber(change24h);
  if (change === null || change === 0) return "neutral";
  return change > 0 ? "positive" : "negative";
}

/** Format a 24h change as a signed percentage, e.g. "+2.34%" / "-1.12%". */
export function formatChange24h(change24h) {
  const change = toFiniteNumber(change24h);
  if (change === null) return "—";
  const sign = change > 0 ? "+" : change < 0 ? "-" : "";
  return `${sign}${Math.abs(change).toFixed(2)}%`;
}

/** Human label for a coin id: "usd-coin" -> "Usd Coin" (display only). */
export function labelForId(id) {
  return String(id)
    .split("-")
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

/**
 * Fallback rows for the requested ids: sample values for known coins, nulls
 * for anything else. Always tagged `isFallback: true` so callers/UI can label
 * them as sample data, never as live prices.
 */
export function fallbackPrices(ids) {
  const byId = new Map(FALLBACK_PRICES.map((row) => [row.id, row]));
  return normalizeIds(ids).map((id) => {
    const sample = byId.get(id);
    return {
      id,
      priceUsd: sample ? sample.priceUsd : null,
      change24h: sample ? sample.change24h : null,
      lastUpdatedAt: null,
      isFallback: true,
    };
  });
}

/**
 * Fetch live prices. Resolves to { rows, isFallback, error } and never
 * rejects for network/HTTP problems: on any failure (including HTTP 429
 * rate-limit) it resolves with labelled fallback rows and the error message.
 * `fetchImpl` is injectable for testing.
 */
export async function fetchPrices(ids, { fetchImpl, baseUrl, timeoutMs = REQUEST_TIMEOUT_MS } = {}) {
  const wanted = normalizeIds(ids);
  const doFetch = fetchImpl ?? globalThis.fetch;
  if (typeof doFetch !== "function") {
    return { rows: fallbackPrices(wanted), isFallback: true, error: "fetch is not available" };
  }
  const controller = typeof AbortController === "function" ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
  try {
    const response = await doFetch(buildApiUrl(wanted, baseUrl), {
      headers: { accept: "application/json" },
      signal: controller ? controller.signal : undefined,
    });
    if (!response || !response.ok) {
      const status = response ? response.status : "no response";
      throw new Error(`CoinGecko request failed (HTTP ${status})`);
    }
    const json = await response.json();
    const rows = parseCoinGeckoResponse(json, wanted).map((row) => ({ ...row, isFallback: false }));
    if (rows.every((row) => row.priceUsd === null)) {
      throw new Error("CoinGecko returned no prices for the requested ids");
    }
    return { rows, isFallback: false, error: null };
  } catch (error) {
    const message =
      error && error.name === "AbortError"
        ? `CoinGecko request timed out after ${timeoutMs}ms`
        : error instanceof Error
          ? error.message
          : String(error);
    return { rows: fallbackPrices(wanted), isFallback: true, error: message };
  } finally {
    if (timer !== null) clearTimeout(timer);
  }
}

// ---------------------------------------------------------------------------
// Browser rendering (not exercised by the Node tests).
// Everything is built with createElement/textContent — API data is never
// injected via innerHTML.
// ---------------------------------------------------------------------------

const WIDGET_CSS = `
.tpw { font-family: system-ui, -apple-system, "Segoe UI", sans-serif; max-width: 420px;
  border: 1px solid #d4d4d8; border-radius: 12px; padding: 16px; color: #18181b; background: #fff; }
.tpw h2 { margin: 0 0 12px; font-size: 16px; }
.tpw table { width: 100%; border-collapse: collapse; font-size: 14px; }
.tpw th { text-align: left; color: #52525b; font-weight: 600; padding: 6px 8px; }
.tpw td { padding: 6px 8px; border-top: 1px solid #e4e4e7; }
.tpw td.tpw-price, .tpw th.tpw-price, .tpw td.tpw-change, .tpw th.tpw-change { text-align: right; }
.tpw .tpw-positive { color: #15803d; }
.tpw .tpw-negative { color: #b91c1c; }
.tpw .tpw-neutral { color: #52525b; }
.tpw .tpw-status { margin: 12px 0 0; font-size: 12px; color: #52525b; }
.tpw .tpw-fallback { margin: 0 0 12px; padding: 8px 10px; border-radius: 8px; font-size: 13px;
  background: #fef3c7; color: #92400e; border: 1px solid #f59e0b; }
@media (prefers-color-scheme: dark) {
  .tpw { background: #18181b; color: #fafafa; border-color: #3f3f46; }
  .tpw td { border-top-color: #3f3f46; }
  .tpw th, .tpw .tpw-status, .tpw .tpw-neutral { color: #a1a1aa; }
  .tpw .tpw-positive { color: #4ade80; }
  .tpw .tpw-negative { color: #f87171; }
  .tpw .tpw-fallback { background: #451a03; color: #fcd34d; }
}
`;

function ensureStyles(doc) {
  if (doc.querySelector("style[data-token-price-widget]")) return;
  const style = doc.createElement("style");
  style.setAttribute("data-token-price-widget", "");
  style.textContent = WIDGET_CSS;
  doc.head.appendChild(style);
}

function renderWidget(root, state) {
  const doc = root.ownerDocument;
  root.textContent = "";

  const container = doc.createElement("div");
  container.className = "tpw";

  const title = doc.createElement("h2");
  title.textContent = "Token prices (USD)";
  container.appendChild(title);

  if (state.isFallback) {
    const banner = doc.createElement("p");
    banner.className = "tpw-fallback";
    banner.setAttribute("role", "alert");
    banner.textContent =
      "Sample data (fallback) — the live CoinGecko API could not be reached" +
      (state.error ? ` (${state.error})` : "") +
      ". The numbers below are examples, NOT live prices.";
    container.appendChild(banner);
  }

  const table = doc.createElement("table");
  const thead = doc.createElement("thead");
  const headRow = doc.createElement("tr");
  for (const [text, className] of [
    ["Token", ""],
    ["Price", "tpw-price"],
    ["24h", "tpw-change"],
  ]) {
    const th = doc.createElement("th");
    th.textContent = text;
    if (className) th.className = className;
    headRow.appendChild(th);
  }
  thead.appendChild(headRow);
  table.appendChild(thead);

  const tbody = doc.createElement("tbody");
  for (const row of state.rows) {
    const tr = doc.createElement("tr");

    const nameCell = doc.createElement("td");
    nameCell.textContent = labelForId(row.id);
    tr.appendChild(nameCell);

    const priceCell = doc.createElement("td");
    priceCell.className = "tpw-price";
    priceCell.textContent = formatPriceUSD(row.priceUsd);
    tr.appendChild(priceCell);

    const changeCell = doc.createElement("td");
    changeCell.className = `tpw-change tpw-${changeDirection(row.change24h)}`;
    changeCell.textContent = formatChange24h(row.change24h);
    tr.appendChild(changeCell);

    tbody.appendChild(tr);
  }
  table.appendChild(tbody);
  container.appendChild(table);

  const status = doc.createElement("p");
  status.className = "tpw-status";
  status.textContent = state.isFallback
    ? "Source: built-in sample data. Retrying on the next refresh."
    : `Source: CoinGecko simple/price · Updated ${state.updatedAt.toLocaleTimeString()}`;
  container.appendChild(status);

  root.appendChild(container);
}

/**
 * Mount the widget into a DOM element and start refreshing.
 * Options: { ids, refreshMs, fetchImpl, baseUrl }.
 * Returns { refresh(), destroy() }.
 */
export function mountTokenPriceWidget(root, options = {}) {
  if (!root || typeof root !== "object" || !root.ownerDocument) {
    throw new TypeError("mountTokenPriceWidget requires a DOM element");
  }
  const ids = normalizeIds(options.ids ?? root.dataset?.ids);
  const requestedRefresh = Number(options.refreshMs ?? root.dataset?.refreshMs);
  const refreshMs =
    Number.isFinite(requestedRefresh) && requestedRefresh > 0
      ? Math.max(requestedRefresh, MIN_REFRESH_MS)
      : DEFAULT_REFRESH_MS;

  ensureStyles(root.ownerDocument);
  renderWidget(root, {
    rows: ids.map((id) => ({ id, priceUsd: null, change24h: null })),
    isFallback: false,
    error: null,
    updatedAt: new Date(),
  });

  let destroyed = false;
  let timer = null;

  async function refresh() {
    const result = await fetchPrices(ids, options);
    if (destroyed) return result;
    renderWidget(root, { ...result, updatedAt: new Date() });
    return result;
  }

  refresh();
  timer = setInterval(refresh, refreshMs);

  return {
    refresh,
    destroy() {
      destroyed = true;
      if (timer !== null) clearInterval(timer);
      root.textContent = "";
    },
  };
}

// Auto-mount in the browser: <div data-token-price-widget data-ids="bitcoin,ethereum"></div>
if (typeof document !== "undefined") {
  const autoMount = () => {
    document
      .querySelectorAll("[data-token-price-widget]")
      .forEach((element) => mountTokenPriceWidget(element));
  };
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", autoMount, { once: true });
  } else {
    autoMount();
  }
}
