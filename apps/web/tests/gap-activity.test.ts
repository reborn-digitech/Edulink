/**
 * What the research and activity registers give the accreditation file (23 December 2026), with the figures the faults were
 * found with: an agreement counted by the year it was signed, active or not (NAAC-13); a course counted again each year it
 * ran, national days counted as extension work, one event counted once for each line, a share cut without a word, the
 * placement desk's trainings left out and no staff for a head of department to name (NAAC-17); and seed money counted among
 * the projects. Every college and person here is this file's own and is removed at the end by its id.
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
import { I18nProvider } from "@/lib/i18n/provider";
import { dictionaryAsset } from "@/lib/i18n/asset";
import { ToastProvider } from "@/components/ui/toast";
import { gatherFacts } from "@/lib/iqac-facts";
import { addActivity, addResearchItem, listActivities, openCycle, predictorFor, removeResearchItem, researchRegister } from "@/lib/iqac";
import { addCorpsActivity, corpsDesk } from "@/lib/corps";
import { researchDesk } from "@/lib/duty-desks";
import { buildFiling } from "@/lib/iqac-filings";
import RegistersPage from "@/app/(app)/iqac/registers/page";
import ResearchDeskPage from "@/app/(app)/duties/research/page";
import { TeacherResearch } from "@/components/iqac/teacher-research";
import { POST as activitiesPost } from "@/app/api/v1/iqac/activities/route";
import { POST as researchPost } from "@/app/api/v1/iqac/research/route";

const db = new PrismaClient();
const STAMP = Date.now();
const schools: string[] = [];
const users: string[] = [];
const mail = (who: string) => `zz-gapactivity-${who}-${STAMP}@test.invalid`;

async function college(label: string, modules: string[] = ["IQAC", "ACADEMICS"]): Promise<string> {
  const { id } = await db.school.create({
    data: { name: `ZZ Gap activity ${label} ${STAMP}`, slug: `zz-gap-activity-${schools.length}-${STAMP}`, code: `ZGA${schools.length}${String(STAMP).slice(-7)}`, contactEmail: mail(`office-${schools.length}`), timezone: "Asia/Kolkata", isTestFixture: true, verifiedAt: new Date(), kind: "COLLEGE", createdAt: new Date("2026-07-01T06:00:00Z") },
    select: { id: true },
  });
  schools.push(id);
  await db.schoolModule.createMany({ data: modules.map((module) => ({ schoolId: id, module })) });
  return id;
}

type Person = { userId: string; membershipId: string; schoolId: string; role: string };
async function person(schoolId: string, who: string, role: string): Promise<Person> {
  const user = await db.user.create({ data: { name: `ZZ Activity ${who}`, email: mail(`${who.toLowerCase().replace(/[^a-z0-9]/g, "")}-${users.length}`) }, select: { id: true } });
  users.push(user.id);
  const m = await db.membership.create({ data: { userId: user.id, schoolId, role, status: "ACTIVE", joinedAt: new Date("2020-06-15T00:00:00Z") }, select: { id: true } });
  return { userId: user.id, membershipId: m.id, schoolId, role };
}

async function as(p: Person, route?: string) {
  __resetCookies();
  __setHeaders(route ? { "x-edulink-route": route } : {});
  await createSession(p.userId, { schoolId: p.schoolId, role: p.role as never });
  const ctx = await getSession();
  if (!ctx) throw new Error("no session");
  return ctx;
}
const post = (body: unknown) => new Request("http://localhost/api", { method: "POST", headers: { "Content-Type": "application/json", Origin: "http://localhost" }, body: JSON.stringify(body) });

const draw = (node: React.ReactNode) =>
  renderToStaticMarkup(React.createElement(I18nProvider, { locale: "en", href: dictionaryAsset("en").href } as Parameters<typeof I18nProvider>[0], React.createElement(ToastProvider, null, node)));
const words = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/&amp;/g, "&").replace(/\s+/g, " ");
/** "saved", or the key of the refusal. */
const saving = (p: Promise<unknown>) => p.then(() => "saved", (e: unknown) => (e as { key?: string }).key ?? String(e));

const agreement = (schoolId: string, title: string, year: number, endsOn: string | null = null) => db.researchItem.create({ data: { schoolId, kind: "MOU", title, year, endsOn }, select: { id: true } }).then((r) => r.id);
const activity = (schoolId: string, kind: string, title: string, at: string, more: { participants?: number; hours?: number; theme?: string; agreementId?: string; participantIdsJson?: string } = {}) => db.activity.create({ data: { schoolId, kind, title, at, ...more }, select: { id: true } });
/** The five years from June 2020 to May 2025. */
const FIVE = ["2020-06-01", "2025-05-31"] as const;
const factsOf = (schoolId: string, from: string = FIVE[0], to: string = FIVE[1]) => gatherFacts(schoolId, from, to, {});

afterAll(async () => {
  __resetCookies();
  __setHeaders({});
  for (const id of schools) await db.school.delete({ where: { id } });
  if (users.length) await db.user.deleteMany({ where: { id: { in: users } } });
  await db.$disconnect();
}, 120_000);

/* --------------------------------------------------------------- NAAC-13 */

describe("NAAC-13: an agreement counts when it was in force and something was done under it", () => {
  let schoolId = "";
  let iqac: Person;
  const old: string[] = [];
  beforeAll(async () => {
    schoolId = await college("Agreements");
    iqac = await person(schoolId, "Coordinator", "IQAC");
    // Five signed in 2019 and still active; six in 2022, two of them with an activity and four never with one.
    for (let i = 0; i < 5; i += 1) {
      old.push(await agreement(schoolId, `ZZ Old agreement ${i}`, 2019));
      await activity(schoolId, "COLLABORATION", `ZZ Joint work ${i}`, `202${i}-08-10`, { agreementId: old[i] });
    }
    for (let i = 0; i < 6; i += 1) {
      const id = await agreement(schoolId, `ZZ New agreement ${i}`, 2022);
      if (i < 2) await activity(schoolId, "GUEST_LECTURE", `ZZ Lecture ${i}`, "2023-02-01", { agreementId: id });
    }
  }, 60_000);

  it("five of 2019 still active and six of 2022, four of which never had an activity, are 7", async () => {
    const g = await factsOf(schoolId);
    expect(g.facts.mous, "agreements counted").toBe(7);
    expect(g.evidence.mous!.map((e) => e.label)).toContain("ZZ Old agreement 0");
    expect(g.evidence.mous!.map((e) => e.label)).not.toContain("ZZ New agreement 5");
  });

  it("the predictor says how many are left out, and why", async () => {
    const ctx = await as(iqac);
    const { items } = await openCycle(ctx, { windowFrom: FIVE[0], windowTo: FIVE[1] });
    const p = await predictorFor(ctx, items[0]!.id);
    const mous = p.criteria.flatMap((c) => c.kis.flatMap((k) => k.metrics)).find((m) => m.formula === "MOUS")!;
    expect(mous.value).toBe(7);
    expect(mous.inputs[0]!.reason).toBe("4 agreements in force in this period are not counted, because no activity under them in it is on the register.");
  });

  it("the yearly report counts the year's own work, and names what it leaves out", async () => {
    // 2024-25: only the old agreement 4 had an activity in the year.
    expect((await factsOf(schoolId, "2024-06-01", "2025-05-31")).facts.mous).toBe(1);
    const built = await buildFiling(schoolId, "AQAR", 2024, null);
    expect(built.figures["3.4.2"]).toBe(1);
    expect(built.body).toContain("Agreements in force but not counted, as no activity under them in the period is on the register: 10");
  });

  it("neither an agreement that had ended nor an activity outside the period counts", async () => {
    const s = await college("Ended");
    const ended = await agreement(s, "ZZ Ended", 2015, "2018-05-31");
    await activity(s, "COLLABORATION", "ZZ After the end", "2021-01-10", { agreementId: ended });
    const before = await agreement(s, "ZZ Before", 2016);
    await activity(s, "COLLABORATION", "ZZ Before the period", "2019-01-10", { agreementId: before });
    const ending = await agreement(s, "ZZ Ending", 2017, "2021-05-31");
    await activity(s, "COLLABORATION", "ZZ In its last year", "2021-05-31", { agreementId: ending });
    const g = await factsOf(s);
    expect(g.facts.mous).toBe(1);
    expect(g.evidence.mous!.map((e) => e.label)).toEqual(["ZZ Ending"]);
  });

  it("an activity names an agreement of this college, in force on its day; an end is asked of an agreement alone", async () => {
    const other = await college("Neighbour");
    const theirs = await agreement(other, "ZZ Theirs", 2020);
    const paper = await db.researchItem.create({ data: { schoolId, kind: "PUBLICATION", title: "ZZ Paper", year: 2022, indexing: "SCOPUS" }, select: { id: true } });
    const ctx = await as(iqac);
    const act = (agreementId: string, at = "2023-03-01") => saving(addActivity(ctx, { kind: "COLLABORATION", title: "ZZ Named", at, participants: 5, participantMembershipIds: [], theme: null, departmentId: null, fileId: null, agreementId }));
    expect(await act(theirs), "another college's").toBe("iqac.refuseAgreement");
    expect(await act(paper.id), "a paper").toBe("iqac.refuseAgreement");
    expect(await act(old[0]!, "2018-03-01"), "before it began").toBe("iqac.refuseAgreementDay");
    expect(await act(old[0]!)).toBe("saved");
    const mou = { kind: "MOU", title: "ZZ With an end", indexing: "NONE", year: 2023, amountLakhs: null, facultyMembershipId: null, departmentId: null, fileId: null, endsOn: "2027-01-31" } as const;
    expect(await saving(addResearchItem(ctx, { ...mou, kind: "PATENT" })), "a patent has no end").toBe("iqac.refuseEndsOn");
    expect(await saving(addResearchItem(ctx, { ...mou, endsOn: "2022-01-31" })), "ends before it began").toBe("iqac.refuseEndsBefore");
    const saved = await researchPost(post(mou));
    expect(saved.status).toBe(200);
    const items = ((await saved.json()) as { items: { title: string; endsOn?: string; activities?: number }[] }).items;
    expect(items.find((i) => i.title === "ZZ With an end")).toMatchObject({ endsOn: "2027-01-31", activities: 0 });
  });

  it("an agreement an activity names is not taken off the register until the activity names it no more (24 December 2026)", async () => {
    const s = await college("Removed");
    const ctx = await as(await person(s, "Remover", "IQAC"));
    const id = await agreement(s, "ZZ Taken off", 2022);
    const { id: work } = await activity(s, "COLLABORATION", "ZZ Its work", "2022-09-01", { agreementId: id });
    expect((await factsOf(s)).facts.mous).toBe(1);
    expect(await saving(removeResearchItem(ctx, id))).toBe("iqac.activityDetail.refuseAgreementUsedOne");
    expect((await listActivities(ctx)).items).toMatchObject([{ title: "ZZ Its work", agreementId: id }]);
    await db.activity.update({ where: { id: work }, data: { agreementId: null } });
    await removeResearchItem(ctx, id);
    expect((await factsOf(s)).facts.mous).toBe(0);
    expect((await listActivities(ctx)).items).toMatchObject([{ title: "ZZ Its work", agreementId: null }]);
  });

  it("the register's page asks for the last day, says what does not count, and offers the agreements to an activity", async () => {
    await as(iqac);
    const html = draw(await RegistersPage({ searchParams: Promise.resolve({}) }));
    const said = words(html);
    expect(html).toContain('name="agreementId"');
    // The form asks what belongs to the kind chosen: the last day is asked of an agreement alone.
    const mou = await db.researchItem.findFirstOrThrow({ where: { schoolId, kind: "MOU" }, select: { id: true } });
    const form = draw(await RegistersPage({ searchParams: Promise.resolve({ edit: mou.id }) }));
    expect(form).toContain('name="endsOn"');
    expect(words(form)).toContain("An agreement with a body of the same trust does not count for NAAC: leave it out.");
    // The four of 2022, and the one with an end saved above.
    expect(said).toContain("5 agreements have no activity on the register, so NAAC's figure leaves them out.");
    expect(said).toContain("in force until 31 Jan 2027");
  });
});

/* --------------------------------------------------------------- NAAC-17 */

describe("NAAC-17: activities are counted as the manual counts them", () => {
  it("the same three 30-hour courses in each of five years are 3 courses", async () => {
    const s = await college("Courses");
    for (const y of [2020, 2021, 2022, 2023, 2024]) for (const title of ["ZZ Tally and GST", "ZZ Python", "ZZ Spoken English"]) await activity(s, "VALUE_ADDED_COURSE", title, `${y}-08-10`, { participants: 40, hours: 30 });
    const g = await factsOf(s);
    expect(g.facts.valueAddedCourses, "courses counted").toBe(3);
    expect(g.facts.valueAddedParticipants, "their students, run by run").toBe(600);
    expect(g.reasons.valueAddedCourses).toBeUndefined();
  });

  it("a course under 30 hours, or with none said, is left out and named as left out; one run with its hours speaks for the course", async () => {
    const s = await college("Hours");
    const iqac = await person(s, "Hours", "IQAC");
    await activity(s, "VALUE_ADDED_COURSE", "ZZ Short", "2021-08-10", { participants: 10, hours: 29 });
    await activity(s, "VALUE_ADDED_COURSE", "ZZ Unsaid", "2021-08-10", { participants: 20 });
    await activity(s, "VALUE_ADDED_COURSE", "ZZ Said once", "2021-08-10", { participants: 30 });
    await activity(s, "VALUE_ADDED_COURSE", "zz  said ONCE", "2022-08-10", { participants: 40, hours: 45 });
    // A short run of the same course adds no students.
    await activity(s, "VALUE_ADDED_COURSE", "ZZ Said once", "2023-08-10", { participants: 500, hours: 10 });
    // The same run recorded twice.
    await activity(s, "VALUE_ADDED_COURSE", "ZZ Said once", "2022-08-10", { participants: 35 });
    const { facts } = await factsOf(s);
    expect(facts.valueAddedCourses).toBe(1);
    expect(facts.valueAddedParticipants).toBe(70);
    const ctx = await as(iqac);
    const { items } = await openCycle(ctx, { windowFrom: FIVE[0], windowTo: FIVE[1] });
    const metric = (await predictorFor(ctx, items[0]!.id)).criteria.flatMap((c) => c.kis.flatMap((k) => k.metrics)).find((m) => m.formula === "VALUE_ADDED_COURSES")!;
    expect(metric.inputs[0]!.reason).toBe("2 courses are not counted, because the register does not show 30 hours or more for them.");
    expect(words(draw(await RegistersPage({ searchParams: Promise.resolve({}) })))).toContain("2 courses are not counted for NAAC, because the register does not show 30 hours or more for them.");
  });

  it("the hours are asked of a course, and of nothing else", async () => {
    const s = await college("Asked");
    const iqac = await person(s, "Asked", "IQAC");
    await as(iqac);
    const course = { kind: "VALUE_ADDED_COURSE", title: "ZZ Course", at: "2025-08-10", participants: 10 };
    const none = await activitiesPost(post(course));
    expect(none.status).toBe(422);
    expect(await none.text()).toContain("Say how many hours the course ran.");
    expect((await activitiesPost(post({ ...course, kind: "WORKSHOP", hours: 6 }))).status).toBe(422);
    const saved = await activitiesPost(post({ ...course, hours: 32 }));
    expect(saved.status).toBe(200);
    expect(((await saved.json()) as { items: { hours?: number }[] }).items[0]!.hours).toBe(32);
    expect(draw(await RegistersPage({ searchParams: Promise.resolve({}) }))).toContain('name="hours"');
  });

  it("a national day is no extension work, and one event on one day is one programme", async () => {
    const s = await college("Extension");
    const iqac = await person(s, "Extension", "IQAC");
    await activity(s, "NSS", "ZZ Tree planting", "2022-07-05", { participants: 60 });
    await activity(s, "EXTENSION", "ZZ Tree Planting", "2022-07-05", { participants: 80 });
    await activity(s, "EXTENSION", "ZZ Tree planting", "2023-07-05", { participants: 50 });
    await activity(s, "SPORTS", "ZZ Annual meet", "2022-12-01");
    await activity(s, "SPORTS", "ZZ Annual meet", "2022-12-01");
    const ctx = await as(iqac);
    const save = (mark: "NATIONAL_DAY" | "INCLUSION", title: string, at: string, more: { kind?: "CAPACITY_BUILDING"; theme?: "LANGUAGE" } = {}) => saving(addActivity(ctx, { kind: "EXTENSION", title, at, participants: 200, participantMembershipIds: [], theme: null, departmentId: null, fileId: null, mark, ...more }));
    expect(await save("NATIONAL_DAY", "ZZ Republic Day", "2023-01-26")).toBe("saved");
    expect(await save("INCLUSION", "ZZ Village girls' school", "2023-03-08")).toBe("saved");
    expect(await save("INCLUSION", "ZZ Skills", "2023-03-09", { kind: "CAPACITY_BUILDING", theme: "LANGUAGE" }), "a skills programme keeps its skill").toBe("iqac.refuseMark");
    const { facts } = await factsOf(s);
    expect(facts.extensionProgrammes, "tree planting twice and the village school").toBe(3);
    expect(facts.extensionParticipants).toBe(80 + 50 + 200);
    expect(facts.sportsCulturalEvents).toBe(1);
    const { items } = await listActivities(ctx);
    expect(items.find((i) => (i.title as string) === "ZZ Republic Day")).toMatchObject({ mark: "NATIONAL_DAY", theme: null });
    expect(words(draw(await RegistersPage({ searchParams: Promise.resolve({}) })))).toMatch(/ZZ Village girls' school · Work for inclusion/);
  });

  it("the NSS officer marks a national day on their own page, and it is not counted either", async () => {
    const s = await college("Corps");
    const admin = await person(s, "Corps", "ADMIN");
    const ctx = await as(admin);
    await addCorpsActivity(ctx, "NSS", { title: "ZZ Independence Day", at: "2026-08-15", hours: 3, camp: false, participantMembershipIds: [], nationalDay: true });
    await addCorpsActivity(ctx, "NSS", { title: "ZZ Clean river", at: "2026-08-16", hours: 3, camp: false, participantMembershipIds: [] });
    expect((await factsOf(s, "2026-06-01", "2027-05-31")).facts.extensionProgrammes).toBe(1);
    expect((await corpsDesk(ctx, "NSS")).activities.map((a) => [a.title, a.nationalDay])).toEqual([["ZZ Clean river", false], ["ZZ Independence Day", true]]);
  });

  it("a share cut at 100 says so, on the predictor and in the report", async () => {
    const s = await college("Share");
    const iqac = await person(s, "Share", "IQAC");
    const pupil = await person(s, "One student", "STUDENT");
    await db.pupilRecord.create({ data: { schoolId: s, studentMembershipId: pupil.membershipId, admissionDate: new Date("2024-07-05T00:00:00Z") } });
    await db.membership.update({ where: { id: pupil.membershipId }, data: { joinedAt: new Date("2024-07-05T00:00:00Z") } });
    // One student in three sessions of guidance: 300 %.
    for (const day of ["10", "11", "12"]) await activity(s, "CAREER_GUIDANCE", `ZZ Guidance ${day}`, `2024-10-${day}`, { participants: 1 });
    const ctx = await as(iqac);
    const { items } = await openCycle(ctx, { windowFrom: "2024-06-01", windowTo: "2025-05-31" });
    const metric = (await predictorFor(ctx, items[0]!.id)).criteria.flatMap((c) => c.kis.flatMap((k) => k.metrics)).find((m) => m.formula === "CAREER_GUIDANCE_PCT")!;
    expect(metric.value).toBe(100);
    expect(metric.why).toContain("The records add up to 300% of the students, because one student can be counted more than once; the share is cut to 100%.");
    expect((await buildFiling(s, "AQAR", 2024, null)).body).toContain("Shares cut to 100%, as one student can be counted more than once: 5.1.3 (300%)");
  });

  it("the placement desk's trainings cover soft skills once a student has sat in one", async () => {
    const s = await college("Trainings", ["IQAC", "ACADEMICS", "PLACEMENT"]);
    const [tpo, pupil] = [await person(s, "Tpo", "TPO"), await person(s, "Trainee", "STUDENT")];
    await activity(s, "CAPACITY_BUILDING", "ZZ Yoga", "2024-08-01", { theme: "LIFE_SKILLS" });
    const training = (title: string) => db.softSkillsTraining.create({ data: { schoolId: s, title, skill: "COMMUNICATION", createdByUserId: tpo.userId }, select: { id: true } }).then((r) => r.id);
    const session = (trainingId: string, startsAt: string, more: { heldAt?: Date; cancelledAt?: Date } = {}) => db.softSkillsSession.create({ data: { schoolId: s, trainingId, startsAt: new Date(startsAt), ...more }, select: { id: true } }).then((r) => r.id);
    const planned = await training("ZZ Planned");
    await session(planned, "2024-09-01T05:00:00Z");
    expect((await factsOf(s)).facts.capacityThemes, "a training nobody has attended yet").toBe(1);
    const held = await training("ZZ Speaking well");
    // 00:30 on 1 June 2025 in India: the day after the period, though still 31 May by the server's clock.
    const late = await session(held, "2025-05-31T19:00:00Z", { heldAt: new Date() });
    const mark = (sessionId: string) => db.softSkillsAttendance.create({ data: { schoolId: s, sessionId, studentMembershipId: pupil.membershipId, present: true, markedByUserId: tpo.userId } });
    await mark(late);
    expect((await factsOf(s)).facts.capacityThemes, "a session after the period").toBe(1);
    await mark(await session(held, "2024-09-02T05:00:00Z", { heldAt: new Date() }));
    const g = await factsOf(s);
    expect(g.facts.capacityThemes).toBe(2);
    expect(g.evidence.capacityThemes!.map((e) => e.label)).toEqual(["ZZ Yoga (2024-08-01)", "ZZ Speaking well (2024-09-02)"]);
  });

  it("a head of department picks from the department's staff, and the server takes no one else", async () => {
    const s = await college("Heads");
    const [hod, mine, theirs] = [await person(s, "Head", "HOD"), await person(s, "Physicist", "FACULTY"), await person(s, "Historian", "FACULTY")];
    const [physics, history] = await Promise.all(["Physics", "History"].map((n) => db.department.create({ data: { schoolId: s, name: `ZZ ${n}`, code: `ZZ${n.slice(0, 3).toUpperCase()}`, ...(n === "Physics" ? { hodMembershipId: hod.membershipId } : {}) }, select: { id: true } })));
    await db.departmentFaculty.createMany({ data: [{ schoolId: s, departmentId: physics!.id, membershipId: mine.membershipId }, { schoolId: s, departmentId: history!.id, membershipId: theirs.membershipId }] });
    const ctx = await as(hod);
    const html = draw(await TeacherResearch({ role: "HOD", back: "/hod/research" }));
    expect(html).toContain('name="staff"');
    // The activity's own list of staff: the research form beside it names any teacher of the college, as a paper may be written with one of another department.
    const staff = html.slice(html.indexOf('name="staff"')).split("</select>")[0]!;
    expect(words(staff)).toContain("ZZ Activity Physicist");
    expect(words(staff)).not.toContain("ZZ Activity Historian");
    const fdp = (id: string) => saving(addActivity(ctx, { kind: "FDP", title: "ZZ Outcome-based education", at: "2024-11-05", participants: 0, participantMembershipIds: [id], theme: null, departmentId: null, fileId: null }));
    expect(await fdp(theirs.membershipId)).toBe("iqac.refuseDepartmentStaff");
    expect(await fdp(mine.membershipId)).toBe("saved");
    expect((await factsOf(s, "2024-06-01", "2025-05-31")).facts.staffInFdp).toBe(1);
  });
});

/* ------------------------------------------------ the point left for this piece */

describe("seed money stands on its own line, not among the projects", () => {
  it("one project and one seed grant are one project and one seed grant", async () => {
    const s = await college("Seed");
    const [admin, teacher] = [await person(s, "Seed Admin", "ADMIN"), await person(s, "Seed Teacher", "FACULTY")];
    await db.researchItem.createMany({ data: [
      { schoolId: s, kind: "PROJECT", title: "ZZ Grant", year: 2026, amountLakhs: 4.5, facultyMembershipId: teacher.membershipId },
      { schoolId: s, kind: "SEED_MONEY", title: "ZZ Seed", year: 2026, amountLakhs: 1, facultyMembershipId: teacher.membershipId },
    ] });
    const d = await researchDesk(await as(admin));
    expect(d.totals.projects, "projects and consultancy").toBe(1);
    expect(d.totals.seedGrants).toBe(1);
    expect(d.perFaculty.find((f) => f.membershipId === teacher.membershipId)!.projects).toBe(1);
    expect(d.byYear).toEqual([{ year: 2026, publications: 0, projects: 1, amountLakhs: 4.5 }]);
    expect(words(draw(await ResearchDeskPage()))).toMatch(/Projects and consultancy 1 .*Seed money grants: 1/);
    expect((await researchRegister(await as(admin))).items).toHaveLength(2);
  });
});
