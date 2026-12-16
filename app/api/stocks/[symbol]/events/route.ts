import { NextResponse } from "next/server";

import type { CompanyEventsResponse, EventImportance } from "@/lib/events";
import { listCompanyEvents } from "@/lib/events/store";
import { resolveCik } from "@/lib/research/entities";
import { findStoredCompanyByTicker } from "@/lib/research/persist";
import type { ApiErrorResponse } from "@/lib/types";
import { normalizeSymbol } from "@/lib/validation";

const IMPORTANCE_VALUES = new Set<EventImportance>(["high", "medium", "low"]);
const DEFAULT_LIMIT = 25;
const MAX_LIMIT = 100;

/** Stored identity first (no SEC request), then the cached SEC directory. */
async function cikForSymbol(symbol: string): Promise<string | null> {
  try {
    const stored = await findStoredCompanyByTicker(symbol);

    if (stored) {
      return stored.cik;
    }
  } catch (error) {
    console.error(`Stored company lookup failed for ${symbol}:`, error);
  }

  return (await resolveCik(symbol))?.cik ?? null;
}

/**
 * Recent price-relevant events (SEC 8-K filings today) for one company,
 * newest first. Reads only from our own database; the poller does the SEC
 * fetching on its own schedule.
 *
 *   /api/stocks/INTC/events?importance=high&limit=10
 */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ symbol: string }> }
): Promise<NextResponse<CompanyEventsResponse | ApiErrorResponse>> {
  const { symbol: raw } = await params;
  const symbol = normalizeSymbol(raw);

  if (!symbol) {
    return NextResponse.json(
      { error: "A valid ticker symbol is required" },
      { status: 400 }
    );
  }

  const { searchParams } = new URL(request.url);
  const importanceParam = searchParams.get("importance")?.toLowerCase() ?? "low";
  const limitParam = Number.parseInt(searchParams.get("limit") ?? "", 10);

  if (!IMPORTANCE_VALUES.has(importanceParam as EventImportance)) {
    return NextResponse.json(
      { error: "importance must be high, medium or low" },
      { status: 400 }
    );
  }

  const limit = Number.isFinite(limitParam)
    ? Math.min(Math.max(limitParam, 1), MAX_LIMIT)
    : DEFAULT_LIMIT;

  try {
    const cik = await cikForSymbol(symbol);

    if (!cik) {
      return NextResponse.json(
        { error: "No SEC filer found for that symbol" },
        { status: 404 }
      );
    }

    const events = await listCompanyEvents(cik, {
      limit,
      minImportance: importanceParam as EventImportance,
    });

    return NextResponse.json(
      { symbol, events },
      {
        headers: {
          "Cache-Control": "public, s-maxage=60, stale-while-revalidate=300",
        },
      }
    );
  } catch (error) {
    console.error(`Event lookup failed for ${symbol}:`, error);

    return NextResponse.json(
      { error: "Company events are unavailable right now" },
      { status: 503 }
    );
  }
}
