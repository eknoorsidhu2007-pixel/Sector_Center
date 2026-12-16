import Link from "next/link";

import { formatAbsoluteTime, formatCompanyName, formatRelativeTime } from "@/lib/format";

interface CompanyHeaderProps {
  ticker: string | null;
  companyName: string;
  at: string;
}

/** Company link and age, shared by every feed card. */
export function CompanyHeader({ ticker, companyName, at }: CompanyHeaderProps) {
  const name = formatCompanyName(companyName);

  return (
    <div className="flex items-baseline justify-between gap-3 text-sm">
      {ticker ? (
        <Link href={`/stocks/${encodeURIComponent(ticker)}`} className="min-w-0 truncate">
          <span className="font-mono font-semibold">{ticker}</span>
          <span className="text-zinc-500 dark:text-zinc-400"> · {name}</span>
        </Link>
      ) : (
        <span className="min-w-0 truncate font-medium">{name}</span>
      )}

      {/* Relative and local times differ between server and browser render. */}
      <time
        dateTime={at}
        title={formatAbsoluteTime(at)}
        suppressHydrationWarning
        className="shrink-0 text-xs text-zinc-500 dark:text-zinc-400"
      >
        {formatRelativeTime(at)}
      </time>
    </div>
  );
}
