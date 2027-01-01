/**
 * Seven faults of a college's front office, each held with the figures it was found with (23 December 2026): the website's
 * questions a named lecturer or head of department could not open; an inbox whose tabs counted a hundred rows; a page that
 * gave the year of the account as the founding year; an admission list whose students were invited as their own parents;
 * two alumni pages that disagreed past five thousand; an average made from five hundred items; and research totals that
 * left out teachers who have gone. Every college and person here is this file's own and is removed at the end by its id.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PrismaClient } from "@prisma/client";

(globalThis as { React?: typeof React }).React = React;
vi.mock("next/cache", () => ({ revalidatePath: () => undefined, revalidateTag: () => undefined }));
vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  useRouter: () => ({ push: () => undefined, replace: () => undefined, refresh: () => undefined }),
  usePathname: () => "/",
  useSearchParams: () => new URLSearchParams(),
}));

import { createSession, getSession } from "@/lib/session";
import { __resetCookies, __setHeaders } from "../tests/stubs/next-headers";
import { translator } from "@/lib/i18n/dictionary";
import { I18nProvider } from "@/lib/i18n/provider";
import { dictionaryAsset } from "@/lib/i18n/asset";
import { ToastProvider } from "@/components/ui/toast";
import { AccessError } from "@/lib/access-error";
import { takeSiteEnquiry } from "@/lib/site-enquiry";
import { replyToSiteEnquiry, setSiteEnquiryStatus, siteInbox } from "@/lib/site-inbox";
import { EnquiriesSection } from "@/app/(app)/admin/website/editor/enquiries-section";
import SchoolProfilePage from "@/app/(app)/explore/[schoolId]/page";
import AdminAlumniPage from "@/app/(app)/admin/alumni/page";
import ResearchDeskPage from "@/app/(app)/duties/research/page";
import RegistersPage from "@/app/(app)/iqac/registers/page";
import { readPosting } from "@/lib/vacancies";
import { alumniForOffice } from "@/lib/alumni";
import { alumniCollegeAdmin } from "@/lib/placement-alumni";
import { researchRegister } from "@/lib/iqac";
import { researchDesk } from "@/lib/duty-desks";
import { GET as enquiriesGet } from "@/app/api/v1/shared/enquiries/route";
import { GET as threadGet } from "@/app/api/v1/shared/enquiries/[enquiryId]/route";
import { POST as threadReply } from "@/app/api/v1/shared/enquiries/[enquiryId]/reply/route";
import { POST as threadClose } from "@/app/api/v1/community/enquiries/[enquiryId]/close/route";
import { GET as vacancyGet } from "@/app/api/v1/community/vacancies/[postingId]/route";
import { GET as siteEnquiriesGet } from "@/app/api/v1/admin/site/enquiries/route";
import { GET as researchGet } from "@/app/api/v1/duties/research/route";
import { POST as intakePost } from "@/app/api/v1/admin/people/intake/route";
import { POST as previewPost } from "@/app/api/v1/office/intake/preview/route";

const db = new PrismaClient();
const STAMP = Date.now();
const t = translator("en");
const schools: string[] = [];
const users: string[] = [];
const mail = (who: string) => `zz-gapsite-${who}-${STAMP}@test.invalid`;

async function college(label: string, modules: string[], kind = "COLLEGE"): Promise<string> {
  const { id } = await db.school.create({
    data: { name: `ZZ Gap site ${label} ${STAMP}`, slug: `zz-gap-site-${schools.length}-${STAMP}`, code: `ZGS${schools.length}${String(STAMP).slice(-7)}`, contactEmail: mail(`office-${schools.length}`), timezone: "Asia/Kolkata", isTestFixture: true, verifiedAt: new Date(), kind, createdAt: new Date("2026-07-01T06:00:00Z") },
    select: { id: true },
  });
  schools.push(id);
  if (modules.length) await db.schoolModule.createMany({ data: modules.map((module) => ({ schoolId: id, module })) });
  return id;
}

type Person = { userId: string; membershipId: string; schoolId: string; role: string };
async function person(schoolId: string, who: string, role: string, extra: Record<string, unknown> = {}): Promise<Person> {
  const user = await db.user.create({ data: { name: `ZZ Gapsite ${who}`, email: mail(`${who.toLowerCase().replace(/[^a-z0-9]/g, "")}-${users.length}`) }, select: { id: true } });
  users.push(user.id);
  const m = await db.membership.create({ data: { userId: user.id, schoolId, role, status: "ACTIVE", ...extra }, select: { id: true } });
  return { userId: user.id, membershipId: m.id, schoolId, role };
}

/** Many people at once, with ids made here so that the clean-up knows each of them. */
async function crowd(schoolId: string, label: string, n: number, role: string, joinedAt: (i: number) => Date): Promise<string[]> {
  const rows = Array.from({ length: n }, (_, i) => ({ user: `zzgs-u-${label}-${i}-${STAMP}`, member: `zzgs-m-${label}-${i}-${STAMP}`, i }));
  users.push(...rows.map((r) => r.user));
  for (let from = 0; from < n; from += 2000) {
    const part = rows.slice(from, from + 2000);
    await db.user.createMany({ data: part.map((r) => ({ id: r.user, name: `ZZ Gapsite ${label} ${String(r.i).padStart(5, "0")}`, email: mail(`${label}-${r.i}`) })) });
    await db.membership.createMany({ data: part.map((r) => ({ id: r.member, userId: r.user, schoolId, role, status: "ACTIVE", joinedAt: joinedAt(r.i) })) });
  }
  return rows.map((r) => r.member);
}

async function as(p: Person, route?: string) {
  __resetCookies();
  __setHeaders(route ? { "x-edulink-route": route } : {});
  await createSession(p.userId, { schoolId: p.schoolId, role: p.role as never });
  const ctx = await getSession();
  if (!ctx) throw new Error("no session");
  return ctx;
}

const draw = (node: React.ReactNode) =>
  renderToStaticMarkup(React.createElement(I18nProvider, { locale: "en", href: dictionaryAsset("en").href } as Parameters<typeof I18nProvider>[0], React.createElement(ToastProvider, null, node)));
/** What a reader reads: the page without its markup. */
const words = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/&amp;/g, "&").replace(/\s+/g, " ");
/** "opened", or the key of the refusal the person met. */
const opening = (p: Promise<unknown>) => p.then(() => "opened", (e: unknown) => (e instanceof AccessError ? e.key : String(e)));

/** A live website as Publish leaves it: the words the public form and the profile read. */
async function publishWebsite(schoolId: string, config: Record<string, unknown>) {
  const site = await db.schoolSite.create({ data: { schoolId, configJson: JSON.stringify(config) }, select: { id: true } });
  await db.schoolSiteVersion.create({ data: { schoolId, siteId: site.id, schoolSlug: `zz-gap-site-${STAMP}`, html: JSON.stringify({ en: "<html></html>" }), snapshotJson: JSON.stringify({ config, pages: ["contact"] }), liveAt: new Date() } });
}
/** A question from the website's form, `minutesAgo` old. */
const question = (schoolId: string, i: number, status: string, minutesAgo: number) => ({ id: `zzgs-q-${schoolId.slice(-6)}-${String(i).padStart(4, "0")}-${STAMP}`, schoolId, name: `ZZ Asker ${i}`, contact: mail(`asker-${i}`), message: "Is there a place?", status, createdAt: new Date(Date.now() - minutesAgo * 60_000), ...(status === "CLOSED" ? { closedAt: new Date() } : {}) });

afterAll(async () => {
  __resetCookies();
  __setHeaders({});
  if (schools.length) {
    const members = await db.membership.findMany({ where: { schoolId: { in: schools } }, select: { userId: true } });
    const all = [...new Set([...users, ...members.map((m) => m.userId)])];
    // Off the contacts first: a school names a membership, and a posting its contact.
    await db.school.updateMany({ where: { id: { in: schools } }, data: { admissionsContactMembershipId: null } });
    for (const id of schools) await db.school.delete({ where: { id } });
    for (let from = 0; from < all.length; from += 1000) await db.user.deleteMany({ where: { id: { in: all.slice(from, from + 1000) } } });
  }
  await db.$disconnect();
}, 600_000);

/* ------------------------------------------------------------------ S03 */

describe("EXTRA-S03: a head of department named as admissions contact reads and answers the questions", () => {
  let schoolId = "";
  let hod: Person, otherHod: Person, lecturer: Person, admin: Person;
  let postingId = "";
  beforeAll(async () => {
    schoolId = await college("Contact", ["WEBSITE", "ACADEMICS"]);
    admin = await person(schoolId, "Contact Admin", "ADMIN");
    hod = await person(schoolId, "Contact Hod", "HOD");
    otherHod = await person(schoolId, "Other Hod", "HOD");
    lecturer = await person(schoolId, "Hiring Lecturer", "FACULTY");
    await db.school.update({ where: { id: schoolId }, data: { admissionsContactMembershipId: hod.membershipId } });
    await publishWebsite(schoolId, { language: "en", colour: "#1d4ed8", enquiryForm: true, enquiryFields: ["GRADE"], sections: [] });
    postingId = (await db.jobPosting.create({ data: { schoolId, title: "ZZ Lecturer in Physics", body: "ZZ words", status: "OPEN", hiringContactMembershipId: lecturer.membershipId }, select: { id: true } })).id;
    __resetCookies();
    __setHeaders({ "x-forwarded-for": "203.0.113.77" });
    const taken = await takeSiteEnquiry(schoolId, { name: "ZZ Family", contact: mail("family"), grade: "", email: "", visit: "", message: "When do admissions open?", website: "" } as never, "en");
    expect(taken).toMatchObject({ ok: true });
    await db.schoolSiteEnquiry.createMany({ data: Array.from({ length: 29 }, (_, i) => question(schoolId, i, "NEW", 60 + i)) });
  });

  it("the page behind the notice opens for the person who is told, and holds all thirty questions", async () => {
    const notices = await db.notification.findMany({ where: { schoolId, kind: "ENQUIRY" }, select: { userId: true, url: true } });
    expect(notices.map((n) => n.userId)).toEqual([hod.userId]);
    const page = notices[0]!.url!.split("?")[0]!;
    const ctx = await as(hod, `GET ${page}`);
    expect(ctx.role, `the role the head of department keeps on ${page}, the page behind the notice`).toBe("HOD");
    expect((await siteInbox(ctx)).enquiries).toHaveLength(30);
    const { default: WebsiteQuestionsPage } = await import("@/app/(app)/website-questions/page");
    const html = words(draw(await WebsiteQuestionsPage()));
    expect(html).toContain("ZZ Family");
    expect(html).toContain(t("siteEditor.enquiryTab", { state: t("website.enquiryNew" as never), count: 30 }));
  });

  it("they answer one and close another; the office still reads them all", async () => {
    const ctx = await as(hod);
    const rows = (await siteInbox(ctx)).enquiries;
    expect(await replyToSiteEnquiry(ctx, rows[0]!.id, "In June.")).toMatchObject({ ok: true, enquiry: { status: "REPLIED" } });
    expect(await setSiteEnquiryStatus(ctx, rows[1]!.id, "CLOSED")).toMatchObject({ status: "CLOSED" });
    expect((await siteInbox(await as(admin))).counts).toEqual({ NEW: 28, REPLIED: 1, CLOSED: 1 });
  });

  it("a head of department and a lecturer who are not named stay outside", async () => {
    for (const p of [otherHod, lecturer]) {
      expect(await opening(siteInbox(await as(p))), p.role).not.toBe("opened");
      const body = await (async () => (await as(p, "GET /api/v1/shared/enquiries"), await (await enquiriesGet()).json()))();
      expect(body.website, p.role).toBeUndefined();
    }
  });

  it("the list of enquiries answers a named head of department on the phone's door, with the website's count", async () => {
    await as(hod, "GET /api/v1/shared/enquiries");
    const res = await enquiriesGet();
    expect(res.status).toBe(200);
    expect((await res.json()).website).toEqual({ total: 30, newCount: 28 });
  });

  it("the vacancy opens for the lecturer who is its contact, on the page and at the door, and for no other lecturer", async () => {
    const ctx = await as(lecturer, `GET /vacancies/${postingId}`);
    expect(ctx.role).toBe("FACULTY");
    expect(await readPosting(ctx, postingId)).toMatchObject({ title: "ZZ Lecturer in Physics" });
    await as(lecturer, `GET /api/v1/community/vacancies/${postingId}`);
    expect((await vacancyGet(new Request("http://localhost"), { params: Promise.resolve({ postingId }) })).status).toBe(200);
    expect(await readPosting(await as(otherHod), postingId)).toBeNull();
  });

  it("a family's question from the directory and a candidate's about the vacancy: each read, answered and closed by its own contact alone", async () => {
    const asker = await person(await college("Asker", []), "Asker", "PARENT");
    const thread = async (kind: string) => (await db.enquiry.create({ data: { schoolId, kind, fromUserId: asker.userId, schoolName: "ZZ Gap site", ...(kind === "JOB" ? { jobPostingId: postingId, subject: "ZZ Lecturer in Physics" } : {}), messages: { create: { schoolId, authorUserId: asker.userId, body: "ZZ When?" } } }, select: { id: true } })).id;
    for (const [kind, contact, others] of [["ADMISSION", hod, [lecturer, otherHod]], ["JOB", lecturer, [hod, otherHod]]] as [string, Person, Person[]][]) {
      const enquiryId = await thread(kind);
      const params = Promise.resolve({ enquiryId });
      const statuses = async (p: Person) => {
        const out: number[] = [];
        await as(p, `GET /api/v1/shared/enquiries/${enquiryId}`);
        out.push((await threadGet(new Request("http://localhost"), { params })).status);
        await as(p, `POST /api/v1/shared/enquiries/${enquiryId}/reply`);
        out.push((await threadReply(new Request("http://localhost", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ body: "ZZ In June." }) }), { params })).status);
        await as(p, `POST /api/v1/community/enquiries/${enquiryId}/close`);
        out.push((await threadClose(new Request("http://localhost", { method: "POST" }), { params })).status);
        return out;
      };
      for (const p of others) expect((await statuses(p)).filter((status) => status < 400), `${kind}, somebody not named`).toEqual([]);
      expect(await db.enquiry.findUniqueOrThrow({ where: { id: enquiryId }, select: { status: true, _count: { select: { messages: true } } } })).toEqual({ status: "OPEN", _count: { messages: 1 } });
      expect(await statuses(contact), `${kind}, its named contact`).toEqual([200, 201, 200]);
    }
  });
});

/* ------------------------------------------------------------------ S05 */

describe("EXTRA-S05: 260 questions, 150 new and 110 closed", () => {
  let admin: Person;
  beforeAll(async () => {
    const schoolId = await college("Inbox", ["WEBSITE"]);
    admin = await person(schoolId, "Inbox Admin", "ADMIN");
    // Of the newest hundred, 70 are new and 30 closed; the older 160 are 80 and 80.
    await db.schoolSiteEnquiry.createMany({ data: Array.from({ length: 260 }, (_, i) => question(schoolId, i, i < 100 ? (i % 10 < 7 ? "NEW" : "CLOSED") : i % 2 ? "NEW" : "CLOSED", i + 1)) });
  });

  it("the tabs say 150 and 110, and every new question can be reached", async () => {
    const ctx = await as(admin);
    const inbox = await siteInbox(ctx);
    const html = words(draw(React.createElement(EnquiriesSection, { inbox, when: (iso: string) => iso })));
    expect([...html.matchAll(/(New|Closed) \((\d+)\)/g)].map((m) => `${m[1]} ${m[2]}`)).toEqual(["New 150", "Closed 110"]);
    expect(html).toContain("Showing 100 of 150.");
    const first = inbox.enquiries.filter((e) => e.status === "NEW");
    const rest = await siteInbox(ctx, "NEW", first.at(-1)!.id);
    expect(new Set([...first, ...rest.enquiries].map((e) => e.id)).size).toBe(150);
    expect(rest.enquiries).toHaveLength(50);
  });

  it("the door pages the same way", async () => {
    await as(admin);
    const first = await (await siteEnquiriesGet(new Request("http://localhost/api/v1/admin/site/enquiries?status=NEW"))).json();
    const next = await (await siteEnquiriesGet(new Request(`http://localhost/api/v1/admin/site/enquiries?status=NEW&before=${first.enquiries.at(-1).id}`))).json();
    expect([first.enquiries.length, next.enquiries.length, next.counts.NEW]).toEqual([100, 50, 150]);
  });
});

/* ------------------------------------------------------------------ S11 */

describe("EXTRA-S11: a college founded in 1962 and set up here in July 2026", () => {
  let schoolId = "";
  let admin: Person;
  const page = async () => {
    await as(admin);
    return words(draw(await SchoolProfilePage({ params: Promise.resolve({ schoolId }) })));
  };
  beforeAll(async () => {
    schoolId = await college("Sixty Two", ["WEBSITE", "ACADEMICS"]);
    admin = await person(schoolId, "Founded Admin", "ADMIN");
    await db.school.update({ where: { id: schoolId }, data: { profilePublishedAt: new Date(), profileAbout: "ZZ words", admissionsContactMembershipId: admin.membershipId } });
    const department = await db.department.create({ data: { schoolId, code: "ZZSCI", name: "ZZ Science" }, select: { id: true } });
    await db.programme.createMany({ data: [1, 2, 3].map((n) => ({ schoolId, departmentId: department.id, code: `ZZP${n}`, name: `ZZ Programme ${n}`, level: "UG", durationYears: 3, regulator: "UGC", ...(n === 3 ? { archivedAt: new Date() } : {}) })) });
  });

  it("gives no year while none is kept, never 2026, and counts its programmes", async () => {
    const seen = await page();
    expect(seen.match(/(?:Since|Founded) \d{4}|\d{4} (?:Since|Founded)/)?.[0] ?? "no year", "the year the page gives").toBe("no year");
    expect(seen).toMatch(/Programmes 2|2 Programmes/);
  });

  it("gives 1962 once the college's own published website says it", async () => {
    await publishWebsite(schoolId, { language: "en", foundedYear: 1962 });
    expect(await page()).toMatch(/Founded 1962|1962 Founded/);
  });
});

/* ------------------------------------------------------------------ S04 */

describe("EXTRA-S04: sixty rows with the columns name, class and email", () => {
  const list = (label: string) => ["name,class,email", ...Array.from({ length: 60 }, (_, i) => `ZZ Fresher ${label} ${i},,${mail(`fresher-${label}-${i}`)}`)].join("\n");
  const send = (path: string, csv: string) => new Request(`http://localhost${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ csv }) });

  it("at a college, sixty students with their own address and nobody invited as a parent", async () => {
    const schoolId = await college("Intake", []);
    const admin = await person(schoolId, "Intake Admin", "ADMIN");
    await as(admin);
    const res = await intakePost(send("/api/v1/admin/people/intake", list("c")));
    expect(res.status).toBe(200);
    expect(await db.invite.count({ where: { schoolId, role: "PARENT" } }), "invitations addressed to parents").toBe(0);
    const students = await db.membership.findMany({ where: { schoolId, role: "STUDENT" }, select: { user: { select: { email: true } } } });
    expect(students).toHaveLength(60);
    expect(students.filter((s) => s.user.email?.startsWith("zz-gapsite-fresher-c-"))).toHaveLength(60);
    // What the office is shown before it admits anybody says the same.
    const preview = await (await previewPost(send("/api/v1/office/intake/preview", list("c2")))).json();
    expect(preview.recognised).toMatchObject({ pupilEmail: true, guardianEmail: false });
  }, 120_000);

  it("at a college a column that says guardian still invites the parent; the student's own address never does", async () => {
    const schoolId = await college("Guardian", []);
    await as(await person(schoolId, "Guardian Admin", "ADMIN"));
    const own = mail("own"), parent = mail("parent");
    const csv = `name,email,guardian email\nZZ Asha,${own},${parent}\nZZ Bina,${mail("same")},${mail("same")}`;
    expect((await intakePost(send("/api/v1/admin/people/intake", csv))).status).toBe(200);
    const invites = await db.invite.findMany({ where: { schoolId, role: "PARENT" }, select: { email: true } });
    expect(invites.map((i) => i.email)).toEqual([parent]);
  });

  it("at a school a lone email column stays the parent's", async () => {
    const schoolId = await college("School", [], "SCHOOL");
    await as(await person(schoolId, "School Admin", "ADMIN"));
    const preview = await (await previewPost(send("/api/v1/office/intake/preview", list("s")))).json();
    expect(preview.recognised).toMatchObject({ pupilEmail: false, guardianEmail: true });
  });
});

/* ------------------------------------------------------------------ L11 */

describe("EXTRA-L11: 1,200 graduates a year for five years", () => {
  let admin: Person;
  let members: string[] = [];
  beforeAll(async () => {
    const schoolId = await college("Alumni", ["ALUMNI"]);
    admin = await person(schoolId, "Alumni Admin", "ADMIN");
    members = await crowd(schoolId, "alum", 6000, "ALUMNUS", (i) => new Date(Date.UTC(2022 + (i % 5), 5, 15)));
    await db.alumniProfile.createMany({ data: members.slice(0, 700).map((membershipId, i) => ({ schoolId, membershipId, userId: users.find((u) => u === membershipId.replace("zzgs-m-", "zzgs-u-"))!, listed: true, mentor: i < 600 })) });
    await db.alumniGift.createMany({ data: Array.from({ length: 400 }, (_, i) => ({ schoolId, alumnusMembershipId: members[i]!, kind: "DONATION", amountRupees: 100, receiptRef: `ZZ${i}`, onKey: "2026-06-01", recordedByUserId: admin.userId })) });
  }, 180_000);

  it("the batches add up to 6,000 on both pages, batch by batch", async () => {
    const ctx = await as(admin);
    const office = await alumniForOffice(ctx);
    const collegeSide = await alumniCollegeAdmin(ctx);
    expect(office.batches.reduce((a, b) => a + b.count, 0), "the batches on the office's page").toBe(6000);
    expect(collegeSide.batches.map((b) => [b.batchYear, b.alumni, b.listed])).toEqual(office.batches.map((b) => [b.year, b.count, b.listed]));
    expect(office.batches.map((b) => b.count)).toEqual([1200, 1200, 1200, 1200, 1200]);
    expect(collegeSide.batches.reduce((a, b) => a + b.gifts, 0), "every gift, past the three hundred listed").toBe(400);
    expect(office).toMatchObject({ found: 6000, mentors: 600, muted: 0 });
  }, 60_000);

  it("the page says how many of them it lists, and the search finds one past the first 500", async () => {
    await as(admin);
    expect(words(draw(await AdminAlumniPage({ searchParams: Promise.resolve({}) })))).toContain("Showing the first 500 of 6000.");
    const found = await alumniForOffice(await as(admin), "alum 05995");
    expect(found.alumni.map((a) => a.membershipId)).toEqual([members[5995]]);
  }, 60_000);
});

/* ------------------------------------------------------------- L14, Q06 */

describe("EXTRA-L14: 250 teachers and 900 publications", () => {
  let admin: Person;
  beforeAll(async () => {
    const schoolId = await college("Average", ["IQAC"]);
    admin = await person(schoolId, "Average Admin", "ADMIN");
    const teachers = await crowd(schoolId, "teach", 250, "FACULTY", () => new Date("2020-06-15T00:00:00Z"));
    await db.researchItem.createMany({ data: Array.from({ length: 900 }, (_, i) => ({ schoolId, kind: "PUBLICATION", title: `ZZ Paper ${i}`, indexing: "SCOPUS", year: 2018 + (i % 9), facultyMembershipId: teachers[i % 250]! })) });
  }, 60_000);

  it("the average is 3.6 for each teacher, the years are named, and the dean's desk counts the same 900", async () => {
    const register = await researchRegister(await as(admin));
    expect(register.perTeacher.publications, "publications for each teacher").toBe(3.6);
    expect(register.perTeacher).toEqual({ teachers: 250, publications: 3.6, books: 0, fromYear: 2018, toYear: 2026 });
    expect(words(draw(await RegistersPage({ searchParams: Promise.resolve({}) } as never)))).toContain("Teachers: 250 · Publications per teacher: 3.6 · Books per teacher: 0 · all years on the register: 2018–2026");
    expect((await researchDesk(await as(admin))).totals).toMatchObject({ items: 900, publications: 900 });
  }, 60_000);
});

describe("EXTRA-Q06: 40 publications, 33 by present teachers, 5 by one who left and 2 with no teacher named", () => {
  let admin: Person;
  beforeAll(async () => {
    const schoolId = await college("Totals", ["IQAC"]);
    admin = await person(schoolId, "Totals Admin", "ADMIN");
    const [present, left] = [await person(schoolId, "Present", "FACULTY"), await person(schoolId, "Left", "FACULTY", { leftAt: new Date("2025-05-31T00:00:00Z") })];
    const paper = (n: number, facultyMembershipId: string | null, year: number) => Array.from({ length: n }, (_, i) => ({ schoolId, kind: "PUBLICATION", title: `ZZ Paper ${year} ${i}`, indexing: "SCOPUS", year, facultyMembershipId }));
    await db.researchItem.createMany({ data: [
      ...paper(33, present.membershipId, 2026), ...paper(5, left.membershipId, 2024), ...paper(2, null, 2025),
      { schoolId, kind: "PROJECT", title: "ZZ Grant", year: 2026, amountLakhs: 4.5, facultyMembershipId: present.membershipId },
      { schoolId, kind: "SEED_MONEY", title: "ZZ Seed money", year: 2026, amountLakhs: 10, facultyMembershipId: present.membershipId },
    ] });
  });

  it("the figure at the top and the yearly lines both say 40, and seed money is not money received", async () => {
    await as(admin);
    const html = words(draw(await ResearchDeskPage()));
    expect(html.match(/Publications (\d+)/)?.[1], "the publications at the top of the page").toBe("40");
    expect([...html.matchAll(/20\d\d: publications (\d+)/g)].reduce((a, m) => a + Number(m[1]), 0)).toBe(40);
    expect(html).toContain("2024–2026");
    const d = await (await researchGet(new Request("http://localhost/api/v1/duties/research"))).json();
    expect(d.totals).toEqual({ items: 42, publications: 40, projects: 1, amountLakhs: 4.5, fromYear: 2024, toYear: 2026, seedGrants: 1 });
    expect(d.byYear.reduce((a: number, y: { amountLakhs: number }) => a + y.amountLakhs, 0)).toBe(4.5);
  });

  it("the register and the dean's desk name the same years, also when the oldest item is no publication", async () => {
    await db.researchItem.create({ data: { schoolId: admin.schoolId, kind: "PATENT", title: "ZZ Patent", year: 2011 } });
    const { totals } = await researchDesk(await as(admin));
    const { perTeacher } = await researchRegister(await as(admin));
    expect([perTeacher.fromYear, perTeacher.toYear]).toEqual([2011, 2026]);
    expect([totals.fromYear, totals.toYear]).toEqual([2011, 2026]);
  });
});
