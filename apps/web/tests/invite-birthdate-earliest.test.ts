/**
 * AN INVITATION READS A DATE OF BIRTH AS THE OFFICE'S WRITER AND THE PERSON'S OWN DO (src/app/invite/[token]/actions.ts, asking
 * checkBirthdate in src/lib/birthdate.ts): a real date, not in the future and not before 1900. A date before 1900 is
 * refused at the date with the sentence the office's writer gives, and the invitation makes nothing.
 *
 * Every row is one this suite makes (a stamped ZZ school, @test.invalid accounts) and removes.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import { generateToken, hashToken } from "@/lib/crypto";
import { acceptInvite } from "@/app/invite/[token]/actions";
import { en } from "@/lib/i18n/en";
import { __resetCookies, __setHeaders } from "../tests/stubs/next-headers";

const db = new PrismaClient();
const STAMP = Date.now();
const MAIL = (who: string) => `zz-inv-earliest-${who}-${STAMP}@test.invalid`;
const PASSWORD = `Zz-inv-earliest-${STAMP}-Heron`;
// A documentation-range address (2001:db8::/32) under the prefix tests/setup.ts leaves alone, so that this suite's
// per-address bucket is its own.
const CALLER = `2001:db8:7a:79:${Math.floor(STAMP / 65536).toString(16).slice(-4)}:${(STAMP % 65536).toString(16)}::1`;
const ids: Record<string, string> = {};

async function invite(who: string): Promise<{ id: string; token: string }> {
  const token = generateToken();
  const row = await db.invite.create({ data: { schoolId: ids.school!, role: "TEACHER", email: MAIL(who), tokenHash: hashToken(token), status: "PENDING", expiresAt: new Date(Date.now() + 14 * 86_400_000) }, select: { id: true } });
  return { id: row.id, token };
}

beforeAll(async () => {
  process.env.EMAIL_TRANSPORT ??= "devbox";
  ids.school = (await db.school.create({ data: { isTestFixture: true, name: `ZZ Invite Earliest ${STAMP}`, slug: `zz-inv-earliest-${STAMP}`, code: `ZIE${String(STAMP).slice(-6)}`, contactEmail: MAIL("contact"), timezone: "Asia/Kolkata" }, select: { id: true } })).id;
  __resetCookies();
  __setHeaders({ "x-forwarded-for": CALLER });
});

afterAll(async () => {
  __resetCookies();
  __setHeaders({});
  const made = await db.user.findMany({ where: { email: { startsWith: "zz-inv-earliest-", endsWith: `-${STAMP}@test.invalid` } }, select: { id: true } });
  const userIds = made.map((u) => u.id);
  await db.rateLimit.deleteMany({ where: { OR: [{ bucket: { contains: CALLER } }, { bucket: { contains: `-${STAMP}@test.invalid` } }] } });
  await db.session.deleteMany({ where: { userId: { in: userIds } } });
  await db.notification.deleteMany({ where: { userId: { in: userIds } } });
  await db.auditLog.deleteMany({ where: { OR: [...(ids.school ? [{ schoolId: ids.school }] : []), { actorUserId: { in: userIds } }] } });
  if (ids.school) await db.school.deleteMany({ where: { id: ids.school } });
  await db.user.deleteMany({ where: { id: { in: userIds } } });
  await db.outboundEmail.deleteMany({ where: { to: { startsWith: "zz-inv-earliest-", endsWith: `-${STAMP}@test.invalid` } } });
  await db.$disconnect();
});

describe.sequential("an invitation reads a date of birth as the office's writer and the person's own do", () => {
  it("a date of birth before 1900 is refused at the date with the office's sentence, and the invitation makes nothing", async () => {
    const { id, token } = await invite("early");
    expect(await acceptInvite({ token, name: "ZZ Invite Early", password: PASSWORD, birthdate: "1899-12-31" })).toEqual({ ok: false, errors: { birthdate: en.invite.useRealDate } });
    expect(await db.user.count({ where: { email: MAIL("early") } })).toBe(0);
    expect((await db.invite.findUniqueOrThrow({ where: { id }, select: { status: true } })).status).toBe("PENDING");
  });

  it("the first of January 1900 is taken, as the office's writer and the person's own take it", async () => {
    __resetCookies();
    const { token } = await invite("first");
    expect(await acceptInvite({ token, name: "ZZ Invite First", password: PASSWORD, birthdate: "1900-01-01" })).toMatchObject({ ok: true });
    expect((await db.user.findUniqueOrThrow({ where: { email: MAIL("first") }, select: { birthdate: true } })).birthdate?.toISOString().slice(0, 10)).toBe("1900-01-01");
  });
});
