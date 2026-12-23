import { partsGivenBy, partsMax, type MarksPlan } from "@edulink/contracts";
import type { Translate } from "@/lib/i18n/dictionary";

export type PlanCourse = { id: string; schemeId: string; code: string; name: string; marksPlan: MarksPlan | null };
/** A scheme as a course's marks read it; `saved` false: its pass rules were never saved, so its figures are not the college's. */
export type PlanScheme = { id: string; name: string; internalMax: number; externalMax: number; minPercent: number; saved: boolean };

export const schemeMarks = (t: Translate, s: PlanScheme): string => (s.saved ? t("academics.planAsScheme", { college: s.internalMax, examination: s.externalMax }) : t("academics.planAsSchemeUnsaved"));

/** What a course is marked out of: its scheme's two figures, or its own table with each part, head and pass mark. */
export function CourseMarks({ t, course, scheme }: { t: Translate; course: PlanCourse; scheme: PlanScheme }) {
  const plan = course.marksPlan;
  if (!plan) return <span className="text-fg-muted">{schemeMarks(t, scheme)}</span>;
  const line = (name: string, max: number, percent: number | null) => (percent === null ? t("academics.planPartLineNone", { name, max }) : t("academics.planPartLine", { name, max, percent }));
  return (
    <details>
      <summary className="cursor-pointer text-fg">{t("academics.planOwn", { college: partsMax(partsGivenBy(plan, "COLLEGE")), examination: partsMax(partsGivenBy(plan, "EXAMINATION")) })}</summary>
      <ul className="mt-1 text-fg-muted">
        {plan.parts.map((p) => <li key={p.key}>{line(`${p.short} ${p.name}`, p.max, p.minPercent)}</li>)}
        {plan.heads.map((h) => <li key={h.key}>{line(h.name, partsMax(plan.parts.filter((p) => p.head === h.key)), h.minPercent)}</li>)}
        <li>{plan.minPercent === null && !scheme.saved ? t("academics.planCourseLineUnsaved", { max: partsMax(plan.parts) }) : t("academics.planCourseLine", { max: partsMax(plan.parts), percent: plan.minPercent ?? scheme.minPercent })}</li>
      </ul>
    </details>
  );
}
