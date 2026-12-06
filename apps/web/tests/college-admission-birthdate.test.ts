/**
 * A college records the applicant's date of birth before it admits from an application (decision 0012, the amendment
 * to point 32, (i)): the admission refuses an application with no date, before it writes anything; the office enters
 * or corrects the date on an application not yet admitted, held to the checks the application's making holds it to;
 * and the account the admission makes carries that date, its stored mark following it.
 *
 * One scratch ZZ college of this suite's own (its stamp in every name and address), made through the owner
 * connection and removed in afterAll with the accounts its admissions made.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import type { ActiveContext } from "@/lib/session";
import { createSession } from "@/lib/session";
import { __resetCookies, __setHeaders } from "../tests/stubs/next-headers";
import { admitStudent, createApplication, importAllotments, setApplicationBirthdate } from "@/lib/college-admissions";
import { POST as admitPost } from "@/app/api/v1/college/admissions/applications/[applicationId]/admit/route";
import { POST as birthdatePost } from "@/app/api/v1/college/admissions/applications/[applicationId]/birthdate/route";

const db = new PrismaClient();
const STAMP = Date.now();
const SUFFIX = String(STAMP).slice(-6);
const MAIL = (who: string) => `zz-cadm-dob-${who}-${STAMP}@test.invalid`;
const ids: Record<string, string> = {};
let n = 0;

function ctxOf(who: "admin" | "accounts" | "principal"): ActiveContext {
  const role = who === "admin" ? "ADMIN" : who === "accounts" ? "ACCOUNTS" : "PRINCIPAL";
  return {
    sessionId: `zz-cadm-dob-${who}`,
    membershipId: ids[`${who}M`]!,
    schoolId: ids.college!,
    role,
    user: {
      id: ids[who]!, name: `ZZ CDOB ${who}`, preferredName: null, email: null, avatarKey: null, isMinor: false, isSuperuser: false, isAppAdmin: false,
      prefs: { theme: "system", contrast: "normal", font: "default", motion: "full", locale: "en", channels: { push: false, email: false }, quietHours: null },
    },
  };
}
const admin = () => ctxOf("admin");

/** A date of birth `years` years and `days` days before today, as a date key: old enough by a clear margin, whatever today is. */
function bornAgo(years: number, days = 30): string {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear() - years, now.getUTCMonth(), now.getUTCDate() - days)).toISOString().slice(0, 10);
}

/** An application at the step named, its scrutiny done and both undertakings recorded; FEE_DUE with its fee recorded. */
async function application(status: string, opts: { birthdateKey?: string } = {}): Promise<string> {
  n += 1;
  const feeDue = status === "FEE_DUE" || status === "ADMITTED";
  return (
    await db.collegeApplication.create({
      data: {
        schoolId: ids.college!, roundId: ids.round!, programmeId: ids.programme!, number: 7000 + n, applicantName: `ZZ CDOB Applicant ${n} ${STAMP}`, category: "OPEN", quota: "INSTITUTE", status,
        ...(opts.birthdateKey ? { birthdate: new Date(`${opts.birthdateKey}T00:00:00Z`) } : {}),
        antiRaggingStudentAt: new Date(), antiRaggingParentAt: new Date(),
        documentsJson: JSON.stringify({ domicile: { required: true, fileId: "f1", status: "VERIFIED", note: null }, marksheets: { required: true, fileId: "f2", status: "VERIFIED", note: null } }),
        ...(feeDue ? { feeStructureId: ids.structure!, admissionFeePaise: 1_000_000, admissionFeePaidAt: new Date(), admissionFeeMethod: "BANK", admissionFeeRef: `ZZCDOB${n}` } : {}),
      },
      select: { id: true },
    })
  ).id;
}

async function refusal(p: Promise<unknown>): Promise<string> {
  try {
    await p;
    return "went through";
  } catch (e) {
    return (e as { key?: string }).key ?? String(e);
  }
}

/** What the admission made at this college: its students, their enrolments, the accounts named for the applicant. */
async function madeFor(applicantName: string) {
  const [students, enrolments, accounts] = await Promise.all([
    db.membership.count({ where: { schoolId: ids.college, role: "STUDENT" } }),
    db.programmeEnrolment.count({ where: { schoolId: ids.college } }),
    db.user.count({ where: { name: applicantName } }),
  ]);
  return { students, enrolments, accounts };
}

const json = (body: unknown) => new Request("http://localhost/x", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const params = (applicationId: string) => ({ params: Promise.resolve({ applicationId }) });
async function as(who: "admin" | "principal") {
  __resetCookies();
  __setHeaders({});
  await createSession(ids[who]!, { schoolId: ids.college!, role: who === "admin" ? "ADMIN" : "PRINCIPAL" });
}

beforeAll(async () => {
  ids.college = (await db.school.create({ data: { name: `ZZ College DOB ${STAMP}`, slug: `zz-cadm-dob-${STAMP}`, code: `ZCD${SUFFIX}`, contactEmail: MAIL("office"), timezone: "Asia/Kolkata", kind: "COLLEGE", isTestFixture: true }, select: { id: true } })).id;
  await db.schoolModule.createMany({ data: [{ schoolId: ids.college, module: "ADMISSIONS" }] });
  for (const [who, role] of [["admin", "ADMIN"], ["accounts", "ACCOUNTS"], ["principal", "PRINCIPAL"]] as const) {
    ids[who] = (await db.user.create({ data: { name: `ZZ CDOB ${who}`, email: MAIL(who), prefs: "{}" }, select: { id: true } })).id;
    ids[`${who}M`] = (await db.membership.create({ data: { userId: ids[who]!, schoolId: ids.college, role, status: "ACTIVE" }, select: { id: true } })).id;
  }
  ids.year = (await db.academicYear.create({ data: { schoolId: ids.college, name: `ZZ 2026-27 ${STAMP}`, startDate: new Date("2026-06-01T00:00:00Z"), endDate: new Date("2027-05-31T00:00:00Z"), isCurrent: true }, select: { id: true } })).id;
  const dept = await db.department.create({ data: { schoolId: ids.college, code: `ZCD${SUFFIX}`, name: "ZZ CDOB Physics" }, select: { id: true } });
  ids.programme = (await db.programme.create({ data: { schoolId: ids.college, departmentId: dept.id, code: "BSCPHY", name: "ZZ CDOB BSc Physics", level: "UG", durationYears: 3, regulator: "UGC" }, select: { id: true } })).id;
  const head = await db.feeHead.create({ data: { schoolId: ids.college, name: "ZZ Tuition", code: "TUI", kind: "TUITION" }, select: { id: true } });
  const structure = await db.feeStructure.create({ data: { schoolId: ids.college, academicYearId: ids.year, name: `ZZ FY ${STAMP}`, publishedAt: new Date(), programmeId: ids.programme, yearOfStudy: 1, category: "OPEN" }, select: { id: true } });
  const inst = await db.feeInstalment.create({ data: { schoolId: ids.college, structureId: structure.id, label: "ZZ Term 1", sortOrder: 0, dueDate: new Date("2026-07-15T00:00:00Z") }, select: { id: true } });
  await db.feeLine.create({ data: { schoolId: ids.college, instalmentId: inst.id, headId: head.id, amountPaise: 1_000_000 } });
  ids.structure = structure.id;
  ids.round = (await db.admissionRound.create({ data: { schoolId: ids.college, programmeId: ids.programme, intakeYear: 2026, kind: "MERIT", name: `ZZ Merit ${STAMP}`, opensAt: new Date("2026-06-01T00:00:00Z"), closesAt: new Date(Date.now() + 365 * 86_400_000), seatsJson: JSON.stringify({ OPEN: 50 }) }, select: { id: true } })).id;
  ids.capRound = (await db.admissionRound.create({ data: { schoolId: ids.college, programmeId: ids.programme, intakeYear: 2026, kind: "CAP_1", name: `ZZ CAP 1 ${STAMP}`, opensAt: new Date("2026-06-01T00:00:00Z"), closesAt: new Date("2027-05-31T23:59:59Z"), seatsJson: JSON.stringify({ OPEN: 50 }) }, select: { id: true } })).id;
});

afterAll(async () => {
  if (ids.college) {
    const admitted = await db.membership.findMany({ where: { schoolId: ids.college, role: "STUDENT" }, select: { userId: true } });
    await db.notification.deleteMany({ where: { schoolId: ids.college } });
    await db.auditLog.deleteMany({ where: { schoolId: ids.college } });
    await db.school.deleteMany({ where: { id: ids.college } });
    await db.user.deleteMany({ where: { id: { in: admitted.map((m) => m.userId) } } });
  }
  await db.user.deleteMany({ where: { email: { contains: `-${STAMP}@test.invalid` } } });
  await db.$disconnect();
});

describe("a college admits from an application only with the applicant's date of birth", () => {
  it("refuses an application with no date of birth, its fee paid, by name, and makes no account, membership or enrolment", async () => {
    const app = await application("FEE_DUE");
    const name = `ZZ CDOB Applicant ${n} ${STAMP}`;
    const before = await madeFor(name);
    expect(await refusal(admitStudent(admin(), app))).toBe("collegeOffice.refuseNoBirthdate");
    expect(await madeFor(name)).toEqual(before);
    expect(await db.collegeApplication.findUniqueOrThrow({ where: { id: app }, select: { status: true, admittedMembershipId: true } })).toEqual({ status: "FEE_DUE", admittedMembershipId: null });
  });

  it("admits once the office has entered the date: the account holds it, and its mark says under eighteen at seventeen and adult at nineteen", async () => {
    for (const [years, minor] of [[17, true], [19, false]] as const) {
      const app = await application("FEE_DUE");
      const key = bornAgo(years);
      const view = await setApplicationBirthdate(admin(), app, key);
      expect(view.birthdateKey).toBe(key);
      const r = await admitStudent(admin(), app);
      const account = await db.membership.findUniqueOrThrow({ where: { id: r.studentMembershipId }, select: { user: { select: { birthdate: true, isMinor: true } } } });
      expect({ birthdate: account.user.birthdate?.toISOString().slice(0, 10), isMinor: account.user.isMinor }).toEqual({ birthdate: key, isMinor: minor });
    }
  });

  it("holds the date to the application's own checks: not a date, in the future and under the college's lowest age are refused, and nothing is written", async () => {
    const app = await application("SCRUTINY");
    expect(await refusal(setApplicationBirthdate(admin(), app, "2009-02-30"))).toBe("collegeOffice.refuseDates");
    const tomorrow = new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10);
    expect(await refusal(setApplicationBirthdate(admin(), app, tomorrow))).toBe("collegeOffice.refuseBirthdate");
    expect(await refusal(setApplicationBirthdate(admin(), app, bornAgo(13)))).toBe("collegeOffice.refuseBirthdate");
    expect((await db.collegeApplication.findUniqueOrThrow({ where: { id: app }, select: { birthdate: true } })).birthdate).toBeNull();
  });

  it("is the office's who makes applications: the accounts desk and the principal are refused", async () => {
    const app = await application("SCRUTINY");
    for (const who of ["accounts", "principal"] as const) expect(await refusal(setApplicationBirthdate(ctxOf(who), app, bornAgo(18)))).toBe("access.wrongRoleForThisAction");
  });

  it("closes the application's date once admitted, and on a cancelled application; corrects it before, writing one audit row for each change", async () => {
    const app = await application("FEE_DUE");
    await setApplicationBirthdate(admin(), app, bornAgo(20));
    await setApplicationBirthdate(admin(), app, bornAgo(20));
    await setApplicationBirthdate(admin(), app, bornAgo(21));
    expect(await db.auditLog.count({ where: { schoolId: ids.college, action: "college.admissions.birthdate", targetId: app } })).toBe(2);
    await admitStudent(admin(), app);
    expect(await refusal(setApplicationBirthdate(admin(), app, bornAgo(22)))).toBe("collegeOffice.refuseBirthdateAdmitted");
    const cancelled = await application("CANCELLED");
    expect(await refusal(setApplicationBirthdate(admin(), cancelled, bornAgo(22)))).toBe("collegeOffice.refuseStep");
  });

  it("at the doors: the admission's refusal, and the new door's answers", async () => {
    const app = await application("FEE_DUE");
    const name = `ZZ CDOB Applicant ${n} ${STAMP}`;
    await as("admin");
    const refused = await admitPost(json({}), params(app));
    expect(refused.status).toBe(403);
    expect(await madeFor(name)).toMatchObject({ accounts: 0 });
    expect((await birthdatePost(json({}), params(app))).status).toBe(422);
    const key = bornAgo(18);
    const set = await birthdatePost(json({ birthdateKey: key }), params(app));
    expect(set.status).toBe(200);
    expect(((await set.json()) as { birthdateKey: string | null }).birthdateKey).toBe(key);
    expect((await birthdatePost(json({ birthdateKey: bornAgo(10) }), params(app))).status).toBe(403);
    expect((await admitPost(json({}), params(app))).status).toBe(200);
    await as("principal");
    expect((await birthdatePost(json({ birthdateKey: key }), params(app))).status).toBe(403);
  });
});

describe("what stays as it was", () => {
  it("an application made with a date admits as before", async () => {
    const key = bornAgo(18);
    const app = await application("FEE_DUE", { birthdateKey: key });
    const r = await admitStudent(admin(), app);
    const account = await db.membership.findUniqueOrThrow({ where: { id: r.studentMembershipId }, select: { user: { select: { birthdate: true, isMinor: true } } } });
    expect({ birthdate: account.user.birthdate?.toISOString().slice(0, 10), isMinor: account.user.isMinor }).toEqual({ birthdate: key, isMinor: false });
  });

  it("an application already admitted answers as it stands, its missing date asked of nobody", async () => {
    const app = await application("FEE_DUE", { birthdateKey: bornAgo(18) });
    const first = await admitStudent(admin(), app);
    await db.collegeApplication.update({ where: { id: app }, data: { birthdate: null } });
    expect((await admitStudent(admin(), app)).studentMembershipId).toBe(first.studentMembershipId);
  });

  it("a CAP list with no dates is still imported, and an application is still made from its row without one", async () => {
    // The CET Cell's columns: sr no, application id, name, gender, category, seat type, choice code, merit no.
    const line = `1,ZZDOB${SUFFIX}01,ZZ CDOB Cap Applicant,F,OPEN,GOPENS,BSCPHY,101`;
    const imported = await importAllotments(admin(), ids.capRound!, line);
    expect(imported.added).toBe(1);
    const row = await db.capAllotment.findFirstOrThrow({ where: { roundId: ids.capRound, cetApplicationId: `ZZDOB${SUFFIX}01` }, select: { id: true } });
    const app = await createApplication(admin(), { roundId: ids.capRound!, capAllotmentId: row.id });
    expect(app.birthdateKey).toBeNull();
  });
});

describe("a date of birth before 1900 is refused by a college application, its correction and its admission", () => {
  const applicant = (tag: string) => `ZZ CDOB Floor ${tag} ${STAMP}`;
  const make = (tag: string, birthdateKey: string) =>
    createApplication(admin(), { roundId: ids.round!, programmeId: ids.programme!, applicantName: applicant(tag), birthdateKey, category: "OPEN", quota: "INSTITUTE" });

  it("a college application with a date of birth before 1900 is refused with the sentence, and none is made", async () => {
    try {
      expect(await refusal(make("Early", "1899-12-31"))).toBe("common.birthdateBefore1900");
      expect(await db.collegeApplication.count({ where: { schoolId: ids.college, applicantName: applicant("Early") } })).toBe(0);
    } finally {
      // An application made here would hold the next number, which the suite's own applications take in turn.
      await db.collegeApplication.deleteMany({ where: { schoolId: ids.college, applicantName: applicant("Early") } });
    }
  });

  it("a correction to a date of birth before 1900 is refused with the sentence, and the application keeps its date", async () => {
    const app = await application("SCRUTINY", { birthdateKey: "2008-01-15" });
    expect(await refusal(setApplicationBirthdate(admin(), app, "1899-12-31"))).toBe("common.birthdateBefore1900");
    expect((await db.collegeApplication.findUniqueOrThrow({ where: { id: app }, select: { birthdate: true } })).birthdate?.toISOString().slice(0, 10)).toBe("2008-01-15");
  });

  it("1 January 1900 is taken by a college application and by a correction (a guard)", async () => {
    const made = await make("First", "1900-01-01");
    expect(made.birthdateKey).toBe("1900-01-01");
    // Its number is the next one, which the suite's own applications take in turn: it goes once read.
    await db.collegeApplication.delete({ where: { id: made.id } });
    const app = await application("SCRUTINY");
    await setApplicationBirthdate(admin(), app, "1900-01-01");
    expect((await db.collegeApplication.findUniqueOrThrow({ where: { id: app }, select: { birthdate: true } })).birthdate?.toISOString().slice(0, 10)).toBe("1900-01-01");
  });

  it("an admission refuses an application that holds a date of birth before 1900", async () => {
    const app = await application("FEE_DUE", { birthdateKey: "1850-01-01" });
    const name = (await db.collegeApplication.findUniqueOrThrow({ where: { id: app }, select: { applicantName: true } })).applicantName;
    expect(await refusal(admitStudent(admin(), app))).toBe("common.birthdateBefore1900");
    expect(await madeFor(name)).toMatchObject({ accounts: 0 });
    expect((await db.collegeApplication.findUniqueOrThrow({ where: { id: app }, select: { status: true } })).status).toBe("FEE_DUE");
  });
});
