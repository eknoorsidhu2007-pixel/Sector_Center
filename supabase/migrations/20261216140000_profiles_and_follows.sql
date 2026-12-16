-- User profiles and company follows: the base of the personal feed.
--
-- Unlike the research tables, these are read and written by signed-in users
-- through the anon key, so row-level security is what keeps one user's data
-- away from another's. Every policy below is checked against auth.uid().

-- Profiles ------------------------------------------------------------------

create table if not exists profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  -- Chosen later, before a user's first post. Null until then.
  handle text,
  display_name text,
  status text not null default 'active',
  created_at timestamptz not null default now(),
  constraint profiles_handle_format check (handle ~ '^[a-z0-9_]{3,20}$'),
  constraint profiles_display_name_length
    check (char_length(display_name) between 1 and 50),
  constraint profiles_status_check
    check (status in ('active', 'muted', 'banned'))
);

create unique index if not exists profiles_handle_key on profiles (handle);

alter table profiles enable row level security;

-- Handles and display names are public, so posts can show their author.
drop policy if exists "Profiles are readable by everyone" on profiles;
create policy "Profiles are readable by everyone"
  on profiles for select
  using (true);

drop policy if exists "Users can update their own profile" on profiles;
create policy "Users can update their own profile"
  on profiles for update
  to authenticated
  using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id);

-- Users may change their handle and display name, never their own status.
revoke update on profiles from anon, authenticated;
grant update (handle, display_name) on profiles to authenticated;

-- Every new sign-up gets a profile row. Security definer so it can write
-- past RLS; search_path pinned so it cannot be hijacked.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id) values (new.id)
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Users who signed up before this migration.
insert into profiles (id)
select id from auth.users
on conflict (id) do nothing;

-- Follows -------------------------------------------------------------------

-- `holding` records only that the user owns the stock. Share counts and cost
-- basis are deliberately not stored.
create table if not exists follows (
  user_id uuid not null references profiles (id) on delete cascade,
  ticker text not null,
  kind text not null default 'watching',
  created_at timestamptz not null default now(),
  primary key (user_id, ticker),
  constraint follows_ticker_format check (ticker ~ '^[A-Z][A-Z0-9.-]{0,9}$'),
  constraint follows_kind_check check (kind in ('watching', 'holding'))
);

create index if not exists follows_ticker_idx on follows (ticker);

alter table follows enable row level security;

-- Follows are private: a user sees and changes only their own.
drop policy if exists "Users can read their own follows" on follows;
create policy "Users can read their own follows"
  on follows for select
  to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "Users can add their own follows" on follows;
create policy "Users can add their own follows"
  on follows for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users can change their own follows" on follows;
create policy "Users can change their own follows"
  on follows for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users can remove their own follows" on follows;
create policy "Users can remove their own follows"
  on follows for delete
  to authenticated
  using ((select auth.uid()) = user_id);
