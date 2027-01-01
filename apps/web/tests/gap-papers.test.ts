/**
 * THE RESEARCH REGISTER (gaps of the college side, 24 December 2026):
 *
 *   RESEARCH-05  a paper had no journal, authors or identifiers, belonged to one teacher or was entered twice, and could be
 *                removed but not corrected; nobody checked an entry
 *   RESEARCH-15  a patent did not tell filed, published and granted apart
 *   RESEARCH-17  citations, a teacher's researcher numbers and a retracted paper had no place
 *   RESEARCH-18  a teaching case and a fellowship had no kind, and a grant no agency or amount used
 *   and two faults: money given for a conference counted as a book, and the year field did not say where an entry counts.
 *
 * ZZ colleges of this suite's own, removed by the ids collected here. The clock stands at 24 December 2026.
 */
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { PrismaClient } from "@prisma/client";
import { nbaSetUpSaveSchema, researchItemSaveSchema, researchItemSchema, researchItemUpdateSchema, RESEARCH_KINDS } from "@edulink/contracts";

(globalThis as { React?: typeof React }).React = React;
vi.mock("next/cache", () => ({ revalidatePath: () => undefined, revalidateTag: () => undefined }));
vi.mock("next/navigation", async (importOriginal) => ({ ...(await importOriginal<typeof import("next/navigation")>()), useRouter: () => ({ push() {}, replace() {}, refresh() {} }), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));

import { createSession, getSession } from "@/lib/session";
import { __resetCookies, __setHeaders } from "./stubs/next-headers";
import { I18nProvider } from "@/lib/i18n/provider";
import { dictionaryAsset } from "@/lib/i18n/asset";
import { ToastProvider } from "@/components/ui/toast";
import { FORM_IDLE } from "@/lib/form-state";
import { gatherFacts } from "@/lib/iqac-facts";
import { addResearchItem, checkResearchItem, facultyRecords, iqacOverview, myFacultyProfile, removeResearchItem, researchRegister, updateResearchItem } from "@/lib/iqac";
import { researchDesk } from "@/lib/duty-desks";
import { snapshotOf } from "@/lib/faculty-profile";
import { authorizeFileRead } from "@/lib/files";
import { aisheSurvey } from "@/lib/aishe-answers";
import { lockReturn } from "@/lib/council-filings";
import { buildFiling } from "@/lib/iqac-filings";
import { saveResearcherIds } from "@/lib/researcher-ids";
import { keepNba } from "@/lib/nba-paper";
import { saveNbaSetUp } from "@/lib/nba-report";
import { citedTitle } from "@/lib/research-items";
import { TeacherResearch } from "@/components/iqac/teacher-research";
import RegistersPage from "@/app/(app)/iqac/registers/page";
import ResearchDeskPage from "@/app/(app)/duties/research/page";
import { addResearchAction, updateResearchAction } from "@/app/(app)/iqac/actions";
import { GET, POST } from "@/app/api/v1/iqac/research/route";
import { POST as postUpdate } from "@/app/api/v1/iqac/research/[itemId]/route";
import { POST as postCheck } from "@/app/api/v1/iqac/research/[itemId]/check/route";
import { POST as postNumbers } from "@/app/api/v1/iqac/researcher-ids/route";

const db = new PrismaClient();
const STAMP = Date.now();
const schools: string[] = [];
const users: string[] = [];
const files: string[] = [];
const mail = (who: string) => `zz-gappapers-${who}-${STAMP}@test.invalid`;

async function college(label: string, kind = "COLLEGE", modules = ["IQAC", "ACADEMICS"]): Promise<string> {
  const { id } = await db.school.create({ data: { name: `ZZ Gap papers ${label} ${STAMP}`, slug: `zz-gap-papers-${schools.length}-${STAMP}`, code: `ZGP${schools.length}${String(STAMP).slice(-7)}`, contactEmail: mail(`office-${schools.length}`), timezone: "Asia/Kolkata", isTestFixture: true, verifiedAt: new Date(), kind, createdAt: new Date("2024-07-01T06:00:00Z") }, select: { id: true } });
  schools.push(id);
  await db.schoolModule.createMany({ data: modules.map((module) => ({ schoolId: id, module })) });
  return id;
}
type Person = { userId: string; membershipId: string; schoolId: string; role: string };
async function person(schoolId: string, name: string, role: string): Promise<Person> {
  const user = await db.user.create({ data: { name: `ZZ Papers ${name}`, email: mail(`${name.toLowerCase().replace(/[^a-z0-9]/g, "")}-${users.length}`) }, select: { id: true } });
  users.push(user.id);
  const m = await db.membership.create({ data: { userId: user.id, schoolId, role, status: "ACTIVE", joinedAt: new Date("2020-06-15T00:00:00Z") }, select: { id: true } });
  return { userId: user.id, membershipId: m.id, schoolId, role };
}
const record = (p: Person) => db.facultyRecord.create({ data: { schoolId: p.schoolId, membershipId: p.membershipId, designation: "ASSISTANT_PROFESSOR", appointment: "REGULAR", highestQualification: "PHD", joinedOn: "2020-06-15" } });
async function as(p: Person, route?: string) {
  __resetCookies();
  __setHeaders(route ? { "x-edulink-route": route } : {});
  await createSession(p.userId, { schoolId: p.schoolId, role: p.role as never });
  const ctx = await getSession();
  if (!ctx) throw new Error("no session");
  return ctx;
}
const post = (body: unknown) => new Request("http://localhost/api", { method: "POST", headers: { "Content-Type": "application/json", Origin: "http://localhost" }, body: JSON.stringify(body) });
const draw = (node: React.ReactNode) => renderToStaticMarkup(React.createElement(I18nProvider, { locale: "en", href: dictionaryAsset("en").href } as Parameters<typeof I18nProvider>[0], React.createElement(ToastProvider, null, node)));
const words = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/&amp;/g, "&").replace(/\s+/g, " ");
/** "saved", or the key of the refusal. */
const saving = (p: Promise<unknown>) => p.then(() => "saved", (e: unknown) => (e as { key?: string }).key ?? String(e));

const paper = (title: string, more: object = {}) => researchItemSaveSchema.parse({ kind: "PUBLICATION", title, indexing: "SCOPUS", year: 2026, ...more });
const change = (more: object) => researchItemUpdateSchema.parse(more);
type Register = Awaited<ReturnType<typeof researchRegister>>;
const entry = (r: Register, title: string) => r.items.find((i) => i.title === title)!;

beforeAll(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-24T06:00:00Z"));
});
afterAll(async () => {
  vi.useRealTimers();
  __resetCookies();
  __setHeaders({});
  if (files.length) await db.iqacFile.deleteMany({ where: { fileId: { in: files } } });
  for (const id of schools) await db.school.delete({ where: { id } });
  if (users.length) await db.user.deleteMany({ where: { id: { in: users } } });
  await db.$disconnect();
}, 120_000);

describe("RESEARCH-05: a paper is entered once, with its journal, identifiers and teachers, and can be corrected", () => {
  let s = "";
  let iqac: Person, office: Person, asha: Person, bala: Person, chitra: Person, head: Person, principal: Person;
  beforeAll(async () => {
    s = await college("Register");
    [iqac, office, asha, bala, chitra, head, principal] = [await person(s, "Desk", "IQAC"), await person(s, "Office", "ADMIN"), await person(s, "Asha", "FACULTY"), await person(s, "Bala", "FACULTY"), await person(s, "Chitra", "FACULTY"), await person(s, "Head", "HOD"), await person(s, "Principal", "PRINCIPAL")];
    const physics = await db.department.create({ data: { schoolId: s, name: "ZZ Physics", code: "ZZPHY", hodMembershipId: head.membershipId }, select: { id: true } });
    await db.departmentFaculty.createMany({ data: [asha, head].map((p) => ({ schoolId: s, departmentId: physics.id, membershipId: p.membershipId })) });
    for (const p of [asha, bala, chitra, head]) await record(p);
  }, 60_000);
  const notices = (p: Person) => db.notification.findMany({ where: { userId: p.userId }, select: { title: true } }).then((r) => r.map((n) => n.title));

  it("a paper of two teachers counts once for the college and once for each of them", async () => {
    const r = await addResearchItem(await as(asha), paper("ZZ On springs", { facultyIds: [bala.membershipId], detail: { journal: "ZZ Journal of Springs", volume: "12", issue: "3", pages: "1-9", doi: "https://doi.org/10.1000/ABC.7", issn: "03785955", isbn: "978-0-306-40615-7", authors: ["Asha", "Bala", "An outsider"], affiliation: "ZZ College, Pune", publishedOn: "2026-09-01" } }));
    const i = entry(r, "ZZ On springs");
    expect(i.faculty.map((f) => f.name)).toEqual(["ZZ Papers Asha", "ZZ Papers Bala"]);
    expect(i.detail).toEqual({ journal: "ZZ Journal of Springs", volume: "12", issue: "3", pages: "1-9", doi: "10.1000/abc.7", issn: "0378-5955", isbn: "9780306406157", authors: ["Asha", "Bala", "An outsider"], affiliation: "ZZ College, Pune", publishedOn: "2026-09-01" });
    expect((await gatherFacts(s, "2026-06-01", "2027-05-31", {})).facts.papers, "the college").toBe(1);
    const mine = await researchRegister(await as(bala));
    expect(mine.items.map((x) => x.title), "on the second teacher's own register").toEqual(["ZZ On springs"]);
    expect(mine.perTeacher).toMatchObject({ teachers: 1, publications: 1 });
    expect((await myFacultyProfile(await as(bala)))!.publications).toBe(1);
    const desk = await researchDesk(await as(office));
    expect(desk.perFaculty.filter((f) => f.publications === 1).map((f) => f.name).sort()).toEqual(["ZZ Papers Asha", "ZZ Papers Bala"]);
    expect(desk.totals.publications).toBe(1);
    // The register names each of them, and still does after one has left.
    const named = async () => (await researchDesk(await as(office))).items.find((x) => x.title === "ZZ On springs")!.facultyName;
    expect(await named()).toBe("ZZ Papers Asha, ZZ Papers Bala");
    await db.membership.update({ where: { id: bala.membershipId }, data: { leftAt: new Date("2026-12-23T06:00:00Z") } });
    expect(await named(), "one of them has left").toBe("ZZ Papers Asha, ZZ Papers Bala");
    await db.membership.update({ where: { id: bala.membershipId }, data: { leftAt: null } });
    expect((await facultyRecords(await as(office))).items.filter((x) => x.publications === 1)).toHaveLength(2);
    expect((await snapshotOf(s, bala.membershipId, new Date()))!.research.map((x) => x.title)).toEqual(["ZZ On springs"]);
    expect(await notices(bala), "the colleague is told, once").toEqual(["You are named on “ZZ On springs” in the research register."]);
    expect(await notices(asha), "whoever wrote it is not").toEqual([]);
  });

  it("the same paper is not entered twice, whatever the capitals, and the teacher is put on the first entry when asked", async () => {
    const again = (more: object = {}) => as(chitra).then((ctx) => addResearchItem(ctx, paper("ZZ On springs, again", { detail: { doi: "10.1000/Abc.7" }, ...more })));
    expect(await saving(again())).toBe("papers.refuseDoiThere");
    expect(await saving(again({ joinDoi: true }))).toBe("saved");
    const all = await researchRegister(await as(iqac));
    expect(all.items.map((i) => i.title)).toEqual(["ZZ On springs"]);
    expect(all.items[0]!.faculty.map((f) => f.name)).toEqual(["ZZ Papers Asha", "ZZ Papers Bala", "ZZ Papers Chitra"]);
    expect(await notices(asha)).toEqual(["A colleague's name was added to “ZZ On springs” in the research register."]);
    // Taken off herself again.
    const ctx = await as(chitra);
    expect(await saving(updateResearchItem(ctx, all.items[0]!.id, change({ facultyIds: [asha.membershipId, bala.membershipId] })))).toBe("saved");
    expect((await researchRegister(ctx)).items).toEqual([]);
  });

  it("two teachers who send one paper at the same time leave one entry; a second press leaves one too", async () => {
    const [a, b] = [await as(asha), await as(bala)];
    const both = await Promise.all([a, b].map((ctx) => saving(addResearchItem(ctx, paper("ZZ At once", { detail: { doi: "10.1000/once" } })))));
    expect(both.sort()).toEqual(["papers.refuseDoiThere", "saved"]);
    await Promise.all([1, 2].map(() => addResearchItem(a, paper("ZZ Pressed twice"))));
    expect(await db.researchItem.count({ where: { schoolId: s, title: { in: ["ZZ At once", "ZZ Pressed twice"] } } })).toBe(2);
    await db.researchItem.deleteMany({ where: { schoolId: s, title: { in: ["ZZ At once", "ZZ Pressed twice"] } } });
  });

  it("a wrong identifier or a day to come is refused in words", async () => {
    const ctx = await as(asha);
    const say = (detail: object) => saving(addResearchItem(ctx, paper("ZZ Wrong", { detail })));
    expect(await say({ doi: "springs/7" })).toBe("papers.refuseDoi");
    expect(await say({ issn: "0378-5954" })).toBe("papers.refuseIssn");
    expect(await say({ issn: "2434-561X" })).toBe("saved");
    expect(await say({ isbn: "9780306406158" })).toBe("papers.refuseIsbn");
    expect(await say({ publishedOn: "2026-12-25" })).toBe("papers.refuseFuture");
    await db.researchItem.deleteMany({ where: { schoolId: s, title: "ZZ Wrong" } });
  });

  it("it is corrected by its teachers, their head and the desk, and by nobody else; what is left out stays", async () => {
    const id = entry(await researchRegister(await as(iqac)), "ZZ On springs").id;
    const fix = async (p: Person, more: object) => saving(updateResearchItem(await as(p), id, change(more)));
    expect(await fix(chitra, { title: "ZZ Mine now" }), "a teacher who is not on it").toBe("iqac.refuseNoItem");
    expect(await fix(principal, { title: "ZZ Mine now" }), "the principal reads").toBe("access.wrongRoleForThisAction");
    const other = await person(await college("Elsewhere"), "Stranger", "IQAC");
    expect(await fix(other, { title: "ZZ Mine now" }), "another college's desk").toBe("iqac.refuseNoItem");
    expect(await fix(bala, { indexing: "WEB_OF_SCIENCE" })).toBe("saved");
    expect(await fix(head, { year: 2025 }), "the head of the first teacher's department").toBe("saved");
    expect(entry(await researchRegister(await as(iqac)), "ZZ On springs")).toMatchObject({ indexing: "WEB_OF_SCIENCE", year: 2025, detail: { doi: "10.1000/abc.7" } });
    expect(await fix(bala, { facultyIds: [bala.membershipId] }), "a colleague takes the first teacher off").toBe("papers.refuseOthersName");
    expect(await fix(asha, { facultyIds: [bala.membershipId, asha.membershipId] }), "the first gives the entry away").toBe("papers.refuseOwnName");
    expect(await fix(asha, { facultyIds: [asha.membershipId, principal.membershipId] })).toBe("iqac.refuseNotTeacher");
    expect(await saving(removeResearchItem(await as(bala), id)), "a colleague does not remove it").toBe("iqac.refuseNoItem");
    expect(await fix(iqac, { year: 2026 })).toBe("saved");
    const log = await db.auditLog.findMany({ where: { schoolId: s, action: "iqac.research.update", targetId: id }, select: { meta: true } });
    expect(log.length).toBeGreaterThan(3);
    expect(log.map((l) => l.meta).join(), "no title and no name in the log").not.toMatch(/springs|Papers/);
  });

  it("the desk checks an entry as it read it, and every change asks for a new check", async () => {
    const desk = await as(iqac);
    const { id, updatedAt } = entry(await researchRegister(desk), "ZZ On springs");
    expect(await saving(checkResearchItem(await as(asha), id, { checked: true }))).toBe("access.wrongRoleForThisAction");
    await updateResearchItem(await as(asha), id, change({ detail: { ...entry(await researchRegister(await as(asha)), "ZZ On springs").detail, publisher: "ZZ Press" } }));
    expect(await saving(checkResearchItem(desk, id, { checked: true, seen: updatedAt })), "changed since it was read").toBe("papers.refuseChanged");
    const seen = entry(await researchRegister(desk), "ZZ On springs").updatedAt;
    const r = await checkResearchItem(desk, id, { checked: true, seen });
    expect(entry(r, "ZZ On springs").checkedOn).toBe("2026-12-24");
    expect(r.notChecked).toBe(0);
    expect(await saving(updateResearchItem(await as(bala), id, change({ title: "ZZ From an old page", seen })))).toBe("papers.refuseChanged");
    // Nothing changed: the check stands.
    await updateResearchItem(await as(asha), id, change({ title: "ZZ On springs" }));
    expect(entry(await researchRegister(desk), "ZZ On springs").checkedOn).toBe("2026-12-24");
    await updateResearchItem(await as(asha), id, change({ indexing: "SCOPUS" }));
    expect(entry(await researchRegister(desk), "ZZ On springs").checkedOn).toBeNull();
  });

  it("once the yearly report of its year is filed, what it counted stays; the journal, citations and a retraction do not wait", async () => {
    const ctx = await as(asha);
    const { id, detail } = entry(await researchRegister(ctx), "ZZ On springs");
    const f = await db.collegeFiling.create({ data: { schoolId: s, kind: "AQAR", year: 2026, status: "SIGNED_OFF", format: "text", body: "x", hash: "x", generatedAt: new Date("2027-01-02T06:00:00Z") }, select: { id: true } });
    expect(await saving(updateResearchItem(ctx, id, change({ title: "ZZ Another title" })))).toBe("papers.refuseSignedYearly");
    // Made again: the newest paper is a draft.
    const draft = await db.collegeFiling.create({ data: { schoolId: s, kind: "AQAR", year: 2026, status: "DRAFT", format: "text", body: "x", hash: "x", generatedAt: new Date("2027-01-03T06:00:00Z") }, select: { id: true } });
    expect(await saving(updateResearchItem(ctx, id, change({ title: "ZZ On springs, mended" })))).toBe("saved");
    await db.collegeFiling.update({ where: { id: f.id }, data: { status: "FILED" } });
    for (const more of [{ title: "ZZ On springs" }, { year: 2025 }, { kind: "BOOK" }, { indexing: "UGC_CARE" }, { facultyIds: [asha.membershipId] }]) expect(await saving(updateResearchItem(ctx, id, change(more))), JSON.stringify(more)).toBe("papers.refuseFiledYearly");
    expect(await saving(removeResearchItem(ctx, id))).toBe("papers.refuseFiledYearly");
    expect(await saving(updateResearchItem(ctx, id, change({ detail: { ...detail, citations: [{ source: "SCOPUS", count: 4, on: "2026-12-24" }] } })))).toBe("saved");
    expect(await saving(updateResearchItem(ctx, id, change({ retractedOn: "2026-12-24" })))).toBe("saved");
    await db.collegeFiling.deleteMany({ where: { id: { in: [f.id, draft.id] } } });
    expect(await saving(updateResearchItem(ctx, id, change({ title: "ZZ On springs", retractedOn: null })))).toBe("saved");
  });

  it("every teacher on an entry opens its paper, and no other", async () => {
    const fileId = `zz-gap-papers-${STAMP}.pdf`;
    files.push(fileId);
    await db.iqacFile.create({ data: { schoolId: s, fileId, title: "ZZ On springs", purpose: "RESEARCH", uploadedByUserId: asha.userId, uploadedByMembershipId: asha.membershipId } });
    await db.researchItem.updateMany({ where: { schoolId: s, title: "ZZ On springs" }, data: { fileId } });
    const opens = async (p: Person) => (await authorizeFileRead(fileId, await as(p))).allowed;
    expect([await opens(bala), await opens(chitra)]).toEqual([true, false]);
  });
});

describe("RESEARCH-15 and RESEARCH-18: patents by their steps, and the kinds that were missing", () => {
  let s = "";
  let iqac: Person, teacher: Person, second: Person;
  beforeAll(async () => {
    s = await college("Patents");
    [iqac, teacher, second] = [await person(s, "Desk two", "IQAC"), await person(s, "Inventor", "FACULTY"), await person(s, "Fellow", "FACULTY")];
  }, 60_000);
  const patent = (p: object) => ({ kind: "PATENT", indexing: "NONE", detail: { authors: ["Inventor"], patent: p } });

  it("one patent stands in the year it was filed, the year it was published and the year it was granted", async () => {
    const ctx = await as(teacher);
    const say = (p: object) => saving(addResearchItem(ctx, paper("ZZ A refused patent", patent(p))));
    expect(await say({ status: "GRANTED", filedOn: "2024-02-01" }), "granted, and no day").toBe("papers.refusePatentDay");
    expect(await say({ status: "FILED", filedOn: "2024-02-01", grantedOn: "2026-01-01" }), "a later step's day").toBe("papers.refusePatentStatus");
    expect(await say({ filedOn: "2024-02-01" })).toBe("papers.refusePatentStatus");
    expect(await say({ status: "PUBLISHED", filedOn: "2026-02-01", publishedOn: "2025-02-01" })).toBe("papers.refusePatentOrder");
    expect(await say({ status: "FILED", filedOn: "2026-12-25" })).toBe("papers.refuseFuture");
    await addResearchItem(ctx, paper("ZZ A valve", patent({ status: "GRANTED", applicationNo: "202421000001", grantNo: "500001", office: "Mumbai", filedOn: "2024-02-01", publishedOn: "2025-08-01", grantedOn: "2026-12-24" })));
    const r = await addResearchItem(ctx, paper("ZZ A pump", patent({ status: "PUBLISHED", publishedOn: "2025-01-01", prototype: true })));
    expect(r.patentYears).toEqual([{ year: 2026, filed: 0, published: 0, granted: 1 }, { year: 2025, filed: 0, published: 2, granted: 0 }, { year: 2024, filed: 1, published: 0, granted: 0 }]);
    const page = words(draw(await RegistersPage({ searchParams: Promise.resolve({}) }).catch(async () => (await as(iqac), RegistersPage({ searchParams: Promise.resolve({}) })))));
    expect(page).toContain("Patents by calendar year");
    expect(page).toMatch(/2025 0 2 0/);
    expect(page).toContain("Granted · 500001");
  });

  it("a teaching case, a fellowship and a model have kinds of their own, which an installed phone reads as the nearest old one", async () => {
    const ctx = await as(teacher);
    await addResearchItem(ctx, paper("ZZ A case", { kind: "BOOK", detailKind: "TEACHING_CASE", detail: { publisher: "ZZ Case Centre", agency: "dropped" } }));
    await addResearchItem(ctx, paper("ZZ A model", { kind: "PATENT", detailKind: "PROTOTYPE" }));
    await addResearchItem(ctx, paper("ZZ A fellowship", { kind: "AWARD", detailKind: "FELLOWSHIP", detail: { agency: "ZZ Council", level: "NATIONAL" }, facultyIds: [second.membershipId] }));
    __setHeaders({});
    const answer = (await (await GET(new Request("http://localhost/api/v1/iqac/research"))).json()) as { items: { title: string; kind: string; detailKind?: string; detail?: object }[] };
    expect(answer.items.filter((i) => i.detailKind).map((i) => [i.title, i.kind, i.detailKind, i.detail]).sort()).toEqual([
      ["ZZ A case", "BOOK", "TEACHING_CASE", { publisher: "ZZ Case Centre" }],
      ["ZZ A fellowship", "AWARD", "FELLOWSHIP", { agency: "ZZ Council", level: "NATIONAL" }],
      ["ZZ A model", "PATENT", "PROTOTYPE", undefined],
    ]);
    expect(answer.items.every((i) => (RESEARCH_KINDS as readonly string[]).includes(i.kind) && researchItemSchema.safeParse(i).success)).toBe(true);
    const { facts } = await gatherFacts(s, "2026-06-01", "2027-05-31", {});
    expect(facts.teachersAwarded, "awards, recognition and fellowships: two teachers on one entry").toBe(2);
    expect([facts.books, facts.bookChapters, facts.papers], "a teaching case is none of these").toEqual([0, 0, 0]);
    const desk = await researchDesk(await as(await person(s, "Office two", "ADMIN")));
    expect(desk.perFaculty.find((f) => f.membershipId === teacher.membershipId), "a model is no patent").toMatchObject({ patents: 2, books: 0 });
  });

  it("money given for a conference is support and no paper, unless it says where the paper was printed", async () => {
    const ctx = await as(iqac);
    const give = (title: string, more: object = {}) => addResearchItem(ctx, paper(title, { kind: "CONFERENCE", amountLakhs: 0.06, facultyMembershipId: teacher.membershipId, ...more }));
    await give("ZZ Travel to a conference");
    await addResearchItem(ctx, paper("ZZ A conference paper", { kind: "CONFERENCE", facultyMembershipId: second.membershipId }));
    const count = async () => (await gatherFacts(s, "2026-06-01", "2027-05-31", {})).facts;
    expect((await count()).books, "the paper alone").toBe(1);
    expect((await researchRegister(ctx)).perTeacher.books).toBe(0.5);
    await give("ZZ Travel, with the paper in the proceedings", { detail: { isbn: "0-306-40615-2" } });
    expect((await count()).books).toBe(2);
    expect((await count()).teachersSupported, "the support is still counted").toBe(1);
    expect(await saving(give("ZZ Travel of two", { facultyIds: [second.membershipId] }))).toBe("papers.refuseShared");
  });

  it("a grant says who gave it and how much is spent, up to what was given", async () => {
    const ctx = await as(teacher);
    const seed = (usedPaise: number) => saving(addResearchItem(ctx, paper(`ZZ Seed ${usedPaise}`, { kind: "SEED_MONEY", amountLakhs: 1.5, detail: { agency: "The college", usedPaise } })));
    expect(await seed(15_000_001)).toBe("papers.refuseUsed");
    expect(await seed(15_000_000)).toBe("saved");
  });
});

describe("RESEARCH-17: citations, retracted papers and researcher numbers", () => {
  let s = "";
  let iqac: Person, office: Person, teacher: Person, mate: Person, bare: Person;
  beforeAll(async () => {
    s = await college("Citations");
    [iqac, office, teacher, mate, bare] = [await person(s, "Desk three", "IQAC"), await person(s, "Office three", "ADMIN"), await person(s, "Cited", "FACULTY"), await person(s, "Mate", "FACULTY"), await person(s, "Bare", "FACULTY")];
    for (const p of [teacher, mate]) await record(p);
    const counts = [[2, 5], [3], [0], [9]];
    const ctx = await as(teacher);
    for (const [i, list] of counts.entries()) await addResearchItem(ctx, paper(`ZZ Cited ${i}`, { facultyIds: [mate.membershipId], year: 2025, detail: { citations: list.map((count, n) => ({ source: "SCOPUS", count, on: `2026-1${n}-01` })) } }));
  }, 60_000);

  it("the latest count of each paper is added up, with the h-index of the register's papers", async () => {
    const r = await researchRegister(await as(iqac));
    expect(r.citations).toEqual([{ source: "SCOPUS", papers: 4, count: 17, hIndex: 3 }]);
    expect(words(draw(await RegistersPage({ searchParams: Promise.resolve({}) })))).toContain("Scopus: citations: 17, over papers: 4; h-index 3");
  });

  it("a retracted paper stays on the list and leaves every count", async () => {
    const desk = await as(iqac);
    const all = async () => {
      const [facts, register, dean, survey, yearly, records, snapshot, home] = [(await gatherFacts(s, "2025-06-01", "2026-05-31", {})).facts, await researchRegister(await as(iqac)), await researchDesk(await as(office)), await aisheSurvey(await as(iqac), 2025), await buildFiling(s, "AQAR", 2025, null), await facultyRecords(await as(office)), (await snapshotOf(s, mate.membershipId, new Date()))!, await iqacOverview(await as(iqac))];
      const lines = survey.blocks.find((b) => b.code === "RESEARCH")!.lines;
      return { facts: facts.papers, average: register.perTeacher.publications, dean: dean.totals.publications, ofMate: dean.perFaculty.find((f) => f.membershipId === mate.membershipId)!.publications, year: dean.byYear[0]!.publications, survey: Number(lines.find((l) => /publication/i.test(l.field))?.value), yearly: yearly.figures["3.2.1"], record: records.items.find((x) => x.membershipId === mate.membershipId)!.publications, public: snapshot.research.length, home: home.counts.research, listed: register.items.length };
    };
    const before = await all();
    expect(before).toMatchObject({ facts: 4, average: 1.33, dean: 4, ofMate: 4, year: 4, survey: 4, record: 4, public: 4, home: 4, listed: 4 });
    const id = entry(await researchRegister(desk), "ZZ Cited 3").id;
    const retract = (more: object) => as(iqac).then((ctx) => saving(updateResearchItem(ctx, id, change(more))));
    expect(await retract({ retractedOn: "2026-12-25" })).toBe("papers.refuseFuture");
    expect(await retract({ retractedOn: "2026-12-24", detail: { publishedOn: "2026-12-24", retractedReason: "ZZ the data" } }), "on the day it came out").toBe("saved");
    const after = await all();
    expect(after).toMatchObject({ facts: 3, average: 1, dean: 3, ofMate: 3, year: 3, survey: 3, record: 3, public: 3, home: 3, listed: 4 });
    expect([before.yearly, after.yearly], "papers to a teacher in the yearly report").toEqual([1.33, 1]);
    expect((await researchRegister(await as(iqac))).citations[0]).toMatchObject({ papers: 3, count: 8, hIndex: 2 });
    expect(await db.notification.count({ where: { userId: mate.userId, title: { contains: "retracted" } } }), "each of its teachers is told once").toBe(1);
    expect(words(draw(await RegistersPage({ searchParams: Promise.resolve({}) })))).toContain("retracted on 24 Dec 2026, in no count (ZZ the data)");
    expect(words(draw(await (await as(office), ResearchDeskPage())))).toContain("retracted on 24 Dec 2026, in no count");
    const award = entry(await addResearchItem(await as(iqac), paper("ZZ An award", { kind: "AWARD" })), "ZZ An award").id;
    expect(await saving(updateResearchItem(await as(iqac), award, change({ retractedOn: "2026-12-01" })))).toBe("papers.refuseRetractKind");
  });

  it("a teacher whose public page is up is told that it names the paper until they publish the page again; the others are not", async () => {
    const id = entry(await researchRegister(await as(iqac)), "ZZ Cited 0").id;
    await db.facultyRecord.updateMany({ where: { membershipId: teacher.membershipId }, data: { publicProfileAt: new Date("2026-12-20T06:00:00Z") } });
    const last = (p: Person) => db.notification.findFirstOrThrow({ where: { userId: p.userId, titleKey: "papers.notifyRetracted", body: { contains: "ZZ Cited 0" } }, select: { title: true, body: true } });
    expect(await saving(updateResearchItem(await as(iqac), id, change({ retractedOn: "2026-12-22" })))).toBe("saved");
    const [title, kept] = ["A paper of yours is marked as retracted", "“ZZ Cited 0”. It stays in the research register and is in no count."];
    expect(await last(teacher)).toEqual({ title, body: `${kept} If your public page names it, it stays there until you publish the page again.` });
    expect(await last(mate)).toEqual({ title, body: kept });
    expect(await saving(updateResearchItem(await as(iqac), id, change({ retractedOn: null })))).toBe("saved");
  });

  it("the engineering report's list names every teacher of a paper with its journal, and no retracted one", async () => {
    const e = await college("Engineering");
    await db.school.update({ where: { id: e }, data: { streamsJson: JSON.stringify(["ENGINEERING"]) } });
    const [desk, first, other] = [await person(e, "Desk five", "IQAC"), await person(e, "Mechanic", "FACULTY"), await person(e, "Civil", "FACULTY")];
    const { id: departmentId } = await db.department.create({ data: { schoolId: e, code: "MECH", name: "ZZ Mechanical" }, select: { id: true } });
    const { id: programmeId } = await db.programme.create({ data: { schoolId: e, departmentId, code: "BE", name: "ZZ BE", level: "UG", durationYears: 4, intake: 60, regulator: "AICTE", stream: "ENGINEERING" }, select: { id: true } });
    const ctx = await as(desk);
    await saveNbaSetUp(ctx, nbaSetUpSaveSchema.parse({ programmeId, year: 2025, format: "TIER2_2025" }));
    const on = { year: 2025, departmentId, facultyMembershipId: first.membershipId, facultyIds: [other.membershipId] };
    await addResearchItem(ctx, paper("ZZ Gears", { ...on, detail: { journal: "ZZ Gear Letters", volume: "4" } }));
    const bad = entry(await addResearchItem(ctx, paper("ZZ Withdrawn gears", on)), "ZZ Withdrawn gears").id;
    const list = async () => (await keepNba(e, programmeId, 2025)).kept.register.map((x) => [x.title, x.by]);
    expect(await list()).toHaveLength(2);
    await updateResearchItem(ctx, bad, change({ retractedOn: "2026-12-01" }));
    expect(await list()).toEqual([["ZZ Gears · ZZ Gear Letters, 4", "ZZ Papers Mechanic, ZZ Papers Civil"]]);
  });

  it("a joint paper entered under another department stands in the report of each teacher's own, as on the head's list", async () => {
    const e = await college("Joint");
    await db.school.update({ where: { id: e }, data: { streamsJson: JSON.stringify(["ENGINEERING"]) } });
    const [desk, mechanic, builder] = [await person(e, "Desk joint", "IQAC"), await person(e, "Joint mechanic", "FACULTY"), await person(e, "Joint builder", "FACULTY")];
    const department = async (code: string, membershipId: string) => {
      const { id } = await db.department.create({ data: { schoolId: e, code, name: `ZZ ${code}` }, select: { id: true } });
      await db.departmentFaculty.create({ data: { schoolId: e, departmentId: id, membershipId } });
      return id;
    };
    const [mech, civil] = [await department("MECH", mechanic.membershipId), await department("CIVIL", builder.membershipId)];
    const programmeId = async (code: string, departmentId: string) => (await db.programme.create({ data: { schoolId: e, departmentId, code, name: `ZZ ${code}`, level: "UG", durationYears: 4, intake: 60, regulator: "AICTE", stream: "ENGINEERING" }, select: { id: true } })).id;
    const ctx = await as(desk);
    const list = async (id: string) => {
      await saveNbaSetUp(ctx, nbaSetUpSaveSchema.parse({ programmeId: id, year: 2025, format: "TIER2_2025" }));
      return (await keepNba(e, id, 2025)).kept.register.map((x) => x.title);
    };
    const [ofMech, ofCivil] = [await programmeId("BEM", mech), await programmeId("BEC", civil)];
    const of = { year: 2025, departmentId: civil, facultyMembershipId: builder.membershipId };
    await addResearchItem(ctx, paper("ZZ A joint", { ...of, facultyIds: [mechanic.membershipId] }));
    await addResearchItem(ctx, paper("ZZ B wall", of));
    expect(await list(ofMech), "the mechanic's own department").toEqual(["ZZ A joint"]);
    expect(await list(ofCivil), "the department named on the entries").toEqual(["ZZ A joint", "ZZ B wall"]);
  });

  it("a teacher writes their own numbers and the office anybody's; a slip or another's number is refused", async () => {
    const save = async (p: Person, ids: object, membershipId?: string) => saving(saveResearcherIds(await as(p), { ids, ...(membershipId ? { membershipId } : {}) }));
    expect(await save(teacher, { orcid: "0000-0002-1825-0098" })).toBe("papers.refuseOrcid");
    expect(await save(teacher, { orcid: "https://orcid.org/0000-0002-1825-0097", scopus: "7004212771" })).toBe("saved");
    expect((await myFacultyProfile(await as(teacher)))!.researcherIds).toEqual({ orcid: "0000-0002-1825-0097", scopus: "7004212771" });
    expect(await save(mate, { scopus: "7004212771" })).toBe("papers.refuseNumberTaken");
    expect(await save(mate, { scopus: "123456" }, teacher.membershipId), "another's").toBe("iqac.refuseNotTeacher");
    expect(await save(office, { scopus: "", vidwan: "12345" }, teacher.membershipId)).toBe("saved");
    expect((await facultyRecords(await as(office))).items.find((x) => x.membershipId === teacher.membershipId)!.researcherIds).toEqual({ orcid: "0000-0002-1825-0097", vidwan: "12345" });
    expect(await save(bare, { orcid: "0000-0002-1694-233X" }), "before the office has made the record").toBe("papers.refuseNoRecord");
    expect(await save(iqac, { orcid: "0000-0002-1694-233X" }, mate.membershipId), "the desk reads records").toBe("access.wrongRoleForThisAction");
  });
});

describe("what the second reading found", () => {
  let s = "";
  let iqac: Person, asha: Person, bala: Person, headA: Person, headB: Person;
  let physics = "";
  beforeAll(async () => {
    s = await college("Second");
    [iqac, asha, bala, headA, headB] = [await person(s, "Desk six", "IQAC"), await person(s, "First", "FACULTY"), await person(s, "Second", "FACULTY"), await person(s, "Head A", "HOD"), await person(s, "Head B", "HOD")];
    const dept = async (code: string, head: Person, of: Person) => {
      const { id } = await db.department.create({ data: { schoolId: s, name: `ZZ ${code}`, code, hodMembershipId: head.membershipId }, select: { id: true } });
      await db.departmentFaculty.create({ data: { schoolId: s, departmentId: id, membershipId: of.membershipId } });
      return id;
    };
    physics = await dept("ZZA", headA, asha);
    await dept("ZZB", headB, bala);
  }, 60_000);
  const idOf = async (title: string) => entry(await researchRegister(await as(iqac)), title).id;
  const fix = async (p: Person, title: string, more: object) => saving(updateResearchItem(await as(p), await idOf(title), change(more)));
  const filing = (kind: string) => db.collegeFiling.create({ data: { schoolId: s, kind, year: 2026, status: "FILED", format: "text", body: "x", hash: "x", generatedAt: new Date("2027-01-02T06:00:00Z") }, select: { id: true } });

  it("the filed national survey holds the number of papers, patents, projects and consultancies, so it closes these and nothing else", async () => {
    const ctx = await as(iqac);
    await addResearchItem(ctx, paper("ZZ Counted paper", { facultyMembershipId: asha.membershipId, detail: { doi: "10.1000/counted" } }));
    await addResearchItem(ctx, paper("ZZ Uncounted book", { kind: "BOOK", facultyMembershipId: asha.membershipId }));
    const { id } = await filing("AISHE");
    expect(await fix(iqac, "ZZ Counted paper", { year: 2025 })).toBe("papers.refuseFiledSurvey");
    expect(await fix(iqac, "ZZ Counted paper", { kind: "BOOK" })).toBe("papers.refuseFiledSurvey");
    expect(await saving(removeResearchItem(await as(iqac), await idOf("ZZ Counted paper")))).toBe("papers.refuseFiledSurvey");
    expect(await fix(iqac, "ZZ Counted paper", { indexing: "WEB_OF_SCIENCE" }), "the survey names no index").toBe("saved");
    expect(await saving(addResearchItem(await as(bala), paper("ZZ The same", { joinDoi: true, detail: { doi: "10.1000/counted" } }))), "nor a teacher").toBe("saved");
    expect(await fix(iqac, "ZZ Uncounted book", { year: 2025 }), "it counts no books").toBe("saved");
    expect(await saving(removeResearchItem(await as(iqac), await idOf("ZZ Uncounted book")))).toBe("saved");
    await db.collegeFiling.delete({ where: { id } });
  });

  it("a head corrects an entry of the department that names no teacher, and is not put on it", async () => {
    await addResearchItem(await as(iqac), paper("ZZ The department's own", { kind: "CONSULTANCY", amountLakhs: 0, departmentId: physics }));
    const itemId = await idOf("ZZ The department's own");
    await as(headA);
    const page = draw(await TeacherResearch({ role: "HOD", back: "/hod/research", edit: itemId }));
    const typed = /name="facultyMembershipId" value="([^"]*)"/.exec(page)?.[1];
    expect(typed, "the head's own name is not typed into the form").toBe("");
    const f = new FormData();
    for (const [k, v] of Object.entries({ back: "/hod/research", itemId, kind: "CONSULTANCY", title: "ZZ The department's own", year: "2026", amountLakhs: "0", facultyMembershipId: typed!, "detail.agency": "ZZ Works" })) f.append(k, v);
    expect(await updateResearchAction(FORM_IDLE, f)).toMatchObject({ ok: true });
    expect(entry(await researchRegister(await as(iqac)), "ZZ The department's own")).toMatchObject({ faculty: [], detail: { agency: "ZZ Works" } });
  });

  it("the head of a colleague's department takes off nobody of another department; whoever is taken off is told", async () => {
    await addResearchItem(await as(asha), paper("ZZ Of two departments", { facultyIds: [bala.membershipId] }));
    expect(await fix(headB, "ZZ Of two departments", { facultyIds: [bala.membershipId] })).toBe("papers.refuseOthersName");
    expect(await fix(headB, "ZZ Of two departments", { facultyIds: [bala.membershipId, asha.membershipId] }), "nor puts their own first").toBe("papers.refuseOthersName");
    const off = () => db.notification.count({ where: { userId: bala.userId, title: { contains: "no longer names you" } } });
    expect(await fix(headB, "ZZ Of two departments", { facultyIds: [asha.membershipId] }), "their own teacher").toBe("saved");
    expect(await off()).toBe(1);
    expect(await fix(headA, "ZZ Of two departments", { facultyIds: [asha.membershipId, bala.membershipId] })).toBe("saved");
    await removeResearchItem(await as(asha), await idOf("ZZ Of two departments"));
    expect(await off(), "and when the entry itself goes").toBe(2);
  });

  it("two entries with one title and different amounts are two, however fast; a slow second press is one", async () => {
    const ctx = await as(iqac);
    const give = (amountLakhs: number) => addResearchItem(ctx, paper("ZZ Travel", { kind: "CONFERENCE", facultyMembershipId: asha.membershipId, amountLakhs }));
    await give(0.1);
    await give(0.2);
    await give(0.2);
    expect(await db.researchItem.count({ where: { schoolId: s, title: "ZZ Travel" } })).toBe(2);
  });

  it("a teacher attaches only a document of their own, as whoever is on an entry opens it", async () => {
    const [ashas, balas] = [`zz-gap-papers-a-${STAMP}.pdf`, `zz-gap-papers-b-${STAMP}.pdf`];
    files.push(ashas, balas);
    for (const [fileId, p] of [[ashas, asha], [balas, bala]] as const) await db.iqacFile.create({ data: { schoolId: s, fileId, title: "ZZ Draft", purpose: "RESEARCH", uploadedByUserId: p.userId, uploadedByMembershipId: p.membershipId } });
    expect(await saving(addResearchItem(await as(bala), paper("ZZ Not mine", { fileId: ashas })))).toBe("iqac.refuseFile");
    expect((await authorizeFileRead(ashas, await as(bala))).allowed).toBe(false);
    expect(await saving(addResearchItem(await as(bala), paper("ZZ Mine", { fileId: balas })))).toBe("saved");
    expect(await fix(bala, "ZZ Mine", { fileId: ashas })).toBe("iqac.refuseFile");
    expect(await fix(bala, "ZZ Mine", { fileId: balas, year: 2025 }), "the one that is there").toBe("saved");
  });

  it("a reason for a retraction needs its day, and goes when the retraction is taken back", async () => {
    const reason = { detail: { journal: "ZZ J", retractedReason: "ZZ the figures" } };
    expect(await saving(addResearchItem(await as(asha), paper("ZZ Withdrawn", reason)))).toBe("papers.refuseRetractDay");
    await addResearchItem(await as(asha), paper("ZZ Withdrawn", { detail: { journal: "ZZ J" } }));
    expect(await fix(iqac, "ZZ Withdrawn", reason)).toBe("papers.refuseRetractDay");
    expect(await fix(iqac, "ZZ Withdrawn", { ...reason, retractedOn: "2026-12-20" })).toBe("saved");
    expect(await fix(iqac, "ZZ Withdrawn", { retractedOn: null })).toBe("saved");
    expect(entry(await researchRegister(await as(iqac)), "ZZ Withdrawn")).toMatchObject({ retractedOn: null, detail: { journal: "ZZ J" } });
    expect(entry(await researchRegister(await as(iqac)), "ZZ Withdrawn").detail).not.toHaveProperty("retractedReason");
  });

  it("a DOI that is there takes no second teacher where money was given, and no nobody", async () => {
    await addResearchItem(await as(iqac), paper("ZZ Paid paper", { kind: "CONFERENCE", amountLakhs: 0.06, facultyMembershipId: asha.membershipId, detail: { doi: "10.1000/paid" } }));
    const join = async (p: Person) => saving(addResearchItem(await as(p), paper("ZZ Paid paper", { kind: "CONFERENCE", joinDoi: true, detail: { doi: "10.1000/paid" } })));
    expect(await join(bala)).toBe("papers.refuseShared");
    expect(await join(iqac), "the desk named no teacher").toBe("papers.refuseJoinNobody");
  });
});

describe("the pages and the doors", () => {
  let s = "";
  let teacher: Person, mate: Person, iqac: Person;
  beforeAll(async () => {
    s = await college("Pages");
    [teacher, mate, iqac] = [await person(s, "Writer", "FACULTY"), await person(s, "Friend", "FACULTY"), await person(s, "Desk four", "IQAC")];
    await record(teacher);
  }, 60_000);
  const form = (boxes: Record<string, string | string[]>) => {
    const f = new FormData();
    for (const [k, v] of Object.entries(boxes)) for (const x of [v].flat()) f.append(k, x);
    return f;
  };

  it("the teacher's page says in which academic year the entry counts, adds with the form and corrects with it", async () => {
    await as(teacher);
    const page = draw(await TeacherResearch({ role: "FACULTY", back: "/faculty/research" }));
    expect(words(page)).toContain("Counts in the academic year 2026-27.");
    expect(page).toContain('name="detail.doi"');
    expect(page).toContain('name="ids.orcid"');
    const boxes = { back: "/faculty/research", kind: "PUBLICATION", title: "ZZ Typed", indexing: "SCOPUS", year: "2027", facultyMembershipId: teacher.membershipId, colleagues: [mate.membershipId], "detail.journal": "ZZ Letters", "detail.authors": "One\r\nTwo", "detail.doi": "10.1000/typed" };
    expect((await addResearchAction(FORM_IDLE, form(boxes))).ok).toBe(true);
    const twice = await addResearchAction(FORM_IDLE, form({ ...boxes, title: "ZZ Typed again" }));
    expect(twice).toMatchObject({ ok: false, field: "detail.doi" });
    expect(twice.message).toContain("“ZZ Typed”");
    const item = entry(await researchRegister(await as(teacher)), "ZZ Typed");
    const edit = draw(await TeacherResearch({ role: "FACULTY", back: "/faculty/research", edit: item.id }));
    expect(edit).toContain('value="ZZ Letters"');
    expect(words(edit)).toContain("Counts in the academic year 2027-28.");
    const fixed = await updateResearchAction(FORM_IDLE, form({ ...boxes, itemId: item.id, seen: item.updatedAt, kind: "FELLOWSHIP", title: "ZZ Typed", "detail.level": "STATE", "cite.0.count": "" }));
    expect(fixed).toMatchObject({ ok: true });
    expect(entry(await researchRegister(await as(teacher)), "ZZ Typed")).toMatchObject({ kind: "AWARD", detailKind: "FELLOWSHIP", detail: { level: "STATE" } });
    const back = await updateResearchAction(FORM_IDLE, form({ ...boxes, itemId: item.id, "cite.0.source": "SCOPUS", "cite.0.count": "6", "cite.0.on": "2026-12-01", "cite.1.source": "OTHER", "cite.1.count": "", "cite.1.on": "2026-12-24", retractedOn: "" }));
    expect(back).toMatchObject({ ok: true });
    expect(entry(await researchRegister(await as(teacher)), "ZZ Typed").detail).toEqual({ journal: "ZZ Letters", authors: ["One", "Two"], doi: "10.1000/typed", citations: [{ source: "SCOPUS", count: 6, on: "2026-12-01" }] });
  });

  it("the doors answer with the register and refuse in words", async () => {
    const id = (await db.researchItem.findFirstOrThrow({ where: { schoolId: s }, select: { id: true } })).id;
    const params = { params: Promise.resolve({ itemId: id }) };
    await as(teacher);
    const old = (await (await POST(post({ kind: "PUBLICATION", title: "ZZ From an installed phone", indexing: "SCOPUS", year: 2026, amountLakhs: null, facultyMembershipId: null, departmentId: null, fileId: null }))).json()) as { items: { title: string }[] };
    expect(old.items.map((i) => i.title)).toContain("ZZ From an installed phone");
    expect((await postCheck(post({ checked: true }), params)).status, "a teacher checks nothing").toBe(403);
    const bad = await postUpdate(post({ detail: { doi: "x" } }), params);
    expect([bad.status, ((await bad.json()) as { issues: Record<string, string> }).issues["detail.doi"]]).toEqual([422, "A DOI begins with 10. and has a slash, such as 10.1000/xyz123."]);
    expect((await postNumbers(post({ ids: { googleScholar: "abcDEF123456" } }))).status).toBe(200);
    await as(iqac);
    expect((await postCheck(post({ checked: true }), params)).status).toBe(200);
    expect((await researchRegister(await as(iqac))).notChecked).toBe(1);
  });

  it("a college with nothing recorded, and a school, which has no register", async () => {
    const empty = await college("Empty");
    const r = await researchRegister(await as(await person(empty, "Alone", "IQAC")));
    expect(r).toMatchObject({ items: [], patentYears: [], citations: [], retracted: 0, notChecked: 0, perTeacher: { publications: 0, fromYear: null } });
    const school = await college("School", "SCHOOL", []);
    expect(await saving(as(await person(school, "Clerk", "ADMIN")).then((ctx) => researchRegister(ctx)))).not.toBe("saved");
  });

  it("the engineering report's list prints the journal and the identifier after the title", () => {
    expect(citedTitle("ZZ T", JSON.stringify({ journal: "J", volume: "1", issue: "2", pages: "3-4", doi: "10.1000/x" }))).toBe("ZZ T · J, 1(2), 3-4 · DOI 10.1000/x");
    expect(citedTitle("ZZ T", null)).toBe("ZZ T");
  });
});

describe("the papers that hold an entry, and until when it can be put right", () => {
  let s = "";
  let teacher: Person, iqac: Person;
  let cycleId = "";
  /** A paper made on this day of 2027, as it stands; the entries below are written on 24 December 2026. */
  const held = (kind: string, status: string, day: string, more: object = {}) => db.collegeFiling.create({ data: { schoolId: s, kind, year: 2025, status, format: "text", body: "x", hash: "x", generatedAt: new Date(`2027-01-${day}T06:00:00Z`), ...more }, select: { id: true } });
  const add = async (title: string, more: object = {}) => entry(await addResearchItem(await as(teacher), paper(title, { year: 2025, ...more })), title).id;
  const told = async (work: Promise<unknown>) => work.then(() => ({ key: "saved" }), (e: { key?: string; status?: number; vars?: object; field?: string }) => ({ key: e.key, status: e.status, vars: e.vars, field: e.field }));
  const none = async () => void (await db.collegeFiling.deleteMany({ where: { schoolId: s } }));
  beforeAll(async () => {
    s = await college("Held");
    [teacher, iqac] = [await person(s, "Holder", "FACULTY"), await person(s, "Desk held", "IQAC")];
    cycleId = (await db.accreditationCycle.create({ data: { schoolId: s, framework: "AFFILIATED_2023", institutionType: "AFFILIATED_UG", windowFrom: "2021-06-01", windowTo: "2026-05-31" }, select: { id: true } })).id;
  }, 60_000);

  beforeEach(none);

  it("an entry added after the report was made is not one it holds: it goes to its own year, or off", async () => {
    for (const kind of ["AQAR", "SSR", "AISHE"]) {
      const { id } = await held(kind, "FILED", "01", { generatedAt: new Date("2026-12-22T06:00:00Z"), cycleId: kind === "SSR" ? cycleId : null });
      const [moved, gone, desk] = [await add(`ZZ ${kind} moved`), await add(`ZZ ${kind} gone`), await add(`ZZ ${kind} desk`)];
      expect(await saving(updateResearchItem(await as(teacher), moved, change({ year: 2026 }))), `${kind}: moved`).toBe("saved");
      expect(await saving(removeResearchItem(await as(teacher), gone)), `${kind}: removed`).toBe("saved");
      expect(await saving(updateResearchItem(await as(iqac), desk, change({ year: 2026 }))), `${kind}: by the desk`).toBe("saved");
      await db.collegeFiling.delete({ where: { id } });
    }
  });

  it.each([["AQAR", "Yearly", { year: "2025-26" }], ["SSR", "Study", { years: "2021-22 – 2025-26" }]] as const)("%s: closed while the principal has it and once it is filed, and after the signature until it is made again; each time the refusal says so", async (kind, name, vars) => {
    const of = kind === "SSR" ? { cycleId } : {};
    const id = await add(`ZZ ${kind} counted`, { detail: { journal: "ZZ Letters" } });
    const mate = await add(`ZZ ${kind} from another year`, { year: 2026 });
    const { id: first } = await held(kind, "DRAFT", "02", of);
    const now = (status: string, at = first) => db.collegeFiling.update({ where: { id: at }, data: { status } });
    const tries = async () => [await told(removeResearchItem(await as(teacher), id)), await told(updateResearchItem(await as(iqac), id, change({ title: "ZZ Other" })))];
    for (const [status, key] of [["AWAITING_SIGNOFF", `papers.refuseSent${name}`], ["SIGNED_OFF", `papers.refuseSigned${name}`], ["FILED", `papers.refuseFiled${name}`]] as const) {
      await now(status);
      expect(await tries(), status).toEqual([{ key, status: 409, vars, field: undefined }, { key, status: 409, vars, field: undefined }]);
      expect(await told(updateResearchItem(await as(teacher), mate, change({ year: 2025 }))), `${status}: moved in`).toMatchObject({ key: `papers.refuseInto${name}`, vars, field: "year" });
      // The principal signs what a retraction or a book's number would change; afterwards both are still written.
      expect(await saving(updateResearchItem(await as(teacher), id, change({ detail: { journal: `ZZ ${status}` } }))), `${status}: the journal`).toBe("saved");
      expect(await saving(updateResearchItem(await as(teacher), id, change({ retractedOn: "2026-12-24" }))), `${status}: retracted`).toBe(status === "AWAITING_SIGNOFF" ? key : "saved");
      if (status !== "AWAITING_SIGNOFF") await updateResearchItem(await as(teacher), id, change({ retractedOn: null }));
    }
    // Signed and made again: open, until the new one is sent. Filed: closed whatever is made after it.
    await now("SIGNED_OFF");
    const { id: second } = await held(kind, "DRAFT", "03", of);
    expect(await saving(updateResearchItem(await as(iqac), id, change({ indexing: "WEB_OF_SCIENCE" })))).toBe("saved");
    await now("AWAITING_SIGNOFF", second);
    expect((await tries()).map((x) => x.key)).toEqual([`papers.refuseSent${name}`, `papers.refuseSent${name}`]);
    await now("RETURNED", second);
    await now("FILED");
    expect((await tries()).map((x) => x.key)).toEqual([`papers.refuseFiled${name}`, `papers.refuseFiled${name}`]);
    await none();
    expect(await saving(removeResearchItem(await as(teacher), id))).toBe("saved");
  });

  it("a report signed after the newer draft was made still holds its entries: only one made since the signature opens them", async () => {
    const id = await add("ZZ Signed late");
    await held("AQAR", "SIGNED_OFF", "02", { signedOffAt: new Date("2027-01-05T06:00:00Z") });
    await held("AQAR", "DRAFT", "03");
    expect(await saving(removeResearchItem(await as(teacher), id))).toBe("papers.refuseSignedYearly");
    await held("AQAR", "DRAFT", "06");
    expect(await saving(removeResearchItem(await as(teacher), id))).toBe("saved");
  });

  it("a removal waits for the sending of the report that counts the entry, and then finds it closed", async () => {
    const id = await add("ZZ Sent meanwhile");
    const { id: report } = await held("AQAR", "DRAFT", "02");
    const ctx = await as(teacher);
    let removed: Promise<string> = Promise.resolve("");
    await db.$transaction(async (raw) => {
      await lockReturn(raw as never, { schoolId: s, kind: "AQAR", year: 2025, departmentId: null });
      removed = saving(removeResearchItem(ctx, id));
      await new Promise((r) => setTimeout(r, 1500));
      await raw.collegeFiling.update({ where: { id: report }, data: { status: "AWAITING_SIGNOFF" } });
    }, { timeout: 20_000 });
    expect(await removed).toBe("papers.refuseSentYearly");
  }, 40_000);

  it("the survey that is filed keeps its agreements in force too, and nothing already entered is moved into its counts", async () => {
    const desk = await as(iqac);
    const agreement = async (title: string, more: object = {}) => entry(await addResearchItem(desk, paper(title, { kind: "MOU", indexing: "NONE", year: 2024, ...more })), title).id;
    const [running, over] = [await agreement("ZZ Running"), await agreement("ZZ Over", { year: 2020, endsOn: "2022-05-31" })];
    const late = await add("ZZ Of the next year", { year: 2026 });
    await held("AISHE", "FILED", "02");
    expect(await saving(updateResearchItem(desk, running, change({ endsOn: "2025-01-31" })))).toBe("papers.refuseFiledSurvey");
    expect(await saving(removeResearchItem(desk, running))).toBe("papers.refuseFiledSurvey");
    expect(await saving(updateResearchItem(desk, running, change({ endsOn: "2027-01-31" }))), "in force in that year still").toBe("saved");
    expect(await saving(updateResearchItem(desk, over, change({ endsOn: "2022-06-30" })))).toBe("saved");
    expect(await told(updateResearchItem(await as(teacher), late, change({ year: 2025 })))).toMatchObject({ key: "papers.refuseIntoSurvey", vars: { year: "2025-26" }, field: "year" });
  });
});
