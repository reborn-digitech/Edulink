import "server-only";
import { academicYearOf, academicYearWindow, ANNUAL_REPORT_KIND, goalTargetsSchema, QUALITY_REVIEW_KIND, type AnnualPart, type AnnualPartSave, type AnnualReport, type AnnualReportSave, type DepartmentReport } from "@edulink/contracts";
import { formatPaise } from "@edulink/i18n";
import { oneBreak, POINT_READERS, POINT_WRITERS } from "./approval-points";
import { audit } from "./audit";
import { dateKeyInZone, formatDateKey, todayKey } from "./dates";
import { db } from "./db";
import { LEAST_IN_GROUP } from "./exam-analysis-access";
import { translator, type Translate, type TranslationKey } from "./i18n/dictionary";
import type { Locale } from "./i18n/locales";
import { getLocale, getT } from "./i18n/server";
import { iqacActor } from "./iqac";
import { eventCount } from "./iqac-facts/activities";
import { yearLabel, type FilingDocument } from "./iqac-filings";
import { readJson } from "./json";
import { noticeDate } from "./notice-dates";
import { notify } from "./notify";
import { actionsOfDepartments, hashOf, inTx, plansOf, tellDesk, zoneOf } from "./quality-plan";
import { RuleRefusal } from "./rule-refusal";
import { isBookOrPaper } from "./research-items";
import type { ActiveContext } from "./session";
import { AccessError } from "./tenancy";

/**
 * THE ANNUAL REPORT FROM THE DEPARTMENTS' PARTS (MONEY-29, 29 December 2026). The quality desk asks for the parts by a day,
 * each head writes the own department's and sends it, and the report joins them with the year's figures, which are those
 * the yearly report to NAAC, the examination cell, the registers and the accounts already count: nothing is counted anew
 * here. The figures are read when the report is opened or printed; closing it ends the writing and freezes no figure.
 */
type Tx = typeof db;
type College = { partsDueOn: string | null; closedAt: string | null; foreword: string };
type Part = { text: string; sentAt: string | null; byUserId: string };
const HEAD_PAGE = "/hod/annual-report";
const DESK_PAGE = "/iqac/plan/annual";
const YEARS_BACK = 5;

const keyOf = (schoolId: string, year: number, departmentId = "") => ({ schoolId, kind: ANNUAL_REPORT_KIND, year, departmentId });
const readCollege = (raw: string | null | undefined): College => {
  const w = readJson<Partial<College>>(raw ?? "{}", {});
  return { partsDueOn: w.partsDueOn ?? null, closedAt: w.closedAt ?? null, foreword: w.foreword ?? "" };
};
const readPart = (raw: string | null | undefined): Part => {
  const w = readJson<Partial<Part>>(raw ?? "{}", {});
  return { text: w.text ?? "", sentAt: w.sentAt ?? null, byUserId: w.byUserId ?? "" };
};
const collegeVersion = (c: College) => hashOf([c.partsDueOn, c.foreword]);
const partVersion = (p: Part) => hashOf([p.text, p.sentAt]);
const lock = (tx: Tx, schoolId: string) => tx.$queryRaw`SELECT 1 FROM PG_ADVISORY_XACT_LOCK(HASHTEXT(${`annual-report:${schoolId}`}))`;
const collegeRow = async (client: Pick<Tx, "filingWorksheet">, schoolId: string, year: number) => readCollege((await client.filingWorksheet.findUnique({ where: { schoolId_kind_year_departmentId: keyOf(schoolId, year) }, select: { itemsJson: true } }))?.itemsJson);

/** Every department with its head, where one is on the staff. */
export async function departmentsWithHeads(schoolId: string): Promise<{ id: string; name: string; head: { membershipId: string; userId: string; name: string } | null }[]> {
  const departments = await db.department.findMany({ where: { schoolId }, orderBy: [{ name: "asc" }, { id: "asc" }], select: { id: true, name: true, hodMembershipId: true } });
  const heads = await db.membership.findMany({ where: { schoolId, id: { in: departments.flatMap((d) => d.hodMembershipId ?? []) }, status: "ACTIVE", leftAt: null, role: "HOD", user: { disabledAt: null } }, select: { id: true, userId: true, user: { select: { name: true, preferredName: true } } } });
  const of = new Map(heads.map((h) => [h.id, { membershipId: h.id, userId: h.userId, name: h.user.preferredName ?? h.user.name }]));
  return departments.map((d) => ({ id: d.id, name: d.name, head: (d.hodMembershipId && of.get(d.hodMembershipId)) || null }));
}

/** The years offered, and the one to open: as asked, else the newest report that is still open, else the last year that is over. */
async function yearsOf(schoolId: string, thisYear: number, asked?: number): Promise<{ year: number; years: number[] }> {
  const rows = await db.filingWorksheet.findMany({ where: { schoolId, kind: ANNUAL_REPORT_KIND, departmentId: "" }, orderBy: { year: "desc" }, select: { year: true, itemsJson: true } });
  const open = rows.find((r) => !readCollege(r.itemsJson).closedAt)?.year;
  const year = Math.min(asked ?? open ?? thisYear - 1, thisYear);
  return { year, years: [...new Set([...Array.from({ length: YEARS_BACK + 1 }, (_, i) => thisYear - i), ...rows.map((r) => r.year), year])].sort((a, b) => b - a) };
}

/** Who may write a department's part: its head, and the desk only where it has none, so that no department is left without a writer. */
const writes = (d: { role: string; membershipId: string }, head: { membershipId: string } | null): boolean => (head ? head.membershipId === d.membershipId : (POINT_WRITERS as readonly string[]).includes(d.role));

async function partsOf(d: { schoolId: string; role: string; membershipId: string }, year: number, zone: string, open: boolean, only?: readonly string[]): Promise<AnnualPart[]> {
  const [departments, rows] = await Promise.all([departmentsWithHeads(d.schoolId), db.filingWorksheet.findMany({ where: { schoolId: d.schoolId, kind: ANNUAL_REPORT_KIND, year, departmentId: { not: "" } }, select: { departmentId: true, itemsJson: true } })]);
  const stored = new Map(rows.map((r) => [r.departmentId, readPart(r.itemsJson)]));
  const by = new Map((await db.user.findMany({ where: { id: { in: [...stored.values()].map((p) => p.byUserId) } }, select: { id: true, name: true, preferredName: true } })).map((u) => [u.id, u.preferredName ?? u.name]));
  return departments.filter((x) => !only || only.includes(x.id)).map((x) => {
    const p = stored.get(x.id) ?? readPart(null);
    const mine = writes(d, x.head);
    return { departmentId: x.id, departmentName: x.name, headName: x.head?.name ?? null, text: p.sentAt || mine ? p.text : "", canWrite: mine && open, started: p.text !== "", sentOn: p.sentAt ? dateKeyInZone(new Date(p.sentAt), zone) : null, byName: by.get(p.byUserId) ?? null, version: partVersion(p) };
  });
}

export async function annualReport(ctx: ActiveContext, asked: { year?: number } = {}): Promise<AnnualReport> {
  const [t, locale] = await Promise.all([getT(), getLocale()]);
  return reportIn(ctx, asked, t, locale);
}
async function reportIn(ctx: ActiveContext, asked: { year?: number }, t: Translate, locale: Locale): Promise<AnnualReport> {
  const d = await iqacActor(ctx, POINT_READERS);
  const zone = await zoneOf(d.schoolId);
  const { year, years } = await yearsOf(d.schoolId, academicYearOf(todayKey(zone)), asked.year);
  const college = await collegeRow(db, d.schoolId, year);
  const [parts, figures] = await Promise.all([partsOf(d, year, zone, !college.closedAt), figuresOf(d.schoolId, year, t, locale)]);
  return { canWrite: (POINT_WRITERS as readonly string[]).includes(d.role), year, years, partsDueOn: college.partsDueOn, closedOn: college.closedAt ? dateKeyInZone(new Date(college.closedAt), zone) : null, foreword: college.foreword, version: collegeVersion(college), parts, figures };
}

/** For a head: the parts of the departments they head, with their goals and findings. */
export async function departmentReport(ctx: ActiveContext, asked: { year?: number } = {}): Promise<DepartmentReport> {
  const d = await iqacActor(ctx, ["HOD"]);
  const zone = await zoneOf(d.schoolId);
  const { year, years } = await yearsOf(d.schoolId, academicYearOf(todayKey(zone)), asked.year);
  const [college, headed] = await Promise.all([collegeRow(db, d.schoolId, year), db.department.findMany({ where: { schoolId: d.schoolId, hodMembershipId: d.membershipId }, select: { id: true } })]);
  const mine = headed.map((x) => x.id);
  return { year, years, partsDueOn: college.partsDueOn, closedOn: college.closedAt ? dateKeyInZone(new Date(college.closedAt), zone) : null, parts: await partsOf(d, year, zone, !college.closedAt, mine), actions: await actionsOfDepartments(d.schoolId, mine) };
}

/** One department's part as its writer has it, after a save. */
export async function annualPart(ctx: ActiveContext, year: number, departmentId: string): Promise<AnnualPart> {
  const d = await iqacActor(ctx, ["HOD", ...POINT_WRITERS]);
  const [zone, college] = await Promise.all([zoneOf(d.schoolId), collegeRow(db, d.schoolId, year)]);
  const [part] = await partsOf(d, year, zone, !college.closedAt, [departmentId]);
  if (!part) throw new AccessError("access.entryNotFound", "NOT_FOUND");
  return part;
}

/* Writing -------------------------------------------------------------------------- */

/** The day asked for and the foreword. A new day is told at once to every head whose part is not sent. */
export async function saveAnnualReport(ctx: ActiveContext, input: AnnualReportSave): Promise<{ changed: boolean; told: number }> {
  const d = await iqacActor(ctx, POINT_WRITERS);
  const today = todayKey(await zoneOf(d.schoolId));
  if (input.year > academicYearOf(today)) throw new RuleRefusal("qualityPlan.refuseLaterYear", 422, undefined, "year");
  const key = keyOf(d.schoolId, input.year);
  const out = await inTx(async (tx) => {
    await lock(tx, d.schoolId);
    const was = await collegeRow(tx, d.schoolId, input.year);
    const next: College = { ...was, partsDueOn: input.partsDueOn, foreword: oneBreak(input.foreword) };
    if (collegeVersion(was) === collegeVersion(next)) return { changed: false, newDay: false };
    if (was.closedAt) throw new RuleRefusal("qualityPlan.refuseReportClosed", 409);
    if (collegeVersion(was) !== input.version) throw new RuleRefusal("qualityPlan.refuseChanged", 409);
    const newDay = next.partsDueOn !== was.partsDueOn && next.partsDueOn !== null;
    if (newDay && next.partsDueOn! < today) throw new RuleRefusal("qualityPlan.refusePastDay", 422, undefined, "partsDueOn");
    const itemsJson = JSON.stringify(next);
    await tx.filingWorksheet.upsert({ where: { schoolId_kind_year_departmentId: key }, create: { ...key, itemsJson, updatedByUserId: d.userId }, update: { itemsJson, updatedByUserId: d.userId } });
    await audit({ schoolId: d.schoolId, actorUserId: d.userId, action: "annual.report.save", targetType: "FilingWorksheet", targetId: `${ANNUAL_REPORT_KIND}:${input.year}`, meta: { year: input.year, partsDueOn: next.partsDueOn } }, tx);
    return { changed: true, newDay };
  });
  if (!out.newDay) return { changed: out.changed, told: 0 };
  const waiting = await unsentHeads(d.schoolId, input.year);
  for (const userId of waiting) await notify({ userId, schoolId: d.schoolId, kind: "SYSTEM", titleKey: "qualityPlan.notifPart", titleVars: { year: yearLabel(input.year) }, bodyKey: "qualityPlan.notifPartBody", bodyVars: { date: noticeDate(input.partsDueOn!, "plain") }, url: `${HEAD_PAGE}?year=${input.year}` }).catch((error) => console.error("[annual-report] notice", error instanceof Error ? error.name : "failed"));
  return { changed: true, told: waiting.length };
}

/** The departments whose part is not sent, by department. */
export async function unsentParts(schoolId: string, year: number) {
  const [departments, rows] = await Promise.all([departmentsWithHeads(schoolId), db.filingWorksheet.findMany({ where: { schoolId, kind: ANNUAL_REPORT_KIND, year, departmentId: { not: "" } }, select: { departmentId: true, itemsJson: true } })]);
  const sent = new Set(rows.filter((r) => readPart(r.itemsJson).sentAt).map((r) => r.departmentId));
  return departments.filter((x) => !sent.has(x.id));
}
const unsentHeads = async (schoolId: string, year: number): Promise<string[]> => [...new Set((await unsentParts(schoolId, year)).flatMap((x) => (x.head ? [x.head.userId] : [])))];
/** The reports still open whose parts are asked for by a day, for the morning's reminders. */
export async function openReports(schoolId: string): Promise<{ year: number; partsDueOn: string }[]> {
  const rows = await db.filingWorksheet.findMany({ where: { schoolId, kind: ANNUAL_REPORT_KIND, departmentId: "" }, orderBy: { year: "asc" }, select: { year: true, itemsJson: true } });
  return rows.flatMap((r) => { const c = readCollege(r.itemsJson); return c.partsDueOn && !c.closedAt ? [{ year: r.year, partsDueOn: c.partsDueOn }] : []; });
}

/** Closed: nobody writes a part or the foreword any more; opened again, they do. */
export async function closeAnnualReport(ctx: ActiveContext, year: number, closed: boolean): Promise<void> {
  const d = await iqacActor(ctx, POINT_WRITERS);
  const key = keyOf(d.schoolId, year);
  await inTx(async (tx) => {
    await lock(tx, d.schoolId);
    const was = await tx.filingWorksheet.findUnique({ where: { schoolId_kind_year_departmentId: key }, select: { itemsJson: true } });
    if (!was) throw new AccessError("access.entryNotFound", "NOT_FOUND");
    const now = readCollege(was.itemsJson);
    if (Boolean(now.closedAt) === closed) return;
    await tx.filingWorksheet.update({ where: { schoolId_kind_year_departmentId: key }, data: { itemsJson: JSON.stringify({ ...now, closedAt: closed ? new Date().toISOString() : null }), updatedByUserId: d.userId } });
    await audit({ schoolId: d.schoolId, actorUserId: d.userId, action: closed ? "annual.report.close" : "annual.report.open", targetType: "FilingWorksheet", targetId: `${ANNUAL_REPORT_KIND}:${year}`, meta: { year } }, tx);
  });
}

/** A department's part: kept as a draft, or sent. Written before the college has asked for it too, as a head may begin early. */
export async function saveAnnualPart(ctx: ActiveContext, input: AnnualPartSave): Promise<{ changed: boolean; sent: boolean }> {
  const d = await iqacActor(ctx, ["HOD", ...POINT_WRITERS]);
  const today = todayKey(await zoneOf(d.schoolId));
  if (input.year > academicYearOf(today)) throw new RuleRefusal("qualityPlan.refuseLaterYear", 422, undefined, "year");
  const department = (await departmentsWithHeads(d.schoolId)).find((x) => x.id === input.departmentId);
  if (!department || (d.role === "HOD" && department.head?.membershipId !== d.membershipId)) throw new AccessError("access.entryNotFound", "NOT_FOUND");
  if (!writes(d, department.head)) throw new RuleRefusal("qualityPlan.refuseHeadWrites", 409);
  const key = keyOf(d.schoolId, input.year, input.departmentId);
  const targetId = `${ANNUAL_REPORT_KIND}:${input.year}:${input.departmentId}`;
  const out = await inTx(async (tx) => {
    await lock(tx, d.schoolId);
    if ((await collegeRow(tx, d.schoolId, input.year)).closedAt) throw new RuleRefusal("qualityPlan.refuseReportClosed", 409);
    const row = await tx.filingWorksheet.findUnique({ where: { schoolId_kind_year_departmentId: key }, select: { itemsJson: true } });
    const was = readPart(row?.itemsJson);
    const text = oneBreak(input.text);
    if (was.text === text && Boolean(was.sentAt) === input.send) return { changed: false, first: false };
    if (partVersion(was) !== input.version) throw new RuleRefusal("qualityPlan.refuseChanged", 409);
    const itemsJson = JSON.stringify({ text, sentAt: input.send ? new Date().toISOString() : null, byUserId: d.userId } satisfies Part);
    await tx.filingWorksheet.upsert({ where: { schoolId_kind_year_departmentId: key }, create: { ...key, itemsJson, updatedByUserId: d.userId }, update: { itemsJson, updatedByUserId: d.userId } });
    const sentBefore = input.send && (await tx.auditLog.count({ where: { schoolId: d.schoolId, action: "annual.part.send", targetId } })) > 0;
    await audit({ schoolId: d.schoolId, actorUserId: d.userId, action: input.send ? "annual.part.send" : was.sentAt ? "annual.part.back" : "annual.part.save", targetType: "FilingWorksheet", targetId, meta: { year: input.year, departmentId: input.departmentId } }, tx);
    return { changed: true, first: input.send && !sentBefore };
  });
  // Told once a department: a part taken back and sent again stands on the page with its new day.
  if (out.first) await tellDesk(d.schoolId, { titleKey: "qualityPlan.notifPartSent", titleVars: { department: department.name }, bodyKey: "qualityPlan.notifPartSentBody", bodyVars: { year: yearLabel(input.year) } }, d.userId, `${DESK_PAGE}?year=${input.year}`);
  return { changed: out.changed, sent: input.send };
}

/* The year's figures ----------------------------------------------------------------- */

/** An examination qualified in and an award are a line each; of every other kind the lines of one event are one. */
const A_LINE_EACH = ["COMPETITIVE_EXAM", "STUDENT_AWARD", "EXTENSION_AWARD"];

async function figuresOf(schoolId: string, year: number, t: Translate, locale: Locale): Promise<AnnualReport["figures"]> {
  const [{ yearlyParts }, { resultsOfYears }, { financeOfYear }] = await Promise.all([import("./iqac-filings"), import("./final-year-results"), import("./accounts")]);
  const w = academicYearWindow(year);
  const [yearly, [results], money, events, research, plans] = await Promise.all([
    yearlyParts(schoolId, year),
    resultsOfYears(schoolId, [year]),
    financeOfYear(schoolId, yearLabel(year)),
    db.activity.findMany({ where: { schoolId, kind: { not: QUALITY_REVIEW_KIND }, at: { gte: w.from, lte: w.to } }, orderBy: [{ kind: "asc" }, { id: "asc" }], select: { kind: true, title: true, at: true, participants: true, theme: true, hours: true } }),
    db.researchItem.findMany({ where: { schoolId, year, retractedOn: null }, select: { kind: true, amountLakhs: true, detailJson: true } }),
    plansOf(schoolId),
  ]);
  const none = t("qualityPlan.notRecorded");
  const rupees = (paise: number) => (paise === 0 ? none : formatPaise(paise, locale));
  const kinds = [...new Set(events.map((e) => e.kind))];
  const papers = research.filter(isBookOrPaper).length;
  const plan = plans.find((p) => p.year <= year && p.toYear >= year);
  const goals = plan ? (await db.qualityAction.findMany({ where: { schoolId, source: "GOAL", year: plan.year }, orderBy: [{ title: "asc" }, { id: "asc" }], select: { title: true, targetsJson: true } })).flatMap((g) => { const said = goalTargetsSchema.safeParse(readJson<unknown>(g.targetsJson ?? "null", null)); const of = said.success ? said.data.years.find((y) => y.year === year) : undefined; return of && said.success ? [{ label: g.title, value: t(of.reached === null ? "qualityPlan.goalNotReached" : "qualityPlan.goalReached", { target: numberWords(of.target, locale), reached: numberWords(of.reached ?? 0, locale), unit: said.data.unit }) }] : []; }) : [];
  return [
    // The numbers of the yearly report to NAAC, under its own names: students, teachers, programmes, rooms and spending. The number of the form's question is left out here.
    { heading: t("qualityPlan.figuresCollege"), rows: yearly.view(t).profile.map((l) => ({ label: l.label.replace(/^\d+(\.\d+)*\s+/, ""), value: l.value })), notes: [t("qualityPlan.figuresCollegeNote")] },
    resultFigures(results!, t),
    {
      heading: t("qualityPlan.figuresEvents"),
      rows: [...kinds.map((k) => { const rows = events.filter((e) => e.kind === k); return { label: t(`iqac.activityKind.${k}` as TranslationKey), value: String(A_LINE_EACH.includes(k) ? rows.length : eventCount(rows)) }; }), ...(papers ? [{ label: t("qualityPlan.papersAndBooks"), value: String(papers) }] : [])],
      notes: [kinds.length + papers ? t("qualityPlan.figuresEventsNote") : none],
    },
    {
      heading: t("qualityPlan.figuresFinance"),
      rows: money ? [{ label: t("qualityPlan.feesFromFamilies"), value: rupees(money.feesCollectedPaise) }, { label: t("qualityPlan.scholarships"), value: rupees(money.scholarshipsDisbursedPaise) }, { label: t("qualityPlan.salaries"), value: rupees(money.salariesPaise) }, { label: t("qualityPlan.purchases"), value: rupees(money.purchasesPaise) }] : [],
      notes: [money ? t("qualityPlan.figuresFinanceNote") : none],
    },
    ...(goals.length ? [{ heading: t("qualityPlan.figuresGoals"), rows: goals, notes: [] }] : []),
  ];
}
/** Of a group under five the number who passed would say who did not. */
export function resultFigures(sat: { appeared: number; passed: number; heldBack: number }, t: Translate): AnnualReport["figures"][number] {
  const few = sat.appeared < LEAST_IN_GROUP;
  return {
    heading: t("qualityPlan.figuresResults"),
    rows: sat.appeared === 0 ? [] : [{ label: t("qualityPlan.appeared"), value: String(sat.appeared) }, { label: t("qualityPlan.passed"), value: few ? t("qualityPlan.passedHidden") : t("qualityPlan.passedOf", { n: sat.passed, percent: Math.round((sat.passed * 1000) / sat.appeared) / 10 }) }],
    notes: [...(sat.heldBack ? [sat.heldBack === 1 ? t("qualityPlan.heldBackOne") : t("qualityPlan.heldBack", { n: sat.heldBack })] : []), ...(sat.appeared === 0 ? [t("qualityPlan.notRecorded")] : few ? [t("qualityPlan.passedHiddenWhy", { n: LEAST_IN_GROUP })] : [])],
  };
}
const numberWords = (n: number, locale: Locale) => new Intl.NumberFormat(locale === "en" ? "en-IN" : `${locale}-IN-u-nu-latn`, { maximumFractionDigits: 2 }).format(n);

/* The paper ---------------------------------------------------------------------------- */

/** The report as one paper: the foreword, the year's figures, then each department's part as its head wrote it. In English; what was typed stands as it was typed. */
export async function annualReportFile(ctx: ActiveContext, asked: { year?: number }): Promise<{ filename: string; pdf: Buffer }> {
  const report = await reportIn(ctx, asked, translator("en", "COLLEGE"), "en");
  const school = (await db.school.findUniqueOrThrow({ where: { id: ctx.schoolId! }, select: { name: true } })).name;
  const { renderFilingPdf } = await import("./iqac-pdf");
  const pdf = await renderFilingPdf(annualDocument(report, school, todayKey(await zoneOf(ctx.schoolId!))));
  await audit({ schoolId: ctx.schoolId!, actorUserId: ctx.user.id, action: "annual.report.paper", targetType: "FilingWorksheet", targetId: `${ANNUAL_REPORT_KIND}:${report.year}`, meta: { year: report.year } });
  return { filename: `annual-report-${yearLabel(report.year)}.pdf`, pdf };
}
export function annualDocument(r: AnnualReport, school: string, today: string): FilingDocument {
  const t = translator("en", "COLLEGE");
  const sent = r.parts.filter((p) => p.sentOn);
  const missing = r.parts.filter((p) => !p.sentOn);
  return {
    title: t("qualityPlan.annualTitle"),
    subtitle: [school, yearLabel(r.year), ...(r.closedOn ? [] : [t("qualityPlan.draftAnnual")])].join(" · "),
    school,
    sections: [
      ...(r.foreword ? [{ heading: t("qualityPlan.foreword"), paragraphs: r.foreword.split(/\n{2,}/) }] : []),
      ...r.figures.map((f) => ({ heading: f.heading, ...(f.rows.length ? { rows: f.rows.map((x): [string, string] => [x.label, x.value]) } : {}), ...(f.notes.length ? { paragraphs: f.notes } : {}) })),
      ...sent.map((p) => ({ heading: p.departmentName, paragraphs: p.text.split(/\n{2,}/) })),
      ...(missing.length ? [{ heading: t("qualityPlan.partsMissing"), paragraphs: [missing.map((p) => p.departmentName).join("; ")] }] : []),
    ],
    footer: `${school} · ${t("qualityPlan.annualFooter", { date: formatDateKey(today, { day: "numeric", month: "long", year: "numeric" }, "en") })}`,
  };
}
