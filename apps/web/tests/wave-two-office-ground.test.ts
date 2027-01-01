/**
 * THE GROUND OF THE SECOND WAVE'S OFFICE AREA (26 Dec 2026, migration college_wave_two_office): what the database itself
 * holds, whatever the functions written on it do. Three of these rules are partial unique indexes written by hand, which
 * Prisma neither shows nor compares, so only a case can say that they are there. And who may read a paper on the public
 * shelf, asked as the application role with no college bound, as a signed-out reader's request is.
 *
 * One ZZ college of this file's own, removed after with everything under it.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import { removalRecordProbes } from "@/lib/membership";

const db = new PrismaClient();
/** The app role's address where it is another role than the owner's (tests/setup.ts), else none. */
const APP_URL = (() => {
  const [app, admin] = [process.env.DATABASE_APP_URL, process.env.DATABASE_ADMIN_URL];
  try {
    return app && admin && new URL(app).username !== new URL(admin).username ? app : null;
  } catch {
    return null;
  }
})();
const app = APP_URL ? new PrismaClient({ datasourceUrl: APP_URL }) : null;
const STAMP = Date.now();
const SLUG = `zz-wave-office-${STAMP}`;
const id = { school: "", user: "", fresher: "", senior: "", hostel: "" };
const taken = { code: "P2002" };

beforeAll(async () => {
  const pick = { select: { id: true } } as const;
  id.school = (await db.school.create({ data: { name: `ZZ Wave Office ${STAMP}`, slug: SLUG, code: `ZW${String(STAMP).slice(-6)}`, contactEmail: `${SLUG}@test.invalid`, kind: "COLLEGE", isTestFixture: true }, ...pick })).id;
  const person = async (who: string) => {
    id.user = (await db.user.create({ data: { name: `ZZ Wave Office ${who}`, email: `zz-wave-office-${who}-${STAMP}@test.invalid`, isTestFixture: true }, ...pick })).id;
    return (await db.membership.create({ data: { userId: id.user, schoolId: id.school, role: "STUDENT", status: "ACTIVE" }, ...pick })).id;
  };
  id.senior = await person("senior");
  id.fresher = await person("fresher");
  id.hostel = (await db.hostel.create({ data: { schoolId: id.school, name: "ZZ Hostel", kind: "GIRLS" }, ...pick })).id;
});

afterAll(async () => {
  if (id.school) await db.school.deleteMany({ where: { id: id.school } });
  await db.user.deleteMany({ where: { email: { startsWith: "zz-wave-office-", endsWith: `-${STAMP}@test.invalid` } } });
  await app?.$disconnect();
  await db.$disconnect();
});

describe("what the database refuses", () => {
  it("a second student council of one year; councils from before, which have no year, and other committees stand side by side", async () => {
    const committee = (kind: string, termFrom: string | null) => db.committee.create({ data: { schoolId: id.school, kind, name: "ZZ", termFrom } });
    await committee("STUDENT_COUNCIL", "2026-07-01");
    await expect(committee("STUDENT_COUNCIL", "2026-07-01")).rejects.toMatchObject(taken);
    await committee("STUDENT_COUNCIL", "2027-07-01");
    await committee("STUDENT_COUNCIL", null);
    await committee("STUDENT_COUNCIL", null);
    await committee("CDC", "2026-07-01");
    await committee("CDC", "2026-07-01");
  });

  it("a second ragging survey opened on one day; two surveys of a course on one day stand side by side", async () => {
    const survey = (kind: string, opensOn: string) => db.survey.create({ data: { schoolId: id.school, kind, title: "ZZ", opensOn, closesOn: "2026-12-31" } });
    await survey("RAGGING", "2026-08-01");
    await expect(survey("RAGGING", "2026-08-01")).rejects.toMatchObject(taken);
    await survey("RAGGING", "2026-08-15");
    await survey("COURSE_FEEDBACK", "2026-08-01");
    await survey("COURSE_FEEDBACK", "2026-08-01");
  });

  it("the same open request twice, of one kind from one account about one person in the same words; in other words, after an answer, about somebody else, or typed by the office for a person with no account, another may stand", async () => {
    const ask = (more: { aboutMembershipId?: string; userId?: string | null; words?: string } = {}) =>
      db.dataRequest.create({ data: { schoolId: id.school, userId: id.user, kind: "ACCESS", receivedOn: "2026-12-26", dueOn: "2027-01-25", byUserId: id.user, ...more }, select: { id: true } });
    const first = await ask();
    await expect(ask()).rejects.toMatchObject(taken);
    await ask({ aboutMembershipId: id.fresher });
    await expect(ask({ aboutMembershipId: id.fresher })).rejects.toMatchObject(taken);
    await ask({ words: "ZZ my name is misspelt" });
    await expect(ask({ words: "ZZ my name is misspelt" })).rejects.toMatchObject(taken);
    await db.dataRequest.update({ where: { id: first.id }, data: { status: "ANSWERED", answeredOn: "2026-12-28" } });
    await ask();
    await ask({ userId: null });
    await ask({ userId: null });
  });

  it("a second undertaking or a second senior for one student in one year, a second report of one period, one notice seen twice", async () => {
    const undertake = (year: number) => db.raggingUndertaking.create({ data: { schoolId: id.school, studentMembershipId: id.fresher, year, byUserId: id.user } });
    await undertake(2026);
    await expect(undertake(2026)).rejects.toMatchObject(taken);
    await undertake(2027);
    const guide = (year: number) => db.fresherMentor.create({ data: { schoolId: id.school, year, seniorMembershipId: id.senior, fresherMembershipId: id.fresher, byUserId: id.user } });
    await guide(2026);
    await expect(guide(2026)).rejects.toMatchObject(taken);
    const report = (periodFrom: string) => db.committeeReport.create({ data: { schoolId: id.school, kind: "RAGGING_WEEKLY", periodFrom, periodTo: "2026-08-07", sentOn: "2026-08-08", sentTo: "ZZ University", byUserId: id.user } });
    await report("2026-08-01");
    await expect(report("2026-08-01")).rejects.toMatchObject(taken);
    await report("2026-08-08");
    const see = (version: string) => db.noticeSeen.create({ data: { schoolId: id.school, userId: id.user, version, language: "en" } });
    await see("1");
    await expect(see("1")).rejects.toMatchObject(taken);
    await see("2");
  });
});

describe("what stays when something goes", () => {
  it("⚠ a student whose data somebody asked about, or who has an undertaking, is not removed without history; a senior or a fresher is", () => {
    const blocks = removalRecordProbes().map((p) => p.name);
    expect(blocks).toEqual(expect.arrayContaining(["DataRequest.aboutMembershipId", "RaggingUndertaking.studentMembershipId"]));
    expect(blocks.filter((name) => name.startsWith("FresherMentor"))).toEqual([]);
  });

  it("a hostel deleted leaves the safety register's entry; a round of a place needs no hostel", async () => {
    await db.hostelSquadRound.create({ data: { schoolId: id.school, place: "CANTEEN", at: new Date(), members: "ZZ", loggedByUserId: id.user } });
    const entry = await db.safetyEvent.create({ data: { schoolId: id.school, kind: "HOSTEL_CHECK", at: new Date(), place: "ZZ Hostel", hostelId: id.hostel, what: "ZZ", byUserId: id.user }, select: { id: true } });
    await db.hostel.delete({ where: { id: id.hostel } });
    expect(await db.safetyEvent.findUniqueOrThrow({ where: { id: entry.id }, select: { hostelId: true } })).toEqual({ hostelId: null });
  });
});

describe.skipIf(!app)("the public shelf, read signed out as the application role", () => {
  it("⚠ a paper that is up is read by its college's slug; taken down it is not; and nobody outside writes or changes one", async () => {
    const put = (title: string, takenDownAt: Date | null) => db.publicPaper.create({ data: { schoolId: id.school, schoolSlug: SLUG, heading: "SSR", year: 2026, title, fileId: `zz-wave-office-${title}-${STAMP}.pdf`, takenDownAt, byUserId: id.user }, select: { id: true } });
    const up = await put("up", null);
    await put("down", new Date());
    const read = () => app!.publicPaper.findMany({ where: { schoolSlug: SLUG }, select: { title: true } });
    expect(await read()).toEqual([{ title: "up" }]);
    expect((await app!.publicPaper.updateMany({ where: { id: up.id }, data: { title: "changed" } })).count).toBe(0);
    await db.publicPaper.update({ where: { id: up.id }, data: { takenDownAt: new Date() } });
    expect(await read()).toEqual([]);
  });
});
