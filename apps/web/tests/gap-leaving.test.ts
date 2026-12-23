/**
 * LEAVING A COLLEGE (gaps of the college side, 23 December 2026):
 *
 *   EXAM-12    the conduct, the destination and the note typed at the leaving never reached the leaving record, and no paper said whether the student was punished for ragging
 *   EXTRA-X09  undoing a leaving left the programme enrolment closed, so the student was billed for no later year
 *   EXTRA-X13  the leaving paper counted a school's register and report cards, which a college does not keep
 *   LEAVING-2  a college that began midway, or took a lateral entrant, could issue no provisional certificate at all
 *   LEAVING-3  a student who left, had the deposit back and left again was told the whole deposit is still to be returned
 *   LEAVING-4  a student who left and was taken back kept a closed programme, and the yearly fee passed them over
 *
 * A ZZ college and a ZZ school of this suite's own, and scratch exam-cell colleges, removed afterwards by their ids.
 */
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { prerenderToNodeStream } from "react-dom/static";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { PrismaClient } from "@prisma/client";
import { createSession, getSession, type ActiveContext } from "@/lib/session";
import { collegePresetsFor, presetsFor } from "@/lib/certificate-rules";
import { certificateView, issueCertificate } from "@/lib/certificates";
import { leaveCollege } from "@/lib/college-records";
import { publishRun, runResults } from "@/lib/exam-cell-marks";
import { recordOrScheduleLeaving } from "@/lib/leaving";
import { certificateFor, recordsForStudentUser, runDueDepartures, undoDeparture } from "@/lib/school-record";
import { recordFor } from "@/lib/student-record";
import { addDaysToKey, todayKey } from "@/lib/dates";
import { translator } from "@/lib/i18n/dictionary";
import { I18nProvider } from "@/lib/i18n/provider";
import { dictionaryAsset } from "@/lib/i18n/asset";
import { ToastProvider } from "@/components/ui/toast";
import { __resetCookies, __setHeaders } from "./stubs/next-headers";
import { makeCollege, refusalOf, type College } from "./ta-college-exam-cell-fixture";

vi.mock("next/cache", () => ({ revalidatePath: () => undefined, revalidateTag: () => undefined }));
vi.mock("next/navigation", async (importOriginal) => ({ ...(await importOriginal<typeof import("next/navigation")>()), useRouter: () => ({ refresh() {}, push() {}, replace() {} }), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));
(globalThis as { React?: typeof React }).React = React;

const db = new PrismaClient();
const t = translator("en");
const STAMP = Date.now();
const MAIL = (who: string) => `zz-gapleaving-${who}-${STAMP}@test.invalid`;
const TZ = "Asia/Kolkata";
const TODAY = todayKey(TZ);
const R = (rupees: number) => rupees * 100;
const ids: Record<string, string> = {};
const schools: string[] = [];
const users: string[] = [];
const cells: College[] = [];

async function as(who: string, role: string, school = "college"): Promise<ActiveContext> {
  __resetCookies();
  __setHeaders({});
  await createSession(ids[who]!, { schoolId: ids[school]!, role: role as never });
  const session = await getSession();
  if (!session || (role !== "PARENT" && !session.membershipId)) throw new Error(`no session for ${who} as ${role}`);
  return session;
}
const admin = () => as("admin", "ADMIN");

async function person(who: string, role: string, school = "college"): Promise<void> {
  ids[who] = (await db.user.create({ data: { name: `ZZ Gap Leaving ${who}`, email: MAIL(who), prefs: "{}", isMinor: false, birthdate: new Date("2004-01-01T00:00:00Z") }, select: { id: true } })).id;
  users.push(ids[who]!);
  ids[`${who}M`] = (await db.membership.create({ data: { userId: ids[who]!, schoolId: ids[school]!, role, status: "ACTIVE", joinedAt: new Date(`${addDaysToKey(TODAY, -300)}T06:00:00Z`) }, select: { id: true } })).id;
}
const enrol = async (who: string, programme = "programme", status = "ACTIVE") => (await db.programmeEnrolment.create({ data: { schoolId: ids.college!, studentMembershipId: ids[`${who}M`]!, programmeId: ids[programme]!, yearOfEntry: 2025, category: "OPEN", quota: "CAP", status }, select: { id: true } })).id;
const enrolled = async (id: string) => (await db.programmeEnrolment.findUniqueOrThrow({ where: { id }, select: { status: true } })).status;
const student = async (who: string) => {
  await person(who, "STUDENT");
  return enrol(who);
};
const recordOf = (who: string) => db.schoolRecord.findFirst({ where: { studentMembershipId: ids[`${who}M`]! }, orderBy: { createdAt: "desc" } });

type Printed = { id: string; rows: { label: string; value: string }[]; data: Record<string, unknown> };
async function issue(kind: string, who: string, extra: Record<string, unknown> = {}, school = "college"): Promise<Printed> {
  const made = await issueCertificate(await as(school === "college" ? "admin" : "schooladmin", "ADMIN", school), { templateId: ids[`${school}:${kind}`]!, studentMembershipId: ids[`${who}M`]!, ...extra } as never);
  return printed(made.id);
}
async function printed(id: string): Promise<Printed> {
  const row = await db.issuedCertificate.findUniqueOrThrow({ where: { id }, select: { rowsJson: true, dataJson: true } });
  return { id, rows: JSON.parse(row.rowsJson), data: JSON.parse(row.dataJson) };
}
/** A page with its forms, as the browser is sent it. */
async function drawn(page: React.ReactElement): Promise<string> {
  const { prelude } = await prerenderToNodeStream(React.createElement(I18nProvider, { locale: "en", href: dictionaryAsset("en").href } as Parameters<typeof I18nProvider>[0], React.createElement(ToastProvider, null, page)));
  let html = "";
  for await (const chunk of prelude) html += String(chunk);
  return html.replace(/<!-- -->/g, "");
}
const said = (p: Printed, label: string) => p.rows.find((r) => r.label === t(`certificateDefaults.${label}` as never))?.value ?? null;

beforeAll(async () => {
  const school = async (key: string, kind: string) => {
    ids[key] = (await db.school.create({ data: { name: `ZZ Gap leaving ${key} ${STAMP}`, slug: `zz-gap-leaving-${key}-${STAMP}`, code: `ZZGL${kind.slice(0, 1)}${STAMP}`, contactEmail: MAIL(`${key}-office`), timezone: TZ, kind, isTestFixture: true }, select: { id: true } })).id;
    schools.push(ids[key]!);
    ids[`${key}Year`] = (await db.academicYear.create({ data: { schoolId: ids[key]!, name: "2026–27", startDate: new Date("2026-06-01T00:00:00Z"), endDate: new Date("2027-05-31T00:00:00Z"), isCurrent: true }, select: { id: true } })).id;
  };
  await school("college", "COLLEGE");
  await school("school", "SCHOOL");
  await person("admin", "ADMIN");
  await person("schooladmin", "ADMIN", "school");
  ids.dept = (await db.department.create({ data: { schoolId: ids.college!, code: "ZZPHY", name: "ZZ Physics" }, select: { id: true } })).id;
  for (const [key, code] of [["programme", "ZZBSC"], ["other", "ZZMSC"]] as const) ids[key] = (await db.programme.create({ data: { schoolId: ids.college!, departmentId: ids.dept, code, name: `ZZ ${code}`, level: "UG", durationYears: 3, regulator: "UGC" }, select: { id: true } })).id;
  ids.scheme = (await db.scheme.create({ data: { schoolId: ids.college!, programmeId: ids.programme!, name: "ZZ scheme", effectiveYear: 2024, passingRules: "{}" }, select: { id: true } })).id;
  ids.deposit = (await db.feeHead.create({ data: { schoolId: ids.college!, name: "ZZ Deposit", code: "ZZDEP", kind: "CAUTION_DEPOSIT" }, select: { id: true } })).id;
  const template = async (key: string, p: ReturnType<typeof presetsFor>[number]) => {
    ids[key] = (await db.certificateTemplate.create({ data: { schoolId: key.startsWith("college:") ? ids.college! : ids.school!, kind: p.kind, name: `${p.name} ${key}`, locale: "en", title: p.title, intro: p.intro, rowsJson: JSON.stringify(p.rows), outro: p.outro, layoutJson: JSON.stringify(p.layout), serialPrefix: p.serialPrefix, createdByUserId: ids.admin! }, select: { id: true } })).id;
  };
  for (const kind of ["TC", "CHARACTER", "NIRGAM"]) {
    const p = presetsFor("en").find((x) => x.kind === kind)!;
    await template(`college:${kind}`, p);
    await template(`school:${kind}`, p);
  }
  await template("college:MIGRATION", collegePresetsFor("en").find((x) => x.kind === "MIGRATION")!);
}, 60_000);

afterAll(async () => {
  __resetCookies();
  __setHeaders({});
  for (const c of cells) await c.drop();
  await db.session.deleteMany({ where: { userId: { in: users } } });
  await db.notification.deleteMany({ where: { userId: { in: users } } });
  await db.auditLog.deleteMany({ where: { OR: [{ schoolId: { in: schools } }, { actorUserId: { in: users } }] } });
  await db.school.deleteMany({ where: { id: { in: schools } } });
  await db.user.deleteMany({ where: { id: { in: users } } });
  await db.$disconnect();
}, 120_000);

describe("EXAM-12: the conduct reaches the paper, and the paper answers for ragging", () => {
  const said3 = { conduct: "GOOD", destination: "ZZ Next College", note: "ZZ a steady student" } as const;

  it("typed on the people page, the three reach the leaving record", async () => {
    await student("bypage");
    expect((await recordOrScheduleLeaving(await admin(), ids.bypageM!, { reason: "LEFT", ...said3 })).ok).toBe(true);
    expect(await recordOf("bypage")).toMatchObject(said3);
  });

  it("kept for a later day, they reach it by the night job", async () => {
    await student("bynight");
    const day = addDaysToKey(TODAY, 2);
    expect(await recordOrScheduleLeaving(await admin(), ids.bynightM!, { reason: "TRANSFERRED", leftOn: day, ...said3 })).toMatchObject({ ok: true, scheduledFor: day });
    expect((await runDueDepartures(new Date(`${addDaysToKey(TODAY, 4)}T06:00:00Z`), { schoolIds: [ids.college!] })).executed).toBe(1);
    expect(await recordOf("bynight")).toMatchObject(said3);
  });

  it("sent to the accounts' leaving door and typed on its form, they reach it too", async () => {
    await student("bydoor");
    await leaveCollege(await admin(), ids.bydoorM!, { leftOn: TODAY, reason: "LEFT", ...said3 });
    expect(await recordOf("bydoor")).toMatchObject(said3);
    await student("byform");
    await admin();
    const form = new FormData();
    for (const [k, v] of Object.entries({ studentMembershipId: ids.byformM!, leftOn: TODAY, reason: "LEFT", ...said3 })) form.set(k, v);
    const { leaveAction } = await import("@/app/(app)/accounts/actions");
    expect(await leaveAction({ ok: false }, form)).toMatchObject({ ok: true });
    expect(await recordOf("byform")).toMatchObject(said3);
  });

  it("the transfer, character and migration certificates print Good", async () => {
    for (const kind of ["TC", "CHARACTER", "MIGRATION"]) expect([kind, said(await issue(kind, "bypage", { ragging: "NOT_PUNISHED", behaviour: "NOT_SHOWN" }), "rowConduct")]).toEqual([kind, "Good"]);
  });

  it("without the office's answer on ragging no transfer, leaving or migration certificate is written", async () => {
    const before = await db.issuedCertificate.count({ where: { schoolId: ids.college! } });
    for (const kind of ["TC", "NIRGAM", "MIGRATION"]) expect(await refusalOf(issue(kind, "bypage"))).toMatchObject({ key: "certificates.refuseRaggingUnanswered", status: 422 });
    expect(await db.issuedCertificate.count({ where: { schoolId: ids.college! } })).toBe(before);
    // The office's door says which field is asked for, so the phone can show the question.
    await admin();
    const { POST } = await import("@/app/api/v1/office/certificates/route");
    const answer = await POST(new Request("http://localhost/api/v1/office/certificates", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ templateId: ids["college:TC"], studentMembershipId: ids.bypageM }) }));
    expect(answer.status).toBe(422);
    expect(JSON.stringify(await answer.json())).toContain('"ragging"');
  });

  it("the web's form asks for it at the college, and the form of the leaving asks for the conduct", async () => {
    await admin();
    const { default: Issue } = await import("@/app/(app)/admin/certificates/issue/page");
    const form = async (kind: string) => drawn(await Issue({ searchParams: Promise.resolve({ membershipId: ids.bypageM!, templateId: ids[`college:${kind}`]! }) }));
    expect(await form("TC")).toContain(t("certificates.raggingQuestion"));
    expect(await form("CHARACTER")).not.toContain(t("certificates.raggingQuestion"));
    await student("onpage");
    await admin();
    const { default: Students } = await import("@/app/(app)/accounts/students/page");
    const page = await drawn(await Students({ searchParams: Promise.resolve({ student: ids.onpageM! }) }));
    for (const name of ["conduct", "destination", "note"]) expect(page).toContain(`name="${name}"`);
  });

  it("prints the answer given under the conduct, whatever stands in the complaints; a character certificate asks nothing", async () => {
    const no = await issue("TC", "bypage", { ragging: "NOT_PUNISHED", behaviour: "NOT_SHOWN" });
    const yes = await issue("MIGRATION", "bypage", { ragging: "PUNISHED", behaviour: "NOT_SHOWN" });
    expect([said(no, "rowRagging"), said(yes, "rowRagging")]).toEqual(["No", "Yes"]);
    expect([no.data.ragging, yes.data.ragging]).toEqual(["NOT_PUNISHED", "PUNISHED"]);
    const labels = no.rows.map((r) => r.label);
    expect(labels.indexOf("Punished for ragging")).toBe(labels.indexOf("Conduct") + 1);
    expect(said(await issue("CHARACTER", "bypage"), "rowRagging")).toBeNull();
    // The answer is on the paper alone: the audit log does not repeat it.
    const log = await db.auditLog.findFirstOrThrow({ where: { schoolId: ids.college!, action: "certificate.issue", targetId: yes.id }, select: { meta: true } });
    expect(log.meta).not.toContain("PUNISHED");
  });

  it("a paper issued before the question was asked opens as it was issued", async () => {
    const row = await issue("TC", "bypage", { ragging: "NOT_PUNISHED", behaviour: "NOT_SHOWN" });
    const old = row.rows.filter((r) => r.label !== "Punished for ragging");
    await db.issuedCertificate.update({ where: { id: row.id }, data: { rowsJson: JSON.stringify(old), dataJson: JSON.stringify({ ...row.data, ragging: undefined }) } });
    const labels = (await certificateView(await admin(), row.id)).rows.map((r) => r.label);
    expect(labels).toEqual(old.map((r) => r.label));
    expect(labels).toContain("Conduct");
  });

  it("a college's own category is printed in words, as its screens say it", async () => {
    await db.pupilRecord.create({ data: { schoolId: ids.college!, studentMembershipId: ids.bypageM!, category: "NT_B" } });
    const category = said(await issue("TC", "bypage", { ragging: "NOT_PUNISHED", behaviour: "NOT_SHOWN" }), "rowCategory");
    expect(category).toBe("Nomadic Tribe (B)");
    expect(category).not.toBe("NT_B");
  });
});

describe("EXTRA-X09: a leaving undone opens the programme again", () => {
  it("the enrolment the leaving closed is open again, and one closed long before stays closed", async () => {
    const mine = await student("undone");
    const earlier = await enrol("undone", "other", "LEFT");
    await leaveCollege(await admin(), ids.undoneM!, { leftOn: TODAY, reason: "LEFT" });
    expect([await enrolled(mine), await enrolled(earlier)]).toEqual(["LEFT", "LEFT"]);
    expect(await undoDeparture(await admin(), ids.undoneM!)).toMatchObject({ ok: true });
    expect([await enrolled(mine), await enrolled(earlier)]).toEqual(["ACTIVE", "LEFT"]);
  });

  it("a leaving from before its log named the enrolment opens the programme the student is seated in", async () => {
    const mine = await student("older");
    const earlier = await enrol("older", "other", "LEFT");
    await db.studentProgramme.create({ data: { schoolId: ids.college!, studentMembershipId: ids.olderM!, programmeId: ids.programme!, schemeId: ids.scheme!, entryYear: 2025 } });
    await leaveCollege(await admin(), ids.olderM!, { leftOn: TODAY, reason: "GRADUATED" });
    await db.auditLog.updateMany({ where: { schoolId: ids.college!, action: "college.leaving", targetId: ids.olderM! }, data: { meta: JSON.stringify({ reason: "GRADUATED", cautionReturnPaise: 0 }) } });
    expect(await enrolled(mine)).toBe("COMPLETED");
    expect(await undoDeparture(await admin(), ids.olderM!)).toMatchObject({ ok: true });
    expect([await enrolled(mine), await enrolled(earlier)]).toEqual(["ACTIVE", "LEFT"]);
  });
});

describe("EXTRA-X09: the yearly fee run", () => {
  it("counts the student again once the mistaken leaving is undone", async () => {
    const { raiseDemands } = await import("@/lib/college-fees");
    await student("billed");
    const run = async () => (await raiseDemands(await admin(), {})).students;
    const before = await run();
    await leaveCollege(await admin(), ids.billedM!, { leftOn: TODAY, reason: "LEFT" });
    expect(await run()).toBe(before - 1);
    expect(await undoDeparture(await admin(), ids.billedM!)).toMatchObject({ ok: true });
    expect(await run()).toBe(before);
  });
});

describe("LEAVING-4: a student who left and is taken back", () => {
  it("is in the programme again, and in the yearly fee run, once the office seats them in it; a finished programme stays finished", async () => {
    const { closeLeavingRecord } = await import("@/lib/school-record");
    const { saveSeat } = await import("@/lib/academics");
    const { raiseDemands } = await import("@/lib/college-fees");
    await db.schoolModule.upsert({ where: { schoolId_module: { schoolId: ids.college!, module: "ACADEMICS" } }, create: { schoolId: ids.college!, module: "ACADEMICS" }, update: {} });
    const run = async () => (await raiseDemands(await admin(), {})).students;
    const mine = await student("returned");
    const done = await enrol("returned", "other", "COMPLETED");
    const counted = await run();
    await leaveCollege(await admin(), ids.returnedM!, { leftOn: addDaysToKey(TODAY, -90), reason: "LEFT" });
    // Taken back on the roll, as the intake, the admission and an invitation do it.
    await closeLeavingRecord(db as never, ids.college!, ids.returnedM!, "READMITTED");
    await db.membership.update({ where: { id: ids.returnedM! }, data: { leftAt: null } });
    expect([await enrolled(mine), await run()]).toEqual(["LEFT", counted - 1]);
    const seat = { studentMembershipId: ids.returnedM!, schemeId: ids.scheme!, programmeId: ids.programme!, entryYear: 2025, yearOfStudy: 2, semester: 3, divisionId: null, rollNumber: null, prn: null };
    await saveSeat(await admin(), seat);
    expect([await enrolled(mine), await enrolled(done), await run()]).toEqual(["ACTIVE", "COMPLETED", counted]);
    const log = async () => JSON.parse((await db.auditLog.findFirstOrThrow({ where: { schoolId: ids.college!, action: "academics.seat.save", targetId: ids.returnedM! }, orderBy: { createdAt: "desc" }, select: { meta: true } })).meta);
    expect(await log()).toMatchObject({ enrolmentReopened: true });
    // Saved again, there is nothing left to open.
    await saveSeat(await admin(), seat);
    expect(await log()).not.toHaveProperty("enrolmentReopened");
  });
});

describe("EXTRA-X13: a college's attendance is its lectures", () => {
  beforeAll(async () => {
    await student("attended");
    const course = await db.course.create({ data: { schoolId: ids.college!, schemeId: ids.scheme!, code: "ZZLEC", name: "ZZ Lectures", semester: 1, creditsL: 4 }, select: { id: true } });
    const term = await db.academicTerm.create({ data: { schoolId: ids.college!, name: "ZZ Odd", academicYear: "2026-27", startsOn: "2026-07-01", endsOn: "2026-11-30", registrationOpensOn: "2026-07-01", registrationClosesOn: "2026-07-15" }, select: { id: true } });
    const offering = await db.courseOffering.create({ data: { schoolId: ids.college!, termId: term.id, courseId: course.id }, select: { id: true } });
    // Three a day over 200 days, 540 attended (30 of them late), and four more that were cancelled after the marking.
    await db.lecture.createMany({ data: Array.from({ length: 604 }, (_, n) => ({ schoolId: ids.college!, offeringId: offering.id, dateKey: addDaysToKey(TODAY, -1 - (n % 200)), startMinute: 600 + Math.floor(n / 200) * 60, endMinute: 650 + Math.floor(n / 200) * 60, ...(n >= 600 ? { cancelledAt: new Date() } : {}) })) });
    const lectures = await db.lecture.findMany({ where: { offeringId: offering.id }, orderBy: [{ cancelledAt: { sort: "asc", nulls: "first" } }, { id: "asc" }], select: { id: true } });
    await db.lectureAttendance.createMany({ data: lectures.map((l, n) => ({ schoolId: ids.college!, lectureId: l.id, studentMembershipId: ids.attendedM!, status: n < 510 ? "PRESENT" : n < 540 ? "LATE" : "ABSENT", markedByMembershipId: ids.adminM! })) });
    for (let n = 0; n < 6; n += 1) {
      const session = await db.examSession.create({ data: { schoolId: ids.college!, name: `ZZ Session ${n}`, termId: term.id, status: "PUBLISHED" }, select: { id: true } });
      // The second session's card was printed twice, and one of the third's was withdrawn.
      for (let k = 0; k < (n === 1 || n === 2 ? 2 : 1); k += 1) await db.examDocument.create({ data: { schoolId: ids.college!, studentMembershipId: ids.attendedM!, kind: "GRADE_CARD", sessionId: session.id, yearLabel: "2026", number: n * 10 + k, serial: `ZZGC/${n}/${k}`, code: `ZZGL${STAMP}${n}${k}`, studentName: "ZZ", dataJson: "{}", issuedByUserId: ids.admin!, ...(n === 2 && k === 1 ? { revokedAt: new Date() } : {}) } });
    }
    const withdrawn = await db.examSession.create({ data: { schoolId: ids.college!, name: "ZZ Withdrawn", termId: term.id, status: "PUBLISHED" }, select: { id: true } });
    await db.examDocument.create({ data: { schoolId: ids.college!, studentMembershipId: ids.attendedM!, kind: "GRADE_CARD", sessionId: withdrawn.id, yearLabel: "2026", number: 99, serial: "ZZGC/99", code: `ZZGL${STAMP}99`, studentName: "ZZ", dataJson: "{}", issuedByUserId: ids.admin!, revokedAt: new Date() } });
    await leaveCollege(await admin(), ids.attendedM!, { leftOn: TODAY, reason: "GRADUATED", conduct: "GOOD" });
    await student("nothing");
    await leaveCollege(await admin(), ids.nothingM!, { leftOn: TODAY, reason: "LEFT", conduct: "GOOD" });
  }, 60_000);

  const sheet = async (who: string) => {
    await admin();
    const { default: Page } = await import("@/app/certificate/[recordId]/page");
    return renderToStaticMarkup(await Page({ params: Promise.resolve({ recordId: (await recordOf(who))!.id }) } as never));
  };

  it("the leaving record holds 540 of 600 and six grade cards", async () => {
    expect(await recordOf("attended")).toMatchObject({ attendanceMarked: 600, attendancePresent: 540, reportCardCount: 6 });
  });

  it("the leaving paper and the transfer certificate say so in lectures", async () => {
    const page = await sheet("attended");
    expect(page).toContain("Lectures attended: 540 of 600");
    expect(page).toContain("Grade cards");
    expect(page).not.toMatch(/report cards/i);
    expect(said(await issue("TC", "attended", { ragging: "NOT_PUNISHED", behaviour: "NOT_SHOWN" }), "rowAttendance")).toBe("Lectures attended: 540 of 600");
  });

  it("with nothing recorded the two lines are left out, not printed as nought", async () => {
    const page = await sheet("nothing");
    expect(page).toContain("ZZ Gap Leaving nothing");
    expect(page).not.toMatch(/no attendance|report cards|grade cards|lectures/i);
    const tc = await issue("TC", "nothing", { ragging: "NOT_PUNISHED", behaviour: "NOT_SHOWN" });
    expect(tc.rows.map((r) => r.label)).not.toContain(t("certificateDefaults.rowAttendance"));
  });

  it("the student's own record counts the same", async () => {
    const record = await recordFor(await as("attended", "ALUMNUS"), ids.attended!);
    expect(record?.schools[0]).toMatchObject({ attendanceMarked: 600, attendancePresent: 540, gradeCards: 6 });
    const { RecordView } = await import("@/app/record/record-view");
    const page = renderToStaticMarkup(await RecordView({ record: record!, self: true }));
    expect(page).toContain("Lectures attended: 540 of 600");
    expect((await recordsForStudentUser(await as("attended", "ALUMNUS"), ids.attended!))[0]).toMatchObject({ college: true, attendancePresent: 540 });
  });

  it("a guardian without the adult's leave reads no figure; with it, the lectures", async () => {
    ids.parent = (await db.user.create({ data: { name: "ZZ Gap Leaving parent", email: MAIL("parent"), prefs: "{}" }, select: { id: true } })).id;
    users.push(ids.parent);
    const link = await db.guardianship.create({ data: { parentUserId: ids.parent!, studentMembershipId: ids.attendedM!, studentSchoolId: ids.college! }, select: { id: true } });
    const recordId = (await recordOf("attended"))!.id;
    expect(await certificateFor(await as("parent", "PARENT"), recordId)).toMatchObject({ attendanceMarked: 0, attendancePresent: 0, attendancePercent: null, reportCardCount: 0 });
    await db.studentConsent.create({ data: { schoolId: ids.college!, studentMembershipId: ids.attendedM!, guardianshipId: link.id, grant: "ATTENDANCE" } });
    expect(await certificateFor(await as("parent", "PARENT"), recordId)).toMatchObject({ attendanceMarked: 600, attendancePresent: 540, reportCardCount: 0 });
  });
});

describe("LEAVING-2: earlier terms with no result here", () => {
  let c: College;
  let years: string[] = [];
  const template: Record<string, string> = {};
  const ask = (kind: string, n: number, extra: Record<string, unknown> = {}) => issueCertificate(c.ctx("principal"), { templateId: template[kind]!, studentMembershipId: c.students[n]!, ...extra } as never);
  const seat = (n: number, semester: number) => db.studentProgramme.update({ where: { studentMembershipId: c.students[n]! }, data: { semester } });
  /** One published paper in the semester, passed or failed. */
  const sat = async (semester: number, students: number[], pass = true) => {
    const session = await c.session(`ZZ Semester ${semester} ${pass} ${students.join()}`, { students: students.map((n) => c.students[n]!), courses: [{ courseId: years[semester - 1]!, kind: "REGULAR" }] });
    for (const n of students) await db.examMark.create({ data: { schoolId: c.id, sessionId: session, courseId: years[semester - 1]!, studentMembershipId: c.students[n]!, internalMilli: 25_000, externalMilli: pass ? 50_000 : 5_000, absent: false, matched: true, source: "IMPORT", version: 1, enteredByUserId: c.user.ctrl! } });
    const run = await runResults(c.ctx("ctrl"), session);
    await publishRun(c.ctx("ctrl"), session, run.id!);
  };
  beforeAll(async () => {
    c = await makeCollege("GapLeaving", { students: 4, totalCredits: 120 });
    cells.push(c);
    await db.academicYear.create({ data: { schoolId: c.id, name: "2026–27", startDate: new Date("2026-06-01"), endDate: new Date("2027-05-31"), isCurrent: true } });
    for (const p of collegePresetsFor("en").filter((x) => x.kind !== "BONAFIDE" && x.kind !== "TC")) template[p.kind] = (await db.certificateTemplate.create({ data: { schoolId: c.id, kind: p.kind, name: p.name, locale: "en", title: p.title, intro: p.intro, rowsJson: JSON.stringify(p.rows), outro: p.outro, layoutJson: JSON.stringify(p.layout), serialPrefix: p.serialPrefix, createdByUserId: c.user.principal! }, select: { id: true } })).id;
    years = [];
    for (let s = 1; s <= 6; s += 1) years.push((await db.course.create({ data: { schoolId: c.id, schemeId: c.schemeId, code: `ZGL${s}${c.suffix}`, name: `ZZ Year ${s}`, semester: s, creditsL: 10 }, select: { id: true } })).id);
    // 0: the platform came in the third year. 1: entered in the second year. 2: midway, with a paper open. 3: every term here.
    for (const n of [0, 1, 2, 3]) await seat(n, 6);
    await sat(1, [3]);
    await sat(2, [3]);
    await sat(3, [1, 3]);
    await sat(4, [1, 3]);
    await sat(5, [0, 1, 2, 3]);
    await sat(6, [0, 1, 3]);
    await sat(6, [2], false);
  }, 120_000);

  it("a student with no result here for the earlier terms is refused until the office confirms them, and the confirmation is kept with that one paper", async () => {
    for (const n of [0, 1]) {
      expect(await refusalOf(ask("PROVISIONAL", n))).toMatchObject({ key: "certificates.refuseEarlierTerms", status: 422, vars: { earned: n === 0 ? 20 : 40, needed: 120 } });
      const paper = await ask("PROVISIONAL", n, { earlierTermsChecked: true });
      const row = await db.issuedCertificate.findUniqueOrThrow({ where: { id: paper.id }, select: { dataJson: true, rowsJson: true, intro: true, outro: true } });
      expect(JSON.parse(row.dataJson).earlierTermsChecked).toMatchObject({ byUserId: c.user.principal, at: expect.stringMatching(/^\d{4}-/) });
      expect(`${row.rowsJson}${row.intro}${row.outro}`).not.toMatch(/checked|earlier/i);
      const log = await db.auditLog.findFirstOrThrow({ where: { schoolId: c.id, action: "certificate.issue", targetId: paper.id }, select: { meta: true, actorUserId: true } });
      expect(JSON.parse(log.meta)).toMatchObject({ earlierTermsChecked: true });
      expect(log.actorUserId).toBe(c.user.principal);
    }
    // For that one certificate: the next one asks again.
    expect(await refusalOf(ask("COURSE_COMPLETION", 0))).toMatchObject({ key: "certificates.refuseEarlierTerms" });
  });

  it("an open paper is refused whatever the office confirms", async () => {
    expect(await refusalOf(ask("PROVISIONAL", 2, { earlierTermsChecked: true }))).toMatchObject({ key: "certificates.refuseOpenPapers", vars: { count: 1 } });
  });

  it("a student seated in the third semester of six has not completed the programme, whatever the office confirms", async () => {
    await seat(0, 3);
    expect(await refusalOf(ask("PROVISIONAL", 0, { earlierTermsChecked: true }))).toMatchObject({ key: "certificates.refuseNotFinished", vars: { earned: 20, needed: 120 } });
    await seat(0, 6);
  });

  it("where every term has its results here the credits decide, whatever the office confirms", async () => {
    expect(await refusalOf(ask("PROVISIONAL", 3, { earlierTermsChecked: true }))).toMatchObject({ key: "certificates.refuseNotFinished", vars: { earned: 60, needed: 120 } });
  });
});

describe("LEAVING-3: a deposit given back is not told as still to be returned", () => {
  const owe = (who: string, rupees: number) => db.feeDemand.create({ data: { schoolId: ids.college!, studentMembershipId: ids[`${who}M`]!, academicYearId: ids.collegeYear!, label: "ZZ Deposit", dueDate: new Date("2026-07-15T00:00:00Z"), grossPaise: R(rupees), netPaise: R(rupees), paidPaise: R(rupees), status: "PAID", linesJson: JSON.stringify([{ headId: ids.deposit!, code: "ZZDEP", name: "ZZ Deposit", grossPaise: R(rupees), concessionPaise: 0 }]) } });
  const listed = async (who: string) => {
    const { depositsList } = await import("@/lib/deposits");
    return (await depositsList(await admin())).items.find((r) => r.studentMembershipId === ids[`${who}M`]);
  };

  it("returned after the first leaving, nothing is still to be given back at the second", async () => {
    const { recordDepositReturn } = await import("@/lib/deposits");
    await student("again");
    await owe("again", 2_000);
    expect((await leaveCollege(await admin(), ids.againM!, { leftOn: addDaysToKey(TODAY, -5), reason: "LEFT" })).cautionReturnPaise).toBe(R(2_000));
    await recordDepositReturn(await admin(), ids.againM!, { paidOn: addDaysToKey(TODAY, -4), reference: "ZZBACK1" });
    expect(await undoDeparture(await admin(), ids.againM!)).toMatchObject({ ok: true });
    expect((await leaveCollege(await admin(), ids.againM!, { leftOn: TODAY, reason: "LEFT" })).cautionReturnPaise).toBe(0);
    expect(await listed("again")).toMatchObject({ state: "RETURNED", amountPaise: R(2_000), reference: "ZZBACK1", returnedOnKey: addDaysToKey(TODAY, -4) });
  });

  it("the desk that types the bank's reference with the leaving is told the deposit is recorded as given back, not to pay it", async () => {
    const { leaveAction } = await import("@/app/(app)/accounts/actions");
    for (const [who, reference, key, vars] of [["withref", "ZZPAIDNOW", "leftDoneGiven", { amount: "₹2,000" }], ["withoutref", "", "leftDone", { amount: "₹2,000" }], ["nodeposit", "", "leftDoneNone", undefined]] as const) {
      await student(who);
      if (vars) await owe(who, 2_000);
      await admin();
      const form = new FormData();
      for (const [k, v] of Object.entries({ studentMembershipId: ids[`${who}M`]!, leftOn: TODAY, reason: "LEFT", cautionReturnRef: reference })) form.set(k, v);
      const said = await leaveAction({ ok: false }, form);
      expect(said).toMatchObject({ ok: true });
      expect(JSON.stringify(said)).toContain(t(`collegeOffice.${key}`, vars));
    }
  });

  it("with a second deposit paid since, only that one is still to be given back", async () => {
    await student("topped");
    await owe("topped", 2_000);
    await leaveCollege(await admin(), ids.toppedM!, { leftOn: addDaysToKey(TODAY, -5), reason: "LEFT", cautionReturnRef: "ZZBACK2" });
    expect(await undoDeparture(await admin(), ids.toppedM!)).toMatchObject({ ok: true });
    await owe("topped", 1_000);
    expect((await leaveCollege(await admin(), ids.toppedM!, { leftOn: TODAY, reason: "LEFT" })).cautionReturnPaise).toBe(R(1_000));
    expect(await listed("topped")).toMatchObject({ state: "DUE", amountPaise: R(1_000) });
    // What the sheets count as given back is the first deposit, on the day of the first leaving, by its reference.
    const kept = await db.noDuesClearance.findFirstOrThrow({ where: { studentMembershipId: ids.toppedM!, event: "LEAVING" }, select: { clearsJson: true } });
    expect(JSON.parse(kept.clearsJson).depositReturn).toMatchObject({ amountPaise: R(2_000), reference: "ZZBACK2", paidOn: addDaysToKey(TODAY, -5) });
  });
});

describe("LEAVING-3: a return made at a real first leaving", () => {
  it("keeps its day and its reference when the student was taken back and leaves again, whatever is typed the second time", async () => {
    const { closeLeavingRecord } = await import("@/lib/school-record");
    const { depositsList } = await import("@/lib/deposits");
    for (const [who, second] of [["back", undefined], ["backtyped", "ZZSECOND"]] as const) {
      await student(who);
      await db.feeDemand.create({ data: { schoolId: ids.college!, studentMembershipId: ids[`${who}M`]!, academicYearId: ids.collegeYear!, label: "ZZ Deposit", dueDate: new Date("2026-07-15T00:00:00Z"), grossPaise: R(2_000), netPaise: R(2_000), paidPaise: R(2_000), status: "PAID", linesJson: JSON.stringify([{ headId: ids.deposit!, code: "ZZDEP", name: "ZZ Deposit", grossPaise: R(2_000), concessionPaise: 0, netPaise: R(2_000) }]) } });
      await leaveCollege(await admin(), ids[`${who}M`]!, { leftOn: addDaysToKey(TODAY, -90), reason: "LEFT", cautionReturnRef: "ZZFIRSTTIME" });
      // Taken back on the roll, as the intake, the admission and an invitation do it.
      await closeLeavingRecord(db as never, ids.college!, ids[`${who}M`]!, "READMITTED");
      await db.membership.update({ where: { id: ids[`${who}M`]! }, data: { leftAt: null } });
      expect((await leaveCollege(await admin(), ids[`${who}M`]!, { leftOn: TODAY, reason: "LEFT", ...(second ? { cautionReturnRef: second } : {}) })).cautionReturnPaise).toBe(0);
      expect((await depositsList(await admin())).items.find((r) => r.studentMembershipId === ids[`${who}M`])).toMatchObject({ state: "RETURNED", amountPaise: R(2_000), reference: "ZZFIRSTTIME", returnedOnKey: addDaysToKey(TODAY, -90) });
    }
  });
});

describe("a school's papers stay as they are", () => {
  it("a school's transfer certificate is asked nothing and prints the register's days", async () => {
    await person("pupil", "STUDENT", "school");
    await db.pupilRecord.create({ data: { schoolId: ids.school!, studentMembershipId: ids.pupilM!, category: "OBC" } });
    expect((await recordOrScheduleLeaving(await as("schooladmin", "ADMIN", "school"), ids.pupilM!, { reason: "TRANSFERRED", conduct: "GOOD" })).ok).toBe(true);
    const tc = await issue("TC", "pupil", { ragging: "PUNISHED", behaviour: "NOT_SHOWN", earlierTermsChecked: true }, "school");
    expect(tc.rows.map((r) => r.label)).toEqual(presetsFor("en").find((p) => p.kind === "TC")!.rows.map((r) => r.label));
    expect([said(tc, "rowConduct"), said(tc, "rowCategory"), said(tc, "rowAttendance")]).toEqual(["Good", "OBC", "—"]);
    expect(tc.data).not.toHaveProperty("ragging");
    expect(tc.data).not.toHaveProperty("earlierTermsChecked");
    await as("schooladmin", "ADMIN", "school");
    const { default: Page } = await import("@/app/certificate/[recordId]/page");
    const page = renderToStaticMarkup(await Page({ params: Promise.resolve({ recordId: (await recordOf("pupil"))!.id }) } as never));
    expect(page).toContain(t("tc.fieldReportCards"));
    expect(page).toContain(t("tc.attendanceNone"));
    expect(page).not.toMatch(/ragging|lecture/i);
  });
});
