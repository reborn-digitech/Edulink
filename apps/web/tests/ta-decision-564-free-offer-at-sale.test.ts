import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PrismaClient } from "@prisma/client";
import { PLATFORM_FEATURES, gigPaidGateSchema } from "@edulink/contracts";
import { en } from "@edulink/i18n/en";
import { hi } from "@edulink/i18n/hi";
import { mr } from "@edulink/i18n/mr";
import { bookSeat, consentToBooking, paidGate } from "@/lib/gig-sessions";
import { setFeaturesForTests } from "@/lib/platform-features";
import { setActivePlansForTests } from "@/lib/person-plans";
import { ENDPOINTS } from "@/lib/api-catalog";
import { PaidGateList } from "@/components/gigs/paid-gate";
import type { ActiveContext } from "@/lib/session";

// The server component is rendered here with the classic JSX runtime, which reads React from the global scope.
(globalThis as { React?: typeof React }).React = React;

/**
 * TA-564 (the owner's decision of 14 November 2026) made an expert's priced time sell only while the expert kept a free
 * one-to-one open, and the open offer and the period's free one-to-ones gated a price. The owner's decision of 16 December
 * 2026 ("2: price, drop rule", then "1: one-to-one times") dropped both: a mentoring session is a one-to-one, sold per
 * seat, and an expert charges once their identity is verified and their payout account linked. This suite, kept under its
 * old name, now holds that: a guardian books an expert's priced time and agrees to a pupil's ask for one with no free
 * offer of the expert's; nobody is told that sales stopped; the gate and its checklist name two conditions; the sentences
 * of the old rule are gone from the three dictionaries but the two notices already written still render; and the doors no
 * longer name it. Teachers' priced times are untouched, as before.
 *
 * As the database's owner (tests/setup.ts), on a stamped ZZ school of its own whose slots are written straight in, so
 * the gate's other conditions do not stand in the way; every row it makes is removed afterwards. Paid seats are switched
 * on for the run when they were off, and put back.
 */
const db = new PrismaClient();
const STAMP = Date.now();
const DAY = 24 * 3_600_000;
let schoolId = "";
let switchedOn = false;
const id: Record<string, string> = {};
const member: Record<string, string> = {};

const ctx = (key: string, role: ActiveContext["role"], school: string | null, minor = false): ActiveContext =>
  ({ sessionId: "test", membershipId: member[key] ?? null, schoolId: school, role, user: { id: id[key]!, name: `ZZ ${key}`, preferredName: null, email: `zz-564-${key}-${STAMP}@test.invalid`, avatarKey: null, isMinor: minor, isSuperuser: false, isAppAdmin: false } }) as ActiveContext;
const guardian = (key: string) => ctx(key, "PARENT", null);
const purpose = "ZZ What the pupil wants from this priced time.";

let n = 0;
/** A time of the provider's, written straight in: priced or free, `days` ahead. */
async function slot(provider: string, over: { kind?: "ONE_TO_ONE" | "WORKSHOP"; pricePaise?: number; days?: number; providerKind?: "EXPERT" | "TEACHER"; seats?: number } = {}) {
  n += 1;
  const startsAt = new Date(Date.now() + (over.days ?? 5) * DAY + n * 60_000);
  const kind = over.kind ?? "WORKSHOP";
  const teacher = over.providerKind === "TEACHER";
  return (
    await db.gigSlot.create({
      data: { providerUserId: id[provider]!, providerKind: over.providerKind ?? "EXPERT", teacherSchoolId: teacher ? schoolId : null, kind, title: `ZZ 564 ${STAMP}-${n}`, startsAt, endsAt: new Date(startsAt.getTime() + (kind === "ONE_TO_ONE" ? 30 : 60) * 60_000), meetingUrl: `https://meet.jit.si/zz-564-${STAMP}-${n}`, seats: over.seats ?? (kind === "ONE_TO_ONE" ? 1 : 10), pricePaise: over.pricePaise ?? 0 },
      select: { id: true },
    })
  ).id;
}
const freeOneToOne = (provider: string, days = 3) => slot(provider, { kind: "ONE_TO_ONE", pricePaise: 0, days });
const pricedWorkshop = (provider: string) => slot(provider, { kind: "WORKSHOP", pricePaise: 10000 });
const told = (key: string, titleKey: string) => db.notification.count({ where: { userId: id[key], titleKey } });
const seatsTaken = async (slotId: string) => (await db.gigSlot.findUniqueOrThrow({ where: { id: slotId }, select: { seatsTaken: true } })).seatsTaken;

beforeAll(async () => {
  setFeaturesForTests([...PLATFORM_FEATURES]);
  setActivePlansForTests([]);
  const settings = await db.gigSettings.findUnique({ where: { id: "gigs" }, select: { paymentsEnabled: true } });
  if (settings && !settings.paymentsEnabled) {
    await db.gigSettings.update({ where: { id: "gigs" }, data: { paymentsEnabled: true } });
    switchedOn = true;
  }
  schoolId = (await db.school.create({ data: { name: `ZZ Free Offer School ${STAMP}`, slug: `zz-564-${STAMP}`, code: `ZZF${String(STAMP).slice(-6)}`, contactEmail: `zz-564-${STAMP}@test.invalid`, teacherGuidanceOn: true }, select: { id: true } })).id;
  await db.academicYear.create({ data: { schoolId, name: "2026–27", startDate: new Date("2026-06-01T00:00:00Z"), endDate: new Date("2027-04-30T00:00:00Z"), isCurrent: true } });
  const person = async (key: string, role: string | null, flags: Record<string, unknown> = {}) => {
    id[key] = (await db.user.create({ data: { name: `ZZ ${key} ${STAMP}`, email: `zz-564-${key}-${STAMP}@test.invalid`, ...flags }, select: { id: true } })).id;
    if (role) member[key] = (await db.membership.create({ data: { userId: id[key]!, schoolId, role, status: "ACTIVE" }, select: { id: true } })).id;
  };
  for (const key of ["expertA", "expertB", "expertC"]) {
    await person(key, null);
    id[`${key}Profile`] = (await db.expertProfile.create({ data: { userId: id[key]!, headline: `ZZ 564 ${key}`, offering: "BOTH", publishedAt: new Date(), kycStatus: "VERIFIED", verifiedAt: new Date() }, select: { id: true } })).id;
  }
  await person("teacher", "TEACHER");
  for (const [pupil, parent] of [["p1", "g1"], ["p2", "g2"], ["p3", "g3"]] as const) {
    await person(pupil, "STUDENT", { isMinor: true });
    await person(parent, null);
    await db.guardianship.create({ data: { parentUserId: id[parent]!, studentMembershipId: member[pupil]!, studentSchoolId: schoolId, status: "ACTIVE" } });
  }
});

afterAll(async () => {
  setFeaturesForTests(null);
  if (switchedOn) await db.gigSettings.updateMany({ where: { id: "gigs", paymentsEnabled: true }, data: { paymentsEnabled: false } });
  const users = Object.entries(id).filter(([k]) => !k.endsWith("Profile")).map(([, v]) => v);
  await db.sessionPayment.deleteMany({ where: { OR: [{ payerUserId: { in: users } }, { expertUserId: { in: users } }] } }).catch(() => {});
  await db.gigBooking.deleteMany({ where: { schoolId } });
  await db.gigSlot.deleteMany({ where: { providerUserId: { in: users } } });
  await db.auditLog.deleteMany({ where: { OR: [{ schoolId }, { actorUserId: { in: users } }] } }).catch(() => {});
  await db.notification.deleteMany({ where: { userId: { in: users } } });
  await db.school.deleteMany({ where: { id: schoolId } });
  await db.user.deleteMany({ where: { id: { in: users } } });
  await db.$disconnect();
});

describe("16 December 2026: an expert's priced times sell with no free one-to-one on offer", () => {
  it("a guardian books an expert's priced workshop and priced one-to-one with no free offer of the expert's; nothing refused, nobody told that sales stopped", async () => {
    const workshop = await pricedWorkshop("expertA");
    const oneToOne = await slot("expertA", { kind: "ONE_TO_ONE", pricePaise: 10000 });
    expect(await db.gigSlot.count({ where: { providerUserId: id.expertA, pricePaise: 0, cancelledAt: null } })).toBe(0);
    expect(await db.expertSlot.count({ where: { expertProfileId: id.expertAProfile } })).toBe(0);
    expect(await bookSeat(guardian("g1"), { slotId: workshop, studentMembershipId: member.p1, purpose })).toMatchObject({ ok: true, status: "PENDING_PAYMENT" });
    expect(await bookSeat(guardian("g2"), { slotId: oneToOne, studentMembershipId: member.p2, purpose })).toMatchObject({ ok: true, status: "PENDING_PAYMENT" });
    expect(await seatsTaken(workshop)).toBe(1);
    expect(await seatsTaken(oneToOne)).toBe(1);
    expect(await told("expertA", "gigs.notifSalesStopped")).toBe(0);
  }, 60_000);

  it("a guardian's yes to a pupil's ask for a priced time, the expert's free offer withdrawn meanwhile, goes on to payment; nothing cancelled, nobody told", async () => {
    const free = await freeOneToOne("expertC");
    const priced = await pricedWorkshop("expertC");
    const asked = await bookSeat(ctx("p3", "STUDENT", schoolId, true), { slotId: priced, purpose });
    expect(asked).toMatchObject({ ok: true, status: "PENDING_CONSENT" });
    const bookingId = (asked as { bookingId: string }).bookingId;
    await db.gigSlot.update({ where: { id: free }, data: { cancelledAt: new Date(), cancelReason: "ZZ withdrawn" } });
    expect(await consentToBooking(guardian("g3"), bookingId, true)).toMatchObject({ ok: true, status: "PENDING_PAYMENT" });
    expect(await seatsTaken(priced)).toBe(1);
    expect(await db.auditLog.count({ where: { action: "gig.booking.cancel", targetId: bookingId } })).toBe(0);
    for (const key of ["p3", "g3"]) expect(await told(key, "gigs.notifAskStoppedNoOffer")).toBe(0);
    expect(await told("expertC", "gigs.notifSalesStopped")).toBe(0);
  }, 60_000);

  it("the gate is identity and a payout account: the answer carries no free-offer field, and the checklist shows two lines", async () => {
    const gate = await paidGate(id.expertB!);
    expect(Object.keys(gate).sort()).toEqual(["canCharge", "commissionPercent", "kycVerified", "paymentsOn", "payoutActive", "seatPriceMaxPaise", "seatPriceMinPaise"]);
    expect(gigPaidGateSchema.parse(gate)).toEqual(gate);
    const html = renderToStaticMarkup(await PaidGateList({ gate }));
    expect(html.match(/data-done=/g)).toHaveLength(2);
    expect(html).toContain(en.gigs.gateKyc);
    expect(html).toContain(en.gigs.gatePayout);
    expect(html).not.toMatch(/free one-to-one/i);
  });

  it("a teacher's priced guidance sells as before", async () => {
    const priced = await slot("teacher", { kind: "ONE_TO_ONE", pricePaise: 10000, providerKind: "TEACHER" });
    expect(await bookSeat(guardian("g2"), { slotId: priced, studentMembershipId: member.p2, purpose })).toMatchObject({ ok: true, status: "PENDING_PAYMENT" });
  }, 60_000);

  it("the old rule's sentences are gone from English, Hindi and Marathi; the two notices already written still render; the free-duty and gate sentences say what is asked now; the doors no longer name a free one-to-one", () => {
    const g = (d: unknown) => (d as { gigs: Record<string, string> }).gigs;
    const dictionaries = [["en", en], ["hi", hi], ["mr", mr]] as const;
    for (const [name, d] of dictionaries) {
      for (const key of ["refuseNoFreeOffer", "gatePricedOffSale", "refuseNeedMentoring", "freeDutyFirst", "gateMentoring", "gateDuty", "gateDutyOwed"]) expect(g(d)[key], `${name} gigs.${key}`).toBeUndefined();
      for (const key of ["notifAskStoppedNoOffer", "notifSalesStopped", "freeDutyBody", "gateTitle", "gateIntro"]) expect(g(d)[key], `${name} gigs.${key}`).toBeTruthy();
      expect((d as { seats: Record<string, string> }).seats.gateIntro, `${name} seats.gateIntro`).toBeTruthy();
    }
    expect(g(en).gateIntro).not.toMatch(/always free|condition of charging/);
    expect(g(en).freeDutyBody).not.toMatch(/only once/);
    expect(en.seats.gateIntro).not.toMatch(/free one-to-one/);
    expect(g(hi).freeDutyBody).toMatch(/।$/);
    expect(hi.seats.gateIntro).toMatch(/।$/);
    expect(g(mr).freeDutyBody).toMatch(/\.$/);
    expect(mr.seats.gateIntro).toMatch(/\.$/);
    expect(g(en).refuseAllowanceOneToOne).not.toMatch(/never sold/);
    const door = (method: string, path: string) => ENDPOINTS.find((e) => e.method === method && e.path === path)!;
    for (const [method, path] of [["POST", "/api/v1/gigs/sessions/book"], ["POST", "/api/v1/gigs/sessions/{bookingId}/consent"], ["GET", "/api/v1/expert/payout"], ["POST", "/api/v1/gigs/slots"]] as const) {
      expect(door(method, path)?.summary, `${method} ${path}`).toBeTruthy();
      expect(door(method, path).summary).not.toMatch(/free one-to-one open|four conditions/);
    }
  });
});
