/**
 * A SAVE OF A PUPIL'S RECORD THAT SENDS BACK THE NUMBER THE ACCOUNT HOLDS WRITES NOTHING OF THE PEN
 * (src/lib/pupil-records.ts savePupilRecord; src/lib/pen-changes.ts). A save of the pupil's record that sends back the
 * number the account holds writes nothing of the PEN: the record's copy stays as it stands, and a decision on a change
 * that is applied while such a save runs stands as it was applied. A blank where the account holds none still clears the
 * number the school's record holds.
 *
 * As the database's owner (tests/setup.ts). In the second case the decision is the product's own (decidePenChange), given
 * by the school's head while the save is between its read of the account and its write of the record: the record's write
 * is stood in for by a function that first has the decision given and then writes as the save asked. A ZZ school marked
 * as a test fixture and checked by the operator, and ZZ-named @test.invalid accounts of this suite's own, removed
 * afterwards.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { PrismaClient } from "@prisma/client";
import { db as appDb } from "@/lib/db";
import { decidePenChange } from "@/lib/pen-changes";
import { savePupilRecord } from "@/lib/pupil-records";
import type { ActiveContext } from "@/lib/session";

const db = new PrismaClient();
const STAMP = Date.now();
const TAIL = String(STAMP).slice(-9);
const PREFIX = `ZZ Copy Writers ${STAMP.toString(36)}`;
const MAIL = (who: string) => `zz-copy-writers-${who}-${STAMP}@test.invalid`;
/** An eleven-digit number of this run's own, in the form of a PEN. */
const PEN = (n: number) => `${TAIL}${String(n).padStart(2, "0")}`;
const ids: Record<string, string> = {};
const seat: Record<string, string> = {};
const people: string[] = [];

const prefs = { theme: "system", contrast: "normal", font: "default", motion: "full", locale: "en", channels: { push: false, email: false }, quietHours: null };
const ctx = (tag: string, role: string): ActiveContext =>
  ({ sessionId: "test-session", membershipId: seat[tag]!, schoolId: ids.school!, role, user: { id: ids[tag]!, name: `${PREFIX} ${tag}`, preferredName: null, email: null, avatarKey: null, isMinor: false, isSuperuser: false, isAppAdmin: false, prefs } }) as ActiveContext;

/** A person of the suite's own with a place at its school; a pupil's account holds `onAccount`, and the record `onRecord`. */
async function person(tag: string, role: string, pens: { onAccount?: string; onRecord?: string } = {}): Promise<void> {
  ids[tag] = (await db.user.create({ data: { name: `${PREFIX} ${tag}`, email: MAIL(tag.toLowerCase()), prefs: "{}", isTestFixture: true, penNumber: pens.onAccount ?? null }, select: { id: true } })).id;
  people.push(ids[tag]!);
  seat[tag] = (await db.membership.create({ data: { userId: ids[tag]!, schoolId: ids.school!, role, status: "ACTIVE" }, select: { id: true } })).id;
  if (role === "STUDENT") await db.pupilRecord.create({ data: { schoolId: ids.school!, studentMembershipId: seat[tag]!, penNumber: pens.onRecord ?? null } });
}
/** What stands where for a pupil: the account's PEN, the record's copy and the father's name the save wrote. */
async function standsFor(tag: string) {
  const account = (await db.user.findUniqueOrThrow({ where: { id: ids[tag]! }, select: { penNumber: true } })).penNumber;
  const record = await db.pupilRecord.findUniqueOrThrow({ where: { studentMembershipId: seat[tag]! }, select: { penNumber: true, fatherName: true } });
  return { account, copy: record.penNumber, father: record.fatherName };
}

beforeAll(async () => {
  ids.school = (await db.school.create({ data: { isTestFixture: true, name: `${PREFIX} School`, slug: `zz-copy-writers-${STAMP}`, code: `ZCW${TAIL}`, contactEmail: MAIL("school"), timezone: "Asia/Kolkata", verifiedAt: new Date() }, select: { id: true } })).id;
  await person("Office", "ADMIN");
  await person("Head", "PRINCIPAL");
  // A pupil whose account holds a PEN that the school's record does not hold.
  await person("Plain", "STUDENT", { onAccount: PEN(51) });
  // A pupil whose account and record hold a PEN, with an ask to remove it that waits for the head alone.
  await person("Asked", "STUDENT", { onAccount: PEN(52), onRecord: PEN(52) });
  ids.request = (await db.penChangeRequest.create({ data: { schoolId: ids.school!, studentMembershipId: seat.Asked!, fromPen: PEN(52), toPen: null, reason: "ZZ entered for another pupil", requestedByUserId: ids.Office!, guardianWaived: true }, select: { id: true } })).id;
  // A pupil whose record holds a PEN that the account does not hold.
  await person("Kept", "STUDENT", { onRecord: PEN(53) });
});

afterAll(async () => {
  const schools = [ids.school].filter((id): id is string => Boolean(id));
  await db.auditLog.deleteMany({ where: { OR: [{ schoolId: { in: schools } }, { actorUserId: { in: people } }, { targetId: { in: people } }] } });
  await db.notification.deleteMany({ where: { OR: [{ userId: { in: people } }, { schoolId: { in: schools } }] } });
  await db.penChangeRequest.deleteMany({ where: { schoolId: { in: schools } } });
  await db.pupilRecord.deleteMany({ where: { schoolId: { in: schools } } });
  await db.membership.deleteMany({ where: { schoolId: { in: schools } } });
  await db.school.deleteMany({ where: { id: { in: schools } } });
  await db.user.deleteMany({ where: { id: { in: people } } });
  await db.$disconnect();
});

describe("the school's copy of a pupil's PEN is written by the first entry and by the decision on a change", () => {
  it("a save that sends back the number the account holds writes nothing of the PEN: the record's copy stays as it stands, and the rest of the save is written", async () => {
    await savePupilRecord(ctx("Office", "ADMIN"), seat.Plain!, { penNumber: PEN(51), fatherName: "ZZ Mohan" });
    expect(await standsFor("Plain")).toEqual({ account: PEN(51), copy: null, father: "ZZ Mohan" });
  });

  it("a decision on a change of PEN that is applied while such a save runs stands as it was applied: the account and the record's copy are as the decision wrote them, and the rest of the save is written", async () => {
    const write = appDb.pupilRecord.upsert.bind(appDb.pupilRecord);
    let decided: { status?: string } | null = null;
    // The record's write, stood in for: the head's yes is given first, and then the record is written as the save asked.
    const seam = vi.spyOn(appDb.pupilRecord, "upsert").mockImplementation(((args: unknown) =>
      (async () => {
        decided = await decidePenChange(ctx("Head", "PRINCIPAL"), ids.request!, { approve: true });
        return write(args as never);
      })()) as never);
    try {
      await savePupilRecord(ctx("Office", "ADMIN"), seat.Asked!, { penNumber: PEN(52), fatherName: "ZZ Mohan" });
    } finally {
      seam.mockImplementation(write as never);
    }
    expect(decided, "the decision, given while the save ran").toMatchObject({ status: "APPLIED" });
    expect(await standsFor("Asked")).toEqual({ account: null, copy: null, father: "ZZ Mohan" });
  });

  it("a blank where the account holds none clears the number the school's record holds (a guard)", async () => {
    await savePupilRecord(ctx("Office", "ADMIN"), seat.Kept!, { penNumber: "", fatherName: "ZZ Mohan" });
    expect(await standsFor("Kept")).toEqual({ account: null, copy: null, father: "ZZ Mohan" });
  });
});
