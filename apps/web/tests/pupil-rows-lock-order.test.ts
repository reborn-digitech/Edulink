/**
 * A PUPIL'S ROWS ARE TAKEN IN ONE ORDER: THE ACCOUNT'S ROW, THEN THE PLACE, THEN THE LEAVING RECORD (src/lib/school-record.ts
 * undoDeparture, src/lib/admissions.ts admit). Undoing a pupil's leaving, and an admission that takes back a pupil who once
 * left the school, lock the pupil's account's row before they write any of the pupil's rows, and write the pupil's place and
 * the alumnus place before the leaving record: the order in which a joining of two accounts takes them
 * (src/lib/account-merge.ts), so that none of them waits on another in a circle. Under the account's lock each reads the
 * pupil's rows again as they stand. The undo writes nothing where the place is no longer that account's. An admission takes
 * that lock wherever its PEN named an account, writes nothing where the account has since been joined into another or
 * closed, and reads the pupil's place at the school only then: a left place is taken up again, and a place on the school's
 * roll is answered as already on the roll, nothing written. A work refused because the account changed is to be tried again.
 * The restoring of a removed school (src/lib/superuser.ts restoreSchool) locks the account's row of every person whose
 * place it reopens, whatever the place's role, in the order of their ids, before it writes a leaving record or a place;
 * each of its cases removes and restores a ZZ school of its own, through an operator's account of its own, and the second
 * holds the account's row of a person with two posts and no pupil's place and takes those posts as a pupil's other rows.
 *
 * As the database's owner (tests/setup.ts). Each wait is held by a real lock: a transaction of the case's own holds one of the
 * pupil's rows until the case lets it go, the account's row by the lock a joining takes on it and a place by the lock a
 * joining's move takes on it, and the work under the case waits behind it. Before the holder lets go, and so while the work
 * still waits, it takes for itself each of the pupil's other rows the case names, skipping a row that is locked (FOR NO KEY
 * UPDATE SKIP LOCKED): a row the waiting work has written already is locked by it and is not taken, and the case reads which
 * rows were taken. Each wait is short beside the product transactions' own time limit, Prisma's default of five seconds, on
 * an ordinary run; a run slow enough to pass that limit fails the case, and no case passes by timing. A ZZ school marked as a
 * test fixture and checked by the operator, with a year and an admission cycle of its own, and ZZ-named @test.invalid
 * accounts of this suite's own, removed afterwards.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient, type Prisma } from "@prisma/client";
import { admit } from "@/lib/admissions";
import { addDaysToKey, todayKey } from "@/lib/dates";
import { undoDeparture } from "@/lib/school-record";
import { removeSchool, restoreSchool } from "@/lib/superuser";
import type { ActiveContext } from "@/lib/session";

const db = new PrismaClient();
const STAMP = Date.now();
const TAIL = String(STAMP).slice(-9);
const PREFIX = `ZZ Row Order ${STAMP.toString(36)}`;
const MAIL = (who: string) => `zz-row-order-${who}-${STAMP}@test.invalid`;
const TZ = "Asia/Kolkata";
const TODAY = todayKey(TZ);
const BORN = "2012-02-12";
const day = (key: string) => new Date(`${key}T00:00:00.000Z`);
/** An eleven-digit number of this run's own, in the form of a PEN. */
const PEN = (n: number) => `${TAIL}${String(n).padStart(2, "0")}`;
const ids: Record<string, string> = {};
const people: string[] = [];

const office = (): ActiveContext =>
  ({
    sessionId: "test-session", membershipId: ids.officeSeat!, schoolId: ids.school!, role: "ADMIN",
    user: { id: ids.office!, name: `${PREFIX} Office`, preferredName: null, email: null, avatarKey: null, isMinor: false, isSuperuser: false, isAppAdmin: false,
      prefs: { theme: "system", contrast: "normal", font: "default", motion: "full", locale: "en", channels: { push: false, email: false }, quietHours: null } },
  }) as ActiveContext;

type Row = { table: "User" | "Membership" | "SchoolRecord"; id: string };
type Pupil = { account: Row; place: Row; alumnus: Row; record: Row };

/** A pupil who left the school: an account with a PEN and a date of birth, the place left, the alumnus place open and the leaving record live. */
async function leaver(tag: string, n: number): Promise<Pupil> {
  const userId = (await db.user.create({ data: { name: `${PREFIX} ${tag}`, email: MAIL(tag.toLowerCase()), prefs: "{}", isTestFixture: true, birthdate: day(BORN), isMinor: true, penNumber: PEN(n) }, select: { id: true } })).id;
  people.push(userId);
  const joinedAt = day(addDaysToKey(TODAY, -300));
  const leftAt = day(addDaysToKey(TODAY, -30));
  const place = (await db.membership.create({ data: { userId, schoolId: ids.school!, role: "STUDENT", status: "ACTIVE", studentCode: `STU-ZRO${n}${TAIL.slice(-5)}`, joinedAt, leftAt }, select: { id: true } })).id;
  const alumnus = (await db.membership.create({ data: { userId, schoolId: ids.school!, role: "ALUMNUS", status: "ACTIVE" }, select: { id: true } })).id;
  const record = (await db.schoolRecord.create({ data: { schoolId: ids.school!, studentUserId: userId, studentMembershipId: place, schoolName: `${PREFIX} School`, joinedAt, leftAt, reason: "LEFT" }, select: { id: true } })).id;
  return { account: { table: "User", id: userId }, place: { table: "Membership", id: place }, alumnus: { table: "Membership", id: alumnus }, record: { table: "SchoolRecord", id: record } };
}
/** An ACCEPTED application for that pupil, by their PEN and date of birth, as the office's admit step finds one. */
const accepted = async (tag: string, n: number) =>
  (await db.application.create({ data: { schoolId: ids.school!, cycleId: ids.cycle!, number: n, serial: `ZRO-${TAIL}-${n}`, applicantUserId: null, applicantName: `${PREFIX} Family`, childName: `${PREFIX} ${tag}`, childBirthdate: day(BORN), gradeApplied: "7", penNumber: PEN(n), status: "ACCEPTED", relation: "PARENT" }, select: { id: true } })).id;

/** The pupil's rows as they stand: whether the place is on the roll, whether the alumnus place is closed, and how the leaving record was closed ("live" while it is not). */
async function stands(pupil: Pupil) {
  const place = await db.membership.findUniqueOrThrow({ where: { id: pupil.place.id }, select: { status: true, leftAt: true } });
  const alumnus = await db.membership.findUniqueOrThrow({ where: { id: pupil.alumnus.id }, select: { leftAt: true } });
  const record = await db.schoolRecord.findUniqueOrThrow({ where: { id: pupil.record.id }, select: { studentMembershipId: true, formerMembershipId: true, supersededReason: true } });
  return { onRoll: place.status === "ACTIVE" && place.leftAt === null, alumnusClosed: alumnus.leftAt !== null, record: record.studentMembershipId === null && record.formerMembershipId === pupil.place.id ? record.supersededReason : "live" };
}

type Write = (tx: Prisma.TransactionClient) => Promise<unknown>;
/** One row locked in a transaction, and how many rows that was: one, or none where the lock skips a row that is locked. */
const take = async (tx: Prisma.TransactionClient, row: Row, how: "FOR NO KEY UPDATE" | "FOR UPDATE" | "FOR NO KEY UPDATE SKIP LOCKED") =>
  (await tx.$queryRawUnsafe<{ id: string }[]>(`SELECT id FROM "${row.table}" WHERE id = $1 ${how}`, row.id)).length;
/** A transaction of the case's own holding a lock until the case lets it go, doing first what `release` is given; its pid. */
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
  // A holder that ends before it holds its lock fails the case at once.
  const pid = await Promise.race([holding, done.then(() => { throw new Error("the holder ended before it held its lock"); })]);
  return { pid, release: async (first?: Write) => (release(first), await done) };
}
/** How many sessions wait behind the holder, directly or behind another waiter, until `want` do, `over()` or ten seconds. */
async function waitBehind(pid: number, want: number, over: () => boolean = () => false): Promise<number> {
  let n = 0;
  for (let i = 0; i < 200; i += 1) {
    const [found] = await db.$queryRaw<{ n: bigint }[]>`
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
 * `begin`'s work, begun while a transaction of the case's own holds `held`: how many sessions waited behind the holder; which
 * of `others` the holder took for itself before it let go, a row that the waiting work had written being locked and not
 * taken; and how the work ended once the holder had let go, its answer or the error that ended it.
 */
async function whileHeld<T>(held: Row, others: Record<string, Row>, begin: () => Promise<T>): Promise<{ waited: number; free: Record<string, boolean>; ended: T | string }> {
  const lock = await hold((tx) => take(tx, held, held.table === "User" ? "FOR NO KEY UPDATE" : "FOR UPDATE"));
  const free: Record<string, boolean> = {};
  let work: Promise<T | string> = Promise.resolve("not begun");
  let waited = 0;
  try {
    work = begin().catch((error: unknown) => `ended by an error: ${error instanceof Error ? error.message : String(error)}`);
    waited = await waitBehind(lock.pid, 1, watch(work));
  } finally {
    // Whatever happened above, the holder lets go and the work ends before the case leaves, so that none of it writes afterwards.
    await lock
      .release(async (tx) => {
        for (const [name, row] of Object.entries(others)) free[name] = (await take(tx, row, "FOR NO KEY UPDATE SKIP LOCKED")) === 1;
      })
      .finally(() => work);
  }
  return { waited, free, ended: await work };
}

beforeAll(async () => {
  ids.school = (await db.school.create({ data: { isTestFixture: true, name: `${PREFIX} School`, slug: `zz-row-order-${STAMP}`, code: `ZRO${TAIL}`, contactEmail: MAIL("school"), timezone: TZ, verifiedAt: new Date() }, select: { id: true } })).id;
  ids.office = (await db.user.create({ data: { name: `${PREFIX} Office`, email: MAIL("office"), prefs: "{}", isTestFixture: true }, select: { id: true } })).id;
  people.push(ids.office);
  ids.officeSeat = (await db.membership.create({ data: { userId: ids.office, schoolId: ids.school, role: "ADMIN", status: "ACTIVE" }, select: { id: true } })).id;
  ids.class = (await db.class.create({ data: { schoolId: ids.school, name: `${PREFIX} 7A`, gradeLevel: "7", joinCode: `ZRO-${TAIL.slice(-6)}` }, select: { id: true } })).id;
  // A year that began 120 days ago, so that an admission dated today falls in it, and a cycle with seats in the class's grade.
  ids.year = (await db.academicYear.create({ data: { schoolId: ids.school, name: `${PREFIX} year`, startDate: day(addDaysToKey(TODAY, -120)), endDate: day(addDaysToKey(TODAY, 210)), isCurrent: true }, select: { id: true } })).id;
  ids.cycle = (await db.admissionCycle.create({ data: { schoolId: ids.school, academicYearId: ids.year, name: `${PREFIX} cycle`, gradesJson: JSON.stringify([{ grade: "7", seats: 20 }]), testRequired: false, status: "OPEN" }, select: { id: true } })).id;
});

afterAll(async () => {
  const schools = [ids.school, ids.removed, ids.removedStaff].filter((id): id is string => Boolean(id));
  await db.auditLog.deleteMany({ where: { OR: [{ schoolId: { in: schools } }, { actorUserId: { in: people } }, { targetId: { in: people } }] } });
  await db.notification.deleteMany({ where: { userId: { in: people } } });
  await db.guardianship.deleteMany({ where: { studentSchoolId: { in: schools } } });
  // The school's own rows go with it: its places, class, year, cycle, applications, leaving records and pupil records.
  await db.school.deleteMany({ where: { id: { in: schools } } });
  await db.user.deleteMany({ where: { id: { in: people } } });
  await db.$disconnect();
});

describe("undoing a leaving takes the pupil's account's row, then the place, then the leaving record", () => {
  it("while another holds the account's row, the undo waits on it, having written neither of the pupil's places nor the leaving record", async () => {
    const pupil = await leaver("Undone", 71);
    const seen = await whileHeld(pupil.account, { place: pupil.place, alumnus: pupil.alumnus, record: pupil.record }, () => undoDeparture(office(), pupil.place.id));
    expect(seen.waited, "sessions waiting behind the holder of the account's row").toBe(1);
    expect(seen.free, "the pupil's rows nobody held while the undo waited").toEqual({ place: true, alumnus: true, record: true });
    expect(seen.ended).toEqual({ ok: true });
    expect(await stands(pupil)).toEqual({ onRoll: true, alumnusClosed: true, record: "UNDONE" });
  }, 30_000);

  it("while another holds the place, the undo waits on it, having not written the leaving record", async () => {
    const pupil = await leaver("UndonePlace", 72);
    const seen = await whileHeld(pupil.place, { record: pupil.record }, () => undoDeparture(office(), pupil.place.id));
    expect(seen.waited, "sessions waiting behind the holder of the place").toBe(1);
    expect(seen.free, "the leaving record, held by nobody while the undo waited").toEqual({ record: true });
    expect(seen.ended).toEqual({ ok: true });
    expect(await stands(pupil)).toEqual({ onRoll: true, alumnusClosed: true, record: "UNDONE" });
  }, 30_000);

  it("while another holds the alumnus place, the undo waits on it, having not written the leaving record", async () => {
    const pupil = await leaver("UndoneAlumnus", 73);
    const seen = await whileHeld(pupil.alumnus, { record: pupil.record }, () => undoDeparture(office(), pupil.place.id));
    expect(seen.waited, "sessions waiting behind the holder of the alumnus place").toBe(1);
    expect(seen.free, "the leaving record, held by nobody while the undo waited").toEqual({ record: true });
    expect(seen.ended).toEqual({ ok: true });
    expect(await stands(pupil)).toEqual({ onRoll: true, alumnusClosed: true, record: "UNDONE" });
  }, 30_000);
});

describe("an admission that takes back a pupil who once left takes the pupil's account's row, then the place, then the leaving record", () => {
  it("while another holds the account's row, the admission waits on it, having written neither of the pupil's places nor the leaving record", async () => {
    const pupil = await leaver("Back", 74);
    const application = await accepted("Back", 74);
    const seen = await whileHeld(pupil.account, { place: pupil.place, alumnus: pupil.alumnus, record: pupil.record }, () => admit(office(), application, { classId: ids.class! }));
    expect(seen.waited, "sessions waiting behind the holder of the account's row").toBe(1);
    expect(seen.free, "the pupil's rows nobody held while the admission waited").toEqual({ place: true, alumnus: true, record: true });
    expect(seen.ended).toMatchObject({ studentMembershipId: pupil.place.id });
    expect(await stands(pupil)).toEqual({ onRoll: true, alumnusClosed: true, record: "READMITTED" });
  }, 30_000);

  it("while another holds the place, the admission waits on it, having not written the leaving record", async () => {
    const pupil = await leaver("BackPlace", 75);
    const application = await accepted("BackPlace", 75);
    const seen = await whileHeld(pupil.place, { record: pupil.record }, () => admit(office(), application, { classId: ids.class! }));
    expect(seen.waited, "sessions waiting behind the holder of the place").toBe(1);
    expect(seen.free, "the leaving record, held by nobody while the admission waited").toEqual({ record: true });
    expect(seen.ended).toMatchObject({ studentMembershipId: pupil.place.id });
    expect(await stands(pupil)).toEqual({ onRoll: true, alumnusClosed: true, record: "READMITTED" });
  }, 30_000);

  it("while another holds the alumnus place, the admission waits on it, having not written the leaving record", async () => {
    const pupil = await leaver("BackAlumnus", 76);
    const application = await accepted("BackAlumnus", 76);
    const seen = await whileHeld(pupil.alumnus, { record: pupil.record }, () => admit(office(), application, { classId: ids.class! }));
    expect(seen.waited, "sessions waiting behind the holder of the alumnus place").toBe(1);
    expect(seen.free, "the leaving record, held by nobody while the admission waited").toEqual({ record: true });
    expect(seen.ended).toMatchObject({ studentMembershipId: pupil.place.id });
    expect(await stands(pupil)).toEqual({ onRoll: true, alumnusClosed: true, record: "READMITTED" });
  }, 30_000);
});

describe("under the account's lock the pupil's rows are read again as they stand", () => {
  /** Another account of the suite's own, with the pupils' date of birth and no place at the school; with a PEN where `n` is given. */
  async function another(tag: string, n?: number): Promise<string> {
    const id = (await db.user.create({ data: { name: `${PREFIX} ${tag}`, email: MAIL(tag.toLowerCase()), prefs: "{}", isTestFixture: true, birthdate: day(BORN), isMinor: true, penNumber: n === undefined ? null : PEN(n) }, select: { id: true } })).id;
    people.push(id);
    return id;
  }
  /** A pupil who left the school whose number stands on the school's own record of them, the account holding none. */
  async function leaverByRecord(tag: string, n: number): Promise<Pupil> {
    const pupil = await leaver(tag, n);
    await db.user.update({ where: { id: pupil.account.id }, data: { penNumber: null } });
    await db.pupilRecord.create({ data: { schoolId: ids.school!, studentMembershipId: pupil.place.id, penNumber: PEN(n) } });
    return pupil;
  }
  /** The pupil's rows as a joining of two accounts leaves them: the two places and the leaving record with the account kept, the other account closed and marked as joined into it. */
  const joinedInto = (pupil: Pupil, kept: string): Write => async (tx) => {
    await tx.membership.update({ where: { id: pupil.place.id }, data: { userId: kept } });
    await tx.membership.update({ where: { id: pupil.alumnus.id }, data: { userId: kept } });
    await tx.schoolRecord.update({ where: { id: pupil.record.id }, data: { studentUserId: kept } });
    const now = new Date();
    await tx.user.update({ where: { id: pupil.account.id }, data: { disabledAt: now, mergedIntoUserId: kept, mergedAt: now } });
  };
  /**
   * `begin`'s work, begun while a transaction of the case's own holds the account's row `held`. Before the holder lets go,
   * and so while the work still waits, it writes `meanwhile`: how many sessions waited, and how the work ended, its answer or
   * the key of the refusal that ended it.
   */
  async function whileItWaits<T>(held: Row, meanwhile: Write, begin: () => Promise<T>): Promise<{ waited: number; ended: T | string }> {
    const lock = await hold((tx) => take(tx, held, "FOR NO KEY UPDATE"));
    let work: Promise<T | string> = Promise.resolve("not begun");
    let waited = 0;
    try {
      work = begin().catch((error: unknown) => `refused: ${(error as { key?: string }).key ?? (error instanceof Error ? error.message : String(error))}`);
      waited = await waitBehind(lock.pid, 1, watch(work));
    } finally {
      await lock.release(meanwhile).finally(() => work);
    }
    return { waited, ended: await work };
  }
  /**
   * What stands afterwards: whose the pupil's place is; the pupils' places and the school's records of pupils over the two
   * accounts; the rows of the school's log that name the place or the application; and the application.
   */
  async function after(pupil: Pupil, other: string, application?: string) {
    const both = [pupil.account.id, other];
    return {
      place: (await db.membership.findUniqueOrThrow({ where: { id: pupil.place.id }, select: { userId: true } })).userId,
      places: await db.membership.count({ where: { schoolId: ids.school!, role: "STUDENT", userId: { in: both } } }),
      records: await db.pupilRecord.count({ where: { schoolId: ids.school!, student: { userId: { in: both } } } }),
      logged: await db.auditLog.count({ where: { schoolId: ids.school!, targetId: { in: application ? [pupil.place.id, application] : [pupil.place.id] } } }),
      application: application ? await db.application.findUniqueOrThrow({ where: { id: application }, select: { status: true, admittedMembershipId: true } }) : null,
    };
  }
  const WAITING = { status: "ACCEPTED", admittedMembershipId: null };

  it("an undo of a leaving whose pupil's place has gone to another account while it waited is to be tried again, and writes nothing", async () => {
    const pupil = await leaver("Moved", 77);
    const kept = await another("MovedTo");
    const seen = await whileItWaits(pupil.account, joinedInto(pupil, kept), () => undoDeparture(office(), pupil.place.id));
    expect(seen).toEqual({ waited: 1, ended: { ok: false, errorKey: "common.tryAgain" } });
    expect(await stands(pupil)).toEqual({ onRoll: false, alumnusClosed: false, record: "live" });
    expect(await after(pupil, kept)).toEqual({ place: kept, places: 1, records: 0, logged: 0, application: null });
  }, 30_000);

  it("an admission whose PEN named an account that was joined into another while it waited is to be tried again, and writes nothing", async () => {
    const pupil = await leaver("Joined", 78);
    const kept = await another("JoinedTo");
    const application = await accepted("Joined", 78);
    const seen = await whileItWaits(pupil.account, joinedInto(pupil, kept), () => admit(office(), application, { classId: ids.class! }));
    expect(seen).toEqual({ waited: 1, ended: "refused: common.tryAgain" });
    expect(await stands(pupil)).toEqual({ onRoll: false, alumnusClosed: false, record: "live" });
    expect(await after(pupil, kept, application)).toEqual({ place: kept, places: 1, records: 0, logged: 0, application: WAITING });
  }, 30_000);

  it("so is an admission that named the account by the number on the school's own record of the pupil", async () => {
    const pupil = await leaverByRecord("JoinedByRecord", 79);
    const kept = await another("JoinedByRecordTo");
    const application = await accepted("JoinedByRecord", 79);
    const seen = await whileItWaits(pupil.account, joinedInto(pupil, kept), () => admit(office(), application, { classId: ids.class! }));
    expect(seen).toEqual({ waited: 1, ended: "refused: common.tryAgain" });
    expect(await stands(pupil)).toEqual({ onRoll: false, alumnusClosed: false, record: "live" });
    expect(await after(pupil, kept, application)).toEqual({ place: kept, places: 1, records: 1, logged: 0, application: WAITING });
  }, 30_000);

  it("an admission whose PEN named an account that was closed while it waited is to be tried again, and writes nothing", async () => {
    const pupil = await leaver("Closed", 80);
    const nobody = await another("ClosedBeside");
    const application = await accepted("Closed", 80);
    const seen = await whileItWaits(pupil.account, (tx) => tx.user.update({ where: { id: pupil.account.id }, data: { disabledAt: new Date() } }), () => admit(office(), application, { classId: ids.class! }));
    expect(seen).toEqual({ waited: 1, ended: "refused: common.tryAgain" });
    expect(await stands(pupil)).toEqual({ onRoll: false, alumnusClosed: false, record: "live" });
    expect(await after(pupil, nobody, application)).toEqual({ place: pupil.account.id, places: 1, records: 0, logged: 0, application: WAITING });
  }, 30_000);

  it("an admission reads the pupil's place at the school under the account's lock: a left place that came to the account while it waited is taken up again", async () => {
    const gives = await leaver("Gives", 81);
    const takes = await another("Takes", 82);
    const application = await accepted("Takes", 82);
    const seen = await whileItWaits({ table: "User", id: takes }, joinedInto(gives, takes), () => admit(office(), application, { classId: ids.class! }));
    expect(seen.waited, "sessions waiting behind the holder of the account's row").toBe(1);
    expect(seen.ended).toMatchObject({ studentMembershipId: gives.place.id });
    expect(await stands(gives)).toEqual({ onRoll: true, alumnusClosed: true, record: "READMITTED" });
    expect(await after(gives, takes, application)).toMatchObject({ place: takes, places: 1, application: { status: "ADMITTED", admittedMembershipId: gives.place.id } });
  }, 30_000);

  it("an admission whose account came to hold a place on the school's roll while it waited is answered as already on the roll, and writes nothing", async () => {
    const takes = await another("TakesOnRoll", 83);
    const application = await accepted("TakesOnRoll", 83);
    const code = `STU-ZRO83${TAIL.slice(-5)}`;
    let place = "";
    const madeMeanwhile: Write = async (tx) => {
      place = (await tx.membership.create({ data: { userId: takes, schoolId: ids.school!, role: "STUDENT", status: "ACTIVE", studentCode: code, joinedAt: day(TODAY) }, select: { id: true } })).id;
    };
    const seen = await whileItWaits({ table: "User", id: takes }, madeMeanwhile, () => admit(office(), application, { classId: ids.class! }));
    expect(seen).toEqual({ waited: 1, ended: "refused: admissions.refuseAlreadyOnRoll" });
    expect(await db.membership.findUniqueOrThrow({ where: { id: place }, select: { status: true, leftAt: true, studentCode: true, joinedAt: true } })).toEqual({ status: "ACTIVE", leftAt: null, studentCode: code, joinedAt: day(TODAY) });
    expect(await db.membership.count({ where: { schoolId: ids.school!, role: "STUDENT", userId: takes } })).toBe(1);
    expect(await db.enrollment.count({ where: { studentMembershipId: place } })).toBe(0);
    expect(await db.pupilRecord.count({ where: { studentMembershipId: place } })).toBe(0);
    expect(await db.auditLog.count({ where: { schoolId: ids.school!, targetId: { in: [place, application] } } })).toBe(0);
    expect(await db.application.findUniqueOrThrow({ where: { id: application }, select: { status: true, admittedMembershipId: true } })).toEqual(WAITING);
  }, 30_000);
});

describe("restoring a removed school takes the accounts' rows of the people it brings back before their places", () => {
  it("while another holds the account's row of a pupil with no date of birth, the restoring of a removed school waits on it, having reopened none of the school's places", async () => {
    const schoolId = (await db.school.create({ data: { isTestFixture: true, name: `${PREFIX} Removed School`, slug: `zz-row-order-removed-${STAMP}`, code: `ZRR${TAIL}`, contactEmail: MAIL("removed-school"), timezone: TZ, verifiedAt: new Date() }, select: { id: true } })).id;
    ids.removed = schoolId;
    const operatorId = (await db.user.create({ data: { name: `${PREFIX} Operator`, email: MAIL("operator"), prefs: "{}", isTestFixture: true, isSuperuser: true }, select: { id: true } })).id;
    people.push(operatorId);
    const userId = (await db.user.create({ data: { name: `${PREFIX} Restored`, email: MAIL("restored"), prefs: "{}", isTestFixture: true, birthdate: null, isMinor: false }, select: { id: true } })).id;
    people.push(userId);
    const place = (await db.membership.create({ data: { userId, schoolId, role: "STUDENT", status: "ACTIVE", studentCode: `STU-ZRO91${TAIL.slice(-5)}`, joinedAt: day(addDaysToKey(TODAY, -300)) }, select: { id: true } })).id;
    const operator = {
      sessionId: "test-session", membershipId: null, schoolId: null, role: null,
      user: { id: operatorId, name: `${PREFIX} Operator`, preferredName: null, email: null, avatarKey: null, isMinor: false, isSuperuser: true, isAppAdmin: false,
        prefs: { theme: "system", contrast: "normal", font: "default", motion: "full", locale: "en", channels: { push: false, email: false }, quietHours: null } },
    } as ActiveContext;
    expect(await removeSchool(operator, schoolId)).toEqual({ ok: true });
    const seen = await whileHeld({ table: "User", id: userId }, { place: { table: "Membership", id: place } }, () => restoreSchool(operator, schoolId));
    expect(seen.waited, "sessions waiting behind the holder of the account's row").toBe(1);
    expect(seen.free, "the pupil's place, held by nobody while the restore waited").toEqual({ place: true });
    expect(seen.ended).toEqual({ ok: true });
    expect(await db.membership.findUniqueOrThrow({ where: { id: place }, select: { leftAt: true } })).toEqual({ leftAt: null });
    expect((await db.user.findUniqueOrThrow({ where: { id: userId }, select: { isMinor: true } })).isMinor, "the pupil's mark, with no date of birth and a student's place").toBe(true);
  }, 30_000);

  it("while another holds the account's row of a person who holds two posts and no pupil's place, the restoring of a removed school waits on it, having reopened neither post", async () => {
    const schoolId = (await db.school.create({ data: { isTestFixture: true, name: `${PREFIX} Removed Staff School`, slug: `zz-row-order-removed-staff-${STAMP}`, code: `ZRS${TAIL}`, contactEmail: MAIL("removed-staff-school"), timezone: TZ, verifiedAt: new Date() }, select: { id: true } })).id;
    ids.removedStaff = schoolId;
    const operatorId = (await db.user.create({ data: { name: `${PREFIX} Operator Two`, email: MAIL("operator-two"), prefs: "{}", isTestFixture: true, isSuperuser: true }, select: { id: true } })).id;
    people.push(operatorId);
    const userId = (await db.user.create({ data: { name: `${PREFIX} Restored Teacher`, email: MAIL("restored-teacher"), prefs: "{}", isTestFixture: true, birthdate: day("1990-02-12"), isMinor: false }, select: { id: true } })).id;
    people.push(userId);
    const teaching = (await db.membership.create({ data: { userId, schoolId, role: "TEACHER", status: "ACTIVE", joinedAt: day(addDaysToKey(TODAY, -300)) }, select: { id: true } })).id;
    const heading = (await db.membership.create({ data: { userId, schoolId, role: "PRINCIPAL", status: "ACTIVE", joinedAt: day(addDaysToKey(TODAY, -300)) }, select: { id: true } })).id;
    const operator = {
      sessionId: "test-session", membershipId: null, schoolId: null, role: null,
      user: { id: operatorId, name: `${PREFIX} Operator Two`, preferredName: null, email: null, avatarKey: null, isMinor: false, isSuperuser: true, isAppAdmin: false,
        prefs: { theme: "system", contrast: "normal", font: "default", motion: "full", locale: "en", channels: { push: false, email: false }, quietHours: null } },
    } as ActiveContext;
    expect(await removeSchool(operator, schoolId)).toEqual({ ok: true });
    const seen = await whileHeld({ table: "User", id: userId }, { teaching: { table: "Membership", id: teaching }, heading: { table: "Membership", id: heading } }, () => restoreSchool(operator, schoolId));
    expect(seen.waited, "sessions waiting behind the holder of the account's row").toBe(1);
    expect(seen.free, "the two posts, held by nobody while the restore waited").toEqual({ teaching: true, heading: true });
    expect(seen.ended).toEqual({ ok: true });
    expect(await db.membership.count({ where: { id: { in: [teaching, heading] }, leftAt: null } }), "both posts stand again").toBe(2);
  }, 30_000);
});
