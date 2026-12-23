/**
 * AN ACCREDITATION BOARD'S VISIT IS FOR ONE PROGRAMME, AND ITS HEAD OPENS WHAT THE COORDINATOR ATTACHED (24 December 2026;
 * the engineering paper, "Visits", case 19).
 *
 *   the visit   names an undergraduate engineering programme of its department and is asked nine criteria; one made before
 *               names none, reads "The department's visit", keeps its ten and opens nothing new; a department with
 *               diploma courses alone is still visited as a department;
 *   the file    opens to a head where a line that the coordinator made names it on a visit of the head's own department
 *               that has a programme: not by the head's own line, not another department's, not a complaint's paper, the
 *               two committees' minutes or a paper of the approvals register, and no longer once the line is gone.
 *
 * src/lib/db.ts connects as the APPLICATION'S role, under row security; the fixtures are written and read back by the
 * owner. The clock stands on 10 March 2027. Two ZZ colleges of this suite's own, removed by their ids.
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
vi.mock("next/cache", () => ({ revalidatePath: () => undefined, revalidateTag: () => undefined }));

import * as React from "react";
import { PassThrough } from "node:stream";
import { text } from "node:stream/consumers";
import { renderToPipeableStream } from "react-dom/server";
import { PrismaClient } from "@prisma/client";
import { visitDetailSchema, visitListSchema } from "@edulink/contracts";
import { createSession, getSession, type ActiveContext } from "@/lib/session";
import { authorizeFileRead } from "@/lib/files";
import { translator } from "@/lib/i18n/dictionary";
import { ToastProvider } from "@/components/ui/toast";
import { FORM_IDLE } from "@/lib/form-state";
import { addVisitItem, createVisit, listVisits, removeVisitItem, visitDetail, visitIndexCsv } from "@/lib/peer-visits";
import { POST as visitsPost } from "@/app/api/v1/iqac/visits/route";
import { __resetCookies, __setHeaders } from "./stubs/next-headers";

(globalThis as { React?: typeof React }).React = React;
const t = translator("en");
const owner = new PrismaClient(ENV.admin ? { datasourceUrl: ENV.admin } : undefined);
const STAMP = Date.now();
const MAIL = (who: string) => `zz-gap-visitors-${who.toLowerCase()}-${STAMP}@test.invalid`;
type Person = { user: string; membership: string; school: string; role: string };
const people: Record<string, Person> = {};
const users: string[] = [];
const schools: string[] = [];
const ids: Record<string, string> = {};
/** Each file of the quality cell: its row's id and the id it is stored under. */
const files: Record<string, { id: string; fileId: string }> = {};

async function membership(who: string, user: string, role: string, school = "college"): Promise<void> {
  const m = await owner.membership.create({ data: { userId: user, schoolId: ids[school]!, role, status: "ACTIVE", joinedAt: new Date("2025-06-15T00:00:00Z") }, select: { id: true } });
  people[who] = { user, membership: m.id, school: ids[school]!, role };
}
async function person(who: string, role: string, school = "college"): Promise<void> {
  const user = await owner.user.create({ data: { name: `ZZ Gap Visitors ${who}`, email: MAIL(who), prefs: "{}", isMinor: false, birthdate: new Date("1985-01-01T00:00:00Z") }, select: { id: true } });
  users.push(user.id);
  await membership(who, user.id, role, school);
}
async function as(who: string, route?: string): Promise<ActiveContext> {
  const p = people[who]!;
  __resetCookies();
  __setHeaders({});
  await createSession(p.user, { schoolId: p.school, role: p.role as never });
  const session = await getSession();
  if (!session?.membershipId) throw new Error(`no session for ${who}`);
  if (route) __setHeaders({ "x-edulink-route": route });
  return session;
}
const refusal = (work: Promise<unknown>) => work.then(() => "taken", (e: { key?: string; message?: string; status?: number; field?: string }) => e.key ?? e.message ?? "refused");
const opens = async (who: string, file: string) => (await authorizeFileRead(files[file]!.fileId, await as(who))).allowed;
const file = async (name: string, purpose: string, by = "IQAC") => {
  const fileId = `zz-gap-visitors-${name}-${STAMP}.pdf`;
  files[name] = { fileId, id: (await owner.iqacFile.create({ data: { schoolId: ids.college!, fileId, title: `ZZ ${name}`, purpose, uploadedByUserId: people[by]!.user }, select: { id: true } })).id };
};
const NBA = (over: object = {}) => ({ framework: "NBA" as const, programmeId: ids.beMech, year: 2026, title: "ZZ NBA mechanical", fromDate: "2027-04-01", toDate: "2027-04-03", team: [], ...over });
const evidence = (title: string, linkKind: string, linkId?: string | null, criterion = "4.5") => ({ kind: "EVIDENCE" as const, criterion, title, linkKind: linkKind as never, ...(linkId ? { linkId } : {}), note: "" });
/** A visit and a line written past the doors, as an older release or a forged request would leave them. */
const oldVisit = async (over: object = {}) => (await owner.peerTeamVisit.create({ data: { schoolId: ids.college!, framework: "NBA", departmentId: ids.mech, year: 2026, title: "ZZ NBA of before", fromDate: "2027-02-01", toDate: "2027-02-03", createdByUserId: people.IQAC!.user, ...over }, select: { id: true } })).id;
const line = async (visitId: string, name: string, by: string, over: object = {}) => (await owner.peerVisitItem.create({ data: { schoolId: ids.college!, visitId, kind: "EVIDENCE", criterion: "4.5", title: `ZZ line of ${name}`, linkKind: "FILE", linkId: files[name]!.id, createdByUserId: people[by]!.user, ...over }, select: { id: true } })).id;
const draw = (node: React.ReactNode): Promise<string> =>
  new Promise((done, failed) => {
    const into = new PassThrough();
    text(into).then((html) => done(html.replace(/<!-- -->/g, "").replace(/&#x27;/g, "'")), failed);
    const { pipe } = renderToPipeableStream(React.createElement(ToastProvider, null, node), { onAllReady: () => pipe(into), onError: failed });
  });
const page = async (who: string, at: "iqac" | "hod", visitId?: string) => {
  await as(who, visitId ? `/${at}/visits/[visitId]` : `/${at}/visits`);
  const { default: Page } = (await import(/* @vite-ignore */ `${process.cwd()}/src/app/(app)/${at}/visits/${visitId ? "[visitId]/" : ""}page.tsx`)) as { default: (p: object) => Promise<React.ReactNode> };
  return draw(await Page(visitId ? { params: Promise.resolve({ visitId }) } : {}));
};
/** The choices of one select of a drawn page. */
const choices = (html: string, name: string) => [...(new RegExp(`<select[^>]*name="${name}"[^>]*>(.*?)</select>`, "s").exec(html)?.[1] ?? "").matchAll(/<option value="([^"]+)"[^>]*>([^<]*)/g)].map((m) => m[2]);

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2027-03-10T06:00:00Z") });
  for (const key of ["college", "other"] as const) {
    ids[key] = (await owner.school.create({ data: { name: `ZZ Gap visitors ${key} ${STAMP}`, slug: `zz-gap-visitors-${key}-${STAMP}`, code: `ZGV${key[0]!.toUpperCase()}${String(STAMP).slice(-6)}`, contactEmail: MAIL(key), timezone: "Asia/Kolkata", kind: "COLLEGE", isTestFixture: true }, select: { id: true } })).id;
    schools.push(ids[key]!);
    await owner.schoolModule.createMany({ data: ["ACADEMICS", "IQAC", "EXAMS"].map((module) => ({ schoolId: ids[key]!, module })) });
  }
  for (const role of ["ADMIN", "PRINCIPAL", "IQAC", "HOD", "FACULTY", "TPO", "STUDENT"]) await person(role, role);
  for (const who of ["civilHead", "polyHead", "newHead"]) await person(who, "HOD");
  await person("formerIqac", "IQAC");
  await person("theirHead", "HOD", "other");
  const department = async (key: string, name: string, head: string, school = "college") => {
    ids[key] = (await owner.department.create({ data: { schoolId: ids[school]!, code: key.toUpperCase(), name: `ZZ ${name}`, hodMembershipId: people[head]!.membership }, select: { id: true } })).id;
  };
  await department("mech", "Mechanical", "HOD");
  await department("civil", "Civil", "civilHead");
  await department("poly", "Polytechnic", "polyHead");
  await department("theirMech", "Mechanical", "theirHead", "other");
  const programme = async (key: string, dept: string, name: string, level = "UG", over: object = {}, school = "college") => {
    ids[key] = (await owner.programme.create({ data: { schoolId: ids[school]!, departmentId: ids[dept]!, code: key.toUpperCase(), name: `ZZ ${name}`, level, durationYears: level === "UG" ? 4 : level === "PG" ? 2 : 3, intake: 60, regulator: "AICTE", stream: "ENGINEERING", ...over }, select: { id: true } })).id;
  };
  await programme("beMech", "mech", "B.E. Mechanical");
  await programme("beAuto", "mech", "B.E. Automobile");
  await programme("meMech", "mech", "M.E. Mechanical", "PG");
  await programme("bscMech", "mech", "B.Sc. Workshop", "UG", { stream: "SCIENCE", regulator: "UGC" });
  await programme("oldMech", "mech", "B.E. Production", "UG", { archivedAt: new Date("2020-01-01T00:00:00Z") });
  await programme("beCivil", "civil", "B.E. Civil");
  await programme("dipMech", "poly", "Diploma in Mechanical", "DIPLOMA");
  await programme("theirBe", "theirMech", "B.E. Mechanical", "UG", {}, "other");
  for (const [name, purpose] of [["labs", "EVIDENCE"], ["survey", "EVIDENCE"], ["minutes", "EVIDENCE"], ["complaint", "GRIEVANCE"], ["letter", "APPROVAL"], ["paper", "RESEARCH"]] as const) await file(name, purpose);
  await file("headsOwn", "EVIDENCE", "HOD");
  const icc = await owner.committee.create({ data: { schoolId: ids.college!, kind: "ICC", name: "ZZ ICC" }, select: { id: true } });
  await owner.committeeMeeting.create({ data: { schoolId: ids.college!, committeeId: icc.id, at: "2027-01-10", minutesFileId: files.minutes!.fileId, createdByUserId: people.ADMIN!.user } });
}, 60_000);

afterAll(async () => {
  vi.useRealTimers();
  __resetCookies();
  __setHeaders({});
  await owner.session.deleteMany({ where: { userId: { in: users } } });
  await owner.auditLog.deleteMany({ where: { OR: [{ schoolId: { in: schools } }, { actorUserId: { in: users } }] } });
  await owner.school.deleteMany({ where: { id: { in: schools } } });
  await owner.user.deleteMany({ where: { id: { in: users } } });
  await owner.$disconnect();
}, 60_000);

describe("a visit of the Board is for one programme", () => {
  it("is made for an undergraduate engineering programme of the department, and says which", async () => {
    const v = visitDetailSchema.parse(await createVisit(await as("IQAC"), NBA({ departmentId: ids.mech })));
    ids.visit = v.id;
    expect(v).toMatchObject({ departmentId: ids.mech, departmentName: "ZZ Mechanical", programmeId: ids.beMech, programmeName: "ZZ B.E. Mechanical" });
    // The programme says its department, so the form asks one thing.
    expect(await createVisit(await as("HOD"), NBA({ programmeId: ids.beAuto, title: "ZZ NBA automobile" }))).toMatchObject({ departmentId: ids.mech, programmeId: ids.beAuto });
    const list = visitListSchema.parse(await listVisits(await as("HOD")));
    expect(list.visits.map((x) => x.programmeName).sort()).toEqual(["ZZ B.E. Automobile", "ZZ B.E. Mechanical"]);
    expect(list.nbaProgrammes?.map((p) => p.name)).toEqual(["ZZ B.E. Automobile", "ZZ B.E. Mechanical"]);
    expect((await listVisits(await as("IQAC"))).nbaProgrammes?.map((p) => p.name)).toEqual(["ZZ B.E. Automobile", "ZZ B.E. Civil", "ZZ B.E. Mechanical"]);
  });

  it("refuses every other programme, and a department's visit where the department has a programme", async () => {
    const iqac = await as("IQAC");
    const made = await owner.peerTeamVisit.count({ where: { schoolId: ids.college! } });
    for (const [why, programmeId] of [["another department's", ids.beCivil], ["a master's", ids.meMech], ["a science degree", ids.bscMech], ["one no longer run", ids.oldMech], ["another college's", ids.theirBe], ["none", null]] as const)
      expect(await refusal(createVisit(iqac, NBA({ departmentId: ids.mech, programmeId }))), why).toBe("peerVisit.refuseProgramme");
    expect(await refusal(createVisit(iqac, NBA({ programmeId: null }))), "nothing chosen").toBe("peerVisit.refuseProgramme");
    expect(await refusal(createVisit(iqac, NBA({ programmeId: ids.theirBe })))).toBe("peerVisit.refuseProgramme");
    const head = await as("HOD");
    expect(await refusal(createVisit(head, NBA({ departmentId: ids.civil, programmeId: ids.beCivil })))).toBe("access.wrongRoleForThisAction");
    expect(await refusal(createVisit(head, NBA({ programmeId: ids.beCivil })))).toBe("peerVisit.refuseProgramme");
    for (const who of ["PRINCIPAL", "ADMIN", "FACULTY"]) expect(await refusal(createVisit(await as(who), NBA())), who).toBe("access.wrongRoleForThisAction");
    await as("IQAC");
    const answer = await visitsPost(new Request("http://localhost/api/v1/iqac/visits", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(NBA({ departmentId: ids.mech, programmeId: ids.beCivil })) }));
    expect(answer.status).toBe(422);
    expect(JSON.stringify(await answer.json())).toContain("programmeId");
    expect(await owner.peerTeamVisit.count({ where: { schoolId: ids.college! } })).toBe(made);
  });

  it("a department with diploma courses alone is visited as a department, with the ten criteria", async () => {
    const v = await createVisit(await as("polyHead"), NBA({ departmentId: ids.poly, programmeId: null, title: "ZZ NBA polytechnic" }));
    expect(v).toMatchObject({ departmentId: ids.poly, programmeId: null, programmeName: null });
    expect(v.pack.coverage).toHaveLength(10);
  });

  it("offers criteria 1 to 9 and no metric of NAAC's; a visit made before keeps its ten and its lines", async () => {
    const iqac = await as("IQAC");
    expect((await visitDetail(iqac, ids.visit!)).pack.coverage.map((c) => c.criterion)).toEqual(["1", "2", "3", "4", "5", "6", "7", "8", "9"]);
    expect(await refusal(addVisitItem(iqac, ids.visit!, evidence("ZZ Governance", "NOTE", null, "10.1")))).toBe("peerVisit.refuseCriterion");
    expect(await refusal(addVisitItem(iqac, ids.visit!, evidence("ZZ A metric", "METRIC", "3.2.1", "3.2.1")))).toBe("peerVisit.refuseMetric");
    const before = await oldVisit();
    await addVisitItem(iqac, before, evidence("ZZ Governance", "NOTE", null, "10.1"));
    const kept = await visitDetail(iqac, before);
    expect(kept.pack.coverage.map((c) => [c.criterion, c.lines])).toEqual(["1", "2", "3", "4", "5", "6", "7", "8", "9", "10"].map((c) => [c, c === "10" ? 1 : 0]));
    expect(kept.evidence.map((e) => e.title)).toEqual(["ZZ Governance"]);
  });

  it("reads the programme's own report, or its department's former one, and never another programme's", async () => {
    const c = ids.college!;
    const report = (programmeId: string) => owner.nbaReport.create({ data: { schoolId: c, year: 2026, scopeKey: programmeId, programmeId, format: "TIER2_2025" }, select: { id: true } });
    const filing = (letter: string, marks: number, nbaReportId: string | null, at: string) => owner.collegeFiling.create({ data: { schoolId: c, kind: "NBA_SAR", year: 2026, departmentId: ids.mech, format: "JSON", body: "{}", hash: letter.repeat(64), status: "DRAFT", figuresJson: JSON.stringify({ totalMarks: marks }), nbaReportId, generatedAt: new Date(at) }, select: { id: true } });
    const former = (await filing("a", 500, null, "2027-03-01T00:00:00Z")).id;
    const seen = async (who: string) => (await visitDetail(await as(who), ids.visit!)).pack;
    expect(await seen("IQAC")).toMatchObject({ figure: 500, filings: [{ id: former }] });
    await filing("c", 700, (await report(ids.beAuto!)).id, "2027-03-03T00:00:00Z");
    expect(await seen("IQAC")).toMatchObject({ figure: 500, filings: [{ id: former }] });
    const own = (await filing("b", 640, (await report(ids.beMech!)).id, "2027-02-20T00:00:00Z")).id;
    expect(await seen("IQAC")).toMatchObject({ figure: 640, filings: [{ id: own, href: `/iqac/documents/nba?year=2026&departmentId=${ids.mech}&programmeId=${ids.beMech}` }] });
    // A head's links go to the head's own page.
    const head = await as("HOD");
    expect((await seen("HOD")).filings[0]!.href).toBe(`/hod/nba?year=2026&departmentId=${ids.mech}&programmeId=${ids.beMech}`);
    const after = await addVisitItem(head, ids.visit!, evidence("ZZ The written answers", "WORKSHEET"));
    expect(after.evidence.find((e) => e.linkKind === "WORKSHEET")!.resolved).toMatchObject({ ok: true, href: `/hod/nba?year=2026&departmentId=${ids.mech}&programmeId=${ids.beMech}` });
    expect(after.options.filings).toHaveLength(2);
    // The department's visit of before reads the department's report, as it did.
    expect((await visitDetail(head, await oldVisit())).pack).toMatchObject({ figure: 500, filings: [{ id: former, href: `/hod/nba?year=2026&departmentId=${ids.mech}` }] });
  });
});

describe("a head opens what the coordinator attached to their department's visit", () => {
  it("from the line on, for this head alone, and no longer once the line is taken away", async () => {
    expect(await opens("HOD", "labs")).toBe(false);
    const v = await addVisitItem(await as("IQAC"), ids.visit!, evidence("ZZ Laboratory list", "FILE", files.labs!.id));
    const item = v.evidence.find((e) => e.linkKind === "FILE")!;
    expect(await opens("HOD", "labs")).toBe(true);
    const seen = await visitDetail(await as("HOD"), ids.visit!);
    expect(seen.evidence.find((e) => e.id === item.id)!.resolved).toEqual({ ok: true, label: "ZZ labs", href: `/api/files/${files.labs!.fileId}` });
    expect((await visitIndexCsv(await as("HOD"), ids.visit!)).rows.map((r) => r.where_or_link)).toContain(`/api/files/${files.labs!.fileId}`);
    for (const who of ["civilHead", "polyHead", "newHead", "theirHead", "FACULTY", "TPO", "STUDENT"]) expect(await opens(who, "labs"), who).toBe(false);
    expect((await authorizeFileRead(files.labs!.fileId, null)).allowed).toBe(false);
    // Only the file that is named.
    expect(await opens("HOD", "survey")).toBe(false);
    await removeVisitItem(await as("IQAC"), ids.visit!, item.id);
    expect(await opens("HOD", "labs")).toBe(false);
    for (const who of ["IQAC", "PRINCIPAL", "ADMIN"]) expect(await opens(who, "labs"), who).toBe(true);
  });

  it("the file follows the department: a new head opens it and the one before no longer does; a coordinator who left keeps the line good", async () => {
    const at = await line(ids.visit!, "labs", "formerIqac");
    await owner.membership.update({ where: { id: people.formerIqac!.membership }, data: { status: "SUSPENDED", leftAt: new Date("2027-03-01T00:00:00Z") } });
    expect(await opens("HOD", "labs")).toBe(true);
    await owner.department.update({ where: { id: ids.mech! }, data: { hodMembershipId: people.newHead!.membership } });
    expect([await opens("HOD", "labs"), await opens("newHead", "labs")]).toEqual([false, true]);
    await owner.department.update({ where: { id: ids.mech! }, data: { hodMembershipId: people.HOD!.membership } });
    await owner.peerVisitItem.delete({ where: { id: at } });
  });

  it("a head cannot attach a file they may not open, and a line a head made opens nothing", async () => {
    const head = await as("HOD");
    for (const name of ["labs", "minutes", "complaint", "letter"]) expect(await refusal(addVisitItem(head, ids.visit!, evidence("ZZ Mine", "FILE", files[name]!.id))), name).toBe("peerVisit.refuseLink");
    expect((await visitDetail(head, ids.visit!)).options.files.map((f) => f.label).sort()).toEqual(["ZZ headsOwn", "ZZ paper"]);
    await addVisitItem(head, ids.visit!, evidence("ZZ Mine", "FILE", files.headsOwn!.id));
    // A line past the door, by this head and by the head before: neither is the coordinator's.
    const forged = [await line(ids.visit!, "survey", "HOD"), await line(ids.visit!, "survey", "newHead")];
    expect(await opens("HOD", "survey")).toBe(false);
    expect((await visitDetail(await as("HOD"), ids.visit!)).evidence.filter((e) => forged.includes(e.id)).map((e) => e.resolved)).toEqual([{ ok: true, label: "ZZ survey", href: null }, { ok: true, label: "ZZ survey", href: null }]);
    // A head who was the coordinator does not open a file by a line of their own either.
    await membership("wasIqac", people.HOD!.user, "IQAC");
    expect(await opens("HOD", "survey")).toBe(false);
    await owner.membership.delete({ where: { id: people.wasIqac!.membership } });
    await owner.peerVisitItem.deleteMany({ where: { id: { in: forged } } });
  });

  it("a visit made before, another department's and NAAC's open nothing to them", async () => {
    const before = await oldVisit();
    await addVisitItem(await as("IQAC"), before, evidence("ZZ Survey", "FILE", files.survey!.id));
    expect(await opens("HOD", "survey")).toBe(false);
    expect((await visitDetail(await as("HOD"), before)).evidence[0]!.resolved).toEqual({ ok: true, label: "ZZ survey", href: null });
    const civil = await createVisit(await as("IQAC"), NBA({ programmeId: ids.beCivil, title: "ZZ NBA civil" }));
    await addVisitItem(await as("IQAC"), civil.id, evidence("ZZ Survey", "FILE", files.survey!.id));
    await line(await oldVisit({ framework: "NAAC", departmentId: null, title: "ZZ NAAC" }), "survey", "IQAC");
    expect([await opens("HOD", "survey"), await opens("civilHead", "survey")]).toEqual([false, true]);
    expect(await refusal(visitDetail(await as("HOD"), civil.id))).toBe("access.entryNotFound");
  });

  it("never a complaint's paper, the two committees' minutes or a paper of the approvals register", async () => {
    const iqac = await as("IQAC");
    for (const name of ["complaint", "minutes", "letter"]) {
      expect(await refusal(addVisitItem(iqac, ids.visit!, evidence("ZZ Never", "FILE", files[name]!.id))), name).toBe("peerVisit.refuseLink");
      await line(ids.visit!, name, "IQAC");
    }
    for (const name of ["complaint", "minutes", "letter"]) expect(await opens("HOD", name), name).toBe(false);
    const hrefs = (await visitDetail(await as("HOD"), ids.visit!)).evidence.map((e) => e.resolved?.href ?? "");
    for (const name of ["complaint", "minutes", "letter"]) expect(hrefs, name).not.toContain(`/api/files/${files[name]!.fileId}`);
  });
});

describe("the pages", () => {
  const LINE = t("peerVisit.headOpens");

  it("tell the coordinator beside the button that the head will see the file, and nobody else", async () => {
    const html = await page("IQAC", "iqac", ids.visit);
    expect(html).toContain("ZZ B.E. Mechanical");
    expect(LINE).toContain("the head of the department will be able to open this file");
    expect(html).toContain(LINE);
    expect(html.indexOf(LINE)).toBeLessThan(html.indexOf(t("peerVisit.addEvidence")));
    expect(html).toContain(t("peerVisit.fieldCriterionNine"));
    expect(choices(html, "linkKind")).not.toContain(t("peerVisit.linkMETRIC"));
    expect(await page("HOD", "hod", ids.visit)).not.toContain(LINE);
    expect(await page("PRINCIPAL", "iqac", ids.visit)).not.toContain(LINE);
    const before = await page("IQAC", "iqac", await oldVisit());
    expect(before).toContain("The department's visit");
    expect(before).not.toContain(LINE);
    for (const locale of ["hi", "mr"] as const) expect(translator(locale)("peerVisit.headOpens")).not.toBe(LINE);
  });

  it("ask the programme, and the department only where it teaches none", async () => {
    const html = await page("IQAC", "iqac");
    expect(choices(html, "programmeId")).toEqual(["ZZ Mechanical: BEAUTO · ZZ B.E. Automobile", "ZZ Civil: BECIVIL · ZZ B.E. Civil", "ZZ Mechanical: BEMECH · ZZ B.E. Mechanical"]);
    expect(choices(html, "departmentId")).toEqual(["ZZ Polytechnic"]);
    expect(html).toContain("The department's visit");
    const head = await page("HOD", "hod");
    expect(choices(head, "programmeId")).toEqual(["ZZ Mechanical: BEAUTO · ZZ B.E. Automobile", "ZZ Mechanical: BEMECH · ZZ B.E. Mechanical"]);
    expect(head).not.toContain('name="departmentId"');
    // Two programmes of one name, as a second shift is kept: the code tells them apart.
    await owner.programme.update({ where: { id: ids.beAuto! }, data: { name: "ZZ B.E. Mechanical" } });
    expect(choices(await page("HOD", "hod"), "programmeId")).toEqual(["ZZ Mechanical: BEAUTO · ZZ B.E. Mechanical", "ZZ Mechanical: BEMECH · ZZ B.E. Mechanical"]);
    await owner.programme.update({ where: { id: ids.beAuto! }, data: { name: "ZZ B.E. Automobile" } });
    expect(choices(await page("polyHead", "hod"), "departmentId")).toEqual(["ZZ Polytechnic"]);
  });

  it("the form files the visit, and says beside the programme what is missing", async () => {
    const { createVisitAction } = await import("@/app/(app)/iqac/visits/actions");
    const form = (values: Record<string, string>) => Object.entries(values).reduce((f, [k, v]) => (f.append(k, v), f), new FormData());
    const typed = { base: "/hod/visits", framework: "NBA", year: "2026", title: "ZZ NBA by the form", fromDate: "2027-04-05", toDate: "2027-04-06", team: "" };
    await as("HOD");
    expect(JSON.stringify(await createVisitAction(FORM_IDLE, form({ ...typed, programmeId: "" })))).toContain("programmeId");
    expect(await owner.peerTeamVisit.count({ where: { schoolId: ids.college!, title: typed.title } })).toBe(0);
    await as("HOD");
    await createVisitAction(FORM_IDLE, form({ ...typed, programmeId: ids.beMech! }));
    expect(await owner.peerTeamVisit.findFirst({ where: { schoolId: ids.college!, title: typed.title }, select: { departmentId: true, programmeId: true } })).toEqual({ departmentId: ids.mech, programmeId: ids.beMech });
  });
});
