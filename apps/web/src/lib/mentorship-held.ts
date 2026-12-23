import "server-only";
import type { FeatureCode } from "@edulink/contracts";
import { db } from "./db";
import { featureOn } from "./platform-features";
import type { ActiveContext } from "./session";

/**
 * WHAT A PUPIL KEEPS OF MENTORING FOR A MENTORSHIP OF THEIR OWN (18 Dec 2026). The doors of reading and writing in a
 * mentorship, and the layout of its pages, ask the platform's switch alone; the Mentoring page answers a person with
 * none of their own as the plan does. Where signing up with an expert is hidden from a pupil at their school (decision
 * 0012, decision 3), the page draws them their own alone, and its menu entry, its search hit and the phone's More
 * entry are kept while a mentorship the school has paired for them has not ended; nothing else of the feature comes
 * back with them. The page still lists an ask of theirs, and a mentorship that has ended.
 */

/**
 * Whether this pupil has a mentorship the school has paired for them that has not ended: paired and waiting for a
 * guardian's yes (an adult college student's own), or under way. These are the two statuses in which a mentorship holds one of its mentor's places
 * (HOLDS_A_PLACE in mentoring.ts, whose comment names this function): a change to one meets the other.
 */
export async function holdsMentorship(session: ActiveContext): Promise<boolean> {
  if (session.role !== "STUDENT" || !session.membershipId) return false;
  return (await db.mentorThread.count({ where: { studentMembershipId: session.membershipId, status: { in: ["PENDING_CONSENT", "ACTIVE"] } } })) > 0;
}

/**
 * The menu's entries a pupil keeps where the feature is hidden from them: Mentoring alone, while a mentorship the
 * school has paired for them has not ended. `shown` is the features their menu is shown (practice-once.ts
 * menuFeaturesFor); a feature the operator has off keeps nothing.
 */
export async function mentoringKept(session: ActiveContext, shown: readonly FeatureCode[]): Promise<string[]> {
  if (session.role !== "STUDENT" || shown.includes("EXPERT_SESSIONS") || !(await featureOn("EXPERT_SESSIONS"))) return [];
  return (await holdsMentorship(session)) ? ["/mentoring"] : [];
}
