import { gigFamilySessionsSchema } from "@edulink/contracts";
import { familySessions } from "@/lib/gig-sessions";
import { assertAnyFeatureOn } from "@/lib/platform-features";
import { SESSION_FEATURES } from "@/lib/nav";
import { apiFailure, ok } from "@/lib/api-v1";
import { requireGigRole } from "../guard";

/**
 * GET /api/v1/gigs/sessions — for a pupil, or each of a guardian's children: the free allowance, their seats, and
 * what is open to book. The door asks the platform switch alone (planFree), so a seat already held is listed
 * whatever the plan (decision 0008's amendment of 16 December 2026; decision 0012, point 22); where no seat is
 * listed, a person who may book neither kind is answered as booking answers them: the plan they lack, or not found
 * where the feature is hidden at their school.
 */
export async function GET() {
  try {
    const ctx = await requireGigRole("STUDENT", "PARENT");
    const read = await familySessions(ctx);
    if (read.children.every((c) => c.bookings.length === 0)) await assertAnyFeatureOn(SESSION_FEATURES, ctx);
    return ok(gigFamilySessionsSchema.parse(read));
  } catch (error) {
    return apiFailure(error, "api/v1/gigs/sessions");
  }
}
