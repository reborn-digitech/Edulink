/**
 * A PERSON'S OWN DATE OF BIRTH, AS THE APPLICATION ROLE (decision 0012's amendment to point 32, clause (b); decision
 * 0013, rule 1). Once a person is a student at any school or college, only a school's office adds or changes their date
 * of birth: the profile, on the web and at the phone's doors, draws the date, or a dash, and a sentence in place of the
 * field, and a save sent anyway is refused at the field before anything is written. No writer sets a person's own date
 * of birth where they are a student anywhere. At a school or college the operator has not checked, a person who is or
 * was at another school or college here, or who has a child at one, does not enter or change their own there either.
 * A date typed when accepting an invitation is kept by a new account; for an account the address already has it is not
 * written where the account is a student's, nor, at a school not checked, for such a person: the stored mark is then
 * written as for an invitation with no date typed, the rest of the acceptance goes through, and, where the date would
 * otherwise have been written and differs from the account's, the person is told in the app that it was not kept. A
 * date typed for an address whose account is not the one the acceptance asked about is not written: nothing is, and
 * the person is asked to try again.
 *
 * src/lib/db.ts connects as the app role (DATABASE_URL put back to it before anything imports db.ts): a person's places
 * at other schools, and a school's mark, are read only under the binding each read gives itself. A page, a door and an
 * action run under the session's cookie, as their request would; an acceptance runs signed out, the password typed,
 * bound to nothing but what the action binds itself. Set-up, clean-up and every read-back go through a second, owner
 * client. Skipped where the configuration has one role.
 *
 * Each acceptance, and the joining form, comes from a caller address of its own, a documentation address that no real
 * request carries. ZZ schools marked as test fixtures and ZZ-named accounts of this suite's own, removed afterwards,
 * with the allowances written for those callers and addresses alone.
 */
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
/** Work a case hands to the acceptance's hashing of a new password, to run once before it: how an account comes to an address between the acceptance's two reads of it. */
const BETWEEN = vi.hoisted(() => ({ reads: null as null | (() => Promise<void>) }));

vi.mock("next/cache", () => ({ revalidatePath: () => undefined, revalidateTag: () => undefined }));
vi.mock("next/navigation", async (importOriginal) => ({ ...(await importOriginal<typeof import("next/navigation")>()), useRouter: () => ({ refresh() {}, push() {} }) }));
vi.mock("@/components/leave-balance-card", () => ({ LeaveBalanceCard: () => null }));
vi.mock("@/lib/crypto", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/crypto")>();
  return {
    ...real,
    hashPassword: async (password: string) => {
      const work = BETWEEN.reads;
      BETWEEN.reads = null;
      if (work) await work();
      return real.hashPassword(password);
    },
  };
});

import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PrismaClient } from "@prisma/client";
import { __resetCookies, __setHeaders } from "../tests/stubs/next-headers";
import { generateToken, hashPassword, hashToken } from "@/lib/crypto";
import { db } from "@/lib/db";
import type { Role } from "@/lib/constants";
import { createSession } from "@/lib/session";
import * as birthdates from "@/lib/birthdate";
import { I18nProvider } from "@/lib/i18n/provider";
import { dictionaryAsset } from "@/lib/i18n/asset";
import { ToastProvider } from "@/components/ui/toast";
import { acceptInvite } from "@/app/invite/[token]/actions";
import { joinAsStudent } from "@/app/join/actions";
import { saveProfile } from "@/app/(app)/student/profile/actions";
import { setBirthdateAction } from "@/app/(app)/admin/people/actions";
import { POST as officePost } from "@/app/api/v1/admin/people/[membershipId]/birthdate/route";
import { GET as studentGet, POST as studentPost } from "@/app/api/v1/family/student/profile/route";
import { GET as staffGet, POST as staffPost } from "@/app/api/v1/staff/profile/route";
import StudentProfilePage from "@/app/(app)/student/profile/page";
import TeacherProfilePage from "@/app/(app)/teacher/profile/page";

(globalThis as { React?: typeof React }).React = React;

const owner = new PrismaClient(ENV.admin ? { datasourceUrl: ENV.admin } : undefined);
const STAMP = Date.now();
const TAIL = String(STAMP).slice(-9);
const PREFIX = `ZZ Own Birthdate ${STAMP.toString(36)}`;
const MAIL = (who: string) => `zz-own-birthdate-${who}-${STAMP}@test.invalid`;
const PASSWORD = `Kingfisher-${STAMP}-Plum-Orbit`;
const AVATAR = "preset:fox-sunset";
const ADULT = "1990-05-06";

/** The suite's schools: U and V not checked, C, O and W checked; K a college not checked, L a college checked. V and W have no member of the office but the one a case gives them. */
type At = "U" | "C" | "O" | "K" | "L" | "V" | "W";
const KIND: Record<At, { checked: boolean; college: boolean }> = {
  U: { checked: false, college: false }, C: { checked: true, college: false }, O: { checked: true, college: false }, K: { checked: false, college: true },
  L: { checked: true, college: true }, V: { checked: false, college: false }, W: { checked: true, college: false },
};
const schoolName = (at: At) => `${PREFIX} School ${at}`;

const S1 = "Only your school's office can change your date of birth.";
const S1_COLLEGE = "Only your college's office can change your date of birth.";
const S2 = "Your date of birth is not on your school's record. Ask your school's office to add it.";
const S3 = "Your school's office can do this once Shalaghar has checked your school.";
const S3_COLLEGE = "Your college's office can do this once Shalaghar has checked your college.";
const S4 = "Nobody at this school, its office included, can enter or change your date of birth until Shalaghar has checked the school.";
const S4_COLLEGE = "Nobody at this college, its office included, can enter or change your date of birth until Shalaghar has checked the college.";
const S5 = "You cannot enter or change your own date of birth, even as a member of the office.";
const N0 = "The date of birth you typed was not kept";
const N1 = "The date of birth you typed when you accepted an invitation was not kept: only your school's office can add or change it.";
const N2 = `${N1} ${S3}`;
const N3 = (at: At) => `The date of birth you typed when you accepted the invitation of ${schoolName(at)} was not kept, because Shalaghar had not checked ${schoolName(at)} then.`;
const TRY_AGAIN = "We could not complete that. Please try again.";
/** The sentence under the field itself, on a pupil's profile and on a teacher's: drawn only where the field is. */
const FIELD_OF_A_PUPIL = "A grown-up at home needs this, with your student code, to link to you.";
const FIELD_OF_STAFF = "Kept on the staff record, for the office and the filings.";

const ids: Record<string, string> = {};
const people: string[] = [];
const schools: string[] = [];
/** Each account's address, by its id, and every address of this suite. */
const mails = new Map<string, string>();
const addresses = new Set<string>();
/** Every caller address an acceptance or the joining form came from. */
const callers: string[] = [];
let hash = "";
let seq = 0;

const daysBack = (days: number) => new Date(Date.now() - days * 86_400_000);
const born = (key: string) => new Date(`${key}T00:00:00.000Z`);
/** A documentation address (2001:db8::/32) of this run's own, under the prefix tests/setup.ts leaves alone. */
const callerOf = (n: number) => `2001:db8:7a:b29:${((Math.floor(STAMP / 65536) % 65535) + 1).toString(16)}:${((STAMP % 65535) + 1).toString(16)}:${n.toString(16)}:1`;

async function school(at: At): Promise<string> {
  const id = (
    await owner.school.create({
      data: {
        isTestFixture: true, name: schoolName(at), slug: `zz-own-birthdate-${at.toLowerCase()}-${STAMP}`, code: `ZOB${at}${TAIL}`, contactEmail: MAIL(`school-${at.toLowerCase()}`), timezone: "Asia/Kolkata",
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

/** An account of this suite: its address proved, a password, no date of birth and the mark "not under eighteen", unless said otherwise. */
async function person(tag: string, data: Record<string, unknown> = {}): Promise<string> {
  const email = MAIL(tag.toLowerCase());
  addresses.add(email);
  const id = (await owner.user.create({ data: { name: `${PREFIX} ${tag}`, email, prefs: "{}", isTestFixture: true, passwordHash: hash, emailVerifiedAt: new Date(), birthdate: null, isMinor: false, ...data }, select: { id: true } })).id;
  people.push(id);
  mails.set(id, email);
  return id;
}
/** A place of a role at one of the suite's schools: on the roll and active, unless said to have left or to be paused; `held` is how many days ago it began. */
async function seat(account: string, at: At, role: string, how: { left?: boolean; paused?: boolean; held?: number } = {}): Promise<string> {
  seq += 1;
  const data = {
    userId: account, schoolId: ids[at]!, role, status: how.paused ? "SUSPENDED" : "ACTIVE", joinedAt: daysBack(how.held ?? 300), leftAt: how.left ? daysBack(30) : null,
    ...(how.paused ? { suspendedAt: daysBack(40), suspendedReason: "a reason of this suite's own" } : {}),
    ...(role === "STUDENT" ? { studentCode: `STU-ZOB${TAIL.slice(-5)}-${seq}` } : {}),
  };
  return (await owner.membership.create({ data, select: { id: true } })).id;
}
/** A parent's link to a pupil's place. */
const linked = (parent: string, at: At, place: string) =>
  owner.guardianship.create({ data: { parentUserId: parent, studentMembershipId: place, studentSchoolId: ids[at]!, relation: "PARENT", status: "ACTIVE" } });

/** An account's date of birth and stored mark, as they stand. */
async function dateOf(account: string) {
  const row = await owner.user.findUniqueOrThrow({ where: { id: account }, select: { birthdate: true, isMinor: true } });
  return { birthdate: row.birthdate ? row.birthdate.toISOString().slice(0, 10) : null, isMinor: row.isMinor };
}
/** What a writer of a date of birth would leave for a person: the date, the mark, the log's rows of a date set by them or for their places, and the notices sent to them. */
async function written(account: string) {
  const places = (await owner.membership.findMany({ where: { userId: account }, select: { id: true } })).map((place) => place.id);
  return {
    ...(await dateOf(account)),
    log: await owner.auditLog.count({ where: { action: "user.birthdate.set", OR: [{ actorUserId: account }, { targetId: { in: places } }] } }),
    notices: await owner.notification.count({ where: { userId: account } }),
  };
}
/** What another school is told of a changed date of birth: its log's rows and the notices to its office. */
async function toldAt(at: At, officer: string) {
  return {
    log: await owner.auditLog.count({ where: { schoolId: ids[at]!, action: "user.birthdate.changedElsewhere" } }),
    notices: await owner.notification.count({ where: { userId: officer } }),
  };
}
/** The notices that a typed date was not kept, as an account holds them. */
const told = (account: string) =>
  owner.notification.findMany({ where: { userId: account, titleKey: "notifTitle.birthdateNotKept" }, select: { schoolId: true, title: true, body: true, bodyKey: true, url: true }, orderBy: { createdAt: "asc" } });
const placesOf = (account: string, at: At, role: string) => owner.membership.count({ where: { userId: account, schoolId: ids[at]!, role, status: "ACTIVE", leftAt: null } });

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
/** A page as its markup reads: the words, with the marks React writes for an apostrophe, a quote and an ampersand put back. */
const render = async (page: Promise<React.ReactElement>) =>
  renderToStaticMarkup(React.createElement(I18nProvider, { locale: "en", href: dictionaryAsset("en").href } as Parameters<typeof I18nProvider>[0], React.createElement(ToastProvider, null, await page)))
    .replace(/&#x27;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&");
const studentPage = (account: string, at: At) => signedIn(account, at, "STUDENT", () => render(StudentProfilePage()));
const teacherPage = (account: string, at: At) => signedIn(account, at, "TEACHER", () => render(TeacherProfilePage()));

const json = (body: unknown) => new Request("http://localhost/api/v1/own-date-of-birth", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const save = (birthdate: string) => ({ preferredName: "", bio: "", avatarKey: AVATAR, birthdate });
type Answer = { status: number; body: Record<string, unknown> };
const answer = async (res: Response): Promise<Answer> => ({ status: res.status, body: (await res.json()) as Record<string, unknown> });
/** A door's refusal at the field of the date of birth, as the phone reads it. */
const refusedWith = (sentence: string) => ({ status: 422, body: expect.objectContaining({ issues: { birthdate: sentence } }) });
const studentRead = (account: string, at: At) => signedIn(account, at, "STUDENT", async () => (await answer(await studentGet())).body);
const studentSave = (account: string, at: At, birthdate: string) => signedIn(account, at, "STUDENT", async () => answer(await studentPost(json(save(birthdate)))));
const staffRead = (account: string, at: At) => signedIn(account, at, "TEACHER", async () => (await answer(await staffGet())).body.user as Record<string, unknown>);
const staffSave = (account: string, at: At, birthdate: string) => signedIn(account, at, "TEACHER", async () => answer(await staffPost(json(save(birthdate)))));
/** The web's own save, the profile form's action, sent whatever the form drew. */
const formSave = (account: string, at: At, role: string, birthdate: string) => signedIn(account, at, role, () => saveProfile(save(birthdate)));
/** The office's writer, by the People page's action and at its door: a place and the date, "" to clear. */
const officeSet = (officer: string, at: At, place: string, dateKey: string) => signedIn(officer, at, "ADMIN", () => setBirthdateAction(place, dateKey));
const officeDoor = (officer: string, at: At, place: string, dateKey: string) =>
  signedIn(officer, at, "ADMIN", async () => answer(await officePost(json({ dateKey: dateKey === "" ? null : dateKey }), { params: Promise.resolve({ membershipId: place }) })));

/** An invitation waiting at one of the suite's schools for an address: its id and its link's token. */
async function invitedTo(address: string, at: At, role: string): Promise<{ id: string; token: string }> {
  addresses.add(address);
  const token = generateToken();
  const row = await owner.invite.create({ data: { schoolId: ids[at]!, role, email: address, tokenHash: hashToken(token), status: "PENDING", expiresAt: new Date(Date.now() + 14 * 86_400_000) }, select: { id: true } });
  return { id: row.id, token };
}
const invited = (account: string, at: At, role: string) => invitedTo(mails.get(account)!, at, role);
const invitation = async (id: string) => (await owner.invite.findUniqueOrThrow({ where: { id }, select: { status: true } })).status;
/** One acceptance, signed out, from a caller address of its own: the password typed, and a date of birth where the case types one. */
async function accept(token: string, birthdate?: string) {
  __resetCookies();
  const caller = callerOf(callers.length + 1);
  callers.push(caller);
  __setHeaders({ "x-forwarded-for": caller });
  try {
    return await acceptInvite({ token, name: `${PREFIX} Invited`, password: PASSWORD, birthdate });
  } finally {
    __resetCookies();
  }
}

type Lock = { reason: string; college: boolean; afterCheck: boolean };
/** The words for a student's own date of birth, as the one helper gives them for a reader and the school a page is of; taken by name, so that a tree without it fails at its expectation. */
const lockOf = async (account: string, page: At): Promise<unknown> => {
  const ask = (birthdates as unknown as { ownBirthdateLock?: (userId: string, pageSchoolId: string) => Promise<Lock> }).ownBirthdateLock;
  return ask ? ask(account, ids[page]!) : "no such helper";
};
const words = (college: boolean, afterCheck: boolean): Lock => ({ reason: "STUDENT", college, afterCheck });

beforeAll(async () => {
  if (!ENV.appUser) return;
  process.env.EMAIL_TRANSPORT ??= "devbox";
  hash = await hashPassword(PASSWORD);
  for (const at of ["U", "C", "O", "K", "L", "V", "W"] as const) ids[at] = await school(at);
  // The office of the school that is told when another school changes its pupil's date of birth.
  ids.officeO = await person("OfficeOfO");
  await seat(ids.officeO, "O", "ADMIN");
  ids.class = (await owner.class.create({ data: { schoolId: ids.C!, name: `${PREFIX} 7A`, gradeLevel: "7", joinCode: `ZOB-${TAIL.slice(-6)}` }, select: { id: true } })).id;
}, 60_000);

afterAll(async () => {
  __resetCookies();
  __setHeaders({});
  if (schools.length > 0 || people.length > 0) {
    // The account the joining form made, by its own name; every other account is in `people`.
    const mine = [...people, ...(await owner.user.findMany({ where: { name: `${PREFIX} Joiner` }, select: { id: true } })).map((row) => row.id)];
    const typedAt = [...addresses];
    // The allowances of this suite's own callers and addresses, each by its own key.
    if (callers.length > 0) await owner.rateLimit.deleteMany({ where: { bucket: { in: callers.flatMap((caller) => [`invite-accept:${caller}`, `login-addr:${caller}`, `code-lookup:${caller}`]) } } });
    if (typedAt.length > 0) await owner.rateLimit.deleteMany({ where: { bucket: { in: typedAt.map((address) => `login:${address}`) } } });
    await owner.auditLog.deleteMany({ where: { OR: [{ schoolId: { in: schools } }, { actorUserId: { in: mine } }, { targetId: { in: mine } }] } });
    await owner.notification.deleteMany({ where: { userId: { in: mine } } });
    await owner.authToken.deleteMany({ where: { userId: { in: mine } } });
    await owner.session.deleteMany({ where: { userId: { in: mine } } });
    await owner.joinRequest.deleteMany({ where: { schoolId: { in: schools } } });
    await owner.guardianship.deleteMany({ where: { studentSchoolId: { in: schools } } });
    // The schools' own rows go with them: invitations, the class, places.
    await owner.school.deleteMany({ where: { id: { in: schools } } });
    await owner.user.deleteMany({ where: { id: { in: mine } } });
    if (typedAt.length > 0) await owner.user.deleteMany({ where: { email: { in: typedAt } } });
  }
  await owner.$disconnect();
});

describe.skipIf(!ENV.appUser)("a person's own date of birth, as the application role", () => {
  it("arrange: the app's own client is the app role, which neither owns the tables nor bypasses row security", async () => {
    const [who] = await db.$queryRaw<{ name: string; bypass: boolean; superuser: boolean }[]>`SELECT current_user::text AS name, r.rolbypassrls AS bypass, r.rolsuper AS superuser FROM pg_roles r WHERE r.rolname = current_user`;
    expect(who).toEqual({ name: ENV.appUser, bypass: false, superuser: false });
  });

  it("a person who is a student anywhere does not set their own date of birth: a pupil's profile draws the date, or a dash, and a sentence in place of the field, and a save sent anyway is refused at the field with nothing written", async () => {
    const pupil = await person("Pupil", { birthdate: born("2014-03-04"), isMinor: true });
    await seat(pupil, "C", "STUDENT");
    const bare = await person("PupilNoDate", { isMinor: true });
    await seat(bare, "C", "STUDENT");
    const page = await studentPage(pupil, "C");
    expect(page, "the profile of a pupil with a date on record").toContain(S1);
    expect(page, "the field's own sentence").not.toContain(FIELD_OF_A_PUPIL);
    const barePage = await studentPage(bare, "C");
    expect(barePage, "the profile of a pupil with no date on record").toContain(S2);
    expect(barePage, "the dash in place of a date").toContain(">—<");
    expect(barePage, "the field's own sentence").not.toContain(FIELD_OF_A_PUPIL);
    expect(await studentRead(pupil, "C"), "the phone's read").toMatchObject({ birthdate: "2014-03-04", birthdateEditable: false, birthdateLock: words(false, false) });
    const before = await written(pupil);
    expect(await formSave(pupil, "C", "STUDENT", "2014-03-05"), "the web's save, sent anyway").toEqual({ ok: false, errors: { birthdate: S1 } });
    expect(await studentSave(pupil, "C", "2014-03-05"), "the phone's save, sent anyway").toEqual(refusedWith(S1));
    expect(await written(pupil), "the pupil after both").toEqual(before);
  }, 30_000);

  it("and a pupil with a parent linked is refused in the same words", async () => {
    const pupil = await person("PupilLinked", { birthdate: born("2014-03-04"), isMinor: true });
    const parent = await person("Parent");
    await linked(parent, "C", await seat(pupil, "C", "STUDENT"));
    const before = await written(pupil);
    expect(await studentSave(pupil, "C", "2014-03-05")).toEqual(refusedWith(S1));
    expect(await written(pupil)).toEqual(before);
  });

  it("a teacher who is a student at another school reads the same on the teacher's profile, and is refused by the web's save and at the staff door", async () => {
    const teacher = await person("TeacherWhoStudies", { birthdate: born("1999-01-02") });
    await seat(teacher, "C", "TEACHER");
    await seat(teacher, "O", "STUDENT");
    const page = await teacherPage(teacher, "C");
    expect(page, "the teacher's profile").toContain(S1);
    expect(page, "the field's own sentence").not.toContain(FIELD_OF_STAFF);
    expect(await staffRead(teacher, "C"), "the phone's read").toMatchObject({ birthdateEditable: false, birthdateLock: words(false, false) });
    const before = await written(teacher);
    expect(await formSave(teacher, "C", "TEACHER", "1999-01-03"), "the web's save").toEqual({ ok: false, errors: { birthdate: S1 } });
    expect(await staffSave(teacher, "C", "1999-01-03"), "the staff door").toEqual(refusedWith(S1));
    expect(await written(teacher)).toEqual(before);
  }, 30_000);

  it("a student's place that is paused counts as one, and a place that has been left, or a former pupil's place, does not", async () => {
    const paused = await person("TeacherStudyPaused", { birthdate: born("1999-01-02") });
    await seat(paused, "C", "TEACHER");
    await seat(paused, "O", "STUDENT", { paused: true });
    expect(await staffSave(paused, "C", "1999-01-03"), "a teacher whose student's place elsewhere is paused").toEqual(refusedWith(S1));
    expect(await dateOf(paused)).toEqual({ birthdate: "1999-01-02", isMinor: false });
    const left = await person("TeacherStudyLeft", { birthdate: born("1999-01-02") });
    await seat(left, "C", "TEACHER");
    await seat(left, "O", "STUDENT", { left: true });
    await seat(left, "O", "ALUMNUS");
    expect((await staffSave(left, "C", "1999-01-03")).status, "a teacher whose student's place elsewhere has been left").toBe(200);
    expect(await dateOf(left)).toEqual({ birthdate: "1999-01-03", isMinor: false });
    const former = await person("TeacherFormerPupil", { birthdate: born("1999-01-02") });
    await seat(former, "C", "TEACHER");
    await seat(former, "O", "ALUMNUS");
    expect((await staffSave(former, "C", "1999-01-03")).status, "a teacher who holds only a former pupil's place elsewhere").toBe(200);
    expect(await dateOf(former)).toEqual({ birthdate: "1999-01-03", isMinor: false });
  }, 30_000);

  it("at a school the operator has not checked, a person who is or was at another school or college here does not set their own date of birth there: the profile draws the date, or a dash, and the sentence, and a save sent anyway is refused with nothing written", async () => {
    const teacher = await person("TeacherElsewhere", { birthdate: born("1988-04-02") });
    await seat(teacher, "U", "TEACHER");
    await seat(teacher, "O", "TEACHER");
    ids.teacherElsewhere = teacher;
    const bare = await person("TeacherElsewhereNoDate");
    await seat(bare, "U", "TEACHER");
    await seat(bare, "O", "TEACHER");
    const page = await teacherPage(teacher, "U");
    expect(page, "the teacher's profile").toContain(S4);
    expect(page, "the field's own sentence").not.toContain(FIELD_OF_STAFF);
    const barePage = await teacherPage(bare, "U");
    expect(barePage, "with no date on record").toContain(S4);
    expect(barePage, "the dash in place of a date").toContain(">—<");
    expect(await staffRead(teacher, "U"), "the phone's read").toMatchObject({ birthdateEditable: false, birthdateLock: { reason: "SCHOOL_NOT_CHECKED", college: false, afterCheck: false } });
    const before = await written(teacher);
    expect(await formSave(teacher, "U", "TEACHER", "1988-04-03"), "the web's save").toEqual({ ok: false, errors: { birthdate: S4 } });
    expect(await staffSave(teacher, "U", "1988-04-03"), "the staff door").toEqual(refusedWith(S4));
    expect(await written(teacher)).toEqual(before);
  }, 30_000);

  it("nor does a person who has a child at another school; and at a college not checked the sentence says college", async () => {
    const parent = await person("TeacherWithChild", { birthdate: born("1988-04-02") });
    await seat(parent, "U", "TEACHER");
    const child = await person("ChildAtO", { isMinor: true });
    await linked(parent, "O", await seat(child, "O", "STUDENT"));
    expect(await staffSave(parent, "U", "1988-04-03"), "a teacher whose child is at another school").toEqual(refusedWith(S4));
    expect(await dateOf(parent)).toEqual({ birthdate: "1988-04-02", isMinor: false });
    const lecturer = await person("TeacherAtCollege", { birthdate: born("1988-04-02") });
    await seat(lecturer, "K", "TEACHER");
    await seat(lecturer, "O", "TEACHER");
    expect(await staffSave(lecturer, "K", "1988-04-03"), "a teacher at a college not checked").toEqual(refusedWith(S4_COLLEGE));
    expect(await dateOf(lecturer)).toEqual({ birthdate: "1988-04-02", isMinor: false });
  }, 30_000);

  it("where a person is a student anywhere and their school has not been checked, the sentence is the one for a student", async () => {
    const pupil = await person("PupilOfTwo", { birthdate: born("2013-05-06"), isMinor: true });
    await seat(pupil, "U", "STUDENT");
    await seat(pupil, "O", "STUDENT");
    const page = await studentPage(pupil, "U");
    expect(page).toContain(S1);
    expect(page).not.toContain(S4);
    expect(await studentSave(pupil, "U", "2013-05-07")).toEqual(refusedWith(S1));
    const teacher = await person("TeacherAtUWhoStudies", { birthdate: born("1999-01-02") });
    await seat(teacher, "U", "TEACHER");
    await seat(teacher, "O", "STUDENT");
    expect(await staffSave(teacher, "U", "1999-01-03"), "a teacher there who studies elsewhere").toEqual(refusedWith(S1));
    expect(await dateOf(teacher)).toEqual({ birthdate: "1999-01-02", isMinor: false });
  }, 30_000);

  it("a teacher who is a student nowhere saves their own where no other school is in it, at a school the operator has checked, and once the school is checked (guards)", async () => {
    const alone = await person("TeacherAlone");
    await seat(alone, "U", "TEACHER");
    expect(await teacherPage(alone, "U"), "the profile draws the field").toContain(FIELD_OF_STAFF);
    expect(await staffRead(alone, "U")).toMatchObject({ birthdateEditable: true });
    expect((await staffSave(alone, "U", "1991-02-03")).status).toBe(200);
    expect(await dateOf(alone)).toEqual({ birthdate: "1991-02-03", isMinor: false });
    const atChecked = await person("TeacherAtChecked");
    await seat(atChecked, "C", "TEACHER");
    await seat(atChecked, "O", "TEACHER");
    expect(await formSave(atChecked, "C", "TEACHER", "1991-02-03")).toEqual({ ok: true, errors: {} });
    expect(await dateOf(atChecked)).toEqual({ birthdate: "1991-02-03", isMinor: false });
    await check("U", true);
    try {
      expect((await staffSave(ids.teacherElsewhere!, "U", "1988-04-03")).status, "the teacher at U with a post at O, once U is checked").toBe(200);
      expect(await dateOf(ids.teacherElsewhere!)).toEqual({ birthdate: "1988-04-03", isMinor: false });
    } finally {
      await check("U", false);
    }
  }, 30_000);

  it("no writer sets a person's own date of birth where they are a student anywhere: the office's writer refuses it through each place of theirs at the school, a set and a clear, with nothing written and no other school told", async () => {
    const member = await person("OfficeMember", { birthdate: born("1990-01-01") });
    ids.memberOffice = await seat(member, "C", "ADMIN");
    ids.memberOther = await seat(member, "C", "TEACHER");
    await seat(member, "O", "STUDENT");
    const before = { member: await written(member), other: await toldAt("O", ids.officeO!) };
    for (const place of [ids.memberOther!, ids.memberOffice!]) {
      for (const dateKey of ["1990-01-02", ""]) {
        expect(await officeSet(member, "C", place, dateKey), `the People page's action, "${dateKey}"`).toEqual({ ok: false, errorKey: "refusal.notYourOwnBirthdate" });
        expect(await officeDoor(member, "C", place, dateKey), `the door, "${dateKey}"`).toEqual({ status: 422, body: expect.objectContaining({ error: S5 }) });
      }
    }
    expect({ member: await written(member), other: await toldAt("O", ids.officeO!) }).toEqual(before);
  }, 30_000);

  it("and at a school the operator has not checked that refusal is the answer", async () => {
    const member = await person("OfficeMemberOfU", { birthdate: born("1990-01-01") });
    const place = await seat(member, "U", "ADMIN");
    await seat(member, "O", "STUDENT");
    expect(await officeSet(member, "U", place, "1990-01-02")).toEqual({ ok: false, errorKey: "refusal.notYourOwnBirthdate" });
    expect(await officeDoor(member, "U", place, "1990-01-02")).toEqual({ status: 422, body: expect.objectContaining({ error: S5 }) });
    expect(await dateOf(member)).toEqual({ birthdate: "1990-01-01", isMinor: false });
  });

  it("a save of the date already on file is answered as before, and the office sets and clears a member's date of birth as before, the person told (guards)", async () => {
    const member = await person("OfficeMemberAgain", { birthdate: born("1990-01-01") });
    await seat(member, "C", "ADMIN");
    const other = await seat(member, "C", "TEACHER");
    await seat(member, "O", "STUDENT");
    const before = await written(member);
    expect(await officeSet(member, "C", other, "1990-01-01"), "the date already on file").toEqual({ ok: true });
    expect(await written(member), "after the save of the date on file").toEqual(before);
    const second = await person("OfficeSecond");
    const secondPlace = await seat(second, "C", "ADMIN");
    expect(await officeSet(second, "C", other, "1990-01-02"), "another member of the office").toEqual({ ok: true });
    expect(await written(member)).toEqual({ birthdate: "1990-01-02", isMinor: false, log: before.log + 1, notices: before.notices + 1 });
    expect(await officeSet(second, "C", secondPlace, "1985-05-05"), "through a place of the acting member's own").toEqual({ ok: true });
    expect(await dateOf(second)).toEqual({ birthdate: "1985-05-05", isMinor: false });
    const pupil = await person("PupilOfC", { isMinor: true });
    const place = await seat(pupil, "C", "STUDENT");
    expect(await officeSet(second, "C", place, "2013-03-03")).toEqual({ ok: true });
    expect(await dateOf(pupil)).toEqual({ birthdate: "2013-03-03", isMinor: true });
    expect(await officeDoor(second, "C", place, "")).toMatchObject({ status: 200 });
    expect(await written(pupil)).toEqual({ birthdate: null, isMinor: true, log: 2, notices: 2 });
  }, 30_000);

  it("a date typed on an invitation is not written onto an account that is already a student's: the stored mark is written as for an invitation with no date typed, the place is made, and the person is told once", async () => {
    const pupil = await person("InvitedStudent");
    await seat(pupil, "O", "STUDENT");
    expect(await accept((await invited(pupil, "C", "STUDENT")).token, ADULT), "a pupil's invitation").toMatchObject({ ok: true });
    expect(await dateOf(pupil), "no date, and under eighteen for a pupil's place with no date on record").toEqual({ birthdate: null, isMinor: true });
    expect(await placesOf(pupil, "C", "STUDENT")).toBe(1);
    expect(await told(pupil)).toEqual([{ schoolId: ids.C!, title: N0, body: N1, bodyKey: "notifBody.birthdateNotKept", url: "/student/profile" }]);
    const unproved = await person("InvitedStudentNeverProved", { emailVerifiedAt: null, birthdate: born("2012-02-12"), isMinor: true });
    await seat(unproved, "O", "STUDENT");
    expect(await accept((await invited(unproved, "C", "TEACHER")).token, ADULT), "a teacher's invitation, the address never proved").toMatchObject({ ok: true });
    expect(await dateOf(unproved), "the stored date and the stored mark").toEqual({ birthdate: "2012-02-12", isMinor: true });
    expect(await placesOf(unproved, "C", "TEACHER")).toBe(1);
    expect(await told(unproved)).toEqual([{ schoolId: ids.C!, title: N0, body: N1, bodyKey: "notifBody.birthdateNotKept", url: "/teacher/profile" }]);
  }, 60_000);

  it("and where the account holds that date already, or holds one and its address is proved, nothing of the typed date is written and nobody is told (guards)", async () => {
    const dated = await person("InvitedStudentDated", { birthdate: born("2012-02-12"), isMinor: true });
    await seat(dated, "O", "STUDENT");
    expect(await accept((await invited(dated, "C", "TEACHER")).token, ADULT)).toMatchObject({ ok: true });
    expect(await dateOf(dated)).toEqual({ birthdate: "2012-02-12", isMinor: true });
    expect(await told(dated)).toEqual([]);
    const same = await person("InvitedStudentSameDate", { emailVerifiedAt: null, birthdate: born("2012-02-12"), isMinor: true });
    await seat(same, "O", "STUDENT");
    expect(await accept((await invited(same, "C", "TEACHER")).token, "2012-02-12")).toMatchObject({ ok: true });
    expect(await dateOf(same)).toEqual({ birthdate: "2012-02-12", isMinor: true });
    expect(await told(same)).toEqual([]);
  }, 60_000);

  it("a date typed on the invitation of a school the operator has not checked is not written for a person who is or was at another school or college here: the stored mark follows the rule for who counts as under eighteen, and the person is told once", async () => {
    const asPupil = await person("ElsewhereInvitedAsPupil");
    await seat(asPupil, "O", "TEACHER");
    expect(await accept((await invited(asPupil, "U", "STUDENT")).token, ADULT), "a pupil's invitation").toMatchObject({ ok: true });
    expect(await dateOf(asPupil), "no date, and the mark of a person who holds a staff post at a checked school").toEqual({ birthdate: null, isMinor: false });
    expect(await placesOf(asPupil, "U", "STUDENT")).toBe(1);
    expect(await told(asPupil)).toEqual([{ schoolId: ids.U!, title: N0, body: N3("U"), bodyKey: "notifBody.birthdateNotKeptNotChecked", url: "/student/profile" }]);
    const asStaff = await person("ElsewhereInvitedAsStaff");
    await seat(asStaff, "O", "TEACHER");
    expect(await accept((await invited(asStaff, "U", "TEACHER")).token, ADULT), "a teacher's invitation").toMatchObject({ ok: true });
    expect(await dateOf(asStaff), "no date, and the mark as it was").toEqual({ birthdate: null, isMinor: false });
    expect(await told(asStaff)).toEqual([{ schoolId: ids.U!, title: N0, body: N3("U"), bodyKey: "notifBody.birthdateNotKeptNotChecked", url: "/teacher/profile" }]);
    const asStaffMinor = await person("ElsewhereInvitedAsStaffMinor", { isMinor: true });
    await seat(asStaffMinor, "O", "TEACHER");
    expect(await accept((await invited(asStaffMinor, "U", "TEACHER")).token, ADULT), "a teacher's invitation, the mark under eighteen").toMatchObject({ ok: true });
    expect(await dateOf(asStaffMinor), "no date, and the mark of a person who holds a staff post at a checked school").toEqual({ birthdate: null, isMinor: false });
    expect(await told(asStaffMinor)).toEqual([{ schoolId: ids.U!, title: N0, body: N3("U"), bodyKey: "notifBody.birthdateNotKeptNotChecked", url: "/teacher/profile" }]);
    const unproved = await person("ElsewhereNeverProved", { emailVerifiedAt: null, birthdate: born("2012-02-12"), isMinor: true });
    await seat(unproved, "O", "TEACHER");
    expect(await accept((await invited(unproved, "U", "TEACHER")).token, ADULT), "the address never proved").toMatchObject({ ok: true });
    expect(await dateOf(unproved), "the stored date and the stored mark").toEqual({ birthdate: "2012-02-12", isMinor: true });
    expect(await told(unproved)).toEqual([{ schoolId: ids.U!, title: N0, body: N3("U"), bodyKey: "notifBody.birthdateNotKeptNotChecked", url: "/teacher/profile" }]);
  }, 60_000);

  it("where both hold, the person is told that only their school's office can add or change the date, and that alone", async () => {
    const pupil = await person("StudentInvitedByU", { isMinor: true });
    await seat(pupil, "O", "STUDENT");
    expect(await accept((await invited(pupil, "U", "TEACHER")).token, ADULT)).toMatchObject({ ok: true });
    expect(await dateOf(pupil)).toEqual({ birthdate: null, isMinor: true });
    expect(await told(pupil)).toEqual([{ schoolId: ids.U!, title: N0, body: N1, bodyKey: "notifBody.birthdateNotKept", url: "/teacher/profile" }]);
  }, 30_000);

  it("a date typed on an invitation is kept by a new account, and at a school the operator has checked by a person who is a student nowhere; where the account holds a date already, nothing of it is written and nobody is told (guards)", async () => {
    const dated = await person("ElsewhereDated", { birthdate: born("1985-05-05") });
    await seat(dated, "O", "TEACHER");
    expect(await accept((await invited(dated, "U", "TEACHER")).token, ADULT)).toMatchObject({ ok: true });
    expect(await dateOf(dated)).toEqual({ birthdate: "1985-05-05", isMinor: false });
    expect(await told(dated)).toEqual([]);
    const kept = await person("ElsewhereAtChecked", { isMinor: true });
    await seat(kept, "O", "TEACHER");
    expect(await accept((await invited(kept, "C", "TEACHER")).token, ADULT)).toMatchObject({ ok: true });
    expect(await dateOf(kept), "the typed date, and the mark from it").toEqual({ birthdate: ADULT, isMinor: false });
    expect(await told(kept)).toEqual([]);
    const reclaimed = await person("ElsewhereAtCheckedNeverProved", { emailVerifiedAt: null, birthdate: born("2012-02-12"), isMinor: true });
    await seat(reclaimed, "O", "TEACHER");
    expect(await accept((await invited(reclaimed, "C", "TEACHER")).token, ADULT)).toMatchObject({ ok: true });
    expect(await dateOf(reclaimed)).toEqual({ birthdate: ADULT, isMinor: false });
    expect(await told(reclaimed)).toEqual([]);
    const address = MAIL("newcomer");
    expect(await accept((await invitedTo(address, "U", "STUDENT")).token, ADULT), "a new address, at a school not checked").toMatchObject({ ok: true });
    const newcomer = await owner.user.findUniqueOrThrow({ where: { email: address }, select: { id: true } });
    people.push(newcomer.id);
    expect(await dateOf(newcomer.id)).toEqual({ birthdate: ADULT, isMinor: false });
    expect(await told(newcomer.id)).toEqual([]);
  }, 60_000);

  it("a date typed for an address whose account is not the one the acceptance asked about is not written: nothing is written and the person is asked to try again, and the next try asks about that account", async () => {
    const address = MAIL("arrived");
    const { id, token } = await invitedTo(address, "C", "STUDENT");
    let arrived = "";
    // An account comes to the address after the acceptance has found none there and before its transaction reads the address again.
    BETWEEN.reads = async () => {
      arrived = await person("Arrived");
    };
    expect(await accept(token, ADULT), "the first try").toEqual({ ok: false, errors: { _form: TRY_AGAIN } });
    expect(arrived, "the account that came to the address").not.toBe("");
    expect(await dateOf(arrived)).toEqual({ birthdate: null, isMinor: false });
    expect({ place: await placesOf(arrived, "C", "STUDENT"), invitation: await invitation(id), told: await told(arrived) }).toEqual({ place: 0, invitation: "PENDING", told: [] });
    expect(await accept(token, ADULT), "the next try").toMatchObject({ ok: true });
    expect(await dateOf(arrived), "a student nowhere, at a school the operator has checked: the date is kept").toEqual({ birthdate: ADULT, isMinor: false });
    expect({ place: await placesOf(arrived, "C", "STUDENT"), invitation: await invitation(id) }).toEqual({ place: 1, invitation: "ACCEPTED" });
  }, 60_000);

  it("where a date is typed and the account asked about leaves the address before the acceptance is written, a new account made there keeps the date; where another account comes to the address, nothing is written and the person is asked to try again (a guard)", async () => {
    const gone = await person("GoneStudent", { emailVerifiedAt: null, birthdate: born("2012-02-12"), isMinor: true });
    await seat(gone, "O", "STUDENT");
    const address = mails.get(gone)!;
    const first = await invited(gone, "C", "TEACHER");
    BETWEEN.reads = async () => {
      addresses.add(MAIL("gone-moved"));
      await owner.user.update({ where: { id: gone }, data: { email: MAIL("gone-moved") } });
    };
    expect(await accept(first.token, ADULT), "the account asked about gone").toMatchObject({ ok: true });
    const made = await owner.user.findUniqueOrThrow({ where: { email: address }, select: { id: true } });
    people.push(made.id);
    expect(made.id).not.toBe(gone);
    expect(await dateOf(made.id), "the new account keeps the typed date").toEqual({ birthdate: ADULT, isMinor: false });
    expect(await dateOf(gone), "the account asked about, as it was").toEqual({ birthdate: "2012-02-12", isMinor: true });
    expect(await told(made.id)).toEqual([]);
    const other = await person("OtherBefore", { emailVerifiedAt: null, birthdate: born("2012-02-12"), isMinor: true });
    await seat(other, "O", "STUDENT");
    const otherAddress = mails.get(other)!;
    const second = await invited(other, "C", "TEACHER");
    let came = "";
    BETWEEN.reads = async () => {
      addresses.add(MAIL("other-moved"));
      await owner.user.update({ where: { id: other }, data: { email: MAIL("other-moved") } });
      came = (await owner.user.create({ data: { name: `${PREFIX} Came`, email: otherAddress, prefs: "{}", isTestFixture: true, passwordHash: hash, emailVerifiedAt: new Date(), isMinor: false }, select: { id: true } })).id;
      people.push(came);
    };
    expect(await accept(second.token, ADULT), "another account at the address").toEqual({ ok: false, errors: { _form: TRY_AGAIN } });
    expect(await dateOf(came)).toEqual({ birthdate: null, isMinor: false });
    expect({ place: await placesOf(came, "C", "TEACHER"), invitation: await invitation(second.id) }).toEqual({ place: 0, invitation: "PENDING" });
  }, 60_000);

  it("which school the sentence names, preferring a school where the reader studies and the page's own, and the sentence that the office can once the school is checked given only where the limit holds at every school whose office could otherwise add or change the date", async () => {
    const reader = async (tag: string, places: [At, string, { left?: boolean; held?: number }?][]) => {
      const account = await person(tag, { isMinor: true });
      for (const [at, role, how] of places) await seat(account, at, role, how ?? {});
      return account;
    };
    const leftElsewhere = await reader("WordsLeftElsewhere", [["U", "STUDENT"], ["O", "STUDENT", { left: true }]]);
    expect(await lockOf(leftElsewhere, "U"), "a student of U with a place left at O").toEqual(words(false, true));
    expect(await lockOf(await reader("WordsNoOtherSchool", [["U", "STUDENT"]]), "U"), "a student of U with no place elsewhere").toEqual(words(false, false));
    expect(await lockOf(await reader("WordsChecked", [["C", "STUDENT"], ["O", "STUDENT", { left: true }]]), "C"), "a student of C with a place left at O").toEqual(words(false, false));
    expect(await lockOf(await reader("WordsBothRolls", [["U", "STUDENT"], ["C", "STUDENT"]]), "U"), "a student on the rolls of U and C").toEqual(words(false, false));
    expect(await lockOf(await reader("WordsFormerPupil", [["U", "STUDENT"], ["L", "ALUMNUS"]]), "U"), "a student of U with a former pupil's place at L").toEqual(words(false, true));
    expect(await lockOf(await reader("WordsSupportPost", [["U", "STUDENT"], ["C", "SUPPORT"]]), "U"), "a student of U with a support post at C").toEqual(words(false, false));
    expect(await lockOf(await reader("WordsOnlyOffice", [["V", "STUDENT"], ["V", "ADMIN"], ["O", "STUDENT", { left: true }]]), "V"), "a student of V who is its only member of the office").toEqual(words(false, false));
    expect(await lockOf(await reader("WordsTeacherStudiesAtCollege", [["C", "TEACHER"], ["K", "STUDENT"]]), "C"), "a teacher at C who studies at K").toEqual(words(false, false));
    const twoKinds = await reader("WordsTwoKinds", [["C", "STUDENT", { held: 400 }], ["L", "STUDENT", { held: 200 }]]);
    expect([await lockOf(twoKinds, "C"), await lockOf(twoKinds, "L")], "a student at C and at L, read at each").toEqual([words(false, false), words(true, false)]);
    expect(await lockOf(await reader("WordsCollegeLeftElsewhere", [["K", "STUDENT"], ["O", "STUDENT", { left: true }]]), "K"), "a student of K with a place left at O").toEqual(words(true, true));
    expect(await lockOf(await reader("WordsCollegeAndSchool", [["K", "STUDENT"], ["C", "STUDENT"]]), "K"), "a student of K and of C").toEqual(words(false, false));
    expect(await lockOf(await reader("WordsOnlyOfficeElsewhere", [["K", "STUDENT"], ["W", "ADMIN"]]), "K"), "a student of K who is the only member of the office of W").toEqual(words(true, false));
    expect(await lockOf(await reader("WordsSessionFirst", [["U", "STUDENT", { held: 100 }], ["L", "SUPPORT", { held: 500 }], ["C", "TEACHER", { held: 50 }]]), "C"), "a student of U with a post at L held longer, read at C where they teach").toEqual(words(false, false));
    await check("U", true);
    try {
      expect(await lockOf(leftElsewhere, "U"), "the student of U with a place left at O, once U is checked").toEqual(words(false, false));
    } finally {
      await check("U", false);
    }
  }, 60_000);

  it("a student whose school's office can add or change the date only once the school is checked reads that after the first sentence, on the profile and in the phone's read, and a save sent anyway is refused in the first sentence alone", async () => {
    const pupil = await person("PupilAfterCheck", { birthdate: born("2013-05-06"), isMinor: true });
    await seat(pupil, "U", "STUDENT");
    await seat(pupil, "O", "STUDENT", { left: true });
    const bare = await person("PupilAfterCheckNoDate", { isMinor: true });
    await seat(bare, "U", "STUDENT");
    await seat(bare, "O", "STUDENT", { left: true });
    ids.pupilAfterCheckNoDate = bare;
    expect(await studentPage(pupil, "U"), "with a date on record").toContain(`${S1} ${S3}`);
    expect(await studentPage(bare, "U"), "with no date on record").toContain(`${S2} ${S3}`);
    expect(await studentRead(pupil, "U")).toMatchObject({ birthdateEditable: false, birthdateLock: words(false, true) });
    expect(await studentSave(pupil, "U", "2013-05-07")).toEqual(refusedWith(S1));
    const atCollege = await person("PupilAfterCheckCollege", { birthdate: born("2005-05-06") });
    await seat(atCollege, "K", "STUDENT");
    await seat(atCollege, "O", "STUDENT", { left: true });
    expect(await studentPage(atCollege, "K"), "at a college").toContain(`${S1_COLLEGE} ${S3_COLLEGE}`);
  }, 30_000);

  it("and is told so with the date not kept on an invitation; once the school is checked, without it", async () => {
    const pupil = ids.pupilAfterCheckNoDate!;
    expect(await accept((await invited(pupil, "U", "TEACHER")).token, ADULT)).toMatchObject({ ok: true });
    expect(await dateOf(pupil)).toEqual({ birthdate: null, isMinor: true });
    expect(await told(pupil)).toEqual([{ schoolId: ids.U!, title: N0, body: N2, bodyKey: "notifBody.birthdateNotKeptAfterCheck", url: "/teacher/profile" }]);
    const later = await person("PupilInvitedOnceChecked", { isMinor: true });
    await seat(later, "U", "STUDENT");
    await seat(later, "O", "STUDENT", { left: true });
    await check("U", true);
    try {
      expect(await accept((await invited(later, "U", "TEACHER")).token, ADULT)).toMatchObject({ ok: true });
      expect(await told(later), "once U is checked (a guard of the sentence)").toEqual([{ schoolId: ids.U!, title: N0, body: N1, bodyKey: "notifBody.birthdateNotKept", url: "/teacher/profile" }]);
    } finally {
      await check("U", false);
    }
  }, 60_000);

  it("a new account made on the joining form keeps its typed date (a guard)", async () => {
    __resetCookies();
    const caller = callerOf(callers.length + 1);
    callers.push(caller);
    __setHeaders({ "x-forwarded-for": caller });
    try {
      expect(await joinAsStudent({ schoolCode: `ZOB-${TAIL.slice(-6)}`, name: `${PREFIX} Joiner`, avatarKey: AVATAR, birthdate: "2014-06-07", password: PASSWORD })).toMatchObject({ ok: true });
    } finally {
      __resetCookies();
    }
    const joined = await owner.user.findMany({ where: { name: `${PREFIX} Joiner` }, select: { birthdate: true, isMinor: true } });
    expect(joined.map((row) => ({ birthdate: row.birthdate?.toISOString().slice(0, 10) ?? null, isMinor: row.isMinor }))).toEqual([{ birthdate: "2014-06-07", isMinor: true }]);
  }, 30_000);
});
