/**
 * Runs every migration in an in-process Postgres (PGlite) and checks the
 * user-posts rules as real roles: row-level security, column grants, the
 * age gate, the rate limit, cashtags, blocks, reports and admin review.
 *
 * Only the slice of Supabase the migrations rely on is stubbed: the anon,
 * authenticated and service_role roles, auth.users, and auth.uid().
 */

import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { after, before, describe, it } from "node:test";

import { PGlite, type Transaction } from "@electric-sql/pglite";

const MIGRATIONS = path.resolve("supabase/migrations");
const THIS_YEAR = new Date().getUTCFullYear();

const SUPABASE_STUB = `
  create role anon nologin;
  create role authenticated nologin;
  create role service_role nologin bypassrls;

  create schema auth;
  create table auth.users (id uuid primary key default gen_random_uuid());
  create function auth.uid() returns uuid language sql stable as $$
    select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
  $$;

  grant usage on schema auth, public to anon, authenticated, service_role;
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
  alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
  alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
`;

let db: PGlite;

/** A signed-in user id, "anon" for a signed-out visitor, or "service_role". */
type Actor = string;

async function asActor<T>(actor: Actor, work: (tx: Transaction) => Promise<T>): Promise<T> {
  const role = actor === "anon" || actor === "service_role" ? actor : "authenticated";
  const sub = role === "authenticated" ? actor : "";

  return db.transaction(async (tx) => {
    await tx.query(
      "select set_config('role', $1, true), set_config('request.jwt.claim.sub', $2, true)",
      [role, sub]
    );
    return work(tx);
  });
}

async function rows<T>(actor: Actor, sql: string, params: unknown[] = []): Promise<T[]> {
  return asActor(actor, async (tx) => (await tx.query<T>(sql, params)).rows);
}

/** The error a statement fails with, or null if it succeeds. */
async function failure(actor: Actor, sql: string, params: unknown[] = []) {
  try {
    await rows(actor, sql, params);
    return null;
  } catch (error) {
    return error as { code?: string; message: string };
  }
}

async function setHandle(user: string, handle: string, birthYear: number | null): Promise<string> {
  const [row] = await rows<{ status: string }>(user, "select public.set_handle($1, $2) as status", [
    handle,
    birthYear,
  ]);
  return row.status;
}

let handleCounter = 0;

/** A new signed-up user; with `handle` set, an adult who passed the age gate. */
async function newUser(options: { handle?: boolean } = { handle: true }): Promise<string> {
  const {
    rows: [{ id }],
  } = await db.query<{ id: string }>("insert into auth.users default values returning id");

  if (options.handle !== false) {
    handleCounter += 1;
    assert.equal(await setHandle(id, `user_${handleCounter}`, THIS_YEAR - 30), "ok");
  }

  return id;
}

async function post(author: string, body: string): Promise<string> {
  const [row] = await rows<{ id: string }>(
    author,
    "insert into posts (author_id, body) values ($1, $2) returning id",
    [author, body]
  );
  return row.id;
}

async function visiblePostIds(actor: Actor, ids: string[]): Promise<string[]> {
  const found = await rows<{ id: string }>(actor, "select id from posts where id = any($1::uuid[])", [
    ids,
  ]);
  return found.map((row) => row.id).sort();
}

before(async () => {
  db = new PGlite();
  await db.exec(SUPABASE_STUB);

  for (const file of readdirSync(MIGRATIONS).filter((name) => name.endsWith(".sql")).sort()) {
    await db.exec(readFileSync(path.join(MIGRATIONS, file), "utf8"));
  }
});

after(async () => {
  await db?.close();
});

describe("age gate", () => {
  it("refuses under-13s for good and keeps no birth year for them", async () => {
    const user = await newUser({ handle: false });

    assert.equal(await setHandle(user, "too_young", THIS_YEAR - 13), "under_13");
    assert.equal(await setHandle(user, "too_young", THIS_YEAR - 40), "under_13");

    const [check] = await rows<{ birth_year: number | null; passed: boolean }>(
      user,
      "select birth_year, passed from age_checks"
    );
    assert.deepEqual(check, { birth_year: null, passed: false });

    const [profile] = await rows<{ handle: string | null }>(
      user,
      "select handle from profiles where id = $1",
      [user]
    );
    assert.equal(profile.handle, null);
  });

  it("counts age as if this year's birthday has not happened yet", async () => {
    const thirteen = await newUser({ handle: false });
    const seventeen = await newUser({ handle: false });
    const adult = await newUser({ handle: false });

    assert.equal(await setHandle(thirteen, "just_thirteen", THIS_YEAR - 14), "ok");
    assert.equal(await setHandle(seventeen, "seventeen", THIS_YEAR - 18), "ok");
    assert.equal(await setHandle(adult, "grown_up", THIS_YEAR - 19), "ok");

    const privacy = await rows<{ handle: string; is_private: boolean }>(
      "anon",
      "select handle, is_private from profiles where id = any($1::uuid[]) order by handle",
      [[thirteen, seventeen, adult]]
    );
    assert.deepEqual(privacy, [
      { handle: "grown_up", is_private: false },
      { handle: "just_thirteen", is_private: true },
      { handle: "seventeen", is_private: true },
    ]);
  });

  it("validates input and rolls the age check back when the handle is taken", async () => {
    const user = await newUser({ handle: false });

    assert.equal(await setHandle(user, "Bad Handle", THIS_YEAR - 30), "invalid_handle");
    assert.equal(await setHandle(user, "fine_name", null), "invalid_birth_year");
    assert.equal(await setHandle(user, "fine_name", THIS_YEAR + 1), "invalid_birth_year");
    assert.equal(await setHandle(user, "grown_up", THIS_YEAR - 30), "handle_taken");
    assert.deepEqual(await rows(user, "select * from age_checks"), []);

    assert.equal(await setHandle(user, "fine_name", THIS_YEAR - 30), "ok");
    assert.equal(await setHandle(user, "renamed", null), "ok", "birth year is asked once");
  });

  it("keeps handles and age checks out of direct writes", async () => {
    const user = await newUser();

    assert.equal(
      (await failure(user, "update profiles set handle = 'sneaky' where id = $1", [user]))?.code,
      "42501"
    );
    assert.equal(
      (await failure(user, "insert into age_checks (user_id, birth_year, passed) values ($1, 1990, true)", [user]))
        ?.code,
      "42501"
    );
    assert.equal((await failure("anon", "select public.set_handle('anon_user', 1990)"))?.code, "42501");

    await rows(user, "update profiles set is_private = true where id = $1", [user]);
    const [profile] = await rows<{ is_private: boolean }>("anon", "select is_private from profiles where id = $1", [
      user,
    ]);
    assert.equal(profile.is_private, true);
  });

  it("does not expose birth years to other users", async () => {
    const user = await newUser();
    const other = await newUser();

    assert.deepEqual(await rows(other, "select * from age_checks where user_id = $1", [user]), []);
    assert.equal((await failure("anon", "select * from age_checks"))?.code, "42501");
  });
});

describe("posts", () => {
  it("requires a handle that passed the age gate", async () => {
    const user = await newUser({ handle: false });

    assert.equal((await failure(user, "insert into posts (author_id, body) values ($1, 'hi')", [user]))?.code, "SC403");
  });

  it("derives cashtags from the body, ignoring prices and mid-word dollars", async () => {
    const user = await newUser();
    const id = await post(user, "Long $aapl and $BRK.B, not $5 or x$MSFT. $AAPL again; $TSLA's day");

    const [row] = await rows<{ tickers: string[] }>(user, "select tickers from posts where id = $1", [id]);
    assert.deepEqual(row.tickers, ["AAPL", "BRK.B", "TSLA"]);
  });

  it("lets users write only the body", async () => {
    const user = await newUser();

    for (const sql of [
      "insert into posts (author_id, body, tickers) values ($1, 'x', '{NVDA}')",
      "insert into posts (author_id, body, status) values ($1, 'x', 'visible')",
      "insert into posts (author_id, body, created_at) values ($1, 'x', now() - interval '2 hours')",
    ]) {
      assert.equal((await failure(user, sql, [user]))?.code, "42501", sql);
    }

    const id = await post(user, "original");
    assert.equal((await failure(user, "update posts set status = 'visible' where id = $1", [id]))?.code, "42501");
  });

  it("enforces the 1,000 character limit in characters, not bytes", async () => {
    const user = await newUser();

    await post(user, "📈".repeat(1000));
    assert.equal((await failure(user, "insert into posts (author_id, body) values ($1, $2)", [user, "a".repeat(1001)]))?.code, "23514");
    assert.equal((await failure(user, "insert into posts (author_id, body) values ($1, '   ')", [user]))?.code, "23514");
  });

  it("lets only the author create, edit and delete their posts", async () => {
    const author = await newUser();
    const other = await newUser();
    const id = await post(author, "mine about $AMD");

    assert.equal((await failure(other, "insert into posts (author_id, body) values ($1, 'forged')", [author]))?.code, "42501");

    await rows(other, "update posts set body = 'hijacked' where id = $1", [id]);
    await rows(other, "delete from posts where id = $1", [id]);
    const [unchanged] = await rows<{ body: string }>(author, "select body from posts where id = $1", [id]);
    assert.equal(unchanged.body, "mine about $AMD");

    await rows(author, "update posts set body = 'now about $NVDA' where id = $1", [id]);
    const [edited] = await rows<{ tickers: string[]; edited_at: string | null }>(
      author,
      "select tickers, edited_at from posts where id = $1",
      [id]
    );
    assert.deepEqual(edited.tickers, ["NVDA"]);
    assert.ok(edited.edited_at);

    await rows(author, "delete from posts where id = $1", [id]);
    assert.deepEqual(await visiblePostIds(author, [id]), []);
  });

  it("shows public posts to everyone and private profiles' posts only to the author", async () => {
    const publicAuthor = await newUser();
    const minor = await newUser({ handle: false });
    assert.equal(await setHandle(minor, "private_teen", THIS_YEAR - 15), "ok");

    const publicPost = await post(publicAuthor, "public");
    const privatePost = await post(minor, "private by default");
    const both = [publicPost, privatePost].sort();

    assert.deepEqual(await visiblePostIds("anon", both), [publicPost]);
    assert.deepEqual(await visiblePostIds(publicAuthor, both), [publicPost]);
    assert.deepEqual(await visiblePostIds(minor, both), both);
  });

  it("hides posts by banned authors", async () => {
    const author = await newUser();
    const id = await post(author, "soon banned");

    await db.query("update profiles set status = 'banned' where id = $1", [author]);

    assert.deepEqual(await visiblePostIds("anon", [id]), []);
    assert.equal((await failure(author, "insert into posts (author_id, body) values ($1, 'again')", [author]))?.code, "SC403");
  });
});

describe("rate limit", () => {
  it("allows 10 posts an hour, and deleting posts does not reset it", async () => {
    const user = await newUser();
    const ids: string[] = [];

    for (let i = 0; i < 10; i += 1) {
      ids.push(await post(user, `post ${i}`));
    }

    assert.equal((await failure(user, "insert into posts (author_id, body) values ($1, 'eleventh')", [user]))?.code, "SC429");

    await rows(user, "delete from posts where id = any($1::uuid[])", [ids]);
    assert.equal((await failure(user, "insert into posts (author_id, body) values ($1, 'after delete')", [user]))?.code, "SC429");

    await db.query(
      "update post_submissions set created_at = now() - interval '61 minutes' where author_id = $1",
      [user]
    );
    await post(user, "an hour later");
  });

  it("keeps the submission log away from users", async () => {
    const user = await newUser();

    assert.equal((await failure(user, "select * from post_submissions"))?.code, "42501");
    assert.equal((await failure(user, "delete from post_submissions"))?.code, "42501");
  });
});

describe("blocks", () => {
  it("hides posts in both directions and keeps the block private", async () => {
    const blocker = await newUser();
    const blocked = await newUser();
    const bystander = await newUser();
    const blockerPost = await post(blocker, "from blocker");
    const blockedPost = await post(blocked, "from blocked");
    const both = [blockerPost, blockedPost].sort();

    await rows(blocker, "insert into user_blocks (blocker_id, blocked_id) values ($1, $2)", [blocker, blocked]);

    assert.deepEqual(await visiblePostIds(blocker, both), [blockerPost]);
    assert.deepEqual(await visiblePostIds(blocked, both), [blockedPost]);
    assert.deepEqual(await visiblePostIds(bystander, both), both);
    assert.deepEqual(await rows(blocked, "select * from user_blocks"), []);

    await rows(blocker, "delete from user_blocks where blocked_id = $1", [blocked]);
    assert.deepEqual(await visiblePostIds(blocker, both), both);
  });

  it("cannot be created on someone else's behalf or against yourself", async () => {
    const user = await newUser();
    const other = await newUser();

    assert.equal(
      (await failure(user, "insert into user_blocks (blocker_id, blocked_id) values ($1, $2)", [other, user]))?.code,
      "42501"
    );
    assert.equal(
      (await failure(user, "insert into user_blocks (blocker_id, blocked_id) values ($1, $1)", [user]))?.code,
      "23514"
    );
  });
});

describe("reports and review", () => {
  async function report(reporter: string, postId: string, reason = "spam") {
    await rows(reporter, "insert into post_reports (post_id, reporter_id, reason) values ($1, $2, $3)", [
      postId,
      reporter,
      reason,
    ]);
  }

  async function status(postId: string): Promise<string> {
    const {
      rows: [row],
    } = await db.query<{ status: string }>("select status from posts where id = $1", [postId]);
    return row.status;
  }

  it("auto-hides a post after three reports, from the public but not its author", async () => {
    const author = await newUser();
    const id = await post(author, "questionable");

    await report(await newUser(), id);
    await report(await newUser(), id, "scam");
    assert.equal(await status(id), "visible");

    await report(await newUser(), id, "abuse");
    assert.equal(await status(id), "hidden");

    assert.deepEqual(await visiblePostIds("anon", [id]), []);
    assert.deepEqual(await visiblePostIds(author, [id]), [id]);

    const late = await failure(
      await newUser(),
      "insert into post_reports (post_id, reporter_id, reason) values ($1, auth.uid(), 'spam')",
      [id]
    );
    assert.equal(late?.code, "42501", "hidden posts cannot be reported further");
  });

  it("rejects self-reports, duplicates, unknown reasons and reading others' reports", async () => {
    const author = await newUser();
    const reporter = await newUser();
    const id = await post(author, "fine post");

    assert.equal(
      (await failure(author, "insert into post_reports (post_id, reporter_id, reason) values ($1, $2, 'spam')", [id, author]))
        ?.code,
      "42501"
    );

    await report(reporter, id);
    assert.equal(
      (await failure(reporter, "insert into post_reports (post_id, reporter_id, reason) values ($1, $2, 'spam')", [id, reporter]))
        ?.code,
      "23505"
    );
    assert.equal(
      (await failure(await newUser(), "insert into post_reports (post_id, reporter_id, reason) values ($1, auth.uid(), 'meh')", [id]))
        ?.code,
      "23514"
    );

    assert.deepEqual(await rows(author, "select * from post_reports where post_id = $1", [id]), []);
    assert.equal((await rows(reporter, "select * from post_reports where post_id = $1", [id])).length, 1);
  });

  it("lets only the service role review: keep restores, remove takes down", async () => {
    const author = await newUser();
    const kept = await post(author, "keep me");
    const removed = await post(author, "remove me");

    for (const id of [kept, removed]) {
      for (let i = 0; i < 3; i += 1) {
        await report(await newUser(), id);
      }
    }

    assert.equal(
      (await failure(author, "select public.review_post_reports($1, 'keep')", [kept]))?.code,
      "42501"
    );

    await rows("service_role", "select public.review_post_reports($1, 'keep')", [kept]);
    await rows("service_role", "select public.review_post_reports($1, 'remove')", [removed]);

    assert.equal(await status(kept), "visible");
    assert.equal(await status(removed), "removed");
    assert.deepEqual(await visiblePostIds("anon", [kept, removed]), [kept]);

    const open = await db.query("select 1 from post_reports where post_id = any($1::uuid[]) and resolved_at is null", [
      [kept, removed],
    ]);
    assert.equal(open.rows.length, 0);
  });

  it("needs three new reports to hide a post an admin kept", async () => {
    const author = await newUser();
    const id = await post(author, "kept once");
    const firstReporters = [await newUser(), await newUser(), await newUser()];

    for (const reporter of firstReporters) {
      await report(reporter, id);
    }
    await rows("service_role", "select public.review_post_reports($1, 'keep')", [id]);

    assert.equal(
      (await failure(firstReporters[0], "insert into post_reports (post_id, reporter_id, reason) values ($1, auth.uid(), 'spam')", [id]))
        ?.code,
      "23505",
      "the same users cannot report it again"
    );

    await report(await newUser(), id);
    await report(await newUser(), id);
    assert.equal(await status(id), "visible");

    await report(await newUser(), id);
    assert.equal(await status(id), "hidden");
  });

  it("does not expose report counts on posts", async () => {
    const columns = await db.query<{ column_name: string }>(
      "select column_name from information_schema.columns where table_name = 'posts'"
    );

    assert.ok(!columns.rows.some((row) => row.column_name.includes("report")));
  });
});
