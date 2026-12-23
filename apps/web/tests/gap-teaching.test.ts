/**
 * Two faults of the practice-teaching desk (the college review of 22 December 2026), and the owner's answer to both the
 * same day, "Change both", which amends two limits kept on 14 November 2026.
 *
 * STREAMS-01: a posting that never happened kept adding weeks, blocked its days and could not be taken back, and the web
 * could correct nothing. STREAMS-02: every teacher-education course was held to the B.Ed.'s twenty weeks.
 *
 * Two ZZ colleges of this suite's own, made through the operator's createSchool and removed after by their ids.
 */
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { PrismaClient } from "@prisma/client";
import * as contracts from "@edulink/contracts";
import { createSession, getSession, type ActiveContext } from "@/lib/session";
import { __resetCookies, __setHeaders } from "./stubs/next-headers";
import { createSchool } from "@/lib/superuser";
import { setDuties } from "@/lib/duties";
import { FORM_IDLE } from "@/lib/form-state";
import { teachingPracticeSummary } from "@/lib/stream-summaries";
import * as practice from "@/lib/teaching-practice";
import { councilDocument } from "@/lib/council-filings";
import * as actions from "@/app/(app)/duties/actions";
import TeachingPracticePage from "@/app/(app)/duties/teaching-practice/page";

vi.mock("next/cache", () => ({ revalidatePath: () => undefined, revalidateTag: () => undefined }));
// The page's forms answer in place, with a toast (components/ui/action-form.tsx).
vi.mock("@/components/ui/toast", () => ({ useToast: () => ({ toast: () => "toast-id", dismiss: () => undefined }) }));

// The page is compiled here with the classic JSX runtime, which reads React from the global.
(globalThis as { React?: typeof React }).React = React;

const db = new PrismaClient();
const STAMP = Date.now();
const MAIL = (who: string) => `zz-gap-teaching-${who}-${STAMP}@test.invalid`;
const ids: Record<string, string> = {};
const operator = () => ({ user: { id: ids.operator, isSuperuser: true, email: MAIL("op") } }) as unknown as ActiveContext;
/** 22 December 2026, noon in India. */
const DEC_22 = new Date("2026-12-22T06:30:00Z");

async function as(who: string, role: string, schoolId = ids.A!): Promise<ActiveContext> {
  __resetCookies();
  __setHeaders({});
  await createSession(ids[who]!, { schoolId, role: role as never });
  return (await getSession())!;
}

const form = (fields: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.set(k, v);
  return f;
};

async function college(key: string): Promise<void> {
  const made = await createSchool(operator(), { contactEmail: MAIL(`contact-${key}`), timezone: "Asia/Kolkata", name: `ZZ Gap teaching ${key} College ${STAMP}`, kind: "COLLEGE", streams: ["EDUCATION"] });
  if (!made.ok) throw new Error(made.errorKey);
  ids[key] = made.schoolId;
  await db.school.update({ where: { id: made.schoolId }, data: { isTestFixture: true } });
  ids[`${key}dept`] = (await db.department.create({ data: { schoolId: made.schoolId, code: "EDU", name: "ZZ Gap Education" }, select: { id: true } })).id;
  ids[`${key}place`] = (await db.practiceSchool.create({ data: { schoolId: made.schoolId, name: "ZZ Gap Zilla Parishad School" }, select: { id: true } })).id;
}

async function person(who: string, role: string, schoolId = ids.A!): Promise<string> {
  ids[who] = (await db.user.create({ data: { name: `ZZ Gap ${who}`, email: MAIL(who) }, select: { id: true } })).id;
  return (ids[`${who}M`] = (await db.membership.create({ data: { userId: ids[who]!, schoolId, role, status: "ACTIVE" }, select: { id: true } })).id);
}

/** A programme with its scheme, and `count` students whose final year is 2026–27, each posted for the span given. */
async function programme(key: string, code: string, name: string, years: number, count: number, span?: [string, string]): Promise<string[]> {
  const schoolId = ids[key]!;
  const p = (await db.programme.create({ data: { schoolId, departmentId: ids[`${key}dept`]!, code, name, level: "UG", durationYears: years, intake: 100, regulator: "NCTE", stream: "EDUCATION" }, select: { id: true } })).id;
  const scheme = (await db.scheme.create({ data: { schoolId, programmeId: p, name: `${code} scheme`, effectiveYear: 2023 }, select: { id: true } })).id;
  const who = Array.from({ length: count }, (_, i) => `${key}-${code}-${i + 1}`);
  const users = await db.user.createManyAndReturn({ data: who.map((w) => ({ name: `ZZ Gap ${w}`, email: MAIL(w) })), select: { id: true } });
  const members = await db.membership.createManyAndReturn({ data: users.map((u) => ({ userId: u.id, schoolId, role: "STUDENT", status: "ACTIVE" })), select: { id: true } });
  await db.studentProgramme.createMany({ data: members.map((m) => ({ schoolId, studentMembershipId: m.id, programmeId: p, schemeId: scheme, entryYear: 2027 - years })) });
  if (span) await db.teachingPracticePosting.createMany({ data: members.map((m) => ({ schoolId, studentMembershipId: m.id, practiceSchoolId: ids[`${key}place`]!, fromKey: span[0], toKey: span[1], lessonsPlanned: 30 })) });
  return members.map((m) => m.id);
}

let students: string[] = [];

beforeAll(async () => {
  ids.operator = (await db.user.create({ data: { name: "ZZ Gap Operator", email: MAIL("op"), isSuperuser: true }, select: { id: true } })).id;
  await college("A");
  await college("B");
  await person("admin", "ADMIN");
  await person("principal", "PRINCIPAL");
  await person("coord", "FACULTY");
  await person("coord2", "FACULTY");
  await person("teacher", "FACULTY");
  await person("otherAdmin", "ADMIN", ids.B!);
  const office = await as("admin", "ADMIN");
  for (const who of ["coord", "coord2"]) await setDuties(office, ids[`${who}M`]!, ["PRACTICE_TEACHING_COORDINATOR"]);
  students = await programme("A", "BED", "B.Ed. (two-year)", 2, 5);
});

afterAll(async () => {
  __resetCookies();
  __setHeaders({});
  const schools = [ids.A, ids.B].filter((x): x is string => Boolean(x));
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
});

describe("STREAMS-01: a posting that never happened", () => {
  it("STREAMS-01: posted 1 July to 17 November 2026 and never went: once cancelled, 0 weeks and not meeting, and the days are free", async () => {
    const student = students[0]!;
    const coord = await as("coord", "FACULTY");
    const span = { studentMembershipId: student, practiceSchoolId: ids.Aplace!, from: "2026-07-01", to: "2026-11-17", lessonsPlanned: 30 };
    const posting = (await practice.savePracticePosting(coord, span)).id;
    const row = (s: Awaited<ReturnType<typeof teachingPracticeSummary>>) => s.perStudent.find((p) => p.studentMembershipId === student);
    expect(row(await teachingPracticeSummary(ids.A!, 2026, DEC_22))).toMatchObject({ weeks: 20, meets: true });

    // Nothing is cancelled without a reason.
    expect(await actions.cancelPracticePostingAction(FORM_IDLE, form({ postingId: posting, reason: "" }))).toMatchObject({ ok: false, field: "reason" });
    expect(await actions.cancelPracticePostingAction(FORM_IDLE, form({ postingId: posting, reason: "ZZ fell ill, never went" }))).toMatchObject({ ok: true });

    const after = await teachingPracticeSummary(ids.A!, 2026, DEC_22);
    expect(row(after)).toMatchObject({ weeks: 0, lessonsPlanned: 0, meets: false });
    expect(after).toMatchObject({ postings: 0, weeks: 0, lessonsPlanned: 0, meetingMinimum: 0 });
    expect(after.bySchool[0]).toMatchObject({ postings: 0, students: 0 });

    const desk = await practice.teachingPracticeDesk(coord);
    expect(desk.postings.find((p) => p.id === posting)).toMatchObject({ weeks: 0, cancelled: { byName: "ZZ Gap coord", reason: "ZZ fell ill, never went" } });
    expect(desk.schools[0]!.postings).toBe(0);
    const html = renderToStaticMarkup(await TeachingPracticePage({ searchParams: Promise.resolve({}) }));
    expect(html).toMatch(/Cancelled on .* by ZZ Gap coord\. Reason: ZZ fell ill, never went/);

    // Final: not cancelled twice, not corrected, no lesson under it; and its days take a new posting.
    await expect(practice.cancelPracticePosting(coord, posting, { reason: "again" })).rejects.toMatchObject({ key: "duties.teachingPractice.refuseCancelled", status: 409 });
    await expect(practice.savePracticePosting(coord, { id: posting, ...span })).rejects.toMatchObject({ key: "duties.teachingPractice.refuseCancelled", status: 409 });
    await expect(practice.addLessonObservation(coord, posting, { at: "2026-07-10", grade: "A", note: "" })).rejects.toMatchObject({ key: "duties.teachingPractice.refuseCancelled", status: 409 });
    await expect(practice.savePracticePosting(coord, span)).resolves.toMatchObject({ id: expect.any(String) });
    expect(await db.teachingPracticePosting.findUniqueOrThrow({ where: { id: posting }, select: { cancelledByUserId: true, cancelReason: true } })).toEqual({ cancelledByUserId: ids.coord, cancelReason: "ZZ fell ill, never went" });
    expect(await db.auditLog.count({ where: { schoolId: ids.A, action: "duties.teachingPractice.cancel", targetId: posting } })).toBe(1);
  });

  it("STREAMS-01: the web corrects a practice school and a posting, instead of adding a second one", async () => {
    const coord = await as("coord", "FACULTY");
    const place = (await practice.savePracticeSchool(coord, { name: "ZZ Gap Shcool", udise: null, contact: "" })).id;
    const posting = (await practice.savePracticePosting(coord, { studentMembershipId: students[1]!, practiceSchoolId: ids.Aplace!, from: "2026-07-01", to: "2026-07-28", lessonsPlanned: 5 })).id;
    const html = renderToStaticMarkup(await TeachingPracticePage({ searchParams: Promise.resolve({}) }));
    expect(html).toContain(`data-correct-posting="${posting}"`);
    expect(await actions.practiceSchoolAction(FORM_IDLE, form({ id: place, name: "ZZ Gap School", udise: "", contact: "ZZ Head" }))).toMatchObject({ ok: true });
    expect(await db.practiceSchool.findUniqueOrThrow({ where: { id: place }, select: { name: true, contact: true } })).toEqual({ name: "ZZ Gap School", contact: "ZZ Head" });
    expect(await actions.practicePostingAction(FORM_IDLE, form({ id: posting, studentMembershipId: students[1]!, practiceSchoolId: place, from: "2026-07-06", to: "2026-08-02", lessonsPlanned: "8" }))).toMatchObject({ ok: true });
    expect(await db.teachingPracticePosting.findMany({ where: { schoolId: ids.A, studentMembershipId: students[1]! }, select: { practiceSchoolId: true, fromKey: true, toKey: true, lessonsPlanned: true } })).toEqual([{ practiceSchoolId: place, fromKey: "2026-07-06", toKey: "2026-08-02", lessonsPlanned: 8 }]);
    // A student who has left keeps the posting, and it can still be put right; a new one for them is refused.
    await db.membership.update({ where: { id: students[1]! }, data: { leftAt: new Date("2026-11-01T00:00:00Z") } });
    await expect(practice.savePracticePosting(coord, { id: posting, studentMembershipId: students[1]!, practiceSchoolId: place, from: "2026-07-06", to: "2026-07-20", lessonsPlanned: 8 })).resolves.toEqual({ id: posting });
    await expect(practice.savePracticePosting(coord, { studentMembershipId: students[1]!, practiceSchoolId: place, from: "2026-09-01", to: "2026-09-20", lessonsPlanned: 8 })).rejects.toMatchObject({ key: "duties.teachingPractice.refuseStudent" });
  });

  it("STREAMS-01: a lesson given to the wrong student moves to the right one; its grade stays the observer's own", async () => {
    const coord = await as("coord", "FACULTY");
    const post = async (s: string) => (await practice.savePracticePosting(coord, { studentMembershipId: s, practiceSchoolId: ids.Aplace!, from: "2026-07-01", to: "2026-07-28", lessonsPlanned: 5 })).id;
    const wrong = await post(students[2]!);
    const right = await post(students[3]!);
    const lesson = (await practice.addLessonObservation(coord, wrong, { at: "2026-07-10", grade: "B", note: "ZZ clear" })).id;
    expect(await actions.lessonObservationAction(FORM_IDLE, form({ id: lesson, postingId: right, at: "2026-07-13", grade: "A", note: "ZZ clear" }))).toMatchObject({ ok: true });
    expect(await db.lessonObservation.findMany({ where: { postingId: { in: [wrong, right] } }, select: { id: true, postingId: true, at: true, grade: true } })).toEqual([{ id: lesson, postingId: right, at: "2026-07-13", grade: "A" }]);
    const s = await teachingPracticeSummary(ids.A!, 2026, DEC_22);
    expect(s.perStudent.find((p) => p.studentMembershipId === students[2])).toMatchObject({ lessonsObserved: 0 });
    expect(s.perStudent.find((p) => p.studentMembershipId === students[3])).toMatchObject({ lessonsObserved: 1 });
    // Another holder of the duty may move it, and may not re-grade it; the day must be one of the posting's.
    const second = await as("coord2", "FACULTY");
    await expect(practice.addLessonObservation(second, right, { id: lesson, at: "2026-07-13", grade: "D", note: "ZZ clear" })).rejects.toMatchObject({ key: "duties.teachingPractice.refuseOthersGrade", status: 409 });
    await expect(practice.addLessonObservation(second, wrong, { id: lesson, at: "2026-08-13", grade: "A", note: "ZZ clear" })).rejects.toMatchObject({ key: "duties.teachingPractice.refuseObservationDay" });
    await practice.addLessonObservation(second, wrong, { id: lesson, at: "2026-07-13", grade: "A", note: "ZZ clear" });
    expect(await db.lessonObservation.findUniqueOrThrow({ where: { id: lesson }, select: { postingId: true, observerMembershipId: true } })).toEqual({ postingId: wrong, observerMembershipId: ids.coordM });
    // Under a cancelled posting the lesson counts for nothing; it can still be given to the right student, and nobody is picked beforehand.
    await as("coord", "FACULTY");
    await practice.cancelPracticePosting(coord, wrong, { reason: "ZZ never went" });
    expect((await teachingPracticeSummary(ids.A!, 2026, DEC_22)).lessonsObserved).toBe(0);
    // The list of every posting is on the page for the one lesson that is open, not under each lesson.
    const plain = renderToStaticMarkup(await TeachingPracticePage({ searchParams: Promise.resolve({}) }));
    expect(plain).toContain(`href="/duties/teaching-practice?lesson=${lesson}#lesson-${lesson}"`);
    expect(plain).not.toContain("Whose lesson it was");
    const html = renderToStaticMarkup(await TeachingPracticePage({ searchParams: Promise.resolve({ lesson }) }));
    expect(html.split("Whose lesson it was")).toHaveLength(2);
    const correcting = html.slice(html.indexOf(`name="id" value="${lesson}"`));
    expect(correcting.slice(0, correcting.indexOf("</select>"))).toContain('<option value="" selected="">Choose</option>');
    await practice.addLessonObservation(coord, right, { id: lesson, at: "2026-07-13", grade: "A", note: "ZZ clear" });
    expect((await teachingPracticeSummary(ids.A!, 2026, DEC_22)).lessonsObserved).toBe(1);
  });

  it("STREAMS-01: only those who may write postings may cancel one, at the door too", async () => {
    const { POST } = await import("@/app/api/v1/duties/teaching-practice/postings/[postingId]/cancel/route");
    const posting = (await practice.savePracticePosting(await as("admin", "ADMIN"), { studentMembershipId: students[4]!, practiceSchoolId: ids.Aplace!, from: "2026-07-01", to: "2026-07-28", lessonsPlanned: 5 })).id;
    const ask = (body: unknown) => POST(new Request("http://localhost/x", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }), { params: Promise.resolve({ postingId: posting }) });
    const reason = "ZZ not needed";
    await as("teacher", "FACULTY");
    expect((await ask({ reason })).status).toBe(403);
    await as("principal", "PRINCIPAL");
    expect((await ask({ reason })).status).toBe(403);
    await as("otherAdmin", "ADMIN", ids.B!);
    expect((await ask({ reason })).status).toBe(404);
    await as("admin", "ADMIN");
    expect((await ask({})).status).toBe(422);
    expect(await db.teachingPracticePosting.count({ where: { id: posting, cancelledAt: null } })).toBe(1);
    expect((await ask({ reason })).status).toBe(200);
    expect((await ask({ reason })).status).toBe(409);
  });
});

describe("STREAMS-02: each course is held to its own rule", () => {
  it("STREAMS-02: 50 B.Ed. students with 20 weeks and 20 M.Ed. students with 4 weeks are 70 of 70 on the return", async () => {
    await programme("B", "BED", "B.Ed. (two-year)", 2, 50, ["2026-07-01", "2026-11-17"]);
    await programme("B", "MED", "M.Ed.", 2, 20, ["2026-07-01", "2026-07-28"]);
    const built = await councilDocument(ids.B!, "NCTE_RETURN", 2026, null, { snapshot: "live" });
    const rows = built.document.sections.flatMap((s) => s.rows ?? []);
    expect(rows.find((r) => String(r[0]).startsWith("Final-year student teachers"))?.[1]).toBe("70 / 70");
    const byCourse = built.document.sections.find((s) => s.heading === contracts.FILING_TEXT.practiceByCourse)?.table?.rows;
    expect(byCourse).toEqual([
      ["BED B.Ed. (two-year)", 50, "20 weeks", "50 / 50", 0, "NCTE Regulations 2014, Appendix 4, school internship"],
      ["MED M.Ed.", 20, "4 weeks", "20 / 20", 0, "NCTE Regulations 2014, Appendix 5, field attachment"],
    ]);
  });

  it("STREAMS-02: 18 weeks meet the four-year course of 2021; the B.P.Ed. is asked lessons; a course that cannot be told is judged by nothing", async () => {
    const itep = await programme("B", "ITEP", "B.A. B.Ed. (Integrated Teacher Education Programme)", 4, 2);
    await db.teachingPracticePosting.createMany({ data: [["2026-07-01", "2026-11-03"], ["2026-07-01", "2026-10-27"]].map(([fromKey, toKey], i) => ({ schoolId: ids.B!, studentMembershipId: itep[i]!, practiceSchoolId: ids.Bplace!, fromKey: fromKey!, toKey: toKey! })) });
    const [bped] = await programme("B", "BPED", "B.P.Ed.", 2, 1, ["2026-07-01", "2026-07-28"]);
    const post = await db.teachingPracticePosting.findFirstOrThrow({ where: { studentMembershipId: bped! }, select: { id: true } });
    await db.lessonObservation.createMany({ data: Array.from({ length: 28 }, (_, i) => ({ schoolId: ids.B!, postingId: post.id, at: `2026-07-${String(i + 1).padStart(2, "0")}`, observerMembershipId: ids.otherAdminM!, grade: "B" })) });
    await programme("B", "BABED", "B.A. B.Ed. (four-year)", 4, 3);

    const s = await teachingPracticeSummary(ids.B!, 2026, DEC_22);
    const course = (code: string) => s.courses!.find((x) => x.programmeCode === code);
    expect(course("ITEP")).toMatchObject({ course: "ITEP_2021", minimumWeeks: 18, fieldWorkWeeks: 6, students: 2, meeting: 1 });
    expect(course("BPED")).toMatchObject({ course: "BPED", minimumWeeks: null, lessonsInSchools: 20, lessonsInCoaching: 10, students: 1, meeting: null, lessonsOnRecord: 28 });
    expect(course("BABED")).toMatchObject({ course: null, source: null, minimumWeeks: null, students: 3, meeting: null });
    // 76 final-year students; the B.P.Ed. student and the three of the unknown course are held to no weeks, so not called short.
    expect(s).toMatchObject({ students: 76, studentsJudged: 72, meetingMinimum: 71 });

    await as("otherAdmin", "ADMIN", ids.B!);
    const html = renderToStaticMarkup(await TeachingPracticePage({ searchParams: Promise.resolve({}) }));
    expect(html).toContain("71 / 72");
    expect(html).toContain("ZZ Gap B-BPED-1 28");
    expect(html).toContain("Lessons asked of each student: 30 (in schools 20, in sports coaching 10). No weeks are asked.");
    expect(html).toContain("do not say which course it is");
  });

  it("STREAMS-02: the course is told from the programme's code, name and length, or not at all", () => {
    const of = (code: string, name: string, durationYears: number, entry = 2025) => contracts.teacherCourseOf({ code, name, durationYears }, entry);
    expect(of("BED", "ZZ B Ed", 2)).toBe("BED");
    expect(of("X1", "Bachelor of Education", 2)).toBe("BED");
    expect(of("M.Ed.", "Master of Education", 2)).toBe("MED");
    expect(of("B.P.Ed", "Bachelor of Physical Education", 2)).toBe("BPED");
    expect(of("DELED", "D.El.Ed.", 2)).toBe("ELEMENTARY_DIPLOMA");
    expect(of("DPSE", "Diploma in Pre-School Education", 2)).toBe("PRESCHOOL_DIPLOMA");
    expect(of("BSCBED", "B.Sc. B.Ed.", 4, 2021)).toBe("INTEGRATED_2014");
    expect(of("BSCBED", "B.Sc. B.Ed.", 4, 2024)).toBeNull();
    // Courses with papers of their own that were not read, or a name that says two things or nothing.
    for (const [code, name, years] of [["BED", "B.Ed. (distance)", 2], ["BEDP", "B.Ed. part-time", 3], ["BEDMED", "B.Ed. M.Ed. (integrated)", 3], ["BED", "B.Ed. Special Education", 2], ["BED", "B.Ed.Spl.Ed. (ID)", 2], ["MPED", "M.P.Ed.", 2], ["BELED", "B.El.Ed.", 4], ["BED", "Teacher programme", 3], ["P1", "Teacher programme", 2]] as const) expect(of(code, name, years), `${code} ${name}`).toBeNull();
  });
});
