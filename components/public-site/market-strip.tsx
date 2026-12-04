"use client";

import { useEffect, useState } from "react";
import { ArrowDownRight, ArrowUpRight } from "lucide-react";
import { cn } from "@/lib/utils";
import type { Quote } from "@/lib/markets/finnhub";

type Payload = { configured: boolean; open: boolean; quotes: Quote[] };

const REFRESH_MS = 60_000;

const price = (n: number) =>
  n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/**
 * Homepage market strip: a slow, continuous slide of quote cards below the hero.
 * Pauses on hover/focus; under reduced motion it stops and becomes a scrollable row.
 * Renders nothing until quotes arrive, and nothing at all when no market key is set.
 */
export function MarketStrip() {
  const [data, setData] = useState<Payload | null>(null);

  useEffect(() => {
    let alive = true;
    const load = () =>
      fetch("/api/public/markets")
        .then((r) => (r.ok ? (r.json() as Promise<Payload>) : null))
        .then((d) => { if (alive && d) setData(d); })
        .catch(() => undefined);
    load();
    const id = setInterval(() => { if (document.visibilityState === "visible") load(); }, REFRESH_MS);
    return () => { alive = false; clearInterval(id); };
  }, []);

  if (!data?.configured || data.quotes.length === 0) {
    // Visitors never see an empty strip; in local development, say why it's missing.
    if (process.env.NODE_ENV !== "development" || !data) return null;
    return (
      <section aria-label="Market snapshot (not connected)" className="border-b bg-card">
        <p className="mx-auto w-full max-w-[1200px] px-4 py-5 text-sm text-muted-foreground sm:px-6 lg:px-8">
          <span className="font-semibold text-foreground">Market strip hidden:</span>{" "}
          {data.configured
            ? "Finnhub returned no quotes (check the key or rate limit)."
            : "no Finnhub key in this environment. Add it under Dashboard → Credentials → Data feeds, or set FINNHUB_API_KEY in .env.local."}{" "}
          <span className="italic">Only shown in development.</span>
        </p>
      </section>
    );
  }

  const asOf = data.quotes.map((q) => q.asOf).filter(Boolean).sort().at(-1);
  const asOfLabel = asOf
    ? new Date(asOf).toLocaleString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) + " ET"
    : null;

  return (
    <section aria-label="Market snapshot" className="border-b bg-card">
      <div className="mx-auto flex w-full max-w-[1200px] items-center justify-between gap-4 px-4 pt-5 sm:px-6 lg:px-8">
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-brand-gold">Markets</p>
        <p className="flex items-center gap-2 text-xs text-muted-foreground">
          <span className={cn("h-1.5 w-1.5 rounded-full", data.open ? "bg-emerald-500" : "bg-muted-foreground/50")} aria-hidden />
          {data.open ? "Markets open" : "Markets closed"}
          {asOfLabel ? <span className="hidden sm:inline">· as of {asOfLabel}</span> : null}
        </p>
      </div>

      <div className="sig-marquee group relative mt-4 overflow-hidden pb-5 [mask-image:linear-gradient(90deg,transparent,#000_6%,#000_94%,transparent)]">
        <ul className="sig-marquee-track flex w-max group-hover:[animation-play-state:paused] group-focus-within:[animation-play-state:paused]">
          {data.quotes.map((q) => <MarketCard key={q.symbol} q={q} />)}
          {/* Second copy makes the loop seamless; hidden from assistive tech. */}
          {data.quotes.map((q) => <MarketCard key={`${q.symbol}-dup`} q={q} duplicate />)}
        </ul>
      </div>

      <p className="mx-auto w-full max-w-[1200px] px-4 pb-4 text-[11px] leading-relaxed text-muted-foreground sm:px-6 lg:px-8">
        Cards marked ETF show the share price of an exchange-traded fund that tracks that market (ticker on each card), not the index or
        commodity&apos;s own level. Bitcoin and Ethereum are spot prices from CoinGecko with 24-hour change. Quotes may be delayed and are for
        information only, not a recommendation to buy or sell.
      </p>
    </section>
  );
}

export function MarketCard({ q, duplicate }: { q: Quote; duplicate?: boolean }) {
  const up = q.change >= 0;
  const Arrow = up ? ArrowUpRight : ArrowDownRight;
  return (
    <li
      aria-hidden={duplicate || undefined}
      className={cn("sig-marquee-item mr-3 w-[224px] shrink-0 rounded-xl border bg-background px-4 py-3 shadow-sm", duplicate && "sig-marquee-dup")}
    >
      <div className="flex items-baseline justify-between gap-2">
        <p className="truncate text-sm font-semibold text-foreground">{q.label}</p>
        <p className="shrink-0 text-[11px] font-medium tracking-wide text-muted-foreground" title={q.kind === "spot" ? "Spot price, 24-hour change" : "Exchange-traded fund ticker"}>
          {q.symbol}
          {q.kind === "spot" ? <span className="ml-1 font-normal">· 24h</span> : null}
        </p>
      </div>
      <div className="mt-1.5 flex items-end justify-between gap-2">
        <p className="font-serif text-xl tabular-nums text-foreground">${price(q.price)}</p>
        <p
          className={cn(
            "flex items-center gap-0.5 rounded-full px-1.5 py-0.5 text-xs font-semibold tabular-nums",
            up ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400" : "bg-red-500/10 text-red-700 dark:text-red-400",
          )}
        >
          <Arrow className="h-3.5 w-3.5" aria-hidden />
          <span className="sr-only">{up ? "up" : "down"}</span>
          {Math.abs(q.changePercent).toFixed(2)}%
        </p>
      </div>
    </li>
  );
}
