/**
 * Who is told of a pupil (found on 23 December 2026 while the next gaps were being planned), at a ZZ college of this
 * suite's own: a pupil in danger is told of to a counsellor of pupils, else to the principal, and not to whoever has
 * "counsel" in their post; and a notice about a student never goes to somebody who has left, whose account stays ACTIVE
 * with the day of leaving beside it (staff-leaving.ts).
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import { counsellorsOf } from "@/lib/assistant/counsellor";
import { requestLeave } from "@/lib/hostel";
import { createSession, getSession } from "@/lib/session";
import { __resetCookies, __setHeaders } from "./stubs/next-headers";

const db = new PrismaClient();
const STAMP = Date.now();
const made = { schools: [] as string[], users: [] as string[] };
let schoolId = "";

async function person(role: string, name: string, more: Record<string, unknown> = {}) {
  const u = await db.user.create({ data: { name, email: `zz-gap-rightperson-${made.users.length}-${STAMP}@test.invalid`, birthdate: new Date("2005-01-01T00:00:00Z"), isMinor: false }, select: { id: true } });
  made.users.push(u.id);
  const m = await db.membership.create({ data: { userId: u.id, schoolId, role, status: "ACTIVE", joinedAt: new Date("2024-06-01T06:30:00Z"), ...more }, select: { id: true } });
  return { userId: u.id, membershipId: m.id };
}

beforeAll(async () => {
  schoolId = (await db.school.create({ data: { name: `ZZ Gap rightperson ${STAMP}`, slug: `zz-gap-rightperson-${STAMP}`, code: `ZRP${String(STAMP).slice(-6)}`, contactEmail: `zz-gap-rightperson-${STAMP}@test.invalid`, timezone: "Asia/Kolkata", kind: "COLLEGE" }, select: { id: true } })).id;
  made.schools.push(schoolId);
  await db.schoolModule.create({ data: { schoolId, module: "HOSTEL" } });
});

afterAll(async () => {
  __resetCookies();
  if (made.users.length) {
    await db.notification.deleteMany({ where: { userId: { in: made.users } } });
    await db.session.deleteMany({ where: { userId: { in: made.users } } });
  }
  if (made.schools.length) await db.school.deleteMany({ where: { id: { in: made.schools } } });
  if (made.users.length) await db.user.deleteMany({ where: { id: { in: made.users } } });
  await db.$disconnect();
});

describe("a pupil in danger", () => {
  it("is told of to a counsellor of pupils, in any of the three languages, and to the principal where the only such posts are for admissions, business or the law", async () => {
    const head = await person("PRINCIPAL", "ZZ Right Head");
    const staff = await person("FACULTY", "ZZ Right Staff");
    await db.staffRecord.create({ data: { schoolId, membershipId: staff.membershipId } });
    const as = async (designation: string) => {
      await db.staffRecord.update({ where: { membershipId: staff.membershipId }, data: { designation }, select: { id: true } });
      const { routedTo, userIds } = await counsellorsOf(schoolId);
      return `${designation}: ${routedTo}${userIds.length === 1 && userIds[0] === (routedTo === "PRINCIPAL" ? head.userId : staff.userId) ? "" : " but not the person"}`;
    };
    const others = ["Admission Counsellor", "Counsellor (Admissions)", "Business counsellor", "Legal Counsel", "प्रवेश परामर्शदाता", "प्रवेश समुपदेशक"];
    expect(await Promise.resolve().then(async () => { const out: string[] = []; for (const d of others) out.push(await as(d)); return out; })).toEqual(others.map((d) => `${d}: PRINCIPAL`));
    const own = ["School Counsellor", "Student Counselor", "Counselling teacher", "Career counsellor", "परामर्शदाता", "काउंसलर", "समुपदेशक", "समुपदेशिका"];
    expect(await Promise.resolve().then(async () => { const out: string[] = []; for (const d of own) out.push(await as(d)); return out; })).toEqual(own.map((d) => `${d}: COUNSELLOR`));
  });
});

describe("a notice about a student", () => {
  it("of leave asked for by a boarder goes to the warden, and not to the warden who has left", async () => {
    const [warden, gone] = [await person("WARDEN", "ZZ Right Warden"), await person("WARDEN", "ZZ Right Gone", { leftAt: new Date("2026-11-30T18:29:59Z") })];
    const student = await person("STUDENT", "ZZ Right Boarder", { studentCode: `ZRPS${String(STAMP).slice(-6)}` });
    const hostel = await db.hostel.create({ data: { schoolId, name: "ZZ Right House", kind: "MIXED" }, select: { id: true } });
    const room = await db.hostelRoom.create({ data: { schoolId, hostelId: hostel.id, number: "1", beds: 2 }, select: { id: true } });
    await db.hostelAllotment.create({ data: { schoolId, membershipId: student.membershipId, roomId: room.id, bed: 1, fromDate: "2026-06-15", status: "ACTIVE", activePupilKey: student.membershipId, activeBedKey: `${room.id}:1`, allottedByUserId: warden.userId } });
    __resetCookies();
    __setHeaders({});
    await createSession(student.userId, { schoolId, role: "STUDENT" as never });
    const inHours = (h: number) => new Date(Date.now() + h * 3_600_000).toISOString();
    await requestLeave((await getSession()) as never, { kind: "HOME", fromAt: inHours(2), toAt: inHours(30), destination: "ZZ Town", reason: "" } as never);
    const told = await db.notification.findMany({ where: { schoolId, titleKey: "hostel.notifLeaveAsk" }, select: { userId: true } });
    expect(told.map((n) => (n.userId === warden.userId ? "warden" : n.userId === gone.userId ? "the one who left" : "somebody else"))).toEqual(["warden"]);
  });

  it("is never sent to people read without asking who has left", () => {
    const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(join(dir, e.name)) : /\.tsx?$/.test(e.name) ? [join(dir, e.name)] : []));
    /** The text of the braces that open at `at`. */
    const braces = (t: string, at: number) => {
      let depth = 0;
      for (let i = at; i < t.length; i++) if (t[i] === "{") depth++;
      else if (t[i] === "}" && --depth === 0) return t.slice(at, i + 1);
      return "";
    };
    const forgot: string[] = [];
    let read = 0;
    for (const f of files("src")) {
      const t = readFileSync(f, "utf8");
      for (const m of t.matchAll(/membership\.findMany\(\{/g)) {
        const call = braces(t, m.index + m[0].length - 1);
        const where = /where: \{/.exec(call);
        // Whom a notice goes to is read as accounts by their role.
        if (!where || !/select: \{ userId: true/.test(call)) continue;
        const asked = braces(call, where.index + 7);
        if (!/status: "ACTIVE"/.test(asked) || !/\brole\b/.test(asked)) continue;
        read++;
        if (!asked.includes("leftAt")) forgot.push(`${f}:${t.slice(0, m.index).split("\n").length}`);
      }
    }
    expect(forgot).toEqual([]);
    expect(read).toBeGreaterThan(30);
  });
});
