/**
 * A college records the applicant's date of birth before it admits from an application (decision 0012, the amendment
 * to point 32, (i)): the admission refuses an application with no date, before it writes anything; the office enters
 * or corrects the date on an application not yet admitted, held to the checks the application's making holds it to;
 * and the account the admission makes carries that date, its stored mark following it.
 *
 * The admission holds the date to that same check under the college's seat lock: a date in the future or under the
 * college's lowest age is refused with the college's sentence, before anything is written. The row of an admission
 * says of the date what the read under the lock found. A correction is written by a compare-and-set: only while the
 * application is not admitted, cancelled or refunded and its date stands as it read it. The application's page draws
 * its line on the People page for the office alone. Where a case needs a wait, a transaction of the case's own,
 * through the owner's client, holds a real lock until the case lets it go, and the product's call waits behind it: no
 * case passes by timing. A date that the application's two writers refuse is put on the suite's own application
 * through the owner's client.
 *
 * One scratch ZZ college of this suite's own (its stamp in every name and address), made through the owner
 * connection and removed in afterAll with the accounts its admissions made.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as React from "react";
import { PrismaClient, type Prisma } from "@prisma/client";
import type { ActiveContext } from "@/lib/session";
import { createSession } from "@/lib/session";
import { __resetCookies, __setHeaders } from "../tests/stubs/next-headers";
import { admitStudent, createApplication, importAllotments, setApplicationBirthdate } from "@/lib/college-admissions";
import { COLLEGE_MIN_AGE } from "@/lib/birthdate-rules";
import { translator } from "@/lib/i18n/dictionary";
import { POST as admitPost } from "@/app/api/v1/college/admissions/applications/[applicationId]/admit/route";
import { POST as birthdatePost } from "@/app/api/v1/college/admissions/applications/[applicationId]/birthdate/route";
import ApplicationPage from "@/app/(app)/admin/college-admissions/[applicationId]/page";

// The page is a server component compiled with the classic JSX runtime here, which needs React in scope.
(globalThis as { React?: typeof React }).React = React;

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

/** What the admission made at this college: students, enrolments, fee demands, and the applicant's accounts. */
async function madeFor(applicantName: string) {
  const [students, enrolments, demands, accounts] = await Promise.all([
    db.membership.count({ where: { schoolId: ids.college, role: "STUDENT" } }),
    db.programmeEnrolment.count({ where: { schoolId: ids.college } }),
    db.feeDemand.count({ where: { schoolId: ids.college } }),
    db.user.count({ where: { name: applicantName } }),
  ]);
  return { students, enrolments, demands, accounts };
}

const json = (body: unknown) => new Request("http://localhost/x", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const params = (applicationId: string) => ({ params: Promise.resolve({ applicationId }) });
async function as(who: "admin" | "accounts" | "principal") {
  __resetCookies();
  __setHeaders({});
  await createSession(ids[who]!, { schoolId: ids.college!, role: who === "admin" ? "ADMIN" : who === "accounts" ? "ACCOUNTS" : "PRINCIPAL" });
}

type Write = (tx: Prisma.TransactionClient) => Promise<unknown>;
/**
 * A transaction of the case's own, through the owner's client, holding a lock until the case lets it go, doing first
 * what `release` is given; its pid.
 */
async function hold(lock: Write): Promise<{ pid: number; release: (first?: Write) => Promise<void> }> {
  let release: (first?: Write) => void = () => undefined;
  const released = new Promise<Write | undefined>((resolve) => (release = resolve));
  let held: (pid: number) => void = () => undefined;
  const holding = new Promise<number>((resolve) => (held = resolve));
  const done = db.$transaction(
    async (tx) => {
      const [me] = await tx.$queryRaw<{ pid: number }[]>`SELECT pg_backend_pid() AS pid`;
      await lock(tx);
      held(Number(me!.pid));
      const first = await released;
      if (first) await first(tx);
    },
    { maxWait: 10_000, timeout: 60_000 },
  );
  // A holder that ends before it holds its lock fails the case straight away.
  const pid = await new Promise<number>((resolve, reject) => {
    holding.then(resolve, reject);
    done.then(() => reject(new Error("the holder ended before it held its lock")), reject);
  });
  return { pid, release: async (first?: Write) => (release(first), await done) };
}
/** How many sessions wait behind the holder, until `want` do, `over()` says the call has ended, or ten seconds. */
async function waitBehind(pid: number, want: number, over: () => boolean = () => false): Promise<number> {
  let found = 0;
  for (let i = 0; i < 200; i += 1) {
    const [row] = await db.$queryRaw<{ waiting: bigint }[]>`SELECT count(*) AS waiting FROM pg_stat_activity a WHERE ${pid}::int = ANY(pg_blocking_pids(a.pid))`;
    found = Number(row?.waiting ?? 0);
    if (found >= want || over()) return found;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  return found;
}
function watch(p: Promise<unknown>): () => boolean {
  let settled = false;
  p.then(() => (settled = true), () => (settled = true));
  return () => settled;
}
/** Every string a page's tree holds as a child, in the tree's order; no component of it is called. */
function texts(node: unknown, out: string[] = []): string[] {
  if (typeof node === "string") out.push(node);
  else if (Array.isArray(node)) for (const child of node) texts(child, out);
  else if (node && typeof node === "object" && "props" in node) texts((node as { props: { children?: unknown } }).props.children, out);
  return out;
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

describe("a college's admission holds the date of birth to the application's whole check; its row, a correction's write and the page's line", () => {
  /**
   * An admission of an application of this suite that holds the date given, put on it through the owner's client: the
   * admission's answer in a word, whether nothing was made, and the application's status afterwards.
   */
  async function admissionOf(birthdateKey: string): Promise<(string | boolean)[]> {
    const app = await application("FEE_DUE", { birthdateKey });
    const name = `ZZ CDOB Applicant ${n} ${STAMP}`;
    const before = await madeFor(name);
    const answer = await refusal(admitStudent(admin(), app));
    const nothingMade = JSON.stringify(await madeFor(name)) === JSON.stringify(before);
    const now = await db.collegeApplication.findUniqueOrThrow({ where: { id: app }, select: { status: true } });
    return [answer === "collegeOffice.refuseBirthdate" ? "refused" : answer === "went through" ? "admitted" : answer, nothingMade, now.status];
  }
  /**
   * After a correction: its answer in a word, whether the application still holds the date given, and whether the
   * college's log holds no row of a correction for it.
   */
  async function corrected(app: string, answer: string, key: string): Promise<(string | boolean)[]> {
    const now = await db.collegeApplication.findUniqueOrThrow({ where: { id: app }, select: { birthdate: true } });
    const rows = await db.auditLog.count({ where: { schoolId: ids.college, action: "college.admissions.birthdate", targetId: app } });
    return [answer === "collegeOffice.refuseStep" ? "refused" : answer, now.birthdate?.toISOString().slice(0, 10) === key, rows === 0];
  }

  const WHAT = "the admission's answer, whether nothing was made, and the application's status";

  it("an admission refuses an application that holds a date of birth under the college's lowest age with the college's sentence, and makes nothing", async () => {
    expect(await admissionOf(bornAgo(COLLEGE_MIN_AGE - 1)), WHAT).toEqual(["refused", true, "FEE_DUE"]);
  });

  it("an admission refuses an application that holds a date of birth in the future with the college's sentence, and makes nothing", async () => {
    const ahead = new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10);
    expect(await admissionOf(ahead), WHAT).toEqual(["refused", true, "FEE_DUE"]);
  });

  it("the admission's door answers an application that holds a date under the college's lowest age as it answers one that holds a date before 1900, with the college's sentence", async () => {
    const floor = await application("FEE_DUE", { birthdateKey: "1850-01-01" });
    const under = await application("FEE_DUE", { birthdateKey: bornAgo(COLLEGE_MIN_AGE - 1) });
    const name = `ZZ CDOB Applicant ${n} ${STAMP}`;
    await as("admin");
    const atFloor = await admitPost(json({}), params(floor));
    const refused = await admitPost(json({}), params(under));
    const said = ((await refused.json()) as { error?: string }).error;
    __resetCookies();
    const sentence = translator("en")("collegeOffice.refuseBirthdate", { min: COLLEGE_MIN_AGE });
    const door = [atFloor.status >= 400, refused.status === atFloor.status, said === sentence, (await madeFor(name)).accounts === 0];
    expect(door, "the door: refused at the floor, the same status, the college's sentence, no account").toEqual([true, true, true, true]);
  });

  it("the row of an admission says that a date is held where the office entered it while the admission waited for the college's seat lock", async () => {
    const app = await application("FEE_DUE");
    const key = bornAgo(18);
    // The seat lock of this suite's college, as an admission takes it.
    const lock = await hold((tx) => tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtext(${`college-seats:${ids.college}`}))`);
    let waited = 0;
    let work: Promise<{ studentMembershipId: string } | string> = Promise.resolve("not begun");
    try {
      work = admitStudent(admin(), app).catch((error: unknown) => (error as { key?: string }).key ?? String(error));
      waited = await waitBehind(lock.pid, 1, watch(work));
    } finally {
      // Whatever happened above, the holder enters the date and lets go, and the admission ends before the case leaves.
      await lock.release((tx) => tx.collegeApplication.update({ where: { id: app }, data: { birthdate: new Date(`${key}T00:00:00Z`) } })).finally(() => work);
    }
    const ended = await work;
    const seat = typeof ended === "string" ? null : ended.studentMembershipId;
    const account = seat ? await db.membership.findUniqueOrThrow({ where: { id: seat }, select: { user: { select: { birthdate: true } } } }) : null;
    const row = seat ? await db.auditLog.findFirst({ where: { schoolId: ids.college, action: "student.admit", targetId: seat }, select: { meta: true } }) : null;
    const says = row ? (JSON.parse(row.meta) as { hasBirthdate?: boolean }).hasBirthdate : undefined;
    expect([waited, seat ? "admitted" : ended, account?.user.birthdate?.toISOString().slice(0, 10) === key, says], "sessions waiting, the admission, the account's date, the row's word of a date").toEqual([1, "admitted", true, true]);
  }, 30_000);

  it("a correction whose application was cancelled between its read and its write is refused, and the cancelled application keeps its date and gains no row", async () => {
    const key = bornAgo(20);
    const app = await application("SCRUTINY", { birthdateKey: key });
    // The application's row, held as a writer of it holds it.
    const lock = await hold((tx) => tx.$queryRaw`SELECT id FROM "CollegeApplication" WHERE id = ${app} FOR UPDATE`);
    let waited = 0;
    let work: Promise<string> = Promise.resolve("not begun");
    try {
      work = refusal(setApplicationBirthdate(admin(), app, bornAgo(21)));
      waited = await waitBehind(lock.pid, 1, watch(work));
    } finally {
      // Whatever happened above, the holder cancels the application and lets go before the case leaves.
      await lock.release((tx) => tx.collegeApplication.update({ where: { id: app }, data: { status: "CANCELLED", cancelledAt: new Date() } })).finally(() => work);
    }
    expect([waited, ...(await corrected(app, await work, key))], "sessions waiting, the correction's answer, the date kept, and no row").toEqual([1, "refused", true, true]);
  }, 30_000);

  it("a correction whose application moved to scrutiny between its read and its write is written", async () => {
    const app = await application("APPLIED", { birthdateKey: bornAgo(20) });
    const key = bornAgo(21);
    // The application's row, held as a writer of it holds it.
    const lock = await hold((tx) => tx.$queryRaw`SELECT id FROM "CollegeApplication" WHERE id = ${app} FOR UPDATE`);
    let waited = 0;
    let work: Promise<string> = Promise.resolve("not begun");
    try {
      work = refusal(setApplicationBirthdate(admin(), app, key));
      waited = await waitBehind(lock.pid, 1, watch(work));
    } finally {
      // Whatever happened above, the holder moves the application to scrutiny and lets go before the case leaves.
      await lock.release((tx) => tx.collegeApplication.update({ where: { id: app }, data: { status: "SCRUTINY" } })).finally(() => work);
    }
    const [answer, held, noRow] = await corrected(app, await work, key);
    expect([waited, answer, held, !noRow], "sessions waiting, the correction's answer, the new date held, and a row logged").toEqual([1, "went through", true, true]);
  }, 30_000);

  it("a refunded application's date is closed, as a cancelled one's is, and nothing is written (a guard)", async () => {
    const key = bornAgo(20);
    const app = await application("REFUNDED", { birthdateKey: key });
    const answer = await refusal(setApplicationBirthdate(admin(), app, bornAgo(21)));
    expect(await corrected(app, answer, key), "a refunded application: the correction's answer, the date kept, and no row").toEqual(["refused", true, true]);
  });

  it("the page draws its line on the People page under an admitted application for the office, and for neither the head nor the accounts desk", async () => {
    const app = await application("FEE_DUE", { birthdateKey: bornAgo(18) });
    await admitStudent(admin(), app);
    const line = translator("en")("collegeOffice.refuseBirthdateAdmitted");
    const drawn: number[] = [];
    for (const who of ["admin", "principal", "accounts"] as const) {
      await as(who);
      const tree = await ApplicationPage({ params: Promise.resolve({ applicationId: app }), searchParams: Promise.resolve({}) });
      drawn.push(texts(tree).filter((text) => text === line).length);
    }
    __resetCookies();
    expect(drawn.join("/"), "the line drawn for the office, the head and the accounts desk").toBe("1/0/0");
  }, 30_000);

  it("an application whose applicant reaches the college's lowest age today is admitted (a guard)", async () => {
    const key = bornAgo(COLLEGE_MIN_AGE, 0);
    const app = await application("FEE_DUE", { birthdateKey: key });
    const admitted = await admitStudent(admin(), app);
    const account = await db.membership.findUniqueOrThrow({ where: { id: admitted.studentMembershipId }, select: { user: { select: { birthdate: true, isMinor: true } } } });
    expect([account.user.birthdate?.toISOString().slice(0, 10) === key, account.user.isMinor], "the account's date and its mark").toEqual([true, true]);
  });
});
