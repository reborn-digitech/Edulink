/**
 * CSV INTAKE AND THE ADMISSION DATE (R-61 Q1, the owner's decision of 10
 * October 2026): a row that carries no admission date writes NONE — not
 * today's — so the mid-year instalment rule (fees.ts regenerateDemands: an
 * instalment due before the admission date falls due on it) stays off for a
 * pupil the list did not date, and the office fills the day on the record.
 * A row that carries one puts it on the record, and the rule then applies.
 * The intake's summary says how many rows carried none.
 *
 * AN ADMISSION DATE BEFORE 1900 IS REFUSED, by the date of birth's own floor
 * (src/lib/birthdate-rules.ts): by parseIntakeCsv, which asks the year as it
 * was typed, and by admitPupils for a row handed to it directly, each with
 * the admission date's own sentence and with nothing made for the row;
 * 1 January 1900 is taken. The date key parseIntakeDate answers holds its
 * year in four digits. An admission date that does not read, or lies after
 * today, is answered in a sentence that names the admission date.
 *
 * At a ZZ school of this suite's own, through admitPupils and assignPlansAs.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import { admitPupils } from "@/lib/intake";
import { parseIntakeCsv, parseIntakeDate } from "@/lib/csv";
import { assignPlansAs, DEMAND_ORDER } from "@/lib/fees";
import { addDaysToKey, todayKey } from "@/lib/dates";
import type { ActiveContext } from "@/lib/session";

const db = new PrismaClient();
const STAMP = Date.now();
const SUFFIX = String(STAMP).slice(-6);
const TZ = "Asia/Kolkata";
const TODAY = todayKey(TZ);
const day = (key: string) => new Date(`${key}T00:00:00.000Z`);
const ids = { school: "", admin: "", adminMembership: "", year: "", structure: "" };

function ctx(): ActiveContext {
  return {
    sessionId: "test",
    membershipId: ids.adminMembership,
    schoolId: ids.school,
    role: "ADMIN",
    user: { id: ids.admin, name: "ZZ Intake Admin", preferredName: null, email: null, avatarKey: null, isMinor: false, isSuperuser: false, isAppAdmin: false, prefs: { theme: "system", contrast: "normal", font: "default", motion: "full", locale: "en", channels: { push: false, email: false }, quietHours: null } },
  };
}

beforeAll(async () => {
  ids.school = (await db.school.create({ data: { name: `ZZ IntakeDate ${STAMP}`, slug: `zz-intake-date-${STAMP}`, code: `ZID${SUFFIX}`, contactEmail: `zz-intake-date-${STAMP}@test.invalid`, timezone: TZ, locale: "en", verifiedAt: new Date() }, select: { id: true } })).id;
  ids.admin = (await db.user.create({ data: { name: "ZZ IntakeDate Admin", email: `zz-intake-date-admin-${STAMP}@test.invalid` }, select: { id: true } })).id;
  ids.adminMembership = (await db.membership.create({ data: { userId: ids.admin, schoolId: ids.school, role: "ADMIN", status: "ACTIVE" }, select: { id: true } })).id;
  await db.class.create({ data: { schoolId: ids.school, name: "ZZ Intake 3A", gradeLevel: "3", joinCode: `ZID3${SUFFIX}` } });
  ids.year = (await db.academicYear.create({ data: { schoolId: ids.school, name: "ZZ 2026–27", startDate: day(addDaysToKey(TODAY, -120)), endDate: day(addDaysToKey(TODAY, 240)), isCurrent: true }, select: { id: true } })).id;
  const head = await db.feeHead.create({ data: { schoolId: ids.school, name: "ZZ Tuition", code: "TUI", kind: "TUITION" }, select: { id: true } });
  ids.structure = (await db.feeStructure.create({ data: { schoolId: ids.school, academicYearId: ids.year, name: "ZZ Grade 3 fees", gradeLevel: "3", publishedAt: new Date() }, select: { id: true } })).id;
  await db.feeInstalment.create({ data: { schoolId: ids.school, structureId: ids.structure, label: "ZZ Term 1", sortOrder: 0, dueDate: day(addDaysToKey(TODAY, -80)), lines: { create: [{ schoolId: ids.school, headId: head.id, amountPaise: 15_000_00 }] } } });
  await db.feeInstalment.create({ data: { schoolId: ids.school, structureId: ids.structure, label: "ZZ Term 2", sortOrder: 1, dueDate: day(addDaysToKey(TODAY, 70)), lines: { create: [{ schoolId: ids.school, headId: head.id, amountPaise: 12_500_00 }] } } });
});

afterAll(async () => {
  await db.school.delete({ where: { id: ids.school } }).catch(() => undefined);
  await db.user.deleteMany({ where: { OR: [{ email: { contains: `-${STAMP}@test.invalid` } }, { name: { startsWith: `ZZ IntakeDate ${SUFFIX}` } }] } });
  await db.$disconnect();
});

describe("a row without an admission date writes none (R-61 Q1)", () => {
  it("leaves the record's admission date null (no record at all without a PEN), counts the row in the summary, and the fee plan keeps the structure's days", async () => {
    const csv = `name,date of birth,class,admission date\nZZ IntakeDate ${SUFFIX} Undated,14/06/2019,ZZ Intake 3A,\nZZ IntakeDate ${SUFFIX} Dated,02/11/2019,ZZ Intake 3A,${addDaysToKey(TODAY, -10).split("-").reverse().join("/")}\n`;
    const parsed = parseIntakeCsv(csv, TODAY);
    expect(parsed.problems).toEqual([]);
    expect(parsed.valid.map((r) => r.admissionDateKey)).toEqual([null, addDaysToKey(TODAY, -10)]);

    const result = await admitPupils(ctx(), parsed.valid, { locale: "en" });
    expect(result.admitted).toBe(2);
    expect(result.withoutAdmissionDate).toBe(1);

    const undated = await db.membership.findFirstOrThrow({ where: { schoolId: ids.school, role: "STUDENT", user: { name: `ZZ IntakeDate ${SUFFIX} Undated` } }, select: { id: true, pupilRecord: { select: { admissionDate: true } } } });
    const dated = await db.membership.findFirstOrThrow({ where: { schoolId: ids.school, role: "STUDENT", user: { name: `ZZ IntakeDate ${SUFFIX} Dated` } }, select: { id: true, pupilRecord: { select: { admissionDate: true } } } });
    expect(undated.pupilRecord?.admissionDate ?? null).toBeNull();
    expect(dated.pupilRecord?.admissionDate?.toISOString().slice(0, 10)).toBe(addDaysToKey(TODAY, -10));

    // The mid-year rule stays off for the undated pupil: Term 1 keeps its day, eighty days back; the dated pupil's Term 1 moves to their admission day.
    await assignPlansAs({ schoolId: ids.school, userId: ids.admin, role: "ADMIN", membershipId: ids.adminMembership }, { structureId: ids.structure, studentMembershipIds: [undated.id, dated.id] });
    const days = async (id: string) => (await db.feeDemand.findMany({ where: { studentMembershipId: id }, orderBy: DEMAND_ORDER, select: { dueDate: true } })).map((d) => d.dueDate.toISOString().slice(0, 10));
    expect(await days(undated.id)).toEqual([addDaysToKey(TODAY, -80), addDaysToKey(TODAY, 70)]);
    expect(await days(dated.id)).toEqual([addDaysToKey(TODAY, -10), addDaysToKey(TODAY, 70)]);
  }, 30_000);

  it("an unreadable or future admission date is a problem on the row, as a date of birth is", () => {
    const bad = parseIntakeCsv(`name,admission date\nZZ Someone,31/02/2026\n`, TODAY);
    expect(bad.valid).toEqual([]);
    expect(bad.problems[0]?.reasonKey).toBe("intake.badAdmissionDate");
    const ahead = parseIntakeCsv(`name,admission date\nZZ Someone,${addDaysToKey(TODAY, 5).split("-").reverse().join("/")}\n`, TODAY);
    expect(ahead.valid).toEqual([]);
    expect(ahead.problems[0]?.reasonKey).toBe("intake.admissionDateInFuture");
  });
});

/** What parseIntakeCsv answers a one-row list whose admission date is typed so: the problem's key, or "taken". */
function typed(admissionDate: string): string {
  const parsed = parseIntakeCsv(`name,admission date\nZZ Someone,${admissionDate}\n`, TODAY);
  return parsed.problems[0]?.reasonKey ?? (parsed.valid.length === 1 ? "taken" : "no row");
}
const ddmmyyyy = (key: string) => key.split("-").reverse().join("/");

/** A row as parseIntakeCsv makes it, for a pupil of this suite's class, its admission date's key put in by hand. */
function rowDated(tag: string, admissionDateKey: string) {
  const name = `ZZ IntakeDate ${SUFFIX} ${tag}`;
  const parsed = parseIntakeCsv(`name,date of birth,class\n${name},14/06/2019,ZZ Intake 3A\n`, TODAY);
  return { name, row: { ...parsed.valid[0]!, admissionDateKey } };
}

/** What admitPupils answers one row handed to it directly: the reason's key, or the status. */
async function handed(row: Parameters<typeof admitPupils>[1][number]): Promise<string> {
  const outcome = (await admitPupils(ctx(), [row], { locale: "en" })).outcomes[0]!;
  return outcome.reasonKey ?? outcome.status;
}

describe("an admission date before 1900 is refused, by the date of birth's own floor", () => {
  const BEFORE_1900 = "intake.admissionDateBefore1900";

  it("parseIntakeCsv refuses an admission date before 1900, typed 04/03/0999", () => expect(typed("04/03/0999")).toBe(BEFORE_1900));

  it("parseIntakeCsv refuses an admission date before 1900, typed 01/01/0100", () => expect(typed("01/01/0100")).toBe(BEFORE_1900));

  it("parseIntakeCsv refuses an admission date before 1900, typed 15/06/0199", () => expect(typed("15/06/0199")).toBe(BEFORE_1900));

  it("parseIntakeCsv refuses an admission date before 1900, typed 15/06/0201", () => expect(typed("15/06/0201")).toBe(BEFORE_1900));

  it("parseIntakeCsv refuses an admission date before 1900, typed 15/06/0300", () => expect(typed("15/06/0300")).toBe(BEFORE_1900));

  it("parseIntakeCsv refuses an admission date before 1900, typed 01/01/0099", () => expect(typed("01/01/0099")).toBe(BEFORE_1900));

  it("parseIntakeCsv refuses an admission date before 1900, typed 01/01/1850", () => expect(typed("01/01/1850")).toBe(BEFORE_1900));

  it("parseIntakeCsv refuses an admission date before 1900, typed 31/12/1899", () => expect(typed("31/12/1899")).toBe(BEFORE_1900));

  it("parseIntakeDate answers a date key whose year stands in four digits", () => {
    expect([parseIntakeDate("04/03/0999"), parseIntakeDate("01/01/0100")]).toEqual(["0999-03-04", "0100-01-01"]);
  });

  it("parseIntakeCsv takes an admission date of 01/01/1900, and one of last month (a guard)", () => {
    expect([typed("01/01/1900"), typed(ddmmyyyy(addDaysToKey(TODAY, -30)))]).toEqual(["taken", "taken"]);
  });

  it("admitPupils skips a row whose admission date is before 1900, with the sentence, and makes nothing for it", async () => {
    const { name, row } = rowDated("Before", "1899-12-31");
    expect(await handed(row)).toBe(BEFORE_1900);
    expect(await db.user.count({ where: { name } }), "the accounts made for the row").toBe(0);
  }, 30_000);

  it("admitPupils admits a row whose admission date is 1 January 1900, the day on its record (a guard)", async () => {
    const { name, row } = rowDated("First day", "1900-01-01");
    expect(await handed(row)).toBe("admitted");
    const pupil = await db.membership.findFirstOrThrow({ where: { schoolId: ids.school, role: "STUDENT", user: { name } }, select: { pupilRecord: { select: { admissionDate: true } } } });
    expect(pupil.pupilRecord?.admissionDate?.toISOString().slice(0, 10), "the day on the record").toBe("1900-01-01");
  }, 30_000);
});

describe("an admission date that does not read, or lies after today, is answered in a sentence that names it", () => {
  it("parseIntakeCsv answers an admission date that does not read with the admission date's own sentence", () => expect(typed("31/02/2026")).toBe("intake.badAdmissionDate"));

  it("parseIntakeCsv answers an admission date after today with the admission date's own sentence", () => expect(typed(ddmmyyyy(addDaysToKey(TODAY, 5)))).toBe("intake.admissionDateInFuture"));
});
