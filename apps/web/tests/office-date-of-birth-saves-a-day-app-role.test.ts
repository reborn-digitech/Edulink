/**
 * HOW OFTEN A MEMBER OF THE OFFICE CHANGES ONE PERSON'S DATE OF BIRTH IN A DAY, AS THE APPLICATION ROLE. The office's
 * writer of a date of birth (setMemberBirthdate, src/lib/birthdate.ts) takes six saves that change one person's date
 * from one member of the office in a day (OFFICE_BIRTHDATE_SAVES, src/lib/rate-limit.ts). The seventh is refused and
 * writes nothing: at the door with a 429, Retry-After and the house's sentence for a limit, its wait filled in; by the
 * People page's action with that sentence, which the panel draws as it is handed. Only a save that is about to write
 * is counted: a save of the date on file, and a save refused before the count, are not. The count is one member's
 * for one person.
 *
 * src/lib/db.ts connects as the app role (DATABASE_URL put back to it before anything imports db.ts). The action and
 * the door run under an office member's session cookie, as their request would. Set-up, clean-up and every read-back
 * go through a second, owner client. Skipped where the configuration has one role.
 *
 * The cases run in the file's order: the guard of a person's second place stands on the saves of the second case, and
 * the three other guards that speak of "past six" on the saves of the first.
 *
 * ZZ schools marked as test fixtures and ZZ-named accounts of this suite's own, removed afterwards with the limiter's
 * rows that name them.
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

import { PrismaClient } from "@prisma/client";
import { __resetCookies, __setHeaders } from "../tests/stubs/next-headers";
import { db } from "@/lib/db";
import { createSession } from "@/lib/session";
import { actionError } from "@/lib/action-error";
import { translator } from "@/lib/i18n/dictionary";
import { refusalText } from "@/lib/i18n/refusal";
import { setBirthdateAction } from "@/app/(app)/admin/people/actions";
import { POST as officePost } from "@/app/api/v1/admin/people/[membershipId]/birthdate/route";

const owner = new PrismaClient(ENV.admin ? { datasourceUrl: ENV.admin } : undefined);
const STAMP = Date.now();
const TAIL = String(STAMP).slice(-9);
const PREFIX = `ZZ Saves A Day ${STAMP.toString(36)}`;
const MAIL = (who: string) => `zz-saves-a-day-${who}-${STAMP}@test.invalid`;

/** The figures this suite holds: six saves that change the date, in a day of 86,400 seconds. */
const A_DAY = 6;
const SECONDS = 86_400;

/** The suite's schools, both checked: A, whose office acts, and B. */
type At = "A" | "B";
const ids: Record<string, string> = {};
const people: string[] = [];
const schools: string[] = [];
let seq = 0;

async function school(at: At): Promise<string> {
  const id = (
    await owner.school.create({
      data: { isTestFixture: true, name: `${PREFIX} School ${at}`, slug: `zz-saves-a-day-${at.toLowerCase()}-${STAMP}`, code: `ZSD${at}${TAIL}`, contactEmail: MAIL(`school-${at.toLowerCase()}`), timezone: "Asia/Kolkata", verifiedAt: new Date() },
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
  const data = { userId: account, schoolId: ids[at]!, role, status: "ACTIVE", joinedAt: new Date(Date.now() - 300 * 86_400_000), ...(role === "STUDENT" ? { studentCode: `STU-ZSD${TAIL.slice(-5)}-${seq}` } : {}) };
  return (await owner.membership.create({ data, select: { id: true } })).id;
}

/** Work done as a member of A's office: under that session's cookie, removed again. */
async function signedIn<T>(officer: string, work: () => Promise<T>): Promise<T> {
  __resetCookies();
  const own = await createSession(officer, { schoolId: ids.A!, role: "ADMIN" });
  try {
    return await work();
  } finally {
    __resetCookies();
    await owner.session.deleteMany({ where: { id: own } });
  }
}

type Asked = { status: number; body: Record<string, unknown>; retryAfter: string | null; cache: string | null };
const json = (body: unknown) => new Request("http://localhost/api/v1/admin/people/a-place/birthdate", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
/** The office's writer at its door: a place and the date, null for none. */
const atTheDoor = (officer: string, place: string, dateKey: string | null) =>
  signedIn(officer, async (): Promise<Asked> => {
    const res = await officePost(json({ dateKey }), { params: Promise.resolve({ membershipId: place }) });
    return { status: res.status, body: (await res.json()) as Record<string, unknown>, retryAfter: res.headers.get("retry-after"), cache: res.headers.get("cache-control") };
  });
/** The same by the People page's action: a place and the date, "" for none. */
const byTheAction = (officer: string, place: string, dateKey: string) => signedIn(officer, () => setBirthdateAction(place, dateKey));
/**
 * The action's answer in a word: "saved"; a refusal's key; or "a sentence", for a refusal that carries its sentence
 * alone.
 */
const word = (result: { ok: boolean; errorKey?: string; error?: string }): string => (result.ok ? "saved" : (result.errorKey ?? (result.error ? "a sentence" : "refused with nothing")));
/** The house's sentence for a limit, in English, its wait filled in from the seconds given. */
const house = (seconds: number) => refusalText(translator("en"), { errorKey: "refusal.tooManyRetry", retryAfterSeconds: seconds });

/**
 * What the saves of a person's date have left: the date on file; A's log rows of a date set through the place; the
 * person's notices of it; and, where a second place is given, the log rows and the notices that name that place.
 */
async function left(account: string, place: string, placeAtB: string | null): Promise<(string | number)[]> {
  const row = await owner.user.findUniqueOrThrow({ where: { id: account }, select: { birthdate: true } });
  const here = [
    row.birthdate ? row.birthdate.toISOString().slice(0, 10) : "none",
    await owner.auditLog.count({ where: { schoolId: ids.A!, action: "user.birthdate.set", targetId: place } }),
    await owner.notification.count({ where: { userId: account, titleKey: "notifTitle.birthdateSet" } }),
  ];
  if (!placeAtB) return here;
  return [
    ...here,
    await owner.auditLog.count({ where: { schoolId: ids.B!, action: "user.birthdate.changedElsewhere", targetId: placeAtB } }),
    await owner.notification.count({ where: { userId: ids.adminB!, titleKey: "notifTitle.birthdateChangedElsewhere", url: `/admin/people?member=${placeAtB}` } }),
  ];
}
/**
 * How long the limiter's own row says to wait, in whole seconds as the limiter rounds them: the row that names the
 * member or the person.
 */
async function wait(officer: string, account: string): Promise<number> {
  const row = await owner.rateLimit.findFirst({
    where: { bucket: { startsWith: "birthdate-set:" }, OR: [{ bucket: { contains: officer } }, { bucket: { contains: account } }] },
    orderBy: { windowEndsAt: "desc" },
    select: { windowEndsAt: true },
  });
  return row ? Math.max(1, Math.ceil((row.windowEndsAt.getTime() - Date.now()) / 1000)) : 0;
}

beforeAll(async () => {
  if (!ENV.appUser) return;
  for (const at of ["A", "B"] as const) ids[at] = await school(at);
  // Four members of A's office, and the admin of B.
  for (const tag of ["officeOne", "officeTwo", "officeThree", "officeFour"]) {
    ids[tag] = await person(tag);
    await seat(ids[tag]!, "A", "ADMIN");
  }
  ids.adminB = await person("adminB");
  await seat(ids.adminB, "B", "ADMIN");
  // A pupil on the roll of A and of B; a pupil of A alone; a third pupil of A; a former pupil of A who studies at B.
  ids.onBoth = await person("onBoth", { isMinor: true });
  ids.onBothPlace = await seat(ids.onBoth, "A", "STUDENT");
  ids.onBothPlaceAtB = await seat(ids.onBoth, "B", "STUDENT");
  ids.hereAlone = await person("hereAlone", { isMinor: true });
  ids.hereAlonePlace = await seat(ids.hereAlone, "A", "STUDENT");
  ids.third = await person("third", { isMinor: true });
  ids.thirdPlace = await seat(ids.third, "A", "STUDENT");
  ids.former = await person("former", { isMinor: true });
  ids.formerPlace = await seat(ids.former, "A", "ALUMNUS");
  ids.formerPlaceAtB = await seat(ids.former, "B", "STUDENT");
}, 60_000);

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

describe.skipIf(!ENV.appUser)("how often a member of the office changes one person's date of birth in a day, as the application role", () => {
  it("arrange: the app's own client is the app role, which neither owns the tables nor bypasses row security", async () => {
    const [who] = await db.$queryRaw<{ name: string; bypass: boolean; superuser: boolean }[]>`SELECT current_user::text AS name, r.rolbypassrls AS bypass, r.rolsuper AS superuser FROM pg_roles r WHERE r.rolname = current_user`;
    expect(who).toEqual({ name: ENV.appUser, bypass: false, superuser: false });
  });

  it("at the door, six saves by one member of the office change one person's date of birth in a day, and the seventh is answered 429 with Retry-After and writes nothing", async () => {
    const answers: Asked[] = [];
    for (let n = 1; n <= A_DAY + 1; n += 1) answers.push(await atTheDoor(ids.officeOne!, ids.onBothPlace!, `2012-01-0${n}`));
    const seventh = answers[A_DAY]!;
    expect([answers.slice(0, A_DAY).filter((asked) => asked.status === 200).length, seventh.status], "six saves and the seventh").toEqual([6, 429]);
    const seconds = Number(seventh.body.retryAfterSeconds);
    expect([seventh.body.code, seventh.retryAfter === String(seconds), seventh.cache === "no-store", seconds > SECONDS - 600 && seconds <= SECONDS], "the seventh's answer").toEqual(["RATE_LIMITED", true, true, true]);
    const sentence = String(seventh.body.error);
    expect([sentence.includes("{"), sentence === house(seconds)], "the seventh's sentence").toEqual([false, true]);
    expect(await left(ids.onBoth!, ids.onBothPlace!, ids.onBothPlaceAtB!), "what stands after the seventh").toEqual(["2012-01-06", 6, 6, 6, 6]);
  });

  it("by the People page's action the seventh is refused in the sentence the panel draws, its wait filled in, and writes nothing", async () => {
    const answers: Awaited<ReturnType<typeof setBirthdateAction>>[] = [];
    for (let n = 1; n <= A_DAY + 1; n += 1) answers.push(await byTheAction(ids.officeTwo!, ids.hereAlonePlace!, `2011-02-0${n}`));
    const seventh = answers[A_DAY]!;
    expect([answers.slice(0, A_DAY).filter((result) => result.ok).length, word(seventh)], "six saves and the seventh").toEqual([6, "a sentence"]);
    // What the People page's panel draws of that answer, by its own helper; and the wait, from the limiter's own row.
    const drawn = actionError(translator("en"), seventh, "people.birthdateNotSaved");
    const seconds = await wait(ids.officeTwo!, ids.hereAlone!);
    expect([drawn.includes("{"), drawn === house(seconds), seconds > SECONDS - 600 && seconds <= SECONDS], "what the panel draws").toEqual([false, true, true]);
    expect(await left(ids.hereAlone!, ids.hereAlonePlace!, null), "what stands after the seventh").toEqual(["2011-02-06", 6, 6]);
  });

  it("past six for one person through one place, a save through another place of theirs at the school is refused too (a guard)", async () => {
    const second = await seat(ids.hereAlone!, "A", "ALUMNUS");
    expect(word(await byTheAction(ids.officeTwo!, second, "2011-02-09")), "through the person's second place").toBe("a sentence");
  });

  it("past six in a day, a save of the date on file is answered as saved (a guard)", async () => {
    const before = await left(ids.onBoth!, ids.onBothPlace!, ids.onBothPlaceAtB!);
    const onFile = before[0] === "none" ? null : String(before[0]);
    const door = await atTheDoor(ids.officeOne!, ids.onBothPlace!, onFile);
    const action = await byTheAction(ids.officeOne!, ids.onBothPlace!, onFile ?? "");
    const after = await left(ids.onBoth!, ids.onBothPlace!, ids.onBothPlaceAtB!);
    expect([door.status, word(action), String(after) === String(before)], "the date on file, saved again").toEqual([200, "saved", true]);
  });

  it("a save refused before the count is not counted: after seven such, a save that may be made is made (a guard)", async () => {
    const refused: Awaited<ReturnType<typeof setBirthdateAction>>[] = [];
    for (let n = 1; n <= A_DAY + 1; n += 1) refused.push(await byTheAction(ids.officeThree!, ids.formerPlace!, `2010-03-0${n}`));
    // The person then leaves B, where they study: a save through their former pupil's row at A may be made.
    await owner.membership.update({ where: { id: ids.formerPlaceAtB! }, data: { leftAt: new Date() } });
    const made = await byTheAction(ids.officeThree!, ids.formerPlace!, "2010-03-08");
    expect([refused.filter((result) => word(result) === "refusal.birthdateWhereTheyStudy").length, word(made)], "seven refused saves, then one that may be made").toEqual([7, "saved"]);
  });

  it("past six for one person, the same member of the office changes another person's date of birth (a guard)", async () => {
    expect((await atTheDoor(ids.officeOne!, ids.thirdPlace!, "2013-04-05")).status, "another person's date").toBe(200);
  });

  it("past six by one member of the office, another member changes that person's date of birth (a guard)", async () => {
    expect((await atTheDoor(ids.officeFour!, ids.onBothPlace!, "2012-01-09")).status, "another member's save").toBe(200);
  });
});
