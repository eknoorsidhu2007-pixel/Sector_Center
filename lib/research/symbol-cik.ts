import { resolveCik } from "./entities";
import { findStoredCompanyByTicker } from "./persist";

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
