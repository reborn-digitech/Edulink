/**
 * THE GROUND OF THE COLLEGE FACTS (the owner's "Two separate facts", 22 December 2026): the student's own social category,
 * the kind of seat and the fee group are three facts (RANK-02). What the two libraries say (category-seat.ts and
 * programme-enrolment.ts), what the migration's data step fills in and leaves alone, and, student by student over every old
 * word and quota, that no fee group, fee structure or demand moves. No return and no page reads the new facts yet.
 *
 * One scratch ZZ college of this suite's own, and one more for the fence, removed by id in afterAll.
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import {
  ADMISSION_QUOTAS, COLLEGE_CATEGORIES, FACULTY_APPOINTMENTS, FACULTY_APPOINTMENTS_EXACT, FEE_GROUP_OF_CATEGORY, IQAC_OPTION_LISTS, LEAVING_CONDUCTS, NAAC_SCALES, PUPIL_CATEGORIES, RESERVED_SEAT_KINDS, SCHOLARSHIP_SCHEMES,
  SCHOLARSHIP_SCHEME_TABLE, SEAT_KINDS, SEAT_SHARES, SOCIAL_CATEGORIES, TEACHERS_COUNTED_KIND, WORKSHEET_KINDS, academicsSettingsSchema, activitySaveSchema, admissionRoundSaveSchema, collegeApplicationCreateSchema, collegeAdmitBodySchema,
  collegeApplicationSeatBodySchema, collegeLeavingBodySchema, iqacInputsSaveSchema, pupilRecordSaveSchema, regulatorDeadlineCodeSchema, regulatorNoticeSaveSchema, scholarshipTerms, seatPlanSchema, vacancyReportSchema, type ScholarshipFacts,
} from "@edulink/contracts";
import { createSession, getSession } from "@/lib/session";
import { AccessError } from "@/lib/access-error";
import { raiseDemands } from "@/lib/college-fees";
import {
  categoriesOffered, categoryOnRecord, categoryWords, feeGroupFor, isReservedSeat, oldCodeOfSeat, oldSeatsOfPlan, quotaForSeat, readAllotmentCells, readSeatPlan, recordedCategory, seatPlanLines, seatWords, shareWords,
} from "@/lib/category-seat";
import { createEnrolment, setEnrolmentSeat } from "@/lib/programme-enrolment";
import { translator } from "@/lib/i18n/dictionary";
import { __resetCookies, __setHeaders } from "./stubs/next-headers";

const db = new PrismaClient();
type Tx = Parameters<typeof createEnrolment>[0];
const STAMP = Date.now();
const MAIL = (who: string) => `zz-gapbase-${who}-${STAMP}@test.invalid`;
const ids: Record<string, string> = {};
const schools: string[] = [];
const users: string[] = [];

const inTx = <T>(work: (tx: Tx) => Promise<T>) => db.$transaction((tx) => work(tx as unknown as Tx), { timeout: 120_000, maxWait: 60_000 });
async function refusal(p: Promise<unknown>): Promise<string> {
  try {
    await p;
    return "went through";
  } catch (e) {
    return e instanceof AccessError ? e.key : String(e);
  }
}

type Line = { category: string; quota: string; onRecord?: string | null };
/** Students with an account, a membership, a record and an enrolment each, in the order given; their membership ids. */
async function students(tag: string, programmeId: string, lines: Line[]): Promise<string[]> {
  const people = lines.map((l, i) => ({ ...l, user: `zzgb${tag}u${i}x${STAMP}`, member: `zzgb${tag}m${i}x${STAMP}` }));
  await db.user.createMany({ data: people.map((p) => ({ id: p.user, name: `ZZ Gap base ${tag} ${p.member}`, email: MAIL(p.user), prefs: "{}", isMinor: false, birthdate: new Date("2006-01-01T00:00:00Z") })) });
  users.push(...people.map((p) => p.user));
  await db.membership.createMany({ data: people.map((p) => ({ id: p.member, userId: p.user, schoolId: ids.college!, role: "STUDENT", status: "ACTIVE", studentCode: p.member.slice(0, 24) })) });
  await db.pupilRecord.createMany({ data: people.map((p) => ({ schoolId: ids.college!, studentMembershipId: p.member, category: p.onRecord ?? null })) });
  await db.programmeEnrolment.createMany({ data: people.map((p) => ({ schoolId: ids.college!, studentMembershipId: p.member, programmeId, yearOfEntry: 2026, category: p.category, quota: p.quota })) });
  return people.map((p) => p.member);
}

const MIGRATION = readFileSync(join(process.cwd(), "prisma/migrations/20261223100000_college_facts_ground/migration.sql"), "utf8");
const DATA_STEP = MIGRATION.slice(MIGRATION.indexOf("-- The data step"));
/** The data step's own statements, word for word, held to this suite's college. */
async function runDataStep(): Promise<number[]> {
  const updates = [...DATA_STEP.matchAll(/^UPDATE "(\w+)"( r)?[\s\S]*?;$/gm)];
  expect(updates.map((u) => u[1])).toEqual(["ProgrammeEnrolment", "ProgrammeEnrolment", "CollegeApplication", "CollegeApplication", "PupilRecord"]);
  const changed: number[] = [];
  for (const u of updates) changed.push(await db.$executeRawUnsafe(`${u[0].slice(0, -1)} AND ${u[2] ? "r." : ""}"schoolId" = $1`, ids.college!));
  return changed;
}

beforeAll(async () => {
  const school = async (tag: string) => {
    const row = await db.school.create({ data: { name: `ZZ Gap base ${tag} ${STAMP}`, slug: `zz-gap-base-${tag}-${STAMP}`, code: `ZZGB${tag[0]}${STAMP}`, contactEmail: MAIL(tag), timezone: "Asia/Kolkata", kind: "COLLEGE", isTestFixture: true }, select: { id: true } });
    schools.push(row.id);
    return row.id;
  };
  ids.college = await school("college");
  ids.other = await school("other");
  ids.accounts = (await db.user.create({ data: { name: "ZZ Gap base accounts", email: MAIL("accounts"), prefs: "{}" }, select: { id: true } })).id;
  users.push(ids.accounts);
  await db.membership.create({ data: { userId: ids.accounts, schoolId: ids.college, role: "ACCOUNTS", status: "ACTIVE" } });
  ids.year = (await db.academicYear.create({ data: { schoolId: ids.college, name: "2026–27", startDate: new Date("2026-06-01T00:00:00Z"), endDate: new Date("2027-05-31T00:00:00Z"), isCurrent: true }, select: { id: true } })).id;
  for (const at of ["college", "other"] as const) {
    const dept = await db.department.create({ data: { schoolId: ids[at]!, code: "PHY", name: "ZZ Gap base Physics" }, select: { id: true } });
    for (const code of ["FEES", "HUNDRED", "WRITER"]) ids[`${at}${code}`] = (await db.programme.create({ data: { schoolId: ids[at]!, departmentId: dept.id, code: `ZZ${code}`, name: `ZZ Gap base ${code}`, level: "UG", durationYears: 3, regulator: "UGC" }, select: { id: true } })).id;
  }
  const round = async (kind: string) => (await db.admissionRound.create({ data: { schoolId: ids.college!, programmeId: ids.collegeWRITER!, intakeYear: 2026, kind, name: `ZZ ${kind}`, opensAt: new Date("2026-06-01T00:00:00Z"), closesAt: new Date("2027-05-31T00:00:00Z"), seatsJson: "{}" }, select: { id: true } })).id;
  ids.cap = await round("CAP_1");
  ids.merit = await round("MERIT");
}, 120_000);

afterAll(async () => {
  __resetCookies();
  __setHeaders({});
  await db.session.deleteMany({ where: { userId: { in: users } } });
  await db.notification.deleteMany({ where: { userId: { in: users } } });
  await db.auditLog.deleteMany({ where: { OR: [{ schoolId: { in: schools } }, { actorUserId: { in: users } }] } });
  await db.school.deleteMany({ where: { id: { in: schools } } });
  await db.user.deleteMany({ where: { id: { in: users } } });
  await db.$disconnect();
}, 120_000);

describe("RANK-02: a hundred students, their category and their seat told apart", () => {
  it("40 open, 20 SC, 10 ST, 15 OBC, 5 nomadic and 10 on management seats, 4 of them SC: before filling in SC 20, ST 10 and 70 not on record; after it SC 24, 50 reserved seats and a hundred in all, no fee group moved", async () => {
    const of = (n: number, category: string, quota = "CAP"): Line[] => Array.from({ length: n }, () => ({ category, quota }));
    const lines = [...of(40, "OPEN"), ...of(20, "SC"), ...of(10, "ST"), ...of(15, "OBC"), ...of(5, "VJNT"), ...of(10, "MANAGEMENT", "MANAGEMENT")];
    const members = await students("h", ids.collegeHUNDRED!, lines);
    const read = () => db.programmeEnrolment.findMany({ where: { schoolId: ids.college!, programmeId: ids.collegeHUNDRED! }, select: { studentMembershipId: true, category: true, seatKind: true, student: { select: { pupilRecord: { select: { category: true } } } } } });
    const count = (words: (string | null | undefined)[]) => words.reduce<Record<string, number>>((all, w) => ({ ...all, [w ?? "not on record"]: (all[w ?? "not on record"] ?? 0) + 1 }), {});
    const groups = (rows: Awaited<ReturnType<typeof read>>) => Object.fromEntries(rows.map((r) => [r.studentMembershipId, r.category]));

    await runDataStep();
    const before = await read();
    expect(count(before.map((r) => r.student.pupilRecord?.category))).toEqual({ SC: 20, ST: 10, "not on record": 70 });
    // A management seat is all the seat an old word could name: an open student's word does not say that the seat was open.
    expect(count(before.map((r) => r.seatKind))).toEqual({ MANAGEMENT: 10, "not on record": 90 });

    const category = (i: number) => (i < 40 ? "GENERAL" : i < 60 ? "SC" : i < 70 ? "ST" : i < 85 ? "OBC" : i < 90 ? "NT_C" : i < 94 ? "SC" : "GENERAL");
    const seat = (i: number) => (i < 40 ? "OPEN" : i < 60 ? "SC" : i < 70 ? "ST" : i < 85 ? "OBC" : i < 90 ? "NT_C" : "MANAGEMENT");
    await inTx(async (tx) => {
      for (const [i, m] of members.entries()) {
        await tx.pupilRecord.update({ where: { studentMembershipId: m }, data: categoryOnRecord(category(i)) });
        await setEnrolmentSeat(tx, { schoolId: ids.college!, studentMembershipId: m, programmeId: ids.collegeHUNDRED!, seatKind: seat(i), seatShare: null });
      }
    });
    const after = await read();
    const categories = count(after.map((r) => r.student.pupilRecord?.category));
    expect(categories).toEqual({ GENERAL: 46, SC: 24, ST: 10, OBC: 15, NT_C: 5 });
    expect(Object.values(categories).reduce((a, b) => a + b)).toBe(100);
    expect(after.filter((r) => isReservedSeat(r.seatKind))).toHaveLength(50);
    expect(groups(after)).toEqual(groups(before));
  }, 240_000);
});

describe("no student's fee moves", () => {
  it("every old word with every old quota: the fee group, the structure and the demands are the same after the migration's data step and after category and seat are filled in", async () => {
    const programmeId = ids.collegeFEES!;
    const head = await db.feeHead.create({ data: { schoolId: ids.college!, name: "ZZ Tuition", code: "TUI", kind: "TUITION" }, select: { id: true } });
    for (const [i, category] of COLLEGE_CATEGORIES.entries()) {
      const s = await db.feeStructure.create({ data: { schoolId: ids.college!, academicYearId: ids.year!, name: `ZZ Gap base ${category}`, publishedAt: new Date(), programmeId, yearOfStudy: 1, category }, select: { id: true } });
      const inst = await db.feeInstalment.create({ data: { schoolId: ids.college!, structureId: s.id, label: "ZZ Term 1", sortOrder: 0, dueDate: new Date("2026-07-15T00:00:00Z") }, select: { id: true } });
      await db.feeLine.create({ data: { schoolId: ids.college!, instalmentId: inst.id, headId: head.id, amountPaise: (i + 1) * 1_000_000 } });
    }
    const lines = COLLEGE_CATEGORIES.flatMap((category) => ADMISSION_QUOTAS.map((quota) => ({ category, quota })));
    const members = await students("f", programmeId, lines);
    const raise = async () => {
      __resetCookies();
      __setHeaders({});
      await createSession(ids.accounts!, { schoolId: ids.college!, role: "ACCOUNTS" });
      const ctx = await getSession();
      const r = await raiseDemands(ctx as Parameters<typeof raiseDemands>[0], { programmeId });
      return { assigned: r.assigned, unchanged: r.unchanged, refused: r.refused, noStructure: r.noStructure.length };
    };
    const fees = async () => {
      const rows = await db.membership.findMany({
        where: { id: { in: members } },
        orderBy: { id: "asc" },
        select: { id: true, programmeEnrolments: { select: { category: true } }, feePlans: { select: { structure: { select: { category: true } } } }, feeDemands: { orderBy: { id: "asc" }, select: { id: true, grossPaise: true, netPaise: true, status: true } } },
      });
      return rows.map((r) => ({ id: r.id, group: r.programmeEnrolments.map((e) => e.category), structure: r.feePlans.map((p) => p.structure.category), demands: r.feeDemands }));
    };
    expect(await raise()).toEqual({ assigned: 60, unchanged: 0, refused: 0, noStructure: 0 });
    const asked = await fees();
    for (const [i, m] of members.entries()) {
      const mine = asked.find((x) => x.id === m)!;
      expect(mine).toMatchObject({ group: [lines[i]!.category], structure: [lines[i]!.category], demands: [{ grossPaise: (COLLEGE_CATEGORIES.indexOf(lines[i]!.category) + 1) * 1_000_000 }] });
    }

    await runDataStep();
    expect(await raise()).toEqual({ assigned: 0, unchanged: 60, refused: 0, noStructure: 0 });
    expect(await fees()).toEqual(asked);

    // Filled in with every category and every seat in turn, most of them of another fee group than the one on the row.
    await inTx(async (tx) => {
      for (const [i, m] of members.entries()) {
        await tx.pupilRecord.update({ where: { studentMembershipId: m }, data: categoryOnRecord(SOCIAL_CATEGORIES[i % SOCIAL_CATEGORIES.length]!) });
        await setEnrolmentSeat(tx, { schoolId: ids.college!, studentMembershipId: m, programmeId, seatKind: SEAT_KINDS[i % SEAT_KINDS.length]!, seatShare: i % 3 ? null : SEAT_SHARES[i % SEAT_SHARES.length]! });
      }
    });
    expect(await raise()).toEqual({ assigned: 0, unchanged: 60, refused: 0, noStructure: 0 });
    expect(await fees()).toEqual(asked);
  }, 300_000);
});

describe("the migration's data step fills in only what is certain", () => {
  it("each old word and quota: the seat only where the word was a seat, the category only for SC, ST and SBC on a blank record; a second run changes nothing", async () => {
    const programmeId = ids.collegeWRITER!;
    const lines: (Line & { seat: string | null; category: string; record: string | null })[] = [
      { category: "MANAGEMENT", quota: "MANAGEMENT", seat: "MANAGEMENT", record: null },
      { category: "INSTITUTE", quota: "INSTITUTE", seat: "INSTITUTE", record: null },
      { category: "NRI", quota: "CAP", seat: "NRI", record: null },
      // The two words disagree, so neither is taken.
      { category: "MANAGEMENT", quota: "INSTITUTE", seat: null, record: null },
      { category: "OPEN", quota: "CAP", seat: null, record: null },
      { category: "OPEN", quota: "INSTITUTE", seat: null, record: null },
      { category: "SC", quota: "CAP", seat: null, record: "SC" },
      { category: "ST", quota: "TFWS", seat: "TFWS", record: "ST" },
      { category: "SBC", quota: "MINORITY", seat: "MINORITY", record: "SBC" },
      { category: "OBC", quota: "NRI", seat: "NRI", record: null },
      { category: "VJNT", quota: "CAP", seat: null, record: null },
      { category: "EWS", quota: "CAP", seat: null, record: null },
      // What a record already says stands; a record of blanks counts as blank.
      { category: "SC", quota: "CAP", onRecord: "GENERAL", seat: null, record: "GENERAL" },
      { category: "SC", quota: "CAP", onRecord: "  ", seat: null, record: "SC" },
    ];
    const members = await students("d", programmeId, lines);
    // One student in two programmes with two words: no category can be said.
    const [two] = await students("t", programmeId, [{ category: "SC", quota: "CAP" }]);
    await db.programmeEnrolment.create({ data: { schoolId: ids.college!, studentMembershipId: two!, programmeId: ids.collegeHUNDRED!, yearOfEntry: 2026, category: "ST", quota: "CAP" } });
    const application = async (n: number, category: string, quota: string) => (await db.collegeApplication.create({ data: { schoolId: ids.college!, roundId: ids.cap!, programmeId, number: 9000 + n, applicantName: `ZZ Gap base ${n}`, category, quota, status: "DOCUMENTS" }, select: { id: true } })).id;
    const applications = [await application(1, "NRI", "NRI"), await application(2, "OPEN", "TFWS"), await application(3, "SC", "CAP"), await application(4, "INSTITUTE", "NRI")];

    const read = async () => ({
      rows: (await Promise.all(members.map((m) => db.membership.findUniqueOrThrow({ where: { id: m }, select: { programmeEnrolments: { select: { category: true, quota: true, seatKind: true, seatShare: true, placedAt: true } }, pupilRecord: { select: { category: true } } } })))),
      applications: await Promise.all(applications.map(async (id) => (await db.collegeApplication.findUniqueOrThrow({ where: { id }, select: { seatKind: true } })).seatKind)),
      two: (await db.pupilRecord.findUniqueOrThrow({ where: { studentMembershipId: two! }, select: { category: true } })).category,
    });
    await runDataStep();
    const first = await read();
    expect(first).toEqual({
      rows: lines.map((l) => ({ programmeEnrolments: [{ category: l.category, quota: l.quota, seatKind: l.seat, seatShare: null, placedAt: null }], pupilRecord: { category: l.record } })),
      applications: ["NRI", "TFWS", null, null],
      two: null,
    });
    expect(await runDataStep()).toEqual([0, 0, 0, 0, 0]);
    expect(await read()).toEqual(first);
  }, 120_000);

  it("a role that row-level security binds is refused by name, and fills nothing in silence", async () => {
    const url = process.env.DATABASE_APP_URL;
    if (!url || url === process.env.DATABASE_URL) return expect(DATA_STEP).toContain("RAISE EXCEPTION");
    const app = new PrismaClient({ datasourceUrl: url });
    try {
      const block = DATA_STEP.slice(DATA_STEP.indexOf("DO $$"), DATA_STEP.indexOf("END $$;") + "END $$;".length);
      await expect(app.$executeRawUnsafe(block)).rejects.toThrow(/the migrating role \w+ cannot read ProgrammeEnrolment/);
      await expect(db.$executeRawUnsafe(block)).resolves.toBeDefined();
      // The operator's own table has no school: the application's role reads and writes it.
      await expect(app.regulatorNotice.findMany({ where: { code: `ZZ-GAP-BASE-${STAMP}` } })).resolves.toEqual([]);
    } finally {
      await app.$disconnect();
    }
  }, 60_000);
});

describe("the fee group and the quota, worked out once", () => {
  it("every category on every seat: a management, institute or NRI seat has its own fee, and every other seat asks the student's own group's", () => {
    for (const category of SOCIAL_CATEGORIES) for (const seat of SEAT_KINDS) {
      const own = ["MANAGEMENT", "INSTITUTE", "NRI"].includes(seat);
      expect([category, seat, feeGroupFor(category, seat)]).toEqual([category, seat, own ? seat : FEE_GROUP_OF_CATEGORY[category]]);
    }
    // The owner's answer of 22 December 2026, "Their group's fee": an SC student on an open merit seat.
    expect(feeGroupFor("SC", "OPEN")).toBe("SC");
    expect(feeGroupFor("SEBC", "OPEN")).toBe("OBC");
    expect(feeGroupFor("NT_D", "TFWS")).toBe("VJNT");
    expect(feeGroupFor("NT", "NT_B")).toBe("VJNT");
    expect(feeGroupFor("GENERAL", "SC")).toBe("OPEN");
    for (const unknown of [null, undefined, "", " ", "OPEN", "VJNT", "toString", "constructor"]) {
      expect(feeGroupFor(unknown, "OPEN")).toBeNull();
      expect(feeGroupFor(unknown, "MANAGEMENT")).toBe("MANAGEMENT");
    }
  });

  it("the quota: a seat that is a quota by itself says so; an open or reserved one is CAP in a central round and INSTITUTE in any other", () => {
    for (const kind of ["CAP_1", "CAP_2", "CAP_3", "INSTITUTE", "MERIT"] as const) for (const seat of SEAT_KINDS) {
      const itself = ["MANAGEMENT", "NRI", "MINORITY", "TFWS", "INSTITUTE"].includes(seat);
      expect([kind, seat, quotaForSeat(kind, seat)]).toEqual([kind, seat, itself ? seat : kind.startsWith("CAP") ? "CAP" : "INSTITUTE"]);
    }
  });

  it("which seats are reserved, and the ten old codes each kind counts under", () => {
    expect(SEAT_KINDS.filter((k) => isReservedSeat(k))).toEqual([...RESERVED_SEAT_KINDS]);
    for (const not of ["OPEN", "TFWS", "MINORITY", "INSTITUTE", "MANAGEMENT", "NRI", "", null]) expect(isReservedSeat(not)).toBe(false);
    expect(Object.fromEntries(SEAT_KINDS.map((k) => [k, oldCodeOfSeat(k)]))).toEqual({
      OPEN: "OPEN", SC: "SC", ST: "ST", OBC: "OBC", SEBC: "OBC", SBC: "SBC", VJ: "VJNT", NT_B: "VJNT", NT_C: "VJNT", NT_D: "VJNT", EWS: "EWS", TFWS: null, MINORITY: null, INSTITUTE: "INSTITUTE", MANAGEMENT: "MANAGEMENT", NRI: "NRI",
    });
  });

  it("the categories a college picks from follow its State, and a blank State is asked for first", () => {
    expect(categoriesOffered("Maharashtra")).toEqual([...SOCIAL_CATEGORIES]);
    expect(categoriesOffered(" maharashtra ")).toEqual([...SOCIAL_CATEGORIES]);
    expect(categoriesOffered("Karnataka")).toEqual(["GENERAL", "EWS", "SC", "ST", "OBC"]);
    for (const blank of ["", "  ", null, undefined]) expect(categoriesOffered(blank)).toBeNull();
  });

  it("what a record says: the college's codes and the old NT, anything else as not on record; EWS sets the record's own yes", () => {
    for (const c of [...SOCIAL_CATEGORIES, "NT"]) expect(recordedCategory(c)).toBe(c);
    for (const c of ["OPEN", "VJNT", "MANAGEMENT", "Sc", "", null, "hasOwnProperty"]) expect(recordedCategory(c)).toBeNull();
    // Every code a school's record can hold is one the college reads.
    for (const c of PUPIL_CATEGORIES) expect(recordedCategory(c)).toBe(c);
    expect(categoryOnRecord("EWS")).toEqual({ category: "EWS", ews: true });
    expect(categoryOnRecord("OBC")).toEqual({ category: "OBC" });
  });
});

describe("a round's seats by kind and share", () => {
  it("a share lies inside its kind: more shares than seats, or a word of no list, is refused", () => {
    const plan = { SC: 8, "SC/WOMEN": 2, "SC/DISABILITY": 1, OPEN: 30, NT_B: 2, NT_C: 3, SEBC: 6, OBC: 11, TFWS: 3, MINORITY: 4, MANAGEMENT: 5 };
    expect(seatPlanSchema.safeParse(plan).success).toBe(true);
    for (const bad of [{ SC: 1, "SC/WOMEN": 2 }, { SC: 2, "SC/WOMEN": 2, "SC/DEFENCE": 1 }, { "SC/WOMEN": 1 }, { VJNT: 3 }, { "SC/GIRLS": 0, SC: 1 }, { "SC/WOMEN/X": 0, SC: 1 }, { SC: -1 }, { SC: 1.5 }]) expect([bad, seatPlanSchema.safeParse(bad).success]).toEqual([bad, false]);
    expect(oldSeatsOfPlan(plan)).toEqual({ SC: 8, OPEN: 30, VJNT: 5, OBC: 17, MANAGEMENT: 5 });
    expect(seatPlanLines(plan).map((l) => [l.kind, l.seats, l.shares])).toEqual([
      ["OPEN", 30, []], ["SC", 8, [{ share: "WOMEN", seats: 2 }, { share: "DISABILITY", seats: 1 }]], ["OBC", 11, []], ["SEBC", 6, []], ["NT_B", 2, []], ["NT_C", 3, []], ["TFWS", 3, []], ["MINORITY", 4, []], ["MANAGEMENT", 5, []],
    ]);
    expect(readSeatPlan(JSON.stringify(plan))).toEqual(plan);
    for (const none of [null, undefined, "", "{", "[1]", JSON.stringify({ SC: 1, "SC/WOMEN": 2 })]) expect(readSeatPlan(none)).toBeNull();
  });
});

describe("the CET Cell's own words, the two cells read apart", () => {
  const read = (category: string, seat = "") => Object.values(readAllotmentCells(category, seat));
  it("the category cell gives the student's category", () => {
    const table: Record<string, string | null> = {
      OPEN: "GENERAL", General: "GENERAL", GOPEN: "GENERAL", SC: "SC", ST: "ST", OBC: "OBC", SEBC: "SEBC", SBC: "SBC", EWS: "EWS", VJ: "VJ", "VJ/DT(A)": "VJ", "NT-A": "VJ",
      "NT 1": "NT_B", "NT 2": "NT_C", "NT 3": "NT_D", "VJ/DT-NT(A)": "VJ", "VJDTNT(A)": "VJ", "DT/VJ": "VJ", "NT 1 (NT-B)": "NT_B", "NT 2 (NT-C)": "NT_C", "NT 3 (NT-D)": "NT_D", "NT-B": "NT_B", "NT (C)": "NT_C", NTD: "NT_D", NT: null, MANAGEMENT: null, "": null, "something new": null, constructor: null,
    };
    for (const [cell, want] of Object.entries(table)) expect([cell, ...read(cell)]).toEqual([cell, want, null, null]);
  });
  it("the seat cell gives the seat and whom it was set aside for, and an unknown word leaves the seat for the office", () => {
    const table: Record<string, [string | null, string | null]> = {
      GOPENS: ["OPEN", null], GOPENH: ["OPEN", null], LOPENO: ["OPEN", "WOMEN"], GSCH: ["SC", null], LSCS: ["SC", "WOMEN"], GSTS: ["ST", null], GSTH: ["ST", null], GVJS: ["VJ", null], LVJH: ["VJ", "WOMEN"],
      GNT1S: ["NT_B", null], GNT2S: ["NT_C", null], LNT3H: ["NT_D", "WOMEN"], GOBCH: ["OBC", null], LOBCO: ["OBC", "WOMEN"], GSEBCH: ["SEBC", null], LSEBCS: ["SEBC", "WOMEN"],
      PWDOBCH: ["OBC", "DISABILITY"], PWDOPENS: ["OPEN", "DISABILITY"], DEFOPENS: ["OPEN", "DEFENCE"], DEFSCS: ["SC", "DEFENCE"], EWS: ["EWS", null], TFWS: ["TFWS", null], MI: ["MINORITY", null], AI: ["OPEN", null], ORPHAN: [null, "ORPHAN"],
      Management: ["MANAGEMENT", null], NRI: ["NRI", null], "Institute Level": ["INSTITUTE", null],
      // A code the list has and this does not read, the seats common to several groups among them: never guessed.
      PWDRSCS: [null, null], DEFROBCS: [null, null], GXYZS: [null, null], "": [null, null],
    };
    for (const [cell, [kind, share]] of Object.entries(table)) expect([cell, ...read("SC", cell)]).toEqual([cell, "SC", kind, share]);
  });
  it("the seat is never taken from the category; an EWS seat gives the category where the cell says open", () => {
    expect(read("SC", "GOPENS")).toEqual(["SC", "OPEN", null]);
    expect(read("SEBC", "")).toEqual(["SEBC", null, null]);
    expect(read("OPEN", "EWS")).toEqual(["EWS", "EWS", null]);
    expect(read("", "EWS")).toEqual([null, "EWS", null]);
  });
});

describe("the words, in three languages", () => {
  it("every category, seat and share has its own words, and a blank says it is not on record", () => {
    for (const locale of ["en", "hi", "mr"] as const) {
      const t = translator(locale);
      const categories = [...SOCIAL_CATEGORIES, "NT", null].map((c) => categoryWords(t, c));
      const seats = [...SEAT_KINDS, null].map((k) => seatWords(t, k));
      const shares = SEAT_SHARES.map((s) => shareWords(t, s));
      for (const list of [categories, seats, shares]) {
        expect(new Set(list).size).toBe(list.length);
        for (const word of list) expect(word).not.toMatch(/collegeOffice|[{}]|^\s*$/);
      }
      expect(shareWords(t, null)).toBe("");
    }
    const en = translator("en");
    expect(seatWords(en, "SC")).toBe("Reserved seat: Scheduled Caste");
    expect(categoryWords(en, "VJNT")).toBe("Category not on record");
  });
});

describe("the one writer of an enrolment", () => {
  const base = () => ({ schoolId: ids.college!, programmeId: ids.collegeWRITER!, yearOfEntry: 2026 });
  const bare = async (tag: string) => {
    const [m] = await students(tag, ids.collegeHUNDRED!, [{ category: "OPEN", quota: "CAP" }]);
    return m!;
  };

  it("works out the fee group and the quota as it makes the row, and refuses a row whose category is not known", async () => {
    const student = await bare("wa");
    expect(await refusal(inTx((tx) => createEnrolment(tx, { ...base(), studentMembershipId: student, round: null, category: null, seatKind: "OPEN", seatShare: null })))).toBe("collegeOffice.refuseCategoryFirst");
    expect(await refusal(inTx((tx) => createEnrolment(tx, { ...base(), studentMembershipId: student, round: null, category: "SC", seatKind: null, seatShare: null })))).toBe("collegeOffice.refuseCategoryFirst");
    const made = await inTx((tx) => createEnrolment(tx, { ...base(), studentMembershipId: student, round: { id: ids.cap!, kind: "CAP_1" }, category: "SC", seatKind: "OPEN", seatShare: "WOMEN" }));
    expect(made).toMatchObject({ feeGroup: "SC", quota: "CAP" });
    expect(await db.programmeEnrolment.findUniqueOrThrow({ where: { id: made.id } })).toMatchObject({ category: "SC", quota: "CAP", seatKind: "OPEN", seatShare: "WOMEN", roundId: ids.cap, placedAt: null, yearOfEntry: 2026, status: "ACTIVE" });
  }, 60_000);

  it("an application made before the seat was asked keeps the fee it was offered at; a management seat needs no category; one filled in says when", async () => {
    const [old, managed, offered] = [await bare("wb"), await bare("wc"), await bare("wd")];
    const row = async (id: string) => db.programmeEnrolment.findUniqueOrThrow({ where: { id }, select: { category: true, quota: true, seatKind: true, seatShare: true, placedAt: true } });
    const a = await inTx((tx) => createEnrolment(tx, { ...base(), studentMembershipId: old, round: { id: ids.merit!, kind: "MERIT" }, category: null, seatKind: null, seatShare: "WOMEN", feeGroup: "OBC", quota: "CAP" }));
    expect(await row(a.id)).toEqual({ category: "OBC", quota: "CAP", seatKind: null, seatShare: null, placedAt: null });
    const b = await inTx((tx) => createEnrolment(tx, { ...base(), studentMembershipId: managed, round: null, category: null, seatKind: "MANAGEMENT", seatShare: null, filledIn: true }));
    expect(await row(b.id)).toMatchObject({ category: "MANAGEMENT", quota: "MANAGEMENT", seatKind: "MANAGEMENT", placedAt: expect.any(Date) });
    const c = await inTx((tx) => createEnrolment(tx, { ...base(), studentMembershipId: offered, round: null, category: "SC", seatKind: "SC", seatShare: null, feeGroup: "OPEN", quota: "CAP" }));
    expect(await row(c.id)).toMatchObject({ category: "OPEN", quota: "CAP", seatKind: "SC" });
  }, 60_000);

  it("a corrected seat is written on the enrolment and on its application together, and the fee group stays", async () => {
    const student = await bare("we");
    const made = await inTx((tx) => createEnrolment(tx, { ...base(), studentMembershipId: student, round: { id: ids.cap!, kind: "CAP_1" }, category: "SC", seatKind: "SC", seatShare: null }));
    const app = await db.collegeApplication.create({ data: { schoolId: ids.college!, roundId: ids.cap!, programmeId: ids.collegeWRITER!, number: 9100, applicantName: "ZZ Gap base admitted", category: "SC", quota: "CAP", status: "ADMITTED", seatKind: "SC", admittedMembershipId: student }, select: { id: true } });
    const where = { schoolId: ids.college!, studentMembershipId: student, programmeId: ids.collegeWRITER! };
    const both = async () => {
      const pick = { category: true, quota: true, seatKind: true, seatShare: true } as const;
      return [await db.programmeEnrolment.findUniqueOrThrow({ where: { id: made.id }, select: pick }), await db.collegeApplication.findUniqueOrThrow({ where: { id: app.id }, select: pick })];
    };
    expect(await inTx((tx) => setEnrolmentSeat(tx, { ...where, seatKind: "OPEN", seatShare: "ORPHAN" }))).toEqual({ id: made.id, changed: true });
    const open = { category: "SC", quota: "CAP", seatKind: "OPEN", seatShare: "ORPHAN" };
    expect(await both()).toEqual([open, open]);
    const { placedAt } = await db.programmeEnrolment.findUniqueOrThrow({ where: { id: made.id }, select: { placedAt: true } });
    expect(placedAt).not.toBeNull();
    // The same seat again writes nothing, the day it was filled in included.
    expect(await inTx((tx) => setEnrolmentSeat(tx, { ...where, seatKind: "OPEN", seatShare: "ORPHAN" }))).toEqual({ id: made.id, changed: false });
    expect((await db.programmeEnrolment.findUniqueOrThrow({ where: { id: made.id }, select: { placedAt: true } })).placedAt).toEqual(placedAt);
    await inTx((tx) => setEnrolmentSeat(tx, { ...where, seatKind: "MANAGEMENT", seatShare: null }));
    const managed = { category: "SC", quota: "MANAGEMENT", seatKind: "MANAGEMENT", seatShare: null };
    expect(await both()).toEqual([managed, managed]);
    await inTx((tx) => setEnrolmentSeat(tx, { ...where, seatKind: "NT_B", seatShare: null }));
    const back = { category: "SC", quota: "CAP", seatKind: "NT_B", seatShare: null };
    expect(await both()).toEqual([back, back]);
  }, 60_000);

  it("a student, a programme or an enrolment of another college is not found, and nothing is written", async () => {
    const student = await bare("wf");
    const count = () => db.programmeEnrolment.count({ where: { schoolId: { in: schools } } });
    const before = await count();
    const line = { studentMembershipId: student, round: null, category: "SC", seatKind: "OPEN" as const, seatShare: null };
    expect(await refusal(inTx((tx) => createEnrolment(tx, { ...base(), ...line, schoolId: ids.other!, programmeId: ids.otherWRITER! })))).toBe("collegeOffice.notFound");
    expect(await refusal(inTx((tx) => createEnrolment(tx, { ...base(), ...line, programmeId: ids.otherWRITER! })))).toBe("collegeOffice.notFound");
    expect(await refusal(inTx((tx) => setEnrolmentSeat(tx, { schoolId: ids.other!, studentMembershipId: student, programmeId: ids.collegeHUNDRED!, seatKind: "OPEN", seatShare: null })))).toBe("collegeOffice.refuseNoEnrolment");
    expect(await refusal(inTx((tx) => setEnrolmentSeat(tx, { schoolId: ids.college!, studentMembershipId: student, programmeId: ids.collegeWRITER!, seatKind: "OPEN", seatShare: null })))).toBe("collegeOffice.refuseNoEnrolment");
    expect(await count()).toBe(before);
  }, 60_000);

  it("no other file writes a seat or a fee group on an enrolment", () => {
    const files = (dir: string): string[] => readdirSync(dir).flatMap((f) => (statSync(join(dir, f)).isDirectory() ? files(join(dir, f)) : /\.tsx?$/.test(f) ? [join(dir, f)] : []));
    const src = join(process.cwd(), "src");
    const makers = files(src).filter((f) => /programmeEnrolment\.(create|createMany|upsert)\(/.test(readFileSync(f, "utf8"))).map((f) => f.slice(src.length + 1));
    // college-admissions.ts still makes its own row until the admission piece moves it to createEnrolment.
    expect(makers.filter((f) => f !== "lib/college-admissions.ts")).toEqual(["lib/programme-enrolment.ts"]);
    const updates = files(src).flatMap((f) => [...readFileSync(f, "utf8").matchAll(/programmeEnrolment\.(?:update|updateMany)\([^\n]*/g)].map((m) => ({ f: f.slice(src.length + 1), line: m[0] })));
    for (const u of updates) if (u.f !== "lib/programme-enrolment.ts") expect([u.f, /\bdata: \{[^\n]*\b(category|seatKind|seatShare|quota)\b/.test(u.line)]).toEqual([u.f, false]);
  });
});

describe("what a scheme gives one student", () => {
  const facts = (f: Partial<ScholarshipFacts>): ScholarshipFacts => ({ category: "EWS", feeGroup: "EWS", income: 500_000, gender: "F", professional: true, stateSeat: true, ...f });
  it("the State's concession of 8 July 2024: on Rs 1,00,000 of tuition a girl of the weaker section owes none and a boy half", () => {
    const share = (f: Partial<ScholarshipFacts>) => (100_000 * scholarshipTerms("RSM_FEE_SCHOLARSHIP_50", facts(f)).percent) / 100;
    expect(share({})).toBe(100_000);
    expect(share({ gender: "M" })).toBe(50_000);
    expect(scholarshipTerms("RSM_FEE_SCHOLARSHIP_50", facts({}))).toEqual({ open: true, percent: 100, heads: ["TUITION", "EXAM"], missing: [] });
    expect(scholarshipTerms("OBC_POST_MATRIC", facts({ category: "SEBC", feeGroup: "OBC", gender: "M" }))).toEqual({ open: true, percent: 50, heads: ["TUITION"], missing: [] });
    // Outside it: not professional, not a State seat, above the income, or an open student.
    for (const out of [{ professional: false }, { stateSeat: false }, { category: "GENERAL", feeGroup: "OPEN" }]) expect(scholarshipTerms("RSM_FEE_SCHOLARSHIP_50", facts(out)).percent).toBe(50);
    expect(scholarshipTerms("RSM_FEE_SCHOLARSHIP_50", facts({ income: 800_001 }))).toMatchObject({ open: false, percent: 0 });
    expect(scholarshipTerms("OBC_POST_MATRIC", facts({ category: "OBC", feeGroup: "OBC", professional: false }))).toMatchObject({ open: false, percent: 0 });
  });
  it("a fact not on record is named and the lower share is used", () => {
    expect(scholarshipTerms("RSM_FEE_SCHOLARSHIP_50", facts({ gender: null }))).toMatchObject({ open: true, percent: 50, missing: ["gender"] });
    expect(scholarshipTerms("RSM_FEE_SCHOLARSHIP_50", facts({ stateSeat: null }))).toMatchObject({ open: true, percent: 50, missing: ["stateSeat"] });
    // A boy who is not on a professional course has the same half either way, on more heads.
    expect(scholarshipTerms("GOI_POST_MATRIC_SC", facts({ category: "SC", feeGroup: "SC", income: null }))).toMatchObject({ open: true, percent: 100, missing: ["income"] });
    expect(scholarshipTerms("GOI_POST_MATRIC_SC", facts({ category: null, feeGroup: "SC", income: 200_000, gender: null, professional: null, stateSeat: null }))).toMatchObject({ open: true, percent: 100, missing: ["category"] });
    expect(scholarshipTerms("GOI_POST_MATRIC_SC", facts({ category: null, feeGroup: null }))).toEqual({ open: false, percent: 0, heads: [], missing: ["category"] });
  });
  it("a management, institute or NRI fee group is outside every scheme limited to groups, and with every fact known each scheme is as its row says", () => {
    for (const scheme of SCHOLARSHIP_SCHEMES) {
      const row = SCHOLARSHIP_SCHEME_TABLE[scheme];
      for (const feeGroup of ["MANAGEMENT", "INSTITUTE", "NRI"]) if (row.categories) expect(scholarshipTerms(scheme, facts({ category: "SC", feeGroup, income: 0 })).open).toBe(false);
      for (const category of [...SOCIAL_CATEGORIES, "NT"] as const) {
        const group = FEE_GROUP_OF_CATEGORY[category];
        const terms = scholarshipTerms(scheme, facts({ category, feeGroup: group, income: 1, professional: false }));
        expect([scheme, category, terms.open, terms.percent, terms.missing]).toEqual([scheme, category, !row.categories || (row.categories as readonly string[]).includes(group), !row.categories || (row.categories as readonly string[]).includes(group) ? row.coversPercent : 0, []]);
      }
    }
  });
});

describe("the contracts: a phone in use sends and reads what it always did", () => {
  it("each body as an installed phone sends it parses to itself, with no new key", () => {
    const round = { intakeYear: 2026, kind: "CAP_1", name: "CAP 1", opensOn: "2026-06-01", closesOn: "2026-07-01", seats: { OPEN: 30, SC: 8 } };
    expect(admissionRoundSaveSchema.parse(round)).toEqual(round);
    const application = { roundId: "r1", applicantName: "Asha Patil", category: "SC", quota: "CAP" };
    expect(collegeApplicationCreateSchema.parse(application)).toEqual(application);
    expect(collegeAdmitBodySchema.parse({ prn: "P1" })).toEqual({ prn: "P1" });
    expect(pupilRecordSaveSchema.parse({ category: "NT" })).toEqual({ category: "NT" });
    const settings = { loadMinHours: 14, loadMaxHours: 18, studentsPerFaculty: 20, menteesPerMentor: 20 };
    expect(academicsSettingsSchema.parse(settings)).toEqual(settings);
    expect(collegeLeavingBodySchema.parse({ leftOn: "2026-12-01", reason: "LEFT" })).toEqual({ leftOn: "2026-12-01", reason: "LEFT" });
    const activity = activitySaveSchema.parse({ kind: "EXTENSION", title: "Tree planting", at: "2026-08-15" });
    expect(Object.keys(activity)).not.toEqual(expect.arrayContaining(["mark"]));
    const vacancy = { roundId: "r", programmeId: null, rows: [], totals: { seats: 0, admitted: 0, vacant: 0 } };
    expect(vacancyReportSchema.parse(vacancy)).toEqual(vacancy);
  });
  it("the new lists stand apart from the old ones", () => {
    expect(PUPIL_CATEGORIES).toEqual(["GENERAL", "SC", "ST", "OBC", "VJ", "NT", "SBC"]);
    expect(COLLEGE_CATEGORIES).toEqual(["OPEN", "SC", "ST", "OBC", "VJNT", "SBC", "EWS", "NRI", "INSTITUTE", "MANAGEMENT"]);
    expect(pupilRecordSaveSchema.safeParse({ category: "SEBC" }).success).toBe(false);
    expect(pupilRecordSaveSchema.safeParse({ socialCategory: "SEBC" }).success).toBe(true);
    expect(FACULTY_APPOINTMENTS).not.toContain("PART_TIME");
    expect(FACULTY_APPOINTMENTS_EXACT).toContain("PART_TIME");
    expect(WORKSHEET_KINDS).not.toContain(TEACHERS_COUNTED_KIND);
    // The council's own bands belong to its lists of 2023: the older lists are read as they always were.
    expect(Object.keys(NAAC_SCALES)).toEqual(["AFFILIATED_2023", "AUTONOMOUS_2023"]);
    // Written twice, as the college's file cannot import the office's: the two lists are held to be one.
    for (const conduct of LEAVING_CONDUCTS) expect(collegeLeavingBodySchema.parse({ leftOn: "2026-12-01", reason: "LEFT", conduct }).conduct).toBe(conduct);
    expect(collegeLeavingBodySchema.safeParse({ leftOn: "2026-12-01", reason: "LEFT", conduct: "BAD" }).success).toBe(false);
    expect(collegeApplicationSeatBodySchema.safeParse({ socialCategory: "SC", seatKind: "OPEN", seatShare: "WOMEN" }).success).toBe(true);
  });
  it("the quality cell's figures: nothing at all is refused, a tick needs its document or link and a code of its own list", () => {
    expect(iqacInputsSaveSchema.safeParse({ values: [] }).success).toBe(false);
    const tick = { list: "FEEDBACK", code: "ANALYSED", on: true, link: "https://college.example/feedback" };
    expect(iqacInputsSaveSchema.safeParse({ values: [], options: [tick] }).success).toBe(true);
    for (const bad of [{ ...tick, link: null }, { ...tick, code: "ENERGY" }, { ...tick, link: "http://college.example" }]) expect(iqacInputsSaveSchema.safeParse({ values: [], options: [bad] }).success).toBe(false);
    expect(iqacInputsSaveSchema.safeParse({ values: [], options: [{ ...tick, link: null, on: false }] }).success).toBe(true);
    expect(Object.keys(IQAC_OPTION_LISTS)).toEqual(["FEEDBACK", "RULES", "QUALITY", "EGOVERNANCE", "GREEN", "GREEN_ENERGY", "GREEN_WATER", "GREEN_GROUNDS", "GREEN_ACCESS"]);
  });
  it("a regulator's notice opens no later than it closes", () => {
    const notice = { code: regulatorDeadlineCodeSchema.options[0], year: 2026, opensOn: "2026-11-01", closesOn: "2027-01-10" };
    expect(regulatorNoticeSaveSchema.parse(notice)).toEqual({ ...notice, note: "" });
    expect(regulatorNoticeSaveSchema.safeParse({ ...notice, opensOn: "2027-02-01" }).success).toBe(false);
  });
});
