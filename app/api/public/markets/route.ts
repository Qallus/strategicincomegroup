import { NextResponse } from "next/server";
import { getPublicMarkets } from "@/lib/markets/finnhub";

export const dynamic = "force-dynamic";

// Quotes for the homepage market strip. Finnhub is called at most once a minute per
// symbol (server cache in lib/markets/finnhub), and the CDN may hold the response for 60 s.
// The key never leaves the server; only prices are returned.
export async function GET() {
  try {
    const m = await getPublicMarkets();
    return NextResponse.json(
      { configured: m.configured, open: m.open, quotes: m.quotes },
      { headers: { "Cache-Control": "public, s-maxage=60, stale-while-revalidate=300" } },
    );
  } catch {
    return NextResponse.json({ configured: false, open: false, quotes: [] }, { headers: { "Cache-Control": "no-store" } });
  }
}
