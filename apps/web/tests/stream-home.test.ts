/**
 * THE FIGURES ON THE REGISTRAR'S AND THE PRINCIPAL'S TILES (5 Oct 2026, the UX
 * builder): the returns open and not yet filed counted by hand for an arts college, an autonomous engineering one and a law college,
 * and the live figures of a ZZ law college of this suite's own (removed
 * afterwards) — its people, its moot court, its NSS unit, the tiles its
 * streams do not draw left without a figure — and the shell's stream gate on
 * the practical record's menu entry.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import { presetUnion } from "@edulink/contracts";
import { homeFigures, returnsOpen } from "@/lib/stream-home";
import { NAV } from "@/lib/nav";
import { todayKey } from "@/lib/dates";

const db = new PrismaClient();
const STAMP = Date.now();
const ids = { school: "", users: [] as string[] };

describe("the returns open and not yet filed", () => {
  it("counts the returns whose window is open today, by the college's kind and streams, and none that is filed", () => {
    const arts = { kind: "COLLEGE", aicteApprovalRef: null, naacGrade: "B++", streams: ["ARTS", "SCIENCE", "COMMERCE"] };
    const engineering = { kind: "AUTONOMOUS_COLLEGE", aicteApprovalRef: null, naacGrade: "A", streams: ["ENGINEERING"] };
    const law = { kind: "COLLEGE", aicteApprovalRef: "ZZ/1", naacGrade: null, streams: ["LAW"] };
    // 5 October: the AQAR alone (to 31 December); the university's winter examinations are no return.
    expect(returnsOpen(arts, "2026-10-05", [])).toBe(1);
    // 1 December: the AQAR, AISHE and NIRF; AICTE's extension is an application, not a return kept here.
    expect(returnsOpen(engineering, "2026-12-01", [])).toBe(3);
    // NAAC asks its yearly report of a college it has accredited: with no grade recorded the survey and the ranking are left.
    expect(returnsOpen({ ...engineering, naacGrade: null }, "2026-12-01", [])).toBe(2);
    expect(returnsOpen(engineering, "2026-12-01", [{ kind: "AISHE", year: 2025, status: "FILED" }, { kind: "NIRF", year: 2025, status: "DRAFT" }, { kind: "AQAR", year: 2024, status: "FILED" }])).toBe(2);
    // 10 February: nothing is open; 10 March: the affiliation return, for an autonomous college too (24 December 2026), as its own calendar has it.
    expect(returnsOpen(law, "2027-02-10", [])).toBe(0);
    expect(returnsOpen(law, "2027-03-10", [])).toBe(1);
    expect(returnsOpen(engineering, "2027-03-10", [])).toBe(1);
  });
});

describe("a law college's home figures", () => {
  beforeAll(async () => {
    const school = await db.school.create({ data: { name: `ZZ SH Law ${STAMP}`, slug: `zz-sh-law-${STAMP}`, code: `ZSH${String(STAMP).slice(-6)}`, contactEmail: `zz-sh-law-${STAMP}@test.invalid`, timezone: "Asia/Kolkata", kind: "COLLEGE", streamsJson: JSON.stringify(["LAW"]) }, select: { id: true } });
    ids.school = school.id;
    await db.schoolModule.createMany({ data: ["ACADEMICS", "IQAC", "PLACEMENT", "EXAMS", "ADMISSIONS", "SCHOLARSHIPS"].map((module) => ({ schoolId: school.id, module })) });
    const member = async (role: string, n: number) => {
      const u = await db.user.create({ data: { name: `ZZ SH ${role} ${n}`, email: `zz-sh-${role.toLowerCase()}-${n}-${STAMP}@test.invalid` }, select: { id: true } });
      ids.users.push(u.id);
      return (await db.membership.create({ data: { userId: u.id, schoolId: school.id, role, status: "ACTIVE" }, select: { id: true } })).id;
    };
    const s1 = await member("STUDENT", 1);
    await member("STUDENT", 2);
    await member("FACULTY", 3);
    await member("HOD", 4);
    const today = todayKey("Asia/Kolkata");
    await db.mootCourt.create({ data: { schoolId: school.id, name: "ZZ SH Moot", at: today, kind: "INTRA" } });
    await db.corpsEnrolment.create({ data: { schoolId: school.id, corps: "NSS", studentMembershipId: s1, enrolledOn: today } });
  });

  afterAll(async () => {
    if (ids.school) await db.school.delete({ where: { id: ids.school } });
    if (ids.users.length) await db.user.deleteMany({ where: { id: { in: ids.users } } });
    await db.$disconnect();
  });

  it("counts its people, its moot court and its NSS unit, and draws no tile its streams do not bring", async () => {
    const preset = presetUnion(["LAW"]);
    const f = await homeFigures(ids.school, { tiles: preset.homeTiles, modulesOn: ["ACADEMICS", "IQAC", "PLACEMENT", "EXAMS", "ADMISSIONS", "SCHOLARSHIPS"], streams: ["LAW"] });
    expect(f.tiles.people).toEqual({ key: "streams.figure.people", values: { students: 2, faculty: 2 } });
    expect(f.tiles.mootCourt).toEqual({ key: "streams.figure.mootCourt", values: { count: 1 } });
    expect(f.tiles.internships).toEqual({ key: "streams.figure.internships", values: { count: 0 } });
    expect(f.tiles.academics?.values).toEqual({ programmes: 0, divisions: 0 });
    expect(f.tiles.iqac?.key).toBe("streams.figure.iqac");
    expect(f.tiles.labs).toBeUndefined();
    expect(f.tiles.teachingPractice).toBeUndefined();
    expect(f.tiles.nba).toBeUndefined();
    expect(f.nss).toEqual({ enrolled: 1, hours: 0 });
  });

  it("gives a switched-off module's tile no figure", async () => {
    const f = await homeFigures(ids.school, { tiles: presetUnion(["LAW"]).homeTiles, modulesOn: ["ACADEMICS"], streams: ["LAW"] });
    expect(f.tiles.exams).toBeUndefined();
    expect(f.tiles.iqac).toBeUndefined();
    expect(f.tiles.internships).toBeUndefined();
    expect(f.tiles.mootCourt?.values).toEqual({ count: 1 });
  });
});

describe("the menu's stream gate", () => {
  it("keeps the practical record for the streams with labs", () => {
    for (const role of ["FACULTY", "HOD"] as const) {
      const entry = NAV[role].find((i) => i.href.endsWith("/practicals"));
      expect(entry?.streams).toBeDefined();
      expect(entry!.streams).toContain("SCIENCE");
      expect(entry!.streams).toContain("PHARMACY");
      expect(entry!.streams).not.toContain("LAW");
      expect(entry!.streams).not.toContain("ARTS");
    }
  });
});
