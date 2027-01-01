import type { AppraisalSheetView } from "@edulink/contracts";
import type { Translate, TranslationKey } from "@/lib/i18n/dictionary";

/** The words the appraisal's pages share. */
export const word = (t: Translate, group: "form" | "stage" | "grade" | "activity" | "figure" | "part" | "mark", code: string) => t(`appraisalRound.${group}.${code}` as TranslationKey);
export const STAGE_TONE = { SELF: "warn", HEAD: "accent", REVIEWER: "accent", DONE: "ok" } as const;
export const daysOf = (halves: number) => String(halves / 2);
export const shareOf = (got: number, of: number) => String(Math.round((got * 1000) / of) / 10);

type Part = AppraisalSheetView["score"]["parts"][number];
/** What a line of the result came to: hours and days with their share, marks out of the paper's, and a grade alone where the paper gives nothing else. */
export function partLine(t: Translate, form: string, p: Part): string {
  const grade = p.grade ? word(t, "grade", p.grade) : null;
  if (form === "AICTE_TEACHER") return t("appraisalRound.pointsLine", { got: p.got, of: p.of });
  if (p.code === "TEACHING" || p.code === "ATTENDANCE") return [t(p.code === "TEACHING" ? "appraisalRound.classesLine" : "appraisalRound.daysLine", { got: p.got, of: p.of, percent: shareOf(p.got, p.of) }), grade].filter(Boolean).join(" · ");
  return p.code === "ACTIVITIES" ? [String(p.got), grade].filter(Boolean).join(" · ") : (grade ?? "");
}
