import { notFound } from "next/navigation";
import { featureHiddenHere, featurePageLock } from "@/lib/feature-page";
import { getSession } from "@/lib/session";
import { hasOnceSets } from "@/lib/practice-once";
import { PlanCard } from "@/components/plan-card";
import { OnceSetsCard } from "@/components/practice/once-sets";

/**
 * A pupil's practice: the app's 404 while the operator has the QUESTION_BANK platform feature off (15 Oct 2026;
 * src/lib/platform-features.ts); the plan card in place of every page here for a pupil without the Student plan —
 * and, since decision 0008 (7 Nov 2026), beside it the sets a teacher assigned, each of which opens ONCE without
 * the plan at /student/practice-once/{assignmentId} (outside this layout, so the card never covers it). Where practice
 * is hidden from the pupil at their school (decision 0012, decisions 3 and 8; point 22): the sets alone, with no card and
 * no price, and the app's 404 where none is assigned; the pages under this layout draw nothing then.
 */
export default async function FeatureLayout({ children }: { children: React.ReactNode }) {
  if (await featureHiddenHere("QUESTION_BANK")) {
    const ctx = await getSession();
    if (!ctx || !(await hasOnceSets(ctx))) notFound();
    return <OnceSetsCard hidden />;
  }
  const lock = await featurePageLock("QUESTION_BANK");
  if (!lock) return children;
  return (
    <div className="space-y-6">
      <PlanCard {...lock} />
      <OnceSetsCard />
    </div>
  );
}
