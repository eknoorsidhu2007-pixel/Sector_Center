import { NextResponse } from "next/server";

import { listEventsByIds } from "@/lib/events/store";
import { getOverview } from "@/lib/overview/store";
import {
  OVERVIEW_DISCLAIMER,
  type CompanyOverviewResponse,
  type OverviewSource,
} from "@/lib/overview/types";
import { cikForSymbol } from "@/lib/research/symbol-cik";
import type { ApiErrorResponse } from "@/lib/types";
import { normalizeSymbol } from "@/lib/validation";

/**
 * The stored AI overview for one company, with the filings it cites and the
 * disclaimer. Reads only from our database; generation happens in the poller,
 * so a page view never triggers an AI call.
 *
 *   /api/stocks/INTC/overview
 *
 * `overview` is null when none has been generated yet.
 */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ symbol: string }> }
): Promise<NextResponse<CompanyOverviewResponse | ApiErrorResponse>> {
  const { symbol: raw } = await params;
  const symbol = normalizeSymbol(raw);

  if (!symbol) {
    return NextResponse.json(
      { error: "A valid ticker symbol is required" },
      { status: 400 }
    );
  }

  try {
    const cik = await cikForSymbol(symbol);

    if (!cik) {
      return NextResponse.json(
        { error: "No SEC filer found for that symbol" },
        { status: 404 }
      );
    }

    const stored = await getOverview(cik);
    const citedIds = new Set(
      stored
        ? [
            ...stored.overview.recentDevelopments,
            ...stored.overview.catalysts,
            ...stored.overview.risks,
          ].flatMap((point) => point.eventIds)
        : []
    );
    const sources: OverviewSource[] = (await listEventsByIds([...citedIds])).map(
      (event) => ({
        id: event.id,
        title: event.title,
        url: event.url,
        occurredAt: event.occurred_at,
      })
    );

    return NextResponse.json(
      {
        symbol,
        companyName: stored?.company_name ?? null,
        overview: stored?.overview ?? null,
        generatedAt: stored?.generated_at ?? null,
        sources,
        disclaimer: OVERVIEW_DISCLAIMER,
      },
      {
        headers: {
          "Cache-Control": "public, s-maxage=60, stale-while-revalidate=300",
        },
      }
    );
  } catch (error) {
    console.error(`Overview lookup failed for ${symbol}:`, error);

    return NextResponse.json(
      { error: "The company overview is unavailable right now" },
      { status: 503 }
    );
  }
}
