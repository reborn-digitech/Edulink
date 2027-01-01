import "server-only";
import { GREEN_FACILITIES, IQAC_ENTERED_INPUTS, IQAC_OPTION_LISTS, type IqacEnteredInput, type IqacOptionList } from "@edulink/contracts";
import type { Facts } from "../iqac-rules";
import type { FactSource, GroupFacts } from "./context";

/**
 * WHAT THE COORDINATOR TYPES FOR A CYCLE (`AccreditationCycle.enteredJson`): the figures the platform does not hold,
 * each with its document. A figure is kept for the whole window under its own name. `byYear` holds the same figures a
 * year at a time, by the year each begins in; `options` holds the ticks, what the college says it does. A row saved
 * before 23 December 2026 has neither and reads as it did. What was spent is counted from `byYear` (campus.ts); the ticks
 * are read by the groups whose metric lists them (`ticked`) and, for the green campus, below.
 */

/** Which entered input stands for which fact; `fallback` ones are used only where the rows give nothing. */
export const ENTERED_FACT: Record<IqacEnteredInput, { fact: string; fallback: boolean }> = {
  // The register of posts counts where it holds a teaching post (posts.ts); the typed number stands where it does not.
  SANCTIONED_POSTS: { fact: "sanctionedPosts", fallback: true },
  BANDWIDTH_MBPS: { fact: "bandwidthMbps", fallback: false },
  COMPUTERS: { fact: "computers", fallback: false },
  NON_SALARY_EXPENDITURE_LAKHS: { fact: "nonSalaryLakhs", fallback: false },
  INFRA_EXPENDITURE_LAKHS: { fact: "infraLakhs", fallback: false },
  MAINTENANCE_EXPENDITURE_LAKHS: { fact: "maintenanceLakhs", fallback: false },
  RESERVED_SEATS_EARMARKED: { fact: "reservedEarmarked", fallback: true },
  GREEN_OPTIONS: { fact: "greenOptions", fallback: false },
  QA_CERTIFICATIONS: { fact: "qaCertifications", fallback: false },
  EMPLOYABILITY_COURSES: { fact: "employabilityCourses", fallback: false },
  NEW_COURSES: { fact: "newCourses", fallback: true },
  TOTAL_COURSES: { fact: "totalCourses", fallback: true },
};

/** The entered inputs that are sums over the cycle's window (the form asks for five years of each): never a yearly AQAR's (TA-076). */
export const WINDOW_SUM_INPUTS: readonly IqacEnteredInput[] = ["NON_SALARY_EXPENDITURE_LAKHS", "INFRA_EXPENDITURE_LAKHS", "MAINTENANCE_EXPENDITURE_LAKHS", "RESERVED_SEATS_EARMARKED", "NEW_COURSES"];

/** What was spent: campus.ts reads these a year at a time, so the window's own total is never laid over it. */
const READ_BY_YEAR: readonly IqacEnteredInput[] = ["NON_SALARY_EXPENDITURE_LAKHS", "INFRA_EXPENDITURE_LAKHS", "MAINTENANCE_EXPENDITURE_LAKHS"];

export type EnteredFigure = { value: number | null; byUserId?: string; at?: string; fileIds?: string[] };
/** A tick taken off is kept as `on: false`, so that "never answered" and "answered no" read apart. */
export type EnteredTick = { on: boolean; fileId: string | null; link: string | null; byUserId?: string; at?: string };
export type Entered = Partial<Record<IqacEnteredInput, EnteredFigure>> & {
  byYear?: Partial<Record<IqacEnteredInput, Record<string, EnteredFigure>>>;
  options?: Partial<Record<IqacOptionList, Record<string, EnteredTick>>>;
};

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isFigure = (v: unknown): v is EnteredFigure => isObject(v) && (typeof v.value === "number" || v.value === null);
/** The entries of a stored record that read as what they should be; undefined where none does. */
function kept<T>(raw: unknown, holds: (key: string, v: unknown) => v is T): Record<string, T> | undefined {
  const rows = isObject(raw) ? Object.entries(raw).filter((e): e is [string, T] => holds(e[0], e[1])) : [];
  return rows.length ? Object.fromEntries(rows) : undefined;
}

export function readEntered(raw: string | null | undefined): Entered {
  try {
    const parsed = JSON.parse(raw || "{}") as Record<string, unknown>;
    const out: Entered = {};
    for (const k of IQAC_ENTERED_INPUTS) {
      const v = parsed[k];
      if (isFigure(v)) out[k] = v;
    }
    const byYear = isObject(parsed.byYear) ? parsed.byYear : {};
    for (const k of IQAC_ENTERED_INPUTS) {
      const years = kept(byYear[k], (y, v): v is EnteredFigure => /^\d{4}$/.test(y) && isFigure(v));
      if (years) out.byYear = { ...out.byYear, [k]: years };
    }
    const options = isObject(parsed.options) ? parsed.options : {};
    for (const list of Object.keys(IQAC_OPTION_LISTS) as IqacOptionList[]) {
      const ticks = kept(options[list], (code, v): v is EnteredTick => (IQAC_OPTION_LISTS[list] as readonly string[]).includes(code) && isObject(v) && typeof v.on === "boolean");
      if (ticks) out.options = { ...out.options, [list]: ticks };
    }
    return out;
  } catch {
    return {};
  }
}

/** Whether the coordinator has ticked this and shown it, by a document or a link. */
export function ticked(entered: Entered, list: IqacOptionList, code: string): boolean {
  const tick = entered.options?.[list]?.[code];
  return !!tick?.on && (!!tick.link || (!!tick.fileId && code !== "ON_WEBSITE"));
}

/** The kinds of green facility the autonomous manual and the yearly report grade by themselves: the list, the group of the campus it belongs to, and the figure. */
export const GREEN_KINDS = [
  { list: "GREEN_ENERGY", group: "ENERGY", fact: "energyFacilities" },
  { list: "GREEN_WATER", group: "WATER", fact: "waterFacilities" },
  { list: "GREEN_GROUNDS", group: "GREEN_CAMPUS", fact: "groundsFacilities" },
  { list: "GREEN_ACCESS", group: "ACCESS", fact: "accessFacilities" },
] as const satisfies readonly { list: IqacOptionList; group: (typeof GREEN_FACILITIES)[number]; fact: string }[];

/** The figures only the IQAC can enter: no rows give them. */
export const ENTERED_ONLY = ["bandwidthMbps", "greenOptions", "energyFacilities", "waterFacilities", "groundsFacilities", "accessFacilities", "qaCertifications", "employabilityCourses"] as const;

const kindsOf = (entered: Entered, list: IqacOptionList) => IQAC_OPTION_LISTS[list].filter((code) => ticked(entered, list, code)).length;
/** The green campus from its ticks; empty until one of its lists has been answered, so that a number typed before stands until then. */
function greenFacts(entered: Entered): Facts {
  const answered = (list: IqacOptionList) => entered.options?.[list] !== undefined;
  if (!answered("GREEN") && !GREEN_KINDS.some((k) => answered(k.list))) return {};
  const groups = GREEN_FACILITIES.filter((group) => ticked(entered, "GREEN", group) || GREEN_KINDS.some((k) => k.group === group && kindsOf(entered, k.list) > 0));
  // Any four of the five groups are full marks in the affiliated colleges' manual.
  return { greenOptions: Math.min(4, groups.length), ...Object.fromEntries(GREEN_KINDS.filter((k) => answered(k.list)).map((k) => [k.fact, kindsOf(entered, k.list)])) };
}

/** The ticks each figure is counted from. */
const TICKS_BEHIND: Record<string, readonly IqacOptionList[]> = {
  feedbackProcess: ["FEEDBACK"],
  grievanceOptions: ["RULES"],
  qaOptions: ["QUALITY"],
  qualityOptions: ["QUALITY"],
  egovOptions: ["EGOVERNANCE"],
  greenOptions: ["GREEN", ...GREEN_KINDS.map((k) => k.list)],
  ...Object.fromEntries(GREEN_KINDS.map((k) => [k.fact, [k.list]])),
};

/** The documents behind the typed figures, the amounts of each year and the ticks that these facts are read from. */
export function documentsBehind(entered: Entered, source: Record<string, FactSource>, facts: readonly string[], years: readonly number[]): string[] {
  const typed = (f: EnteredFigure | undefined) => (f && f.value !== null ? (f.fileIds ?? []) : []);
  const yearly = (input: IqacEnteredInput) => years.flatMap((y) => entered.byYear?.[input]?.[y] ?? []);
  const byYear = READ_BY_YEAR.some((input) => yearly(input).some((f) => f.value !== null));
  const green = greenFacts(entered);
  const files = facts.flatMap((fact) => {
    const ticks = (TICKS_BEHIND[fact] ?? []).flatMap((list) => Object.entries(entered.options?.[list] ?? {}).flatMap(([code, tick]) => (tick.fileId && ticked(entered, list, code) ? [tick.fileId] : [])));
    // Another certification held counts among the quality initiatives by its number alone.
    if (fact === "qaOptions" || fact === "qualityOptions") return [...ticks, ...(entered.QA_CERTIFICATIONS?.value ? typed(entered.QA_CERTIFICATIONS) : [])];
    if (source[fact] !== "ENTERED" || fact in green) return ticks;
    return IQAC_ENTERED_INPUTS.filter((input) => ENTERED_FACT[input].fact === fact).flatMap((input) => (READ_BY_YEAR.includes(input) && byYear ? yearly(input).flatMap(typed) : typed(entered[input])));
  });
  return [...new Set(files)];
}

/** The typed figures laid over the counted ones: where the rows give nothing, or in place of them where the college's own figure is the one that counts. */
export function withEntered(counted: GroupFacts, entered: Entered): GroupFacts {
  const facts = { ...counted.facts };
  const source = { ...counted.source };
  const reasons = { ...counted.reasons };
  for (const k of ENTERED_ONLY) {
    if (k in facts) continue;
    facts[k] = null;
    source[k] = "MISSING";
    reasons[k] = "entered";
  }
  for (const input of IQAC_ENTERED_INPUTS) {
    if (READ_BY_YEAR.includes(input)) continue;
    const { fact, fallback } = ENTERED_FACT[input];
    const v = entered[input]?.value;
    if (v === null || v === undefined) continue;
    if (fallback && facts[fact] !== null && facts[fact] !== undefined && facts[fact] !== 0) continue;
    facts[fact] = v;
    source[fact] = "ENTERED";
    delete reasons[fact];
  }
  if (facts.greenOptions !== null && facts.greenOptions !== undefined) facts.greenOptions = Math.min(4, facts.greenOptions);
  for (const [fact, value] of Object.entries(greenFacts(entered))) {
    facts[fact] = value;
    source[fact] = "ENTERED";
    delete reasons[fact];
  }
  return { facts, source, reasons, evidence: counted.evidence };
}
