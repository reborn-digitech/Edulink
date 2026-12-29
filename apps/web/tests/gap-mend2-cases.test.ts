/**
 * A request to correct a closed internal mark, asked under an account that its teacher has since joined into another: the
 * request, its answer and a second press are the same person's (lib/internal-corrections.ts), as on a case of unfair
 * means (tests/gap-hall.test.ts). A ZZ college of this suite's own (tag "GapMendCases"), removed afterwards.
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { askInternalCorrection, decideInternalCorrection, internalCorrections } from "@/lib/internal-corrections";
import type { ActiveContext } from "@/lib/session";
import { db, makeCollege, type College } from "./ta-college-exam-cell-fixture";

let c: College;
const p = {} as Record<"teacher" | "hod", ActiveContext>;
const user = async (name: string, mergedIntoUserId?: string) => (await db.user.create({ data: { name: `ZZ Mend ${name}`, email: `zz-gap-mendcases-${name}-${c.stamp}@test.invalid`, mergedIntoUserId }, select: { id: true } })).id;

beforeAll(async () => {
  c = await makeCollege("GapMendCases", { students: 1 });
  for (const [name, role] of [["teacher", "FACULTY"], ["hod", "HOD"]] as const) {
    const id = await user(name);
    const membershipId = (await db.membership.create({ data: { userId: id, schoolId: c.id, role, status: "ACTIVE" }, select: { id: true } })).id;
    p[name] = { ...c.ctx("ctrl"), role, membershipId, user: { ...c.ctx("ctrl").user, id, name: `ZZ Mend ${name}` } } as ActiveContext;
  }
  const { departmentId } = await db.programme.findUniqueOrThrow({ where: { id: c.programmeId }, select: { departmentId: true } });
  await db.department.update({ where: { id: departmentId }, data: { hodMembershipId: p.hod.membershipId } });
  await db.departmentFaculty.create({ data: { schoolId: c.id, membershipId: p.teacher.membershipId!, departmentId } });
  await db.internalLock.deleteMany({ where: { schoolId: c.id } });
  await db.courseOffering.update({ where: { id: c.o1 }, data: { facultyMembershipId: p.teacher.membershipId } });
  await db.courseRegistration.create({ data: { schoolId: c.id, termId: c.term, offeringId: c.o1, studentMembershipId: c.students[0]!, kind: "CORE", status: "REGISTERED" } });
}, 120_000);
afterAll(async () => {
  if (c) await c.drop();
  await db.$disconnect();
}, 120_000);

it("asked and answered under accounts joined since: one request, the notice reaches the account of today, a second answer changes nothing", async () => {
  const test = (await db.internalComponent.create({ data: { schoolId: c.id, offeringId: c.o1, name: "ZZ Test", kind: "UNIT_TEST", maxMarks: 30, weight: 30, releasedAt: new Date() }, select: { id: true } })).id;
  await db.internalMark.create({ data: { schoolId: c.id, componentId: test, studentMembershipId: c.students[0]!, marksTenths: 120, enteredByUserId: p.teacher.user.id } });
  const ask = () => askInternalCorrection(p.teacher, { componentId: test, studentMembershipId: c.students[0]!, marks: 21, reason: "ZZ the answer book says 21" });
  const { id } = await ask();
  const before = await user("before", p.teacher.user.id);
  await db.internalCorrection.update({ where: { id }, data: { askedByUserId: before } });
  expect((await ask()).id).toBe(id);
  expect((await internalCorrections(p.teacher)).items.map((i) => [i.id, i.canWithdraw]), "the teacher's own list").toEqual([[id, true]]);
  const refuse = () => decideInternalCorrection(p.hod, id, { approve: false, note: "ZZ the book says 12" });
  expect(await refuse()).toEqual({ changed: true });
  const told = (userId: string) => db.notification.count({ where: { userId, titleKey: "academics.notifyCorrectionRefused" } });
  expect([await told(p.teacher.user.id), await told(before)]).toEqual([1, 0]);
  await db.internalCorrection.update({ where: { id }, data: { decidedByUserId: await user("hodbefore", p.hod.user.id) } });
  expect(await refuse()).toEqual({ changed: false });
}, 60_000);
