/**
 * A CHECKED SCHOOL IS TOLD WHEN ANOTHER SCHOOL CHANGES ITS PUPIL'S DATE OF BIRTH (decision 0013, rule 3;
 * src/lib/birthdate.ts setMemberBirthdate), AS THE APPLICATION ROLE. Where an office adds, changes or removes the date of
 * birth of a person who is a pupil, on the roll or paused, at another school the operator has checked and has not removed,
 * each admin of that
 * school is sent a notice that names the pupil, says to check the date against the school's admission papers and to
 * correct it from People, and links to the pupil's row there; and that school's log gains one row with no actor and no
 * address. Nothing of the school that made the change is said. A school not checked, a pupil who has left, a staff post
 * with no student place, the school that made the change, a head and an admin who has left or is paused are told
 * nothing, and so are a school where the place was asked for and not yet accepted and a school that has been removed,
 * though the place there was not left. A notice that fails to send leaves the
 * change standing, the other schools told and that school's row written, and is logged; a failure to read the pupil's
 * name leaves the change standing, tells nobody and is logged; and those lines name neither the pupil nor the date.
 *
 * Most suites connect as the OWNER (tests/setup.ts), where a notice written under the wrong binding passes. Here
 * src/lib/db.ts connects as the app role (DATABASE_URL put back to it before anything imports db.ts); fixtures are written
 * and read back through a second, owner client. Skipped, and says so, where the configuration has one role. ZZ schools
 * and people of this suite's own, removed afterwards.
 */
import { inspect } from "node:util";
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

// The seam for a failure in the telling: a notice to one school's admins can be made to fail; otherwise notify is itself.
// Each input is kept, so that a case can read what was asked of notify beside what it stored.
const seam = vi.hoisted(() => ({ failFor: null as string | null, inputs: [] as Record<string, unknown>[] }));
vi.mock("@/lib/notify", async (importOriginal) => {
  const real = (await importOriginal()) as typeof import("@/lib/notify");
  return { ...real, notify: async (input: Parameters<typeof real.notify>[0]) => {
    seam.inputs.push({ ...input });
    // The failure's message carries the notice's input, as a validation error's message carries the call's arguments.
    if (seam.failFor && input.schoolId === seam.failFor) throw new Error(`ZZ seam: this school's notice fails, ${JSON.stringify(input)}`);
    return real.notify(input);
  } };
});

import { PrismaClient } from "@prisma/client";
import { __setHeaders } from "../tests/stubs/next-headers";
import { db } from "@/lib/db";
import { forTenant } from "@/lib/tenant-context";
import { setMemberBirthdate } from "@/lib/birthdate";
import type { ActiveContext } from "@/lib/session";

const owner = new PrismaClient(ENV.admin ? { datasourceUrl: ENV.admin } : undefined);
const STAMP = Date.now();
const TAG = STAMP.toString(36);
const PREFIX = `ZZ Told Role ${TAG}`;
const ids: Record<string, string> = {};
const users: string[] = [];
const schools: string[] = [];

async function school(tag: string, checked: boolean, data: Record<string, unknown> = {}): Promise<string> {
  const id = (await owner.school.create({ data: { isTestFixture: true, name: `${PREFIX} ${tag}`, slug: `zz-told-role-${tag.toLowerCase()}-${STAMP}`, code: `ZTR${tag.slice(0, 3).toUpperCase()}${String(STAMP).slice(-6)}`, contactEmail: `zz-told-role-${tag.toLowerCase()}-${STAMP}@test.invalid`, timezone: "Asia/Kolkata", ...(checked ? { verifiedAt: new Date() } : {}), ...data }, select: { id: true } })).id;
  schools.push(id);
  return (ids[tag] = id);
}
async function user(tag: string): Promise<string> {
  const id = (await owner.user.create({ data: { name: `${PREFIX} ${tag}`, email: `zz-told-role-${tag.toLowerCase()}-${STAMP}@test.invalid`, prefs: "{}", isTestFixture: true }, select: { id: true } })).id;
  users.push(id);
  return (ids[tag] = id);
}
const place = async (userId: string, schoolId: string, role: string, data: Record<string, unknown> = {}) =>
  (await owner.membership.create({ data: { userId, schoolId, role, status: "ACTIVE", ...data }, select: { id: true } })).id;
const office = (): ActiveContext => ({
  sessionId: "test", membershipId: ids.officeSeat!, schoolId: ids.A!, role: "ADMIN",
  user: { id: ids.Office!, name: "ZZ", preferredName: null, email: null, avatarKey: null, isMinor: false, isSuperuser: false, isAppAdmin: false,
    prefs: { theme: "system", contrast: "normal", font: "default", motion: "full", locale: "en", channels: { push: false, email: false }, quietHours: null } },
}) as unknown as ActiveContext;
/** The acting office writes the date of the person whose post at A is `seat`, under A's binding. */
const write = (seat: string, dateKey: string | null) => forTenant({ schoolIds: [ids.A!], userId: ids.Office!, joinCode: null, isSuperuser: false }, () => setMemberBirthdate(office(), seat, dateKey));

const told = (userId: string) => owner.notification.findMany({ where: { userId, titleKey: "notifTitle.birthdateChangedElsewhere" }, select: { schoolId: true, kind: true, title: true, body: true, url: true, meta: true, titleVars: true, bodyKey: true } });
const rows = (schoolId: string) => owner.auditLog.findMany({ where: { schoolId, action: "user.birthdate.changedElsewhere" }, select: { actorUserId: true, ip: true, targetType: true, targetId: true, meta: true } });

/** A person with a staff post at A and a pupil's place at `at` (status and leaving as given). */
async function person(tag: string, at: string[], data: Record<string, unknown> = {}): Promise<{ userId: string; seatA: string; places: string[] }> {
  const userId = await user(tag);
  const seatA = await place(userId, ids.A!, "TEACHER");
  const places = [];
  for (const schoolId of at) places.push(await place(userId, schoolId, "STUDENT", data));
  return { userId, seatA, places };
}

beforeAll(async () => {
  if (!ENV.appUser) return;
  await school("A", true);
  await school("B", true);
  await school("Btwo", true);
  await school("U", false);
  await school("Col", true, { kind: "COLLEGE" });
  await school("Gone", true, { removedAt: new Date() });
  ids.officeSeat = await place(await user("Office"), ids.A!, "ADMIN");
  await place(await user("AdminB"), ids.B!, "ADMIN");
  await place(await user("AdminBb"), ids.B!, "ADMIN");
  await place(await user("HeadB"), ids.B!, "PRINCIPAL");
  await place(await user("LeftAdminB"), ids.B!, "ADMIN", { leftAt: new Date() });
  await place(await user("PausedAdminB"), ids.B!, "ADMIN", { status: "SUSPENDED" });
  await place(await user("AdminBtwo"), ids.Btwo!, "ADMIN");
  await place(await user("AdminU"), ids.U!, "ADMIN");
  await place(await user("AdminCol"), ids.Col!, "ADMIN");
  await place(await user("AdminGone"), ids.Gone!, "ADMIN");
});

afterEach(() => {
  seam.failFor = null;
  seam.inputs = [];
  __setHeaders({});
  vi.restoreAllMocks();
});

afterAll(async () => {
  if (schools.length) {
    await owner.auditLog.deleteMany({ where: { OR: [{ schoolId: { in: schools } }, { actorUserId: { in: users } }] } });
    await owner.notification.deleteMany({ where: { userId: { in: users } } });
    await owner.membership.deleteMany({ where: { schoolId: { in: schools } } });
    await owner.school.deleteMany({ where: { id: { in: schools } } });
  }
  if (users.length) await owner.user.deleteMany({ where: { id: { in: users } } });
  await owner.$disconnect();
});

describe.skipIf(!ENV.appUser)("a checked school is told when another school changes its pupil's date of birth, as the application role", () => {
  it("arrange: the app's own client is the app role, which neither owns the tables nor bypasses row security", async () => {
    const [who] = await db.$queryRaw<{ name: string; bypass: boolean; superuser: boolean }[]>`SELECT current_user::text AS name, r.rolbypassrls AS bypass, r.rolsuper AS superuser FROM pg_roles r WHERE r.rolname = current_user`;
    expect(who).toEqual({ name: ENV.appUser, bypass: false, superuser: false });
  });

  it("each admin of the checked school is told once, with its school, the pupil's name and the link to the pupil's row there, by a notice of kind SYSTEM, not urgent and with no text; its log has one row with no actor and no address", async () => {
    const p = await person("Pupil", [ids.B!]);
    // The acting office member's address, which the told school's row does not carry.
    __setHeaders({ "x-forwarded-for": "2001:db8:7a:7b::1" });
    expect(await write(p.seatA, "2013-03-13")).toEqual({ ok: true });
    for (const admin of [ids.AdminB!, ids.AdminBb!]) {
      const notices = await told(admin);
      expect(notices).toHaveLength(1);
      expect(notices[0]).toMatchObject({ schoolId: ids.B, kind: "SYSTEM", url: `/admin/people?member=${p.places[0]}`, bodyKey: "notifBody.birthdateChangedElsewhere", title: `Another school or college changed ${PREFIX} Pupil’s date of birth` });
      expect(JSON.parse(notices[0]!.titleVars)).toEqual({ name: `${PREFIX} Pupil` });
    }
    const asked = seam.inputs.filter((input) => input.url === `/admin/people?member=${p.places[0]}`);
    expect(asked.map((input) => [input.kind, input.urgent, input.text])).toEqual([["SYSTEM", undefined, undefined], ["SYSTEM", undefined, undefined]]);
    expect(await rows(ids.B!)).toEqual([{ actorUserId: null, ip: null, targetType: "Membership", targetId: p.places[0], meta: "{}" }]);
  });

  it("the acting school's own row, with its office member's address, and its notice to the person are as before (a guard)", async () => {
    const p = await person("Own", [ids.B!]);
    __setHeaders({ "x-forwarded-for": "2001:db8:7a:7b::2" });
    expect(await write(p.seatA, "2013-04-14")).toEqual({ ok: true });
    expect(await owner.auditLog.findMany({ where: { schoolId: ids.A, action: "user.birthdate.set", targetId: p.seatA }, select: { ip: true } })).toEqual([{ ip: "2001:db8:7a:7b::2" }]);
    expect(await owner.notification.count({ where: { userId: p.userId, titleKey: "notifTitle.birthdateSet" } })).toBe(1);
  });

  it("the notice and the row name nothing of the school that made the change", async () => {
    const p = await person("Quiet", [ids.B!]);
    await write(p.seatA, "2012-05-06");
    const notices = (await told(ids.AdminB!)).filter((n) => n.url?.endsWith(p.places[0]!));
    const row = (await rows(ids.B!)).filter((r) => r.targetId === p.places[0]);
    expect([notices.length, row.length]).toEqual([1, 1]);
    const said = JSON.stringify([notices, row]);
    const acting = await owner.school.findUniqueOrThrow({ where: { id: ids.A! }, select: { slug: true, code: true } });
    for (const word of [ids.A!, `${PREFIX} A`, acting.slug, acting.code, ids.Office!, `${PREFIX} Office`]) expect(said, word).not.toContain(word);
  });

  it("changed again, and removed, the school is told each time", async () => {
    const p = await person("Again", [ids.B!]);
    await write(p.seatA, "2013-03-13");
    await write(p.seatA, "2013-03-14");
    await write(p.seatA, null);
    expect((await told(ids.AdminB!)).filter((n) => n.url?.endsWith(p.places[0]!))).toHaveLength(3);
    expect((await rows(ids.B!)).filter((r) => r.targetId === p.places[0])).toHaveLength(3);
  });

  it("the same date saved again tells the school nothing more (a guard)", async () => {
    const p = await person("Same", [ids.B!]);
    await write(p.seatA, "2013-03-13");
    const count = async () => (await told(ids.AdminB!)).filter((n) => n.url?.endsWith(p.places[0]!)).length + (await rows(ids.B!)).filter((r) => r.targetId === p.places[0]).length;
    const first = await count();
    expect(await write(p.seatA, "2013-03-13")).toEqual({ ok: true });
    expect(await count()).toBe(first);
  });

  it("a staff post at another checked school, with no student place there, tells that school nothing (a guard)", async () => {
    const p = await person("Staff", []);
    const postB = await place(p.userId, ids.B!, "TEACHER");
    expect(await write(p.seatA, "2009-09-09")).toEqual({ ok: true });
    expect((await told(ids.AdminB!)).filter((n) => n.url?.endsWith(postB))).toHaveLength(0);
    expect((await rows(ids.B!)).filter((r) => r.targetId === postB)).toHaveLength(0);
  });

  it("the school that made the change is not told, though the person has a student place there too", async () => {
    const p = await person("Both", [ids.B!]);
    const placeA = await place(p.userId, ids.A!, "STUDENT");
    expect(await write(p.seatA, "2008-08-08")).toEqual({ ok: true });
    expect((await told(ids.AdminB!)).filter((n) => n.url?.endsWith(p.places[0]!))).toHaveLength(1);
    expect((await told(ids.Office!)).filter((n) => n.url?.endsWith(placeA))).toHaveLength(0);
    expect((await rows(ids.A!)).filter((r) => r.targetId === placeA)).toHaveLength(0);
  });

  it("a pupil paused at the checked school is told of; one who has left it, or at a school not checked, is not, and no row is written there", async () => {
    const paused = await person("Paused", [ids.B!], { status: "SUSPENDED" });
    await write(paused.seatA, "2013-01-01");
    expect((await told(ids.AdminB!)).filter((n) => n.url?.endsWith(paused.places[0]!))).toHaveLength(1);
    const left = await person("Left", [ids.B!], { leftAt: new Date() });
    await write(left.seatA, "2013-01-02");
    expect((await told(ids.AdminB!)).filter((n) => n.url?.endsWith(left.places[0]!))).toHaveLength(0);
    const unchecked = await person("Unchecked", [ids.U!]);
    await write(unchecked.seatA, "2013-01-03");
    expect(await told(ids.AdminU!)).toHaveLength(0);
    expect(await rows(ids.U!)).toEqual([]);
  });

  it("a pupil on the roll of two checked schools besides the acting one is told of at each; a head, and an admin who has left or is paused, are not told", async () => {
    const p = await person("Two", [ids.B!, ids.Btwo!]);
    await write(p.seatA, "2011-11-11");
    expect((await told(ids.AdminB!)).filter((n) => n.url?.endsWith(p.places[0]!))).toHaveLength(1);
    expect((await told(ids.AdminBtwo!)).filter((n) => n.url?.endsWith(p.places[1]!))).toHaveLength(1);
    for (const notTold of [ids.HeadB!, ids.LeftAdminB!, ids.PausedAdminB!]) expect(await told(notTold)).toHaveLength(0);
  });

  it("at a college, the notice says to check the date against the college's admission papers", async () => {
    const p = await person("Student", [ids.Col!]);
    await write(p.seatA, "2006-06-06");
    expect((await told(ids.AdminCol!)).map((n) => [n.schoolId, n.bodyKey])).toEqual([[ids.Col, "notifBody.birthdateChangedElsewhereCollege"]]);
  });

  it("a failure in the telling of one school leaves the date written, still tells the other and writes its row, and is logged", async () => {
    const p = await person("Fails", [ids.B!, ids.Btwo!]);
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    seam.failFor = ids.B!;
    expect(await write(p.seatA, "2010-10-10")).toEqual({ ok: true });
    expect((await owner.user.findUniqueOrThrow({ where: { id: p.userId }, select: { birthdate: true } })).birthdate?.toISOString().slice(0, 10)).toBe("2010-10-10");
    expect((await told(ids.AdminBtwo!)).filter((n) => n.url?.endsWith(p.places[1]!))).toHaveLength(1);
    expect((await rows(ids.Btwo!)).filter((r) => r.targetId === p.places[1])).toHaveLength(1);
    // The school whose admins' notices failed still has its row.
    expect((await rows(ids.B!)).filter((r) => r.targetId === p.places[0])).toHaveLength(1);
    expect(logged.mock.calls.some((call) => String(call[0]).includes("was not told of a changed date of birth"))).toBe(true);
    // Its lines carry neither the pupil's name nor the date, read as node prints them, an error with its message.
    const lines = inspect(logged.mock.calls, { depth: 6, breakLength: Infinity });
    expect(lines).not.toContain(`${PREFIX} Fails`);
    expect(lines).not.toContain("2010-10-10");
  });

  it("a place asked for and not yet accepted tells its school nothing (a guard)", async () => {
    const p = await person("Asked", [ids.B!], { status: "PENDING" });
    expect(await write(p.seatA, "2005-05-05")).toEqual({ ok: true });
    expect((await told(ids.AdminB!)).filter((n) => n.url?.endsWith(p.places[0]!))).toHaveLength(0);
    expect((await rows(ids.B!)).filter((r) => r.targetId === p.places[0])).toHaveLength(0);
  });

  it("a school that has been removed is not told, though the pupil's place there was not left", async () => {
    const p = await person("GoneTo", [ids.Gone!]);
    expect(await write(p.seatA, "2007-07-07")).toEqual({ ok: true });
    expect((await told(ids.AdminGone!)).filter((n) => n.url?.endsWith(p.places[0]!))).toHaveLength(0);
    expect((await rows(ids.Gone!)).filter((r) => r.targetId === p.places[0])).toHaveLength(0);
  });

  it("a failure to read the pupil's name answers the office as a save, the date written, and is logged, and nobody is told", async () => {
    const p = await person("Nameless", [ids.B!]);
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const original = db.user.findUnique.bind(db.user);
    // The failure names the pupil in its message, so that the case can show what the line prints of it.
    vi.spyOn(db.user, "findUnique").mockImplementation(((args: { select?: Record<string, unknown> }) =>
      JSON.stringify(args?.select) === JSON.stringify({ name: true, preferredName: true }) ? Promise.reject(new Error(`ZZ seam: the name of ${PREFIX} Nameless cannot be read`)) : original(args as never)) as never);
    expect(await write(p.seatA, "2006-01-02")).toEqual({ ok: true });
    expect((await owner.user.findUniqueOrThrow({ where: { id: p.userId }, select: { birthdate: true } })).birthdate?.toISOString().slice(0, 10)).toBe("2006-01-02");
    expect(logged.mock.calls.some((call) => String(call[0]).includes("could not be read for the telling"))).toBe(true);
    expect((await told(ids.AdminB!)).filter((n) => n.url?.endsWith(p.places[0]!))).toHaveLength(0);
    expect((await rows(ids.B!)).filter((r) => r.targetId === p.places[0])).toHaveLength(0);
    // Its line carries neither the pupil's name nor the date, read as node prints it, an error with its message.
    const lines = inspect(logged.mock.calls, { depth: 6, breakLength: Infinity });
    expect(lines).not.toContain(`${PREFIX} Nameless`);
    expect(lines).not.toContain("2006-01-02");
  });
});
