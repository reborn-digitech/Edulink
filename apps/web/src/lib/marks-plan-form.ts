import type { GivenBy, MarksPlan, PartKind, Resit } from "@edulink/contracts";
import type { TranslationKey } from "./i18n/dictionary";

/**
 * A COURSE'S TABLE OF MARKS AS ROWS OF A FORM, and what a starting shape puts in them. Nothing here knows a figure: a
 * shape names the parts and leaves every mark and pass mark to be typed. marks-plan-posted.ts reads the form back.
 */

/** A row as it is typed. `key`: kept from the stored table; empty for a part added now. */
export type PartRow = { key: string; name: string; short: string; kind: PartKind; head: string; givenBy: GivenBy; max: string; min: string };
export type HeadRow = { key: string; name: string; min: string };
export type PlanRows = { parts: PartRow[]; heads: HeadRow[]; min: string; resit: Resit | "" };

export const PLAN_SHAPES = ["THEORY", "PRACTICAL", "BOTH", "TERM_WORK", "BLANK"] as const;
export type PlanShape = (typeof PLAN_SHAPES)[number];

export const emptyPart = (): PartRow => ({ key: "", name: "", short: "", kind: "WRITTEN", head: "", givenBy: "EXAMINATION", max: "", min: "" });
type Named = { name: TranslationKey; short: string; kind: PartKind; givenBy: GivenBy };
const THEORY: readonly Named[] = [
  { name: "academics.planTheoryCollege", short: "TH-I", kind: "WRITTEN", givenBy: "COLLEGE" },
  { name: "academics.planTheoryPaper", short: "TH-E", kind: "WRITTEN", givenBy: "EXAMINATION" },
];
const PRACTICAL: readonly Named[] = [
  { name: "academics.planPracticalCollege", short: "PR-I", kind: "PRACTICAL", givenBy: "COLLEGE" },
  { name: "academics.planPracticalExam", short: "PR-E", kind: "PRACTICAL", givenBy: "EXAMINATION" },
];
/** The parts a shape starts with. Only theory with practical stands under heads: alone, a head would repeat the course. */
export function shapeRows(shape: PlanShape, t: (key: TranslationKey) => string): PlanRows {
  const rows = (named: readonly Named[], head = ""): PartRow[] => named.map((p) => ({ ...emptyPart(), name: t(p.name), short: p.short, kind: p.kind, givenBy: p.givenBy, head }));
  const none = { heads: [], min: "", resit: "" as const };
  switch (shape) {
    case "THEORY":
      return { ...none, parts: rows(THEORY) };
    case "PRACTICAL":
      return { ...none, parts: rows(PRACTICAL) };
    case "BOTH":
      return { ...none, parts: [...rows(THEORY, "H1"), ...rows(PRACTICAL, "H2")], heads: [{ key: "H1", name: t("academics.planTheory"), min: "" }, { key: "H2", name: t("academics.planKindPRACTICAL"), min: "" }] };
    case "TERM_WORK":
      return { ...none, parts: rows([{ name: "academics.planKindTERM_WORK", short: "TW", kind: "TERM_WORK", givenBy: "COLLEGE" }]) };
    case "BLANK":
      return { ...none, parts: [emptyPart()] };
  }
}

export const rowsOf = (plan: MarksPlan): PlanRows => ({
  parts: plan.parts.map((p) => ({ key: p.key, name: p.name, short: p.short, kind: p.kind, head: p.head ?? "", givenBy: p.givenBy, max: String(p.max), min: p.minPercent === null ? "" : String(p.minPercent) })),
  heads: plan.heads.map((h) => ({ key: h.key, name: h.name, min: h.minPercent === null ? "" : String(h.minPercent) })),
  min: plan.minPercent === null ? "" : String(plan.minPercent),
  resit: plan.resit,
});

/** The first H1, H2 ... not taken. */
export function nextHeadKey(heads: readonly { key: string }[]): string {
  let n = 1;
  while (heads.some((h) => h.key === `H${n}`)) n += 1;
  return `H${n}`;
}
