/**
 * Faults of the councils' returns and the quality desk's papers (the college review of 22 December 2026).
 *
 * COUNCIL-08: a mixed college's whole library was printed as its law library. COUNCIL-17: the teacher education return
 * printed departments where it asks for subjects, and any student could be given a practice place. EXTRA-Q02: the answers
 * of a report could change while it waited for the principal. NAAC-19: draft and returned yearly reports counted as filed.
 *
 * ZZ colleges of this suite's own, made through the operator's createSchool and removed after by their ids.
 */
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { PrismaClient } from "@prisma/client";
import { councilViewSchema, type CouncilView } from "@edulink/contracts";
import { en } from "@edulink/i18n/en";
import { createSession, getSession, type ActiveContext } from "@/lib/session";
import { __resetCookies, __setHeaders } from "./stubs/next-headers";
import { createSchool } from "@/lib/superuser";
import { setDuties } from "@/lib/duties";
import * as practice from "@/lib/teaching-practice";
import { councilDocument, councilView, saveWorksheet } from "@/lib/council-filings";
import * as council from "@/lib/council-filings";
import { buildFiling, generateFiling, signOffFiling, submitFiling, type FilingDocument } from "@/lib/iqac-filings";
import { translator } from "@/lib/i18n/dictionary";
import { CouncilWorksheet } from "@/components/iqac/council-worksheet";

vi.mock("next/cache", () => ({ revalidatePath: () => undefined, revalidateTag: () => undefined }));

// The page is compiled here with the classic JSX runtime, which reads React from the global.
(globalThis as { React?: typeof React }).React = React;

const db = new PrismaClient();
const STAMP = Date.now();
const YEAR = 2025;
const MAIL = (who: string) => `zz-gap-council-${who}-${STAMP}@test.invalid`;
const ids: Record<string, string> = {};
const operator = () => ({ user: { id: ids.operator, isSuperuser: true, email: MAIL("op") } }) as unknown as ActiveContext;

async function as(who: string, role: string, college: string): Promise<ActiveContext> {
  __resetCookies();
  __setHeaders({});
  await createSession(ids[who]!, { schoolId: ids[college]!, role: role as never });
  return (await getSession())!;
}

async function college(key: string, streams: string[]): Promise<void> {
  const made = await createSchool(operator(), { contactEmail: MAIL(`contact-${key}`), timezone: "Asia/Kolkata", name: `ZZ Gap council ${key} College ${STAMP}`, kind: "COLLEGE", streams: streams as never });
  if (!made.ok) throw new Error(made.errorKey);
  ids[key] = made.schoolId;
  await db.school.update({ where: { id: made.schoolId }, data: { isTestFixture: true } });
  for (const name of ["IQAC", "ACADEMICS"]) await db.schoolModule.upsert({ where: { schoolId_module: { schoolId: made.schoolId, module: name } }, create: { schoolId: made.schoolId, module: name }, update: {} });
}

async function person(who: string, role: string, college: string): Promise<string> {
  ids[who] = (await db.user.create({ data: { name: `ZZ Gap ${who}`, email: MAIL(who) }, select: { id: true } })).id;
  return (ids[`${who}M`] = (await db.membership.create({ data: { userId: ids[who]!, schoolId: ids[college]!, role, status: "ACTIVE" }, select: { id: true } })).id);
}

async function programme(college: string, dept: string, code: string, stream: string): Promise<void> {
  const schoolId = ids[college]!;
  ids[dept] ??= (await db.department.create({ data: { schoolId, code: dept, name: dept === "EDU" ? "Education" : `ZZ Gap ${dept}` }, select: { id: true } })).id;
  ids[code] = (await db.programme.create({ data: { schoolId, departmentId: ids[dept]!, code, name: `ZZ ${code}`, level: "UG", durationYears: 2, intake: 100, regulator: "UGC", stream }, select: { id: true } })).id;
  ids[`${code}scheme`] = (await db.scheme.create({ data: { schoolId, programmeId: ids[code]!, name: `${code} scheme`, effectiveYear: YEAR }, select: { id: true } })).id;
}

async function student(who: string, college: string, code: string): Promise<string> {
  const m = await person(who, "STUDENT", college);
  await db.studentProgramme.create({ data: { schoolId: ids[college]!, studentMembershipId: m, programmeId: ids[code]!, schemeId: ids[`${code}scheme`]!, entryYear: YEAR } });
  return m;
}

/** Titles and copies of one category. */
async function books(college: string, category: string, subject: string, volumes: number): Promise<void> {
  const schoolId = ids[college]!;
  const t = await db.libraryTitle.create({ data: { schoolId, title: `ZZ ${subject}`, subject, category }, select: { id: true } });
  await db.libraryCopy.createMany({ data: Array.from({ length: volumes }, (_, i) => ({ schoolId, titleId: t.id, accession: `ZZGC-${subject}-${i}` })) });
}

const section = (d: FilingDocument, heading: RegExp) => d.sections.find((s) => heading.test(s.heading));
const page = (view: CouncilView) => renderToStaticMarkup(CouncilWorksheet({ t: translator("en"), locale: "en", zone: "Asia/Kolkata", view, back: "/x" }));
const settled = (r: PromiseSettledResult<unknown>) => (r.status === "fulfilled" ? "done" : ((r.reason as { key?: string }).key ?? String(r.reason)));

beforeAll(async () => {
  ids.operator = (await db.user.create({ data: { name: "ZZ Gap Operator", email: MAIL("op"), isSuperuser: true }, select: { id: true } })).id;
  // A college of arts, commerce, law and teacher education; a college of law alone; a college of engineering.
  await college("mixed", ["ARTS", "COMMERCE", "LAW", "EDUCATION"]);
  await college("law", ["LAW"]);
  await college("eng", ["ENGINEERING"]);
  for (const c of ["mixed", "law", "eng"]) {
    await person(`${c}-admin`, "ADMIN", c);
    await person(`${c}-iqac`, "IQAC", c);
    await person(`${c}-principal`, "PRINCIPAL", c);
  }
  await programme("mixed", "ARTS", "BA", "ARTS");
  await programme("mixed", "LAWDEPT", "LLB", "LAW");
  await programme("mixed", "EDU", "BED", "EDUCATION");
  await programme("law", "LAWONLY", "LLB3", "LAW");
  await programme("eng", "MECH", "BE", "ENGINEERING");
  await books("mixed", "TEXTBOOK", "Economics", 12_000);
  await books("mixed", "REFERENCE", "Law", 3_000);
  await books("law", "TEXTBOOK", "Torts", 3_000);
}, 120_000);

afterAll(async () => {
  __resetCookies();
  __setHeaders({});
  const schools = [ids.mixed, ids.law, ids.eng].filter((x): x is string => Boolean(x));
  const users = (await db.user.findMany({ where: { email: { contains: `-${STAMP}@test.invalid` } }, select: { id: true } })).map((u) => u.id);
  if (schools.length) {
    await db.auditLog.deleteMany({ where: { OR: [{ schoolId: { in: schools } }, { targetId: { in: schools } }, { actorUserId: { in: users } }] } });
    await db.invite.deleteMany({ where: { schoolId: { in: schools } } });
    await db.school.deleteMany({ where: { id: { in: schools } } });
  }
  await db.session.deleteMany({ where: { userId: { in: users } } });
  await db.notification.deleteMany({ where: { userId: { in: users } } });
  await db.user.deleteMany({ where: { id: { in: users } } });
  await db.$disconnect();
}, 120_000);

describe("COUNCIL-08: the library of the law return", () => {
  it("COUNCIL-08: 12,000 volumes for arts and commerce and 3,000 for law are never printed as a law library of 15,000", async () => {
    const office = await as("mixed-admin", "ADMIN", "mixed");
    const view = await saveWorksheet(office, "BCI_RETURN", { year: YEAR, departmentId: null, items: [{ code: "LAW_LIBRARY", answer: "YES", score: null, note: "3,000 volumes for law" }] });
    expect(view.figures).not.toHaveProperty("volumes");
    expect(view.figures).toMatchObject({ collegeTitles: 2, collegeVolumes: 15_000 });
    const { document } = await councilDocument(ids.mixed!, "BCI_RETURN", YEAR, null);
    expect(section(document, /^Library holdings$/)).toBeUndefined();
    const library = section(document, /^Library of the whole college/)!;
    expect(library.rows).toEqual([["Titles", "2"], ["Volumes", "15000"], ["Law library with the minimum titles, journals and law reports", "Complied"], ["The college's own note on its law library", "3,000 volumes for law"]]);
    expect(library.paragraphs!.join(" ")).toContain("does not tell law books from the others");
    // The office is told where its own count goes, and the figure is named for what it is.
    const html = page(view);
    expect(html).toContain("Library volumes, whole college");
    expect(html).toContain("Law books are not told apart");
  });

  it("COUNCIL-08: a college that teaches law alone reads as it did", async () => {
    const view = await councilView(await as("law-admin", "ADMIN", "law"), "BCI_RETURN", { year: YEAR });
    expect(view.figures).toMatchObject({ titles: 1, volumes: 3_000 });
    const { document } = await councilDocument(ids.law!, "BCI_RETURN", YEAR, null);
    const library = section(document, /^Library holdings$/)!;
    expect(library).toEqual({ heading: "Library holdings", rows: [["Titles", "1"], ["Volumes", "3000"]], table: { head: ["Category", "Titles", "Volumes"], rows: [["TEXTBOOK", 1, 3_000]] } });
    expect(page(view)).not.toContain("Law books are not told apart");
  });
});

describe("COUNCIL-17: the teacher education return", () => {
  it("COUNCIL-17: sixteen teachers of one department are printed by the subject each was appointed for", async () => {
    const schoolId = ids.mixed!;
    const areas = [null, ...Array<string>(4).fill("FOUNDATIONS_OF_EDUCATION"), "MATHEMATICS", "MATHEMATICS", "SCIENCE", "SCIENCE", "SOCIAL_SCIENCE", "SOCIAL_SCIENCE", "ENGLISH", "REGIONAL_LANGUAGE", "HEALTH_PHYSICAL_EDUCATION", "PERFORMING_FINE_ARTS", "PERFORMING_FINE_ARTS"];
    for (const [i, appointedSubject] of areas.entries()) {
      const m = await person(`t${String(i).padStart(2, "0")}`, "FACULTY", "mixed");
      await db.departmentFaculty.create({ data: { schoolId, departmentId: ids.EDU!, membershipId: m } });
      await db.staffRecord.create({ data: { schoolId, membershipId: m, appointedSubject } });
    }
    const table = async () => section((await councilDocument(schoolId, "NCTE_RETURN", YEAR, null)).document, /^Teaching staff by subject$/)!.table!;
    const first = await table();
    expect(first.rows).toHaveLength(16);
    expect(first.rows.filter((r) => r[0] === "Education")).toHaveLength(0);
    expect(first.head[0]).toBe("Subject appointed for");
    const count = (subject: string) => first.rows.filter((r) => r[0] === subject).length;
    expect([count("Foundations of education"), count("Mathematics"), count("Health and physical education"), count("Performing and fine arts")]).toEqual([4, 2, 1, 2]);
    // The one with no subject on record is said to have none, and stands last.
    expect(first.rows.at(-1)).toEqual(["Not recorded in the platform", "ZZ Gap t00", "Not recorded in the platform", "Not recorded in the platform"]);

    // A return made keeps the subject it read (R-21); one made before the subject was kept reads the record.
    await generateFiling(await as("mixed-iqac", "IQAC", "mixed"), { kind: "NCTE_RETURN", year: YEAR, cycleId: null });
    await db.staffRecord.update({ where: { membershipId: ids.t05M! }, data: { appointedSubject: "PHYSICS" } });
    const of = (t: { rows: (string | number)[][] }, who: string) => t.rows.find((r) => r[1] === `ZZ Gap ${who}`)?.[0];
    expect(of(await table(), "t05")).toBe("Mathematics");
    const filing = await db.collegeFiling.findFirstOrThrow({ where: { schoolId, kind: "NCTE_RETURN", year: YEAR }, select: { id: true, snapshotJson: true } });
    const old = JSON.parse(filing.snapshotJson) as { teachers: Record<string, { subject?: unknown; designation: string | null }> };
    for (const t of Object.values(old.teachers)) delete t.subject;
    old.teachers[ids.t06M!]!.designation = "PROFESSOR";
    await db.collegeFiling.update({ where: { id: filing.id }, data: { snapshotJson: JSON.stringify(old) } });
    const before = await table();
    expect(of(before, "t05")).toBe("Physics");
    expect(before.rows.find((r) => r[1] === "ZZ Gap t06")).toEqual(["Mathematics", "ZZ Gap t06", "Professor", "Not recorded in the platform"]);
  });

  it("COUNCIL-17: a practice place goes to a student of a teacher-education programme alone", async () => {
    const future = await student("future-teacher", "mixed", "BED");
    const arts = await student("arts-student", "mixed", "BA");
    await person("coord", "FACULTY", "mixed");
    await setDuties(await as("mixed-admin", "ADMIN", "mixed"), ids.coordM!, ["PRACTICE_TEACHING_COORDINATOR"]);
    const coord = await as("coord", "FACULTY", "mixed");
    const place = (await practice.savePracticeSchool(coord, { name: "ZZ Gap Zilla Parishad School", udise: null, contact: "" })).id;
    const span = { practiceSchoolId: place, from: "2025-07-01", to: "2025-09-30", lessonsPlanned: 12 };
    await expect(practice.savePracticePosting(coord, { ...span, studentMembershipId: arts })).rejects.toMatchObject({ key: "duties.teachingPractice.refuseNotStudentTeacher", status: 422 });
    const own = (await practice.savePracticePosting(coord, { ...span, studentMembershipId: future })).id;
    await expect(practice.savePracticePosting(coord, { ...span, id: own, studentMembershipId: arts })).rejects.toMatchObject({ key: "duties.teachingPractice.refuseNotStudentTeacher" });
    expect((await councilDocument(ids.mixed!, "NCTE_RETURN", YEAR, null)).figures.postings).toBe(1);
  });
});

describe("EXTRA-Q02: the answers of a report that waits for the principal", () => {
  const MARKS: Record<string, number> = { "1": 60, "2": 120, "3.1": 5, "3.2": 50, "3.3": 50, "6": 15 }; // 300 in all
  const items = (marks: Record<string, number>) => Object.entries(marks).map(([code, score]) => ({ code, answer: null, score, note: "ZZ account" }));
  const save = (marks: Record<string, number>) => async () => saveWorksheet(await as("head", "HOD", "eng"), "NBA_SAR", { year: YEAR, departmentId: ids.MECH!, items: items(marks) });
  const make = async () => generateFiling(await as("eng-iqac", "IQAC", "eng"), { kind: "NBA_SAR", year: YEAR, cycleId: null, departmentId: ids.MECH! });
  const report = () => db.collegeFiling.findFirstOrThrow({ where: { schoolId: ids.eng!, kind: "NBA_SAR", year: YEAR }, select: { id: true, status: true, figuresJson: true } });
  const selfOnPaper = async () => (JSON.parse((await report()).figuresJson) as { selfMarks: number }).selfMarks;
  const view = async () => councilView(await as("head", "HOD", "eng"), "NBA_SAR", { year: YEAR, departmentId: ids.MECH! });

  beforeAll(async () => {
    const m = await person("head", "HOD", "eng");
    await db.department.update({ where: { id: ids.MECH! }, data: { hodMembershipId: m } });
  });

  it("EXTRA-Q02: 300 marks are sent; the head cannot raise an item from 5 to 15 until the principal returns it", async () => {
    await save(MARKS)();
    await make();
    const { id } = await report();
    await submitFiling(await as("eng-iqac", "IQAC", "eng"), id);
    await expect(save({ "3.1": 15 })()).rejects.toMatchObject({ key: "councilFilings.refuseWithPrincipal", status: 409 });
    const waiting = await view();
    expect(waiting).toMatchObject({ canEdit: false, signedOff: false, withPrincipal: true, total: { self: 300 } });
    expect(councilViewSchema.parse(waiting).withPrincipal).toBe(true);
    expect(page(waiting)).toContain(en.councilFilings.refuseWithPrincipal);

    // Returned, the answers open again; the paper is behind them, and is not sent until it is made again.
    await signOffFiling(await as("eng-principal", "PRINCIPAL", "eng"), id, { decision: "RETURN", note: "ZZ raise 3.1" });
    expect(await view()).toMatchObject({ canEdit: true, withPrincipal: false });
    await save({ "3.1": 15 })();
    await expect(submitFiling(await as("eng-iqac", "IQAC", "eng"), id)).rejects.toMatchObject({ key: "councilFilings.refuseOlderThanAnswers", status: 409 });
    expect((await report()).status).toBe("RETURNED");
    await make();
    await submitFiling(await as("eng-iqac", "IQAC", "eng"), id);
    await signOffFiling(await as("eng-principal", "PRINCIPAL", "eng"), id, { decision: "SIGN", note: "" });
    expect(await selfOnPaper()).toBe(310);
    expect(await view()).toMatchObject({ canEdit: false, signedOff: true, withPrincipal: false, total: { self: 310 } });
    await expect(save({ "3.1": 5 })()).rejects.toMatchObject({ key: "councilFilings.refuseSignedOff" });
  });

  it("EXTRA-Q02: a paper sent before the answers locked, and behind them now, is returned and not signed", async () => {
    const { id } = await report();
    await db.collegeFiling.update({ where: { id }, data: { status: "AWAITING_SIGNOFF", signedOffAt: null, signedOffByUserId: null, generatedAt: new Date("2026-06-01T00:00:00Z") } });
    const principal = await as("eng-principal", "PRINCIPAL", "eng");
    await expect(signOffFiling(principal, id, { decision: "SIGN", note: "" })).rejects.toMatchObject({ key: "councilFilings.refuseSignOlder", status: 409 });
    await signOffFiling(principal, id, { decision: "RETURN", note: "ZZ make it again" });
    expect((await report()).status).toBe("RETURNED");
  });

  it("EXTRA-Q02: saving and sending at the same moment never leave a sent paper behind its answers", async () => {
    const head = await as("head", "HOD", "eng");
    const desk = await as("eng-iqac", "IQAC", "eng");
    for (let i = 0; i < 6; i++) {
      const { id } = await report();
      await db.collegeFiling.update({ where: { id }, data: { status: "RETURNED" } });
      await generateFiling(desk, { kind: "NBA_SAR", year: YEAR, cycleId: null, departmentId: ids.MECH! });
      const outcome = (await Promise.allSettled([saveWorksheet(head, "NBA_SAR", { year: YEAR, departmentId: ids.MECH!, items: items({ "3.1": i + 1 }) }), submitFiling(desk, id)])).map(settled);
      expect([["done", "councilFilings.refuseOlderThanAnswers"], ["councilFilings.refuseWithPrincipal", "done"]]).toContainEqual(outcome);
    }
  });

  it("EXTRA-Q02: the same answers saved again after the report was made do not hold it back", async () => {
    const { id } = await report();
    await db.collegeFiling.update({ where: { id }, data: { status: "RETURNED" } });
    await save({ "3.1": 9 })();
    await make();
    await save({ "3.1": 9 })();
    await submitFiling(await as("eng-iqac", "IQAC", "eng"), id);
    expect((await report()).status).toBe("AWAITING_SIGNOFF");
  });

  it("EXTRA-Q02: the answers and the report are timed by one clock", async () => {
    const { id } = await report();
    await db.collegeFiling.update({ where: { id }, data: { status: "RETURNED" } });
    const head = await as("head", "HOD", "eng");
    const desk = await as("eng-iqac", "IQAC", "eng");
    // The walk of a college's years (scripts/zz-lifecycle.ts) saves, makes and sends with the process's clock set back.
    vi.useFakeTimers({ toFake: ["Date"], now: Date.now() - 3_600_000 });
    try {
      await saveWorksheet(head, "NBA_SAR", { year: YEAR, departmentId: ids.MECH!, items: items({ "3.1": 11 }) });
      vi.setSystemTime(Date.now() + 1_000);
      await generateFiling(desk, { kind: "NBA_SAR", year: YEAR, cycleId: null, departmentId: ids.MECH! });
      await submitFiling(desk, id);
    } finally {
      vi.useRealTimers();
    }
    expect((await report()).status).toBe("AWAITING_SIGNOFF");
  });

  it("EXTRA-Q02: the lock is one helper, which a return's other tables can use", async () => {
    const at = { schoolId: ids.eng!, kind: "NBA_SAR" as const, year: YEAR, departmentId: ids.MECH! };
    const { id } = await report();
    await db.collegeFiling.update({ where: { id }, data: { status: "RETURNED" } });
    expect(await council.withOpenReturn(at, async () => "written")).toBe("written");
    await db.collegeFiling.update({ where: { id }, data: { status: "AWAITING_SIGNOFF" } });
    await expect(council.withOpenReturn(at, async () => "written")).rejects.toMatchObject({ key: "councilFilings.refuseWithPrincipal" });
    // Another department's report, and another year's, stay open.
    expect(await council.withOpenReturn({ ...at, departmentId: "zz-other" }, async () => "written")).toBe("written");
    expect(await council.withOpenReturn({ ...at, year: YEAR - 1 }, async () => "written")).toBe("written");
  });
});

describe("NAAC-19: the yearly reports of an application", () => {
  it("NAAC-19: two reports filed and a draft for the third year are two reports filed", async () => {
    const report = (year: number, status: string) => db.collegeFiling.create({ data: { schoolId: ids.law!, kind: "AQAR", year, status, format: "PDF", body: "{}", hash: "zz", figuresJson: "{}" } });
    await report(2022, "FILED");
    await report(2023, "FILED");
    await report(2024, "DRAFT");
    await report(2021, "RETURNED");
    const paper = await buildFiling(ids.law!, "IIQA", YEAR, null);
    expect(paper.figures.aqarsFiled).toBe(2);
    expect(paper.body).toContain("2022-23; 2023-24");
    const line = (label: string) => paper.body.split("\r\n").find((l) => l.includes(label));
    expect(line("Years marked as filed")).toBe("Annual Quality Assurance Report,Years marked as filed,2022-23; 2023-24");
    expect(line("Of the last five years, not marked as filed")).toContain("2021-22; 2024-25; 2025-26");
    expect(paper.body).toContain("four yearly reports in a five-year cycle and six in a seven-year one");
  });
});
