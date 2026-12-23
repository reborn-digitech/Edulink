import { okSchema } from "@edulink/contracts";
import { consentToMentorship } from "@/lib/mentoring";
import { apiFailure, ok } from "@/lib/api-v1";
import { requireApiSession } from "@/lib/api-reads/shared";

/**
 * POST /api/v1/community/mentoring/{threadId}/consent — the web's `consent`:
 * a guardian of this child says yes, or an adult at a college says it for
 * themself (22 Dec 2026), and only then may anybody write. Whose yes it is is
 * checked by consentToMentorship (403 for anyone else, 404 for a mentorship
 * that is not theirs).
 */
export async function POST(_request: Request, { params }: { params: Promise<{ threadId: string }> }) {
  try {
    const ctx = await requireApiSession();
    const { threadId } = await params;
    await consentToMentorship(ctx, threadId);
    return ok(okSchema.parse({ ok: true }));
  } catch (error) {
    return apiFailure(error, "api/v1/community/mentoring/[threadId]/consent");
  }
}
