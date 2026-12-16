/**
 * Server-only reads and writes for `company_overviews`.
 */

import type { SupabaseClient } from "@supabase/supabase-js";

import { createResearchStore } from "../research/persist";
import type { CompanyOverviewContent } from "./types";

export interface StoredOverview {
  cik: string;
  ticker: string | null;
  company_name: string;
  overview: CompanyOverviewContent;
  event_ids: string[];
  model: string;
  generated_at: string;
}

function failure(action: string, message: string): Error {
  if (message.includes("company_overviews") && message.includes("does not exist")) {
    return new Error(
      `${action}: ${message}. Apply supabase/migrations/20261216130000_ai_overview.sql first.`
    );
  }

  return new Error(`${action}: ${message}`);
}

export async function saveOverview(
  row: Omit<StoredOverview, "generated_at">,
  client: SupabaseClient = createResearchStore()
): Promise<void> {
  const { error } = await client
    .from("company_overviews")
    .upsert({ ...row, generated_at: new Date().toISOString() }, { onConflict: "cik" });

  if (error) {
    throw failure("Failed to save overview", error.message);
  }
}

export async function getOverview(
  cik: string,
  client: SupabaseClient = createResearchStore()
): Promise<StoredOverview | null> {
  const { data, error } = await client
    .from("company_overviews")
    .select("*")
    .eq("cik", cik)
    .maybeSingle();

  if (error) {
    throw failure("Failed to read overview", error.message);
  }

  return (data as StoredOverview | null) ?? null;
}
