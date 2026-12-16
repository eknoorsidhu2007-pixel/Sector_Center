import type { Metadata } from "next";
import { redirect } from "next/navigation";

import SignInForm from "@/components/auth/SignInForm";
import { getSupabasePublicConfig } from "@/lib/supabase/config";
import { safeNextPath } from "@/lib/supabase/redirect";
import { createUserClient, getSignedInUser } from "@/lib/supabase/server";

export const metadata: Metadata = {
  title: "Sign in | Sector Center",
};

function firstValue(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export default async function SignInPage(props: PageProps<"/sign-in">) {
  const searchParams = await props.searchParams;
  const next = safeNextPath(firstValue(searchParams.next));
  const linkFailed = firstValue(searchParams.error) === "link";

  const supabase = await createUserClient();

  if (supabase && (await getSignedInUser(supabase))) {
    redirect(next);
  }

  return (
    <main className="mx-auto w-full max-w-sm px-4 py-16">
      <h1 className="text-2xl font-semibold tracking-tight">Sign in</h1>
      <p className="mt-2 text-sm text-zinc-500">
        Follow companies and build your feed. Reading stays free without an
        account.
      </p>

      {linkFailed && (
        <p role="alert" className="mt-4 text-sm text-red-600">
          That sign-in link didn&apos;t work or has expired. Request a new one.
        </p>
      )}

      {getSupabasePublicConfig() ? (
        <SignInForm next={next} />
      ) : (
        <p role="alert" className="mt-6 text-sm text-red-600">
          Sign-in isn&apos;t configured. Set NEXT_PUBLIC_SUPABASE_URL and
          NEXT_PUBLIC_SUPABASE_ANON_KEY.
        </p>
      )}

      <p className="mt-8 text-xs text-zinc-500">
        Sector Center provides information, not financial advice.
      </p>
    </main>
  );
}
