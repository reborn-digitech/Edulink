import type { IqacEnteredInput } from "@edulink/contracts";
import type { TranslationKey } from "../i18n/dictionary";

/**
 * A TYPED FIGURE THAT IS A PART OF ANOTHER IS NEVER LARGER THAN IT: infrastructure and maintenance of what was spent
 * without salaries, the courses on employability and the new ones of all courses, the seats set aside of those
 * sanctioned. Refused when it is typed (saveEnteredInputs in lib/iqac.ts); one that stands from before is left as it is,
 * and the form says beside it that it cannot be right. Pure, so that the form and the save read one rule.
 */
export type TooLarge = { key: IqacEnteredInput; why: TranslationKey; total: number; /** The typed figures that make it so. */ of: readonly IqacEnteredInput[] };
type Typed = (key: IqacEnteredInput) => number | null;

const [TOTAL, INFRA, MAINTENANCE] = ["NON_SALARY_EXPENDITURE_LAKHS", "INFRA_EXPENDITURE_LAKHS", "MAINTENANCE_EXPENDITURE_LAKHS"] as const;

/** What was spent, of one year or of the whole cycle. */
export function spentTooLarge(typed: Typed): TooLarge | null {
  const total = typed(TOTAL);
  if (total === null) return null;
  const infra = typed(INFRA) ?? 0;
  const maintenance = typed(MAINTENANCE) ?? 0;
  if (infra > total) return { key: INFRA, why: "iqac.refuseInfraOver", total, of: [INFRA, TOTAL] };
  if (maintenance > total) return { key: MAINTENANCE, why: "iqac.refuseMaintenanceOver", total, of: [MAINTENANCE, TOTAL] };
  // Amounts of a few decimals add up a hair above their own sum.
  return infra + maintenance > total + 1e-6 ? { key: MAINTENANCE, why: "iqac.refuseSpendingOver", total, of: [INFRA, MAINTENANCE, TOTAL] } : null;
}

/** The figures typed once for the cycle, against what the records count: the courses there (else the number typed for them) and the seats sanctioned. */
export function figuresTooLarge(typed: Typed, counted: { courses: number | null; seats: number | null }): TooLarge[] {
  const courses = counted.courses || typed("TOTAL_COURSES");
  const parts = [
    ["EMPLOYABILITY_COURSES", "iqac.refuseCoursesOver", courses, ["TOTAL_COURSES"]],
    ["NEW_COURSES", "iqac.refuseCoursesOver", courses, ["TOTAL_COURSES"]],
    ["RESERVED_SEATS_EARMARKED", "iqac.refuseReservedOver", counted.seats || null, []],
  ] as const;
  const spent = spentTooLarge(typed);
  return [...(spent ? [spent] : []), ...parts.flatMap(([key, why, total, whole]) => (total !== null && (typed(key) ?? 0) > total ? [{ key, why, total, of: [key, ...whole] }] : []))];
}
