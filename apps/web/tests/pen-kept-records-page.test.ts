/**
 * THE OFFICE'S RECORDS PAGE MARKS AND LISTS THE PUPILS WHOSE RECORD HOLDS A PEN THAT IS NOT ON THEIR ACCOUNT
 * (src/app/(app)/admin/records/page.tsx, decision 0013). At a checked school a row whose record holds a PEN that is not on
 * the pupil's account is marked, and a tab opens ?keptBack=1, the address the notice sent at the check opens: that view
 * names every such pupil, one who has left among them, with no number, and an empty list says so. At a school the operator
 * has not checked there is no tab, no mark and no list. At a college the tab, the list's sentence and a student who has
 * left are in the college's words. And the words themselves: the log row of a number moved at the check names neither a
 * school nor a college, and the Hindi college forms that the suite's own case reads say महाविद्यालय where they name the
 * college, and none of them says कॉलेज.
 *
 * As the database's owner, under an office's session of the suite's own (the cookies stood in for); the page is rendered
 * whole, as tests/people-member-filter.test.ts renders the People list. ZZ schools and people of this suite's own, removed
 * afterwards.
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
  usePathname: () => "/admin/records",
  useSearchParams: () => new URLSearchParams(),
}));
import { createSession } from "@/lib/session";
import RecordsPage from "@/app/(app)/admin/records/page";
import { ToastProvider } from "@/components/ui/toast";
import { I18nProvider } from "@/lib/i18n/provider";
import { dictionaryAsset } from "@/lib/i18n/asset";
import { en } from "@edulink/i18n/en";
import { hi } from "@edulink/i18n/hi";
import { mr } from "@edulink/i18n/mr";

const db = new PrismaClient();
const STAMP = Date.now();
const TAG = STAMP.toString(36);
const PREFIX = `ZZ Kept Records ${TAG}`;
const ids: Record<string, string> = {};
const users: string[] = [];
/** An eleven-digit number of this run's own. */
const pen = (n: number) => `9${String(STAMP).slice(-8)}${String(n).padStart(2, "0")}`;
const MARK = "PEN not on the account";
const TAB = "PENs not on pupils’ accounts";
const TAB_COLLEGE = "PENs not on students’ accounts";
const NONE = "No pupil’s record holds a PEN that is not on their account.";
const INTRO = "Pupils for whom this school’s record holds a PEN that is not on their account, those who have left among them. Nothing here shows the number.";
const INTRO_COLLEGE = "Students for whom this college’s record holds a PEN that is not on their account, those who have left among them. Nothing here shows the number.";

async function shell(child: React.ReactNode): Promise<string> {
  const { prelude } = await prerenderToNodeStream(
    React.createElement(I18nProvider, { locale: "en", href: dictionaryAsset("en").href } as Parameters<typeof I18nProvider>[0], React.createElement(ToastProvider, null, child)),
  );
  const chunks: Buffer[] = [];
  for await (const chunk of prelude) chunks.push(Buffer.from(chunk as Uint8Array));
  return Buffer.concat(chunks).toString("utf8").replace(/&#x27;|&#39;/g, "'").replace(/&amp;/g, "&").replace(/&quot;/g, '"');
}
async function user(tag: string, data: Record<string, unknown> = {}): Promise<string> {
  const id = (await db.user.create({ data: { name: `${PREFIX} ${tag}`, email: `zz-kept-records-${tag.toLowerCase()}-${STAMP}@test.invalid`, prefs: "{}", isTestFixture: true, ...data }, select: { id: true } })).id;
  users.push(id);
  return (ids[tag] = id);
}
const school = async (tag: string, data: Record<string, unknown> = {}) =>
  (ids[tag] = (
    await db.school.create({
      data: { isTestFixture: true, name: `${PREFIX} ${tag}`, slug: `zz-kept-records-${tag.toLowerCase()}-${STAMP}`, code: `ZKR${tag}${String(STAMP).slice(-6)}`, contactEmail: `zz-kept-records-${tag.toLowerCase()}-${STAMP}@test.invalid`, timezone: "Asia/Kolkata", ...data },
      select: { id: true },
    })
  ).id);
const seat = async (userId: string, schoolId: string, role: string, data: Record<string, unknown> = {}) =>
  (await db.membership.create({ data: { userId, schoolId, role, status: "ACTIVE", ...data }, select: { id: true } })).id;
/** A pupil of a school with the PEN `onRecord` on the school's record (none: no record) and `onAccount` on the account. */
async function pupil(tag: string, at: string, onRecord: string | null, onAccount: string | null, data: Record<string, unknown> = {}) {
  const membershipId = await seat(await user(tag, { penNumber: onAccount }), ids[at]!, "STUDENT", { studentCode: `STU-ZKR${tag.toUpperCase()}${TAG}`, ...data });
  if (onRecord) await db.pupilRecord.create({ data: { schoolId: ids[at]!, studentMembershipId: membershipId, penNumber: onRecord } });
  return (ids[`${tag}Seat`] = membershipId);
}
async function asOffice(tag: string, at: string) {
  __resetCookies();
  __setHeaders({});
  await createSession(ids[tag]!, { schoolId: ids[at]!, role: "ADMIN" });
}
const page = async (params: Record<string, string>) => shell(await RecordsPage({ searchParams: Promise.resolve(params) }));
/** The row of the records list that names the pupil. */
const rowOf = (html: string, tag: string) => html.split("<li").find((li) => li.includes(`${PREFIX} ${tag}<`)) ?? "";

beforeAll(async () => {
  await school("C", { verifiedAt: new Date() });
  await school("U");
  await school("K", { verifiedAt: new Date(), kind: "COLLEGE" });
  for (const [office, at] of [["OfficeC", "C"], ["OfficeU", "U"], ["OfficeK", "K"]] as const) await seat(await user(office), ids[at]!, "ADMIN");
  await pupil("OnRoll", "C", pen(1), null);
  await pupil("Left", "C", pen(2), null, { leftAt: new Date("2026-05-31T00:00:00.000Z") });
  await pupil("Same", "C", pen(3), pen(3));
  await pupil("Plain", "C", null, null);
  await pupil("Waiting", "U", pen(4), null);
  await pupil("Student", "K", pen(5), null);
  await pupil("Gone", "K", pen(6), null, { leftAt: new Date("2026-05-31T00:00:00.000Z") });
  // A checked school where no record holds a PEN that is not on its pupil's account.
  await school("E", { verifiedAt: new Date() });
  await seat(await user("OfficeE"), ids.E!, "ADMIN");
  await pupil("Clear", "E", pen(7), pen(7));
  // A checked school, and a checked college, where a record holds a PEN for a pupil whose place is not on the roll,
  // though it has not been left: one still waiting, and one off the roll with no leaving.
  await school("N", { verifiedAt: new Date() });
  await seat(await user("OfficeN"), ids.N!, "ADMIN");
  await pupil("Pending", "N", pen(8), null, { status: "PENDING" });
  await pupil("Removed", "N", pen(9), null, { status: "REMOVED" });
  await school("M", { verifiedAt: new Date(), kind: "COLLEGE" });
  await seat(await user("OfficeM"), ids.M!, "ADMIN");
  await pupil("Held", "M", pen(10), null, { status: "PENDING" });
});

afterAll(async () => {
  __resetCookies();
  __setHeaders({});
  await db.session.deleteMany({ where: { userId: { in: users } } });
  const schools = ["C", "U", "K", "E", "N", "M"].map((k) => ids[k]).filter((id): id is string => Boolean(id));
  await db.auditLog.deleteMany({ where: { OR: [{ schoolId: { in: schools } }, { actorUserId: { in: users } }] } });
  await db.pupilRecord.deleteMany({ where: { schoolId: { in: schools } } });
  await db.membership.deleteMany({ where: { schoolId: { in: schools } } });
  await db.school.deleteMany({ where: { id: { in: schools } } });
  await db.user.deleteMany({ where: { id: { in: users } } });
  await db.$disconnect();
});

describe("the office's records page names the pupils whose record holds a PEN that is not on their account", () => {
  it("at a checked school, a row whose record holds a PEN that is not on the pupil's account is marked, and a tab opens the list", async () => {
    await asOffice("OfficeC", "C");
    const html = await page({});
    expect(rowOf(html, "OnRoll")).toContain(MARK);
    expect([rowOf(html, "Same"), rowOf(html, "Plain")].map((row) => [row !== "", row.includes(MARK)])).toEqual([
      [true, false],
      [true, false],
    ]);
    expect(html.split(MARK).length - 1).toBe(1);
    expect(html).toContain(`href="/admin/records?keptBack=1"`);
    expect(html).toContain(TAB);
  });

  it("the list names every such pupil, one who has left among them, with no number", async () => {
    await asOffice("OfficeC", "C");
    const html = await page({ keptBack: "1" });
    const list = html.slice(html.indexOf('data-testid="kept-back"'));
    expect(html).toContain('data-testid="kept-back"');
    expect(list).toContain(INTRO);
    expect([`${PREFIX} OnRoll`, `${PREFIX} Left`, `${PREFIX} Same`, `${PREFIX} Plain`].map((name) => list.includes(`${name}<`))).toEqual([true, true, false, false]);
    expect(rowOf(list, "Left")).toContain("the pupil has left");
    expect(rowOf(list, "OnRoll")).not.toContain("the pupil has left");
    expect([pen(1), pen(2)].filter((number) => html.includes(number))).toEqual([]);
    expect(html.match(/<a [^>]*href="\/admin\/records\?keptBack=1"[^>]*>/)?.[0] ?? "").toContain('aria-current="page"');
  });

  it("at a school the operator has not checked, no tab opens such a list and no row is marked", async () => {
    await asOffice("OfficeU", "U");
    const html = await page({});
    expect(rowOf(html, "Waiting")).not.toBe("");
    expect([html.includes(MARK), html.includes("keptBack=1"), html.includes(TAB)]).toEqual([false, false, false]);
  });

  it("at a college, the list's sentence names the college", async () => {
    await asOffice("OfficeK", "K");
    const html = await page({ keptBack: "1" });
    expect(html).toContain(INTRO_COLLEGE);
    expect(html.slice(html.indexOf('data-testid="kept-back"'))).toContain(`${PREFIX} Student<`);
  });

  it("the list is drawn only where the school is checked, and an empty list says so", async () => {
    await asOffice("OfficeU", "U");
    const unchecked = await page({ keptBack: "1" });
    expect([unchecked.includes('data-testid="kept-back"'), unchecked.includes(INTRO), rowOf(unchecked, "Waiting") !== ""]).toEqual([false, false, true]);
    await asOffice("OfficeE", "E");
    const clear = await page({ keptBack: "1" });
    expect(clear.slice(clear.indexOf('data-testid="kept-back"'))).toContain(NONE);
  });

  it("at a college, the tab, the list and a student who has left are in the college's words", async () => {
    await asOffice("OfficeK", "K");
    const html = await page({ keptBack: "1" });
    expect([html.includes(TAB_COLLEGE), html.includes(TAB)]).toEqual([true, false]);
    const list = html.slice(html.indexOf('data-testid="kept-back"'));
    expect(rowOf(list, "Gone")).toContain("the student has left");
    expect(list).not.toContain("the pupil has left");
  });
});

describe("the office's list marks a place that is neither on the roll nor left", () => {
  it("a pupil whose place is not on the roll, though it has not been left, is marked in words of its own, and not as one who has left", async () => {
    await asOffice("OfficeN", "N");
    const html = await page({ keptBack: "1" });
    const list = html.slice(html.indexOf('data-testid="kept-back"'));
    expect([rowOf(list, "Pending"), rowOf(list, "Removed")].map((row) => [row.includes("the pupil is not on the roll"), row.includes("the pupil has left")])).toEqual([
      [true, false],
      [true, false],
    ]);
  });

  it("at a college such a student is marked in the college's words", async () => {
    await asOffice("OfficeM", "M");
    const html = await page({ keptBack: "1" });
    const list = html.slice(html.indexOf('data-testid="kept-back"'));
    expect([rowOf(list, "Held").includes("the student is not on the roll"), rowOf(list, "Held").includes("the pupil is not on the roll")]).toEqual([true, false]);
  });

  it("the three languages each word it, for a school and for a college", () => {
    const words = [en, hi, mr].map((d) => [d.root.keptPenNotOnRoll, d.root.keptPenNotOnRollCollege]);
    expect(words[0]).toEqual(["the pupil is not on the roll", "the student is not on the roll"]);
    expect(words.slice(1).flat().map((s) => typeof s === "string" && s.length > 0 && !/[A-Za-z]/.test(s))).toEqual([true, true, true, true]);
    expect(new Set(words.flat()).size).toBe(6);
  });
});

describe("the words of a PEN kept on a school's record, at a college and in the log", () => {
  it("the log row of a number moved at the check is labelled in words that name neither a school nor a college", () => {
    expect(en.audit.penMovedAtCheck).toBe("A PEN kept on this record was put on the account at the check");
    for (const label of [hi.audit.penMovedAtCheck, mr.audit.penMovedAtCheck]) expect(["स्कूल", "विद्यालय", "कॉलेज", "शाळा"].filter((word) => label.includes(word))).toEqual([]);
  });

  it("the Hindi college forms of these sentences name the college महाविद्यालय, never कॉलेज", () => {
    const at = (path: string) => path.split(".").reduce<unknown>((node, key) => (node as Record<string, unknown> | undefined)?.[key], hi);
    const naming = ["pupilRecord.penKeptBackIntroCollege", "pupilRecord.penOnRecordOnlyCollege", "pupilRecord.penOnRecordFamilyCollege", "root.pensMovedCollege", "root.pensMovedCollegeOne", "root.pensMoveFailedCollege", "root.keptPenLeftCollege", "notifBody.pensKeptBackCollege", "notifBody.pensKeptBackCollegeOne", "intake.penKeptOnRecordCollege"];
    const other = ["pupilRecord.penKeptBackListCollege", "pupilRecord.penKeptBackNoneCollege", "root.keptPensTitleCollege", "notifTitle.pensKeptBackCollege"];
    const sentence = (path: string) => (typeof at(path) === "string" ? (at(path) as string) : null);
    expect([...naming, ...other].filter((path) => sentence(path) === null || sentence(path)!.includes("कॉलेज"))).toEqual([]);
    expect(naming.filter((path) => !sentence(path)?.includes("महाविद्यालय"))).toEqual([]);
  });
});
