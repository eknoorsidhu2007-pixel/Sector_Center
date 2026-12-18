import Link from "next/link";

import { tokenizePost } from "@/lib/posts/text";

interface PostBodyProps {
  body: string;
  tickers: readonly string[];
}

/** A post's text with its links and cashtags made clickable. Never renders HTML from the body. */
export default function PostBody({ body, tickers }: PostBodyProps) {
  return tokenizePost(body, tickers).map((segment, index) => {
    if (segment.kind === "link") {
      return (
        <a
          key={index}
          href={segment.href}
          target="_blank"
          rel="nofollow ugc noopener noreferrer"
          className="break-all text-blue-600 hover:underline dark:text-blue-400"
        >
          {segment.text}
        </a>
      );
    }

    if (segment.kind === "cashtag") {
      return (
        <Link
          key={index}
          href={`/stocks/${encodeURIComponent(segment.ticker)}`}
          className="font-medium text-blue-600 hover:underline dark:text-blue-400"
        >
          {segment.text}
        </Link>
      );
    }

    return <span key={index}>{segment.text}</span>;
  });
}
