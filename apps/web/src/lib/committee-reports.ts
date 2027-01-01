import "server-only";
import { createHash } from "node:crypto";
import { COLLEGE_KINDS, COMMITTEE_REPORT_KINDS, REPORT_CASE_KIND, type CommitteeReportKind, type CommitteeReports, type CommitteeReportSave, type CommitteeReportView } from "@edulink/contracts";
import { AccessError } from "./access-error";
import { audit } from "./audit";
import { drawSheet } from "./cases/paper-sheet";
import { ownCaseDays, periodFigures, yearlyKinds } from "./cases/yearly";
import { officeStandsIn, sittingMembers } from "./committee-members";
import { addDaysToKey, formatDateKey, safeTimeZone, todayKey, zonedStartOfDay } from "./dates";
import { db } from "./db";
import { eachCollege } from "./each-college";
import { takeOwnUpload } from "./fresh-file";
import { translator, type Translate, type TranslationKey } from "./i18n/dictionary";
import type { Locale } from "./i18n/locales";
import { readJson } from "./json";
import { notify } from "./notify";
import { undertakingsBy } from "./ragging-undertakings";
import { RuleRefusal } from "./rule-refusal";
import type { ActiveContext } from "./session";
import { deleteStoredFile, readStoredFile } from "./storage";

/**
 * THE REPORTS THE TWO COMMITTEES SEND OUT (29 December 2026): the college's own proof that a report went, on which day, to
 * whom, and with which counts. The report on ragging goes to the university each week for three months and then each month
 * (UGC 2009, reg. 6.4(o)); the internal committee's goes to the employer and the District Officer for each calendar year
 * (Act of 2013, s. 21 and 22). Nothing is sent from here.
 *
 * Read and recorded by whoever reads those figures (`yearlyKinds`). The counts are kept as they stood when the report was
 * recorded and are not worked out again, as an old case is emptied. Whoever is named in a case finds it in no number, so
 * for them a report that counted it shows the counts they read elsewhere, and its paper is not offered.
 */
type Tx = typeof db;
type Who = { schoolId: string; userId: string; kinds: readonly ("HARASSMENT" | "RAGGING")[]; zone: string; today: string };
type Figures = Record<string, number>;
const REPORTS_LISTED = 100;
const notHere = () => new AccessError("access.entryNotFound", "NOT_FOUND");

async function reader(ctx: ActiveContext, now: Date): Promise<Who> {
  const may = await yearlyKinds(ctx, now);
  if (!may) throw notHere();
  const zone = safeTimeZone((await db.school.findUniqueOrThrow({ where: { id: may.schoolId }, select: { timezone: true } })).timezone);
  return { ...may, zone, today: todayKey(zone, now) };
}
const kindsOf = (who: Who): CommitteeReportKind[] => COMMITTEE_REPORT_KINDS.filter((k) => who.kinds.includes(REPORT_CASE_KIND[k]));

/** The day before the same day of the next month: 1 to 31 August, 15 August to 14 September; the 31st gives way to a shorter month's last day. */
function monthFrom(from: string): string {
  const [y, m, d] = from.split("-").map(Number) as [number, number, number];
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return addDaysToKey(new Date(Date.UTC(y, m, Math.min(d, last))).toISOString().slice(0, 10), -1);
}
/** The first and the last day a report of this kind covers, from the day given: a week, a month, or the calendar year it falls in. */
export function reportPeriod(kind: CommitteeReportKind, day: string): { from: string; to: string } {
  if (kind === "RAGGING_WEEKLY") return { from: day, to: addDaysToKey(day, 6) };
  if (kind === "RAGGING_MONTHLY") return { from: day, to: monthFrom(day) };
  return { from: `${day.slice(0, 4)}-01-01`, to: `${day.slice(0, 4)}-12-31` };
}

/** What stands in a report of the case desk: the complaints, the awareness programmes and what was ordered. */
async function caseFigures(who: Who, kind: CommitteeReportKind, from: string, asOf: string): Promise<Figures> {
  const [k] = await periodFigures({ ...who, kinds: [REPORT_CASE_KIND[kind]] }, { from, to: asOf, asOf }, who.zone);
  return {
    received: k!.received,
    disposed: k!.disposed,
    ...(kind === "ICC_YEARLY" ? { pendingOver90: k!.pendingOver90 } : { open: k!.open }),
    workshops: k!.workshops,
    ...Object.fromEntries(k!.actions.map((a) => [`action.${a.actionCode}`, a.count])),
  };
}
async function figuresFor(who: Who, kind: CommitteeReportKind, from: string, asOf: string): Promise<Figures> {
  const cases = await caseFigures(who, kind, from, asOf);
  if (kind === "ICC_YEARLY") return cases;
  const at = { gte: zonedStartOfDay(from, who.zone), lt: zonedStartOfDay(addDaysToKey(asOf, 1), who.zone) };
  // A survey is counted once it is over: while it runs its answers still come in.
  const over = { schoolId: who.schoolId, kind: "RAGGING", closesOn: { gte: from, lte: asOf, lt: who.today } };
  const [rounds, roundsFlagged, surveys, surveyAnswers, given] = await Promise.all([
    db.hostelSquadRound.count({ where: { schoolId: who.schoolId, at } }),
    db.hostelSquadRound.count({ where: { schoolId: who.schoolId, at, flagged: true } }),
    db.survey.count({ where: over }),
    db.surveyResponse.count({ where: { schoolId: who.schoolId, survey: over } }),
    undertakingsBy(who.schoolId, who.zone, asOf),
  ]);
  return { ...cases, rounds, roundsFlagged, surveys, surveyAnswers, ...(given ? { undertakingsAsked: given.asked, undertakingsStudents: given.students, undertakingsParents: given.parents } : {}) };
}
/** The counts that no case stands in: the same for every reader. */
const NO_CASE = ["rounds", "roundsFlagged", "surveys", "surveyAnswers", "undertakingsAsked", "undertakingsStudents", "undertakingsParents"];
const ORDER = ["received", "disposed", "open", "pendingOver90", "workshops", ...NO_CASE];
const listed = (f: Figures) => Object.entries(f).map(([code, n]) => ({ code, n })).sort((a, b) => (ORDER.indexOf(a.code) + 1 || 99) - (ORDER.indexOf(b.code) + 1 || 99) || (a.code < b.code ? -1 : 1));
/** The words of a count. */
export const figureWord = (t: Translate, code: string): string => (code.startsWith("action.") ? t("committeeReports.ordered", { action: t(`casePages.${code}` as TranslationKey) }) : t(`committeeReports.figure.${code}` as TranslationKey));

const ROW = { id: true, kind: true, periodFrom: true, periodTo: true, sentOn: true, sentTo: true, figuresJson: true, fileId: true, byUserId: true } as const;
type Row = { id: string; kind: string; periodFrom: string; periodTo: string; sentOn: string; sentTo: string; figuresJson: string; fileId: string | null; byUserId: string };
const versionOf = (r: Pick<Row, "id" | "sentOn" | "sentTo" | "fileId">): string => createHash("sha256").update(JSON.stringify([r.id, r.sentOn, r.sentTo, r.fileId])).digest("hex").slice(0, 24);
const earlier = (a: string, b: string) => (a < b ? a : b);

/** Which of these reports counted, or could have counted, a case that names the reader. */
async function coversOwnCase(who: Who, rows: readonly Pick<Row, "kind" | "periodTo">[]): Promise<(r: Pick<Row, "kind" | "periodTo">) => boolean> {
  if (rows.length === 0) return () => false;
  const mine = await ownCaseDays(who, who.zone);
  return (r) => mine.some((c) => c.kind === REPORT_CASE_KIND[r.kind as CommitteeReportKind] && c.on <= r.periodTo);
}

async function viewsOf(who: Who, rows: readonly Row[]): Promise<CommitteeReportView[]> {
  const [people, own] = await Promise.all([db.user.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.byUserId))] } }, select: { id: true, name: true, preferredName: true } }), coversOwnCase(who, rows)]);
  const name = new Map(people.map((u) => [u.id, u.preferredName ?? u.name]));
  return Promise.all(
    rows.map(async (r) => {
      const sent = readJson<Figures>(r.figuresJson, {});
      const hidden = own(r);
      const rest = Object.fromEntries(Object.entries(sent).filter(([code]) => NO_CASE.includes(code)));
      const figures = hidden ? { ...rest, ...(await caseFigures(who, r.kind as CommitteeReportKind, r.periodFrom, earlier(r.periodTo, r.sentOn))) } : sent;
      return { id: r.id, kind: r.kind, periodFrom: r.periodFrom, periodTo: r.periodTo, sentOn: r.sentOn, sentTo: r.sentTo, figures: listed(figures), hasPaper: r.fileId !== null && !hidden, byName: name.get(r.byUserId) ?? "", version: versionOf(r) };
    }),
  );
}

type Asked = { kind?: CommitteeReportKind; from?: string };
/** The counts of the period asked for, as they stand up to its last day or today. */
async function draftOf(who: Who, asked: Asked): Promise<CommitteeReports["draft"]> {
  if (!asked.kind || !asked.from) return null;
  if (!kindsOf(who).includes(asked.kind)) throw notHere();
  const { from, to } = reportPeriod(asked.kind, asked.from);
  if (from > who.today) throw new RuleRefusal("committeeReports.refuseAhead", 422, undefined, "from");
  const asOf = earlier(to, who.today);
  const [figures, there] = await Promise.all([figuresFor(who, asked.kind, from, asOf), db.committeeReport.findFirst({ where: { schoolId: who.schoolId, kind: asked.kind, periodFrom: from }, select: { id: true } })]);
  return { kind: asked.kind, periodFrom: from, periodTo: to, asOf, figures: listed(figures), sent: there !== null };
}

export async function committeeReports(ctx: ActiveContext, asked: Asked = {}, now: Date = new Date()): Promise<CommitteeReports> {
  const who = await reader(ctx, now);
  const where = { schoolId: who.schoolId, kind: { in: kindsOf(who) } };
  const [rows, total, draft] = await Promise.all([db.committeeReport.findMany({ where, orderBy: [{ periodFrom: "desc" }, { kind: "asc" }, { id: "asc" }], take: REPORTS_LISTED, select: ROW }), db.committeeReport.count({ where }), draftOf(who, asked)]);
  return { kinds: kindsOf(who), items: await viewsOf(who, rows), total, draft };
}

/** The first day of the next report of a kind: the day after the last one recorded; null where none is. */
export function nextFrom(items: readonly CommitteeReportView[], kind: string): string | null {
  const last = items.filter((r) => r.kind === kind).map((r) => r.periodTo).sort().at(-1);
  return last ? addDaysToKey(last, 1) : null;
}

const lock = (tx: Tx, schoolId: string) => tx.$queryRaw`SELECT 1 FROM PG_ADVISORY_XACT_LOCK(HASHTEXT(${`committee-reports:${schoolId}`}))`;

/** Records that a report went out, or with `seen` corrects the day, the addressee or the paper; its counts stay as they were sent. */
export async function saveCommitteeReport(ctx: ActiveContext, input: CommitteeReportSave, now: Date = new Date()): Promise<CommitteeReportView> {
  const who = await reader(ctx, now);
  if (!kindsOf(who).includes(input.kind)) throw notHere();
  const { from, to } = reportPeriod(input.kind, input.periodFrom);
  if (from > who.today) throw new RuleRefusal("committeeReports.refuseAhead", 422, undefined, "periodFrom");
  if (input.sentOn < from || input.sentOn > who.today) throw new RuleRefusal("committeeReports.refuseSentOn", 422, undefined, "sentOn");
  // Counted before the lock is taken: who may see a case is never asked inside a transaction (cases/access.ts).
  const figures = input.seen ? null : await figuresFor(who, input.kind, from, earlier(to, input.sentOn));
  const upload = { schoolId: who.schoolId, userId: who.userId, membershipId: ctx.membershipId! };
  const done = await db.$tenantTransaction(async (raw) => {
    const tx = raw as Tx;
    await lock(tx, who.schoolId);
    const was = await tx.committeeReport.findFirst({ where: { schoolId: who.schoolId, kind: input.kind, periodFrom: from }, select: ROW });
    const facts = { sentOn: input.sentOn, sentTo: input.sentTo };
    const another = was !== null && input.fileId !== undefined && input.fileId !== was.fileId;
    if (was && was.sentOn === facts.sentOn && was.sentTo === facts.sentTo && (!another || (!input.seen && was.byUserId === who.userId))) return { row: was, drop: null };
    if (was) {
      if (!input.seen) throw new RuleRefusal("committeeReports.refuseThere", 409, undefined, "periodFrom");
      if (versionOf(was) !== input.seen) throw new RuleRefusal("committeeReports.refuseChanged", 409);
      const fileId = another ? (input.fileId ? await takeOwnUpload(upload, input.fileId, null, tx) : null) : was.fileId;
      const row = await tx.committeeReport.update({ where: { id: was.id }, data: { ...facts, fileId }, select: ROW });
      await audit({ schoolId: who.schoolId, actorUserId: who.userId, action: "committeeReport.change", targetType: "CommitteeReport", targetId: was.id, meta: { kind: was.kind, periodFrom: was.periodFrom, sentOnBefore: was.sentOn, sentToBefore: was.sentTo, ...(another ? { paper: true } : {}) } }, tx);
      return { row, drop: another ? was.fileId : null };
    }
    if (input.seen || !figures) throw new RuleRefusal("committeeReports.refuseChanged", 409);
    if (await tx.committeeReport.findFirst({ where: { schoolId: who.schoolId, kind: input.kind, periodFrom: { lte: to }, periodTo: { gte: from } }, select: { id: true } })) throw new RuleRefusal("committeeReports.refuseOverlap", 409, undefined, "periodFrom");
    const fileId = input.fileId ? await takeOwnUpload(upload, input.fileId, null, tx) : null;
    const row = await tx.committeeReport.create({ data: { schoolId: who.schoolId, kind: input.kind, periodFrom: from, periodTo: to, ...facts, figuresJson: JSON.stringify(figures), fileId, byUserId: who.userId }, select: ROW });
    await audit({ schoolId: who.schoolId, actorUserId: who.userId, action: "committeeReport.add", targetType: "CommitteeReport", targetId: row.id, meta: { kind: row.kind, periodFrom: from, periodTo: to, sentOn: row.sentOn } }, tx);
    return { row, drop: null };
  });
  if (done.drop) await deleteStoredFile(done.drop).catch(() => undefined);
  return (await viewsOf(who, [done.row]))[0]!;
}

async function reportHere(who: Who, id: string): Promise<Row> {
  const row = await db.committeeReport.findFirst({ where: { id, schoolId: who.schoolId, kind: { in: kindsOf(who) } }, select: ROW });
  if (!row) throw notHere();
  return row;
}

/** Takes off a report recorded for the wrong period; the log keeps which one it was. */
export async function removeCommitteeReport(ctx: ActiveContext, id: string, now: Date = new Date()): Promise<void> {
  const who = await reader(ctx, now);
  await reportHere(who, id);
  const gone = await db.$tenantTransaction(async (raw) => {
    const tx = raw as Tx;
    await lock(tx, who.schoolId);
    const was = await tx.committeeReport.findFirst({ where: { id, schoolId: who.schoolId }, select: ROW });
    if (!was) return null;
    await tx.committeeReport.delete({ where: { id: was.id } });
    await audit({ schoolId: who.schoolId, actorUserId: who.userId, action: "committeeReport.remove", targetType: "CommitteeReport", targetId: was.id, meta: { kind: was.kind, periodFrom: was.periodFrom, periodTo: was.periodTo, sentOn: was.sentOn, sentTo: was.sentTo } }, tx);
    return was;
  });
  if (gone?.fileId) await deleteStoredFile(gone.fileId).catch(() => undefined);
}

/** The copy sent or the acknowledgement, at this door alone (lib/files.ts refuses it to everybody). */
export async function committeeReportPaper(ctx: ActiveContext, id: string, now: Date = new Date()) {
  const who = await reader(ctx, now);
  const row = await reportHere(who, id);
  const file = row.fileId && !(await coversOwnCase(who, [row]))(row) ? await readStoredFile(row.fileId) : null;
  if (!file) throw notHere();
  return file;
}

/** The counts of a period as a sheet to send, in one of the three languages. */
export async function committeeReportSheet(ctx: ActiveContext, asked: Required<Asked>, locale: Locale, now: Date = new Date()): Promise<Buffer> {
  const who = await reader(ctx, now);
  const d = (await draftOf(who, asked))!;
  const college = await db.school.findUniqueOrThrow({ where: { id: who.schoolId }, select: { name: true, addressLine: true, city: true, region: true, postalCode: true } });
  const t = translator(locale);
  const day = (key: string) => formatDateKey(key, { day: "numeric", month: "long", year: "numeric" }, locale);
  return drawSheet({
    fileTitle: d.periodFrom,
    college: college.name,
    address: [college.addressLine, college.city, college.region, college.postalCode].filter(Boolean).join(", "),
    title: t(`committeeReports.sheet.${d.kind}` as TranslationKey),
    facts: [[t("committeeReports.period"), t("committeeReports.fromTo", { from: day(d.periodFrom), to: day(d.periodTo) })], [t("casePapers.yearAsOf"), day(d.asOf)]],
    sections: [{ table: { head: ["", t("committeeReports.number")], rows: d.figures.map((f) => [figureWord(t, f.code), String(f.n)]) } }, { paragraphs: [t(d.kind === "ICC_YEARLY" ? "committeeReports.noteIcc" : "committeeReports.noteRagging")] }],
    sign: [t("casePapers.signName")],
    footer: t("casePapers.yearFooter"),
    pageOf: (page, pages) => t("casePapers.pageOf", { page, pages }),
  });
}

/* --------------------------------------------- the reminder before 30 June */

/** The internal committee's report of the year before is asked for by 30 June (AICTE's handbook 2024-27, clause 6.48(g)): told from the first of June, and once more in the last week. */
const LAST_WEEK = "06-24";
export type ReportReminders = { colleges: number; reminded: number; people: number; failed?: number };

/** The job committees:remind, each morning. A college that has recorded the report is told nothing, and each of the two notices goes out once however often the job runs. */
export async function remindCommitteeReports(now: Date = new Date(), scope: { schoolIds?: string[] } = {}): Promise<ReportReminders> {
  const colleges = await db.school.findMany({ where: { kind: { in: [...COLLEGE_KINDS] }, removedAt: null, ...(scope.schoolIds ? { id: { in: scope.schoolIds } } : { isTestFixture: false }) }, orderBy: { id: "asc" }, select: { id: true, timezone: true } });
  const out: ReportReminders = { colleges: colleges.length, reminded: 0, people: 0 };
  const failed = await eachCollege("committees:remind", colleges, async ({ id: schoolId, timezone }) => {
    const today = todayKey(safeTimeZone(timezone), now);
    if (today.slice(5, 7) !== "06") return;
    const year = Number(today.slice(0, 4)) - 1;
    const last = today.slice(5) >= LAST_WEEK;
    if (await db.committeeReport.findFirst({ where: { schoolId, kind: "ICC_YEARLY", periodFrom: `${year}-01-01` }, select: { id: true } })) return;
    const told = { action: "committeeReport.remind", targetType: "School", targetId: `${schoolId}:${year}:${last ? "last" : "first"}` };
    const claimed = await db.$tenantTransaction(async (raw) => {
      const tx = raw as Tx;
      await lock(tx, schoolId);
      if (await tx.auditLog.findFirst({ where: { schoolId, ...told }, select: { id: true } })) return false;
      await audit({ schoolId, actorUserId: null, ...told, meta: { kind: "ICC_YEARLY", year }, withoutAddress: true }, tx);
      return true;
    });
    if (!claimed) return;
    // Whoever reads those figures and may record the report (`yearlyKinds`).
    const roles = ["PRINCIPAL", ...((await officeStandsIn(schoolId, "ICC")) ? ["ADMIN"] : [])];
    const posts = await db.membership.findMany({ where: { schoolId, status: "ACTIVE", leftAt: null, role: { in: roles } }, select: { userId: true } });
    const people = new Set([...(await sittingMembers(schoolId, "ICC", now)).map((m) => m.userId), ...posts.map((p) => p.userId)]);
    for (const userId of people) {
      await notify({ userId, schoolId, kind: "SYSTEM", titleKey: last ? "committeeReports.remindLast" : "committeeReports.remindFirst", titleVars: { year }, bodyKey: "committeeReports.remindBody", url: `/cases/report/sent?kind=ICC_YEARLY&from=${year}-01-01` })
        .then(() => (out.people += 1))
        .catch((error) => console.error("[committees:remind] notify", error instanceof Error ? error.name : "unknown"));
    }
    out.reminded += 1;
  });
  return failed ? { ...out, failed } : out;
}
