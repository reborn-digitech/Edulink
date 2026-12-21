/**
 * THE OFFICE OF A SCHOOL A PERSON HAS LEFT, AND THEIR DATE OF BIRTH, AS THE APPLICATION ROLE (decision 0012's amendment
 * to point 32, clause (h); decision 0013, rule 1). The office of a school a person has left does not add, change or
 * clear their date of birth while they are a student at another school or college: the office where they study now
 * does. Where they are a student nowhere, the office of a school they left adds it, unless rule 1's limit holds there.
 * At a school Shalaghar has checked, the answer is a sentence of its own, in a school's words or a college's by the
 * acting school's kind, given after the answer to a save of the date on file, the answer for the acting member's own
 * date and rule 1's limit, which does not hold there. At a school not checked the answer is rule 1's, the one sentence
 * the writer gives there to every person rule 1 names, such a person among them, which says the school, or the
 * college, has not been checked yet and that this cannot be done here. Nothing is written with either. At a checked
 * school the People list marks such a former pupil's row (birthdateElsewhere), at its door and on the web's page, and
 * at a school not checked it marks none; the words for a person's own date of birth give the sentence on the check
 * only where the limit holds at every school whose office could otherwise add or change the date.
 *
 * src/lib/db.ts connects as the app role (DATABASE_URL put back to it before anything imports db.ts): a person's places
 * at other schools, and a school's mark, are read only under the binding each read gives itself. The People page, its
 * action and the two doors run under an office member's session cookie, as their request would. Set-up, clean-up and
 * every read-back go through a second, owner client. Skipped where the configuration has one role.
 *
 * ZZ schools marked as test fixtures and ZZ-named accounts of this suite's own, removed afterwards.
 */
import { inspect } from "node:util";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const ENV = await vi.hoisted(async () => {
  const app = process.env.DATABASE_APP_URL;
  const admin = process.env.DATABASE_ADMIN_URL;
  let appUser: string | null = null;
  try {
    if (app && admin && new URL(app).username !== new URL(admin).username) appUser = new URL(app).username;
  } catch {
    appUser = null;
  }
  if (appUser) process.env.DATABASE_URL = app;
  return { appUser, admin };
});
/** The accounts whose places cannot be read, for the length of a case: the stand-in for forUser below fails their read. */
const UNREADABLE = vi.hoisted(() => ({ accounts: new Set<string>() }));
/** What the People page hands each row's menu, as the stand-in for the menu records it. */
const MENUS = vi.hoisted(() => ({ handed: [] as Record<string, unknown>[] }));

vi.mock("next/cache", () => ({ revalidatePath: () => undefined, revalidateTag: () => undefined }));
vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  useRouter: () => ({ refresh() {}, push() {}, replace() {}, prefetch() {} }),
  usePathname: () => "/admin/people",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/lib/tenant-context", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/tenant-context")>();
  return {
    ...real,
    forUser: <T>(userId: string, work: () => Promise<T>): Promise<T> =>
      UNREADABLE.accounts.has(userId) ? Promise.reject(new Error("the read of this account's places fails for the length of a case")) : real.forUser(userId, work),
  };
});
vi.mock("@/app/(app)/admin/people/directory-menu", () => ({
  DirectoryMenu: (props: Record<string, unknown>) => {
    MENUS.handed.push(props);
    return null;
  },
}));

import * as React from "react";
import { prerenderToNodeStream } from "react-dom/static";
import { PrismaClient } from "@prisma/client";
import { __resetCookies, __setHeaders } from "../tests/stubs/next-headers";
import { db } from "@/lib/db";
import type { Role } from "@/lib/constants";
import { createSession } from "@/lib/session";
import * as birthdates from "@/lib/birthdate";
import { I18nProvider } from "@/lib/i18n/provider";
import { dictionaryAsset } from "@/lib/i18n/asset";
import { ToastProvider } from "@/components/ui/toast";
import { setBirthdateAction } from "@/app/(app)/admin/people/actions";
import { POST as officePost } from "@/app/api/v1/admin/people/[membershipId]/birthdate/route";
import { GET as peopleGet } from "@/app/api/v1/admin/people/route";
import DirectoryPage from "@/app/(app)/admin/people/page";

(globalThis as { React?: typeof React }).React = React;

const owner = new PrismaClient(ENV.admin ? { datasourceUrl: ENV.admin } : undefined);
const STAMP = Date.now();
const TAIL = String(STAMP).slice(-9);
const PREFIX = `ZZ Where They Study ${STAMP.toString(36)}`;
const MAIL = (who: string) => `zz-where-they-study-${who}-${STAMP}@test.invalid`;

/** The suite's schools: A, B, O and P checked; U and V not checked; K a college, checked; W a college, not checked. P is the school whose People list is read whole. */
type At = "A" | "B" | "O" | "P" | "U" | "V" | "K" | "W";
const KIND: Record<At, { checked: boolean; college: boolean }> = {
  A: { checked: true, college: false }, B: { checked: true, college: false }, O: { checked: true, college: false }, P: { checked: true, college: false },
  U: { checked: false, college: false }, V: { checked: false, college: false }, K: { checked: true, college: true },
  W: { checked: false, college: true },
};
const schoolName = (at: At) => `${PREFIX} School ${at}`;

const SCHOOL = "This person was a pupil of this school and is a student at another school or college now. The office where they study now adds or changes their date of birth.";
const COLLEGE = "This person was a student of this college and is a student at another college or school now. The office where they study now adds or changes their date of birth.";
const OWN = "You cannot enter or change your own date of birth, even as a member of the office.";
const NOT_HERE = "Shalaghar has not checked this school yet, and this cannot be done here.";
const NOT_HERE_COLLEGE = "Shalaghar has not checked this college yet, and this cannot be done here.";

const ids: Record<string, string> = {};
const people: string[] = [];
const schools: string[] = [];
let seq = 0;

const daysBack = (days: number) => new Date(Date.now() - days * 86_400_000);
const born = (key: string) => new Date(`${key}T00:00:00.000Z`);

async function school(at: At): Promise<string> {
  const id = (
    await owner.school.create({
      data: {
        isTestFixture: true, name: schoolName(at), slug: `zz-where-they-study-${at.toLowerCase()}-${STAMP}`, code: `ZWS${at}${TAIL}`, contactEmail: MAIL(`school-${at.toLowerCase()}`), timezone: "Asia/Kolkata",
        ...(KIND[at].checked ? { verifiedAt: new Date() } : {}),
        ...(KIND[at].college ? { kind: "COLLEGE" } : {}),
      },
      select: { id: true },
    })
  ).id;
  schools.push(id);
  return id;
}
/** The operator's check of a school, set or taken away by the owner's client for the length of a case. */
const check = (at: At, on: boolean) => owner.school.update({ where: { id: ids[at]! }, data: { verifiedAt: on ? new Date() : null } });

/** An account of this suite: its address proved, no date of birth and the mark "not under eighteen", unless said otherwise. */
async function person(tag: string, data: Record<string, unknown> = {}): Promise<string> {
  const id = (await owner.user.create({ data: { name: `${PREFIX} ${tag}`, email: MAIL(tag.toLowerCase()), prefs: "{}", isTestFixture: true, emailVerifiedAt: new Date(), birthdate: null, isMinor: false, ...data }, select: { id: true } })).id;
  people.push(id);
  return id;
}
/** A place of a role at one of the suite's schools: on the roll and active, unless said to have left or to be paused. */
async function seat(account: string, at: At, role: string, how: { left?: boolean; paused?: boolean } = {}): Promise<string> {
  seq += 1;
  const data = {
    userId: account, schoolId: ids[at]!, role, status: how.paused ? "SUSPENDED" : "ACTIVE", joinedAt: daysBack(300), leftAt: how.left ? daysBack(30) : null,
    ...(how.paused ? { suspendedAt: daysBack(40), suspendedReason: "a reason of this suite's own" } : {}),
    ...(role === "STUDENT" ? { studentCode: `STU-ZWS${TAIL.slice(-5)}-${seq}` } : {}),
  };
  return (await owner.membership.create({ data, select: { id: true } })).id;
}
/** A former pupil of one of the suite's schools, with no date of birth unless one is given: the account, and their place there as a former pupil. */
async function formerPupil(tag: string, at: At, data: Record<string, unknown> = {}, how: { left?: boolean; paused?: boolean } = {}): Promise<{ account: string; place: string }> {
  const account = await person(tag, { isMinor: true, ...data });
  return { account, place: await seat(account, at, "ALUMNUS", how) };
}

/** An account's date of birth and stored mark, as they stand. */
async function dateOf(account: string) {
  const row = await owner.user.findUniqueOrThrow({ where: { id: account }, select: { birthdate: true, isMinor: true } });
  return { birthdate: row.birthdate ? row.birthdate.toISOString().slice(0, 10) : null, isMinor: row.isMinor };
}
/** What a writer of a date of birth would leave for a person: the date, the mark, the log's rows of a date set for their places, and the notices sent to them. */
async function recordOf(account: string) {
  const places = (await owner.membership.findMany({ where: { userId: account }, select: { id: true } })).map((place) => place.id);
  return {
    ...(await dateOf(account)),
    log: await owner.auditLog.count({ where: { action: "user.birthdate.set", OR: [{ actorUserId: account }, { targetId: { in: places } }] } }),
    notices: await owner.notification.count({ where: { userId: account } }),
  };
}
/** What the school where a person studies is told of a changed date of birth: its log's rows and the notices to a member of its office. */
async function toldAt(at: At, officer: string) {
  return {
    log: await owner.auditLog.count({ where: { schoolId: ids[at]!, action: "user.birthdate.changedElsewhere" } }),
    notices: await owner.notification.count({ where: { userId: officer } }),
  };
}

/** Work done as a person signed in at one of the suite's schools in a role: under that session's cookie, removed again. */
async function signedIn<T>(account: string, at: At, role: string, work: () => Promise<T>): Promise<T> {
  __resetCookies();
  const own = await createSession(account, { schoolId: ids[at]!, role: role as Role });
  try {
    return await work();
  } finally {
    __resetCookies();
    await owner.session.deleteMany({ where: { id: own } });
  }
}
/** A page drawn whole, as tests/people-member-filter.test.ts draws the People page. */
async function shell(child: React.ReactNode): Promise<string> {
  const { prelude } = await prerenderToNodeStream(React.createElement(I18nProvider, { locale: "en", href: dictionaryAsset("en").href } as Parameters<typeof I18nProvider>[0], React.createElement(ToastProvider, null, child)));
  const chunks: Buffer[] = [];
  for await (const chunk of prelude) chunks.push(Buffer.from(chunk as Uint8Array));
  return Buffer.concat(chunks).toString("utf8");
}

const json = (body: unknown) => new Request("http://localhost/api/v1/admin/people/a-place/birthdate", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
type Answer = { status: number; body: Record<string, unknown> };
const answer = async (res: Response): Promise<Answer> => ({ status: res.status, body: (await res.json()) as Record<string, unknown> });
/** The office's writer, by the People page's action and at its door: a place and the date, "" for none. */
const officeSet = (officer: string, at: At, place: string, dateKey: string) => signedIn(officer, at, "ADMIN", () => setBirthdateAction(place, dateKey));
const officeDoor = (officer: string, at: At, place: string, dateKey: string) =>
  signedIn(officer, at, "ADMIN", async () => answer(await officePost(json({ dateKey: dateKey === "" ? null : dateKey }), { params: Promise.resolve({ membershipId: place }) })));
/** The People page's action's answer in a word: "saved", or the key of its refusal. The two keys of clause (h)'s answer, a school's and a college's, and the two of rule 1's at a school not checked; and at the door, the sentence itself. */
const said = (result: { ok: boolean; errorKey?: string }): string => (result.ok ? "saved" : (result.errorKey ?? "refused with no key"));
const REFUSED = "refusal.birthdateWhereTheyStudy";
const REFUSED_COLLEGE = "refusal.birthdateWhereTheyStudyCollege";
const LIMIT = "refusal.schoolNotCheckedNotHere";
const LIMIT_COLLEGE = "refusal.collegeNotCheckedNotHere";
const refusedAtTheDoor = (sentence: string) => ({ status: 422, body: expect.objectContaining({ error: sentence }) });

/** The People list at its door, as a member of the office of one of the suite's schools asks it: the status, the number of rows, and, for each place named, in the order named, what its row carries of birthdateElsewhere ("no key" where it carries none, "no row" where the page does not hold the place). */
const peopleAt = (officer: string, at: At, query: string, places: string[]) =>
  signedIn(officer, at, "ADMIN", async () => {
    const res = await peopleGet(new Request(`http://localhost/api/v1/admin/people${query}`));
    const body = (await res.json()) as { members?: Record<string, unknown>[] };
    const rows = new Map((body.members ?? []).map((row) => [String(row.membershipId), "birthdateElsewhere" in row ? row.birthdateElsewhere : "no key"]));
    return [res.status, rows.size, ...places.map((place) => (rows.has(place) ? rows.get(place) : "no row"))];
  });

/** The words for a person's own date of birth, as the one helper gives them for an account and the school a page is of: whether in a college's form, and whether the sentence on the check follows. */
const lockOf = async (account: string, page: At) => {
  const lock = await birthdates.ownBirthdateLock(account, ids[page]!);
  return lock.reason === "STUDENT" ? { college: lock.college, afterCheck: lock.afterCheck } : { reason: lock.reason };
};
const words = (college: boolean, afterCheck: boolean) => ({ college, afterCheck });

beforeAll(async () => {
  if (!ENV.appUser) return;
  for (const at of ["A", "B", "O", "P", "U", "V", "K", "W"] as const) ids[at] = await school(at);
  // A member of the office at each school that acts, and at B, the school that is told when another school changes its pupil's date of birth.
  for (const at of ["A", "B", "P", "U", "K", "W"] as const) {
    ids[`office${at}`] = await person(`OfficeOf${at}`);
    ids[`office${at}Place`] = await seat(ids[`office${at}`]!, at, "ADMIN");
  }
}, 60_000);

afterAll(async () => {
  __resetCookies();
  __setHeaders({});
  UNREADABLE.accounts.clear();
  if (schools.length > 0 || people.length > 0) {
    await owner.auditLog.deleteMany({ where: { OR: [{ schoolId: { in: schools } }, { actorUserId: { in: people } }, { targetId: { in: people } }] } });
    await owner.notification.deleteMany({ where: { userId: { in: people } } });
    await owner.session.deleteMany({ where: { userId: { in: people } } });
    // The schools' own rows go with them: every place.
    await owner.school.deleteMany({ where: { id: { in: schools } } });
    await owner.user.deleteMany({ where: { id: { in: people } } });
  }
  await owner.$disconnect();
});

describe.skipIf(!ENV.appUser)("the office of a school a person has left, and their date of birth, as the application role", () => {
  it("arrange: the app's own client is the app role, which neither owns the tables nor bypasses row security", async () => {
    const [who] = await db.$queryRaw<{ name: string; bypass: boolean; superuser: boolean }[]>`SELECT current_user::text AS name, r.rolbypassrls AS bypass, r.rolsuper AS superuser FROM pg_roles r WHERE r.rolname = current_user`;
    expect(who).toEqual({ name: ENV.appUser, bypass: false, superuser: false });
  });

  it("the office of a school a person has left does not add, change or clear their date of birth while they are a student at another school or college", async () => {
    const none = await formerPupil("NoDate", "A");
    await seat(none.account, "B", "STUDENT");
    const dated = await formerPupil("Dated", "A", { birthdate: born("2012-03-04") });
    await seat(dated.account, "B", "STUDENT");
    const saves: [string, { account: string; place: string }, string][] = [
      ["a date where none is on file", none, "2012-01-02"],
      ["another date where one is on file", dated, "2012-03-05"],
      ["no date where one is on file", dated, ""],
    ];
    for (const [what, who, dateKey] of saves) {
      const before = await recordOf(who.account);
      const told = await toldAt("B", ids.officeB!);
      expect(said(await officeSet(ids.officeA!, "A", who.place, dateKey)), `${what}, by the People page's action`).toBe(REFUSED);
      expect(await officeDoor(ids.officeA!, "A", who.place, dateKey), `${what}, at the door`).toEqual(refusedAtTheDoor(SCHOOL));
      expect(await recordOf(who.account), `${what}: the date, the mark, the log and the person's notices afterwards`).toEqual(before);
      expect(await toldAt("B", ids.officeB!), `${what}: what the school where they study is told`).toEqual(told);
    }
    // A former pupil's place that is paused at the school they left.
    const paused = await formerPupil("PausedHere", "A", {}, { paused: true });
    await seat(paused.account, "B", "STUDENT");
    const pausedBefore = await recordOf(paused.account);
    expect(said(await officeSet(ids.officeA!, "A", paused.place, "2012-01-02")), "through a former pupil's place that is paused").toBe(REFUSED);
    expect(await recordOf(paused.account), "through a former pupil's place that is paused: afterwards").toEqual(pausedBefore);
    // A row the list answers with no key, and its save once the person is a student at B.
    const began = await formerPupil("NoKeyOnTheList", "A");
    expect(await peopleAt(ids.officeA!, "A", `?member=${began.place}`, [began.place]), "the list, while the person is a student nowhere").toEqual([200, 1, "no key"]);
    await seat(began.account, "B", "STUDENT");
    const beganBefore = await recordOf(began.account);
    expect(said(await officeSet(ids.officeA!, "A", began.place, "2012-01-02")), "a save, once the person is a student at B").toBe(REFUSED);
    expect(await recordOf(began.account), "a save, once the person is a student at B: afterwards").toEqual(beganBefore);
  }, 120_000);

  it("a place of study that is paused counts, and one that has been left does not", async () => {
    const paused = await formerPupil("StudyPaused", "A");
    await seat(paused.account, "B", "STUDENT", { paused: true });
    const before = await recordOf(paused.account);
    expect(said(await officeSet(ids.officeA!, "A", paused.place, "2012-02-03")), "a place of study that is paused").toBe(REFUSED);
    expect(await recordOf(paused.account), "a place of study that is paused: afterwards").toEqual(before);
    const left = await formerPupil("StudyLeft", "A");
    await seat(left.account, "B", "STUDENT", { left: true });
    expect(said(await officeSet(ids.officeA!, "A", left.place, "2012-02-03")), "a place of study that has been left").toBe("saved");
    expect(await dateOf(left.account), "a place of study that has been left: afterwards").toEqual({ birthdate: "2012-02-03", isMinor: true });
    const pending = await formerPupil("StudyPending", "A");
    await owner.membership.create({ data: { userId: pending.account, schoolId: ids.B!, role: "STUDENT", status: "PENDING", joinedAt: daysBack(3), leftAt: null } });
    expect(said(await officeSet(ids.officeA!, "A", pending.place, "2012-02-04")), "a place of study whose status is PENDING").toBe("saved");
    expect(await dateOf(pending.account), "a place of study whose status is PENDING: afterwards").toEqual({ birthdate: "2012-02-04", isMinor: true });
  }, 60_000);

  it("the office of the school where the person studies now adds, changes and clears it (a guard)", async () => {
    const pupil = await formerPupil("StudiesAtB", "A");
    const place = await seat(pupil.account, "B", "STUDENT");
    expect(said(await officeSet(ids.officeB!, "B", place, "2012-04-05")), "adds").toBe("saved");
    expect(await dateOf(pupil.account), "after the adding").toEqual({ birthdate: "2012-04-05", isMinor: true });
    expect(await officeDoor(ids.officeB!, "B", place, "2012-04-06"), "changes, at the door").toMatchObject({ status: 200 });
    expect(await dateOf(pupil.account), "after the change").toEqual({ birthdate: "2012-04-06", isMinor: true });
    expect(said(await officeSet(ids.officeB!, "B", place, "")), "clears").toBe("saved");
    expect(await dateOf(pupil.account), "after the clearing").toEqual({ birthdate: null, isMinor: true });
  }, 60_000);

  it("where the person is a student nowhere, the office of a school they left adds the date, and at a school Shalaghar has not checked the limit answers as for any member, in the sentence that the school has not been checked yet and that this cannot be done here", async () => {
    const nowhere = await formerPupil("StudiesNowhere", "A");
    expect(said(await officeSet(ids.officeA!, "A", nowhere.place, "2012-05-06")), "a former pupil of A who is a student nowhere").toBe("saved");
    expect(await dateOf(nowhere.account), "a former pupil of A who is a student nowhere: afterwards").toEqual({ birthdate: "2012-05-06", isMinor: true });
    const limited = await formerPupil("LeftAnother", "U");
    await seat(limited.account, "O", "STUDENT", { left: true });
    const before = await recordOf(limited.account);
    expect(said(await officeSet(ids.officeU!, "U", limited.place, "2012-05-06")), "a former pupil of U who is a student nowhere and has a place left at O").toBe(LIMIT);
    expect(await recordOf(limited.account), "a former pupil of U who is a student nowhere and has a place left at O: afterwards").toEqual(before);
    const teachesAtB = await formerPupil("TeachesAtB", "A");
    await seat(teachesAtB.account, "B", "TEACHER");
    expect(said(await officeSet(ids.officeA!, "A", teachesAtB.place, "2001-05-07")), "one who teaches at B and is a student nowhere").toBe("saved");
    expect(await dateOf(teachesAtB.account), "one who teaches at B and is a student nowhere: afterwards").toEqual({ birthdate: "2001-05-07", isMinor: false });
  }, 60_000);

  it("at a school Shalaghar has not checked, a former pupil who is a student at B, a former pupil with a place left at O and a teacher with a post left at O are each answered by rule 1's sentence, and nothing is written", async () => {
    const studies = await formerPupil("SameStudiesAtB", "U");
    await seat(studies.account, "B", "STUDENT");
    const nowhere = await formerPupil("SameLeftAtO", "U");
    await seat(nowhere.account, "O", "STUDENT", { left: true });
    const teacher = await person("SameTeacherAtU");
    const post = await seat(teacher, "U", "TEACHER");
    await seat(teacher, "O", "TEACHER", { left: true });
    const each: [string, string, string, string][] = [
      ["a former pupil of U who is a student at B", studies.account, studies.place, "2012-11-01"],
      ["a former pupil of U with a place left at O", nowhere.account, nowhere.place, "2012-11-02"],
      ["a teacher at U with a post left at O", teacher, post, "1990-11-03"],
    ];
    for (const [what, account, place, dateKey] of each) {
      const before = await recordOf(account);
      expect(said(await officeSet(ids.officeU!, "U", place, dateKey)), `${what}, by the People page's action`).toBe(LIMIT);
      expect(await officeDoor(ids.officeU!, "U", place, dateKey), `${what}, at the door`).toEqual(refusedAtTheDoor(NOT_HERE));
      expect(await recordOf(account), `${what}: afterwards`).toEqual(before);
    }
  }, 60_000);

  it("a save of the date on file is answered as saved and writes nothing; at a school Shalaghar has not checked, a former pupil's row is answered by rule 1's sentence that the school has not been checked yet and that this cannot be done here", async () => {
    const onFile = await formerPupil("DateOnFile", "A", { birthdate: born("2012-07-08") });
    await seat(onFile.account, "B", "STUDENT");
    const before = await recordOf(onFile.account);
    const told = await toldAt("B", ids.officeB!);
    expect(said(await officeSet(ids.officeA!, "A", onFile.place, "2012-07-08")), "the date on file, by the People page's action").toBe("saved");
    expect(await officeDoor(ids.officeA!, "A", onFile.place, "2012-07-08"), "the date on file, at the door").toMatchObject({ status: 200 });
    expect([await recordOf(onFile.account), await toldAt("B", ids.officeB!)], "the date on file: afterwards").toEqual([before, told]);
    const ofU = await formerPupil("OfU", "U");
    await seat(ofU.account, "B", "STUDENT");
    const beforeAtU = await recordOf(ofU.account);
    expect(said(await officeSet(ids.officeU!, "U", ofU.place, "2012-07-09")), "at U, by the People page's action").toBe(LIMIT);
    expect(await officeDoor(ids.officeU!, "U", ofU.place, "2012-07-09"), "at U, at the door").toEqual(refusedAtTheDoor(NOT_HERE));
    expect(await recordOf(ofU.account), "at U: afterwards").toEqual(beforeAtU);
  }, 60_000);

  it("at a college Shalaghar has not checked, a former pupil's row is answered by rule 1's sentence in a college's words, that the college has not been checked yet and that this cannot be done here", async () => {
    const ofW = await formerPupil("OfW", "W");
    await seat(ofW.account, "B", "STUDENT");
    const before = await recordOf(ofW.account);
    expect(said(await officeSet(ids.officeW!, "W", ofW.place, "2012-07-10")), "at W, by the People page's action").toBe(LIMIT_COLLEGE);
    expect(await officeDoor(ids.officeW!, "W", ofW.place, "2012-07-10"), "at W, at the door").toEqual(refusedAtTheDoor(NOT_HERE_COLLEGE));
    expect(await recordOf(ofW.account), "at W: afterwards").toEqual(before);
  }, 60_000);

  it("the refusal answers a former pupil's row, whatever other place the person holds at the school", async () => {
    const both = await formerPupil("TwoPlacesAtA", "A");
    await seat(both.account, "A", "TEACHER");
    await seat(both.account, "B", "STUDENT");
    const before = await recordOf(both.account);
    expect(said(await officeSet(ids.officeA!, "A", both.place, "2001-08-09")), "the People page's action").toBe(REFUSED);
    expect(await officeDoor(ids.officeA!, "A", both.place, "2001-08-09"), "the door").toEqual(refusedAtTheDoor(SCHOOL));
    expect(await recordOf(both.account), "afterwards").toEqual(before);
  }, 60_000);

  it("the office sets the date of birth of a member of its staff through their staff post (a guard)", async () => {
    const staff = await person("OnTheStaffOfA", { isMinor: true });
    await seat(staff, "A", "ALUMNUS");
    const post = await seat(staff, "A", "TEACHER");
    await seat(staff, "B", "STUDENT");
    expect(said(await officeSet(ids.officeA!, "A", post, "2001-08-09")), "a member of staff who is a student at B").toBe("saved");
    expect(await dateOf(staff), "afterwards").toEqual({ birthdate: "2001-08-09", isMinor: false });
  }, 60_000);

  it("no writer sets a person's own date of birth where they are a student anywhere: the office's writer answers so through any place of the acting member's own (a guard)", async () => {
    const member = await person("OfficeMemberOfA", { isMinor: true });
    await seat(member, "A", "ADMIN");
    const own = await seat(member, "A", "ALUMNUS");
    await seat(member, "B", "STUDENT");
    const before = await recordOf(member);
    expect(said(await officeSet(member, "A", own, "1999-01-02")), "the People page's action").toBe("refusal.notYourOwnBirthdate");
    expect(await officeDoor(member, "A", own, "1999-01-02"), "the door").toEqual(refusedAtTheDoor(OWN));
    expect(await recordOf(member), "afterwards").toEqual(before);
  }, 60_000);

  it("a college's office is answered in a college's words", async () => {
    const student = await formerPupil("OfTheCollege", "K");
    await seat(student.account, "B", "STUDENT");
    const before = await recordOf(student.account);
    expect(said(await officeSet(ids.officeK!, "K", student.place, "2005-09-10")), "the People page's action").toBe(REFUSED_COLLEGE);
    expect(await officeDoor(ids.officeK!, "K", student.place, "2005-09-10"), "the door").toEqual(refusedAtTheDoor(COLLEGE));
    expect(await recordOf(student.account), "afterwards").toEqual(before);
  }, 60_000);

  it("the office of the school where a person studies now sets their date of birth through any place of theirs there (a guard)", async () => {
    const pupil = await formerPupil("TwoPlacesOfStudyAtA", "A");
    const study = await seat(pupil.account, "A", "STUDENT");
    expect(said(await officeSet(ids.officeA!, "A", pupil.place, "2012-10-11")), "through the first of their two places at A").toBe("saved");
    expect(await dateOf(pupil.account), "after the first").toEqual({ birthdate: "2012-10-11", isMinor: true });
    expect(said(await officeSet(ids.officeA!, "A", study, "2012-10-12")), "through the second").toBe("saved");
    expect(await dateOf(pupil.account), "after the second").toEqual({ birthdate: "2012-10-12", isMinor: true });
  }, 60_000);

  it("where a person's places cannot be read, the save writes nothing, and the list answers its other rows", async () => {
    const unread = await formerPupil("ListedOne", "A");
    await seat(unread.account, "B", "STUDENT");
    const other = await formerPupil("ListedTwo", "A");
    await seat(other.account, "B", "STUDENT");
    const before = await recordOf(unread.account);
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    UNREADABLE.accounts.add(unread.account);
    try {
      expect(said(await officeSet(ids.officeA!, "A", unread.place, "2012-09-10")), "the save, by the People page's action").toBe("common.tryAgainMoment");
      expect(await officeDoor(ids.officeA!, "A", unread.place, "2012-09-10"), "the save, at the door").toMatchObject({ status: 500 });
      expect(await recordOf(unread.account), "the save: afterwards").toEqual(before);
      logged.mockClear();
      expect(await peopleAt(ids.officeA!, "A", `?role=ALUMNUS&q=${encodeURIComponent(`${PREFIX} Listed`)}`, [unread.place, other.place]), "the list: the row that was not read, and the other").toEqual([200, 2, "no key", true]);
      const lines = inspect(logged.mock.calls, { depth: 6 });
      expect([lines.includes("[student-place]"), lines.includes(unread.place), lines.includes(`${PREFIX} ListedOne`), lines.includes(MAIL("listedone"))], "the line logged for the row that was not read: its tag and the place's id, and neither the person's name nor their address").toEqual([true, true, false, false]);
      MENUS.handed.length = 0;
      await signedIn(ids.officeA!, "A", "ADMIN", async () => shell(await DirectoryPage({ searchParams: Promise.resolve({ role: "ALUMNUS", q: `${PREFIX} Listed` }) })));
      const handedThere = new Map(MENUS.handed.map((props) => [String(props.membershipId), props.birthdateElsewhere]));
      expect([handedThere.size, handedThere.get(unread.place), handedThere.get(other.place)], "the web's page: the menus drawn, and what the two rows' menus are handed").toEqual([2, false, true]);
    } finally {
      UNREADABLE.accounts.delete(unread.account);
      logged.mockRestore();
    }
  }, 60_000);

  it("the People list marks a former pupil's row where the person is a student at another school or college now, and no other row", async () => {
    const marked = await formerPupil("ListMarked", "P");
    await seat(marked.account, "B", "STUDENT");
    const nowhere = await formerPupil("ListNowhere", "P");
    const pupil = await person("ListPupil", { isMinor: true });
    const pupilPlace = await seat(pupil, "P", "STUDENT");
    await seat(pupil, "B", "STUDENT");
    const teacher = await person("ListTeacher");
    const teacherPlace = await seat(teacher, "P", "TEACHER");
    await seat(teacher, "B", "STUDENT");
    const staff = await person("ListStaff");
    const staffPlace = await seat(staff, "P", "SUPPORT");
    await seat(staff, "B", "STUDENT");
    const paused = await formerPupil("ListPaused", "P", {}, { paused: true });
    await seat(paused.account, "B", "STUDENT");
    const closed = await formerPupil("ListClosed", "P", {}, { left: true });
    await seat(closed.account, "B", "STUDENT");
    const office = ids.officeP!;
    expect(await peopleAt(office, "P", "?role=ALUMNUS", [marked.place, nowhere.place]), "the page of former pupils: one who is a student at B, one who is a student nowhere").toEqual([200, 2, true, "no key"]);
    expect(await peopleAt(office, "P", `?member=${marked.place}`, [marked.place]), "the row asked for by its id").toEqual([200, 1, true]);
    expect(await peopleAt(office, "P", `?q=${encodeURIComponent(`${PREFIX} ListMarked`)}&role=ALUMNUS&status=ACTIVE`, [marked.place]), "the row as the phone's person screen asks for it").toEqual([200, 1, true]);
    expect(await peopleAt(office, "P", "?role=ALUMNUS&status=SUSPENDED", [paused.place]), "a former pupil's row that is paused").toEqual([200, 1, true]);
    expect(await peopleAt(office, "P", "?role=ALUMNUS&status=LEFT", [closed.place]), "a former pupil's row that has been closed").toEqual([200, 1, "no key"]);
    expect(await peopleAt(office, "P", "", [pupilPlace, teacherPlace, staffPlace, ids.officePPlace!]), "the first page: a pupil, a teacher and a member of staff, each a student at B too, and the office's own member").toEqual([200, 4, "no key", "no key", "no key", "no key"]);
    MENUS.handed.length = 0;
    await signedIn(office, "P", "ADMIN", async () => shell(await DirectoryPage({ searchParams: Promise.resolve({ role: "ALUMNUS" }) })));
    const handed = new Map(MENUS.handed.map((props) => [String(props.membershipId), props.birthdateElsewhere]));
    expect([handed.size, handed.get(marked.place), handed.get(nowhere.place)], "the web's page of former pupils: the menus drawn, and what the two rows' menus are handed").toEqual([2, true, false]);
  }, 120_000);

  it("at a school Shalaghar has not checked, the People list marks no former pupil's row, at its door and on the web's page", async () => {
    const studies = await formerPupil("UListStudies", "U");
    await seat(studies.account, "B", "STUDENT");
    const nowhere = await formerPupil("UListNowhere", "U");
    const query = `${PREFIX} UList`;
    expect(await peopleAt(ids.officeU!, "U", `?role=ALUMNUS&q=${encodeURIComponent(query)}`, [studies.place, nowhere.place]), "the list at U").toEqual([200, 2, "no key", "no key"]);
    MENUS.handed.length = 0;
    await signedIn(ids.officeU!, "U", "ADMIN", async () => shell(await DirectoryPage({ searchParams: Promise.resolve({ role: "ALUMNUS", q: query }) })));
    const handed = new Map(MENUS.handed.map((props) => [String(props.membershipId), props.birthdateElsewhere]));
    expect([handed.size, handed.get(studies.place), handed.get(nowhere.place)], "the page at U").toEqual([2, false, false]);
  }, 60_000);

  it("the sentence that the office can once the school is checked is given only where the limit holds at every school whose office could otherwise add or change the date", async () => {
    const holder = async (tag: string, places: [At, string][]) => {
      const account = await person(tag, { isMinor: true });
      for (const [at, role] of places) await seat(account, at, role);
      return account;
    };
    const studiesAtU = await holder("WordsStudiesAtU", [["U", "STUDENT"], ["A", "ALUMNUS"]]);
    expect(await lockOf(studiesAtU, "U"), "a student of U with a former pupil's place at A").toEqual(words(false, true));
    expect(await lockOf(await holder("WordsTeachesAtK", [["U", "STUDENT"], ["K", "ALUMNUS"], ["K", "TEACHER"]]), "U"), "a student of U who teaches at K").toEqual(words(true, false));
    expect(await lockOf(await holder("WordsStudiesNowhere", [["U", "ALUMNUS"], ["V", "ALUMNUS"]]), "U"), "a former pupil of U and of V who is a student nowhere").toEqual(words(false, true));
    await check("U", true);
    try {
      expect(await lockOf(studiesAtU, "U"), "the student of U with a former pupil's place at A, once U is checked").toEqual(words(false, false));
    } finally {
      await check("U", false);
    }
  }, 60_000);
});
