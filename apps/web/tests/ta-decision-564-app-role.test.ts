/**
 * TA-564 under ROW SECURITY, turned round by the owner's decision of 16 December 2026 (decision 0004's amendment of that
 * day): a mentoring session is a one-to-one sold per seat, and an expert's priced time sells with no free one-to-one on
 * offer. Under the guardian's binding to their child's school, with the expert keeping no free offer at all, the
 * guardian's own booking of a priced one-to-one and their yes to the pupil's ask for a priced workshop each wait for
 * payment; nobody is told that sales stopped, and nothing is cancelled. None of it works by the owner's privilege.
 *
 * Every other suite connects as the OWNER (tests/setup.ts). Here src/lib/db.ts connects as the app role (DATABASE_URL
 * put back to it before anything imports db.ts), as tests/ta-decision-122-app-role.test.ts does; fixtures are written
 * and read back through a second, owner client. Skipped, and says so, when the configuration has one role. Every row
 * belongs to a scratch ZZ school and ZZ people of this suite's own (the stamp in each name), removed after. Paid seats
 * are switched on for the run when they were off, and put back.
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

import { PrismaClient } from "@prisma/client";
import { PLATFORM_FEATURES } from "@edulink/contracts";
import { db } from "@/lib/db";
import { forTenant } from "@/lib/tenant-context";
import { bookSeat, consentToBooking } from "@/lib/gig-sessions";
import { setFeaturesForTests } from "@/lib/platform-features";
import { setActivePlansForTests } from "@/lib/person-plans";
import type { ActiveContext } from "@/lib/session";

const owner = new PrismaClient(ENV.admin ? { datasourceUrl: ENV.admin } : undefined);
const STAMP = Date.now();
const DAY = 24 * 3_600_000;
const ids: Record<string, string> = {};
let switchedOn = false;

const person = (key: string, role: ActiveContext["role"], membershipId: string | null = null, schoolId: string | null = null, minor = false): ActiveContext =>
  ({ sessionId: "test", membershipId, schoolId, role, user: { id: ids[key]!, name: `ZZ ${key}`, preferredName: null, email: null, avatarKey: null, isMinor: minor, isSuperuser: false, isAppAdmin: false } }) as ActiveContext;
const bound = <T,>(userKey: string, work: () => Promise<T>) => forTenant({ schoolIds: [ids.school!], userId: ids[userKey]!, joinCode: null, isSuperuser: false }, work);
const purpose = "ZZ What the pupil wants from this priced time.";

let n = 0;
async function slot(pricePaise: number, kind: "ONE_TO_ONE" | "WORKSHOP") {
  n += 1;
  const startsAt = new Date(Date.now() + 5 * DAY + n * 60_000);
  return (await owner.gigSlot.create({ data: { providerUserId: ids.expert!, providerKind: "EXPERT", kind, title: `ZZ TA 564 row ${STAMP}-${n}`, startsAt, endsAt: new Date(startsAt.getTime() + 3_600_000), meetingUrl: `https://meet.jit.si/zz-ta564-${STAMP}-${n}`, seats: kind === "ONE_TO_ONE" ? 1 : 10, pricePaise }, select: { id: true } })).id;
}

beforeAll(async () => {
  if (!ENV.appUser) return;
  setFeaturesForTests([...PLATFORM_FEATURES]);
  setActivePlansForTests([]);
  const settings = await owner.gigSettings.findUnique({ where: { id: "gigs" }, select: { paymentsEnabled: true } });
  if (settings && !settings.paymentsEnabled) {
    await owner.gigSettings.update({ where: { id: "gigs" }, data: { paymentsEnabled: true } });
    switchedOn = true;
  }
  ids.school = (await owner.school.create({ data: { name: `ZZ TA 564 Row ${STAMP}`, slug: `zz-ta564-${STAMP}`, code: `ZZTA564${STAMP}`, contactEmail: `zz-ta564-${STAMP}@test.invalid`, isTestFixture: true }, select: { id: true } })).id;
  await owner.academicYear.create({ data: { schoolId: ids.school!, name: "2026–27", startDate: new Date("2026-06-01T00:00:00Z"), endDate: new Date("2027-04-30T00:00:00Z"), isCurrent: true } });
  const user = async (key: string, extra: Record<string, unknown> = {}) => (ids[key] = (await owner.user.create({ data: { name: `ZZ TA 564 ${key} ${STAMP}`, email: `zz-ta564-${key}-${STAMP}@test.invalid`, isTestFixture: true, ...extra }, select: { id: true } })).id);
  await user("expert");
  ids.profile = (await owner.expertProfile.create({ data: { userId: ids.expert!, headline: "ZZ TA 564 expert under row security", offering: "BOTH", publishedAt: new Date(), kycStatus: "VERIFIED", verifiedAt: new Date() }, select: { id: true } })).id;
  await user("pupil", { isMinor: true });
  await user("guardian");
  ids.pupilMember = (await owner.membership.create({ data: { userId: ids.pupil!, schoolId: ids.school!, role: "STUDENT", status: "ACTIVE" }, select: { id: true } })).id;
  await owner.guardianship.create({ data: { parentUserId: ids.guardian!, studentMembershipId: ids.pupilMember!, studentSchoolId: ids.school!, status: "ACTIVE" } });
});

afterAll(async () => {
  setFeaturesForTests(null);
  if (switchedOn) await owner.gigSettings.updateMany({ where: { id: "gigs", paymentsEnabled: true }, data: { paymentsEnabled: false } });
  const users = [ids.expert, ids.pupil, ids.guardian].filter((x): x is string => Boolean(x));
  if (users.length) {
    await owner.sessionPayment.deleteMany({ where: { OR: [{ payerUserId: { in: users } }, { expertUserId: { in: users } }] } }).catch(() => {});
    if (ids.school) await owner.gigBooking.deleteMany({ where: { schoolId: ids.school } });
    await owner.gigSlot.deleteMany({ where: { providerUserId: { in: users } } });
    await owner.notification.deleteMany({ where: { userId: { in: users } } });
    await owner.auditLog.deleteMany({ where: { OR: [{ actorUserId: { in: users } }, { schoolId: ids.school ?? "none" }] } }).catch(() => {});
  }
  if (ids.school) await owner.school.deleteMany({ where: { id: ids.school } });
  if (users.length) await owner.user.deleteMany({ where: { id: { in: users } } });
  await owner.$disconnect();
});

describe.skipIf(!ENV.appUser)("TA-564 turned round (16 December 2026) as the application role", () => {
  it("arrange: the app's own client is the app role, which neither owns the tables nor bypasses row security", async () => {
    const [who] = await db.$queryRaw<{ name: string; bypass: boolean; superuser: boolean }[]>`SELECT current_user::text AS name, r.rolbypassrls AS bypass, r.rolsuper AS superuser FROM pg_roles r WHERE r.rolname = current_user`;
    expect(who).toEqual({ name: ENV.appUser, bypass: false, superuser: false });
  });

  it("16 December 2026: under the guardian's binding, with no free offer of the expert's, a priced one-to-one is booked and a yes to a priced ask goes on to payment; no sales-stopped notice", async () => {
    const priced = await slot(10000, "WORKSHOP");
    // The pupil asks: the ask waits for the guardian.
    const asked = await bound("pupil", () => bookSeat(person("pupil", "STUDENT", ids.pupilMember!, ids.school!, true), { slotId: priced, purpose }));
    expect(asked).toMatchObject({ ok: true, status: "PENDING_CONSENT" });
    const bookingId = (asked as { bookingId: string }).bookingId;
    expect(await owner.expertSlot.count({ where: { expertProfileId: ids.profile!, cancelledAt: null } })).toBe(0);
    expect(await owner.gigSlot.count({ where: { providerUserId: ids.expert!, pricePaise: 0, cancelledAt: null } })).toBe(0);

    // The guardian's own booking of a priced one-to-one, the mentoring session sold per seat, waits for payment.
    const other = await slot(10000, "ONE_TO_ONE");
    expect(await bound("guardian", () => bookSeat(person("guardian", "PARENT"), { slotId: other, studentMembershipId: ids.pupilMember!, purpose }))).toMatchObject({ ok: true, status: "PENDING_PAYMENT" });

    // The guardian's yes to the ask goes on to payment; the seat stays taken.
    expect(await bound("guardian", () => consentToBooking(person("guardian", "PARENT"), bookingId, true))).toMatchObject({ ok: true, status: "PENDING_PAYMENT" });
    expect(await owner.gigBooking.findUniqueOrThrow({ where: { id: bookingId }, select: { status: true } })).toMatchObject({ status: "PENDING_PAYMENT" });
    expect((await owner.gigSlot.findUniqueOrThrow({ where: { id: priced }, select: { seatsTaken: true } })).seatsTaken).toBe(1);
    expect(await owner.notification.count({ where: { userId: { in: [ids.expert!, ids.pupil!, ids.guardian!] }, titleKey: { in: ["gigs.notifSalesStopped", "gigs.notifAskStoppedNoOffer"] } } })).toBe(0);
  }, 60_000);
});
