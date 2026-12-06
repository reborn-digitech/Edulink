/**
 * THE OFFICE'S PEOPLE LIST OPENS AT ONE MEMBER BY ID (src/app/(app)/admin/people/page.tsx, and the door GET
 * /api/v1/admin/people through src/lib/api-reads/admin.ts adminPeople), the row a checked school's notice of a pupil's
 * changed date of birth links to (decision 0013, rule 3). The member's row of the caller's school, whatever the status,
 * the role and the search given beside it, a paused pupil's included; an id of another school shows nothing, and the page
 * then says that nobody matches and offers to clear, not to invite. At one member the page offers no export of the roll.
 *
 * As the database's owner, under an office's session of the suite's own (the cookies stood in for); the page is rendered
 * whole, as tests/subscriptions-pages.test.ts renders the operator's pages. ZZ schools and people of this suite's own,
 * removed afterwards.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import * as React from "react";
import { prerenderToNodeStream } from "react-dom/static";
import { PrismaClient } from "@prisma/client";
import { __resetCookies, __setHeaders } from "../tests/stubs/next-headers";
(globalThis as { React?: typeof React }).React = React;
vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  useRouter: () => ({ refresh() {}, push() {}, replace() {}, prefetch() {} }),
  usePathname: () => "/admin/people",
  useSearchParams: () => new URLSearchParams(),
}));
import { adminPeopleQuerySchema } from "@edulink/contracts";
import { adminPeople } from "@/lib/api-reads/admin";
import { createSession } from "@/lib/session";
import DirectoryPage from "@/app/(app)/admin/people/page";
import { ToastProvider } from "@/components/ui/toast";
import { I18nProvider } from "@/lib/i18n/provider";
import { dictionaryAsset } from "@/lib/i18n/asset";
import { en } from "@/lib/i18n/en";

const db = new PrismaClient();
const STAMP = Date.now();
const TAG = STAMP.toString(36);
const PREFIX = `ZZ Member Filter ${TAG}`;
const ids: Record<string, string> = {};
const users: string[] = [];

async function shell(child: React.ReactNode): Promise<string> {
  const { prelude } = await prerenderToNodeStream(React.createElement(I18nProvider, { locale: "en", href: dictionaryAsset("en").href } as Parameters<typeof I18nProvider>[0], React.createElement(ToastProvider, null, child)));
  const chunks: Buffer[] = [];
  for await (const chunk of prelude) chunks.push(Buffer.from(chunk as Uint8Array));
  return Buffer.concat(chunks).toString("utf8").replace(/&#x27;|&#39;/g, "'").replace(/&amp;/g, "&").replace(/&quot;/g, '"');
}
async function user(tag: string): Promise<string> {
  const id = (await db.user.create({ data: { name: `${PREFIX} ${tag}`, email: `zz-member-filter-${tag.toLowerCase()}-${STAMP}@test.invalid`, prefs: "{}", isTestFixture: true }, select: { id: true } })).id;
  users.push(id);
  return (ids[tag] = id);
}
const school = async (tag: string) => (ids[tag] = (await db.school.create({ data: { isTestFixture: true, name: `${PREFIX} ${tag}`, slug: `zz-member-filter-${tag.toLowerCase()}-${STAMP}`, code: `ZMF${tag}${String(STAMP).slice(-6)}`, contactEmail: `zz-member-filter-${tag.toLowerCase()}-${STAMP}@test.invalid`, timezone: "Asia/Kolkata" }, select: { id: true } })).id);
const seat = async (userId: string, schoolId: string, role: string, data: Record<string, unknown> = {}) => (await db.membership.create({ data: { userId, schoolId, role, status: "ACTIVE", ...data }, select: { id: true } })).id;
const readWith = (params: Record<string, string>) => adminPeople({ schoolId: ids.S!, role: "ADMIN", membershipId: ids.officeSeat!, user: { id: ids.Office! } } as never, { ...adminPeopleQuerySchema.parse(params) });
const read = (member: string) => adminPeople({ schoolId: ids.S!, role: "ADMIN", membershipId: ids.officeSeat!, user: { id: ids.Office! } } as never, { ...adminPeopleQuerySchema.parse({ member }) });

beforeAll(async () => {
  await school("S");
  await school("T");
  ids.officeSeat = await seat(await user("Office"), ids.S!, "ADMIN");
  ids.rowSeat = await seat(await user("Pupil"), ids.S!, "STUDENT");
  ids.pausedSeat = await seat(await user("Paused"), ids.S!, "STUDENT", { status: "SUSPENDED" });
  ids.otherSeat = await seat(await user("Other"), ids.S!, "STUDENT");
  ids.elsewhereSeat = await seat(await user("Elsewhere"), ids.T!, "STUDENT");
  __resetCookies();
  __setHeaders({});
  await createSession(ids.Office!, { schoolId: ids.S!, role: "ADMIN" });
});

afterAll(async () => {
  __resetCookies();
  __setHeaders({});
  await db.session.deleteMany({ where: { userId: { in: users } } });
  const schools = [ids.S, ids.T].filter((id): id is string => Boolean(id));
  await db.auditLog.deleteMany({ where: { OR: [{ schoolId: { in: schools } }, { actorUserId: { in: users } }] } });
  await db.membership.deleteMany({ where: { schoolId: { in: schools } } });
  await db.school.deleteMany({ where: { id: { in: schools } } });
  await db.user.deleteMany({ where: { id: { in: users } } });
  await db.$disconnect();
});

describe("the office's People list opens at one member by id", () => {
  it("at the door: the member's own row, a paused pupil's too, whatever the other filters; an id of another school is nobody's", async () => {
    expect((await read(ids.rowSeat!)).members.map((m) => m.membershipId)).toEqual([ids.rowSeat]);
    expect((await read(ids.pausedSeat!)).members.map((m) => [m.membershipId, m.status])).toEqual([[ids.pausedSeat, "SUSPENDED"]]);
    expect((await read(ids.elsewhereSeat!)).members).toEqual([]);
    // A status, a role and a search that would each hide the row change nothing.
    expect((await readWith({ member: ids.rowSeat!, status: "LEFT", role: "TEACHER", q: "nomatch" })).members.map((m) => m.membershipId)).toEqual([ids.rowSeat]);
  });

  it("at the door and on the web's page, a member asked with a later page is found, on page 1", async () => {
    const read2 = await readWith({ member: ids.rowSeat!, page: "2" });
    expect([read2.members.length, read2.page], "the rows read, and the page answered").toEqual([1, 1]);
    expect(read2.members[0]?.membershipId).toBe(ids.rowSeat);
    const html = await shell(await DirectoryPage({ searchParams: Promise.resolve({ member: ids.rowSeat!, page: "2" }) }));
    expect(html).toContain(`${PREFIX} Pupil`);
    expect(html).toContain("Showing 1–1 of 1");
  });

  it("on the web: the page opened at a member shows that row alone, a paused pupil's too, and at an id of another school shows nobody", async () => {
    let html = await shell(await DirectoryPage({ searchParams: Promise.resolve({ member: ids.rowSeat! }) }));
    expect(html).toContain(`${PREFIX} Pupil`);
    expect(html).not.toContain(`${PREFIX} Other`);
    html = await shell(await DirectoryPage({ searchParams: Promise.resolve({ member: ids.pausedSeat! }) }));
    expect(html).toContain(`${PREFIX} Paused`);
    expect(html).not.toContain(`${PREFIX} Pupil`);
    html = await shell(await DirectoryPage({ searchParams: Promise.resolve({ member: ids.elsewhereSeat! }) }));
    expect(html).not.toContain(`${PREFIX} Elsewhere`);
    expect(html).not.toContain(`${PREFIX} Pupil`);
    // A status, a role and a search that would each hide the row change nothing.
    html = await shell(await DirectoryPage({ searchParams: Promise.resolve({ member: ids.rowSeat!, status: "LEFT", role: "TEACHER", q: "nomatch" }) }));
    expect(html).toContain(`${PREFIX} Pupil`);
  });

  it("on the web, an id the list does not hold says that nobody matches and offers to clear, not to invite", async () => {
    const html = await shell(await DirectoryPage({ searchParams: Promise.resolve({ member: ids.elsewhereSeat! }) }));
    expect(html).toContain(en.people.noMatches);
    expect(html).toContain(en.people.noMatchesBody);
    expect(html).toContain(en.people.clearFilters);
    expect(html).not.toContain(en.people.nobodyHereYet);
    expect(html).not.toContain('href="/admin/invites/new"');
  });

  it("on the web, the page at one member offers no export of the roll; without a member it does", async () => {
    expect(await shell(await DirectoryPage({ searchParams: Promise.resolve({ member: ids.rowSeat! }) }))).not.toContain("/admin/people/export");
    expect(await shell(await DirectoryPage({ searchParams: Promise.resolve({}) }))).toContain("/admin/people/export");
  });
});
