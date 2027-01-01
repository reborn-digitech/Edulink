/**
 * THE QUALITY CELL'S PAGES AND PAPERS, SAID AS THEY ARE (30 December 2026): the points a walk through the joined pages found.
 * One ZZ college of this suite's own, removed at the end by its ids.
 *
 *  the links      no link leads a reader to a page that cannot show what it names
 *  the notices    a survey nobody has been told of yet, and a meeting's notice that reached nobody, say so
 *  the papers     say what the page says, with nothing on them to type, open or press, and a draft says that it is one
 *  the refusals   an amount and a period are refused at their own box, in words that say what is wrong
 *  the complaints each reader is told what they can do, and who waits for an answer
 */
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { Writable } from "node:stream";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import React from "react";
import { renderToPipeableStream } from "react-dom/server";
import { PrismaClient } from "@prisma/client";
import { FILING_TEXT, PLAN_YEARS_MOST } from "@edulink/contracts";
import { aicteTypedAction } from "@/app/(app)/admin/approvals/aicte/actions";
import { saveLetterAction } from "@/app/(app)/admin/approvals/actions";
import { callMeetingAction, changeCallAction } from "@/app/(app)/iqac/actions";
import { saveAuditAction, saveDevelopmentPlanAction, saveQualityActionAction } from "@/app/(app)/iqac/plan/actions";
import { toldWords } from "@/components/iqac/survey-desk";
import { aicteSheetFile } from "@/lib/aicte-sheet";
import { annualReportFile } from "@/lib/annual-report";
import { committeeReportFile } from "@/lib/development-committee";
import { FORM_IDLE } from "@/lib/form-state";
import { translator } from "@/lib/i18n/dictionary";
import { listCommittees } from "@/lib/iqac";
import { buildFiling, type FilingDocument } from "@/lib/iqac-filings";
import type { ActiveContext } from "@/lib/session";
import { ToastProvider } from "@/components/ui/toast";

const who = vi.hoisted(() => ({ ctx: null as unknown }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined, revalidateTag: () => undefined, unstable_cache: (fn: unknown) => fn }));
vi.mock("next/navigation", async (original) => ({ ...(await original<typeof import("next/navigation")>()), usePathname: () => "/", useSearchParams: () => new URLSearchParams(), useRouter: () => ({ push: () => undefined, replace: () => undefined, refresh: () => undefined }) }));
vi.mock("@/lib/i18n", async (original) => ({ ...(await original<typeof import("@/lib/i18n")>()), useT: () => translator("en", "COLLEGE"), useLocale: () => "en" }));
vi.mock("@/lib/i18n/server", async (original) => ({ ...(await original<typeof import("@/lib/i18n/server")>()), getT: async () => translator("en", "COLLEGE"), getLocale: async () => "en" }));
vi.mock("@/lib/tenancy", async (original) => ({ ...(await original<typeof import("@/lib/tenancy")>()), requireRole: async () => who.ctx, requireUser: async () => who.ctx, requireApiUser: async () => who.ctx }));
vi.stubGlobal("React", React);

const db = new PrismaClient();
const t = translator("en", "COLLEGE");
const S = randomUUID().slice(0, 8);
const NOW = new Date("2026-12-24T06:00:00.000Z");
const users: string[] = [];
const people: Record<string, ActiveContext> = {};
let school = "";

async function person(name: string, role: string): Promise<ActiveContext> {
  const user = (await db.user.create({ data: { name: `ZZ ${name}`, email: `zz-gapmend4quality-${users.length}-${S}@test.invalid`, prefs: "{}", isMinor: false, birthdate: new Date("1985-01-01T00:00:00Z") }, select: { id: true } })).id;
  users.push(user);
  const membershipId = (await db.membership.create({ data: { userId: user, schoolId: school, role, status: "ACTIVE" }, select: { id: true } })).id;
  return { sessionId: "zz", membershipId, schoolId: school, role, user: { id: user, name: `ZZ ${name}`, preferredName: null, email: null, avatarKey: null, isMinor: false, isSuperuser: false, isAppAdmin: false, prefs: { locale: "en" } } } as unknown as ActiveContext;
}
async function draw(node: React.ReactNode): Promise<string> {
  let out = "";
  await new Promise<void>((resolve, reject) => {
    const sink = new Writable({ write(chunk, _, done) { out += String(chunk); done(); } });
    sink.on("finish", resolve);
    const stream = renderToPipeableStream(React.createElement(ToastProvider, null, node), { onAllReady: () => stream.pipe(sink), onError: reject });
  });
  return out.replaceAll("&#x27;", "'").replaceAll("&quot;", '"').replaceAll("<!-- -->", "");
}
const page = async (path: string, role: string, searchParams: object = {}, params: object = {}) => {
  who.ctx = people[role];
  const { default: Page } = (await import(path)) as { default: (p: never) => Promise<React.ReactNode> };
  return draw(await Page({ searchParams: Promise.resolve(searchParams), params: Promise.resolve(params) } as never));
};
const form = (fields: Record<string, string>) => { const f = new FormData(); for (const [k, v] of Object.entries(fields)) f.set(k, v); return f; };
const textOf = async (pdf: Buffer) => {
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const doc = await getDocument({ data: new Uint8Array(pdf) }).promise;
  let text = "";
  for (let n = 1; n <= doc.numPages; n++) text += ` ${(await (await doc.getPage(n)).getTextContent()).items.map((i) => ("str" in i ? i.str : "")).join(" ")}`;
  return text.replace(/\s+/g, " ");
};
/** What a paper never says to whoever holds it: what to do on a page. */
const TOLD_TO_DO = /\b(type it|type its|types below|enter its|enter it|press|open the page|choose|tick|to be reminded)\b/i;

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  school = (await db.school.create({ data: { name: `ZZ Gap mend4 quality ${S}`, slug: `zz-gap-mend4-quality-${S}`, code: `ZM4Q${S.toUpperCase()}`, contactEmail: `zz-gap-mend4-quality-${S}@test.invalid`, timezone: "Asia/Kolkata", kind: "COLLEGE", region: "Maharashtra", streamsJson: JSON.stringify(["ENGINEERING"]), isTestFixture: true }, select: { id: true } })).id;
  await db.schoolModule.createMany({ data: ["ACADEMICS", "IQAC", "EXAMS"].map((module) => ({ schoolId: school, module })) });
  for (const role of ["ADMIN", "PRINCIPAL", "IQAC", "STUDENT", "FACULTY"]) people[role] = await person(role, role);
  for (const n of ["Two", "Three"]) people[n] = await person(n, "FACULTY");
}, 120_000);
beforeEach(() => vi.setSystemTime(NOW));
afterAll(async () => {
  vi.useRealTimers();
  if (users.length) await db.notification.deleteMany({ where: { userId: { in: users } } });
  if (school) {
    await db.auditLog.deleteMany({ where: { schoolId: school } });
    await db.school.deleteMany({ where: { id: school } });
  }
  if (users.length) await db.user.deleteMany({ where: { id: { in: users } } });
  await db.$disconnect();
}, 120_000);

describe("where the links lead, by role", () => {
  it("the Development Committee's report leads the office and the principal to its committee, and tells the quality cell who keeps it", async () => {
    for (const role of ["ADMIN", "PRINCIPAL", "IQAC"]) {
      const facts = (await page("@/app/(app)/iqac/plan/committee/page", role)).split('data-testid="committee-facts"')[1]!.split('data-testid="committee-report"')[0]!;
      expect(facts, role).not.toContain('href="/iqac/registers"');
      expect(facts.includes('href="/admin/committees"'), role).toBe(role !== "IQAC");
      expect(facts.includes("The office keeps this committee and its meetings on the committees' page."), role).toBe(role === "IQAC");
    }
  });

  it("the national survey's page links to the list of teachers for whoever may open it, and tells the quality cell who does", async () => {
    for (const role of ["ADMIN", "PRINCIPAL", "IQAC"]) {
      const html = await page("@/app/(app)/iqac/documents/survey/page", role);
      expect(html.includes("#teacher-list"), role).toBe(role !== "IQAC");
      expect(html.includes(t("teacherList.officeOnly")), role).toBe(role === "IQAC");
    }
  });
});

describe("who has been told", () => {
  it("an open survey nobody has been told of says when the notice goes out, by the job's own hours", () => {
    const survey = (status: string) => ({ kind: "SSS", status, toldAt: null, remindedAt: null }) as never;
    expect(toldWords(t, survey("OPEN"), "Asia/Kolkata", "en")).toBe("Nobody has been told yet. The notice goes out within the hour, between 8 in the morning and 8 in the evening.");
    expect(toldWords(t, survey("UPCOMING"), "Asia/Kolkata", "en")).toBe("Everybody it asks will be told once it is open.");
    expect(toldWords(t, survey("CLOSED"), "Asia/Kolkata", "en")).toBeNull();
  });

  it("a meeting's notice is said to be sent only where somebody was told, and the page says why nobody was", async () => {
    const committee = async (name: string, members: Record<string, unknown>[]) => {
      const { id } = await db.committee.create({ data: { schoolId: school, kind: "CDC", name }, select: { id: true } });
      await db.committeeMember.createMany({ data: members.map((m) => ({ schoolId: school, committeeId: id, name: "ZZ Typed", joinedOn: "2026-06-10", ...m })) });
      return id;
    };
    const typed = await committee("ZZ typed alone", [{}, { name: "ZZ Typed two" }]);
    const own = await committee("ZZ caller alone", [{ name: "ZZ ADMIN", membershipId: people.ADMIN!.membershipId }]);
    const both = await committee("ZZ both", [{}, { name: "ZZ PRINCIPAL", membershipId: people.PRINCIPAL!.membershipId }]);
    const call = async (committeeId: string) => { who.ctx = people.ADMIN; return callMeetingAction(FORM_IDLE, form({ committeeId, at: "2026-12-29", time: "11:00", place: "ZZ Hall", agenda: "ZZ budget" })); };
    expect(await call(typed)).toMatchObject({ ok: true, message: "The meeting is called. Nobody was told of it: the page says why." });
    expect(await call(own)).toMatchObject({ ok: true, message: "The meeting is called. Nobody was told of it: the page says why." });
    expect(await call(both)).toMatchObject({ ok: true, message: "The meeting is called and the notice is sent." });
    const html = await page("@/app/(app)/admin/committees/page", "ADMIN");
    const cards = Object.fromEntries(["ZZ typed alone", "ZZ caller alone", "ZZ both"].map((name) => [name, html.split(/(?=<h2)/).find((c) => c.includes(name))!]));
    expect(cards["ZZ typed alone"]).toContain("Nobody was told by a notice: every member who sits on that day is entered by name only.");
    expect(cards["ZZ caller alone"]).toContain("Nobody was told by a notice: when the meeting was called or last changed, no member but whoever did it had an account here.");
    for (const name of ["ZZ typed alone", "ZZ caller alone"]) expect(cards[name], name).not.toContain("Notice sent on");
    expect(cards["ZZ both"]).toContain("Notice sent on 24 Dec 2026");
    expect(cards["ZZ both"]).toContain("Members entered by name only, whom the notice did not reach: 1. Send them this one yourself. Entered again in the list of members with their accounts, they get the next ones.");

    // The one who was told leaves before the meeting: they were told all the same. Of the other, the account is entered after the call, and that member hears that it is off.
    await db.committeeMember.updateMany({ where: { committeeId: both, membershipId: people.PRINCIPAL!.membershipId }, data: { leftAt: NOW } });
    await db.committeeMember.create({ data: { schoolId: school, committeeId: typed, name: "ZZ PRINCIPAL", membershipId: people.PRINCIPAL!.membershipId, joinedOn: "2026-06-10" } });
    const later = (await listCommittees(people.ADMIN!)).items;
    const called = (id: string) => later.find((x) => x.id === id)!.called![0]!;
    expect(called(both)).toMatchObject({ noticeOn: "2026-12-24", notReached: ["ZZ Typed"] });
    expect(called(both).nobodyTold).toBeUndefined();
    expect(called(typed)).toMatchObject({ noticeOn: null, nobodyTold: "NO_OTHER" });
    const off = (committeeId: string) => changeCallAction(FORM_IDLE, form({ committeeId, meetingId: called(committeeId).id, version: called(committeeId).version!, state: "CALLED_OFF", at: "2026-12-29", calledOffWhy: "" }));
    expect(await off(typed)).toMatchObject({ ok: true, message: "The meeting is called off and the members are told." });
    expect(await off(own)).toMatchObject({ ok: true, message: "The meeting is called off. Nobody was told of it." });
  });
});

describe("a refusal at its own box", () => {
  it("the council's charge and a penalty say how an amount is written", async () => {
    who.ctx = people.ADMIN;
    for (const [part, amount] of [["charge", "abc"], ["penalty", "abc"], ["charge", "12.345"]] as const)
      expect(await aicteTypedAction(FORM_IDLE, form({ session: "2026", part, version: "", amount, reference: "", paidOn: "", reason: "ZZ late" })), `${part} ${amount}`).toMatchObject({ ok: false, field: "amount", message: "Write the amount in rupees, in figures." });
    expect(await aicteTypedAction(FORM_IDLE, form({ session: "2026", part: "penalty", version: "", amount: "99999999999999", reference: "", paidOn: "", reason: "ZZ late" }))).toMatchObject({ ok: false, field: "amount", message: "The largest amount that can be entered here is ₹1,00,00,00,000." });
  });

  it("a plan's years and an audit's period each say what is wrong with them", async () => {
    who.ctx = people.IQAC;
    for (const toYear of ["2025", String(2026 + PLAN_YEARS_MOST)])
      expect(await saveDevelopmentPlanAction(FORM_IDLE, form({ year: "2026", toYear, vision: "", mission: "", approvedOn: "", version: "" })), toYear).toMatchObject({ ok: false, field: "toYear", message: `The last year is the first year or a later one, and a plan holds at most ${PLAN_YEARS_MOST} years.` });
    expect(await saveAuditAction(FORM_IDLE, form({ kind: "AUDIT_ACADEMIC", title: "ZZ audit", at: "2026-12-01", from: "2026-11-10", to: "2026-11-01" }))).toMatchObject({ ok: false, field: "to", message: "The last day is before the first day." });
    who.ctx = people.ADMIN;
    expect(await saveLetterAction(FORM_IDLE, form({ kind: "AUTONOMY", body: "UGC", purpose: "YEARLY", state: "GRANTED", letterNumber: "ZZ 1", fromSession: "2026", toSession: "2025" }))).toMatchObject({ ok: false, field: "toSession", message: "The last session needs a first one, and cannot be before it." });
  });
});

describe("the papers", () => {
  it("AICTE's paper gives the rooms there are, those large enough beside them, a dash where nobody measured, and nothing to type or enter", async () => {
    const dept = (await db.department.create({ data: { schoolId: school, code: "ZZC", name: "ZZ Computing" }, select: { id: true } })).id;
    await db.programme.create({ data: { schoolId: school, departmentId: dept, code: "ZZBT", name: "ZZ B.Tech", level: "UG", durationYears: 4, intake: 60, regulator: "AICTE", stream: "ENGINEERING", attendanceThreshold: 75 } });
    for (const n of [1, 2, 3]) await db.room.create({ data: { schoolId: school, name: `ZZ Class ${n}`, capacity: 60, kind: "CLASSROOM", areaSqm: 20 } });
    await db.room.create({ data: { schoolId: school, name: "ZZ Library", capacity: 60, kind: "LIBRARY" } });
    await db.school.update({ where: { id: school }, data: { autonomousFrom: "2020-06-01" } });
    who.ctx = people.ADMIN;
    const { csv } = (await aicteSheetFile(people.ADMIN!, { session: 2026, format: "csv" })) as { csv: string };
    const line = (name: string) => csv.split(/\r?\n/).find((l) => l.startsWith(`Rooms and areas,${name}`))!;
    expect(line("Classroom")).toMatch(/^Rooms and areas,Classroom[^,]*,2,3,2,.*Large enough: 0/);
    expect(line("Library")).toMatch(/,–,/);
    const pdf = await textOf(((await aicteSheetFile(people.ADMIN!, { session: 2026, format: "pdf" })) as { pdf: Buffer }).pdf);
    for (const said of ["No national rank is on record.", "The college is autonomous.", "worked out from its records"]) expect(pdf).toContain(said);
    for (const paper of [csv, pdf]) expect(paper.match(TOLD_TO_DO)?.[0]).toBeUndefined();
  });

  it("the Development Committee's report that is not sent yet says it is a draft, and what it leaves empty is nothing to report", async () => {
    const paper = async () => textOf((await committeeReportFile(people.ADMIN!, { year: 2025 })).pdf);
    const draft = await paper();
    expect(draft).toContain("Draft: this report is not marked as sent");
    expect(draft).toContain("Nothing to report.");
    expect(draft).not.toContain("Nothing is written yet.");
    await db.filingWorksheet.create({ data: { schoolId: school, kind: "COMMITTEE_REPORT", year: 2025, departmentId: "", itemsJson: JSON.stringify({ text: { PLAN: "ZZ plan" }, sentOn: "2026-07-01" }), updatedByUserId: people.ADMIN!.user.id } });
    expect(await paper()).not.toContain("Draft");
  });

  it("the annual report says that it is a draft until it is closed", async () => {
    const paper = async () => textOf((await annualReportFile(people.ADMIN!, { year: 2025 })).pdf);
    expect(await paper()).toContain("Draft: this report is not closed yet");
    expect((await paper()).match(TOLD_TO_DO)?.[0]).toBeUndefined();
  });

  it("the yearly report's paper keeps the count of words to the form", async () => {
    const doc = JSON.parse((await buildFiling(school, "AQAR", 2025, null)).body) as FilingDocument;
    expect(doc.sections.find((s) => s.heading === FILING_TEXT.yearly.policy)!.paragraphs!.filter((p) => /^Words: /.test(p))).toEqual([]);
  });
});

describe("the complaints, to each reader", () => {
  const desk = (role: string) => page("@/app/(app)/iqac/grievances/page", role);
  let asked = "";
  beforeAll(async () => {
    const { id } = await db.committee.create({ data: { schoolId: school, kind: "GRIEVANCE", name: "ZZ Grievance" }, select: { id: true } });
    await db.committeeMember.createMany({ data: ["FACULTY", "Two", "Three"].map((k, i) => ({ schoolId: school, committeeId: id, membershipId: people[k]!.membershipId, name: people[k]!.user.name, seat: i ? "TEACHER" : "CHAIR", joinedOn: "2026-06-10", termEndsOn: "2028-06-09", confirmedByUserId: people.PRINCIPAL!.user.id, confirmedAt: new Date("2026-06-10T06:00:00Z") })) });
    const file = (more: Record<string, unknown>) => db.grievance.create({ data: { schoolId: school, byMembershipId: people.STUDENT!.membershipId, kind: "FEES", text: "ZZ my papers", filedAt: new Date("2026-12-20T06:00:00Z"), dueOn: "2027-01-11", againstIdsJson: "[]", ...more }, select: { id: true } });
    asked = (await file({})).id;
    await file({ text: "ZZ nobody asked", againstIdsJson: null });
    await db.grievanceStep.create({ data: { schoolId: school, grievanceId: asked, code: "ASKED", at: new Date("2026-12-21T06:00:00Z"), forAt: new Date("2026-12-30T18:30:00Z"), note: "ZZ which term?", membersJson: '["zz"]', byUserId: people.FACULTY!.user.id } });
  });

  it("where the committee decides, the office's box is its reply, and the quality cell reads who decides and who answers", async () => {
    const card = (html: string) => html.split(`data-testid="grievance-${asked}"`)[1]!.split('data-testid="grievance-')[0]!;
    for (const role of ["ADMIN", "PRINCIPAL"]) {
      const html = card(await desk(role));
      expect(html, role).toContain("Your reply to the student");
      expect(html, role).not.toContain("What the committee did or decided");
      expect(html, role).toContain("Here you can reply, ask the student, and send the committee the college's comments.");
    }
    const cell = card(await desk("IQAC"));
    expect(cell).toContain("The grievance committee decides this one, on its own page. The office and the principal can reply to the student.");
    expect(cell).not.toContain("Here you can");
  });

  it("the quality cell is not told to enter the Ombudsperson nor to ask the student", async () => {
    const [office, cell] = [await desk("ADMIN"), await desk("IQAC")];
    expect(office).toContain("Enter the Ombudsperson's name: without it a student does not know to whom to appeal.");
    expect(office).toContain("Ask them to answer that on their own page.");
    expect(cell).toContain("The office or the principal has not entered the Ombudsperson's name yet.");
    expect(cell).toContain("The student has not said yet whom this is about, so the committee does not see it.");
    for (const told of ["Enter the Ombudsperson's name", "Ask them to answer"]) expect(cell).not.toContain(told);
  });

  it("whoever asked is who waits for the answer, on the desk's, the committee's and the student's page", async () => {
    const pages = [await desk("ADMIN"), await page("@/app/(app)/iqac/grievances/committee/page", "FACULTY"), await page("@/app/(app)/student/voice/page", "STUDENT")];
    for (const html of pages) {
      expect(html).toContain("The committee waits for an answer by 31 Dec 2026.");
      expect(html).not.toContain("The college waits for an answer");
    }
    await db.grievanceStep.updateMany({ where: { grievanceId: asked }, data: { membersJson: "[]", byUserId: people.ADMIN!.user.id } });
    expect(await desk("ADMIN")).toContain("The college waits for an answer by 31 Dec 2026.");
  });

  it("the Ombudsperson's form says that its three boxes go together, before anything is entered and after", async () => {
    const together = "The name, the university and the contact go together; empty all three to take the entry away.";
    expect(await desk("ADMIN")).toContain(together);
    await db.collegeOfficeSettings.create({ data: { schoolId: school, ombudspersonJson: JSON.stringify({ name: "ZZ Dr Rao", contact: "ombuds@zz.invalid", university: "ZZ University", termFrom: null, termTo: null }) } });
    expect((await desk("ADMIN")).split(together)).toHaveLength(2);
  });
});

describe("the words of a form and of a table", () => {
  it("a target of the cell's own is called a target on its form, and a goal of the plan a goal", async () => {
    who.ctx = people.IQAC;
    const own = (await page("@/app/(app)/iqac/plan/page", "IQAC")).split('data-testid="own-targets"')[1] ?? (await page("@/app/(app)/iqac/plan/page", "IQAC"));
    expect(own).toContain("The target");
    expect(own).not.toContain(">The goal");
    expect(own).not.toContain(">Add a goal<");
    who.ctx = people.IQAC;
    expect(await saveQualityActionAction(FORM_IDLE, form({ goal: "1", title: "ZZ more papers", unit: "papers", startValue: "", startYear: "2025", "target.2026": "5" }))).toMatchObject({ ok: true, message: "The target is saved" });
  });

  it("a survey's results name the questions' column so, and one response is one response", async () => {
    const { id } = await db.survey.create({ data: { schoolId: school, kind: "SSS", title: "ZZ survey", opensOn: "2026-12-01", closesOn: "2026-12-20", questionsJson: JSON.stringify([{ code: "Q01", label: "ZZ asked" }]), salt: "zz" }, select: { id: true } });
    const answer = (n: number) => db.surveyResponse.create({ data: { schoolId: school, surveyId: id, respondentHash: `zz-${n}`, answersJson: JSON.stringify({ Q01: 3 }) } });
    await answer(0);
    for (const html of [await page("@/app/(app)/iqac/surveys/page", "IQAC"), await page("@/app/(app)/iqac/surveys/[surveyId]/page", "IQAC", {}, { surveyId: id })]) {
      expect(html).toContain("1 response");
      expect(html).not.toContain("1 responses");
    }
    for (let n = 1; n < 12; n++) await answer(n);
    const html = await page("@/app/(app)/iqac/surveys/[surveyId]/page", "IQAC", {}, { surveyId: id });
    expect(html).toContain("12 responses");
    expect(html).toMatch(/<th[^>]*>Question<\/th>/);
    expect(html).not.toMatch(/<th[^>]*>Title<\/th>/);
  });
});

describe("a button beside a box with a hint", () => {
  it("stands level with the box, by the one offset the kit has, and never with the hint under it", () => {
    for (const file of ["cases/report/sent/page.tsx", "iqac/documents/compare/page.tsx", "iqac/documents/yearly/page.tsx", "iqac/documents/survey/page.tsx", "iqac/documents/[kind]/page.tsx", "exam-cell/sessions/[sessionId]/logistics/page.tsx"]) {
      const source = readFileSync(`src/app/(app)/${file}`, "utf8");
      expect(source, file).not.toContain("items-end");
      expect(source, file).toContain("BESIDE_BOX");
    }
  });
});
