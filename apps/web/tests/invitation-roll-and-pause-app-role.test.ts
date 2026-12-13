/**
 * AN INVITATION'S ACCEPTANCE AND THE SCHOOL'S ROLL (src/app/invite/[token]/actions.ts acceptInvite, for an invitation
 * to a place; src/app/(app)/admin/invites/actions.ts createInvites, which the door POST /api/v1/admin/people/invites
 * calls), AS THE APPLICATION ROLE. A person whose access a school has paused, in the invited role or in any other role
 * they hold there and have not left, is refused before anything is written, with a sentence that names the school; the
 * invitation stays pending and can be accepted once the office has restored the person's access. A place that had
 * been left is taken back with no pause left on it: a pupil's with a new code, the former-pupil place closed, the
 * leaving record closed as readmitted with its serial kept and a leaving still scheduled for it removed; a member of
 * staff's with none of those. Where the address already has an account, its row is locked before the person's place
 * is read or written, the place is written only as it was read, and a returning pupil's rows are written in one order:
 * the place, the former-pupil place, the leaving record, the scheduled leaving. An account that has been joined into
 * another, or closed, is given no place, and the invitation is marked accepted only while it still waits. The office's
 * form skips a place of the invited role that has not been left, whether active, waiting or paused, and sends to a
 * person who has left.
 * A date of birth typed on the form is kept only where no account has been joined into the account at the address since
 * the acceptance asked its two questions on it.
 *
 * Most suites connect as the OWNER (tests/setup.ts), which reads and writes every school's rows whatever is bound. Here
 * src/lib/db.ts connects as the app role (DATABASE_URL put back to it before anything imports db.ts), so each statement
 * of the acceptance reaches a row only where its work is bound to the invitation's school. An acceptance runs as its
 * request would: bound to nothing but what the action binds itself, or to the session of the person signed in. The
 * office's form and door run under the office's own session, and its restoring of access under the office's binding.
 * Set-up, clean-up and every read-back go through a second, owner client. Skipped where the configuration has one role.
 *
 * Where a case has an acceptance wait, the wait is held by a real lock: a transaction of the case's own, as the owner,
 * holds one row until the case lets it go, and may write before it does. Before it lets go, and so while the acceptance
 * still waits, it takes for itself each other row the case names, skipping a row that is locked (FOR NO KEY UPDATE SKIP
 * LOCKED): a row the waiting acceptance has written already is locked by it and is not taken. Each wait is short beside
 * the acceptance's own time limit, Prisma's default of five seconds, on an ordinary run; a run slow enough to pass that
 * limit fails the case, and no case passes by timing.
 * Where an acceptance is begun behind a joining of two accounts (src/lib/account-merge.ts mergeAccounts), the joining
 * is the real one, made as its request would be, bound to the account in use and to no school, and held by the case's
 * own lock at the place it moves. An acceptance that has asked its two questions is held there by a stand-in of this
 * suite's own for the second question's function (uncheckedSchoolLimitHolds, src/lib/unchecked-school.ts), which calls
 * the real function and returns its answer unchanged; one case arms it, for one account, once.
 *
 * Each acceptance comes from a caller address of its own, a documentation address that no real request carries, so that
 * no case counts on another's allowance; the mail's transport is the devbox, as the invitation suites set it. Two ZZ
 * schools marked as test fixtures and ZZ-named @test.invalid accounts of this suite's own, removed afterwards, with the
 * mails and the allowances written for those addresses and callers alone.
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

vi.mock("next/cache", () => ({ revalidatePath: () => undefined, revalidateTag: () => undefined }));
/**
 * The stand-in's state: the account one case has armed it for, how that case hears that the acceptance is held, and
 * what lets the acceptance go.
 */
const HELD = vi.hoisted(() => ({ armed: null as { userId: string; reached: () => void; go: Promise<void> } | null }));
vi.mock("@/lib/unchecked-school", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/unchecked-school")>();
  // The real function is called with every argument it was handed, and its answer is returned unchanged. Where a case
  // has armed the stand-in for the account asked about, it is disarmed first, the case is told, and the answer is held
  // until the case lets it go.
  const uncheckedSchoolLimitHolds: typeof real.uncheckedSchoolLimitHolds = async (...args) => {
    const answer = await real.uncheckedSchoolLimitHolds(...args);
    const arming = HELD.armed;
    if (arming && arming.userId === args[1]) {
      HELD.armed = null;
      arming.reached();
      await arming.go;
    }
    return answer;
  };
  return { ...real, uncheckedSchoolLimitHolds };
});

import { PrismaClient, type Prisma } from "@prisma/client";
import { __resetCookies, __setHeaders } from "../tests/stubs/next-headers";
import { generateToken, hashPassword, hashToken } from "@/lib/crypto";
import { db } from "@/lib/db";
import { mergeAccounts } from "@/lib/account-merge";
import { reinstateMembership } from "@/lib/membership";
import { createSession, type ActiveContext } from "@/lib/session";
import { forTenant } from "@/lib/tenant-context";
import { acceptInvite } from "@/app/invite/[token]/actions";
import { createInvites } from "@/app/(app)/admin/invites/actions";
import { POST as invitesPost } from "@/app/api/v1/admin/people/invites/route";

const owner = new PrismaClient(ENV.admin ? { datasourceUrl: ENV.admin } : undefined);
const STAMP = Date.now();
const TAIL = String(STAMP).slice(-9);
const PREFIX = `ZZ Invitation Roll ${STAMP.toString(36)}`;
const MAIL = (who: string) => `zz-invitation-roll-${who}-${STAMP}@test.invalid`;
const PASSWORD = `Zz-invroll-${STAMP}-Kingfisher`;
const BORN = "2012-02-12";
const PAUSE_REASON = "a reason of this suite's own";
type At = "one" | "two";
const schoolName = (at: At) => `${PREFIX} School ${at}`;
const PAUSED_AT = (at: At) => `${schoolName(at)} has paused your access, so you cannot accept this invitation yet. Ask the office to restore it, then try again.`;
const TRY_AGAIN = "We could not complete that. Please try again.";
const NO_LONGER_VALID = "That invitation is no longer valid.";
const ALREADY_USED = "That invitation has already been used.";
const WRONG_PASSWORD = "That password does not match this account.";
const SKIPPED = "skipped: invites.alreadyInSchool";
const TYPED_DATE = "1990-05-06";
const DATE_AT_ADDRESS = "the date of birth of the account at the invitation's address";

const ids: Record<string, string> = {};
const people: string[] = [];
const schools: string[] = [];
/** Each account's name in this suite, by its id: what a case's expectations print in place of an id. */
const names = new Map<string, string>();
/** Each account's address, by its id, and every address of this suite. */
const mails = new Map<string, string>();
const addresses = new Set<string>();
/** Every caller address an acceptance of this suite came from, and every address whose password was typed. */
const callers: string[] = [];
const typed = new Set<string>();
/** Every account that began a joining in this suite: its allowance for joinings is removed afterwards by its key. */
const joiners: string[] = [];
let hash = "";
let seq = 0;

const daysBack = (days: number) => new Date(Date.now() - days * 86_400_000);
const dayAhead = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
const codeOf = (n: number) => `STU-ZIR${TAIL.slice(-5)}-${n}`;
/** A documentation address (2001:db8::/32) of this run's own, under the prefix tests/setup.ts leaves alone. */
const callerOf = (n: number) => `2001:db8:7a:79:${((Math.floor(STAMP / 65536) % 65535) + 1).toString(16)}:${((STAMP % 65535) + 1).toString(16)}:${n.toString(16)}:1`;

const office = (at: At): ActiveContext =>
  ({
    sessionId: "test-session", membershipId: ids[`officeSeat-${at}`]!, schoolId: ids[at]!, role: "ADMIN",
    user: { id: ids.office!, name: `${PREFIX} Office`, preferredName: null, email: null, avatarKey: null, isMinor: false, isSuperuser: false, isAppAdmin: false,
      prefs: { theme: "system", contrast: "normal", font: "default", motion: "full", locale: "en", channels: { push: false, email: false }, quietHours: null } },
  }) as ActiveContext;
/** The office restores a person's access, as its request runs it: bound to its school, and to the office's account. */
const restore = (membershipId: string, at: At = "one") =>
  forTenant({ schoolIds: [ids[at]!], userId: ids.office!, joinCode: null, isSuperuser: false }, () => reinstateMembership(office(at), membershipId));

async function school(at: At): Promise<string> {
  const id = (await owner.school.create({ data: { isTestFixture: true, name: schoolName(at), slug: `zz-invitation-roll-${at}-${STAMP}`, code: `ZIR${at.slice(0, 1).toUpperCase()}${TAIL}`, contactEmail: MAIL(`school-${at}`), timezone: "Asia/Kolkata", verifiedAt: new Date() }, select: { id: true } })).id;
  schools.push(id);
  return id;
}
/** An account of this suite: its address proved, a password, a date of birth, and nothing an acceptance would fill. */
async function person(tag: string, data: Record<string, unknown> = {}): Promise<string> {
  const email = MAIL(tag.toLowerCase());
  addresses.add(email);
  const id = (await owner.user.create({ data: { name: `${PREFIX} ${tag}`, email, prefs: "{}", isTestFixture: true, passwordHash: hash, emailVerifiedAt: new Date(), birthdate: new Date(`${BORN}T00:00:00.000Z`), isMinor: true, ...data }, select: { id: true } })).id;
  people.push(id);
  names.set(id, tag);
  mails.set(id, email);
  return id;
}
/** A place of a role at one of the suite's schools: on the roll and active, unless said to have left, to be paused or to wait. */
async function seat(account: string, role: string, how: { at?: At; left?: boolean; paused?: boolean; waiting?: boolean } = {}): Promise<string> {
  seq += 1;
  const data = {
    userId: account, schoolId: ids[how.at ?? "one"]!, role, status: how.paused ? "SUSPENDED" : how.waiting ? "PENDING" : "ACTIVE", joinedAt: daysBack(300), leftAt: how.left ? daysBack(30) : null,
    ...(how.paused ? { suspendedAt: daysBack(40), suspendedReason: PAUSE_REASON } : {}),
    ...(role === "STUDENT" ? { studentCode: codeOf(seq) } : {}),
  };
  return (await owner.membership.create({ data, select: { id: true } })).id;
}
const scheduled = async (membershipId: string, at: At = "one") =>
  (await owner.scheduledDeparture.create({ data: { schoolId: ids[at]!, membershipId, leaveOnKey: dayAhead(20), reason: "LEFT" }, select: { id: true } })).id;

type Pupil = { account: string; place: string; alumnus: string; record: string; departure: string; code: string; serial: string };
/** A pupil who left a school: the place left, the former-pupil place open, the leaving record live, and a leaving still scheduled for the place. */
async function leaver(tag: string, how: { at?: At; account?: string; paused?: boolean } = {}): Promise<Pupil> {
  const at = how.at ?? "one";
  const account = how.account ?? (await person(tag));
  const place = await seat(account, "STUDENT", { at, left: true, paused: how.paused });
  const code = codeOf(seq);
  const serial = `TC/${TAIL}/${String(seq).padStart(4, "0")}`;
  const alumnus = (await owner.membership.create({ data: { userId: account, schoolId: ids[at]!, role: "ALUMNUS", status: "ACTIVE", joinedAt: daysBack(30) }, select: { id: true } })).id;
  const record = (await owner.schoolRecord.create({ data: { schoolId: ids[at]!, studentUserId: account, studentMembershipId: place, schoolName: schoolName(at), joinedAt: daysBack(300), leftAt: daysBack(30), reason: "LEFT", serial }, select: { id: true } })).id;
  return { account, place, alumnus, record, departure: await scheduled(place, at), code, serial };
}
/** A pupil's rows as they stand. */
async function stands(pupil: Pupil) {
  const place = await owner.membership.findUniqueOrThrow({ where: { id: pupil.place }, select: { status: true, leftAt: true, suspendedAt: true, suspendedReason: true, studentCode: true } });
  const alumnus = await owner.membership.findUniqueOrThrow({ where: { id: pupil.alumnus }, select: { leftAt: true } });
  const record = await owner.schoolRecord.findUniqueOrThrow({ where: { id: pupil.record }, select: { studentMembershipId: true, formerMembershipId: true, supersededReason: true, serial: true } });
  return {
    place: place.leftAt ? `${place.status}, left` : place.status,
    pause: place.suspendedAt || place.suspendedReason ? "a pause's fields" : "no pause's fields",
    code: place.studentCode === null ? "no code" : place.studentCode === pupil.code ? "the code it had" : "a new code",
    alumnus: alumnus.leftAt ? "closed" : "open",
    record: record.studentMembershipId === null && record.formerMembershipId === pupil.place ? `${record.supersededReason}, serial ${record.serial === pupil.serial ? "kept" : "changed"}` : "live",
    departure: (await owner.scheduledDeparture.count({ where: { id: pupil.departure } })) === 1 ? "scheduled" : "removed",
  };
}
/** A pupil who left, as the fixture makes one, and a pupil taken back. */
const LEFT = { place: "ACTIVE, left", pause: "no pause's fields", code: "the code it had", alumnus: "open", record: "live", departure: "scheduled" };
const BACK = { place: "ACTIVE", pause: "no pause's fields", code: "a new code", alumnus: "closed", record: "READMITTED, serial kept", departure: "removed" };

/** An invitation waiting at one of the suite's schools, sent to an account's address: its id and its link's token. */
async function invited(account: string, role = "STUDENT", how: { at?: At; classId?: string } = {}): Promise<{ id: string; token: string }> {
  const token = generateToken();
  const row = await owner.invite.create({ data: { schoolId: ids[how.at ?? "one"]!, role, email: mails.get(account)!, tokenHash: hashToken(token), status: "PENDING", expiresAt: new Date(Date.now() + 14 * 86_400_000), classId: how.classId ?? null }, select: { id: true } });
  return { id: row.id, token };
}
/** An invitation as it stands: its status and, where accepted, by which account of this suite. */
async function invitation(id: string): Promise<string> {
  const row = await owner.invite.findUnique({ where: { id }, select: { status: true, acceptedByUserId: true } });
  return row ? `${row.status}${row.acceptedByUserId ? ` by ${names.get(row.acceptedByUserId) ?? "an account not of this suite"}` : ""}` : "gone";
}
/**
 * One acceptance, from a caller address of its own: by a person signed in as `as`, or by a visitor who types `password`.
 * The session that signs the person in is this helper's and is removed again; one the acceptance mints stays.
 * Where `born` is given, it is the date of birth typed on the form.
 */
async function accept(token: string, how: { as?: string; password?: string; born?: string } = {}) {
  __resetCookies();
  const caller = callerOf(callers.length + 1);
  callers.push(caller);
  __setHeaders({ "x-forwarded-for": caller });
  const own = how.as ? await createSession(how.as, { schoolId: null, role: null }) : null;
  try {
    return await acceptInvite({ token, name: `${PREFIX} Invited`, password: how.password, ...(how.born ? { birthdate: how.born } : {}) });
  } finally {
    __resetCookies();
    if (own) await owner.session.deleteMany({ where: { id: own } });
  }
}
/** What an acceptance could write for an account and an invitation, as it stands: compared before and after a refusal. */
async function state(account: string, invitationId: string, at: At = "one") {
  const places = await owner.membership.findMany({ where: { userId: account }, orderBy: { id: "asc" } });
  const mine = places.map((place) => place.id);
  return {
    account: await owner.user.findUnique({ where: { id: account } }),
    places,
    invitation: await owner.invite.findUnique({ where: { id: invitationId } }),
    liveSessions: await owner.session.count({ where: { userId: account, revokedAt: null } }),
    tokens: await owner.authToken.count({ where: { userId: account } }),
    enrolments: await owner.enrollment.count({ where: { studentMembershipId: { in: mine } } }),
    teaching: await owner.classTeacher.count({ where: { teacherMembershipId: { in: mine } } }),
    schoolLog: await owner.auditLog.count({ where: { schoolId: ids[at]! } }),
    ownLog: await owner.auditLog.count({ where: { OR: [{ actorUserId: account }, { targetId: account }, { targetId: invitationId }] } }),
  };
}
const logged = (action: string, targetId: string) => owner.auditLog.count({ where: { action, targetId } });
const placeRow = (id: string) => owner.membership.findUniqueOrThrow({ where: { id }, select: { status: true, leftAt: true, suspendedAt: true, suspendedReason: true } });
const UP_AGAIN = { status: "ACTIVE", leftAt: null, suspendedAt: null, suspendedReason: null };

/** The office's form, or the door that calls it, under the office's own session: a role and the addresses to invite. */
async function send(role: string, to: string[], door = false) {
  const said = (o: { status: string; reasonKey?: string }) => `${o.status}${o.reasonKey ? `: ${o.reasonKey}` : ""}`;
  __resetCookies();
  await createSession(ids.office!, { schoolId: ids.one!, role: "ADMIN" });
  try {
    if (!door) {
      const answer = await createInvites({ role, csv: to.join("\n") });
      return { sent: answer.sent, outcomes: answer.outcomes.map(said) };
    }
    const answer = await invitesPost(new Request("http://localhost/api/v1/admin/people/invites", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ role, csv: to.join("\n") }) }));
    const body = (await answer.json()) as { sent?: number; outcomes?: { status: string; reasonKey?: string }[] };
    return { status: answer.status, sent: body.sent, outcomes: (body.outcomes ?? []).map(said) };
  } finally {
    __resetCookies();
  }
}
/** What the form left for an address at the first school: its waiting invitations and the mails sent to it. */
const sentTo = async (address: string) => ({
  waiting: await owner.invite.count({ where: { schoolId: ids.one!, email: address, status: "PENDING" } }),
  mails: await owner.outboundEmail.count({ where: { to: address } }),
});

type Row = { table: "User" | "Membership" | "SchoolRecord" | "ScheduledDeparture"; id: string };
const row = (table: Row["table"], id: string): Row => ({ table, id });
type Write = (tx: Prisma.TransactionClient) => Promise<unknown>;
/** One row locked in a transaction, and how many rows that was: one, or none where the lock skips a row that is locked. */
const take = async (tx: Prisma.TransactionClient, held: Row, how: "FOR NO KEY UPDATE" | "FOR UPDATE" | "FOR NO KEY UPDATE SKIP LOCKED") =>
  (await tx.$queryRawUnsafe<{ id: string }[]>(`SELECT id FROM "${held.table}" WHERE id = $1 ${how}`, held.id)).length;
/** A transaction of the case's own, as the owner, holding a lock until the case lets it go, doing first what `release` is given; its pid. */
async function hold(lock: Write): Promise<{ pid: number; release: (first?: Write) => Promise<void> }> {
  let release: (first?: Write) => void = () => undefined;
  const released = new Promise<Write | undefined>((resolve) => (release = resolve));
  let held: (pid: number) => void = () => undefined;
  const holding = new Promise<number>((resolve) => (held = resolve));
  const done = owner.$transaction(
    async (tx) => {
      const [me] = await tx.$queryRaw<{ pid: number }[]>`SELECT pg_backend_pid() AS pid`;
      await lock(tx);
      held(Number(me!.pid));
      const first = await released;
      if (first) await first(tx);
    },
    { maxWait: 10_000, timeout: 60_000 },
  );
  // A holder that ends before it holds its lock fails the case at once.
  const pid = await Promise.race([holding, done.then(() => { throw new Error("the holder ended before it held its lock"); })]);
  return { pid, release: async (first?: Write) => (release(first), await done) };
}
/** How many sessions wait behind the holder, directly or behind another waiter, until `want` do, `over()` or ten seconds. */
async function waitBehind(pid: number, want: number, over: () => boolean = () => false): Promise<number> {
  let n = 0;
  for (let i = 0; i < 200; i += 1) {
    const [found] = await owner.$queryRaw<{ n: bigint }[]>`
      WITH RECURSIVE chain(pid) AS (
        SELECT a.pid FROM pg_stat_activity a WHERE ${pid}::int = ANY(pg_blocking_pids(a.pid))
        UNION
        SELECT a.pid FROM pg_stat_activity a JOIN chain c ON c.pid = ANY(pg_blocking_pids(a.pid))
      ) SELECT count(*) AS n FROM chain`;
    n = Number(found?.n ?? 0);
    if (n >= want || over()) return n;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  return n;
}
function watch(p: Promise<unknown>): () => boolean {
  let settled = false;
  p.then(() => (settled = true), () => (settled = true));
  return () => settled;
}
/**
 * An acceptance begun while a transaction of the case's own holds `held`: how many sessions waited behind the holder;
 * which of `others` the holder took for itself before it let go, a row that the waiting acceptance had written being
 * locked and not taken; what the holder wrote last (`first`, and only where the acceptance did wait); and how the
 * acceptance ended once the holder had let go, its answer or the error that ended it.
 */
async function behind<T>(held: Row, begin: () => Promise<T>, how: { others?: Record<string, Row>; first?: Write } = {}): Promise<{ waited: number; free: Record<string, boolean>; ended: T | string }> {
  const lock = await hold((tx) => take(tx, held, held.table === "User" ? "FOR NO KEY UPDATE" : "FOR UPDATE"));
  const free: Record<string, boolean> = {};
  let work: Promise<T | string> = Promise.resolve("not begun");
  let waited = 0;
  try {
    work = begin().catch((error: unknown) => `ended by an error: ${error instanceof Error ? error.message : String(error)}`);
    waited = await waitBehind(lock.pid, 1, watch(work));
  } finally {
    // Whatever happened above, the holder lets go and the acceptance ends before the case leaves, so that none of it writes afterwards.
    await lock
      .release(async (tx) => {
        for (const [name, other] of Object.entries(how.others ?? {})) free[name] = (await take(tx, other, "FOR NO KEY UPDATE SKIP LOCKED")) === 1;
        if (how.first && waited === 1) await how.first(tx);
      })
      .finally(() => work);
  }
  return { waited, free, ended: await work };
}
/** As a joining of one account into another leaves them: the first account's places and leaving records moved to the second, and the first closed. */
const joinedInto = (from: string, into: string): Write => async (tx) => {
  await tx.membership.updateMany({ where: { userId: from }, data: { userId: into } });
  await tx.schoolRecord.updateMany({ where: { studentUserId: from }, data: { studentUserId: into } });
  await tx.user.update({ where: { id: from }, data: { disabledAt: new Date(), mergedIntoUserId: into, mergedAt: new Date() } });
};

/** How a piece of work that threw is told. */
const endedBy = (thrown: unknown) => `ended by an error: ${thrown instanceof Error ? thrown.message : String(thrown)}`;
/**
 * A joining of two of this suite's accounts as its request runs it: bound to the account in use and to no school, the
 * other account proved by its address and password.
 */
function realJoining(into: string, from: string) {
  joiners.push(into);
  typed.add(mails.get(from)!);
  const inUse = { ...office("one"), membershipId: null, schoolId: null, role: null, user: { ...office("one").user, id: into, name: `${PREFIX} ${names.get(into)}` } } as ActiveContext;
  return forTenant({ schoolIds: [], userId: into, joinCode: null, isSuperuser: false }, () => mergeAccounts(inUse, { identifier: mails.get(from)!, password: PASSWORD }));
}
/**
 * Two accounts of one legal name with no date of birth: the account at an invitation's address, which holds no place,
 * and another, a pupil at this suite's second school, with the pupil's place there.
 */
async function twoOfOneName(tag: string): Promise<{ account: string; other: string; place: string }> {
  const name = `${PREFIX} ${tag}`;
  const account = await person(`${tag}Invited`, { name, birthdate: null, isMinor: false });
  const other = await person(`${tag}Pupil`, { name, birthdate: null });
  return { account, other, place: await seat(other, "STUDENT", { at: "two" }) };
}
const bornOn = async (account: string) => (await owner.user.findUniqueOrThrow({ where: { id: account }, select: { birthdate: true } })).birthdate?.toISOString().slice(0, 10) ?? "none";
/**
 * An acceptance begun behind a real joining held at the place it moves: a transaction of the case's own holds the
 * place, the joining takes both accounts' rows and comes to the place, the acceptance is begun and comes to the
 * account's row behind the joining, and the lock is let go. Both have ended before anything is read back.
 */
async function behindAJoining<T>(place: string, join: () => Promise<unknown>, begin: () => Promise<T>): Promise<{ waited: number; joined: unknown; ended: T | string }> {
  const lock = await hold((tx) => take(tx, row("Membership", place), "FOR UPDATE"));
  let joining: Promise<unknown> = Promise.resolve("not begun");
  let work: Promise<T | string> = Promise.resolve("not begun");
  let waited = 0;
  try {
    joining = join().catch(endedBy);
    waited = await waitBehind(lock.pid, 1, watch(joining));
    if (waited === 1) {
      work = begin().catch(endedBy);
      waited = await waitBehind(lock.pid, 2, watch(work));
    }
  } finally {
    // Whatever happened above, the holder lets go, and the joining and the acceptance end before the case leaves.
    await lock.release().finally(() => Promise.allSettled([joining, work]));
  }
  return { waited, joined: await joining, ended: await work };
}
/**
 * An acceptance that has asked its two questions, held there by the stand-in while the whole joining is made, and then
 * let go. Both have ended before anything is read back.
 */
async function afterItsQuestions<T>(account: string, join: () => Promise<unknown>, begin: () => Promise<T>): Promise<{ joined: unknown; ended: T | string }> {
  let reached: () => void = () => undefined;
  let go: () => void = () => undefined;
  const there = new Promise<string>((resolve) => (reached = () => resolve("held")));
  HELD.armed = { userId: account, reached, go: new Promise<void>((resolve) => (go = resolve)) };
  let work: Promise<T | string> = Promise.resolve("not begun");
  let joined: unknown = "not begun";
  try {
    work = begin().catch(endedBy);
    const first = await new Promise<string>((resolve) => {
      there.then(resolve);
      work.then(() => resolve("ended"));
    });
    expect(first, "the acceptance, at its second question").toBe("held");
    joined = await join().catch(endedBy);
  } finally {
    // Whatever happened above, the stand-in is disarmed and the acceptance let go, and it ends before the case leaves.
    HELD.armed = null;
    go();
    await work;
  }
  return { joined, ended: await work };
}

/** Case 2's bystanders, read again by the case after it. */
let bystanders: { samePupilElsewhere: Pupil; anotherPupil: Pupil } | null = null;

beforeAll(async () => {
  if (!ENV.appUser) return;
  process.env.EMAIL_TRANSPORT ??= "devbox";
  hash = await hashPassword(PASSWORD);
  ids.one = await school("one");
  ids.two = await school("two");
  ids.office = await person("Office");
  for (const at of ["one", "two"] as const) ids[`officeSeat-${at}`] = (await owner.membership.create({ data: { userId: ids.office!, schoolId: ids[at]!, role: "ADMIN", status: "ACTIVE" }, select: { id: true } })).id;
  ids.class = (await owner.class.create({ data: { schoolId: ids.one!, name: `${PREFIX} 7A`, gradeLevel: "7", joinCode: `ZIR-${TAIL.slice(-6)}` }, select: { id: true } })).id;
}, 60_000);

afterAll(async () => {
  __resetCookies();
  __setHeaders({});
  if (schools.length > 0 || people.length > 0) {
    const mine = [...addresses];
    // The allowances and the mails of this suite's own callers and addresses, each by its own value.
    if (callers.length > 0) await owner.rateLimit.deleteMany({ where: { bucket: { in: callers.flatMap((caller) => [`invite-accept:${caller}`, `login-addr:${caller}`]) } } });
    if (typed.size > 0) await owner.rateLimit.deleteMany({ where: { bucket: { in: [...typed].map((address) => `login:${address}`) } } });
    if (joiners.length > 0) await owner.rateLimit.deleteMany({ where: { bucket: { in: joiners.map((id) => `merge:${id}`) } } });
    if (mine.length > 0) await owner.outboundEmail.deleteMany({ where: { to: { in: mine } } });
    await owner.auditLog.deleteMany({ where: { OR: [{ schoolId: { in: schools } }, { actorUserId: { in: people } }, { targetId: { in: people } }] } });
    await owner.notification.deleteMany({ where: { userId: { in: people } } });
    await owner.authToken.deleteMany({ where: { userId: { in: people } } });
    await owner.session.deleteMany({ where: { userId: { in: people } } });
    await owner.guardianship.deleteMany({ where: { studentSchoolId: { in: schools } } });
    // The schools' own rows go with them: invitations, the class and its enrolments, places, leaving records and scheduled leavings.
    await owner.school.deleteMany({ where: { id: { in: schools } } });
    await owner.user.updateMany({ where: { id: { in: people } }, data: { mergedIntoUserId: null } });
    await owner.user.deleteMany({ where: { id: { in: people } } });
    if (mine.length > 0) await owner.user.deleteMany({ where: { email: { in: mine } } });
  }
  await owner.$disconnect();
});

describe.skipIf(!ENV.appUser)("an invitation's acceptance and the school's roll, as the application role", () => {
  it("arrange: the app's own client is the app role, which neither owns the tables nor bypasses row security", async () => {
    const [who] = await db.$queryRaw<{ name: string; bypass: boolean; superuser: boolean }[]>`SELECT current_user::text AS name, r.rolbypassrls AS bypass, r.rolsuper AS superuser FROM pg_roles r WHERE r.rolname = current_user`;
    expect(who).toEqual({ name: ENV.appUser, bypass: false, superuser: false });
  });

  it("an invitation that brings back a pupil who left closes the former-pupil place and the leaving record, removes a scheduled leaving, and gives the pupil a new code", async () => {
    const pupil = await leaver("Returning");
    bystanders = { samePupilElsewhere: await leaver("ReturningElsewhere", { at: "two", account: pupil.account }), anotherPupil: await leaver("AnotherLeaver") };
    const { id, token } = await invited(pupil.account);
    expect(await stands(pupil), "the pupil before the acceptance").toEqual(LEFT);
    expect(await accept(token, { as: pupil.account }), "the acceptance's answer").toMatchObject({ ok: true });
    expect(await stands(pupil), "the pupil after the acceptance").toEqual(BACK);
    expect(await invitation(id), "the invitation").toBe("ACCEPTED by Returning");
    expect(await logged("invite.accept", id), "invite.accept rows").toBe(1);
  }, 30_000);

  it("it closes nothing of another pupil who left the same school, and nothing of the same person's at this suite's second school (a guard)", async () => {
    expect(bystanders, "the case before made its bystanders").not.toBeNull();
    expect(await stands(bystanders!.anotherPupil), "another pupil who left the same school").toEqual(LEFT);
    expect(await stands(bystanders!.samePupilElsewhere), "the same person's rows at the second school").toEqual(LEFT);
  });

  it("a member of staff who left is taken up again as before: a former-pupil place of theirs stays open, and a leaving scheduled on the staff place stays (a guard)", async () => {
    // A former pupil of the school who then worked there and left: the scheduled leaving behind the left staff place is a row of this case's own making.
    const account = await person("StaffBack");
    const staff = await seat(account, "TEACHER", { left: true });
    const alumnus = (await owner.membership.create({ data: { userId: account, schoolId: ids.one!, role: "ALUMNUS", status: "ACTIVE" }, select: { id: true } })).id;
    const departure = await scheduled(staff);
    const { id, token } = await invited(account, "TEACHER");
    expect(await accept(token, { as: account }), "the acceptance's answer").toMatchObject({ ok: true });
    expect(await placeRow(staff), "the staff place").toEqual(UP_AGAIN);
    expect((await owner.membership.findUniqueOrThrow({ where: { id: alumnus }, select: { leftAt: true } })).leftAt, "the former-pupil place's closing day").toBeNull();
    expect(await owner.scheduledDeparture.count({ where: { id: departure } }), "the leaving scheduled on the staff place").toBe(1);
    expect(await invitation(id), "the invitation").toBe("ACCEPTED by StaffBack");
  }, 30_000);

  it("a pupil whose access here is paused cannot accept an invitation until the office restores it: refused before anything is written, the invitation pending, and accepted by the same link once restored", async () => {
    const account = await person("Paused");
    const place = await seat(account, "STUDENT", { paused: true });
    const { id, token } = await invited(account, "STUDENT", { classId: ids.class });
    const before = await state(account, id);
    expect(await accept(token, { as: account }), "the first answer").toEqual({ ok: false, errors: { _form: PAUSED_AT("one") } });
    expect(await state(account, id), "the account, its places, the invitation, its sessions and the logs, after the refusal").toEqual(before);
    expect(await restore(place), "the office's restoring").toEqual({ ok: true });
    expect(await logged("membership.reinstate", place), "membership.reinstate rows, the office's own").toBe(1);
    expect(await accept(token, { as: account }), "the second answer, by the same link").toMatchObject({ ok: true });
    expect(await placeRow(place), "the place").toEqual(UP_AGAIN);
    expect(await owner.enrollment.count({ where: { classId: ids.class!, studentMembershipId: place, status: "ACTIVE" } }), "the pupil's enrolment in the invitation's class").toBe(1);
    expect(await invitation(id), "the invitation").toBe("ACCEPTED by Paused");
  }, 30_000);

  it("so is a member of staff whose access here is paused", async () => {
    const account = await person("StaffPaused");
    const place = await seat(account, "TEACHER", { paused: true });
    const { id, token } = await invited(account, "TEACHER");
    const before = await state(account, id);
    expect(await accept(token, { as: account }), "the first answer").toEqual({ ok: false, errors: { _form: PAUSED_AT("one") } });
    expect(await state(account, id), "the account, its places, the invitation, its sessions and the logs, after the refusal").toEqual(before);
    expect(await restore(place), "the office's restoring").toEqual({ ok: true });
    expect(await accept(token, { as: account }), "the second answer, by the same link").toMatchObject({ ok: true });
    expect(await placeRow(place), "the place").toEqual(UP_AGAIN);
    expect(await invitation(id), "the invitation").toBe("ACCEPTED by StaffPaused");
  }, 30_000);

  it("a pupil who was paused and has left is taken back, with the three closings and no pause left on the place", async () => {
    const pupil = await leaver("PausedLeft", { paused: true });
    const { id, token } = await invited(pupil.account);
    expect(await stands(pupil), "the pupil before the acceptance").toEqual({ ...LEFT, place: "SUSPENDED, left", pause: "a pause's fields" });
    expect(await accept(token, { as: pupil.account }), "the acceptance's answer").toMatchObject({ ok: true });
    expect(await stands(pupil), "the pupil after the acceptance").toEqual(BACK);
    expect(await invitation(id), "the invitation").toBe("ACCEPTED by PausedLeft");
    expect({ accepted: await logged("invite.accept", id), reinstated: await logged("membership.reinstate", pupil.place) }, "the rows in the school's log").toEqual({ accepted: 1, reinstated: 0 });
  }, 30_000);

  it("a member of staff who was paused and has left is taken back, with no pause left on the place", async () => {
    const account = await person("StaffPausedLeft");
    const place = await seat(account, "TEACHER", { left: true, paused: true });
    const { id, token } = await invited(account, "TEACHER");
    expect(await accept(token, { as: account }), "the acceptance's answer").toMatchObject({ ok: true });
    expect(await placeRow(place), "the staff place").toEqual(UP_AGAIN);
    expect(await invitation(id), "the invitation").toBe("ACCEPTED by StaffPausedLeft");
  }, 30_000);

  it("a person whose access here is paused in one role cannot accept an invitation in another role", async () => {
    const account = await person("PausedTeacher");
    await seat(account, "TEACHER", { paused: true });
    const { id, token } = await invited(account, "LIBRARIAN");
    const before = await state(account, id);
    expect(await accept(token, { as: account }), "the answer").toEqual({ ok: false, errors: { _form: PAUSED_AT("one") } });
    expect(await state(account, id), "the account, its places, the invitation, its sessions and the logs, after the refusal").toEqual(before);
  }, 30_000);

  it("access paused at this suite's second school refuses no invitation at the first (a guard)", async () => {
    const account = await person("PausedElsewhere");
    const elsewhere = await seat(account, "TEACHER", { at: "two", paused: true });
    const { id, token } = await invited(account, "TEACHER");
    expect(await accept(token, { as: account }), "the answer").toMatchObject({ ok: true });
    expect(await invitation(id), "the invitation").toBe("ACCEPTED by PausedElsewhere");
    expect((await placeRow(elsewhere)).status, "the place at the second school").toBe("SUSPENDED");
  }, 30_000);

  it("an account that never proved its address and is paused here is refused, with nothing written", async () => {
    const account = await person("Unproved", { emailVerifiedAt: null, passwordHash: await hashPassword(`${PASSWORD}-another`), totpSecretEnc: "zz-invitation-roll", totpEnabledAt: daysBack(5) });
    await owner.session.create({ data: { userId: account, tokenHash: `zz-invitation-roll-${STAMP}-unproved`, expiresAt: new Date(Date.now() + 86_400_000) } });
    await seat(account, "STUDENT", { paused: true });
    const { id, token } = await invited(account);
    const before = await state(account, id);
    expect(await accept(token, { password: PASSWORD }), "the answer").toEqual({ ok: false, errors: { _form: PAUSED_AT("one") } });
    expect(await state(account, id), "the account, its places, the invitation, its sessions and the logs, after the refusal").toEqual(before);
  }, 30_000);

  it("a paused holder who types a wrong password is told that the password does not match, not that access is paused, and nothing of the place or the invitation is written (a guard)", async () => {
    const account = await person("PausedWrongPassword");
    await seat(account, "STUDENT", { paused: true });
    const { id, token } = await invited(account);
    typed.add(mails.get(account)!);
    const before = await state(account, id);
    expect(await accept(token, { password: `${PASSWORD}-not-it` }), "the answer").toEqual({ ok: false, errors: { _form: WRONG_PASSWORD, password: WRONG_PASSWORD } });
    const after = await state(account, id);
    expect({ places: after.places, invitation: after.invitation, schoolLog: after.schoolLog, liveSessions: after.liveSessions }, "the places, the invitation, the school's log and the sessions").toEqual({ places: before.places, invitation: before.invitation, schoolLog: before.schoolLog, liveSessions: before.liveSessions });
  }, 30_000);

  it("a pupil on the roll with a leaving scheduled accepts an invitation that names a class: enrolled as before, the scheduled leaving kept; and a waiting place becomes active as before (a guard)", async () => {
    const account = await person("OnRoll");
    const place = await seat(account, "STUDENT");
    const code = codeOf(seq);
    const departure = await scheduled(place);
    const { id, token } = await invited(account, "STUDENT", { classId: ids.class });
    expect(await accept(token, { as: account }), "the answer").toMatchObject({ ok: true });
    expect(await placeRow(place), "the place").toEqual(UP_AGAIN);
    expect((await owner.membership.findUniqueOrThrow({ where: { id: place }, select: { studentCode: true } })).studentCode, "the pupil's code").toBe(code);
    expect(await owner.enrollment.count({ where: { classId: ids.class!, studentMembershipId: place, status: "ACTIVE" } }), "the pupil's enrolment in the invitation's class").toBe(1);
    expect(await owner.scheduledDeparture.count({ where: { id: departure } }), "the leaving scheduled for the place").toBe(1);
    expect(await invitation(id), "the invitation").toBe("ACCEPTED by OnRoll");
    const waiting = await person("Waiting");
    const waitingPlace = await seat(waiting, "STUDENT", { waiting: true });
    const second = await invited(waiting);
    expect(await accept(second.token, { as: waiting }), "the answer for a waiting place").toMatchObject({ ok: true });
    expect(await placeRow(waitingPlace), "the waiting place").toEqual(UP_AGAIN);
  }, 30_000);

  it("the place is written only as it was read: paused by the office meanwhile, nothing is written and the person is asked to try again; tried again, the pause refuses", async () => {
    const account = await person("PausedMeanwhile");
    const place = await seat(account, "STUDENT");
    const { id, token } = await invited(account);
    // The acceptance reads the place as active, and its write of the place then waits on the row, which the holder pauses before it lets go.
    const paused = { status: "SUSPENDED", suspendedAt: new Date(), suspendedReason: PAUSE_REASON };
    const seen = await behind(row("Membership", place), () => accept(token, { as: account }), { first: (tx) => tx.membership.update({ where: { id: place }, data: paused }) });
    expect(seen.waited, "sessions waiting behind the holder of the place").toBe(1);
    expect(seen.ended, "the first answer").toEqual({ ok: false, errors: { _form: TRY_AGAIN } });
    expect(await placeRow(place), "the place, as the pause left it").toEqual({ status: "SUSPENDED", leftAt: null, suspendedAt: paused.suspendedAt, suspendedReason: PAUSE_REASON });
    expect(await invitation(id), "the invitation").toBe("PENDING");
    expect(await accept(token, { as: account }), "the second answer").toEqual({ ok: false, errors: { _form: PAUSED_AT("one") } });
  }, 30_000);

  it("and a leaving recorded meanwhile is not written over: nothing is written and the person is asked to try again; tried again, the pupil is taken back, the former-pupil place and the leaving record closed", async () => {
    const account = await person("LeftMeanwhile");
    const place = await seat(account, "STUDENT");
    const code = codeOf(seq);
    const { id, token } = await invited(account);
    const made: { alumnus?: string; record?: string } = {};
    const serial = `TC/${TAIL}/meanwhile`;
    // As a recorded leaving writes them, before the holder lets go: the leaving record, the place's last day and the former-pupil place.
    const leaves: Write = async (tx) => {
      made.record = (await tx.schoolRecord.create({ data: { schoolId: ids.one!, studentUserId: account, studentMembershipId: place, schoolName: schoolName("one"), joinedAt: daysBack(300), leftAt: new Date(), reason: "LEFT", serial }, select: { id: true } })).id;
      await tx.membership.update({ where: { id: place }, data: { leftAt: new Date() } });
      made.alumnus = (await tx.membership.create({ data: { userId: account, schoolId: ids.one!, role: "ALUMNUS", status: "ACTIVE" }, select: { id: true } })).id;
    };
    const seen = await behind(row("Membership", place), () => accept(token, { as: account }), { first: leaves });
    expect(seen.waited, "sessions waiting behind the holder of the place").toBe(1);
    expect(seen.ended, "the first answer").toEqual({ ok: false, errors: { _form: TRY_AGAIN } });
    expect(await invitation(id), "the invitation after the first answer").toBe("PENDING");
    expect(made.alumnus && made.record, "the leaving's rows were made").toBeTruthy();
    const pupil: Pupil = { account, place, alumnus: made.alumnus!, record: made.record!, departure: "none", code, serial };
    expect(await stands(pupil), "the pupil after the first answer, as the leaving left them").toEqual({ ...LEFT, departure: "removed" });
    expect(await accept(token, { as: account }), "the second answer").toMatchObject({ ok: true });
    expect(await stands(pupil), "the pupil after the second answer").toEqual(BACK);
  }, 30_000);

  it("while another holds the account's row, the acceptance waits on it, having written none of the pupil's rows", async () => {
    const pupil = await leaver("WaitsOnAccount");
    const { token } = await invited(pupil.account);
    const others = { place: row("Membership", pupil.place), alumnus: row("Membership", pupil.alumnus), record: row("SchoolRecord", pupil.record), departure: row("ScheduledDeparture", pupil.departure) };
    const seen = await behind(row("User", pupil.account), () => accept(token, { as: pupil.account }), { others });
    expect(seen.waited, "sessions waiting behind the holder of the account's row").toBe(1);
    expect(seen.free, "the pupil's rows nobody held while the acceptance waited").toEqual({ place: true, alumnus: true, record: true, departure: true });
    expect(seen.ended, "the acceptance's answer").toMatchObject({ ok: true });
    expect(await stands(pupil), "the pupil").toEqual(BACK);
  }, 30_000);

  it("while another holds the place, the acceptance waits on it, having written neither the former-pupil place nor the leaving record, nor removed the scheduled leaving", async () => {
    const pupil = await leaver("WaitsOnPlace");
    const { token } = await invited(pupil.account);
    const others = { alumnus: row("Membership", pupil.alumnus), record: row("SchoolRecord", pupil.record), departure: row("ScheduledDeparture", pupil.departure) };
    const seen = await behind(row("Membership", pupil.place), () => accept(token, { as: pupil.account }), { others });
    expect(seen.waited, "sessions waiting behind the holder of the place").toBe(1);
    expect(seen.free, "the rows nobody held while the acceptance waited").toEqual({ alumnus: true, record: true, departure: true });
    expect(seen.ended, "the acceptance's answer").toMatchObject({ ok: true });
    expect(await stands(pupil), "the pupil").toEqual(BACK);
  }, 30_000);

  it("while another holds the former-pupil place, the acceptance waits on it, having not written the leaving record nor removed the scheduled leaving", async () => {
    const pupil = await leaver("WaitsOnAlumnus");
    const { token } = await invited(pupil.account);
    const others = { record: row("SchoolRecord", pupil.record), departure: row("ScheduledDeparture", pupil.departure) };
    const seen = await behind(row("Membership", pupil.alumnus), () => accept(token, { as: pupil.account }), { others });
    expect(seen.waited, "sessions waiting behind the holder of the former-pupil place").toBe(1);
    expect(seen.free, "the rows nobody held while the acceptance waited").toEqual({ record: true, departure: true });
    expect(seen.ended, "the acceptance's answer").toMatchObject({ ok: true });
    expect(await stands(pupil), "the pupil").toEqual(BACK);
  }, 30_000);

  it("the place is read under the account's lock: a left place that came to the account while the acceptance waited is the place taken back", async () => {
    const came = await leaver("CameOver");
    const receiver = await person("Receives");
    const { id, token } = await invited(receiver);
    const seen = await behind(row("User", receiver), () => accept(token, { as: receiver }), { first: joinedInto(came.account, receiver) });
    expect(seen.waited, "sessions waiting behind the holder of the account's row").toBe(1);
    expect(seen.ended, "the acceptance's answer").toMatchObject({ ok: true });
    expect(await stands(came), "the pupil's rows that came over").toEqual(BACK);
    const places = await owner.membership.findMany({ where: { userId: receiver, schoolId: ids.one!, role: "STUDENT" }, select: { id: true } });
    expect(places.map((place) => (place.id === came.place ? "the place that came over" : "another place")), "the account's pupil places at the school").toEqual(["the place that came over"]);
    expect(await invitation(id), "the invitation").toBe("ACCEPTED by Receives");
  }, 30_000);

  it("an account joined into another while the acceptance waited is given no place: the invitation is answered as no longer valid and stays pending, and nothing is written", async () => {
    const pupil = await leaver("JoinedAway");
    const kept = await person("KeptAccount");
    const { id, token } = await invited(pupil.account);
    const seen = await behind(row("User", pupil.account), () => accept(token, { as: pupil.account }), { first: joinedInto(pupil.account, kept) });
    expect(seen.waited, "sessions waiting behind the holder of the account's row").toBe(1);
    expect(seen.ended, "the acceptance's answer").toEqual({ ok: false, errors: { _form: NO_LONGER_VALID } });
    expect(await invitation(id), "the invitation").toBe("PENDING");
    expect(await stands(pupil), "the pupil's rows, now the kept account's").toEqual(LEFT);
    expect(await owner.membership.count({ where: { userId: pupil.account } }), "places on the account joined away").toBe(0);
    expect(await logged("invite.accept", id), "invite.accept rows").toBe(0);
  }, 30_000);

  it("an account that has been closed is given no place either", async () => {
    const account = await person("Closed", { passwordHash: null, disabledAt: daysBack(2) });
    const { id, token } = await invited(account, "TEACHER");
    const before = await state(account, id);
    expect(await accept(token, { password: PASSWORD }), "the answer").toEqual({ ok: false, errors: { _form: NO_LONGER_VALID } });
    expect(await state(account, id), "the account, its places, the invitation, its sessions and the logs, after the refusal").toEqual(before);
  }, 30_000);

  it("where the account is gone by the time its row is held, nothing is written and the person is asked to try again", async () => {
    const account = await person("Gone");
    const address = mails.get(account)!;
    const { id, token } = await invited(account, "TEACHER");
    const seen = await behind(row("User", account), () => accept(token, { as: account }), { first: (tx) => tx.user.delete({ where: { id: account } }) });
    expect(seen.waited, "sessions waiting behind the holder of the account's row").toBe(1);
    expect(seen.ended, "the acceptance's answer").toEqual({ ok: false, errors: { _form: TRY_AGAIN } });
    expect(await invitation(id), "the invitation").toBe("PENDING");
    expect({ accounts: await owner.user.count({ where: { email: address } }), places: await owner.membership.count({ where: { schoolId: ids.one!, user: { email: address } } }) }, "what holds the address").toEqual({ accounts: 0, places: 0 });
  }, 30_000);

  it("an invitation revoked while the acceptance waited is not accepted: nothing is written and it stays revoked", async () => {
    const account = await person("RevokedMeanwhile");
    const { id, token } = await invited(account, "TEACHER");
    const before = await state(account, id);
    // As the office's revoke writes it, before the holder of the account's row lets go.
    const revoke: Write = (tx) => tx.invite.updateMany({ where: { id, schoolId: ids.one!, status: "PENDING" }, data: { status: "REVOKED" } });
    const seen = await behind(row("User", account), () => accept(token, { as: account }), { first: revoke });
    expect(seen.waited, "sessions waiting behind the holder of the account's row").toBe(1);
    expect(seen.ended, "the acceptance's answer").toEqual({ ok: false, errors: { _form: ALREADY_USED } });
    expect(await invitation(id), "the invitation").toBe("REVOKED");
    const after = await state(account, id);
    expect({ ...after, invitation: null }, "the account, its places, its sessions and the logs").toEqual({ ...before, invitation: null });
  }, 30_000);

  it("the invitation form skips a pupil whose access is paused, and sends nothing", async () => {
    const account = await person("FormPaused");
    await seat(account, "STUDENT", { paused: true });
    const address = mails.get(account)!;
    expect(await send("STUDENT", [address]), "the form's answer").toEqual({ sent: 0, outcomes: [SKIPPED] });
    expect(await sentTo(address), "what the form left for the address").toEqual({ waiting: 0, mails: 0 });
  }, 30_000);

  it("the invitation form sends to a pupil who has left", async () => {
    const pupil = await leaver("FormLeft");
    const address = mails.get(pupil.account)!;
    expect(await send("STUDENT", [address]), "the form's answer").toEqual({ sent: 1, outcomes: ["sent"] });
    expect(await sentTo(address), "what the form left for the address").toEqual({ waiting: 1, mails: 1 });
  }, 30_000);

  it("it skips an active and a waiting pupil as before, and sends to one who was paused and has left (a guard)", async () => {
    const active = await person("FormActive");
    await seat(active, "STUDENT");
    const waiting = await person("FormWaiting");
    await seat(waiting, "STUDENT", { waiting: true });
    const pausedLeft = await leaver("FormPausedLeft", { paused: true });
    const to = [mails.get(active)!, mails.get(waiting)!, mails.get(pausedLeft.account)!];
    expect(await send("STUDENT", to), "the form's answer").toEqual({ sent: 1, outcomes: [SKIPPED, SKIPPED, "sent"] });
    expect(await Promise.all(to.map(sentTo)), "what the form left for the three addresses").toEqual([{ waiting: 0, mails: 0 }, { waiting: 0, mails: 0 }, { waiting: 1, mails: 1 }]);
  }, 30_000);

  it("it sends a pupil's invitation to a person whose place here is of another role, as before (a guard)", async () => {
    const account = await person("FormOtherRole");
    await seat(account, "TEACHER");
    const address = mails.get(account)!;
    expect(await send("STUDENT", [address]), "the form's answer").toEqual({ sent: 1, outcomes: ["sent"] });
    expect(await sentTo(address), "what the form left for the address").toEqual({ waiting: 1, mails: 1 });
  }, 30_000);

  it("at the door POST /api/v1/admin/people/invites a paused pupil's row comes back skipped with its reason", async () => {
    const account = await person("DoorPaused");
    await seat(account, "STUDENT", { paused: true });
    const address = mails.get(account)!;
    expect(await send("STUDENT", [address], true), "the door's answer").toEqual({ status: 200, sent: 0, outcomes: [SKIPPED] });
    expect(await sentTo(address), "what the door left for the address").toEqual({ waiting: 0, mails: 0 });
  }, 30_000);

  /** What a typed date's acceptance left, once it and the joining have ended: judged alike for both ways they meet. */
  async function triedAgain(account: string, tag: string, id: string, token: string, seen: { joined: unknown; ended: unknown }) {
    expect(seen.joined, "the joining").toMatchObject({ ok: true });
    expect(await bornOn(account), DATE_AT_ADDRESS).toBe("none");
    expect(seen.ended, "the first answer").toEqual({ ok: false, errors: { _form: TRY_AGAIN } });
    const left = { places: await owner.membership.count({ where: { userId: account, schoolId: ids.one! } }), invitation: await invitation(id), accepted: await logged("invite.accept", id) };
    expect(left, "the account's places at the inviting school, the invitation, and invite.accept rows").toEqual({ places: 0, invitation: "PENDING", accepted: 0 });
    // Made again, the two questions are asked of the account as it then stands.
    expect(await accept(token, { as: account, born: TYPED_DATE }), "made again, the answer").toMatchObject({ ok: true });
    expect(await bornOn(account), `made again, ${DATE_AT_ADDRESS}`).toBe("none");
    expect(await invitation(id), "made again, the invitation").toBe(`ACCEPTED by ${tag}Invited`);
    expect(await owner.notification.count({ where: { userId: account, titleKey: "notifTitle.birthdateNotKept" } }), "made again, notices of a typed date of birth not kept").toBe(1);
  }

  it("a date of birth typed on an invitation whose acceptance waits while another account is joined into the account at its address is to be tried again: no date is written, no place is given and the invitation stays pending; made again, it is accepted, the typed date is not kept, and the person is told so", async () => {
    const { account, other, place } = await twoOfOneName("Behind");
    const { id, token } = await invited(account, "TEACHER");
    const seen = await behindAJoining(place, () => realJoining(account, other), () => accept(token, { as: account, born: TYPED_DATE }));
    expect(seen.waited, "sessions behind the holder of the place: the joining, and the acceptance behind it").toBe(2);
    await triedAgain(account, "Behind", id, token, seen);
  }, 30_000);

  it("a date of birth typed on an invitation whose acceptance had asked its two questions when another account was joined into the account at its address is to be tried again: no date is written, no place is given and the invitation stays pending; made again, it is accepted, the typed date is not kept, and the person is told so", async () => {
    const { account, other } = await twoOfOneName("Asked");
    const { id, token } = await invited(account, "TEACHER");
    const seen = await afterItsQuestions(account, () => realJoining(account, other), () => accept(token, { as: account, born: TYPED_DATE }));
    await triedAgain(account, "Asked", id, token, seen);
  }, 30_000);
});
