/**
 * The committees and the grievance desk (22 December 2026).
 *
 *   WELFARE-03  a committee and its meetings can be changed and removed, so last year's members do not stay on record;
 *   WELFARE-02  a ragging inquiry ends within 7 days, and its appeal is not the Ombudsperson's;
 *   WELFARE-01  a harassment inquiry has 90 days, its appeal goes to the executive authority once it is decided;
 *   EXTRA-K14   a grievance's day and month are the college's own, and the month is counted from every grievance.
 *
 * Two scratch ZZ colleges of this suite's own, removed at the end by their ids. The clock is set per case.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { PrismaClient } from "@prisma/client";
import { randomUUID } from "node:crypto";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { ActiveContext } from "@/lib/session";
import * as iqac from "@/lib/iqac";
import { antiRaggingRegister } from "@/lib/anti-ragging";
import { buildFiling, disclosureDocument } from "@/lib/iqac-filings";
import { authorizeFileRead } from "@/lib/files";
import { healthOf } from "@/lib/operator-college";
import { gatherFacts } from "@/lib/iqac-facts";
import { createSession } from "@/lib/session";
import { __resetCookies, __setHeaders } from "../tests/stubs/next-headers";
import { POST as changeDoor } from "@/app/api/v1/iqac/committees/[committeeId]/route";
import { POST as removeDoor } from "@/app/api/v1/iqac/committees/[committeeId]/remove/route";
import { POST as changeMeetingDoor } from "@/app/api/v1/iqac/committees/[committeeId]/meetings/[meetingId]/route";
import { POST as removeMeetingDoor } from "@/app/api/v1/iqac/committees/[committeeId]/meetings/[meetingId]/remove/route";
import { FORM_IDLE } from "@/lib/form-state";
import { ToastProvider } from "@/components/ui/toast";
import { I18nProvider } from "@/lib/i18n/provider";
import { dictionaryAsset } from "@/lib/i18n/asset";
import { changeCommitteeAction, changeMeetingAction } from "@/app/(app)/iqac/actions";
import CommitteesPage from "@/app/(app)/admin/committees/page";
import GrievancesPage from "@/app/(app)/iqac/grievances/page";
import VoicePage from "@/app/(app)/student/voice/page";

vi.mock("next/cache", () => ({ revalidatePath: () => undefined, revalidateTag: () => undefined }));
vi.mock("next/navigation", async (importOriginal) => ({ ...(await importOriginal<typeof import("next/navigation")>()), useRouter: () => ({ refresh() {} }), usePathname: () => "/" }));

// The pages are compiled here with the classic JSX call, which reads React from the global scope.
(globalThis as { React?: typeof React }).React = React;

const db = new PrismaClient();
const STAMP = Date.now();
const TZ = "Asia/Kolkata";
const MAIL = (who: string) => `zz-gap-committees-${who}-${STAMP}@test.invalid`;
type Who = "IQAC" | "ADMIN" | "PRINCIPAL" | "STUDENT";
const people = {} as Record<Who, { user: string; membership: string }>;
const users: string[] = [];
const schools: string[] = [];
const ids = { college: "", crowded: "", crowdedStudent: "" };

const ctx = (role: Who): ActiveContext => ({
  sessionId: "test",
  membershipId: people[role].membership,
  schoolId: ids.college,
  role: role as ActiveContext["role"],
  user: { id: people[role].user, name: "Test", preferredName: null, email: null, avatarKey: null, isMinor: false, isSuperuser: false, isAppAdmin: false, prefs: { theme: "system", contrast: "normal", font: "default", motion: "full", locale: "en", channels: { push: false, email: false }, quietHours: null } },
});
/** The clock at a time of the college's own day. */
const at = (day: string, time = "10:00") => vi.useRealTimers().useFakeTimers({ toFake: ["Date"], now: new Date(`${day}T${time}:00+05:30`) });
const members = (year: number, from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => ({ name: `ZZ Member ${year} no ${from + i}`, role: "Member", membershipId: null }));
const file = async (kind: "RAGGING" | "HARASSMENT" | "FEES", text: string) => {
  const v = await iqac.fileGrievance(ctx("STUDENT"), { kind, text, fileId: null, anonymousToStaff: false });
  return v.grievances.find((g) => g.text === text)!;
};
const signIn = async (role: Who) => {
  __resetCookies();
  __setHeaders({});
  await createSession(people[role].user, { schoolId: ids.college, role: role as never });
};
const html = (page: React.ReactElement) =>
  renderToStaticMarkup(React.createElement(I18nProvider, { locale: "en", href: dictionaryAsset("en").href } as Parameters<typeof I18nProvider>[0], React.createElement(ToastProvider, null, page))).replaceAll("&#x27;", "'");
const deskItem = async (id: string, month?: string) => (await iqac.grievanceDesk(ctx("ADMIN"), month)).items.find((g) => g.id === id)!;

beforeAll(async () => {
  for (const [key, streams] of [["college", "ENGINEERING"], ["crowded", "ENGINEERING"]] as const) {
    ids[key] = (await db.school.create({ data: { name: `ZZ Gap committees ${key} ${STAMP}`, slug: `zz-gap-committees-${key}-${STAMP}`, code: `ZGC${key[1]!.toUpperCase()}${String(STAMP).slice(-6)}`, contactEmail: MAIL(key), timezone: TZ, kind: "COLLEGE", isTestFixture: true, streamsJson: JSON.stringify([streams]) } as never, select: { id: true } })).id;
    schools.push(ids[key]);
    await db.schoolModule.createMany({ data: ["ACADEMICS", "IQAC"].map((module) => ({ schoolId: ids[key], module })) });
  }
  for (const role of ["IQAC", "ADMIN", "PRINCIPAL", "STUDENT"] as const) {
    const user = (await db.user.create({ data: { name: `ZZ Gap committees ${role}`, email: MAIL(role.toLowerCase()), prefs: "{}" }, select: { id: true } })).id;
    users.push(user);
    people[role] = { user, membership: (await db.membership.create({ data: { userId: user, schoolId: ids.college, role, status: "ACTIVE" }, select: { id: true } })).id };
  }
  ids.crowdedStudent = (await db.membership.create({ data: { userId: people.STUDENT.user, schoolId: ids.crowded, role: "STUDENT", status: "ACTIVE" }, select: { id: true } })).id;
}, 60_000);

afterEach(() => vi.useRealTimers());

afterAll(async () => {
  vi.useRealTimers();
  __resetCookies();
  await db.session.deleteMany({ where: { userId: { in: users } } });
  await db.notification.deleteMany({ where: { userId: { in: users } } });
  for (const id of schools) await db.school.delete({ where: { id } });
  await db.user.deleteMany({ where: { id: { in: users } } });
  await db.$disconnect();
});

describe("WELFARE-03: a committee changes its members and stays one committee", () => {
  const first = { kind: "ANTI_RAGGING" as const, name: "ZZ Anti-Ragging Committee", members: members(2025, 1, 8) };
  const next = [...members(2025, 1, 2), ...members(2026, 3, 8)];

  /** The anti-ragging committee works cases, so since 24 December 2026 its members leave and join one at a time. */
  const allLeft = async (id: string) => {
    for (const m of (await iqac.listCommittees(ctx("ADMIN"))).items.find((x) => x.id === id)!.members) if (!next.some((n) => n.name === m.name)) await iqac.memberLeft(ctx("ADMIN"), id, m.memberId!);
  };

  it("the 8 names of 2026 replace the 8 of 2025, in the register and in the disclosure, which lists one committee", async () => {
    await iqac.saveCommittee(ctx("ADMIN"), first);
    const c = (await iqac.listCommittees(ctx("ADMIN"))).items.find((x) => x.kind === "ANTI_RAGGING")!;
    await expect(iqac.changeCommittee(ctx("ADMIN"), c.id, { name: c.name, members: next })).rejects.toMatchObject({ key: "iqac.refuseMembersOneByOne" });
    await allLeft(c.id);
    for (const m of next.slice(2)) await iqac.pickMember(ctx("ADMIN"), c.id, { ...m, seat: "MEMBER", joinedOn: null, termEndsOn: null });
    const names = next.map((m) => `${m.name} (Member)`);
    expect((await antiRaggingRegister(ctx("ADMIN"))).committee!.members).toEqual(names);
    const d = await disclosureDocument(ids.college, 2026);
    expect(d.figures.committees).toBe(1);
    expect(JSON.stringify(d.document)).toContain("ZZ Member 2026 no 8");
    expect(JSON.stringify(d.document)).not.toContain("ZZ Member 2025 no 8");
  });

  it("the register shows the squad the committee last saved where a college holds two", async () => {
    await db.committee.deleteMany({ where: { schoolId: ids.college } });
    await iqac.saveCommittee(ctx("ADMIN"), first);
    await iqac.saveCommittee(ctx("ADMIN"), { ...first, name: "ZZ Anti-Ragging Committee 2026", members: next });
    expect((await antiRaggingRegister(ctx("ADMIN"))).committee!.members).toContain("ZZ Member 2026 no 8 (Member)");
    // The one of 2025, with no meeting on record and its members marked as left, is taken away: the disclosure then lists one.
    const old = (await iqac.listCommittees(ctx("ADMIN"))).items.find((x) => x.name === first.name)!;
    for (const m of old.members) await iqac.memberLeft(ctx("ADMIN"), old.id, m.memberId!);
    await iqac.removeCommittee(ctx("ADMIN"), old.id);
    expect((await disclosureDocument(ids.college, 2026)).figures.committees).toBe(1);
  });

  it("a committee with a meeting on record is not removed, and the student council is neither changed nor removed here", async () => {
    const c = (await iqac.listCommittees(ctx("ADMIN"))).items.find((x) => x.kind === "ANTI_RAGGING")!;
    await iqac.addMeeting(ctx("ADMIN"), c.id, { at: "2026-07-10", minutesFileId: null, actionTaken: "ZZ met" });
    await expect(iqac.removeCommittee(ctx("ADMIN"), c.id)).rejects.toMatchObject({ key: "iqac.refuseCommitteeOnRecord", status: 409 });
    const council = (await db.committee.create({ data: { schoolId: ids.college, kind: "STUDENT_COUNCIL", name: "ZZ Council", membersJson: "[]" }, select: { id: true } })).id;
    await expect(iqac.changeCommittee(ctx("ADMIN"), council, { name: "ZZ Council", members: members(2026, 1, 1) })).rejects.toMatchObject({ key: "councilNotices.refuseKeptOnCouncilPage" });
    await expect(iqac.removeCommittee(ctx("ADMIN"), council)).rejects.toMatchObject({ key: "councilNotices.refuseKeptOnCouncilPage" });
    await expect(iqac.changeCommittee(ctx("IQAC"), c.id, { name: c.name, members: next })).rejects.toBeInstanceOf(Error);
    await expect(iqac.removeCommittee(ctx("PRINCIPAL"), c.id)).rejects.toBeInstanceOf(Error);
  });

  it("a member's account link survives a change that keeps the name", async () => {
    await iqac.saveCommittee(ctx("ADMIN"), { kind: "GRIEVANCE", name: "ZZ Grievance Committee", members: [{ name: "ZZ Linked", role: "Chair", membershipId: people.PRINCIPAL.membership }] });
    const c = (await iqac.listCommittees(ctx("ADMIN"))).items.find((x) => x.kind === "GRIEVANCE")!;
    const after = await iqac.changeCommittee(ctx("ADMIN"), c.id, { name: c.name, members: [{ name: "ZZ Linked", role: "Chair person", membershipId: null }, { name: "ZZ New", role: "", membershipId: null }] });
    expect(after.items.find((x) => x.id === c.id)!.members).toMatchObject([{ name: "ZZ Linked", role: "Chair person", membershipId: people.PRINCIPAL.membership }, { name: "ZZ New", role: "", membershipId: null }]);
  });

  it("a quality-cell meeting gets its minutes afterwards, and one entered twice is counted once when the second is removed", async () => {
    await iqac.saveCommittee(ctx("ADMIN"), { kind: "IQAC", name: "ZZ Quality Cell", members: members(2026, 1, 3) });
    const cell = (await iqac.listCommittees(ctx("ADMIN"))).items.find((x) => x.kind === "IQAC")!;
    const count = async () => (await buildFiling(ids.college, "AQAR", 2026, null)).figures.iqacMeetings;
    await iqac.addMeeting(ctx("IQAC"), cell.id, { at: "2026-08-05", minutesFileId: null, actionTaken: "" });
    await iqac.addMeeting(ctx("IQAC"), cell.id, { at: "2026-08-05", minutesFileId: null, actionTaken: "ZZ entered again" });
    const meetings = async () => (await iqac.listCommittees(ctx("ADMIN"))).items.find((x) => x.id === cell.id)!.meetings;
    const [a, b] = await meetings();
    await iqac.removeMeeting(ctx("IQAC"), cell.id, b!.id);
    const fileId = `${randomUUID()}.pdf`;
    await db.uploadTicket.create({ data: { userId: people.IQAC.user, fileId, mime: "application/pdf", size: 1000 } });
    await iqac.changeMeeting(ctx("IQAC"), cell.id, a!.id, { at: "2026-08-05", minutesFileId: fileId, actionTaken: "ZZ plan adopted" });
    expect(await meetings()).toMatchObject([{ id: a!.id, at: "2026-08-05", minutesFileId: fileId, actionTaken: "ZZ plan adopted" }]);
    // Left out, the minutes stay.
    await iqac.changeMeeting(ctx("IQAC"), cell.id, a!.id, { at: "2026-08-06", actionTaken: "ZZ plan adopted" });
    expect((await meetings())[0]).toMatchObject({ at: "2026-08-06", minutesFileId: fileId });
    expect(await count()).toBe(1);
    // The IQAC keeps its own cell's meetings only.
    const ragging = (await iqac.listCommittees(ctx("ADMIN"))).items.find((x) => x.kind === "ANTI_RAGGING")!;
    await expect(iqac.changeMeeting(ctx("IQAC"), ragging.id, ragging.meetings[0]!.id, { at: "2026-08-06", actionTaken: "" })).rejects.toMatchObject({ key: "iqac.refuseOnlyIqacMinutes" });
    await expect(iqac.removeMeeting(ctx("IQAC"), ragging.id, ragging.meetings[0]!.id)).rejects.toMatchObject({ key: "iqac.refuseOnlyIqacMinutes" });
  });

  it("the anti-ragging committee's minutes stay closed to the IQAC after they are replaced or their meeting is removed", async () => {
    const c = (await iqac.listCommittees(ctx("ADMIN"))).items.find((x) => x.kind === "ANTI_RAGGING")!;
    const meeting = c.meetings[0]!.id;
    const [one, two] = [`${randomUUID()}.pdf`, `${randomUUID()}.pdf`];
    for (const fileId of [one, two]) {
      await db.uploadTicket.create({ data: { userId: people.ADMIN.user, fileId, mime: "application/pdf", size: 1000 } });
      await iqac.changeMeeting(ctx("ADMIN"), c.id, meeting, { at: "2026-07-10", minutesFileId: fileId, actionTaken: "ZZ secret" });
    }
    const listed = async () => (await iqac.listEvidence(ctx("IQAC"))).items.map((i) => i.fileId);
    expect(await listed()).not.toContain(one);
    expect((await authorizeFileRead(one, ctx("IQAC"))).allowed).toBe(false);
    await iqac.removeMeeting(ctx("ADMIN"), c.id, meeting);
    expect(await listed()).not.toContain(two);
    expect((await iqac.listCommittees(ctx("ADMIN"))).items.find((x) => x.id === c.id)!.meetings).toEqual([]);
  });
});

describe("WELFARE-03: two people at one meeting", () => {
  it("of two sets of minutes sent at once the one not kept stays closed to the IQAC, and a date put right meanwhile does not take the new minutes back", async () => {
    const c = (await iqac.listCommittees(ctx("ADMIN"))).items.find((x) => x.kind === "ANTI_RAGGING")!;
    for (let round = 0; round < 3; round++) {
      await iqac.addMeeting(ctx("ADMIN"), c.id, { at: "2026-07-10", minutesFileId: null, actionTaken: "" });
      const meeting = async () => (await iqac.listCommittees(ctx("ADMIN"))).items.find((x) => x.id === c.id)!.meetings[0]!;
      const { id } = await meeting();
      const both = [`${randomUUID()}.pdf`, `${randomUUID()}.pdf`];
      await db.uploadTicket.createMany({ data: both.map((fileId) => ({ userId: people.ADMIN.user, fileId, mime: "application/pdf", size: 1000 })) });
      await Promise.all([...both.map((minutesFileId) => iqac.changeMeeting(ctx("ADMIN"), c.id, id, { at: "2026-07-10", minutesFileId, actionTaken: "" })), iqac.changeMeeting(ctx("ADMIN"), c.id, id, { at: "2026-07-11", actionTaken: "" })]);
      const kept = (await meeting()).minutesFileId;
      expect(both).toContain(kept);
      const listed = (await iqac.listEvidence(ctx("IQAC"))).items.map((i) => i.fileId);
      for (const f of both) expect(listed).not.toContain(f);
      // Pressed twice, the meeting goes once and the second press is told there is none.
      const gone = await Promise.allSettled([iqac.removeMeeting(ctx("ADMIN"), c.id, id), iqac.removeMeeting(ctx("ADMIN"), c.id, id)]);
      const refused = gone.flatMap((g) => (g.status === "rejected" ? [g.reason] : []));
      expect(refused).toHaveLength(1);
      expect(refused[0]).toMatchObject({ key: "iqac.refuseNoItem" });
    }
  });
});

describe("WELFARE-03: the doors", () => {
  const post = (body: unknown) => new Request("http://localhost/x", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const p = <T extends Record<string, string>>(v: T) => ({ params: Promise.resolve(v) });

  it("change and remove a committee and a meeting for the office, and refuse the IQAC another committee", async () => {
    await signIn("ADMIN");
    const list = await iqac.saveCommittee(ctx("ADMIN"), { kind: "CDC", name: "ZZ Development Committee", members: members(2025, 1, 2) });
    const id = list.items.find((x) => x.kind === "CDC")!.id;
    await iqac.addMeeting(ctx("ADMIN"), id, { at: "2026-07-01", minutesFileId: null, actionTaken: "" });
    const meetingId = (await iqac.listCommittees(ctx("ADMIN"))).items.find((x) => x.id === id)!.meetings[0]!.id;
    expect((await changeDoor(post({}), p({ committeeId: id }))).status).toBe(422);
    const changed = await changeDoor(post({ name: "ZZ Development Committee", members: [{ name: "ZZ Newcomer", role: "Chair" }] }), p({ committeeId: id }));
    expect(changed.status).toBe(200);
    expect(((await changed.json()) as Awaited<ReturnType<typeof iqac.listCommittees>>).items.find((x) => x.id === id)!.members.map((m) => m.name)).toEqual(["ZZ Newcomer"]);
    expect((await removeDoor(post({}), p({ committeeId: id }))).status).toBe(409);
    expect((await changeMeetingDoor(post({ at: "2026-07-02" }), p({ committeeId: id, meetingId }))).status).toBe(200);
    expect((await changeMeetingDoor(post({ at: "2026-07-02" }), p({ committeeId: id, meetingId: "nothing" }))).status).toBe(404);
    await signIn("IQAC");
    for (const res of [changeDoor(post({}), p({ committeeId: id })), removeDoor(post({}), p({ committeeId: id })), removeMeetingDoor(post({}), p({ committeeId: id, meetingId }))]) expect((await res).status).toBe(403);
    await signIn("ADMIN");
    expect((await removeMeetingDoor(post({}), p({ committeeId: id, meetingId }))).status).toBe(200);
    expect((await removeDoor(post({}), p({ committeeId: id }))).status).toBe(200);
    expect(await db.committee.count({ where: { id } })).toBe(0);
  });
});

describe("WELFARE-03: the office's page", () => {
  it("offers a change of a committee and of a meeting, sends them, and no longer offers the student council as a kind", async () => {
    await signIn("ADMIN");
    const list = await iqac.saveCommittee(ctx("ADMIN"), { kind: "ADVISORY", name: "ZZ Advisory Board", members: members(2025, 1, 2) });
    const id = list.items.find((x) => x.kind === "ADVISORY")!.id;
    await iqac.addMeeting(ctx("ADMIN"), id, { at: "2026-07-01", minutesFileId: null, actionTaken: "" });
    const page = html(await CommitteesPage({ searchParams: Promise.resolve({}) }));
    expect(page).toContain("Change this committee");
    expect(page).toContain("Change this meeting");
    // One at a time, each with a seat and days: no form holds the whole list of a committee that is on the page.
    for (const words of ["ZZ Member 2025 no 1", "ZZ Member 2025 no 2", "Correct this member", "Has left the committee"]) expect(page).toContain(words);
    expect(page).not.toContain('value="STUDENT_COUNCIL"');
    const form = (fields: Record<string, string>) => {
      const f = new FormData();
      for (const [k, v] of Object.entries({ back: "/admin/committees", committeeId: id, ...fields })) f.set(k, v);
      return f;
    };
    expect(await changeCommitteeAction(FORM_IDLE, form({ name: "ZZ Advisory Board", members: "ZZ Newcomer, Chair" }))).toMatchObject({ ok: true, message: "The committee is saved." });
    const now = async () => (await iqac.listCommittees(ctx("ADMIN"))).items.find((x) => x.id === id)!;
    expect((await now()).members).toMatchObject([{ name: "ZZ Newcomer", role: "Chair", membershipId: null }]);
    const meetingId = (await now()).meetings[0]!.id;
    expect(await changeMeetingAction(FORM_IDLE, form({ meetingId, at: "2026-07-03", actionTaken: "ZZ agreed" }))).toMatchObject({ ok: true, message: "The meeting is saved." });
    expect((await now()).meetings).toMatchObject([{ id: meetingId, at: "2026-07-03", minutesFileId: null, actionTaken: "ZZ agreed" }]);
    // A meeting still to come was taken with its minutes; both removals went at one press.
    expect(await changeMeetingAction(FORM_IDLE, form({ meetingId, at: "2099-01-01", actionTaken: "ZZ agreed" }))).toMatchObject({ ok: false, field: "at", message: "This day has not come yet." });
    await expect(iqac.addMeeting(ctx("ADMIN"), id, { at: "2099-01-01", minutesFileId: null, actionTaken: "" })).rejects.toMatchObject({ key: "approvals.refuseAhead" });
    expect((await now()).meetings).toMatchObject([{ id: meetingId, at: "2026-07-03", minutesFileId: null, actionTaken: "ZZ agreed" }]);
  });
});

describe("WELFARE-02: a ragging complaint keeps the seven days of its inquiry", () => {
  it("filed on 1 July 2026 it is due on 8 July, and is late from 9 July on the desk, in the register, on the home and for the operator", async () => {
    at("2026-07-01");
    const g = await file("RAGGING", "ZZ Seniors stopped me in the corridor.");
    expect(g.dueOn).toBe("2026-07-08");
    at("2026-07-08");
    expect(await deskItem(g.id)).toMatchObject({ dueOn: "2026-07-08", overdue: false });
    expect((await healthOf(ids.college, TZ)).grievancesPastDue).toBe(0);
    at("2026-07-09");
    expect(await deskItem(g.id)).toMatchObject({ dueOn: "2026-07-08", overdue: true });
    expect((await antiRaggingRegister(ctx("PRINCIPAL"))).complaints[0]).toMatchObject({ id: g.id, dueOn: "2026-07-08", overdue: true });
    expect((await iqac.iqacOverview(ctx("PRINCIPAL"))).counts).toMatchObject({ openGrievances: 1, overdueGrievances: 1 });
    expect((await healthOf(ids.college, TZ)).grievancesPastDue).toBe(1);
  });

  it("a complaint stored with the old date reads its own seven days", async () => {
    const row = await db.grievance.create({ data: { schoolId: ids.college, byMembershipId: people.STUDENT.membership, kind: "RAGGING", committeeKind: "ANTI_RAGGING", text: "ZZ stored before", filedAt: new Date("2026-07-01T04:30:00Z"), dueOn: "2026-07-18" }, select: { id: true } });
    at("2026-07-10");
    expect(await deskItem(row.id)).toMatchObject({ dueOn: "2026-07-08", overdue: true });
    await db.grievance.delete({ where: { id: row.id } });
  });

  it("no appeal opens because the days ran out, and once decided it is under appeal, never with the Ombudsperson", async () => {
    at("2026-07-20");
    const g = (await iqac.myVoice(ctx("STUDENT"))).grievances.find((x) => x.kind === "RAGGING")!;
    // Since 24 Dec 2026 the case's own rule says it: only whoever was punished appeals, and the desk does nothing in a case.
    await expect(iqac.escalateMyGrievance(ctx("STUDENT"), g.id, "ZZ late")).rejects.toMatchObject({ key: "caseOrders.refuseAppealNoOrder", status: 409 });
    await expect(iqac.actOnGrievance(ctx("ADMIN"), g.id, { action: "ESCALATE", note: "ZZ send on" })).rejects.toMatchObject({ key: "voiceCase.refuseDesk", status: 409 });
  });
});

describe("WELFARE-01: a harassment complaint keeps the ninety days of its inquiry and its own appeal", () => {
  let id = "";
  it("filed on 1 July 2026 it is due on 29 September, and is late from the 30th", async () => {
    at("2026-07-01");
    const g = await file("HARASSMENT", "ZZ Something for the committee.");
    id = g.id;
    expect(g.dueOn).toBe("2026-09-29");
    at("2026-09-29");
    expect((await deskItem(id)).overdue).toBe(false);
    at("2026-09-30");
    expect((await deskItem(id)).overdue).toBe(true);
  });

  it("on 19 July no appeal is offered, and after the committee's report one is taken", async () => {
    at("2026-07-19");
    await expect(iqac.escalateMyGrievance(ctx("STUDENT"), id, "ZZ too slow")).rejects.toMatchObject({ key: "caseOrders.refuseAppealNoReport" });
    at("2026-08-20");
    await expect(iqac.actOnGrievance(ctx("PRINCIPAL"), id, { action: "RESOLVE", note: "ZZ decided" })).rejects.toMatchObject({ key: "voiceCase.refuseDesk", status: 409 });
    // The committee's own steps (gap-hearing.test.ts holds who enters them): the inquiry ends and its report is dated and handed over.
    const caseId = (await db.caseFile.findFirstOrThrow({ where: { grievanceId: id }, select: { id: true } })).id;
    for (const code of ["INQUIRY_ENDED", "REPORT", "REPORT_SENT"] as const) await db.caseStep.create({ data: { schoolId: ids.college, caseId, code, at: new Date(), byUserId: people.PRINCIPAL.user } });
    await iqac.escalateMyGrievance(ctx("STUDENT"), id, "ZZ appealed in writing");
    expect((await deskItem(id)).status).toBe("ESCALATED");
    const told = await db.notification.findMany({ where: { userId: people.STUDENT.user, schoolId: ids.college }, select: { titleKey: true } });
    expect(told.map((n) => n.titleKey)).not.toContain("iqac.notifyGrievanceEscalated");
    // Decided in time and appealed, it is not late to the student after the 90 days, as it is not on the desk.
    at("2026-10-10");
    expect((await iqac.myVoice(ctx("STUDENT"))).grievances.find((x) => x.id === id)!.overdue).toBe(false);
    expect((await deskItem(id)).overdue).toBe(false);
  });

  it("the month's figures count the ordinary grievances, and ragging and harassment apart", async () => {
    at("2026-07-02");
    await file("FEES", "ZZ My scholarship was not shown.");
    at("2026-07-10");
    for (const role of ["ADMIN", "IQAC"] as const) {
      const s = (await iqac.grievanceDesk(ctx(role), "2026-07")) as { summary: unknown; apart?: unknown };
      expect(s.summary).toEqual({ month: "2026-07", filed: 1, resolved: 0, withinLimit: 0, overdue: 0, escalated: 0, open: 1, withdrawn: 0 });
      expect(s.apart).toEqual([
        { kind: "RAGGING", filed: 1, resolved: 0, withinLimit: 0, overdue: 1, escalated: 0, open: 1 },
        // On 10 July its inquiry had not ended yet, and nothing was decided: in time is said of a decided complaint alone.
        { kind: "HARASSMENT", filed: 1, resolved: 0, withinLimit: 0, overdue: 0, escalated: 1, open: 0 },
      ]);
    }
  });
});

describe("WELFARE-01 and WELFARE-02: the words on the pages", () => {
  it("the student is told each complaint's own limit and appeal, and the office too", async () => {
    at("2026-10-10");
    await signIn("STUDENT");
    const mine = html(await VoicePage({ searchParams: Promise.resolve({}) }));
    // The two stand as cases with their own days: ragging's seven, passed, and harassment's inquiry, which ended in August.
    expect(mine).toContain("By 8 Jul 2026");
    expect(mine).toContain("Done 20 Aug 2026");
    expect(mine).toContain("must end within 90 days");
    expect(mine).toContain("Under appeal");
    expect(mine).not.toContain("With the Ombudsperson");
    // The one button for the Ombudsperson is the late fees grievance's.
    expect(mine.split("Take it to the Ombudsperson").length - 1).toBe(1);
    await signIn("ADMIN");
    const desk = html(await GrievancesPage({ searchParams: Promise.resolve({ month: "2026-07" }) }));
    expect(desk).toContain("must report it to the police within 24 hours");
    expect(desk).toContain("Ragging and harassment are counted apart");
    expect(desk.split("Send to the Ombudsperson").length - 1).toBe(1);
  });
});

describe("EXTRA-K14: the college's own day and month, and every grievance", () => {
  it("filed at 1.00 in the morning on 1 August it is 1 August's, counted in August", async () => {
    at("2026-08-01", "01:00");
    const g = (await file("FEES", "ZZ Filed at night.")) as { id: string; filedOn?: string; dueOn: string };
    expect(g.filedOn).toBe("2026-08-01");
    expect((await deskItem(g.id)) as { filedOn?: string }).toMatchObject({ filedOn: "2026-08-01" });
    expect((await iqac.grievanceDesk(ctx("ADMIN"), "2026-07")).summary.filed).toBe(1);
    expect((await iqac.grievanceDesk(ctx("ADMIN"), "2026-08")).summary.filed).toBe(1);
    await signIn("STUDENT");
    expect(html(await VoicePage({ searchParams: Promise.resolve({}) }))).toContain("1 Aug 2026");
  });

  it("decided at 1.00 in the morning after the last day it is not in time, on the desk and in the accreditation figure", async () => {
    const mine = await db.grievance.findFirstOrThrow({ where: { schoolId: ids.college, text: "ZZ Filed at night." }, select: { id: true, dueOn: true } });
    const nextDay = new Date(new Date(`${mine.dueOn}T00:00:00Z`).getTime() + 86_400_000).toISOString().slice(0, 10);
    at(nextDay, "01:00");
    await iqac.actOnGrievance(ctx("ADMIN"), mine.id, { action: "RESOLVE", note: "ZZ settled" });
    expect((await iqac.grievanceDesk(ctx("ADMIN"), "2026-08")).summary).toMatchObject({ filed: 1, resolved: 1, withinLimit: 0 });
  });

  it("a college whose only grievance was decided late earns no point for deciding in time", async () => {
    const row = await db.grievance.create({ data: { schoolId: ids.crowded, byMembershipId: ids.crowdedStudent, kind: "FEES", committeeKind: "GRIEVANCE", text: "ZZ late by an hour", status: "RESOLVED", filedAt: new Date("2026-07-01T04:30:00Z"), dueOn: "2026-07-18", resolvedAt: new Date("2026-07-18T19:30:00Z") }, select: { id: true } });
    const facts = await gatherFacts(ids.crowded, "2026-06-01", "2027-05-31", {});
    // The one point is for the way to complain, which the complaint itself shows (NAAC-16).
    expect({ points: facts.facts.grievanceOptions, why: facts.reasons.grievanceOptions }).toEqual({ points: 1, why: "steps:WAY_TO_SUBMIT|COMMITTEES_MET,AWARENESS,SETTLED_IN_TIME" });
    await db.grievance.delete({ where: { id: row.id } });
  });

  it("a grievance filed at 1.00 in the morning on 1 June 2027 belongs to the year that begins that day, not to the one before", async () => {
    // Decided the next day, so the year it belongs to has a way to complain and a complaint settled in time; the other has neither.
    at("2027-06-20");
    const row = await db.grievance.create({ data: { schoolId: ids.crowded, byMembershipId: ids.crowdedStudent, kind: "FEES", committeeKind: "GRIEVANCE", text: "ZZ first night", status: "RESOLVED", filedAt: new Date("2027-05-31T19:30:00Z"), dueOn: "2027-06-18", resolvedAt: new Date("2027-06-02T06:00:00Z") }, select: { id: true } });
    const options = async (y: number) => (await gatherFacts(ids.crowded, `${y}-06-01`, `${y + 1}-05-31`, {})).facts.grievanceOptions;
    expect(await options(2026)).toBe(0);
    expect(await options(2027)).toBe(2);
    await db.grievance.delete({ where: { id: row.id } });
  });

  it("the oldest open grievance is listed and counted behind 505 newer ones", async () => {
    const base = { schoolId: ids.crowded, byMembershipId: ids.crowdedStudent, kind: "FEES", committeeKind: "GRIEVANCE" };
    await db.grievance.createMany({
      data: [
        { ...base, text: "ZZ the oldest", status: "OPEN", filedAt: new Date("2026-01-05T06:00:00Z"), dueOn: "2026-01-22" },
        ...Array.from({ length: 505 }, (_, i) => ({ ...base, text: `ZZ newer ${i}`, status: "RESOLVED", filedAt: new Date(Date.parse("2026-07-01T06:00:00Z") + i * 60_000), dueOn: "2026-07-18", resolvedAt: new Date("2026-07-02T06:00:00Z") })),
      ],
    });
    at("2026-07-10");
    const admin = { ...ctx("ADMIN"), schoolId: ids.crowded };
    const desk = await iqac.grievanceDesk(admin, "2026-01");
    expect(desk.summary).toMatchObject({ filed: 1, overdue: 1, open: 1 });
    expect(desk.items.map((g) => g.text)).toContain("ZZ the oldest");
    expect((await iqac.grievanceDesk(admin, "2026-07")).summary).toMatchObject({ filed: 505, withinLimit: 505 });
  });
});
