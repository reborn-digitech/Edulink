import { okSchema } from "@edulink/contracts";
import { closeMentorship } from "@/lib/mentoring";
import { apiFailure, ok } from "@/lib/api-v1";
import { requireApiSession } from "@/lib/api-reads/shared";
import { AccessError } from "@/lib/tenancy";
import { consentApplies } from "@/lib/student-consent";

/**
 * POST /api/v1/community/mentoring/{threadId}/close — the web's `close`: the
 * school (the office, or a teacher of the pupil) or a guardian ends it, and an
 * adult at a college ends their own in the guardian's place (22 Dec 2026); the
 * expert cannot trap anyone and cannot end it either. Ending one already
 * ended is a no-op, so two people pressing it at once release one place.
 */
/** Who may close a mentorship (api-catalog/community.ts): the school's office, head or teacher, and the guardian; a student only as an adult at a college. */
const CLOSERS = ["ADMIN", "PRINCIPAL", "TEACHER", "PARENT"];

export async function POST(_request: Request, { params }: { params: Promise<{ threadId: string }> }) {
  try {
    const ctx = await requireApiSession();
    const { threadId } = await params;
    // Role before the id: a pupil under eighteen or at a school, an expert or an alumnus is refused 403 whatever the id (the catalog's access list), as the API sweep of 6 Oct 2026 asked.
    const ownWord = ctx.role === "STUDENT" && ctx.membershipId !== null && (await consentApplies(ctx.membershipId));
    if (!ownWord && !CLOSERS.includes(ctx.role ?? "")) throw new AccessError("access.onlyTheSchoolOrAGuardianCan");
    await closeMentorship(ctx, threadId);
    return ok(okSchema.parse({ ok: true }));
  } catch (error) {
    return apiFailure(error, "api/v1/community/mentoring/[threadId]/close");
  }
}
