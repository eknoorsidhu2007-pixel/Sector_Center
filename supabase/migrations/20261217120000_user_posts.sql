-- User posts, the age gate in front of them, and the moderation that ships
-- with them: reports, blocks, a posting rate limit and auto-hide.
--
-- Like profiles and follows, these tables are written by signed-in users
-- through the anon key. Row-level security decides who sees which rows,
-- column grants decide which fields a user may write, and triggers enforce
-- the rules a client could otherwise skip (age gate, rate limit, cashtags,
-- report counts). The admin review queue uses the service-role key.
--
-- Helpers live in a `private` schema, which the Data API does not expose, so
-- they can be used by policies and triggers without becoming callable RPCs.

create schema if not exists private;
grant usage on schema private to anon, authenticated;

-- Age checks ----------------------------------------------------------------

-- One row per user who answered the birth-year question. An under-13 answer
-- keeps only the refusal, never the year, and cannot be retried.
create table if not exists age_checks (
  user_id uuid primary key references profiles (id) on delete cascade,
  birth_year smallint,
  passed boolean not null,
  checked_at timestamptz not null default now(),
  constraint age_checks_year_only_when_passed check (passed = (birth_year is not null))
);

alter table age_checks enable row level security;

drop policy if exists "Users can read their own age check" on age_checks;
create policy "Users can read their own age check"
  on age_checks for select
  to authenticated
  using ((select auth.uid()) = user_id);

-- Written only by set_handle() below.
revoke all on age_checks from anon;
revoke insert, update, delete on age_checks from authenticated;

-- Profiles ------------------------------------------------------------------

alter table profiles
  add column if not exists is_private boolean not null default false;

-- Handles now go through set_handle(), which runs the age gate first.
revoke update on profiles from anon, authenticated;
grant update (display_name, is_private) on profiles to authenticated;

-- Sets the caller's handle. The first call also records their birth year:
-- under 13 is refused for good, under 18 starts private. Only the year is
-- known, so age is counted as if this year's birthday has not happened yet.
-- Returns a status instead of raising, so the under-13 refusal is kept.
create or replace function public.set_handle(new_handle text, birth_year integer default null)
returns text
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  uid uuid := auth.uid();
  this_year integer := extract(year from (now() at time zone 'utc'))::integer;
  prior public.age_checks;
  checked boolean;
  min_age integer;
begin
  if uid is null then
    return 'signed_out';
  end if;

  select * into prior from public.age_checks where user_id = uid;
  checked := found;

  if checked and not prior.passed then
    return 'under_13';
  end if;

  if new_handle is null or new_handle !~ '^[a-z0-9_]{3,20}$' then
    return 'invalid_handle';
  end if;

  if not checked then
    if birth_year is null or birth_year < this_year - 120 or birth_year > this_year then
      return 'invalid_birth_year';
    end if;

    min_age := this_year - birth_year - 1;

    if min_age < 13 then
      insert into public.age_checks (user_id, passed) values (uid, false);
      return 'under_13';
    end if;

    insert into public.age_checks (user_id, birth_year, passed)
    values (uid, birth_year, true);

    update public.profiles set is_private = (min_age < 18) where id = uid;
  end if;

  update public.profiles set handle = new_handle where id = uid;

  return 'ok';
exception
  -- Rolls back this call's age check too, so the user simply retries.
  when unique_violation then
    return 'handle_taken';
end;
$fn$;

revoke execute on function public.set_handle(text, integer) from public, anon;
grant execute on function public.set_handle(text, integer) to authenticated;

-- Blocks --------------------------------------------------------------------

-- A block hides posts in both directions. Blocks are private to the blocker.
create table if not exists user_blocks (
  blocker_id uuid not null references profiles (id) on delete cascade,
  blocked_id uuid not null references profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  constraint user_blocks_not_self check (blocker_id <> blocked_id)
);

create index if not exists user_blocks_blocked_idx on user_blocks (blocked_id);

alter table user_blocks enable row level security;

drop policy if exists "Users can read their own blocks" on user_blocks;
create policy "Users can read their own blocks"
  on user_blocks for select
  to authenticated
  using ((select auth.uid()) = blocker_id);

drop policy if exists "Users can add their own blocks" on user_blocks;
create policy "Users can add their own blocks"
  on user_blocks for insert
  to authenticated
  with check ((select auth.uid()) = blocker_id);

drop policy if exists "Users can remove their own blocks" on user_blocks;
create policy "Users can remove their own blocks"
  on user_blocks for delete
  to authenticated
  using ((select auth.uid()) = blocker_id);

revoke all on user_blocks from anon;
revoke update on user_blocks from authenticated;

-- Posts ---------------------------------------------------------------------

-- `tickers` holds the post's cashtags, derived from the body by a trigger.
-- `status`: visible; hidden (auto-hidden by reports, awaiting review);
-- removed (an admin took it down). Only visible posts are public.
create table if not exists posts (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null references profiles (id) on delete cascade,
  body text not null,
  tickers text[] not null default '{}',
  status text not null default 'visible',
  created_at timestamptz not null default now(),
  edited_at timestamptz,
  constraint posts_body_length check (char_length(body) between 1 and 1000),
  constraint posts_body_not_blank check (body ~ '\S'),
  constraint posts_status_check check (status in ('visible', 'hidden', 'removed'))
);

create index if not exists posts_time_idx on posts (created_at desc, id desc);
create index if not exists posts_author_time_idx on posts (author_id, created_at desc, id desc);
create index if not exists posts_tickers_idx on posts using gin (tickers);

alter table posts enable row level security;

-- Cashtags such as $AAPL or $BRK.B, uppercased, first ten in order of
-- appearance. Keep in step with CASHTAG in lib/posts/text.ts.
create or replace function private.post_cashtags(body text)
returns text[]
language sql
immutable
set search_path = ''
as $fn$
  select coalesce(array_agg(ticker order by first_seen), '{}')
  from (
    select upper(match[1]) as ticker, min(position) as first_seen
    from regexp_matches(
      body,
      '(?<![A-Za-z0-9_$])\$([A-Za-z]{1,5}(?:[.-][A-Za-z]{1,2})?)(?![A-Za-z0-9])',
      'g'
    ) with ordinality as found (match, position)
    group by upper(match[1])
    order by first_seen
    limit 10
  ) as tags;
$fn$;

-- Whether the caller may see posts by `author`: the author is public and not
-- banned, and neither has blocked the other. Security definer so it can see
-- blocks in both directions; it returns only a yes or no.
create or replace function private.post_author_visible(author uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $fn$
  select exists (
    select 1 from public.profiles p
    where p.id = author and p.status <> 'banned' and not p.is_private
  )
  and not exists (
    select 1 from public.user_blocks b
    where (b.blocker_id = auth.uid() and b.blocked_id = author)
       or (b.blocker_id = author and b.blocked_id = auth.uid())
  );
$fn$;

revoke execute on function private.post_author_visible(uuid) from public;
grant execute on function private.post_author_visible(uuid) to anon, authenticated;

drop policy if exists "Public posts are readable by everyone" on posts;
create policy "Public posts are readable by everyone"
  on posts for select
  to anon, authenticated
  using (
    (select auth.uid()) = author_id
    or (status = 'visible' and private.post_author_visible(author_id))
  );

drop policy if exists "Users can create their own posts" on posts;
create policy "Users can create their own posts"
  on posts for insert
  to authenticated
  with check ((select auth.uid()) = author_id);

drop policy if exists "Users can edit their own posts" on posts;
create policy "Users can edit their own posts"
  on posts for update
  to authenticated
  using ((select auth.uid()) = author_id)
  with check ((select auth.uid()) = author_id);

drop policy if exists "Users can delete their own posts" on posts;
create policy "Users can delete their own posts"
  on posts for delete
  to authenticated
  using ((select auth.uid()) = author_id);

-- Users write the body only. Status, cashtags and timestamps are set by the
-- triggers below and the admin review function.
revoke insert, update, delete on posts from anon;
revoke insert, update on posts from authenticated;
grant insert (author_id, body) on posts to authenticated;
grant update (body) on posts to authenticated;

-- Every accepted post, kept for an hour, so deleting posts does not reset
-- the rate limit. No policies: only the trigger below touches it.
create table if not exists post_submissions (
  author_id uuid not null references profiles (id) on delete cascade,
  created_at timestamptz not null default now()
);

create index if not exists post_submissions_author_time_idx
  on post_submissions (author_id, created_at);

alter table post_submissions enable row level security;
revoke all on post_submissions from anon, authenticated;

-- Before a post is stored: the author must have passed the age gate, have a
-- handle and be in good standing, and have posted fewer than 10 times in the
-- past hour. Custom SQLSTATEs let the app tell these apart.
create or replace function private.before_post_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  recent integer;
begin
  if not exists (
    select 1
    from public.profiles p
    join public.age_checks a on a.user_id = p.id
    where p.id = new.author_id
      and p.handle is not null
      and p.status = 'active'
      and a.passed
  ) then
    raise exception 'Choose a handle before posting' using errcode = 'SC403';
  end if;

  -- Serializes one author's concurrent posts so they cannot race the count.
  perform pg_advisory_xact_lock(hashtextextended('post_submissions:' || new.author_id::text, 0));

  delete from public.post_submissions
  where author_id = new.author_id and created_at < now() - interval '1 hour';

  select count(*) into recent
  from public.post_submissions
  where author_id = new.author_id;

  if recent >= 10 then
    raise exception 'Post rate limit reached' using errcode = 'SC429';
  end if;

  insert into public.post_submissions (author_id) values (new.author_id);

  new.tickers := private.post_cashtags(new.body);
  return new;
end;
$fn$;

drop trigger if exists posts_before_insert on posts;
create trigger posts_before_insert
  before insert on posts
  for each row execute function private.before_post_insert();

create or replace function private.before_post_update()
returns trigger
language plpgsql
set search_path = ''
as $fn$
begin
  if new.body is distinct from old.body then
    new.tickers := private.post_cashtags(new.body);
    new.edited_at := now();
  end if;

  return new;
end;
$fn$;

drop trigger if exists posts_before_update on posts;
create trigger posts_before_update
  before update on posts
  for each row execute function private.before_post_update();

-- Reports -------------------------------------------------------------------

-- One report per user per post. `resolved_at` is set when an admin reviews
-- the post, so only reports made after a review count towards hiding it.
-- Counts are never stored on the post, so users cannot see how close a post
-- is to being hidden.
create table if not exists post_reports (
  post_id uuid not null references posts (id) on delete cascade,
  reporter_id uuid not null references profiles (id) on delete cascade,
  reason text not null,
  created_at timestamptz not null default now(),
  resolved_at timestamptz,
  primary key (post_id, reporter_id),
  constraint post_reports_reason_check check (reason in ('spam', 'scam', 'abuse', 'other'))
);

create index if not exists post_reports_open_idx
  on post_reports (created_at desc) where resolved_at is null;

alter table post_reports enable row level security;

drop policy if exists "Users can read their own reports" on post_reports;
create policy "Users can read their own reports"
  on post_reports for select
  to authenticated
  using ((select auth.uid()) = reporter_id);

-- Only posts the reporter can currently see, and never their own.
drop policy if exists "Users can report posts they can see" on post_reports;
create policy "Users can report posts they can see"
  on post_reports for insert
  to authenticated
  with check (
    (select auth.uid()) = reporter_id
    and exists (
      select 1 from public.posts p
      where p.id = post_reports.post_id
        and p.status = 'visible'
        and p.author_id <> (select auth.uid())
    )
  );

revoke all on post_reports from anon;
revoke insert, update, delete on post_reports from authenticated;
grant insert (post_id, reporter_id, reason) on post_reports to authenticated;

-- Hides a post once it has three open reports.
create or replace function private.after_post_report()
returns trigger
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  open_reports integer;
begin
  -- Serializes concurrent reports on one post; the count below then sees
  -- every report committed before the lock was granted.
  perform 1 from public.posts where id = new.post_id for update;

  select count(*) into open_reports
  from public.post_reports
  where post_id = new.post_id and resolved_at is null;

  if open_reports >= 3 then
    update public.posts set status = 'hidden' where id = new.post_id and status = 'visible';
  end if;

  return new;
end;
$fn$;

drop trigger if exists post_reports_after_insert on post_reports;
create trigger post_reports_after_insert
  after insert on post_reports
  for each row execute function private.after_post_report();

-- Admin review: "keep" restores the post, "remove" takes it down. Either way
-- its open reports are resolved. Service role only.
create or replace function public.review_post_reports(target_post uuid, decision text)
returns void
language plpgsql
set search_path = ''
as $fn$
begin
  if decision = 'keep' then
    update public.posts set status = 'visible' where id = target_post;
  elsif decision = 'remove' then
    update public.posts set status = 'removed' where id = target_post;
  else
    raise exception 'Unknown review decision: %', decision;
  end if;

  update public.post_reports
  set resolved_at = now()
  where post_id = target_post and resolved_at is null;
end;
$fn$;

revoke execute on function public.review_post_reports(uuid, text) from public, anon, authenticated;
grant execute on function public.review_post_reports(uuid, text) to service_role;
