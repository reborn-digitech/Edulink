import { requireFeatureSwitchPage } from "@/lib/feature-page";

/** Mentoring (an expert mentoring a pupil): the app's 404 while the operator has the EXPERT_SESSIONS platform feature off (15 Oct 2026; src/lib/platform-features.ts). */
/* The platform switch alone opens these pages, as it opens the doors of reading and writing in a mentorship (18 Dec
   2026): a mentorship already paired is read and carried on whatever the plan. The list of mentorships (page.tsx)
   draws a pupil the plan card, or nothing, where signing up would be, and the card alone, or not found, for a person
   with none of their own who may not sign up. */
export default async function FeatureLayout({ children }: { children: React.ReactNode }) {
  await requireFeatureSwitchPage("EXPERT_SESSIONS");
  return children;
}
