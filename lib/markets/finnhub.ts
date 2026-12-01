import "server-only";

import { getCredential } from "@/lib/credentials/server";

// Market quotes from Finnhub (free key, Dashboard → Credentials → Data feeds). On the free
// plan the indexes are shown through their tracking funds: Dow (DIA), NASDAQ (QQQ),
// S&P 500 (SPY). Quotes are cached on the server for 60 s and only refreshed while US
// markets are open; outside market hours the last quote is served (fetched once if empty).

export type Quote = {
  symbol: string;
  label: string;
  price: number;
  change: number;
  changePercent: number;
  previousClose: number;
  high: number;
  low: number;
  open: number;
  /** Quote time from the source (ISO). */
  asOf: string | null;
  /** fund = an ETF tracking the market (Finnhub); spot = the asset's own price (CoinGecko, 24/7). */
  kind?: "fund" | "spot";
};

export type MarketsResult =
  | { configured: false; open: boolean; quotes: [] }
  | { configured: true; open: boolean; quotes: Quote[]; error?: string };

export const INDEX_FUNDS = [
  { symbol: "DIA", label: "Dow (DIA)", key: "dow" },
  { symbol: "QQQ", label: "NASDAQ (QQQ)", key: "nasdaq" },
  { symbol: "SPY", label: "S&P 500 (SPY)", key: "sp500" },
] as const;

const TTL_OPEN_MS = 60_000;
const TTL_CLOSED_MS = 30 * 60_000;
const cache = new Map<string, { at: number; quote: Quote }>();

/** US equities regular session: Mon–Fri 9:30–16:00 America/New_York (holidays not modelled). */
export function isUsMarketOpen(now = new Date()): boolean {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", weekday: "short", hour: "numeric", minute: "numeric", hour12: false }).formatToParts(now);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  const wd = get("weekday");
  if (wd === "Sat" || wd === "Sun") return false;
  const minutes = (Number(get("hour")) % 24) * 60 + Number(get("minute"));
  return minutes >= 9 * 60 + 30 && minutes < 16 * 60;
}

async function finnhubKey(): Promise<string | undefined> {
  try {
    return (await getCredential("finnhub", "api_key")) || undefined;
  } catch {
    return process.env.FINNHUB_API_KEY || undefined;
  }
}

export async function hasMarketKey(): Promise<boolean> {
  return Boolean(await finnhubKey());
}

async function fetchQuote(symbol: string, key: string, label: string): Promise<Quote> {
  const url = new URL("https://finnhub.io/api/v1/quote");
  url.searchParams.set("symbol", symbol);
  const res = await fetch(url, { headers: { "X-Finnhub-Token": key }, signal: AbortSignal.timeout(6000), cache: "no-store" });
  if (res.status === 401 || res.status === 403) throw new Error("Finnhub refused the API key.");
  if (res.status === 429) throw new Error("Finnhub rate limit reached — try again in a minute.");
  if (!res.ok) throw new Error(`Finnhub ${res.status}`);
  const j = (await res.json()) as { c?: number; d?: number | null; dp?: number | null; pc?: number; h?: number; l?: number; o?: number; t?: number };
  if (!j || typeof j.c !== "number" || (j.c === 0 && !j.pc)) throw new Error(`No quote for ${symbol}.`);
  return {
    symbol,
    label,
    price: j.c,
    change: j.d ?? j.c - (j.pc ?? j.c),
    changePercent: j.dp ?? (j.pc ? ((j.c - j.pc) / j.pc) * 100 : 0),
    previousClose: j.pc ?? 0,
    high: j.h ?? 0,
    low: j.l ?? 0,
    open: j.o ?? 0,
    asOf: j.t ? new Date(j.t * 1000).toISOString() : null,
  };
}

export function normalizeSymbol(raw: unknown): string | null {
  const s = String(raw ?? "").trim().toUpperCase();
  return /^[A-Z][A-Z0-9.\-]{0,9}$/.test(s) ? s : null;
}

/** Quotes for the index funds plus any extra symbols. */
export async function getQuotes(extra: string[] = []): Promise<MarketsResult> {
  const open = isUsMarketOpen();
  const key = await finnhubKey();
  if (!key) return { configured: false, open, quotes: [] };

  const wanted: { symbol: string; label: string }[] = [
    ...INDEX_FUNDS.map((f) => ({ symbol: f.symbol, label: f.label })),
    ...extra.map((s) => normalizeSymbol(s)).filter((s): s is string => Boolean(s)).filter((s) => !INDEX_FUNDS.some((f) => f.symbol === s)).slice(0, 5).map((s) => ({ symbol: s, label: s })),
  ];
  return quotesFor(wanted, key, open);
}

/**
 * The homepage market strip. Finnhub's free plan has no index or commodity quotes, so those
 * are shown through a widely held fund that tracks them, labelled "… ETF" with its ticker
 * (the card shows the fund's share price, e.g. DIA ≈ $500, not the Dow's level). Bitcoin and
 * Ethereum are real spot prices from CoinGecko's free API (24/7); if CoinGecko can't be
 * reached they fall back to the IBIT / ETHA funds, labelled as funds.
 */
type PublicMarket = { symbol: string; label: string } | { crypto: string; symbol: string; label: string; fallback: { symbol: string; label: string } };

export const PUBLIC_MARKETS: PublicMarket[] = [
  { symbol: "DIA", label: "Dow Jones ETF" },
  { symbol: "QQQ", label: "Nasdaq-100 ETF" },
  { symbol: "SPY", label: "S&P 500 ETF" },
  { symbol: "IWM", label: "Russell 2000 ETF" },
  { symbol: "VTI", label: "Total US Market ETF" },
  { symbol: "EFA", label: "International ETF" },
  { symbol: "GLD", label: "Gold ETF" },
  { symbol: "SLV", label: "Silver ETF" },
  { crypto: "bitcoin", symbol: "BTC", label: "Bitcoin", fallback: { symbol: "IBIT", label: "Bitcoin ETF" } },
  { crypto: "ethereum", symbol: "ETH", label: "Ethereum", fallback: { symbol: "ETHA", label: "Ethereum ETF" } },
  { symbol: "USO", label: "Crude Oil ETF" },
  { symbol: "TLT", label: "Treasury Bond ETF" },
];

const CRYPTO_TTL_MS = 60_000;
let cryptoCache: { at: number; prices: Record<string, { usd?: number; usd_24h_change?: number; last_updated_at?: number }> } | null = null;

/** Spot prices from CoinGecko's free public API (no key). One request for all coins, cached 60 s. */
async function cryptoPrices(ids: string[]) {
  if (cryptoCache && Date.now() - cryptoCache.at < CRYPTO_TTL_MS) return cryptoCache.prices;
  const url = new URL("https://api.coingecko.com/api/v3/simple/price");
  url.searchParams.set("ids", ids.join(","));
  url.searchParams.set("vs_currencies", "usd");
  url.searchParams.set("include_24hr_change", "true");
  url.searchParams.set("include_last_updated_at", "true");
  try {
    const res = await fetch(url, { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(6000), cache: "no-store" });
    if (!res.ok) throw new Error(`CoinGecko ${res.status}`);
    cryptoCache = { at: Date.now(), prices: await res.json() };
  } catch {
    // Keep serving the last good prices (if any); the caller falls back to the funds otherwise.
    if (cryptoCache) cryptoCache = { ...cryptoCache, at: Date.now() - CRYPTO_TTL_MS + 15_000 };
  }
  return cryptoCache?.prices ?? {};
}

function spotQuote(m: Extract<PublicMarket, { crypto: string }>, p: { usd?: number; usd_24h_change?: number; last_updated_at?: number } | undefined): Quote | null {
  if (!p || typeof p.usd !== "number") return null;
  const pct = typeof p.usd_24h_change === "number" ? p.usd_24h_change : 0;
  const previous = p.usd / (1 + pct / 100);
  return {
    symbol: m.symbol,
    label: m.label,
    price: p.usd,
    change: p.usd - previous,
    changePercent: pct,
    previousClose: previous,
    high: 0,
    low: 0,
    open: 0,
    asOf: p.last_updated_at ? new Date(p.last_updated_at * 1000).toISOString() : null,
    kind: "spot",
  };
}

export async function getPublicMarkets(): Promise<MarketsResult> {
  const open = isUsMarketOpen();
  const key = await finnhubKey();
  if (!key) return { configured: false, open, quotes: [] };

  const cryptos = PUBLIC_MARKETS.filter((m): m is Extract<PublicMarket, { crypto: string }> => "crypto" in m);
  const prices = await cryptoPrices(cryptos.map((m) => m.crypto));
  const spot = new Map(cryptos.map((m) => [m.symbol, spotQuote(m, prices[m.crypto])]));

  // Funds from Finnhub; a coin CoinGecko didn't price is fetched as its fund instead.
  const funds = PUBLIC_MARKETS.flatMap((m) => ("crypto" in m ? (spot.get(m.symbol) ? [] : [m.fallback]) : [m]));
  const fundResult = await quotesFor(funds, key, open);
  const fundBySymbol = new Map(fundResult.quotes.map((q) => [q.symbol, { ...q, kind: "fund" as const }]));

  const quotes = PUBLIC_MARKETS.map((m) => ("crypto" in m ? spot.get(m.symbol) ?? fundBySymbol.get(m.fallback.symbol) : fundBySymbol.get(m.symbol))).filter(
    (q): q is Quote => Boolean(q),
  );
  return { configured: true, open, quotes, ...("error" in fundResult && fundResult.error ? { error: fundResult.error } : {}) };
}

async function quotesFor(wanted: { symbol: string; label: string }[], key: string, open: boolean): Promise<MarketsResult> {
  const ttl = open ? TTL_OPEN_MS : TTL_CLOSED_MS;
  let lastError: string | undefined;
  const quotes = await Promise.all(
    wanted.map(async ({ symbol, label }) => {
      const hit = cache.get(symbol);
      // The cache is shared by symbol across callers that label it differently.
      if (hit && Date.now() - hit.at < ttl) return { ...hit.quote, label };
      try {
        const q = await fetchQuote(symbol, key, label);
        cache.set(symbol, { at: Date.now(), quote: q });
        return q;
      } catch (e) {
        lastError = e instanceof Error ? e.message : "Quote failed.";
        return hit ? { ...hit.quote, label } : null;
      }
    }),
  );
  const ok = quotes.filter((q): q is Quote => Boolean(q));
  return { configured: true, open, quotes: ok, ...(ok.length < wanted.length && lastError ? { error: lastError } : {}) };
}
