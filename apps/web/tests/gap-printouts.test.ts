/**
 * The papers a case prints, the year's figures of the two committees, and what the certificate desk and the activity
 * register have to do with them (24 December 2026).
 *
 *   the papers      an opening of kind PRINT is written before anything is read, and none where it is refused; each paper to
 *                   one person, with no witness named, in three languages; long ones numbered on every page;
 *   the refused     another committee's member, somebody named, one who left, the office and a student learn 'not found';
 *   the year        received, decided, pending over ninety days: ended and closed count, and not the year alone;
 *   the hint        beside the ragging question of a leaving paper, only where an order for ragging stands;
 *   the older PDFs  their footers on every page of a long one.
 *
 * src/lib/db.ts connects as the APPLICATION'S role, under row security, as gap-orders.test.ts does. One ZZ college of this
 * suite's own, removed at the end by its id.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const ENV = await vi.hoisted(async () => {
  const app = process.env.DATABASE_APP_URL;
  const admin = process.env.DATABASE_ADMIN_URL;
  try {
    if (app && admin && new URL(app).username !== new URL(admin).username) process.env.DATABASE_URL = app;
  } catch {
    // One role alone: the suite then runs as the owner.
  }
  return { admin };
});
const signedIn = vi.hoisted(() => ({ as: null as unknown }));
vi.mock("@/lib/session", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/session")>()), getSession: async () => signedIn.as }));
vi.mock("@/lib/i18n/server", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/i18n/server")>()), getT: async () => translatorFor(dictionaryFor("en")), getLocale: async () => "en" }));

import { PrismaClient } from "@prisma/client";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { activitySaveSchema, caseYearSchema, type CasePaperCode } from "@edulink/contracts";
import { dictionaryFor, translatorFor } from "@edulink/i18n";
import CaseYearPage from "@/app/(app)/cases/report/page";
import { GET as printDoor } from "@/app/api/v1/cases/[caseId]/print/route";
import { GET as yearDoor } from "@/app/api/v1/cases/yearly/route";
import { CasePapers } from "@/components/cases/papers";
import { paperFor, papersOf, printable, withoutNames } from "@/lib/cases/paper-list";
import { drawSheet, type Sheet } from "@/lib/cases/paper-sheet";
import { casePaperSheet } from "@/lib/cases/papers";
import { raggingOrderStands } from "@/lib/cases/ragging-order";
import { caseDetail } from "@/lib/cases/work";
import { caseYear, yearCounts, yearlyKinds } from "@/lib/cases/yearly";
import { db } from "@/lib/db";
import type { Locale } from "@/lib/i18n/locales";
import { addActivity, listActivities } from "@/lib/iqac";
import type { ActiveContext } from "@/lib/session";
import { forTenant, NO_TENANT } from "@/lib/tenant-context";

(globalThis as { React?: typeof React }).React = React;
const owner = new PrismaClient(ENV.admin ? { datasourceUrl: ENV.admin } : undefined);
const t = translatorFor(dictionaryFor("en"));
const STAMP = Date.now();
const at = (day: string, time = "10:00") => new Date(`${day}T${time}:00+05:30`);
const ROLE = { HEAD: "PRINCIPAL", OFFICE: "ADMIN", ICC1: "FACULTY", ICC2: "HOD", RAG1: "FACULTY", IQ: "IQAC", CLERK: "ACCOUNTS", PUPIL: "STUDENT", OTHER: "STUDENT", ELSE: "STUDENT" } as const;
/** What each is called: the witness has a name of two words, neither of them anybody else's. */
const NAME = { HEAD: "ZZ Head Kale", OFFICE: "ZZ Office Rao", ICC1: "ZZ First Member", ICC2: "ZZ Second Member", RAG1: "ZZ Ragging Member", IQ: "ZZ Quality Desk", CLERK: "ZZ Clerk Bose", PUPIL: "ZZ Meera Patil", OTHER: "ZZ Arjun Shah", ELSE: "Farida Contractor" } as const;
type Who = keyof typeof ROLE;
const ALL = Object.keys(ROLE) as Who[];
const people = {} as Record<Who, ActiveContext & { schoolId: string; membershipId: string }>;
const users: string[] = [];
const ids = { college: "", ICC: "", ANTI_RAGGING: "" };
const schools: string[] = [];

const as = <T,>(who: Who, work: () => Promise<T>) => forTenant({ ...NO_TENANT, schoolIds: [people[who].schoolId], userId: people[who].user.id }, work);
const refusal = (work: Promise<unknown>) => work.then(() => "taken", (e: { key?: string; message?: string }) => e.key ?? e.message ?? "refused");
const NOT_FOUND = "access.entryNotFound";
const NOW = at("2026-12-31", "18:00");

type CaseInput = { kind?: string; parties?: { part: string; who?: Who; typedName?: string }[]; steps?: { code: string; day: string; who?: Who; note?: string }[]; text?: string; resolvedOn?: string; receivedOn?: string; [field: string]: unknown };
let made = 0;
async function newCase({ kind = "HARASSMENT", parties = [], steps = [], text = "ZZ words", resolvedOn, receivedOn = "2026-07-01", ...more }: CaseInput = {}) {
  const g = kind === "DISCIPLINE" ? null : await owner.grievance.create({ data: { schoolId: ids.college, kind, committeeKind: kind === "RAGGING" ? "ANTI_RAGGING" : "ICC", text, filedAt: at(receivedOn), dueOn: "2026-09-29", status: resolvedOn ? "RESOLVED" : "OPEN", resolvedAt: resolvedOn ? at(resolvedOn) : null } });
  const f = await owner.caseFile.create({
    data: {
      schoolId: ids.college, kind, reference: `PRNT${String(++made).padStart(4, "0")}`, grievanceId: g?.id ?? null, receivedAt: at(receivedOn), receivedHow: "PAPER", aboutAnsweredAt: at(receivedOn), ...more,
      parties: { create: parties.map((p, i) => ({ schoolId: ids.college, part: p.part, membershipId: p.who ? people[p.who].membershipId : null, typedName: p.typedName ?? null, createdAt: new Date(STAMP + i) })) },
    } as never,
    include: { parties: { orderBy: { createdAt: "asc" } } },
  });
  const party = (who: Who) => f.parties.find((p) => p.membershipId === people[who].membershipId)!.id;
  const stepIds: Record<string, string> = {};
  for (const s of steps) stepIds[s.code] = (await owner.caseStep.create({ data: { schoolId: ids.college, caseId: f.id, code: s.code, at: at(s.day), note: s.note ?? "", partyId: s.who ? party(s.who) : null, byUserId: people.ICC1.user.id }, select: { id: true } })).id;
  return { id: f.id, reference: f.reference, party, step: stepIds };
}
const SIDES = [{ part: "COMPLAINANT", who: "PUPIL" }, { part: "COMPLAINED_OF", who: "OTHER" }, { part: "WITNESS", who: "ELSE" }] as const;
const harassment = (more: CaseInput = {}) => newCase({ parties: [...SIDES], text: "He followed me on 28 June. Farida Contractor saw it, and FARIDA  CONTRACTOR told the warden.", ...more });
const order = (caseId: string, partyId: string | null, actionCode: string, day: string, more: Record<string, unknown> = {}) => owner.caseOrder.create({ data: { schoolId: ids.college, caseId, partyId, actionCode, state: "APPROVED", proposedByUserId: people.ICC1.user.id, proposedAt: at(day), decidedByUserId: people.HEAD.user.id, decidedAt: at(day), inNameOf: "PRINCIPAL", ...more } });
type Ask = { paper: CasePaperCode; about?: string; to?: string };
const paper = (who: Who, caseId: string, ask: Ask, locale: Locale = "en", now = NOW) => as(who, () => casePaperSheet(people[who], caseId, ask, locale, now)).then((x) => x.sheet);
const wordsOf = (s: Sheet) => [s.title, ...s.facts.flat(), ...s.sections.flatMap((x) => [x.heading ?? "", ...(x.rows ?? []).flat(), ...(x.paragraphs ?? []), ...(x.table ? [...x.table.head, ...x.table.rows.flat()] : [])]), ...s.sign, s.footer].join("\n");
const openings = (caseId: string) => owner.caseRead.findMany({ where: { caseId }, orderBy: { at: "asc" }, select: { what: true, seat: true, readerUserId: true } });
const ask = (caseId: string, query: Record<string, string>) => printDoor(new Request(`http://localhost/api/v1/cases/${caseId}/print?${new URLSearchParams(query)}`), { params: Promise.resolve({ caseId }) });
async function pagesOf(bytes: Uint8Array): Promise<string[]> {
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const doc = await getDocument({ data: new Uint8Array(bytes), verbosity: 0 }).promise;
  return Promise.all(Array.from({ length: doc.numPages }, async (_, i) => (await (await doc.getPage(i + 1)).getTextContent()).items.map((x) => ("str" in x ? x.str : "")).join("").replace(/\s+/g, " ")));
}

async function college(kind: "COLLEGE" | "SCHOOL", tag: string): Promise<string> {
  const id = (await owner.school.create({ data: { name: `ZZ Gap printouts ${tag} ${STAMP}`, slug: `zz-gap-printouts-${tag.toLowerCase()}-${STAMP}`, code: `ZG${tag[0]}${String(STAMP).slice(-6)}`, contactEmail: `zz-gap-printouts-${tag.toLowerCase()}-${STAMP}@test.invalid`, addressLine: "ZZ 1 College Road", city: "Pune", timezone: "Asia/Kolkata", kind, isTestFixture: true } as never, select: { id: true } })).id;
  schools.push(id);
  return id;
}
async function person(schoolId: string, name: string, role: string): Promise<ActiveContext & { schoolId: string; membershipId: string }> {
  const n = users.length;
  const user = await owner.user.create({ data: { name, email: `zz-gap-printouts-${n}-${STAMP}@test.invalid`, prefs: "{}", birthdate: at("1990-01-01"), isTestFixture: true }, select: { id: true } });
  users.push(user.id);
  const membershipId = (await owner.membership.create({ data: { userId: user.id, schoolId, role, status: "ACTIVE" }, select: { id: true } })).id;
  return { user: { id: user.id, name, isSuperuser: false, isAppAdmin: false }, schoolId, membershipId, role, sessionId: "zz", schoolKind: "COLLEGE" } as never;
}
const seat = (kind: "ICC" | "ANTI_RAGGING", who: Who) => owner.committeeMember.create({ data: { schoolId: ids.college, committeeId: ids[kind], membershipId: people[who].membershipId, name: NAME[who], seat: who === "ICC1" ? "PRESIDING" : "TEACHER", confirmedAt: at("2026-01-01"), confirmedByUserId: people.HEAD.user.id } });
const seatEverybody = async () => {
  await owner.committeeMember.deleteMany({ where: { committeeId: { in: [ids.ICC, ids.ANTI_RAGGING] } } });
  await seat("ICC", "ICC1");
  await seat("ICC", "ICC2");
  await seat("ANTI_RAGGING", "RAG1");
};

beforeAll(async () => {
  ids.college = await college("COLLEGE", "College");
  await owner.schoolModule.createMany({ data: ["ACADEMICS", "IQAC"].map((module) => ({ schoolId: ids.college, module })) });
  for (const who of ALL) people[who] = await person(ids.college, NAME[who], ROLE[who]);
  for (const kind of ["ICC", "ANTI_RAGGING"] as const) ids[kind] = (await owner.committee.create({ data: { schoolId: ids.college, kind, name: `ZZ ${kind}` }, select: { id: true } })).id;
}, 60_000);
beforeEach(async () => {
  signedIn.as = null;
  await seatEverybody();
});
afterAll(async () => {
  if (users.length > 0) await owner.auditLog.deleteMany({ where: { actorUserId: { in: users } } });
  for (const id of schools) {
    await owner.auditLog.deleteMany({ where: { schoolId: id } });
    await owner.school.delete({ where: { id } });
  }
  if (users.length > 0) await owner.user.deleteMany({ where: { id: { in: users } } });
  await owner.$disconnect();
  await db.$disconnect();
});

describe("the copy for the other side", () => {
  it("names no witness, says what to do, and its opening is written down as a print", async () => {
    const f = await harassment();
    const s = await paper("ICC1", f.id, { paper: "COPY" });
    const words = wordsOf(s);
    expect(words).toContain("He followed me on 28 June. [name left out] saw it, and [name left out] told the warden.");
    expect(words).not.toMatch(/farida|contractor/i);
    // For harassment the rules give the other side a copy of the complaint, and with it who made it (CAS-6).
    expect(words).toContain(NAME.PUPIL);
    expect(words).toContain(NAME.OTHER);
    expect(words).toContain("within 10 days of receiving this copy");
    expect(s.fileTitle).toBe(f.reference);
    expect(await openings(f.id)).toEqual([{ what: "PRINT", seat: "ICC", readerUserId: people.ICC1.user.id }]);
    // Asked for again it is opened again.
    await paper("ICC1", f.id, { paper: "COPY" });
    expect(await openings(f.id)).toHaveLength(2);
  });

  it("goes to one of the people complained of, and says so where there are two; a copy never names the other", async () => {
    const f = await harassment({ parties: [...SIDES, { part: "COMPLAINED_OF", who: "CLERK" }] });
    expect(await refusal(paper("ICC1", f.id, { paper: "COPY" }))).toBe("casePapers.refuseWhich");
    const words = wordsOf(await paper("ICC1", f.id, { paper: "COPY", to: f.party("CLERK") }));
    expect(words).toContain(NAME.CLERK);
    expect(words).not.toContain(NAME.OTHER);
    // Nobody but the other side has one.
    expect(await refusal(paper("ICC1", f.id, { paper: "COPY", to: f.party("PUPIL") }))).toBe("casePapers.refuseNone");
    expect(await refusal(paper("ICC1", f.id, { paper: "COPY", to: f.party("ELSE") }))).toBe("casePapers.refuseNone");
  });

  it("is the committee's to print: the head who reads the report has none", async () => {
    const f = await harassment({ steps: [{ code: "REPORT", day: "2026-09-22" }] });
    expect(await refusal(paper("HEAD", f.id, { paper: "COPY" }))).toBe("casePapers.refuseNone");
  });

  it("waits for the police while whoever complained is under 18, as the step does", async () => {
    const child = await person(ids.college, "ZZ Young Student", "STUDENT");
    await owner.user.update({ where: { id: child.user.id }, data: { birthdate: at("2010-01-01") } });
    const f = await newCase({ parties: [{ part: "COMPLAINED_OF", who: "OTHER" }], steps: [{ code: "HEARING_NOTICE", day: "2026-07-05", note: "ZZ" }] });
    await owner.caseParty.create({ data: { schoolId: ids.college, caseId: f.id, part: "COMPLAINANT", membershipId: child.membershipId } });
    for (const p of ["COPY", "HEARING_NOTICE"] as const) expect(await refusal(paper("ICC1", f.id, { paper: p }))).toBe("caseWork.refusePoliceFirst");
    await owner.caseStep.create({ data: { schoolId: ids.college, caseId: f.id, code: "POLICE_REPORT", at: at("2026-07-02") } });
    expect(await refusal(paper("ICC1", f.id, { paper: "COPY" }))).toBe("taken");
  });
});

describe("the call to a hearing, the cover, the notice and the order", () => {
  it("a call prints the day and the place as they were entered, to one person; one struck out prints nothing", async () => {
    const f = await harassment({ steps: [{ code: "HEARING_NOTICE", day: "2026-07-20", note: "On 28 July at 11, room 4. Farida Contractor is heard too.", who: "OTHER" }] });
    const words = wordsOf(await paper("ICC1", f.id, { paper: "HEARING_NOTICE" }));
    expect(words).toContain("On 28 July at 11, room 4. [name left out] is heard too.");
    expect(words).toContain("No side may bring a lawyer");
    expect(words).toContain("20/07/2026");
    await owner.caseStep.update({ where: { id: f.step.HEARING_NOTICE }, data: { struckAt: NOW, struckByUserId: people.ICC1.user.id, struckReason: "ZZ wrong" } });
    expect(await refusal(paper("ICC1", f.id, { paper: "HEARING_NOTICE" }))).toBe("casePapers.refuseNone");
  });

  it("a call to a witness has the witness's own name, and nobody else's has it", async () => {
    const f = await harassment({ steps: [{ code: "HEARING_NOTICE", day: "2026-07-20", note: "Farida Contractor comes at 11.", who: "ELSE" }] });
    expect(wordsOf(await paper("ICC1", f.id, { paper: "HEARING_NOTICE" }))).toContain("Farida Contractor comes at 11.");
    await owner.caseStep.update({ where: { id: f.step.HEARING_NOTICE }, data: { partyId: null } });
    const other = wordsOf(await paper("ICC1", f.id, { paper: "HEARING_NOTICE", to: f.party("OTHER") }));
    expect(other).not.toContain("Farida");
  });

  it("the cover of the report names nobody and says what the committee found and recommends", async () => {
    const f = await harassment({ findingCode: "PROVED", steps: [{ code: "INQUIRY_BEGUN", day: "2026-07-10" }, { code: "HEARING", day: "2026-08-03" }, { code: "INQUIRY_ENDED", day: "2026-09-18" }, { code: "REPORT", day: "2026-09-22" }] });
    await order(f.id, f.party("OTHER"), "CAMPUS_BARRED", "2026-10-01", { state: "PROPOSED", decidedAt: null, decidedByUserId: null, inNameOf: null, fromOn: "2026-11-01", toOn: "2026-12-01" });
    const words = wordsOf(await paper("ICC1", f.id, { paper: "REPORT_COVER" }));
    for (const said of ["Harassment", "Finding\nproved", "22/09/2026", "22/10/2026", "Barred from the campus for a time, from 01/11/2026 to 01/12/2026", "03/08/2026"]) expect(words).toContain(said);
    for (const name of [NAME.PUPIL, NAME.OTHER, NAME.ELSE]) expect(words).not.toContain(name);
  });

  it("the notice to show cause says until when to answer, and the head prints it", async () => {
    const f = await harassment({ findingCode: "PROVED", steps: [{ code: "REPORT", day: "2026-09-22" }, { code: "SHOW_CAUSE", day: "2026-10-12", note: "The committee recommends that you leave the campus. Farida Contractor saw you.", who: "OTHER" }] });
    const words = wordsOf(await paper("HEAD", f.id, { paper: "SHOW_CAUSE" }));
    expect(words).toContain("must reach the college by 22/10/2026");
    expect(words).toContain("[name left out] saw you.");
    expect(words).toContain(NAME.OTHER);
  });

  it("an order prints what was ordered, why, by whom and until when an appeal runs; a proposal and one set aside print nothing", async () => {
    const f = await harassment({ findingCode: "PROVED", steps: [{ code: "REPORT", day: "2026-12-10" }, { code: "ORDER", day: "2026-12-20", note: "ZZ the reasons of the college", who: "OTHER" }] });
    const o = await order(f.id, f.party("OTHER"), "EXPELLED", "2026-12-20", { note: "ZZ kept inside\nZZ the reasons of the college", reasons: "ZZ what the committee wrote" });
    const words = wordsOf(await paper("HEAD", f.id, { paper: "ORDER" }));
    for (const said of ["Expelled", "ZZ the reasons of the college", "ZZ what the committee wrote", "in the name of the principal", "until 09/01/2027", NAME.OTHER]) expect(words).toContain(said);
    expect(words).not.toContain("ZZ kept inside");
    expect(words.match(/ZZ the reasons of the college/g)).toHaveLength(1);
    // A student's time to appeal is the thirty days alone.
    expect(words).not.toContain("Act of 2013");
    for (const state of ["PROPOSED", "REFUSED", "SET_ASIDE"]) {
      await owner.caseOrder.update({ where: { id: o.id }, data: { state } });
      expect(await refusal(paper("HEAD", f.id, { paper: "ORDER" })), state).toBe("casePapers.refuseNone");
    }
  });

  it("two orders of one sitting each print their own reasons", async () => {
    const f = await newCase({ kind: "RAGGING", findingCode: "PROVED", parties: [...SIDES], steps: [{ code: "ORDER", day: "2026-07-20", note: "ZZ why the first", who: "OTHER" }, { code: "ORDER", day: "2026-07-20", note: "ZZ why the second", who: "OTHER" }] });
    const first = await order(f.id, f.party("OTHER"), "RUSTICATED", "2026-07-20", { note: "ZZ why the first" });
    const second = await order(f.id, f.party("OTHER"), "HOSTEL_SUSPENDED", "2026-07-20", { note: "ZZ kept inside\nZZ why the second" });
    const silent = await order(f.id, f.party("OTHER"), "RESULTS_WITHHELD", "2026-07-20");
    const of = async (about: string) => wordsOf(await paper("RAG1", f.id, { paper: "ORDER", about }));
    expect(await of(first.id)).toContain("ZZ why the first");
    expect(await of(second.id)).toContain("ZZ why the second");
    expect(await of(second.id)).not.toMatch(/ZZ why the first|ZZ kept inside/);
    expect(await of(silent.id)).not.toContain("ZZ why");
  });

  it("the cover keeps a recommendation that an appeal set aside, and leaves out one its proposer took back", async () => {
    const f = await harassment({ findingCode: "PROVED", steps: [{ code: "REPORT", day: "2026-09-22" }] });
    await order(f.id, f.party("OTHER"), "EXPELLED", "2026-11-20", { state: "SET_ASIDE" });
    await order(f.id, f.party("OTHER"), "REFORMATIVE", "2026-10-01", { state: "SET_ASIDE", inNameOf: null, decidedByUserId: people.ICC1.user.id });
    const actions = (await paper("ICC1", f.id, { paper: "REPORT_COVER" })).sections.find((x) => x.heading === t("casePapers.coverActions"))!;
    expect(actions.paragraphs).toEqual([t("casePages.action.EXPELLED")]);
  });

  it("an employee is told the longer time too, and after its day that it has passed", async () => {
    const f = await harassment({ findingCode: "PROVED", parties: [{ part: "COMPLAINANT", who: "PUPIL" }, { part: "COMPLAINED_OF", who: "CLERK" }], steps: [{ code: "REPORT", day: "2026-10-20" }] });
    await order(f.id, f.party("CLERK"), "CENSURE", "2026-12-01");
    const words = wordsOf(await paper("ICC1", f.id, { paper: "ORDER" }));
    expect(words).toContain("The last day to appeal to the college's executive authority was 19/11/2026.");
    expect(words).toContain("allows an appeal to the court or tribunal until 18/01/2027");
  });

  it("interim relief says that it is no punishment and offers no appeal", async () => {
    const f = await harassment();
    await order(f.id, f.party("OTHER"), "RELIEF_OTHER", "2026-07-03", { note: "ZZ another section" });
    const words = wordsOf(await paper("ICC1", f.id, { paper: "ORDER" }));
    expect(words).toContain("It is no punishment");
    expect(words).toContain("ZZ another section");
    expect(words).not.toContain("appeal");
  });
});

describe("a complaint of ragging that was not upheld, and a matter of discipline", () => {
  it("whoever complained has a reply with none of the committee's own reasons; one that was proved has none", async () => {
    const f = await newCase({ kind: "RAGGING", findingCode: "NOT_PROVED", parties: [...SIDES], steps: [{ code: "INQUIRY_ENDED", day: "2026-07-07" }, { code: "NOTE", day: "2026-07-07", note: "ZZ the committee's own reasons" }] });
    const words = wordsOf(await paper("RAG1", f.id, { paper: "NOT_UPHELD" }));
    expect(words).toContain("It finds that the complaint is not proved.");
    expect(words).toContain(NAME.PUPIL);
    expect(words).not.toContain("own reasons");
    expect(words).not.toContain(NAME.OTHER);
    // The head reads a ragging case from the first minute, and may send the reply.
    expect(await refusal(paper("HEAD", f.id, { paper: "NOT_UPHELD" }))).toBe("taken");
    for (const findingCode of ["PROVED", "FALSE_OR_MALICIOUS", null]) {
      await owner.caseFile.update({ where: { id: f.id }, data: { findingCode } });
      expect(await refusal(paper("RAG1", f.id, { paper: "NOT_UPHELD" }))).toBe("casePapers.refuseNone");
    }
  });

  it("the office prints a notice of discipline with what the student is said to have done, and the principal the order", async () => {
    const f = await newCase({ kind: "DISCIPLINE", charge: "ZZ broke the glass, and Farida Contractor saw it", findingCode: "PROVED", parties: [{ part: "COMPLAINED_OF", who: "OTHER" }, { part: "WITNESS", who: "ELSE" }], steps: [{ code: "SHOW_CAUSE", day: "2026-07-05", note: "ZZ write by Friday" }] });
    const notice = wordsOf(await paper("OFFICE", f.id, { paper: "SHOW_CAUSE" }));
    expect(notice).toContain("ZZ broke the glass, and [name left out] saw it");
    expect(notice).toContain("ZZ write by Friday");
    expect(notice).toContain(NAME.OTHER);
    await order(f.id, f.party("OTHER"), "SUSPENSION", "2026-07-20", { fromOn: "2026-07-21", toOn: "2026-07-25" });
    expect(wordsOf(await paper("HEAD", f.id, { paper: "ORDER" }))).toContain("from 21/07/2026 to 25/07/2026");
    expect(await refusal(paper("OFFICE", f.id, { paper: "COPY" }))).toBe("casePapers.refuseNone");
    expect(await refusal(paper("IQ", f.id, { paper: "ORDER" }))).toBe(NOT_FOUND);
  });
});

describe("whoever may not see the case", () => {
  it("learns that there is none, and no opening is written for them", async () => {
    const f = await harassment({ steps: [{ code: "HEARING_NOTICE", day: "2026-07-20", note: "ZZ", who: "OTHER" }] });
    // Another committee's member, the office, the head before the report, the quality desk, an accountant, and both sides.
    for (const who of ["RAG1", "OFFICE", "HEAD", "IQ", "CLERK", "PUPIL", "OTHER", "ELSE"] as const) expect(await refusal(paper(who, f.id, { paper: "COPY" })), who).toBe(NOT_FOUND);
    // A member named in it, and one whose seat has ended.
    await owner.caseParty.create({ data: { schoolId: ids.college, caseId: f.id, part: "WITNESS", membershipId: people.ICC2.membershipId } });
    expect(await refusal(paper("ICC2", f.id, { paper: "COPY" }))).toBe(NOT_FOUND);
    await owner.committeeMember.updateMany({ where: { committeeId: ids.ICC, membershipId: people.ICC1.membershipId }, data: { leftAt: at("2026-12-01") } });
    expect(await refusal(paper("ICC1", f.id, { paper: "COPY" }))).toBe(NOT_FOUND);
    expect(await openings(f.id)).toEqual([]);
  });

  it("the head prints nothing of what the committee keeps to itself", async () => {
    const f = await harassment({ steps: [{ code: "HEARING_NOTICE", day: "2026-07-20", note: "ZZ", who: "OTHER" }, { code: "REPORT", day: "2026-09-22" }] });
    expect(await refusal(paper("HEAD", f.id, { paper: "HEARING_NOTICE" }))).toBe("casePapers.refuseNone");
  });

  it("the office that may only enter the police report has nothing to print", async () => {
    await owner.committeeMember.deleteMany({ where: { committeeId: ids.ANTI_RAGGING } });
    const f = await newCase({ kind: "RAGGING", parties: [{ part: "COMPLAINED_OF", who: "HEAD" }] });
    expect(await refusal(paper("OFFICE", f.id, { paper: "COPY" }))).toBe(NOT_FOUND);
    const c = await as("OFFICE", () => caseDetail(people.OFFICE, f.id, NOW));
    expect(c.policeAlone).toBe(true);
    expect(papersOf(c)).toEqual([]);
    expect(renderToStaticMarkup(React.createElement(CasePapers, { c, timeZone: "Asia/Kolkata", t, locale: "en" }))).toBe("");
  });
});

describe("the door and the page", () => {
  it("hands over a PDF nobody keeps, named by the reference, in the language asked for; a student is refused", async () => {
    const f = await harassment({ text: "ZZ he followed me" });
    signedIn.as = people.ICC1;
    const got = await as("ICC1", () => ask(f.id, { paper: "COPY", language: "hi" }));
    expect(got.status).toBe(200);
    expect(got.headers.get("content-type")).toBe("application/pdf");
    expect(got.headers.get("cache-control")).toBe("private, no-store");
    expect(got.headers.get("content-disposition")).toBe(`inline; filename="${f.reference}.pdf"`);
    const bytes = new Uint8Array(await got.arrayBuffer());
    expect(new TextDecoder().decode(bytes.slice(0, 5))).toBe("%PDF-");
    expect((await as("ICC1", () => ask(f.id, { paper: "SOMETHING" }))).status).toBe(422);
    expect((await as("ICC1", () => ask(f.id, { paper: "ORDER" }))).status).toBe(409);
    signedIn.as = people.RAG1;
    expect((await as("RAG1", () => ask(f.id, { paper: "COPY" }))).status).toBe(404);
    signedIn.as = people.PUPIL;
    expect((await as("PUPIL", () => ask(f.id, { paper: "COPY" }))).status).toBe(403);
  });

  it("the page lists what can be printed as plain links, one for each language, and drawing it prints nothing", async () => {
    const f = await harassment({ steps: [{ code: "HEARING_NOTICE", day: "2026-07-20", note: "ZZ", who: "OTHER" }] });
    const c = await as("ICC1", () => caseDetail(people.ICC1, f.id, NOW));
    const html = renderToStaticMarkup(React.createElement(CasePapers, { c, timeZone: "Asia/Kolkata", t, locale: "en" }));
    expect(html.match(/<a /g)).toHaveLength(6);
    expect(html).toContain(`/api/v1/cases/${f.id}/print?paper=COPY&amp;to=${f.party("OTHER")}&amp;language=mr`);
    expect(html).not.toContain("<iframe");
    expect(html).not.toContain("<img");
    expect((await openings(f.id)).map((r) => r.what)).toEqual(["CASE"]);
    // Every link on the page answers.
    for (const p of papersOf(c)) expect(paperFor(c, { paper: p.paper, ...(p.about ? { about: p.about } : {}), ...(p.to ? { to: p.to } : {}) })).toEqual(p);
  });

  it("a paper of many pages has its number on every one, in each language", async () => {
    const f = await harassment({ text: "ZZ a long line of the complaint, said again.\n".repeat(700) });
    for (const locale of ["en", "hi", "mr"] as const) {
      const pages = await pagesOf(await drawSheet(await paper("ICC1", f.id, { paper: "COPY" }, locale)));
      expect(pages.length).toBeGreaterThan(12);
      for (const [i, page] of pages.entries()) {
        expect(page, `${locale} ${i + 1}`).toContain(f.reference);
        if (locale === "en") expect(page).toContain(`page ${i + 1} of ${pages.length}`);
        else expect(page.replace(/\s/g, "")).toMatch(new RegExp(`${i + 1},.*${pages.length}$`));
      }
    }
  }, 90_000);

  it("letters the typeface lacks are marked and said, and a word longer than a line is broken", async () => {
    const f = await harassment({ text: `ZZ வணக்கம் ${"a".repeat(120)}` });
    const s = await paper("ICC1", f.id, { paper: "COPY" });
    expect(wordsOf(s)).toContain("ZZ [...] ");
    expect(wordsOf(s)).toContain("Some letters cannot be printed");
    expect(Math.max(...wordsOf(s).split(/\s+/).map((w) => w.length))).toBeLessThan(80);
    expect(printable("शिकायत ₹ “quoted” – é")).toEqual({ text: "शिकायत ₹ “quoted” – é", lacks: false });
  });

  it("a witness's name goes whole and by its words, but no other person's word and no part of a longer word", () => {
    const out = (text: string, others: string[] = []) => withoutNames(text, ["Smt. Asha Rao"], others, "[x]");
    expect(out("Asha saw it; asha  RAO too. Ashadeep is a hostel.")).toBe("[x] saw it; [x] too. Ashadeep is a hostel.");
    expect(out("Rao of the office wrote it, and Asha saw it.", ["Vijay Rao"])).toBe("Rao of the office wrote it, and [x] saw it.");
    expect(withoutNames("आशा राव ने देखा।", ["आशा राव"], [], "[x]")).toBe("[x] ने देखा।");
    // Half a name in capitals is a name; in small letters it may be a word like any other.
    expect(out("ASHA told me. I asked rao for more.")).toBe("[x] told me. I asked rao for more.");
    // Marathi writes its endings onto the name.
    expect(withoutNames("आशाने पाहिले. आशा रावांनी सांगितले. आशादीप वसतिगृह.", ["आशा राव"], [], "[x]")).toBe("[x]ने पाहिले. [x]ांनी सांगितले. आशादीप वसतिगृह.");
    expect(withoutNames("The watchman saw the gate.", ["the watchman"], [], "[x]")).toBe("[x] saw the gate.");
  });
});

describe("the figures of the year", () => {
  it("ended and closed matter, not the year alone: received 5, decided 2, pending over ninety days 1", () => {
    const cases = [
      { receivedOn: "2026-02-10", disposedOn: "2026-04-20", endedOn: "2026-04-01" },
      { receivedOn: "2026-05-05", disposedOn: "2026-07-01", endedOn: null },
      { receivedOn: "2026-09-15", disposedOn: null, endedOn: null },
      { receivedOn: "2026-10-02", disposedOn: null, endedOn: null },
      { receivedOn: "2026-11-20", disposedOn: null, endedOn: null },
    ];
    expect(yearCounts(cases, 2026, "2026-12-31")).toEqual({ received: 5, disposed: 2, pendingOver90: 1 });
    // One whose inquiry ended pends no more; one that ended after the day still did.
    expect(yearCounts([{ receivedOn: "2026-08-01", disposedOn: null, endedOn: "2026-12-01" }], 2026, "2026-12-31").pendingOver90).toBe(0);
    expect(yearCounts([{ receivedOn: "2026-08-01", disposedOn: "2027-02-01", endedOn: "2027-01-05" }], 2026, "2026-12-31")).toEqual({ received: 1, disposed: 0, pendingOver90: 1 });
    // From an earlier year: decided in this one, and still pending in this one.
    expect(yearCounts([{ receivedOn: "2025-12-30", disposedOn: "2026-01-10", endedOn: null }, { receivedOn: "2025-11-01", disposedOn: null, endedOn: null }], 2026, "2026-12-31")).toEqual({ received: 0, disposed: 1, pendingOver90: 1 });
  });

  it("reads them off the college's cases, less the reader's own, with the programmes and the orders of the year", async () => {
    // A college year of its own, so that no other case of this suite is in it.
    const of = (more: CaseInput) => newCase({ kind: "RAGGING", parties: [{ part: "COMPLAINED_OF", who: "OTHER" }], ...more });
    const one = await of({ receivedOn: "2024-02-10", resolvedOn: "2024-04-20", closedAt: at("2024-05-20"), findingCode: "PROVED", steps: [{ code: "INQUIRY_ENDED", day: "2024-02-16" }] });
    await order(one.id, one.party("OTHER"), "RUSTICATED", "2024-04-20");
    await order(one.id, one.party("OTHER"), "HOSTEL_SUSPENDED", "2024-04-20", { state: "SET_ASIDE" });
    // Its words and names were deleted after its years: the row alone still counts.
    await owner.caseFile.create({ data: { schoolId: ids.college, kind: "RAGGING", reference: "PRNTGONE", receivedAt: at("2024-05-05"), receivedHow: "PAPER", closedAt: at("2024-07-01") } });
    for (const receivedOn of ["2024-09-15", "2024-10-02", "2024-11-20"]) await of({ receivedOn });
    // The head is named in this one, and finds it in no number.
    await of({ receivedOn: "2024-03-01", parties: [{ part: "WITNESS", who: "HEAD" }] });
    await owner.activity.createMany({ data: [["2024-08-01", "ZZ Against ragging"], ["2024-08-01", "zz against  ragging"], ["2024-08-20", "ZZ Against ragging"], ["2025-08-01", "ZZ Against ragging"]].map(([day, title]) => ({ schoolId: ids.college, kind: "WORKSHOP", title: title!, at: day!, theme: "RAGGING" })) });

    const y = await as("HEAD", () => caseYear(people.HEAD, 2024, NOW));
    expect(y.asOf).toBe("2024-12-31");
    expect(y.kinds.map((k) => k.kind)).toEqual(["HARASSMENT", "RAGGING"]);
    expect(y.kinds[1]).toEqual({ kind: "RAGGING", received: 5, disposed: 2, pendingOver90: 1, workshops: 2, actions: [{ actionCode: "RUSTICATED", count: 1 }] });
    expect(JSON.stringify(y)).not.toMatch(/ZZ|PRNT/);
    // A member reads their own committee's alone, and the one of the committee who is named in nothing reads the sixth.
    const own = await as("RAG1", () => caseYear(people.RAG1, 2024, NOW));
    expect(own.kinds.map((k) => [k.kind, k.received])).toEqual([["RAGGING", 6]]);
    expect((await as("ICC2", () => caseYear(people.ICC2, 2024, NOW))).kinds.map((k) => k.kind)).toEqual(["HARASSMENT"]);
  });

  it("is the committees', the head's, and the office's only for a committee that never had a confirmed member; a school has none", async () => {
    for (const who of ["OFFICE", "IQ", "CLERK", "PUPIL"] as const) {
      expect(await as(who, () => yearlyKinds(people[who], NOW)), who).toBeNull();
      expect(await refusal(as(who, () => caseYear(people[who], 2026, NOW))), who).toBe(NOT_FOUND);
    }
    await owner.committeeMember.deleteMany({ where: { committeeId: ids.ICC } });
    expect((await as("OFFICE", () => yearlyKinds(people.OFFICE, NOW)))?.kinds).toEqual(["HARASSMENT"]);
    expect(await as("ICC1", () => yearlyKinds(people.ICC1, NOW))).toBeNull();
    const school = await college("SCHOOL", "School");
    const head = await person(school, "ZZ School Head", "PRINCIPAL");
    expect(await forTenant({ ...NO_TENANT, schoolIds: [school], userId: head.user.id }, () => yearlyKinds(head, NOW))).toBeNull();
  });

  it("the page shows them with the sheet in three languages, and is no page to anybody else", async () => {
    const page = (who: Who, year?: string) => {
      signedIn.as = people[who];
      return as(who, async () => renderToStaticMarkup(await CaseYearPage({ searchParams: Promise.resolve({ year }) })));
    };
    const html = await page("RAG1", "2024");
    for (const said of ["Complaints in the year", "Pending for more than 90 days", "A case that names whoever prints or reads this"]) expect(html).toContain(said);
    expect(html).not.toContain("Harassment</h");
    for (const l of ["en", "hi", "mr"]) expect(html).toContain(`/api/v1/cases/yearly?year=2024&amp;as=pdf&amp;language=${l}`);
    // The sentence on a case that names the reader stands for whoever is named in one and for whoever is not.
    expect(await page("HEAD", "2024")).toContain("A case that names whoever prints or reads this");
    // A year out of the list is this year.
    expect(await page("HEAD", "1999")).toContain(`year=${new Date().getFullYear()}&amp;as=pdf`);
    await expect(page("CLERK", "2024")).rejects.toThrow(/NEXT_HTTP_ERROR_FALLBACK;404|NEXT_NOT_FOUND/);
  });

  it("the door gives the numbers or the sheet, and no year that has not begun", async () => {
    signedIn.as = people.HEAD;
    const get = (query: string) => as("HEAD", () => yearDoor(new Request(`http://localhost/api/v1/cases/yearly?${query}`)));
    const numbers = await get("year=2024");
    expect(numbers.status).toBe(200);
    expect(caseYearSchema.parse(await numbers.json()).kinds[1]!.received).toBe(5);
    const sheet = await get("year=2024&as=pdf&language=en");
    expect(sheet.headers.get("content-type")).toBe("application/pdf");
    const [page] = await pagesOf(new Uint8Array(await sheet.arrayBuffer()));
    expect(page).toContain("Pending for more than 90 days");
    expect(page).toContain("Sent away for a time");
    expect(page).toContain("page 1 of 1");
    expect((await get("year=2099")).status).toBe(422);
    expect((await get("")).status).toBe(422);
    signedIn.as = people.CLERK;
    expect((await as("CLERK", () => yearDoor(new Request("http://localhost/api/v1/cases/yearly?year=2024")))).status).toBe(404);
  });
});

describe("the certificate desk", () => {
  it("is told only that an order for ragging stands, of the student it is against", async () => {
    const stands = (who: Who) => as("OFFICE", () => raggingOrderStands(ids.college, people[who].membershipId));
    const clean = await person(ids.college, "ZZ Clean Student", "STUDENT");
    const f = await newCase({ kind: "RAGGING", findingCode: "PROVED", parties: [{ part: "COMPLAINANT", who: "PUPIL" }, { part: "WITNESS", who: "ELSE" }] });
    const accused = (await owner.caseParty.create({ data: { schoolId: ids.college, caseId: f.id, part: "COMPLAINED_OF", membershipId: clean.membershipId }, select: { id: true } })).id;
    const ofThem = () => as("OFFICE", () => raggingOrderStands(ids.college, clean.membershipId));
    expect(await ofThem()).toBe(false);
    const o = await order(f.id, accused, "RUSTICATED", "2026-07-20", { state: "PROPOSED" });
    expect(await ofThem()).toBe(false);
    await owner.caseOrder.update({ where: { id: o.id }, data: { state: "APPROVED" } });
    expect(await ofThem()).toBe(true);
    expect([await stands("PUPIL"), await stands("ELSE")]).toEqual([false, false]);
    await owner.caseOrder.update({ where: { id: o.id }, data: { state: "SET_ASIDE" } });
    expect(await ofThem()).toBe(false);
    // Another kind of case is not ragging.
    const d = await newCase({ kind: "DISCIPLINE", findingCode: "PROVED" });
    const party = (await owner.caseParty.create({ data: { schoolId: ids.college, caseId: d.id, part: "COMPLAINED_OF", membershipId: clean.membershipId }, select: { id: true } })).id;
    await order(d.id, party, "EXPULSION", "2026-07-20");
    expect(await ofThem()).toBe(false);
    expect(await openings(f.id)).toEqual([]);
  });

  it("the sentence says nothing of a case, and stands only beside the question", async () => {
    for (const locale of ["en", "hi", "mr"] as const) expect(translatorFor(dictionaryFor(locale))("casePapers.raggingOrder")).not.toMatch(/\{|case|मामल|प्रकरण/);
    const { readFileSync } = await import("node:fs");
    expect(readFileSync("src/app/(app)/admin/certificates/issue/issue-form.tsx", "utf8")).toMatch(/asksRagging && raggingOrder && \(/);
  });
});

describe("an awareness programme on the activity register", () => {
  const add = (more: Record<string, unknown>) => as("IQ", () => addActivity(people.IQ, activitySaveSchema.parse({ kind: "WORKSHOP", title: "ZZ Talk", at: "2026-08-01", participants: 5, participantMembershipIds: [], theme: null, fileId: null, departmentId: null, ...more })));
  it("is kept with its subject, which goes out by its own name and is no skill and no mark", async () => {
    await add({ title: "ZZ Talk on harassment", awareness: "HARASSMENT" });
    const row = (await as("IQ", () => listActivities(people.IQ))).items.find((a) => a.title === "ZZ Talk on harassment");
    expect(row).toMatchObject({ awareness: "HARASSMENT", theme: null, mark: null });
    expect((await as("ICC2", () => caseYear(people.ICC2, 2026, NOW))).kinds[0]!.workshops).toBe(1);
  });
  it("takes no mark beside it, and a skills programme is none", async () => {
    expect(await refusal(add({ awareness: "RAGGING", mark: "INCLUSION" }))).toBe("casePapers.refuseAwareness");
    expect(await refusal(add({ awareness: "RAGGING", kind: "CAPACITY_BUILDING", theme: "LANGUAGE" }))).toBe("casePapers.refuseAwareness");
  });
});

/**
 * The older papers write their line height on the page, which the layout library multiplies once more where a footer is
 * worked out on every page (iqac-pdf.tsx). Theirs are the same words on each page and are not, so they hold: this keeps it so
 * for whoever puts a page number in one.
 */
describe("the older papers, drawn long", () => {
  const N = 450;
  const many = <T,>(make: (i: number) => T) => Array.from({ length: N }, (_, i) => make(i));
  const layout = { paper: "A4", showLogo: false, showAddress: true, showAttendance: true, showGradePoints: true, showCoScholastic: true, showPractice: false, showRemark: true, showSignatures: true, headerNote: "", footerNote: "ZZ foot", signatureLeft: "L", signatureRight: "R", useBrandColour: false, font: "MUKTA" };
  const school = { name: "ZZ College", brandPrimary: null, addressLine: null, city: null, region: null, postalCode: null, contactPhone: null, contactEmail: null, website: null, logoPath: null };
  const draw: Record<string, () => Promise<Uint8Array>> = {
    hall: async () => (await import("@/lib/exam-cell-pdf")).renderHallTicketPdf({ ticket: { schoolId: "s", code: "c", number: "1", session: { name: "S" }, student: { user: { name: "ZZ" }, studentCode: "1" } }, school: { name: "ZZ", affiliatingUniversity: null, timezone: "Asia/Kolkata" }, papers: many((i) => ({ code: `C${i}`, kind: "REGULAR", name: `ZZ paper ${i}`, at: null, room: null, seatNo: null })), prn: "1", programme: "P", photoFileId: null } as never, t as never, "http://x"),
    sheet: async () => (await import("@/lib/exam-cell-pdf")).renderAttendanceSheetPdf({ school: { name: "ZZ", timezone: "Asia/Kolkata" }, room: { name: "H", session: { name: "S" }, schedule: { courseCode: "C", courseName: "N", at: null }, invigilation: [], seats: many((i) => ({ id: String(i), seatNo: i, form: { ticket: null }, student: { user: { name: `ZZ student ${i}` } } })) } } as never, t as never),
    grade: async () => (await import("@/lib/exam-cell-pdf")).renderExamDocumentPdf({ zone: "Asia/Kolkata", row: { id: "1", schoolId: "s", code: "c", serial: "1", issuedAt: new Date(), sealPng: null, signaturePng: null }, data: { kind: "TRANSCRIPT", college: { name: "ZZ", university: null }, student: { name: "ZZ", code: "1", prn: null, programme: "P" }, cgpa: 8, creditsEarned: 1, terms: Array.from({ length: 40 }, (_, k) => ({ sessionName: `S${k}`, sgpa: 8, credits: 20, cls: "FIRST", status: "PASS", courses: Array.from({ length: 12 }, (_, i) => ({ code: `C${i}`, name: `ZZ paper ${i}`, credits: 3, grade: "A", points: 8 })) })) } } as never, t as never, "http://x"),
    slip: async () => (await import("@/lib/payslip-pdf")).renderPayslipPdf({ locale: "en", schoolName: "ZZ", employerName: "ZZ", pfEstablishmentCode: "", esiEmployerCode: "", month: "2026-06", pfUan: null, esiNumber: null, panLast4: null, lockedAt: null, slip: { name: "ZZ", designation: null, daysInMonth: 30, paidDays: 30, lopDays: 0, paymentMode: "BANK", bankLast4: null, grossPaise: 1, deductionsPaise: 1, employerPaise: 0, netPaise: 100, notes: "", lines: many((i) => ({ code: "BASIC", kind: "EARNING", label: `Line ${i}`, fullPaise: 1, paise: 1 })) } } as never),
    resume: async () => (await import("@/lib/placement-pdf")).renderResumePdf({ locale: "en", name: "ZZ", collegeName: "ZZ", record: { programmeName: "P", batchYear: 2026, cgpa: 8, liveBacklogs: 0, attendancePct: 80 }, skills: [], certifications: [], projects: many((i) => ({ title: `Project ${i}`, note: "note" })), internships: [], watermark: "ZZ mark" } as never),
    invoice: async () => (await import("@/lib/gig-invoice-pdf")).renderInvoicePdf({ locale: "en", number: "1", issuedAt: new Date().toISOString(), sacCode: "1", taxableValuePaise: 100, cgstPaise: 9, sgstPaise: 9, igstPaise: 0, totalPaise: 118, seller: { name: "S", address: null, gstin: null, stateCode: "27" }, buyer: { name: "B", address: null, gstin: null, stateCode: "27" }, payout: { netPaise: 1, paymentsCount: 1, reference: null, paidAt: null }, lines: many((i) => ({ paymentId: String(i), title: `Seat ${i}`, date: "2026-06-01", grossPaise: 1, commissionPaise: 1 })) } as never),
    certificate: async () => (await import("@/lib/certificate-pdf")).renderCertificatePdf({ id: "none", issuedAt: new Date().toISOString(), locale: "en", layout: { ...layout, introFont: null, outroFont: null }, school, serial: "1", title: "ZZ", intro: "", outro: "", rows: many((i) => ({ label: `Row ${i}`, value: "v" })), signatures: [], seal: null, code: "ABC", revokedAt: null } as never, "http://x"),
    report: async () => (await import("@/lib/report-card-pdf")).renderReportCardsPdf([{ id: "1", title: "ZZ", className: "9", classSection: null, studentName: "ZZ", school, layout, scale: { bands: [] }, gradingMethod: "exams", subjects: many((i) => ({ subject: `Subject ${i}`, parts: [], points: null, percent: 50, letter: null })), items: [], coScholastic: [], practice: null, remark: "ZZ remark", overallPercent: 50, overallLetter: null, gradePoints: null, attendancePercent: null, attendanceTotal: 0, attendancePresent: 0, fromDateKey: "2026-04-01", toDateKey: "2026-06-01", signatures: [], seal: null, authorName: null, issuedDateKey: null, scope: "TERM" }] as never, t as never),
  };
  const say = t as (key: string, vars?: Record<string, string>) => string;
  const vars = { school: "ZZ", college: "ZZ" };
  const FOOT: Record<string, string> = { hall: say("examCell.pdfTicketFooter"), grade: say("examCell.pdfDocFooter"), slip: say("payroll.pdfFooter", vars), resume: say("placement.pdfFooter", vars), invoice: say("gigs.invFooter"), certificate: "ZZ foot", report: "ZZ foot", sheet: "" };
  it.each(Object.keys(draw))("%s: every page is made and has its footer", async (name) => {
    const pages = await pagesOf(await draw[name]!());
    expect(pages.length).toBeGreaterThan(11);
    // The attendance sheet has no footer; its rows run to the last page.
    if (name === "sheet") expect(pages.at(-1)).toContain(`ZZ student ${N - 1}`);
    expect(pages.flatMap((p, i) => (p.includes(FOOT[name]!.slice(0, 40)) ? [] : [i + 1]))).toEqual([]);
  }, 60_000);
});

/**
 * A certificate's two big lines were set in the height of a small one: a name of two lines ran into itself, and the address
 * into its tail. They have a height of their own now, and a leaving paper, with the office's two answers in it, still
 * goes on one page in each language.
 */
describe("a leaving paper of a college with a long name", () => {
  it.each(["en", "hi", "mr"] as const)("%s: one page, its name's lines clear of each other and of the address", async (locale) => {
    const [{ collegePresetsFor, collegeRows, wordsFor }, { renderCertificatePdf }, { getDocument }] = await Promise.all([import("@/lib/certificate-rules"), import("@/lib/certificate-pdf"), import("pdfjs-dist/legacy/build/pdf.mjs")]);
    const words = wordsFor(locale, "COLLEGE");
    const p = collegePresetsFor(locale, words).find((x) => x.kind === "TC")!;
    const rows = collegeRows(p.rows, { "record.attendance": "ZZ" } as never, { ragging: "NOT_PUNISHED", behaviour: "NOT_SHOWN" }, words);
    expect(rows.length).toBe(p.rows.length + 2);
    const school = { name: "ZZ Shri Chhatrapati Shivaji Maharaj Shikshan Sanstha's College of Arts, Science and Commerce", brandPrimary: null, addressLine: "12 Station Road", city: "Pune", region: "Maharashtra", postalCode: "411001", contactPhone: null, contactEmail: null, website: null, logoPath: null };
    const bytes = await renderCertificatePdf({ id: "none", issuedAt: new Date().toISOString(), locale, layout: p.layout, school, serial: "TC/2026-27/0001", title: p.title, intro: p.intro.replace(/\[\[[^\]]+\]\]/g, "ZZ Value"), outro: p.outro.replace(/\[\[[^\]]+\]\]/g, "ZZ Value"), rows: rows.map((r) => ({ label: r.label, value: r.value.replace(/\[\[[^\]]+\]\]/g, "ZZ Value 12") })), signatures: [], seal: null, code: "ABCD-EFGH", revokedAt: null } as never, "http://localhost:3000/certificates/check");
    const doc = await getDocument({ data: new Uint8Array(bytes), verbosity: 0 }).promise;
    expect(doc.numPages).toBe(1);
    const items = (await (await doc.getPage(1)).getTextContent()).items.flatMap((x) => ("str" in x && x.str.trim() ? [{ str: x.str, y: x.transform[5] as number }] : []));
    const y = (start: string) => items.find((x) => x.str.startsWith(start))!.y;
    // From one baseline to the next: a line of 19 points, then what its tail needs above the small line under it.
    expect(y("ZZ Shri") - y("College of")).toBeGreaterThan(19);
    expect(y("College of") - y("12 Station")).toBeGreaterThan(12);
  });
});
