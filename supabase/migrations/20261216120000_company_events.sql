-- Company events: price-relevant happenings such as material contracts,
-- deals, lawsuits, executive changes and restatements.
--
-- Fed today by SEC 8-K filings only (public domain). Licensed sources can be
-- added later as new `source` values.
--
-- Keyed on source + source id so re-polling the same feed is idempotent.
-- Not foreign-keyed to companies: a filer can appear before the company seed
-- has been run, and the event should not be dropped because of that.
--
-- RLS is enabled with no anon policies, matching the research tables. The
-- app reads this table server-side with the service-role key.

create table if not exists company_events (
  id text primary key,
  source text not null,
  cik text not null,
  ticker text,
  company_name text not null,
  form text not null,
  categories text[] not null default '{}',
  item_codes text[] not null default '{}',
  importance text not null,
  title text not null,
  url text not null,
  occurred_at timestamptz not null,
  created_at timestamptz not null default now(),
  constraint company_events_cik_padded check (cik ~ '^[0-9]{10}$'),
  constraint company_events_importance_check
    check (importance in ('high', 'medium', 'low'))
);

create index if not exists company_events_cik_time_idx
  on company_events (cik, occurred_at desc);
create index if not exists company_events_ticker_time_idx
  on company_events (ticker, occurred_at desc);
create index if not exists company_events_time_idx
  on company_events (occurred_at desc);

alter table company_events enable row level security;
