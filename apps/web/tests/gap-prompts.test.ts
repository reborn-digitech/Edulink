/**
 * The morning's reminders of the case desk (24 December 2026, src/lib/cases/reminders.ts and the job cases:remind).
 *
 *   the days     harassment of 1 July ends its inquiry by 29 September, told on 19 and 29 September; ragging of 1 July on
 *                the 5th and the 7th; a step entered in between silences them;
 *   the people   whoever caseAccess lets in on that very morning, asked under the owner's connection as the job runs;
 *   the words    no kind, no name and no day, in the notice, the log and what is printed; never a text message;
 *   the memory   a second run of the same day sends nothing, and a term is told once.
 *
 * ZZ colleges and a ZZ school of this suite's own, removed at the end by their ids. Every run is narrowed to them.
 */
import { randomUUID } from "node:crypto";
import { inspect } from "node:util";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { CASE_REFERENCE_PATTERN, type CaseStepCode } from "@edulink/contracts";
import { newCase as openNew, writeStep } from "@/lib/cases/state";
import { remindCases } from "@/lib/cases/reminders";
import * as logs from "@/lib/audit";
import { db } from "@/lib/db";
import { translator } from "@/lib/i18n/dictionary";
import { confidentialComplaintRows } from "@/lib/iqac-confidential";
import { JOBS, runJob } from "@/lib/jobs";
import * as notices from "@/lib/notify";
import { forCaseDesk, forSchool } from "@/lib/tenant-context";

type Tx = typeof db;
const STAMP = Date.now();
const at = (day: string, time = "08:10") => new Date(`${day}T${time}:00+05:30`);
const ROLE = { HEAD: "PRINCIPAL", OFFICE: "ADMIN", IQAC: "IQAC", ICC1: "FACULTY", ICC2: "LIBRARIAN", ICC3: "HOD", RAG1: "FACULTY", RAG2: "WARDEN", PUPIL: "STUDENT", TEACHER: "FACULTY" } as const;
type Who = keyof typeof ROLE;
const ALL = Object.keys(ROLE) as Who[];
const ids = { college: "", second: "", school: "" };
const users: string[] = [];
const who: Record<string, { userId: string; membershipId: string }> = {};
const committees: Record<string, string> = {};
const seats: Record<string, string> = {};

const seat = async (kind: "ICC" | "ANTI_RAGGING", name: Who, more: Record<string, unknown> = {}) =>
  (seats[name] = (await db.committeeMember.create({ data: { schoolId: ids.college, committeeId: committees[kind]!, membershipId: who[name]!.membershipId, name: `ZZ ${name}`, seat: "TEACHER", confirmedAt: at("2026-06-01"), confirmedByUserId: who.HEAD!.userId, ...more } })).id);

type CaseInput = { kind?: string; receivedAt?: Date; parties?: { part: string; who: Who }[]; steps?: [CaseStepCode, string][]; schoolId?: string; [field: string]: unknown };
const step = (caseId: string, code: CaseStepCode, day: string, schoolId = ids.college) =>
  forSchool(schoolId, () => forCaseDesk(() => db.$tenantTransaction((tx) => writeStep(tx as Tx, { schoolId, caseId }, { code, at: at(day, "11:00"), byUserId: null }))));
/** A case whose complainant has said whom it is about, unless the test says otherwise; its steps go through the one writer of steps. */
const newCase = async ({ kind = "HARASSMENT", receivedAt = at("2026-07-01", "10:15"), parties = [], steps = [], schoolId = ids.college, ...more }: CaseInput = {}) => {
  const f = await forSchool(schoolId, () =>
    forCaseDesk(() =>
      db.$tenantTransaction((tx) =>
        openNew(tx as Tx, { schoolId, kind, receivedAt, receivedHow: "PAPER", aboutAnsweredAt: receivedAt, parties: { create: parties.map((p) => ({ schoolId, part: p.part, membershipId: who[p.who]!.membershipId })) }, ...more }),
      ),
    ),
  );
  for (const [code, day] of steps) await step(f.id, code, day, schoolId);
  return f;
};

const run = (now: Date, schoolIds: string[] = [ids.college]) => remindCases(now, { schoolIds });
/** Who has heard so far, by name and the link of the notice, and then forgotten, as if each had cleared their notices. */
const heard = async (): Promise<Record<string, string[]>> => {
  const rows = await db.notification.findMany({ where: { userId: { in: users } }, select: { userId: true, url: true } });
  await db.notification.deleteMany({ where: { userId: { in: users } } });
  const out: Record<string, string[]> = {};
  for (const r of rows) (out[r.url ?? ""] ??= []).push(Object.keys(who).find((k) => who[k]!.userId === r.userId)!);
  for (const names of Object.values(out)) names.sort();
  return out;
};
/** The mornings on which anybody was told, of a run each day from one day to another. */
const mornings = async (from: string, days: number) => {
  const out: string[] = [];
  for (let i = 0; i < days; i += 1) {
    const day = new Date(Date.parse(`${from}T00:00:00Z`) + i * 86_400_000).toISOString().slice(0, 10);
    await run(at(day));
    if (Object.keys(await heard()).length > 0) out.push(day);
  }
  return out;
};

beforeAll(async () => {
  for (const [key, kind] of [["college", "COLLEGE"], ["second", "COLLEGE"], ["school", "SCHOOL"]] as const)
    ids[key] = (await db.school.create({ data: { name: `ZZ Gap prompts ${key} ${STAMP}`, slug: `zz-gap-prompts-${key}-${STAMP}`, code: `ZGP${key[1]!.toUpperCase()}${String(STAMP).slice(-6)}`, contactEmail: `zz-gap-prompts-${key}-${STAMP}@test.invalid`, timezone: "Asia/Kolkata", kind, isTestFixture: true } as never, select: { id: true } })).id;
  const person = async (key: string, role: string, schoolId: string) => {
    const userId = (await db.user.create({ data: { name: `ZZ Prompts ${key}`, email: `zz-gap-prompts-${key.toLowerCase()}-${STAMP}@test.invalid`, prefs: "{}", birthdate: at("1990-01-01"), isTestFixture: true }, select: { id: true } })).id;
    users.push(userId);
    who[key] = { userId, membershipId: (await db.membership.create({ data: { userId, schoolId, role, status: "ACTIVE" }, select: { id: true } })).id };
  };
  for (const name of ALL) await person(name, ROLE[name], ids.college);
  await person("HEAD2", "PRINCIPAL", ids.second);
  await person("HEADS", "PRINCIPAL", ids.school);
  for (const kind of ["ICC", "ANTI_RAGGING"] as const) committees[kind] = (await db.committee.create({ data: { schoolId: ids.college, kind, name: `ZZ ${kind}` }, select: { id: true } })).id;
}, 60_000);
beforeEach(async () => {
  const mine = [ids.college, ids.second, ids.school];
  await forCaseDesk(() => db.caseFile.deleteMany({ where: { schoolId: { in: mine } } }));
  await db.auditLog.deleteMany({ where: { schoolId: { in: mine } } });
  await db.notification.deleteMany({ where: { userId: { in: users } } });
  await db.committeeMember.deleteMany({ where: { schoolId: { in: mine } } });
  for (const name of ["ICC1", "ICC2", "ICC3"] as const) await seat("ICC", name);
  for (const name of ["RAG1", "RAG2"] as const) await seat("ANTI_RAGGING", name);
});
afterAll(async () => {
  const schools = Object.values(ids).filter(Boolean);
  await db.notification.deleteMany({ where: { userId: { in: users } } });
  await db.auditLog.deleteMany({ where: { schoolId: { in: schools } } });
  await db.school.deleteMany({ where: { id: { in: schools } } });
  await db.user.deleteMany({ where: { id: { in: users } } });
});

describe("the days", () => {
  it("an inquiry due on 29 September is told on 19 and 29 September, to the committee's members and not yet to the head", async () => {
    const f = await newCase({ steps: [["COPY_SENT", "2026-07-02"]] });
    for (const day of ["2026-09-18", "2026-09-20", "2026-09-28", "2026-09-30"]) {
      await run(at(day));
      expect(await heard(), day).toEqual({});
    }
    for (const day of ["2026-09-19", "2026-09-29"]) {
      expect(await run(at(day))).toMatchObject({ cases: 1, people: 3, failed: 0 });
      expect(await heard(), day).toEqual({ [`/cases/${f.id}`]: ["ICC1", "ICC2", "ICC3"] });
    }
  });

  it("an inquiry that ended on 18 September is told on neither day, and asks for its report on the 28th", async () => {
    await newCase({ steps: [["COPY_SENT", "2026-07-02"], ["INQUIRY_ENDED", "2026-09-18"]] });
    expect(await mornings("2026-09-18", 14)).toEqual(["2026-09-28"]);
  });

  it("the same morning closes a case whose day has come, and tells nobody of it", async () => {
    const f = await newCase({ findingCode: "NOT_PROVED", steps: [["COPY_SENT", "2026-07-02"], ["INQUIRY_ENDED", "2026-08-01"], ["REPORT", "2026-08-05"], ["REPORT_SENT", "2026-08-05"]] });
    const closedAt = async () => (await forSchool(ids.college!, () => forCaseDesk(() => db.caseFile.findUniqueOrThrow({ where: { id: f.id } })))).closedAt;
    // Thirty days to appeal from the date of the report: to 4 September.
    await run(at("2026-09-04"));
    expect(await closedAt()).toBeNull();
    await heard();
    expect(await run(at("2026-09-05"))).toMatchObject({ cases: 0, failed: 0 });
    expect(await closedAt()).toEqual(new Date("2026-09-04T18:30:00Z"));
    expect(await heard()).toEqual({});
  });

  it("ragging of 1 July is told on the 5th and the 7th, to its committee and the head", async () => {
    const f = await newCase({ kind: "RAGGING", steps: [["POLICE_REPORT", "2026-07-01"]] });
    await run(at("2026-07-05"));
    expect(await heard()).toEqual({ [`/cases/${f.id}`]: ["HEAD", "RAG1", "RAG2"] });
    expect(await mornings("2026-07-01", 12)).toEqual(["2026-07-07"]);
  });

  it("a missing police report is told on the morning its 24 hours end and on the next", async () => {
    await newCase({ kind: "RAGGING" });
    expect(await mornings("2026-07-01", 10)).toEqual(["2026-07-02", "2026-07-03", "2026-07-05", "2026-07-07"]);
  });

  it("the copy, the college's action, the appeal and the answer to a show-cause notice are each told on their day", async () => {
    await newCase({ kind: "HARASSMENT" });
    expect(await mornings("2026-07-01", 12)).toEqual(["2026-07-08"]);
    await forCaseDesk(() => db.caseFile.deleteMany({ where: { schoolId: ids.college } }));
    const f = await newCase({ steps: [["COPY_SENT", "2026-07-02"], ["INQUIRY_ENDED", "2026-09-18"], ["REPORT", "2026-09-22"], ["REPORT_SENT", "2026-09-24"], ["SHOW_CAUSE", "2026-10-10"]] });
    await run(at("2026-10-20"));
    // From the report on the head reads it too.
    expect(await heard()).toEqual({ [`/cases/${f.id}`]: ["HEAD", "ICC1", "ICC2", "ICC3"] });
    // The appeal 30 days from the report of the 22nd, the college 30 from the day it had it; 21 December is an employee's own right under the Act.
    expect(await mornings("2026-10-11", 75)).toEqual(["2026-10-22", "2026-10-24"]);
  });

  it("once the case is decided neither the inquiry nor the college's action is asked for, while the last day for an appeal still is", async () => {
    const steps: [CaseStepCode, string][] = [["COPY_SENT", "2026-07-02"], ["INQUIRY_ENDED", "2026-09-18"], ["REPORT", "2026-09-22"], ["REPORT_SENT", "2026-09-24"]];
    await newCase({ steps, findingCode: "NOT_PROVED" });
    expect(await mornings("2026-10-21", 5)).toEqual(["2026-10-22"]);
    await forCaseDesk(() => db.caseFile.deleteMany({ where: { schoolId: ids.college } }));
    const f = await newCase({ steps, findingCode: "PROVED" });
    const order = await forCaseDesk(() => db.caseOrder.create({ data: { schoolId: ids.college, caseId: f.id, actionCode: "CAMPUS_BARRED", state: "PROPOSED" }, select: { id: true } }));
    await run(at("2026-10-24"));
    expect(Object.keys(await heard())).toHaveLength(1);
    await db.auditLog.deleteMany({ where: { schoolId: ids.college } });
    await forCaseDesk(() => db.caseOrder.update({ where: { id: order.id }, data: { state: "APPROVED", decidedAt: at("2026-10-20") } }));
    await run(at("2026-10-24"));
    expect(await heard()).toEqual({});
    // Nothing in a ragging complaint at first sight: no inquiry is held.
    await newCase({ kind: "RAGGING", steps: [["NO_CRIME_SHOWN", "2026-07-01"]], findingCode: "NO_SUBSTANCE" });
    expect(await mornings("2026-07-01", 8)).toEqual([]);
  });

  it("a step dated later than this morning has not happened yet", async () => {
    await newCase({ steps: [["COPY_SENT", "2026-07-02"], ["INQUIRY_ENDED", "2026-09-20"]] });
    expect(await mornings("2026-09-18", 4)).toEqual(["2026-09-19"]);
  });

  it("a struck step counts for nothing, a closed or settled case is silent, and a step entered at night speaks the next morning", async () => {
    const f = await newCase({ kind: "RAGGING", steps: [["POLICE_REPORT", "2026-07-01"], ["INQUIRY_ENDED", "2026-07-04"]] });
    await run(at("2026-07-05"));
    expect(await heard()).toEqual({});
    await forCaseDesk(() => db.caseStep.updateMany({ where: { caseId: f.id, code: "INQUIRY_ENDED" }, data: { struckAt: at("2026-07-06") } }));
    await run(at("2026-07-07"));
    expect(Object.keys(await heard())).toHaveLength(1);
    await newCase({ closedAt: at("2026-07-03") });
    await newCase({ steps: [["CONCILIATION_SETTLED", "2026-07-03"]] });
    await run(at("2026-07-08"));
    expect(await heard()).toEqual({});
  });
});

describe("the people", () => {
  const DUE = at("2026-09-19");
  const sent = { steps: [["COPY_SENT", "2026-07-02"]] as [CaseStepCode, string][] };

  it("who left yesterday, whose term ended yesterday and who was named today hears nothing", async () => {
    await db.committeeMember.update({ where: { id: seats.ICC1! }, data: { leftAt: at("2026-09-18", "15:00") } });
    await db.committeeMember.update({ where: { id: seats.ICC2! }, data: { termEndsOn: "2026-09-18" } });
    const f = await newCase(sent);
    await run(DUE);
    expect(await heard()).toEqual({ [`/cases/${f.id}`]: ["ICC3"] });
    await db.committeeMember.updateMany({ where: { id: { in: [seats.ICC1!, seats.ICC2!] } }, data: { leftAt: null, termEndsOn: null } });
    await forCaseDesk(() => db.caseParty.create({ data: { schoolId: ids.college, caseId: f.id, part: "WITNESS", membershipId: who.ICC3!.membershipId } }));
    await run(at("2026-09-29"));
    expect(await heard()).toEqual({ [`/cases/${f.id}`]: ["ICC1", "ICC2"] });
  });

  it("an unconfirmed member, a member who left the college and the other committee hear nothing", async () => {
    await db.committeeMember.update({ where: { id: seats.ICC1! }, data: { confirmedAt: null } });
    await db.membership.update({ where: { id: who.ICC2!.membershipId }, data: { leftAt: at("2026-09-01") } });
    const f = await newCase(sent);
    await run(DUE);
    await db.membership.update({ where: { id: who.ICC2!.membershipId }, data: { leftAt: null } });
    expect(await heard()).toEqual({ [`/cases/${f.id}`]: ["ICC3"] });
  });

  it("a head who is named is not told of ragging, though the job itself could read everything", async () => {
    const f = await newCase({ kind: "RAGGING", parties: [{ part: "COMPLAINED_OF", who: "HEAD" }] });
    await run(at("2026-07-05"));
    expect(await heard()).toEqual({ [`/cases/${f.id}`]: ["RAG1", "RAG2"] });
  });

  it("before the student has said whom it is about the head and the office are told; with no member free the head alone, or the office where the head is named", async () => {
    const asked = await newCase({ ...sent, aboutAnsweredAt: null });
    const f = await newCase({ ...sent, parties: [...(["ICC1", "ICC2", "ICC3"] as const).map((w) => ({ part: "STEPPED_ASIDE", who: w })), { part: "COMPLAINED_OF", who: "HEAD" }] });
    const g = await newCase({ ...sent, parties: (["ICC1", "ICC2", "ICC3"] as const).map((w) => ({ part: "STEPPED_ASIDE", who: w })) });
    await run(DUE);
    expect(await heard()).toEqual({ [`/cases/${asked.id}`]: ["HEAD", "OFFICE"], [`/cases/${f.id}`]: ["OFFICE"], [`/cases/${g.id}`]: ["HEAD"] });
  });

  it("a head who sits on the committee hears once", async () => {
    await seat("ANTI_RAGGING", "HEAD");
    const f = await newCase({ kind: "RAGGING", steps: [["POLICE_REPORT", "2026-07-01"]] });
    await run(at("2026-07-05"));
    expect(await heard()).toEqual({ [`/cases/${f.id}`]: ["HEAD", "RAG1", "RAG2"] });
  });
});

describe("the words and the memory", () => {
  it("name no kind, person or day, in the notice, its row, the log and what is printed, and no text message is asked for", async () => {
    const asked = vi.spyOn(notices, "notify");
    const printed = [vi.spyOn(console, "log"), vi.spyOn(console, "warn"), vi.spyOn(console, "error")];
    const f = await newCase({ kind: "RAGGING" });
    await db.auditLog.deleteMany({ where: { schoolId: ids.college } });
    await seat("ICC", "TEACHER", { termEndsOn: "2026-07-20" });
    await run(at("2026-07-02"));
    const rows = await db.notification.findMany({ where: { userId: { in: users } } });
    expect(new Set(rows.map((r) => r.url))).toEqual(new Set([`/cases/${f.id}`, "/admin/committees"]));
    expect(f.reference).toMatch(CASE_REFERENCE_PATTERN);
    expect(new Set(rows.map((r) => [r.kind, r.meta, r.titleVars, r.bodyVars].join()))).toEqual(new Set(["SYSTEM,{},{},{}"]));
    const log = await db.auditLog.findMany({ where: { schoolId: ids.college } });
    expect(log.map((r) => [r.action, r.targetType, r.actorUserId, r.ip, r.meta]).sort()).toEqual([["case.remind", "CaseFile", null, null, "{}"], ["committee.termRemind", "CommitteeMember", null, null, "{}"]]);
    // The Safety Centre leaves the case's row out.
    expect((await confidentialComplaintRows(ids.college, log, "ADMIN")).size).toBe(1);
    const said = inspect([rows.map(({ titleKey, bodyKey, title, body, url, kind }) => ({ titleKey, bodyKey, title, body, url, kind })), log, printed.map((p) => p.mock.calls)], { depth: 9, maxStringLength: null });
    // The clock's own name would tell the kind as well: a police report is asked for ragging alone.
    expect(said).not.toMatch(/ragging|harass|police|inquiry|copy_|appeal|ZZ Prompts|2026-07-\d\d(?!T)/i);
    expect(asked.mock.calls.length).toBe(5);
    expect(asked.mock.calls.every(([input]) => input.text === undefined && !input.urgent)).toBe(true);
    for (const locale of ["en", "hi", "mr"] as const) for (const key of ["iqac.notifyCaseTitle", "iqac.notifyCaseBody", "iqac.notifyTermTitle", "iqac.notifyTermBody"] as const) expect(translator(locale)(key)).not.toMatch(/ragging|harass|रैगिंग|रॅगिंग|उत्पीड़न|छळ|\{/i);
    asked.mockRestore();
    for (const p of printed) p.mockRestore();
  });

  it("a second run of the same day sends nothing, also to somebody who cleared their notices, and of two runs at once one speaks", async () => {
    const f = await newCase({ kind: "RAGGING", steps: [["POLICE_REPORT", "2026-07-01"]] });
    // The write of what is remembered is held back a little, so that the runs truly meet there: without the lock each of them speaks.
    const real = logs.audit;
    const slow = vi.spyOn(logs, "audit").mockImplementation(async (entry, tx) => {
      await new Promise((r) => setTimeout(r, 300));
      return real(entry, tx);
    });
    const both = await Promise.all([run(at("2026-07-05")), run(at("2026-07-05", "08:11"))]);
    slow.mockRestore();
    expect(both.map((r) => r.people).sort()).toEqual([0, 3]);
    expect(await heard()).toEqual({ [`/cases/${f.id}`]: ["HEAD", "RAG1", "RAG2"] });
    expect(await run(at("2026-07-05", "18:00"))).toMatchObject({ cases: 0, people: 0 });
    expect(await heard()).toEqual({});
  });

  it("two days that fall on one morning are one notice, and two cases are two", async () => {
    const steps: [CaseStepCode, string][] = [["COPY_SENT", "2026-07-02"], ["INQUIRY_ENDED", "2026-09-18"], ["REPORT", "2026-09-22"], ["REPORT_SENT", "2026-09-22"]];
    const [a, b] = [await newCase({ steps }), await newCase({ steps })];
    await run(at("2026-10-22"));
    const all = ["HEAD", "ICC1", "ICC2", "ICC3"];
    expect(await heard()).toEqual({ [`/cases/${a.id}`]: all, [`/cases/${b.id}`]: all });
  });

  it("every notice is sent before the run answers, and one that fails keeps nobody else from theirs", async () => {
    const f = await newCase({ kind: "RAGGING", steps: [["POLICE_REPORT", "2026-07-01"]] });
    const real = notices.notify;
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    let running = 0;
    const slow = vi.spyOn(notices, "notify").mockImplementation(async (input) => {
      running += 1;
      await new Promise((r) => setTimeout(r, 30));
      running -= 1;
      if (input.userId === who.RAG1!.userId) throw new Error(`ZZ Prompts RAG1 ragging ${randomUUID()}`);
      return real(input);
    });
    const outcome = await run(at("2026-07-05"));
    expect(running).toBe(0);
    expect(outcome).toMatchObject({ people: 2, failed: 1 });
    expect(inspect(quiet.mock.calls)).not.toMatch(/ragging|ZZ Prompts/);
    slow.mockRestore();
    quiet.mockRestore();
    expect(await heard()).toEqual({ [`/cases/${f.id}`]: ["HEAD", "RAG2"] });
  });
});

describe("a term that ends in 30 days", () => {
  it("is told to the office and the principal, once, and again only when its last day is moved", async () => {
    await db.committeeMember.update({ where: { id: seats.ICC1! }, data: { termEndsOn: "2026-10-31" } });
    expect(await mornings("2026-09-29", 2)).toEqual([]);
    // Half past midnight of 1 October at the college is still 30 September by the server's clock.
    expect(await run(at("2026-10-01", "00:30"))).toMatchObject({ terms: 1, people: 2 });
    await heard();
    expect(await mornings("2026-10-01", 3)).toEqual([]);
    await db.committeeMember.update({ where: { id: seats.ICC1! }, data: { termEndsOn: "2026-11-02" } });
    await run(at("2026-10-05"));
    expect(await heard()).toEqual({ "/admin/committees": ["HEAD", "OFFICE"] });
  });

  it("of several members is one notice, an outside member's counts, and one who has left or whose committee works no cases does not", async () => {
    for (const name of ["ICC1", "RAG1"]) await db.committeeMember.update({ where: { id: seats[name]! }, data: { termEndsOn: "2026-10-10" } });
    expect(await run(at("2026-10-01"))).toMatchObject({ terms: 1, people: 2 });
    await heard();
    await db.committeeMember.create({ data: { schoolId: ids.college, committeeId: committees.ICC!, name: "ZZ Outside", seat: "OUTSIDE", termEndsOn: "2026-10-12" } });
    expect(await run(at("2026-10-01"))).toMatchObject({ terms: 1, people: 2 });
    await heard();
    await db.committeeMember.update({ where: { id: seats.ICC2! }, data: { termEndsOn: "2026-10-10", leftAt: at("2026-09-01") } });
    const other = await db.committee.create({ data: { schoolId: ids.college, kind: "GRIEVANCE", name: "ZZ other" }, select: { id: true } });
    await db.committeeMember.create({ data: { schoolId: ids.college, committeeId: other.id, name: "ZZ Other", seat: "MEMBER", termEndsOn: "2026-10-12" } });
    expect(await run(at("2026-10-01"))).toMatchObject({ terms: 0, people: 0 });
  });
});

describe("the job", () => {
  it("runs each morning, only for the colleges it is narrowed to, by each one's own day", async () => {
    expect(JOBS["cases:remind"]).toMatchObject({ schedule: "10 8 * * *", describeKey: "root.jobDescCasesRemind", narrows: ["schoolIds"] });
    const ragging = { kind: "RAGGING", steps: [["POLICE_REPORT", "2026-07-01"]] as [CaseStepCode, string][] };
    const [here, there] = [await newCase(ragging), await newCase({ ...ragging, schoolId: ids.second })];
    await newCase({ ...ragging, schoolId: ids.school });
    expect(await runJob("cases:remind", at("2026-07-05"), { schoolIds: [ids.second, ids.school] })).toMatchObject({ status: "done", summary: { colleges: 1, cases: 1, people: 1, failed: 0 } });
    expect(await heard()).toEqual({ [`/cases/${there.id}`]: ["HEAD2"] });
    // 01.00 of the 5th in Mumbai is still the 4th in London and by the server's clock.
    await db.school.update({ where: { id: ids.college }, data: { timezone: "Europe/London" } });
    await run(at("2026-07-05", "01:00"));
    expect(await heard()).toEqual({});
    await db.school.update({ where: { id: ids.college }, data: { timezone: "Asia/Kolkata" } });
    await run(at("2026-07-05", "01:00"));
    expect(Object.keys(await heard())).toEqual([`/cases/${here.id}`]);
    await expect(runJob("cases:remind", at("2026-07-05"))).rejects.toThrow(/only on named tenants/);
  });
});
