import { requireFeatureSwitchPage } from "@/lib/feature-page";
import { SESSION_FEATURES } from "@/lib/nav";

/**
 * Sessions for a pupil and their family (expert workshops and one-to-ones, a teacher's guidance): the app's 404
 * while the operator has both the EXPERT_SESSIONS and the TEACHER_SESSIONS platform features off; while one is on,
 * the page shows what is on and hides what is off (15 Oct 2026; src/lib/platform-features.ts). The platform switch
 * alone opens these pages, as it opens their doors, so a seat already held is the family's whatever the plan
 * (decision 0008's amendment of 16 December 2026; decision 0012, point 22); where no seat is listed and the person
 * may book neither kind, the page itself draws the plan card, or is not found.
 */
export default async function FeatureLayout({ children }: { children: React.ReactNode }) {
  await requireFeatureSwitchPage(SESSION_FEATURES);
  return children;
}
