"use server";

import { revalidatePath } from "next/cache";

import { getAdminUser, reviewReportedPost } from "@/lib/moderation/admin";
import { isReviewDecision } from "@/lib/moderation/review";
import { isUuid } from "@/lib/validation";

/**
 * Keep or remove a reported post. Server Functions are reachable by anyone
 * who can send a request, so this checks for an admin itself rather than
 * relying on the page that renders the form.
 */
export async function reviewPost(formData: FormData): Promise<void> {
  const admin = await getAdminUser();

  if (!admin) {
    throw new Error("Not authorized");
  }

  const postId = formData.get("postId");
  const decision = formData.get("decision");

  if (!isUuid(postId) || !isReviewDecision(decision)) {
    throw new Error("Invalid review");
  }

  await reviewReportedPost(postId, decision);
  console.info(`Admin ${admin.id} chose "${decision}" for post ${postId}`);

  revalidatePath("/admin/reports");
}
