/**
 * A CHECKED SCHOOL IS TOLD OF A CHANGED DATE OF BIRTH ONLY WHERE THE PUPIL'S PLACE THERE STANDS AT ITS TURN, AS THE
 * APPLICATION ROLE (decision 0013, rule 3). The telling (tellCheckedSchools, src/lib/birthdate.ts) reads the pupil's
 * student places once, and then tells each school in its turn, under that school's own binding. When a school's turn
 * comes its place is read again, under that binding and by the first read's own conditions: where it is by then left
 * or removed its school is told nothing, no notice and no row, and where it is paused its school is told as for one on
 * the roll.
 *
 * A school's turn is met here by a stand-in for forSchool (src/lib/tenant-context.ts) in this file alone: armed for one
 * school, once, it makes one change to the pupil's place there through the owner's client and then calls the real
 * function with what it was handed, returning its answer.
 *
 * src/lib/db.ts connects as the app role (DATABASE_URL put back to it before anything imports db.ts). The office's save
 * runs by the People page's action under an office member's session cookie, as its request would. Set-up, clean-up and
 * every read-back go through a second, owner client. Skipped where the configuration has one role.
 *
 * ZZ schools marked as test fixtures and ZZ-named accounts of this suite's own, removed afterwards with the limiter's
 * rows that name them.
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
/** The school whose turn in the telling is waited for, and what is done, once, when it comes. */
const TURN = vi.hoisted(() => ({ school: null as string | null, act: null as null | (() => Promise<unknown>) }));

vi.mock("next/cache", () => ({ revalidatePath: () => undefined, revalidateTag: () => undefined }));
vi.mock("@/lib/tenant-context", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/tenant-context")>();
  return {
    ...real,
    forSchool: async <T>(schoolId: string, work: () => Promise<T>): Promise<T> => {
      if (TURN.act && TURN.school === schoolId) {
        const act = TURN.act;
        TURN.school = null;
        TURN.act = null;
        await act();
      }
      return real.forSchool(schoolId, work);
    },
  };
});

import { PrismaClient } from "@prisma/client";
import { __resetCookies, __setHeaders } from "../tests/stubs/next-headers";
import { db } from "@/lib/db";
import { createSession } from "@/lib/session";
import { setBirthdateAction } from "@/app/(app)/admin/people/actions";

const owner = new PrismaClient(ENV.admin ? { datasourceUrl: ENV.admin } : undefined);
const STAMP = Date.now();
const TAIL = String(STAMP).slice(-9);
const PREFIX = `ZZ Place Stands ${STAMP.toString(36)}`;
const MAIL = (who: string) => `zz-place-stands-${who}-${STAMP}@test.invalid`;

/** The suite's schools, each checked: A, whose office saves, and B and C, each with one admin. */
type At = "A" | "B" | "C";
const ids: Record<string, string> = {};
const people: string[] = [];
const schools: string[] = [];
let seq = 0;

async function school(at: At): Promise<string> {
  const id = (
    await owner.school.create({
      data: { isTestFixture: true, name: `${PREFIX} School ${at}`, slug: `zz-place-stands-${at.toLowerCase()}-${STAMP}`, code: `ZPS${at}${TAIL}`, contactEmail: MAIL(`school-${at.toLowerCase()}`), timezone: "Asia/Kolkata", verifiedAt: new Date() },
      select: { id: true },
    })
  ).id;
  schools.push(id);
  return id;
}
/** An account of this suite: its address proved and no date of birth. */
async function person(tag: string, data: Record<string, unknown> = {}): Promise<string> {
  const id = (await owner.user.create({ data: { name: `${PREFIX} ${tag}`, email: MAIL(tag.toLowerCase()), prefs: "{}", isTestFixture: true, emailVerifiedAt: new Date(), birthdate: null, isMinor: false, ...data }, select: { id: true } })).id;
  people.push(id);
  return id;
}
/** A place of a role at one of the suite's schools, on the roll and active. */
async function seat(account: string, at: At, role: string): Promise<string> {
  seq += 1;
  const data = { userId: account, schoolId: ids[at]!, role, status: "ACTIVE", joinedAt: new Date(Date.now() - 300 * 86_400_000), ...(role === "STUDENT" ? { studentCode: `STU-ZPS${TAIL.slice(-5)}-${seq}` } : {}) };
  return (await owner.membership.create({ data, select: { id: true } })).id;
}
/** A pupil of this suite on the roll of A, of B and of C: the account and its three places. */
async function pupil(tag: string) {
  const account = await person(tag, { isMinor: true });
  return { account, atA: await seat(account, "A", "STUDENT"), atB: await seat(account, "B", "STUDENT"), atC: await seat(account, "C", "STUDENT") };
}

/**
 * What a school holds of a pupil's changed date of birth, as "notices/rows": its admin's notices of it, and its log's
 * rows.
 */
async function told(at: "B" | "C", place: string): Promise<string> {
  const notices = await owner.notification.count({ where: { userId: ids[`admin${at}`]!, titleKey: "notifTitle.birthdateChangedElsewhere", url: `/admin/people?member=${place}` } });
  const rows = await owner.auditLog.count({ where: { schoolId: ids[at]!, action: "user.birthdate.changedElsewhere", targetId: place } });
  return `${notices}/${rows}`;
}
/**
 * The office's save of a pupil's date of birth, by the People page's action under the office member's session cookie.
 * Where a change is given, B's turn in the telling is waited for and the change is made to the pupil's place at B when
 * it comes. The answer: the save in a word, what B holds, what C holds, and whether the change was made.
 */
async function savedWith(p: Awaited<ReturnType<typeof pupil>>, change: Record<string, unknown> | null): Promise<(string | boolean)[]> {
  let made = false;
  if (change) {
    TURN.school = ids.B!;
    TURN.act = async () => {
      made = true;
      await owner.membership.update({ where: { id: p.atB }, data: change });
    };
  }
  __resetCookies();
  const own = await createSession(ids.office!, { schoolId: ids.A!, role: "ADMIN" });
  try {
    const result = await setBirthdateAction(p.atA, "2012-05-06");
    return [result.ok ? "saved" : (result.errorKey ?? "refused"), await told("B", p.atB), await told("C", p.atC), made];
  } finally {
    __resetCookies();
    await owner.session.deleteMany({ where: { id: own } });
  }
}
const WHAT = "the save, what B and C hold, and whether the change was made";

beforeAll(async () => {
  if (!ENV.appUser) return;
  for (const at of ["A", "B", "C"] as const) ids[at] = await school(at);
  ids.office = await person("office");
  await seat(ids.office, "A", "ADMIN");
  for (const at of ["B", "C"] as const) {
    ids[`admin${at}`] = await person(`admin${at}`);
    await seat(ids[`admin${at}`]!, at, "ADMIN");
  }
}, 60_000);

afterEach(() => {
  TURN.school = null;
  TURN.act = null;
});

afterAll(async () => {
  __resetCookies();
  __setHeaders({});
  if (schools.length > 0 || people.length > 0) {
    // The limiter's rows of this suite: each names one of its own accounts.
    await owner.rateLimit.deleteMany({ where: { OR: people.map((id) => ({ bucket: { startsWith: "birthdate-set:", contains: id } })) } });
    await owner.auditLog.deleteMany({ where: { OR: [{ schoolId: { in: schools } }, { actorUserId: { in: people } }, { targetId: { in: people } }] } });
    await owner.notification.deleteMany({ where: { userId: { in: people } } });
    await owner.session.deleteMany({ where: { userId: { in: people } } });
    // The schools' own rows go with them: every place.
    await owner.school.deleteMany({ where: { id: { in: schools } } });
    await owner.user.deleteMany({ where: { id: { in: people } } });
  }
  await owner.$disconnect();
});

describe.skipIf(!ENV.appUser)("a checked school is told of a changed date of birth only where the pupil's place there stands when its turn in the telling comes, as the application role", () => {
  it("arrange: the app's own client is the app role, which neither owns the tables nor bypasses row security", async () => {
    const [who] = await db.$queryRaw<{ name: string; bypass: boolean; superuser: boolean }[]>`SELECT current_user::text AS name, r.rolbypassrls AS bypass, r.rolsuper AS superuser FROM pg_roles r WHERE r.rolname = current_user`;
    expect(who).toEqual({ name: ENV.appUser, bypass: false, superuser: false });
  });

  it("a checked school whose pupil's place has been left by the time its turn comes is told nothing, and a school where the place stands is told", async () => {
    expect(await savedWith(await pupil("left"), { leftAt: new Date() }), WHAT).toEqual(["saved", "0/0", "1/1", true]);
  });

  it("a checked school whose pupil's place has been removed by the time its turn comes is told nothing, and a school where the place stands is told", async () => {
    expect(await savedWith(await pupil("removed"), { status: "REMOVED" }), WHAT).toEqual(["saved", "0/0", "1/1", true]);
  });

  it("a checked school whose pupil's place is paused by the time its turn comes is told (a guard)", async () => {
    const paused = { status: "SUSPENDED", suspendedAt: new Date(), suspendedReason: "a reason of this suite's own" };
    expect(await savedWith(await pupil("paused"), paused), WHAT).toEqual(["saved", "1/1", "1/1", true]);
  });

  it("with no change made, each checked school is told once (a guard)", async () => {
    expect(await savedWith(await pupil("asItWas"), null), WHAT).toEqual(["saved", "1/1", "1/1", false]);
  });
});
