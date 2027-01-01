import "server-only";
import { CASE_COMMITTEE, COMPLAINT_CASE_KINDS, isRelief, type CaseYear } from "@edulink/contracts";
import { AccessError } from "../access-error";
import { committeeSeatsOf, officeStandsIn } from "../committee-members";
import { addDaysToKey, dateKeyInZone, formatDateKey, todayKey } from "../dates";
import { db } from "../db";
import { translator, type TranslationKey } from "../i18n/dictionary";
import type { Locale } from "../i18n/locales";
import { attendedElsewhere, named } from "../iqac-facts/activities";
import { isCollegeKind } from "../institution";
import { institutionKindOf } from "../modules";
import { RuleRefusal } from "../rule-refusal";
import type { ActiveContext } from "../session";
import { forCaseDesk } from "../tenant-context";
import { casePersonOf, namedIn, postOf } from "./access";
import { drawSheet } from "./paper-sheet";

/**
 * THE YEAR'S FIGURES OF THE TWO COMMITTEES (24 Dec 2026): what the yearly report asks for under the Act of 2013 (s. 21 and 22,
 * r. 14), and the same of ragging. Numbers and no person, no reference and no words. Worked out when they are asked for
 * from what a case keeps for good: its kind, the days it came in, ended and closed, and what was ordered.
 */
type Kind = (typeof COMPLAINT_CASE_KINDS)[number];
const noSheet = () => new AccessError("access.entryNotFound", "NOT_FOUND");

/** The kinds whose figures this person reads: a sitting member those of their own committee, the head both, and the office those of a committee that never had a confirmed member, whose cases it reads beside the head. */
export async function yearlyKinds(ctx: ActiveContext, now: Date = new Date()): Promise<{ schoolId: string; userId: string; kinds: Kind[] } | null> {
  const person = casePersonOf(ctx);
  if (!person || !isCollegeKind(await institutionKindOf(person.schoolId))) return null;
  const post = await postOf(person);
  if (!post) return null;
  const seats = await committeeSeatsOf(person, now);
  const kinds: Kind[] = [];
  for (const kind of COMPLAINT_CASE_KINDS) {
    const committee = CASE_COMMITTEE[kind]!;
    if (seats.includes(committee) || post.head || (post.role === "ADMIN" && (await officeStandsIn(person.schoolId, committee)))) kinds.push(kind);
  }
  return kinds.length > 0 ? { schoolId: person.schoolId, userId: person.userId, kinds } : null;
}

type YearCase = { receivedOn: string; /** The day it was first decided, or closed. */ disposedOn: string | null; /** The day its inquiry ended, or it was settled. */ endedOn: string | null };
/**
 * Received in the year; decided in the year, whenever it came in; and still pending on `asOf` after more than ninety days.
 * One whose inquiry has ended pends no more, though its order is still to come: the ninety days are the inquiry's.
 */
export function periodCounts(cases: readonly YearCase[], from: string, to: string, asOf: string): { received: number; disposed: number; pendingOver90: number; /** Come in by `asOf` and not decided then. */ open: number } {
  const within = (day: string | null) => day !== null && day >= from && day <= to && day <= asOf;
  const by = (day: string | null) => day !== null && day <= asOf;
  return {
    received: cases.filter((c) => within(c.receivedOn)).length,
    disposed: cases.filter((c) => within(c.disposedOn)).length,
    pendingOver90: cases.filter((c) => !by(c.disposedOn) && !by(c.endedOn) && addDaysToKey(c.receivedOn, 90) < asOf).length,
    open: cases.filter((c) => c.receivedOn <= asOf && !by(c.disposedOn)).length,
  };
}
export function yearCounts(cases: readonly YearCase[], year: number, asOf: string): { received: number; disposed: number; pendingOver90: number } {
  const { received, disposed, pendingOver90 } = periodCounts(cases, `${year}-01-01`, `${year}-12-31`, asOf);
  return { received, disposed, pendingOver90 };
}

export async function caseYear(ctx: ActiveContext, year: number, now: Date = new Date()): Promise<CaseYear & { asOf: string }> {
  const who = await yearlyKinds(ctx, now);
  if (!who) throw noSheet();
  const zone = (await db.school.findUniqueOrThrow({ where: { id: who.schoolId }, select: { timezone: true } })).timezone;
  const today = todayKey(zone, now);
  if (year > Number(today.slice(0, 4))) throw new RuleRefusal("casePapers.refuseYear", 422, undefined, "year");
  const asOf = `${year}-12-31` < today ? `${year}-12-31` : today;
  const kinds = await periodFigures(who, { from: `${year}-01-01`, to: `${year}-12-31`, asOf }, zone);
  return { year, asOf, kinds: kinds.map((k) => ({ kind: k.kind, received: k.received, disposed: k.disposed, pendingOver90: k.pendingOver90, workshops: k.workshops, actions: k.actions })) };
}

export type Period = { from: string; to: string; /** Nothing later than this day is counted. */ asOf: string };
/** The figures of any stretch of days, as `who` may read them; the reports to the university count by it too (committee-reports.ts). Ask `yearlyKinds` first. */
export async function periodFigures(who: { schoolId: string; userId: string; kinds: readonly Kind[] }, { from, to, asOf }: Period, zone: string) {
  const [rows, programmes] = await Promise.all([
    forCaseDesk(() =>
      db.caseFile.findMany({
        where: { schoolId: who.schoolId, kind: { in: [...who.kinds] } },
        select: {
          kind: true, receivedAt: true, closedAt: true,
          grievance: { select: { resolvedAt: true, by: { select: { userId: true } } } },
          parties: { select: { member: { select: { userId: true } } } },
          steps: { where: { struckAt: null, code: { in: ["INQUIRY_ENDED", "CONCILIATION_SETTLED"] } }, orderBy: { at: "asc" }, take: 1, select: { at: true } },
          orders: { where: { state: "APPROVED" }, select: { actionCode: true, decidedAt: true } },
        },
      }),
    ),
    db.activity.findMany({ where: { schoolId: who.schoolId, theme: { in: [...who.kinds] }, at: { gte: from, lte: asOf } }, select: { theme: true, title: true, at: true, detailJson: true } }),
  ]);
  const on = (at: Date) => dateKeyInZone(at, zone);
  // Whoever is named in a case finds it in no number either (totals.ts), and the sheet says so to everybody alike.
  const seen = rows.filter((f) => !namedIn(f).has(who.userId));
  return who.kinds.map((kind) => {
    const mine = seen.filter((f) => f.kind === kind);
    const actions = new Map<string, number>();
    for (const o of mine.flatMap((f) => f.orders)) if (!isRelief(o.actionCode) && o.decidedAt && on(o.decidedAt) >= from && on(o.decidedAt) <= asOf) actions.set(o.actionCode, (actions.get(o.actionCode) ?? 0) + 1);
    return {
      kind,
      ...periodCounts(mine.map((f) => ({ receivedOn: on(f.receivedAt), disposedOn: earliest(f.grievance?.resolvedAt ?? null, f.closedAt, on), endedOn: f.steps[0] ? on(f.steps[0].at) : null })), from, to, asOf),
      // One programme that two desks each wrote down is one; one attended elsewhere is not the college's own.
      workshops: new Set(programmes.filter((a) => a.theme === kind && !attendedElsewhere(a.detailJson)).map((a) => `${a.at} ${named(a.title)}`)).size,
      actions: [...actions].map(([actionCode, count]) => ({ actionCode, count })).sort((a, b) => (a.actionCode < b.actionCode ? -1 : 1)),
    };
  });
}
/** The kind and the day of each case of these kinds that names this person: a report that counted one shows them other counts (committee-reports.ts). Ask `yearlyKinds` first. */
export async function ownCaseDays(who: { schoolId: string; userId: string; kinds: readonly Kind[] }, zone: string): Promise<{ kind: string; on: string }[]> {
  const files = await forCaseDesk(() => db.caseFile.findMany({ where: { schoolId: who.schoolId, kind: { in: [...who.kinds] }, OR: [{ parties: { some: { member: { userId: who.userId } } } }, { grievance: { by: { userId: who.userId } } }] }, select: { kind: true, receivedAt: true, parties: { select: { member: { select: { userId: true } } } }, grievance: { select: { by: { select: { userId: true } } } } } }));
  return files.filter((f) => namedIn(f).has(who.userId)).map((f) => ({ kind: f.kind, on: dateKeyInZone(f.receivedAt, zone) }));
}
const earliest = (a: Date | null, b: Date | null, on: (at: Date) => string): string | null => [a, b].flatMap((x) => (x ? [on(x)] : [])).sort()[0] ?? null;

/** The years the page offers, the newest first. */
export const YEARS_OFFERED = 6;

/** The figures as a sheet to print, in one of the three languages. */
export async function caseYearSheet(ctx: ActiveContext, year: number, locale: Locale, now: Date = new Date()): Promise<Buffer> {
  const y = await caseYear(ctx, year, now);
  const college = await db.school.findUniqueOrThrow({ where: { id: ctx.schoolId! }, select: { name: true, addressLine: true, city: true, region: true, postalCode: true } });
  const t = translator(locale);
  const word = (path: string) => t(path as TranslationKey);
  const asOf = formatDateKey(y.asOf, { day: "numeric", month: "long", year: "numeric" }, locale);
  return drawSheet({
    fileTitle: String(year),
    college: college.name,
    address: [college.addressLine, college.city, college.region, college.postalCode].filter(Boolean).join(", "),
    title: t("casePapers.yearTitle"),
    facts: [[t("casePapers.year"), String(year)], [t("casePapers.yearAsOf"), asOf]],
    sections: [
      {
        table: {
          head: ["", ...y.kinds.map((k) => word(`casePages.kind.${k.kind}`))],
          rows: ([["yearReceived", "received"], ["yearDisposed", "disposed"], ["yearPending", "pendingOver90"], ["yearWorkshops", "workshops"]] as const).map(([label, field]) => [t(`casePapers.${label}`), ...y.kinds.map((k) => String(k[field]))]),
        },
      },
      ...y.kinds.map((k) => ({
        heading: t("casePapers.yearActions", { kind: word(`casePages.kind.${k.kind}`) }),
        ...(k.actions.length > 0 ? { rows: k.actions.map((a): [string, string] => [word(`casePages.action.${a.actionCode}`), String(a.count)]) } : { paragraphs: [t("casePapers.yearNoActions")] }),
      })),
      { paragraphs: [t("casePapers.yearNote"), t("casePapers.yearNamed")] },
    ],
    sign: [t("casePapers.signName")],
    footer: t("casePapers.yearFooter"),
    pageOf: (page, pages) => t("casePapers.pageOf", { page, pages }),
  });
}
