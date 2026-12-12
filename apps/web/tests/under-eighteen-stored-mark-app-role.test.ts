/**
 * THE MARK STORED ON AN ACCOUNT FOLLOWS THE RULE, AS THE APPLICATION ROLE (decision 0012's amendment to point 32,
 * clauses (g), (j) and (k); decision 0013, rule 1). The mark (User.isMinor) is a copy of the rule's answer for who counts
 * as under eighteen, kept for the readers that know an account alone, a phone notification's words and the alumni
 * directory's list among them. One writer writes it for an account that exists, after each event that changes what
 * decides it: a
 * date of birth added, changed or cleared; a student's place or a staff post begun; two accounts joined; a school's
 * check given or withdrawn; a person coming to be at another school or college here, or to have a child at one; and a
 * place or a guardian's link that made them so taken off the record. A statement that itself fixes the answer states
 * the mark by the same rule.
 *
 * Held here through each event's own function, with the stored mark read back by the owner's client: the approval of a
 * request to join, the joining of two accounts, an invitation's acceptance, the office's writing and clearing of a date
 * of birth, the intake's row that links an account, an admission, the undo of a leaving, the restoring and the deleting
 * of a school, a guardian's claim approved, a pupil's place removed, and the operator's check.
 *
 * src/lib/db.ts connects as the app role (DATABASE_URL put back to it before anything imports db.ts): a person's places
 * at other schools, and a school's mark, are read only under the binding each read gives itself. Each product call runs
 * under the session's cookie, as its request would; the operator's work runs under the operator's own binding. Set-up,
 * clean-up and every read-back go through a second, owner client. Skipped where the configuration has one role.
 *
 * ZZ schools marked as test fixtures and ZZ-named accounts of this suite's own, removed afterwards; each acceptance of
 * an invitation comes from a caller address of its own, and its allowance is removed by that address. Web Push's library
 * is stood in for, so that what a push carries can be read and nothing is sent.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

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
const PUSH = vi.hoisted(() => ({ sent: [] as unknown[][] }));

vi.mock("next/cache", () => ({ revalidatePath: () => undefined, revalidateTag: () => undefined }));
vi.mock("web-push", () => ({
  default: {
    setVapidDetails: () => {},
    sendNotification: async (...args: unknown[]) => {
      PUSH.sent.push(args);
      return { statusCode: 201 };
    },
  },
}));

import { inspect } from "node:util";
import { PrismaClient } from "@prisma/client";
import { __resetCookies, __setHeaders } from "../tests/stubs/next-headers";
import { generateToken, hashPassword, hashToken } from "@/lib/crypto";
import { db } from "@/lib/db";
import type { Role } from "@/lib/constants";
import type { IntakeRow } from "@/lib/csv";
import { createSession, getSession, type ActiveContext } from "@/lib/session";
import { forSchool, forTenant } from "@/lib/tenant-context";
import * as rule from "@/lib/under-eighteen";
import { refreshMinority, setMemberBirthdate } from "@/lib/birthdate";
import { acceptInvite } from "@/app/invite/[token]/actions";
import { decideJoin } from "@/lib/join-requests";
import { mergeAccounts } from "@/lib/account-merge";
import { admitPupils } from "@/lib/intake";
import { admit } from "@/lib/admissions";
import { recordDeparture, undoDeparture } from "@/lib/school-record";
import { deleteSchoolEntirely, removeSchool, restoreSchool, setSchoolVerified } from "@/lib/superuser";
import { removeMembership } from "@/lib/membership";
import { decideClaim } from "@/lib/guardian-claims";
import { alumniDirectory, joinAlumniDirectory } from "@/lib/alumni";
import { notify } from "@/lib/notify";

/** The writer's own names, taken from the file's namespace, so that a tree without them fails at a case's expectation. */
type Fault = (at: "write" | "staff", id: string) => void | Promise<void>;
type Writer = {
  storedMarkFollows?: (event: string, userIds: readonly string[], now?: Date) => Promise<{ adults: number; minors: number }>;
  marksOfStaffAt?: (schoolId: string, only?: (userId: string) => Promise<boolean>, now?: Date) => Promise<{ read: boolean; written: number; failed: number; kept: string[] }>;
  setStoredMarkFaultForTests?: (fault: Fault | null) => void;
};
const writer = rule as unknown as Writer;

const owner = new PrismaClient(ENV.admin ? { datasourceUrl: ENV.admin } : undefined);
const STAMP = Date.now();
const TAIL = String(STAMP).slice(-9);
const PREFIX = `ZZ Stored Mark ${STAMP.toString(36)}`;
const MAIL = (who: string) => `zz-stored-mark-${who}-${STAMP}@test.invalid`;
const PASSWORD = `Zz-stored-mark-${STAMP}-Heron`;
const TWENTY = "2006-06-01";
const SEVENTEEN = "2009-08-01";
const WORDS = "ZZ somebody's own words";

/**
 * The suite's schools. O: a checked school, where its pupils study. C: a second checked school. U, V and W: schools the
 * operator has not checked. A school a case removes, restores or deletes is made by that case.
 */
type At = "O" | "C" | "U" | "V" | "W";
const CHECKED: Record<At, boolean> = { O: true, C: true, U: false, V: false, W: false };
const schoolName = (tag: string) => `${PREFIX} School ${tag}`;

const ids: Record<string, string> = {};
const people: string[] = [];
const schools: string[] = [];
const mails = new Map<string, string>();
const names = new Map<string, string>();
const addresses = new Set<string>();
const callers: string[] = [];
let hash = "";
let seq = 0;

const daysBack = (days: number) => new Date(Date.now() - days * 86_400_000);
const born = (key: string) => new Date(`${key}T00:00:00.000Z`);
/** A documentation address (2001:db8::/32) of this run's own, under the prefix tests/setup.ts leaves alone. */
const callerOf = (n: number) => `2001:db8:7a:5e0:${((Math.floor(STAMP / 65536) % 65535) + 1).toString(16)}:${((STAMP % 65535) + 1).toString(16)}:${n.toString(16)}:1`;

async function school(tag: string, checked: boolean): Promise<string> {
  const id = (
    await owner.school.create({
      data: { isTestFixture: true, name: schoolName(tag), slug: `zz-stored-mark-${tag.toLowerCase()}-${STAMP}`, code: `ZSM${tag}${TAIL}`, contactEmail: MAIL(`school-${tag.toLowerCase()}`), timezone: "Asia/Kolkata", ...(checked ? { verifiedAt: new Date() } : {}) },
      select: { id: true },
    })
  ).id;
  schools.push(id);
  ids[tag] = id;
  return id;
}

/** An account of this suite: its address proved, a password, no date of birth and the mark "not under eighteen", unless said otherwise. */
async function person(tag: string, data: Record<string, unknown> = {}): Promise<string> {
  seq += 1;
  const label = `${tag}${seq}`;
  const email = MAIL(label.toLowerCase());
  addresses.add(email);
  const id = (
    await owner.user.create({
      data: { name: `${PREFIX} ${label}`, email, prefs: JSON.stringify({ channels: { push: true, email: false } }), isTestFixture: true, passwordHash: hash, emailVerifiedAt: new Date(), birthdate: null, isMinor: false, ...data },
      select: { id: true },
    })
  ).id;
  people.push(id);
  mails.set(id, email);
  names.set(id, `${PREFIX} ${label}`);
  return id;
}
/** A place of a role at a school of the suite: on the roll and active, unless said to have left. */
async function seat(account: string, at: string, role: string, how: { left?: boolean; code?: string } = {}): Promise<string> {
  seq += 1;
  const data = {
    userId: account, schoolId: ids[at]!, role, status: "ACTIVE", joinedAt: daysBack(300), leftAt: how.left ? daysBack(30) : null,
    ...(role === "STUDENT" ? { studentCode: how.code ?? `STU-ZSM${TAIL.slice(-5)}-${seq}` } : {}),
  };
  return (await owner.membership.create({ data, select: { id: true } })).id;
}
/** A parent's link to a pupil's place. */
const linked = async (parent: string, at: string, place: string) =>
  (await owner.guardianship.create({ data: { parentUserId: parent, studentMembershipId: place, studentSchoolId: ids[at]!, relation: "PARENT", status: "ACTIVE" }, select: { id: true } })).id;
/** The mark stored on an account, read by the owner's client; and the same, written as an account from before would hold it. */
const mark = async (account: string) => (await owner.user.findUniqueOrThrow({ where: { id: account }, select: { isMinor: true } })).isMinor;
const marked = (account: string, value: boolean) => owner.user.update({ where: { id: account }, data: { isMinor: value }, select: { id: true } });

/** Work done as a person signed in at one of the suite's schools in a role, or with no school: under that session's cookie, removed again. */
async function as<T>(account: string, at: string | null, role: string | null, work: (ctx: ActiveContext) => Promise<T>): Promise<T> {
  __resetCookies();
  __setHeaders({});
  const own = await createSession(account, { schoolId: at ? ids[at]! : null, role: role as Role | null });
  try {
    const ctx = await getSession();
    if (!ctx) throw new Error(`no session for ${role}`);
    return await work(ctx);
  } finally {
    __resetCookies();
    await owner.session.deleteMany({ where: { id: own } });
  }
}
const asOffice = <T>(at: At, work: (ctx: ActiveContext) => Promise<T>) => as(ids[`office${at}`]!, at, "ADMIN", work);

/** The operator, under the operator's own binding. */
const operator = (): ActiveContext =>
  ({
    sessionId: "test", membershipId: null, schoolId: null, role: null,
    user: { id: ids.operator!, name: "Operator", preferredName: null, email: null, avatarKey: null, isMinor: false, isSuperuser: true, isAppAdmin: false, prefs: { theme: "system", contrast: "normal", font: "default", motion: "full", locale: "en", channels: { push: false, email: false }, quietHours: null } },
  }) as ActiveContext;
const asOperator = <T>(work: () => Promise<T>) => forTenant({ schoolIds: [], userId: ids.operator!, joinCode: null, isSuperuser: true }, work);
const check = (at: string, on: boolean) => asOperator(() => setSchoolVerified(operator(), ids[at]!, on));

/** What the app wrote to the error log about the stored mark, one line a call. */
let errors: ReturnType<typeof vi.spyOn>;
const failures = () => errors.mock.calls.map((call: unknown[]) => inspect(call, { depth: 4, breakLength: Infinity })).filter((line: string) => line.includes("[under-eighteen]"));
const fault = (with_: Fault | null) => writer.setStoredMarkFaultForTests?.(with_);
/** Work done while the write of the stored mark is made to fail for the accounts named: the lines the app logged of it. */
async function failing(accounts: string[], work: () => Promise<unknown>): Promise<string[]> {
  errors.mockClear();
  fault((at, id) => {
    if (at === "write" && accounts.includes(id)) throw new Error("a write of the stored mark made to fail");
  });
  try {
    await work();
  } finally {
    fault(null);
  }
  return failures();
}
/** The writer, asked as an event asks it; "no writer" on a tree without one. */
const follows = async (accounts: string[]) => (writer.storedMarkFollows ? writer.storedMarkFollows("a case of this suite", accounts) : "no writer");

/** A request to join a school of the suite, approved by its office: the request's id. */
async function approved(account: string, at: At = "O"): Promise<string> {
  const request = (await owner.joinRequest.create({ data: { schoolId: ids[at]!, userId: account, classId: null, via: "SCHOOL" }, select: { id: true } })).id;
  await asOffice(at, (ctx) => decideJoin(ctx, request, "APPROVE"));
  return request;
}
/** An invitation waiting at one of the suite's schools for an account's address: its id and its link's token. */
async function invited(account: string, at: At, role: string, studentMembershipId?: string): Promise<{ id: string; token: string }> {
  const token = generateToken();
  const row = await owner.invite.create({
    data: { schoolId: ids[at]!, role, email: mails.get(account)!, tokenHash: hashToken(token), status: "PENDING", expiresAt: new Date(Date.now() + 14 * 86_400_000), ...(studentMembershipId ? { studentMembershipId } : {}) },
    select: { id: true },
  });
  return { id: row.id, token };
}
/** One acceptance by the account the invitation is for, signed out, from a caller address of its own: the invitation's status after it. */
async function accepted(account: string, invite: { id: string; token: string }): Promise<string> {
  __resetCookies();
  const caller = callerOf(callers.length + 1);
  callers.push(caller);
  __setHeaders({ "x-forwarded-for": caller });
  try {
    await acceptInvite({ token: invite.token, name: names.get(account)!, password: PASSWORD });
  } finally {
    __resetCookies();
    __setHeaders({});
  }
  return (await owner.invite.findUniqueOrThrow({ where: { id: invite.id }, select: { status: true } })).status;
}
/** Two accounts of one name with no date of birth, and their joining: the kept account signed in, the other proved by its password. */
async function pair(tag: string) {
  const other = await person(`${tag}Other`);
  const kept = await person(`${tag}Kept`);
  const name = `${PREFIX} ${tag}`;
  await owner.user.updateMany({ where: { id: { in: [other, kept] } }, data: { name } });
  const join = () => as(kept, null, null, (ctx) => mergeAccounts(ctx, { identifier: mails.get(other)!, password: PASSWORD }));
  return { other, kept, join };
}
/** What a phone notification that carries somebody's own words shows the account: the words, or "" where it shows its title alone. */
async function wordsPushedTo(account: string): Promise<string | null> {
  seq += 1;
  const signIn = await owner.session.create({ data: { userId: account, tokenHash: `zz-stored-mark-${STAMP}-${seq}`, userAgent: "zz-walk", expiresAt: new Date(Date.now() + 3_600_000) }, select: { id: true } });
  await owner.pushSubscription.create({ data: { userId: account, sessionId: signIn.id, endpoint: `https://fcm.googleapis.com/fcm/send/zz-stored-mark-${STAMP}-${seq}`, p256dh: "p", auth: "a" } });
  PUSH.sent.length = 0;
  await asOffice("O", () => notify({ userId: account, schoolId: ids.O!, kind: "REMARK", titleKey: "notif.newMessageFrom", titleVars: { name: "ZZ" }, body: WORDS, urgent: true }));
  const sent = PUSH.sent.at(-1);
  return sent ? (JSON.parse(String(sent[1])) as { body: string }).body : null;
}

beforeAll(async () => {
  if (!ENV.appUser) return;
  __resetCookies();
  __setHeaders({});
  process.env.EMAIL_TRANSPORT ??= "devbox";
  process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ??= "BKQNxEMs_lat-ElQkXtmpfQ5AZc9P0Ay8OkMNbMfKViOHOmcnYv2nFYGXf0vaRRz6XXyCvWJHMIFqydxqCHJn_M";
  process.env.VAPID_PRIVATE_KEY ??= "K-K-Hv9Sd51taFimuH_c9likC2Ks-Y4-c6S6S5Szh9I";
  errors = vi.spyOn(console, "error");
  hash = await hashPassword(PASSWORD);
  for (const at of ["O", "C", "U", "V", "W"] as const) await school(at, CHECKED[at]);
  await owner.schoolModule.createMany({ data: [{ schoolId: ids.O!, module: "ALUMNI" }] });
  ids.operator = await person("Operator", { isSuperuser: true });
  ids.officeO = await person("OfficeO");
  await seat(ids.officeO, "O", "ADMIN");
  ids.year = (await owner.academicYear.create({ data: { schoolId: ids.O!, name: "2026–27", startDate: new Date("2026-06-01T00:00:00Z"), endDate: new Date("2027-04-30T00:00:00Z"), isCurrent: true }, select: { id: true } })).id;
  ids.klass = (await owner.class.create({ data: { schoolId: ids.O!, name: `${PREFIX} 6A`, gradeLevel: "6", joinCode: `ZSM-${TAIL.slice(-6)}` }, select: { id: true } })).id;
  ids.cycle = (
    await owner.admissionCycle.create({ data: { schoolId: ids.O!, academicYearId: ids.year, name: `${PREFIX} cycle`, gradesJson: JSON.stringify([{ grade: "5", seats: 5 }]), testRequired: false, status: "OPEN" }, select: { id: true } })
  ).id;
}, 120_000);

afterEach(() => {
  fault(null);
});

afterAll(async () => {
  __resetCookies();
  __setHeaders({});
  if (ENV.appUser) fault(null);
  if (schools.length > 0 || people.length > 0) {
    // The accounts the product made at this suite's schools (an admission's new pupil) go with the suite's own.
    const made = await owner.membership.findMany({ where: { schoolId: { in: schools } }, select: { userId: true } });
    const all = [...new Set([...people, ...made.map((m) => m.userId)])];
    const mine = [...addresses];
    // The allowances of this suite's own callers, addresses, schools and accounts, each by its own key.
    if (callers.length > 0) await owner.rateLimit.deleteMany({ where: { bucket: { in: callers.flatMap((caller) => [`invite-accept:${caller}`, `login-addr:${caller}`, `code-lookup:${caller}`]) } } });
    await owner.rateLimit.deleteMany({ where: { bucket: { in: [...mine.map((address) => `login:${address}`), ...all.map((id) => `merge:${id}`), ...schools.flatMap((s) => [`intake:links:${s}`, `intake:lists:${s}`])] } } });
    await owner.rateLimit.deleteMany({ where: { bucket: { contains: `-${STAMP}@test.invalid` } } });
    if (mine.length > 0) await owner.outboundEmail.deleteMany({ where: { to: { in: mine } } });
    await owner.auditLog.deleteMany({ where: { OR: [{ schoolId: { in: schools } }, { actorUserId: { in: all } }, { targetId: { in: [...all, ...schools] } }] } });
    await owner.notification.deleteMany({ where: { userId: { in: all } } });
    await owner.pushSubscription.deleteMany({ where: { userId: { in: all } } });
    await owner.session.deleteMany({ where: { userId: { in: all } } });
    await owner.operatorAccess.deleteMany({ where: { schoolId: { in: schools } } });
    await owner.guardianship.deleteMany({ where: { studentSchoolId: { in: schools } } });
    // The schools' own rows go with them: places, classes, the cycle and its applications, records, claims, requests.
    await owner.school.deleteMany({ where: { id: { in: schools } } });
    await owner.user.deleteMany({ where: { id: { in: all } } });
  }
  await owner.$disconnect();
});

describe.skipIf(!ENV.appUser)("the mark stored on an account follows the rule for who counts as under eighteen, as the application role", () => {
  it("arrange: the app's own client is the app role, which neither owns the tables nor bypasses row security", async () => {
    const [who] = await db.$queryRaw<{ name: string; bypass: boolean; superuser: boolean }[]>`SELECT current_user::text AS name, r.rolbypassrls AS bypass, r.rolsuper AS superuser FROM pg_roles r WHERE r.rolname = current_user`;
    expect(who).toEqual({ name: ENV.appUser, bypass: false, superuser: false });
  });

  /* ------------------------------------------------------------------------ */
  /* The writer, by each event                                                */
  /* ------------------------------------------------------------------------ */

  it("an approved request to join marks an account with no date of birth under eighteen, and marks adult one whom a staff post at another school makes an adult", async () => {
    const pupil = await person("Joiner");
    await approved(pupil);
    expect(await mark(pupil), "a student with no date of birth").toBe(true);
    const teacher = await person("JoinerTeacher");
    await seat(teacher, "C", "TEACHER");
    await approved(teacher);
    expect(await mark(teacher), "a student who holds a staff post that counts").toBe(false);
  });

  it("an approved request to join stands, and the failure is logged, where the stored mark cannot be written after it", async () => {
    const teacher = await person("JoinerHeld");
    await seat(teacher, "C", "TEACHER");
    let request = "";
    const lines = await failing([teacher], async () => {
      request = await approved(teacher);
    });
    expect((await owner.joinRequest.findUniqueOrThrow({ where: { id: request }, select: { status: true } })).status, "the request").toBe("APPROVED");
    expect(await owner.membership.count({ where: { userId: teacher, schoolId: ids.O!, role: "STUDENT", leftAt: null } }), "the place").toBe(1);
    expect(lines, "the failure's line").toHaveLength(1);
    expect(lines[0]).toContain("student.join");
    expect(lines[0]).toContain(teacher);
    expect(lines[0], "the line holds the error's name and none of its words").not.toContain("made to fail");
    expect(await mark(teacher), "the account's mark, as the approval's own statement states it").toBe(true);
  });

  it("the mark stored on the kept account follows the rule once two accounts are joined", async () => {
    const first = await pair("Joined");
    await seat(first.other, "O", "STUDENT");
    expect(await first.join(), "the joining").toMatchObject({ ok: true });
    expect(await mark(first.kept), "the kept account, with no date of birth and now a student").toBe(true);
    const second = await pair("JoinedPost");
    await seat(second.other, "O", "STUDENT");
    await seat(second.kept, "C", "TEACHER");
    expect(await second.join(), "the joining").toMatchObject({ ok: true });
    expect(await mark(second.kept), "the kept account, which holds a staff post that counts").toBe(false);
  });

  it("the joining of two accounts states the kept account's mark with the move of a student's place: with no date of birth, under eighteen; the joining stands, and the failure is logged, where the stored mark cannot be written after it", async () => {
    const held = await pair("JoinedHeld");
    await seat(held.other, "O", "STUDENT");
    await seat(held.kept, "C", "TEACHER");
    let joining: unknown = null;
    const lines = await failing([held.kept], async () => {
      joining = await held.join();
    });
    expect(joining, "the joining").toMatchObject({ ok: true });
    expect(lines, "the failure's line").toHaveLength(1);
    expect(lines[0]).toContain("account.merge");
    expect(await mark(held.kept), "the kept account's mark, as the joining's own statement states it").toBe(true);
  });

  it("a teacher with no date of birth who accepts another school's pupil invitation stays marked adult", async () => {
    const teacher = await person("InvitedTeacher");
    await seat(teacher, "C", "TEACHER");
    expect(await accepted(teacher, await invited(teacher, "O", "STUDENT")), "the invitation").toBe("ACCEPTED");
    expect(await mark(teacher)).toBe(false);
  });

  it("a staff post at a school the operator has not checked does not make a person an adult who comes to be a student at another school: accepting that school's pupil invitation, they are marked under eighteen", async () => {
    const teacher = await person("InvitedFromUnchecked");
    await seat(teacher, "U", "TEACHER");
    expect(await accepted(teacher, await invited(teacher, "O", "STUDENT")), "the invitation").toBe("ACCEPTED");
    expect(await mark(teacher)).toBe(true);
  });

  it("the office's clearing of a date of birth leaves a member of staff marked adult and a student or a former pupil marked under eighteen; a date it writes marks the account by that date", async () => {
    const teacher = await person("ClearedTeacher", { birthdate: born(SEVENTEEN), isMinor: true });
    const post = await seat(teacher, "O", "TEACHER");
    expect(await asOffice("O", (ctx) => setMemberBirthdate(ctx, post, null))).toEqual({ ok: true });
    expect(await mark(teacher), "a teacher whose date showed seventeen").toBe(false);
    // The clearing's own statement states the rule's answer, and leaves the writer nothing to write.
    const second = await person("ClearedTeacherStated", { birthdate: born(SEVENTEEN), isMinor: true });
    const secondPost = await seat(second, "O", "TEACHER");
    const lines = await failing([second], async () => {
      expect(await asOffice("O", (ctx) => setMemberBirthdate(ctx, secondPost, null))).toEqual({ ok: true });
    });
    expect([await mark(second), lines.length], "a second teacher's mark, and the lines logged of it").toEqual([false, 0]);
    const pupil = await person("ClearedPupil", { birthdate: born(TWENTY) });
    const place = await seat(pupil, "O", "STUDENT");
    expect(await asOffice("O", (ctx) => setMemberBirthdate(ctx, place, null))).toEqual({ ok: true });
    expect(await mark(pupil), "a student whose date showed twenty").toBe(true);
    const former = await person("ClearedFormerPupil", { birthdate: born(TWENTY) });
    const row = await seat(former, "O", "ALUMNUS");
    expect(await asOffice("O", (ctx) => setMemberBirthdate(ctx, row, null))).toEqual({ ok: true });
    expect(await mark(former), "a former pupil whose date showed twenty").toBe(true);
    expect(await asOffice("O", (ctx) => setMemberBirthdate(ctx, place, SEVENTEEN))).toEqual({ ok: true });
    expect(await mark(pupil), "a date that shows seventeen").toBe(true);
    expect(await asOffice("O", (ctx) => setMemberBirthdate(ctx, place, TWENTY))).toEqual({ ok: true });
    expect(await mark(pupil), "a date that shows twenty").toBe(false);
  });

  it("a parent with no date of birth whose mark says under eighteen is marked adult when they are given a staff post", async () => {
    const child = await person("ChildOfParent", { isMinor: true });
    const parent = await person("ParentGivenPost", { isMinor: true });
    await linked(parent, "O", await seat(child, "O", "STUDENT"));
    expect(await accepted(parent, await invited(parent, "C", "TEACHER")), "the invitation").toBe("ACCEPTED");
    expect(await mark(parent)).toBe(false);
  });

  it("a person whose only places are at a school the operator has not checked stays marked adult when they are given a staff post at a school it has checked", async () => {
    const both = await person("OnlyAtUnchecked");
    await seat(both, "U", "STUDENT");
    await seat(both, "U", "TEACHER");
    expect(await accepted(both, await invited(both, "C", "TEACHER")), "the invitation").toBe("ACCEPTED");
    expect(await mark(both)).toBe(false);
  });

  it("a parent's invitation accepted writes the guardian's mark: a person whose only places are a student's place and a staff post at a school the operator has not checked is marked under eighteen once they have a child at another school", async () => {
    const both = await person("InvitedParent");
    await seat(both, "U", "STUDENT");
    await seat(both, "U", "TEACHER");
    const child = await person("ChildInvitedFor", { isMinor: true });
    const place = await seat(child, "O", "STUDENT");
    expect(await accepted(both, await invited(both, "O", "PARENT", place)), "the invitation").toBe("ACCEPTED");
    expect(await owner.guardianship.count({ where: { parentUserId: both, studentMembershipId: place, status: "ACTIVE" } }), "the link").toBe(1);
    expect(await mark(both)).toBe(true);
  });

  it("the intake's row that links an account writes that account's mark by the rule", async () => {
    const code = `STU-ZSMBACK${TAIL.slice(-5)}`;
    const back = await person("Back", { birthdate: born(SEVENTEEN), isMinor: false });
    await seat(back, "O", "STUDENT", { left: true, code });
    const row = { line: 2, name: names.get(back)!, birthdateKey: SEVENTEEN, className: `${PREFIX} 6A`, pupilEmail: null, guardianEmail: null, guardianName: null, relation: "PARENT", studentCode: code, pen: null, admissionDateKey: null } as IntakeRow;
    const result = await asOffice("O", (ctx) => admitPupils(ctx, [row]));
    expect(result.outcomes[0], "the row").toMatchObject({ status: "admitted" });
    expect(await mark(back), "a pupil of seventeen whose mark said adult").toBe(true);
  });

  it("an admission writes the marks of the accounts that existed before it: the applicant it links to the pupil, and a pupil it finds by PEN and date of birth", async () => {
    const application = async (data: Record<string, unknown>) => {
      seq += 1;
      return (
        await owner.application.create({
          data: { schoolId: ids.O!, cycleId: ids.cycle!, number: seq, serial: `ZSM-${TAIL}-${seq}`, applicantName: `${PREFIX} Applicant`, gradeApplied: "5", status: "ACCEPTED", relation: "PARENT", ...data } as never,
          select: { id: true },
        })
      ).id;
    };
    const applicant = await person("Applicant", { isMinor: true });
    await seat(applicant, "C", "TEACHER");
    const first = await application({ applicantUserId: applicant, childName: `${PREFIX} NewPupil`, childBirthdate: born("2016-02-02") });
    const admitted = await asOffice("O", (ctx) => admit(ctx, first, {}));
    expect(await owner.guardianship.count({ where: { parentUserId: applicant, studentMembershipId: admitted.studentMembershipId } }), "the applicant's link").toBe(1);
    expect(await mark(applicant), "the applicant, whom a staff post makes an adult").toBe(false);
    const pen = `81${TAIL}`;
    const known = await person("KnownByPen", { birthdate: born("2016-03-03"), isMinor: false, penNumber: pen });
    await seat(known, "C", "STUDENT", { left: true });
    const second = await application({ applicantUserId: applicant, childName: names.get(known)!, childBirthdate: born("2016-03-03"), penNumber: pen });
    const again = await asOffice("O", (ctx) => admit(ctx, second, {}));
    expect((await owner.membership.findUniqueOrThrow({ where: { id: again.studentMembershipId }, select: { userId: true } })).userId, "the pupil found by PEN").toBe(known);
    expect(await mark(known), "a pupil of ten whose mark said adult").toBe(true);
  });

  it("the undo of a leaving states the mark of a pupil with no date of birth with the place, under eighteen; the undo stands, and the failure is logged, where the stored mark cannot be written after it", async () => {
    const pupil = await person("Leaver", { isMinor: true });
    const place = await seat(pupil, "O", "STUDENT");
    const teacher = await person("LeaverTeacher");
    const second = await seat(teacher, "O", "STUDENT");
    await seat(teacher, "C", "TEACHER");
    const adult = await person("LeaverAdult");
    const third = await seat(adult, "O", "STUDENT");
    await seat(adult, "C", "TEACHER");
    for (const leaving of [place, second, third]) expect(await asOffice("O", (ctx) => recordDeparture(ctx, leaving, { reason: "LEFT" })), "the leaving").toMatchObject({ ok: true });
    await marked(pupil, false);
    await marked(teacher, false);
    await marked(adult, true);
    expect(await asOffice("O", (ctx) => undoDeparture(ctx, place)), "the undo").toMatchObject({ ok: true });
    expect(await mark(pupil), "a pupil with no date of birth").toBe(true);
    expect(await asOffice("O", (ctx) => undoDeparture(ctx, third)), "the undo").toMatchObject({ ok: true });
    expect(await mark(adult), "a pupil whom a staff post makes an adult").toBe(false);
    const lines = await failing([teacher], async () => {
      expect(await asOffice("O", (ctx) => undoDeparture(ctx, second)), "the undo").toMatchObject({ ok: true });
    });
    expect(await owner.membership.count({ where: { id: second, leftAt: null } }), "the place stands again").toBe(1);
    expect(lines, "the failure's line").toHaveLength(1);
    expect(lines[0]).toContain("student.leave.undo");
    expect(await mark(teacher), "the mark of a pupil who holds a staff post that counts, as the undo's own statement states it").toBe(true);
  });

  it("a removed school restored states the marks of its pupils with no date of birth with their places, under eighteen; the restore stands, and the failure is logged, where a stored mark cannot be written after it", async () => {
    await school("X", true);
    const pupil = await person("Restored", { isMinor: true });
    await seat(pupil, "X", "STUDENT");
    const teacher = await person("RestoredTeacher");
    await seat(teacher, "X", "STUDENT");
    await seat(teacher, "C", "TEACHER");
    const adult = await person("RestoredAdult", { isMinor: true });
    await seat(adult, "X", "STUDENT");
    await seat(adult, "C", "TEACHER");
    expect(await asOperator(() => removeSchool(operator(), ids.X!)), "the removal").toMatchObject({ ok: true });
    await marked(pupil, false);
    await marked(teacher, false);
    const lines = await failing([teacher], async () => {
      expect(await asOperator(() => restoreSchool(operator(), ids.X!)), "the restore").toMatchObject({ ok: true });
    });
    expect((await owner.school.findUniqueOrThrow({ where: { id: ids.X! }, select: { removedAt: true } })).removedAt, "the school stands again").toBeNull();
    expect(await mark(adult), "a pupil whom a staff post makes an adult").toBe(false);
    expect(lines, "the failure's line").toHaveLength(1);
    expect(lines[0]).toContain("superuser.school.restore");
    expect(await mark(pupil), "a pupil with no date of birth").toBe(true);
    expect(await mark(teacher), "the mark of a pupil who holds a staff post that counts, as the restore's own statement states it").toBe(true);
  }, 60_000);

  it("a person whose only places are a student's place and a staff post at a school the operator has not checked is marked under eighteen when a guardian's claim makes them the guardian of a pupil at another school, and adult again when that pupil's place is removed; a pupil whose place is removed is marked by what they still hold", async () => {
    const both = await person("ClaimantAtUnchecked");
    await seat(both, "U", "STUDENT");
    await seat(both, "U", "TEACHER");
    const child = await person("ClaimedChild", { isMinor: true });
    const place = await seat(child, "O", "STUDENT");
    const claim = (await owner.guardianClaim.create({ data: { schoolId: ids.O!, studentMembershipId: place, claimantUserId: both }, select: { id: true } })).id;
    await asOffice("O", (ctx) => decideClaim(ctx, claim, "APPROVE"));
    expect(await owner.guardianship.count({ where: { parentUserId: both, studentMembershipId: place, status: "ACTIVE" } }), "the link").toBe(1);
    expect(await mark(both), "once they have a child at another school").toBe(true);
    const pupil = await person("RemovedPupil", { isMinor: true });
    const second = await seat(pupil, "O", "STUDENT");
    await seat(pupil, "U", "TEACHER");
    expect(await asOffice("O", (ctx) => removeMembership(ctx, place)), "the removal of the child's place").toMatchObject({ ok: true });
    expect(await mark(both), "once the child's place and the link are gone").toBe(false);
    expect(await asOffice("O", (ctx) => removeMembership(ctx, second)), "the removal of the pupil's place").toMatchObject({ ok: true });
    expect(await mark(pupil), "a pupil whose only place left is a staff post").toBe(false);
  });

  it("a school deleted writes the marks of the accounts that had a place or a child there and still exist", async () => {
    await school("D", true);
    const placed = await person("HadAPlace", { isMinor: true });
    await seat(placed, "D", "STUDENT");
    await seat(placed, "U", "TEACHER");
    const guardian = await person("HadAChild", { isMinor: true });
    await seat(guardian, "U", "STUDENT");
    await seat(guardian, "U", "TEACHER");
    const child = await person("ChildAtDeleted", { isMinor: true });
    await linked(guardian, "D", await seat(child, "D", "STUDENT"));
    expect(await asOperator(() => deleteSchoolEntirely(operator(), ids.D!, schoolName("D"))), "the deleting").toMatchObject({ ok: true });
    expect(await mark(placed), "an account that had a place there").toBe(false);
    expect(await mark(guardian), "an account that had a child there").toBe(false);
  }, 60_000);

  /* ------------------------------------------------------------------------ */
  /* The operator's check                                                     */
  /* ------------------------------------------------------------------------ */

  it("the operator's check writes the stored mark of the school's staff with no date of birth, for a post held and for a post left, and its withdrawal writes it again; the read of the staff records no visit", async () => {
    const held = await person("PostHeld", { isMinor: true });
    await seat(held, "O", "STUDENT");
    await seat(held, "U", "TEACHER");
    const left = await person("PostLeft", { isMinor: true });
    await seat(left, "O", "STUDENT");
    await seat(left, "U", "TEACHER", { left: true });
    expect(await check("U", true)).toMatchObject({ ok: true });
    let visits = -1;
    try {
      expect([await mark(held), await mark(left)], "the school of the post checked").toEqual([false, false]);
    } finally {
      visits = await owner.operatorAccess.count({ where: { schoolId: ids.U!, userId: ids.operator! } });
      expect(await check("U", false)).toMatchObject({ ok: true });
    }
    expect(await owner.operatorAccess.count({ where: { schoolId: ids.U!, userId: ids.operator! } }), "visits recorded by the withdrawal").toBe(visits);
    expect([await mark(held), await mark(left)], "the check withdrawn").toEqual([true, true]);
  }, 60_000);

  it("the check goes on where the school's staff cannot be read: the numbers the school kept move, the school is told, and the failure is logged with the school's id", async () => {
    const admin = await person("AdminOfV");
    await seat(admin, "V", "ADMIN");
    const staff = await person("StaffOfV", { isMinor: true });
    await seat(staff, "V", "TEACHER");
    const pupil = await person("KeptAtV", { birthdate: born(SEVENTEEN), isMinor: true });
    await owner.pupilRecord.create({ data: { schoolId: ids.V!, studentMembershipId: await seat(pupil, "V", "STUDENT"), penNumber: `82${TAIL}` } });
    errors.mockClear();
    fault((at, id) => {
      if (at === "staff" && id === ids.V) throw new Error("the read of a school's staff made to fail");
    });
    let answer: Awaited<ReturnType<typeof check>> | null = null;
    let staffMark: boolean | null = null;
    try {
      answer = await check("V", true);
      staffMark = await mark(staff);
    } finally {
      fault(null);
      await check("V", false);
    }
    const lines = failures();
    expect(answer, "the check's answer").toMatchObject({ ok: true, moved: 1 });
    expect(await owner.notification.count({ where: { userId: admin, titleKey: "notifTitle.schoolVerified" } }), "the school's office is told").toBe(1);
    expect(lines, "the failure's line").toHaveLength(1);
    expect(lines[0]).toContain(ids.V!);
    expect(lines[0], "the line holds the error's name and none of its words").not.toContain("made to fail");
    expect(staffMark, "the mark of a member of staff, as it stood").toBe(true);
  }, 60_000);

  it("after it writes, the writer of the stored mark reads the account and its facts once more, and writes again where the answer has changed", async () => {
    const teacher = await person("ReadAgain", { isMinor: true });
    await seat(teacher, "O", "STUDENT");
    await seat(teacher, "W", "TEACHER");
    let withdrawn = 0;
    fault(async (at, id) => {
      if (at !== "write" || id !== teacher || withdrawn > 0) return;
      withdrawn += 1;
      // The check of the post's school is withdrawn while the writer is at its first write.
      await owner.school.update({ where: { id: ids.W! }, data: { verifiedAt: null } });
    });
    try {
      expect(await check("W", true)).toMatchObject({ ok: true });
    } finally {
      fault(null);
      await owner.school.update({ where: { id: ids.W! }, data: { verifiedAt: null } });
    }
    expect(withdrawn, "the writer wrote once before the facts changed").toBe(1);
    expect(await mark(teacher), "the mark, as the rule has it for the facts that then stand").toBe(true);
  }, 60_000);

  /* ------------------------------------------------------------------------ */
  /* The readers that rest on the stored mark                                 */
  /* ------------------------------------------------------------------------ */

  it("a phone notification that carries somebody's own words shows a student with no date of birth its title alone", async () => {
    const pupil = await person("Notified");
    await approved(pupil);
    expect(await wordsPushedTo(pupil)).toBe("");
  });

  it("a staff post at a school the operator has not checked does not make a person an adult who is a student at another school: their phone notification shows its title alone, and with the post at a checked school it carries the words", async () => {
    const atUnchecked = await person("NotifiedFromUnchecked");
    await seat(atUnchecked, "U", "TEACHER");
    await approved(atUnchecked);
    expect(await wordsPushedTo(atUnchecked), "the post at a school not checked").toBe("");
    const atChecked = await person("NotifiedFromChecked");
    await seat(atChecked, "C", "TEACHER");
    await approved(atChecked);
    expect(await wordsPushedTo(atChecked), "the post at a checked school").toBe(WORDS);
  });

  it("a phone notification carries somebody's own words for a student whom a staff post at a checked school that they have left makes an adult, and for one whose date of birth, written by the office, shows twenty; for one whose date shows seventeen it shows its title alone", async () => {
    const left = await person("NotifiedPostLeft");
    await seat(left, "C", "TEACHER", { left: true });
    await approved(left);
    expect(await wordsPushedTo(left), "a staff post at a checked school, left").toBe(WORDS);
    const placeAtO = async (account: string) => (await owner.membership.findFirstOrThrow({ where: { userId: account, schoolId: ids.O!, role: "STUDENT" }, select: { id: true } })).id;
    const twenty = await person("NotifiedTwenty");
    await approved(twenty);
    const twentyPlace = await placeAtO(twenty);
    expect(await asOffice("O", (ctx) => setMemberBirthdate(ctx, twentyPlace, TWENTY))).toEqual({ ok: true });
    expect(await wordsPushedTo(twenty), "a date that shows twenty").toBe(WORDS);
    const seventeen = await person("NotifiedSeventeen");
    await approved(seventeen);
    const seventeenPlace = await placeAtO(seventeen);
    expect(await asOffice("O", (ctx) => setMemberBirthdate(ctx, seventeenPlace, SEVENTEEN))).toEqual({ ok: true });
    expect(await wordsPushedTo(seventeen), "a date that shows seventeen").toBe("");
  });

  it("a former pupil whose date of birth the office clears is no longer listed in the alumni directory", async () => {
    const former = await person("Listed", { birthdate: born(TWENTY) });
    const row = await seat(former, "O", "ALUMNUS");
    expect((await as(former, "O", "ALUMNUS", (ctx) => joinAlumniDirectory(ctx, { city: "", occupation: "", contactPref: "OFFICE" }))).listed, "joining, with a date that shows twenty").toBe(true);
    const listed = async () => (await asOffice("O", (ctx) => alumniDirectory(ctx))).entries.map((entry) => entry.userId).includes(former);
    expect(await listed(), "listed before").toBe(true);
    expect(await asOffice("O", (ctx) => setMemberBirthdate(ctx, row, null))).toEqual({ ok: true });
    expect(await listed(), "listed with no date of birth on record").toBe(false);
  });

  /* ------------------------------------------------------------------------ */
  /* The writer's own guards                                                  */
  /* ------------------------------------------------------------------------ */

  it("the writer is never asked from inside a tenant transaction's work: it writes nothing there, and the failure is logged", async () => {
    const pupil = await person("InsideATransaction");
    await seat(pupil, "O", "STUDENT");
    errors.mockClear();
    const answer = await forSchool(ids.O!, () => db.$tenantTransaction(async () => follows([pupil])));
    expect(answer, "the writer's answer").toEqual({ adults: 0, minors: 0 });
    expect(failures(), "the failure's line").toHaveLength(1);
    expect(await mark(pupil)).toBe(false);
    expect(await follows([pupil]), "asked outside one").toEqual({ adults: 0, minors: 1 });
    expect(await mark(pupil)).toBe(true);
  });

  it("the writer writes on the condition that the date of birth still stands as it read it: a date written since is left as its own writer marked it", async () => {
    const pupil = await person("DatedSince");
    await seat(pupil, "O", "STUDENT");
    let wrote = 0;
    fault(async (at, id) => {
      if (at !== "write" || id !== pupil) return;
      wrote += 1;
      await owner.user.update({ where: { id: pupil }, data: { birthdate: born(TWENTY) } });
    });
    expect(await follows([pupil]), "the writer's answer").toEqual({ adults: 0, minors: 0 });
    expect(wrote, "the writer came to its write once").toBe(1);
    expect(await mark(pupil), "the mark the date's own writer left").toBe(false);
  });

  it("the writer goes on to the next account where one account's mark cannot be written", async () => {
    const first = await person("FirstOfTwo");
    await seat(first, "O", "STUDENT");
    const second = await person("SecondOfTwo");
    await seat(second, "O", "STUDENT");
    let answer: unknown = null;
    const lines = await failing([first], async () => {
      answer = await follows([first, second, second]);
    });
    expect(answer, "the writer's answer").toEqual({ adults: 0, minors: 1 });
    expect(lines, "the failure's line").toHaveLength(1);
    expect(lines[0]).toContain(first);
    expect([await mark(first), await mark(second)]).toEqual([false, true]);
  });

  it("what stands in for a failure is for the test suites alone: its setter refuses outside the test runner, and it is not read there", async () => {
    const pupil = await person("OutsideTheRunner");
    await seat(pupil, "O", "STUDENT");
    fault((at, id) => {
      if (at === "write" && id === pupil) throw new Error("a write of the stored mark made to fail");
    });
    const runner = process.env.VITEST;
    delete process.env.VITEST;
    let refused: unknown = "not refused";
    let answer: unknown = null;
    try {
      try {
        if (writer.setStoredMarkFaultForTests) writer.setStoredMarkFaultForTests(null);
      } catch (error) {
        refused = error instanceof Error ? error.message : error;
      }
      answer = await follows([pupil]);
    } finally {
      process.env.VITEST = runner;
      fault(null);
    }
    expect(refused, "the setter outside the test runner").toBe("setStoredMarkFaultForTests is for the test suites alone");
    expect(answer, "the writer's answer outside the test runner").toEqual({ adults: 0, minors: 1 });
    expect(await mark(pupil)).toBe(true);
  });

  it("the marks of a school's staff are written only for the accounts the caller allows: one it does not allow is named and stands as it was", async () => {
    const allowed = await person("StaffAllowed", { isMinor: true });
    await seat(allowed, "U", "TEACHER");
    const kept = await person("StaffKept", { isMinor: true });
    await seat(kept, "U", "TEACHER");
    const answer = writer.marksOfStaffAt ? await writer.marksOfStaffAt(ids.U!, async (userId) => userId !== kept) : "no such function";
    expect(answer, "the answer").toMatchObject({ read: true, failed: 0, kept: [kept] });
    expect([await mark(allowed), await mark(kept)]).toEqual([false, true]);
  });

  it("the daily check's part for accounts with no date of birth runs only on a connection whose role reads every school's rows: on the application's own it throws, and writes none of them", async () => {
    const pupil = await person("NotOnThisConnection");
    await seat(pupil, "O", "STUDENT");
    const dated = await person("DatedOnThisConnection", { birthdate: born(SEVENTEEN), isMinor: false });
    await expect(refreshMinority(new Date(), { userIds: [pupil, dated] })).rejects.toMatchObject({ name: "UndatedMarksNotChecked", dated: { adults: 0, minors: 1 } });
    expect([await mark(pupil), await mark(dated)], "the account with no date of birth as it was, the dated one by its date").toEqual([false, true]);
  });
});
