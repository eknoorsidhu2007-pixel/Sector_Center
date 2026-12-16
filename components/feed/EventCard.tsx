import type { CompanyEvent } from "@/lib/events/types";
import { formatCompanyName, formatLargeNumber } from "@/lib/format";

import { CompanyHeader } from "./FeedItemParts";

interface EventCardProps {
  event: CompanyEvent;
  titleId: string;
}

/** One SEC 8-K filing, with the AI summary once the filing has been read. */
export default function EventCard({ event, titleId }: EventCardProps) {
  return (
    <>
      <CompanyHeader ticker={event.ticker} companyName={event.companyName} at={event.occurredAt} />

      <p className="mt-2 text-xs uppercase tracking-wide text-zinc-500 dark:text-zinc-400">
        SEC {event.form}
        {event.importance === "high" && " · High importance"}
      </p>
      <h2 id={titleId} className="mt-1 font-medium leading-snug">
        {event.title}
        <span className="sr-only">: {formatCompanyName(event.companyName)}</span>
      </h2>

      {event.summary && (
        <p className="mt-2 text-sm leading-relaxed text-zinc-700 dark:text-zinc-300">
          {event.summary}{" "}
          <span className="text-xs text-zinc-500 dark:text-zinc-400">(AI summary)</span>
        </p>
      )}

      {event.amountUsd !== null && (
        <p className="mt-1 text-sm text-zinc-700 dark:text-zinc-300">
          Amount in filing: {formatLargeNumber(event.amountUsd)}
        </p>
      )}

      <a
        href={event.url}
        target="_blank"
        rel="noopener noreferrer"
        className="mt-2 inline-block text-sm font-medium text-blue-600 hover:underline dark:text-blue-400"
      >
        Read the filing
      </a>
    </>
  );
}
