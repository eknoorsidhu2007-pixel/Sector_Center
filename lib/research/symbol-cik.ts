import { resolveCik } from "./entities";
import { createResearchStore, findStoredCompanyByTicker } from "./persist";

/**
 * Ticker to CIK for server routes: our stored identity first (no SEC request),
 * then the cached SEC directory. Null when the symbol has no SEC filer.
 */
export async function cikForSymbol(symbol: string): Promise<string | null> {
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

interface AliasRow {
  cik: string;
  ticker: string;
  is_current: boolean;
}

/**
 * Batch form of `cikForSymbol`: one database query for all symbols, then the
 * cached SEC directory for any it missed. Symbols with no SEC filer (ETFs,
 * foreign listings) are left out of the result.
 */
export async function ciksForSymbols(
  symbols: readonly string[]
): Promise<Map<string, string>> {
  const ciks = new Map<string, string>();

  if (symbols.length === 0) {
    return ciks;
  }

  try {
    const { data, error } = await createResearchStore()
      .from("ticker_aliases")
      .select("cik, ticker, is_current")
      .in("ticker", [...symbols])
      .returns<AliasRow[]>();

    if (error) {
      throw new Error(error.message);
    }

    // A reassigned ticker can have several rows; the current holder wins.
    for (const row of data ?? []) {
      if (row.is_current || !ciks.has(row.ticker)) {
        ciks.set(row.ticker, row.cik);
      }
    }
  } catch (error) {
    console.error("Stored ticker lookup failed:", error);
  }

  const missing = symbols.filter((symbol) => !ciks.has(symbol));

  // Started together so they share one directory build; settled separately so
  // one failed lookup never drops the other symbols.
  const results = await Promise.allSettled(missing.map((symbol) => resolveCik(symbol)));
  const failures: { symbol: string; reason: unknown }[] = [];

  results.forEach((result, index) => {
    if (result.status === "rejected") {
      failures.push({ symbol: missing[index], reason: result.reason });
    } else if (result.value) {
      ciks.set(missing[index], result.value.cik);
    }
  });

  if (failures.length > 0) {
    console.error(
      `SEC directory lookup failed for ${failures.map((failure) => failure.symbol).join(", ")}:`,
      failures[0].reason
    );
  }

  return ciks;
}
