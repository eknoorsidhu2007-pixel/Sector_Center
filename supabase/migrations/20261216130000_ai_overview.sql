-- AI analysis of company events, and the per-company AI overview built from
-- them. Inputs are SEC filings only (public domain), so storing and showing
-- the AI output carries no licensing restriction.
--
-- RLS is enabled with no anon policies, matching the other tables. The app
-- reads these server-side with the service-role key.

alter table company_events
  add column if not exists summary text,
  add column if not exists direction text,
  add column if not exists amount_usd numeric,
  add column if not exists counterparties text[] not null default '{}',
  add column if not exists analysis_model text,
  add column if not exists analyzed_at timestamptz;

alter table company_events
  drop constraint if exists company_events_direction_check;
alter table company_events
  add constraint company_events_direction_check
    check (direction is null or direction in ('positive', 'negative', 'mixed', 'neutral', 'unclear'));

create index if not exists company_events_unanalyzed_idx
  on company_events (occurred_at desc) where analyzed_at is null;

create table if not exists company_overviews (
  cik text primary key,
  ticker text,
  company_name text not null,
  overview jsonb not null,
  event_ids text[] not null default '{}',
  model text not null,
  generated_at timestamptz not null default now(),
  constraint company_overviews_cik_padded check (cik ~ '^[0-9]{10}$')
);

alter table company_overviews enable row level security;
