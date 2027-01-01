import "server-only";
import { COMPLAINT_CASE_KINDS, type CaseDetail, type CaseList, type CaseOrders } from "@edulink/contracts";
import { AccessError } from "../access-error";
import { committeeSeatsOf, officeStandsIn, sitsOnGrievances, type CaseCommittee } from "../committee-members";
import { addDaysToKey, todayKey } from "../dates";
import { db } from "../db";
import { isCollegeKind } from "../institution";
import { institutionKindOf, isModuleOn } from "../modules";
import { NAV, type CaseLine } from "../nav";
import type { ActiveContext } from "../session";
import { caseAccess, casePersonOf, openCase, openRelief, postOf, reliefAccess, seatedStaff, type CasePerson } from "./access";
import { ordersAs } from "./orders";
import { caseDetail, caseList, isComplaintCase } from "./work";

/**
 * WHAT THE PAGES CALLED CASES ASK (24 Dec 2026): for whom the menu has their line, what a committee still lacks, and one
 * case read whole under one opening. Who may see a case is access.ts's to say, here as everywhere.
 */
const noCase = () => new AccessError("access.entryNotFound", "NOT_FOUND");
const COMMITTEES: readonly CaseCommittee[] = ["ICC", "ANTI_RAGGING"];

/* ----------------------------------------------------------- the menu */

/**
 * Whether Cases stands in this person's menu: for whoever holds a confirmed seat, whatever their role; for the head; and
 * for the office only while a committee has nobody who can open its cases, as the page then says that members must be
 * named: the same words whether there is a case or not, and which of them the office reads is access.ts's to say. A seat
 * is asked of whatever is switched on, as a case goes on; the head and the office keep a line only where complaints are
 * taken at all.
 */
async function casesLine(person: CasePerson, now: Date): Promise<boolean> {
  if ((await committeeSeatsOf(person, now)).length > 0) return true;
  if (person.role !== "ADMIN" && person.role !== "PRINCIPAL") return false;
  const post = await postOf(person);
  if (!post || !(await isModuleOn(person.schoolId, "IQAC"))) return false;
  if (post.head) return true;
  for (const kind of COMMITTEES) if ((await seatedStaff(person.schoolId, kind, now)).length === 0) return true;
  return false;
}
/** The menu's lines of the case desk that are not this person's: the shell, the search and nothing else ask it. `NAV` marks them with `caseDesk`. */
export async function caseLinesHidden(ctx: ActiveContext, now: Date = new Date()): Promise<string[]> {
  const lines = ctx.role ? NAV[ctx.role].filter((item) => item.caseDesk) : [];
  if (lines.length === 0) return [];
  const person = casePersonOf(ctx);
  if (!person || !(isCollegeKind(await institutionKindOf(person.schoolId)))) return lines.map((item) => item.href);
  const shown = new Set<CaseLine>(["CONDUCT"]);
  if (person.role === "ADMIN" || person.role === "PRINCIPAL") shown.add("DISCIPLINE");
  if (lines.some((item) => item.caseDesk === "CASES") && (await casesLine(person, now))) shown.add("CASES");
  if (lines.some((item) => item.caseDesk === "COMPLAINTS") && (await sitsOnGrievances(person))) shown.add("COMPLAINTS");
  return lines.filter((item) => !shown.has(item.caseDesk!)).map((item) => item.href);
}

/* ----------------------------------------------------------- the list */

/** What a committee lacks before it can take a case, for the office and the principal: nobody named, somebody named and not confirmed, nobody presiding, or a term that has ended with nobody named in its place. */
export type CommitteeGap = { kind: CaseCommittee; gap: "EMPTY" | "TO_CONFIRM" | "NO_PRESIDING" | "TERM_ENDED"; /** It had members and nobody sits now, so the principal alone reads its cases. */ emptied?: true };
/** Whoever is named from this many days before a term's last day stands in its place; the office is told of the end that long before (reminders.ts). */
const NEXT_TERM_DAYS = 30;
type SeatDays = { joinedOn: string | null; termEndsOn: string | null };
/** Whether one of the ended terms has no seat begun in its place. The page of the committees shows an ended seat no more, so nobody can mark it as left there: what clears this is the next member. */
function termUnfilled(rows: readonly SeatDays[], ended: readonly SeatDays[]): boolean {
  const next = rows.filter((r) => r.joinedOn).sort((a, b) => (a.joinedOn! < b.joinedOn! ? -1 : 1));
  for (const r of [...ended].sort((a, b) => (a.termEndsOn! < b.termEndsOn! ? -1 : 1))) {
    const from = addDaysToKey(r.termEndsOn!, -NEXT_TERM_DAYS);
    const at = next.findIndex((x) => x !== r && x.joinedOn! >= from);
    if (at < 0) return true;
    next.splice(at, 1);
  }
  return false;
}
async function committeeGaps(schoolId: string, officeIsHead: boolean, now: Date): Promise<CommitteeGap[]> {
  const today = todayKey((await db.school.findUniqueOrThrow({ where: { id: schoolId }, select: { timezone: true } })).timezone, now);
  const rows = await db.committeeMember.findMany({ where: { schoolId, committee: { kind: { in: [...COMMITTEES] } }, leftAt: null }, select: { confirmedAt: true, joinedOn: true, termEndsOn: true, member: { select: { status: true, leftAt: true } }, committee: { select: { kind: true } } } });
  const out: CommitteeGap[] = [];
  for (const kind of COMMITTEES) {
    const mine = rows.filter((r) => r.committee.kind === kind);
    const ended = mine.filter((r) => r.termEndsOn && r.termEndsOn < today);
    const seated = await seatedStaff(schoolId, kind, now);
    if (seated.length === 0) out.push({ kind, gap: mine.some((r) => !ended.includes(r) && !r.confirmedAt && r.member?.status === "ACTIVE" && !r.member.leftAt) ? "TO_CONFIRM" : "EMPTY", ...(!officeIsHead && !(await officeStandsIn(schoolId, kind)) ? { emptied: true as const } : {}) });
    else if (kind === "ICC" && !seated.some((m) => m.seat === "PRESIDING")) out.push({ kind, gap: "NO_PRESIDING" });
    if (termUnfilled(mine, ended)) out.push({ kind, gap: "TERM_ENDED" });
  }
  return out;
}

/** The list for its page, with what the committees lack for the two who can mend it; null for whoever has no such page. The office finds it where a case stands with it, too, which its menu does not say. */
export async function casesPage(ctx: ActiveContext, page: number, now: Date = new Date()): Promise<(CaseList & { gaps: CommitteeGap[]; timeZone: string }) | null> {
  const person = casePersonOf(ctx);
  if (!person || !(isCollegeKind(await institutionKindOf(person.schoolId)))) return null;
  const list = await caseList(ctx, page, now);
  if (list.items.length === 0 && list.seats.length === 0 && !(await casesLine(person, now))) return null;
  const post = await postOf(person);
  const gaps = (post?.role === "ADMIN" || post?.role === "PRINCIPAL") && (await isModuleOn(person.schoolId, "IQAC")) ? await committeeGaps(person.schoolId, post.head && post.role === "ADMIN", now) : [];
  return { ...list, gaps, timeZone: await zoneOf(person.schoolId) };
}
const zoneOf = async (schoolId: string) => (await db.school.findUniqueOrThrow({ where: { id: schoolId }, select: { timezone: true } })).timezone;

/* ----------------------------------------------------------- one case */

/**
 * One case for its page: the opening is written down once, before anything of it is read. `detail` is null for the head who
 * is shown the request to keep two people apart and nothing else; `orders` for the office that may only enter that the
 * police were told. Anybody else is told that there is no such case, and so is an address with a reference in it.
 */
export async function casePage(ctx: ActiveContext, caseId: string, now: Date = new Date()): Promise<{ detail: CaseDetail | null; orders: CaseOrders | null; timeZone: string }> {
  const person = casePersonOf(ctx);
  if (!person || !(await isComplaintCase(person.schoolId, caseId))) throw noCase();
  const seat = await openCase(person, caseId, "CASE", null, now);
  const as = seat ?? (await openRelief(person, caseId, now));
  if (!as) throw noCase();
  return {
    detail: seat && (await caseDetail(ctx, caseId, now, seat)),
    orders: as.policeAlone ? null : await ordersAs(person, as, !seat, now),
    timeZone: await zoneOf(person.schoolId),
  };
}
/** The case's reference, for the browser's tab, where this person may open it now; null otherwise. It writes nothing, as it shows nothing of the case. */
export async function caseTitle(ctx: ActiveContext, caseId: string, now: Date = new Date()): Promise<string | null> {
  const person = casePersonOf(ctx);
  const seat = person && ((await caseAccess(person, caseId, now)) ?? (await reliefAccess(person, caseId, now)));
  return seat && (COMPLAINT_CASE_KINDS as readonly string[]).includes(seat.kind) ? seat.reference : null;
}
/** Whether this person may still open the case: whoever has just written to it may have shut themselves out. */
export const mayStillOpen = async (ctx: ActiveContext, caseId: string): Promise<boolean> => (await caseTitle(ctx, caseId)) !== null;
