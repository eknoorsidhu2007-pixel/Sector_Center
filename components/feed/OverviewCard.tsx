import type { FeedOverviewItem } from "@/lib/feed/types";
import { formatCompanyName, formatDateValue } from "@/lib/format";
import { OVERVIEW_DISCLAIMER, type OverviewPoint } from "@/lib/overview/types";

import { CompanyHeader } from "./FeedItemParts";

interface OverviewCardProps {
  item: FeedOverviewItem;
  titleId: string;
}

function PointList({ label, points }: { label: string; points: OverviewPoint[] }) {
  if (points.length === 0) {
    return null;
  }

  return (
    <div className="mt-3">
      <h3 className="text-xs font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400">
        {label}
      </h3>
      <ul className="mt-1 list-disc space-y-1 pl-5">
        {points.map((point, index) => (
          <li key={index}>{point.text}</li>
        ))}
      </ul>
    </div>
  );
}

/** A company's AI overview, always shown with its disclaimer and source filings. */
export default function OverviewCard({ item, titleId }: OverviewCardProps) {
  const { overview, sources } = item;

  return (
    <>
      <CompanyHeader ticker={item.ticker} companyName={item.companyName} at={item.at} />

      <h2
        id={titleId}
        className="mt-2 text-xs uppercase tracking-wide text-zinc-500 dark:text-zinc-400"
      >
        AI overview<span className="sr-only">: {formatCompanyName(item.companyName)}</span>
      </h2>
      <p className="mt-1 text-sm leading-relaxed text-zinc-800 dark:text-zinc-200">
        {overview.summary}
      </p>

      <details className="mt-2 text-sm text-zinc-700 dark:text-zinc-300">
        <summary className="cursor-pointer font-medium text-blue-600 dark:text-blue-400">
          Details and sources
        </summary>
        <PointList label="Recent developments" points={overview.recentDevelopments} />
        <PointList label="Ahead" points={overview.catalysts} />
        <PointList label="Risks" points={overview.risks} />

        {sources.length > 0 && (
          <div className="mt-3">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400">
              Filings cited
            </h3>
            <ul className="mt-1 space-y-1">
              {sources.map((source) => (
                <li key={source.id}>
                  <a
                    href={source.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-blue-600 hover:underline dark:text-blue-400"
                  >
                    {source.title}
                  </a>{" "}
                  <time
                    dateTime={source.occurredAt}
                    suppressHydrationWarning
                    className="text-xs text-zinc-500 dark:text-zinc-400"
                  >
                    {formatDateValue(source.occurredAt)}
                  </time>
                </li>
              ))}
            </ul>
          </div>
        )}
      </details>

      <p className="mt-2 text-xs text-zinc-500 dark:text-zinc-400">{OVERVIEW_DISCLAIMER}</p>
    </>
  );
}
