// Unit tests for the pure format/parse logic in widget.js.
// Run with: node --test   (no dependencies, Node >= 18)
import { describe, test } from "node:test";
import assert from "node:assert/strict";

import {
  FALLBACK_PRICES,
  buildApiUrl,
  changeDirection,
  fallbackPrices,
  fetchPrices,
  formatChange24h,
  formatPriceUSD,
  isValidCoinId,
  labelForId,
  normalizeIds,
  parseCoinGeckoResponse,
} from "../widget.js";

describe("formatPriceUSD", () => {
  test("formats large prices with grouping and 2 decimals", () => {
    assert.equal(formatPriceUSD(67432.51), "$67,432.51");
    assert.equal(formatPriceUSD(1000), "$1,000.00");
    assert.equal(formatPriceUSD(171.4), "$171.40");
  });

  test("keeps extra decimals for sub-dollar prices", () => {
    assert.equal(formatPriceUSD(0.5234), "$0.5234");
    assert.equal(formatPriceUSD(0.00001234), "$0.00001234");
  });

  test("returns an em dash for missing or invalid values", () => {
    assert.equal(formatPriceUSD(null), "—");
    assert.equal(formatPriceUSD(undefined), "—");
    assert.equal(formatPriceUSD(Number.NaN), "—");
    assert.equal(formatPriceUSD("12.5"), "—");
  });
});

describe("formatChange24h / changeDirection", () => {
  test("signs positive and negative changes", () => {
    assert.equal(formatChange24h(2.34), "+2.34%");
    assert.equal(formatChange24h(-1.12), "-1.12%");
    assert.equal(formatChange24h(0), "0.00%");
    assert.equal(formatChange24h(null), "—");
  });

  test("classifies direction for colouring", () => {
    assert.equal(changeDirection(0.01), "positive");
    assert.equal(changeDirection(-0.01), "negative");
    assert.equal(changeDirection(0), "neutral");
    assert.equal(changeDirection(null), "neutral");
  });
});

describe("normalizeIds / isValidCoinId", () => {
  test("accepts arrays and comma-separated strings", () => {
    assert.deepEqual(normalizeIds(["Bitcoin", " ethereum "]), ["bitcoin", "ethereum"]);
    assert.deepEqual(normalizeIds("bitcoin, solana"), ["bitcoin", "solana"]);
  });

  test("drops invalid and duplicate ids", () => {
    assert.deepEqual(normalizeIds(["bitcoin", "bitcoin", "bad id!", "../etc", ""]), ["bitcoin"]);
    assert.equal(isValidCoinId("usd-coin"), true);
    assert.equal(isValidCoinId("BTC"), false);
    assert.equal(isValidCoinId(""), false);
  });

  test("falls back to defaults when nothing valid remains", () => {
    assert.deepEqual(normalizeIds([]), ["bitcoin", "ethereum", "solana"]);
    assert.deepEqual(normalizeIds(undefined), ["bitcoin", "ethereum", "solana"]);
  });
});

describe("buildApiUrl", () => {
  test("builds a simple/price URL with 24h change", () => {
    const url = new URL(buildApiUrl(["bitcoin", "ethereum"]));
    assert.equal(url.origin + url.pathname, "https://api.coingecko.com/api/v3/simple/price");
    assert.equal(url.searchParams.get("ids"), "bitcoin,ethereum");
    assert.equal(url.searchParams.get("vs_currencies"), "usd");
    assert.equal(url.searchParams.get("include_24hr_change"), "true");
  });
});

describe("parseCoinGeckoResponse", () => {
  test("parses price, 24h change and timestamp in requested order", () => {
    const json = {
      ethereum: { usd: 3521.08, usd_24h_change: -1.12, last_updated_at: 1700000000 },
      bitcoin: { usd: 67432.51, usd_24h_change: 2.34, last_updated_at: 1700000000 },
    };
    assert.deepEqual(parseCoinGeckoResponse(json, ["bitcoin", "ethereum"]), [
      { id: "bitcoin", priceUsd: 67432.51, change24h: 2.34, lastUpdatedAt: 1700000000 },
      { id: "ethereum", priceUsd: 3521.08, change24h: -1.12, lastUpdatedAt: 1700000000 },
    ]);
  });

  test("missing coins and malformed payloads become nulls, not throws", () => {
    assert.deepEqual(parseCoinGeckoResponse({}, ["bitcoin"]), [
      { id: "bitcoin", priceUsd: null, change24h: null, lastUpdatedAt: null },
    ]);
    assert.deepEqual(parseCoinGeckoResponse(null, ["bitcoin"]), [
      { id: "bitcoin", priceUsd: null, change24h: null, lastUpdatedAt: null },
    ]);
    assert.deepEqual(
      parseCoinGeckoResponse({ bitcoin: { usd: "soon", usd_24h_change: null } }, ["bitcoin"]),
      [{ id: "bitcoin", priceUsd: null, change24h: null, lastUpdatedAt: null }],
    );
  });
});

describe("fallback data", () => {
  test("fallback rows are explicitly tagged as sample data", () => {
    const rows = fallbackPrices(["bitcoin", "some-unknown-coin"]);
    assert.equal(rows[0].isFallback, true);
    assert.equal(rows[0].priceUsd, FALLBACK_PRICES[0].priceUsd);
    assert.deepEqual(rows[1], {
      id: "some-unknown-coin",
      priceUsd: null,
      change24h: null,
      lastUpdatedAt: null,
      isFallback: true,
    });
  });
});

describe("fetchPrices", () => {
  test("returns live rows on success", async () => {
    const fetchImpl = async () => ({
      ok: true,
      status: 200,
      json: async () => ({ bitcoin: { usd: 100, usd_24h_change: 1.5 } }),
    });
    const result = await fetchPrices(["bitcoin"], { fetchImpl });
    assert.equal(result.isFallback, false);
    assert.equal(result.error, null);
    assert.equal(result.rows[0].priceUsd, 100);
    assert.equal(result.rows[0].isFallback, false);
  });

  test("HTTP 429 (rate limit) resolves to labelled fallback, never rejects", async () => {
    const fetchImpl = async () => ({ ok: false, status: 429, json: async () => ({}) });
    const result = await fetchPrices(["bitcoin"], { fetchImpl });
    assert.equal(result.isFallback, true);
    assert.match(result.error, /429/);
    assert.equal(result.rows[0].isFallback, true);
  });

  test("network failure resolves to labelled fallback", async () => {
    const fetchImpl = async () => {
      throw new Error("socket hang up");
    };
    const result = await fetchPrices(["ethereum"], { fetchImpl });
    assert.equal(result.isFallback, true);
    assert.match(result.error, /socket hang up/);
    assert.equal(result.rows[0].id, "ethereum");
  });
});

describe("labelForId", () => {
  test("turns ids into display labels", () => {
    assert.equal(labelForId("bitcoin"), "Bitcoin");
    assert.equal(labelForId("usd-coin"), "Usd Coin");
  });
});
