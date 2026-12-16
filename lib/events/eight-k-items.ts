/**
 * 8-K item codes, as defined by the SEC's Form 8-K instructions.
 *
 * A company must file an 8-K within four business days of a material event,
 * and the item numbers say what kind of event it was. That makes them a free,
 * deterministic first pass at "what happened" before any AI reads the text.
 *
 * Importance is about how often an item type matters to the share price, not
 * whether this particular filing does. Direction (good or bad news) is left to
 * a later reading of the filing text: an item number alone cannot say whether
 * a new contract is large or a departing executive is replaced well.
 */

export type EventCategory =
  | "material_agreement"
  | "agreement_terminated"
  | "bankruptcy"
  | "cybersecurity_incident"
  | "acquisition_or_sale"
  | "earnings"
  | "new_debt"
  | "debt_acceleration"
  | "restructuring"
  | "impairment"
  | "delisting"
  | "share_issuance"
  | "shareholder_rights_change"
  | "auditor_change"
  | "restatement"
  | "change_in_control"
  | "executive_change"
  | "governance_change"
  | "shareholder_vote"
  | "investor_disclosure"
  | "other_event"
  | "other";

export type EventImportance = "high" | "medium" | "low";

export interface EightKItem {
  code: string;
  label: string;
  category: EventCategory;
  importance: EventImportance;
}

const ITEMS: readonly EightKItem[] = [
  { code: "1.01", label: "Entry into a material definitive agreement", category: "material_agreement", importance: "high" },
  { code: "1.02", label: "Termination of a material definitive agreement", category: "agreement_terminated", importance: "high" },
  { code: "1.03", label: "Bankruptcy or receivership", category: "bankruptcy", importance: "high" },
  { code: "1.04", label: "Mine safety violation", category: "other", importance: "low" },
  { code: "1.05", label: "Material cybersecurity incident", category: "cybersecurity_incident", importance: "high" },
  { code: "2.01", label: "Completion of acquisition or disposition of assets", category: "acquisition_or_sale", importance: "high" },
  { code: "2.02", label: "Results of operations and financial condition", category: "earnings", importance: "high" },
  { code: "2.03", label: "Creation of a direct financial obligation", category: "new_debt", importance: "medium" },
  { code: "2.04", label: "Triggering events that accelerate a financial obligation", category: "debt_acceleration", importance: "high" },
  { code: "2.05", label: "Costs associated with exit or disposal activities", category: "restructuring", importance: "high" },
  { code: "2.06", label: "Material impairments", category: "impairment", importance: "high" },
  { code: "3.01", label: "Notice of delisting or failure to satisfy a listing rule", category: "delisting", importance: "high" },
  { code: "3.02", label: "Unregistered sales of equity securities", category: "share_issuance", importance: "medium" },
  { code: "3.03", label: "Material modification to rights of security holders", category: "shareholder_rights_change", importance: "medium" },
  { code: "4.01", label: "Change in certifying accountant", category: "auditor_change", importance: "medium" },
  { code: "4.02", label: "Non-reliance on previously issued financial statements", category: "restatement", importance: "high" },
  { code: "5.01", label: "Change in control of registrant", category: "change_in_control", importance: "high" },
  { code: "5.02", label: "Departure or appointment of directors or officers", category: "executive_change", importance: "medium" },
  { code: "5.03", label: "Amendments to articles or bylaws", category: "governance_change", importance: "low" },
  { code: "5.04", label: "Temporary suspension of trading under employee benefit plans", category: "other", importance: "low" },
  { code: "5.05", label: "Amendments to the code of ethics", category: "governance_change", importance: "low" },
  { code: "5.06", label: "Change in shell company status", category: "other", importance: "medium" },
  { code: "5.07", label: "Submission of matters to a vote of security holders", category: "shareholder_vote", importance: "low" },
  { code: "5.08", label: "Shareholder director nominations", category: "governance_change", importance: "low" },
  { code: "7.01", label: "Regulation FD disclosure", category: "investor_disclosure", importance: "medium" },
  { code: "8.01", label: "Other events", category: "other_event", importance: "medium" },
  // 9.01 only lists attached exhibits; it never describes an event by itself.
  { code: "9.01", label: "Financial statements and exhibits", category: "other", importance: "low" },
];

const BY_CODE = new Map(ITEMS.map((item) => [item.code, item]));

const IMPORTANCE_RANK: Record<EventImportance, number> = {
  high: 2,
  medium: 1,
  low: 0,
};

/** Looks up an item code such as "1.01". Unknown codes return null. */
export function getEightKItem(code: string): EightKItem | null {
  return BY_CODE.get(code.trim()) ?? null;
}

export interface ClassifiedFiling {
  items: EightKItem[];
  categories: EventCategory[];
  importance: EventImportance;
}

/**
 * Combines a filing's items. Importance is the highest of its items, and
 * categories keep item order with duplicates and the exhibits-only "other"
 * dropped when anything more specific is present.
 */
export function classifyEightKItems(codes: readonly string[]): ClassifiedFiling {
  const items = codes
    .map(getEightKItem)
    .filter((item): item is EightKItem => item !== null);

  let importance: EventImportance = "low";

  for (const item of items) {
    if (IMPORTANCE_RANK[item.importance] > IMPORTANCE_RANK[importance]) {
      importance = item.importance;
    }
  }

  const categories = [...new Set(items.map((item) => item.category))];
  const specific = categories.filter((category) => category !== "other");

  return {
    items,
    categories: specific.length > 0 ? specific : categories,
    importance,
  };
}
