/**
 * The hostel, the bus and the reading room (gap pass of 23 December 2026), at a ZZ college of this suite's own with a
 * ZZ school beside it, whose behaviour stays as it was.
 *
 *  EXTRA-P09  a bed is given against the student's record: refused where they do not fit, asked where they do not settle it
 *  EXTRA-C02  a boarder who never came back stays on the night register and opens the roll call absent
 *  EXTRA-C03  the leave list shows the newest, says how many there are, and drops leave nobody used
 *  EXTRA-C11  a bus seat ends with the leaving, and comes back with a leaving undone
 *  EXTRA-C07  a forgotten sign-out does not hide the reader's next visit
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PrismaClient } from "@prisma/client";
import { createSession, getSession } from "@/lib/session";
import { __resetCookies, __setHeaders } from "./stubs/next-headers";
import { setUpDom, type Dom } from "./ta-web-shell-ui-dom";
import { addDaysToKey, todayKey } from "@/lib/dates";
import { FORM_IDLE } from "@/lib/form-state";
import { allotBed, hostelOverview, listLeave, pupilsWithoutBed, rollCallSheet } from "@/lib/hostel";
import { nightRegister } from "@/lib/hostel-night";
import { changeRoom } from "@/lib/college-campus";
import { readingRoomDay, scanReader } from "@/lib/reading-room";
import { recordDeparture, undoDeparture } from "@/lib/school-record";
import { dayTrips, listAllotments, rosterExport, transportOverview, tripDetail } from "@/lib/transport";
import { POST as allotPost } from "@/app/api/v1/hostel/allotments/route";
import { GET as leaveGet } from "@/app/api/v1/hostel/leave/route";
import { GET as rollGet } from "@/app/api/v1/hostel/rollcall/route";
import { GET as roomGet, POST as roomPost } from "@/app/api/v1/library/reading-room/route";
import { allotAction, moveBoarderAction } from "@/app/(app)/hostel/actions";
import LeavePage from "@/app/(app)/hostel/leave/page";
import RollCallPage from "@/app/(app)/hostel/rollcall/page";
import RoomsPage from "@/app/(app)/hostel/rooms/page";
import ReadingRoomPage from "@/app/(app)/library/reading-room/page";

vi.mock("next/cache", () => ({ revalidatePath: () => undefined, revalidateTag: () => undefined }));
vi.mock("next/navigation", async (importOriginal) => ({ ...(await importOriginal<typeof import("next/navigation")>()), useRouter: () => ({ refresh() {} }), usePathname: () => "/hostel", useSearchParams: () => new URLSearchParams() }));
vi.mock("@/components/ui/toast", () => ({ useToast: () => ({ toast: () => "toast-id", dismiss: () => undefined }) }));

// The suite's esbuild compiles JSX to React.createElement.
(globalThis as { React?: typeof React }).React = React;
/** A server page's HTML for whoever is signed in; client parts print dictionary keys, server parts English. */
const html = async (page: (props: never) => Promise<React.ReactNode>, searchParams: Record<string, string> = {}) => renderToStaticMarkup(React.createElement(React.Fragment, null, await page({ searchParams: Promise.resolve(searchParams) } as never)));

const db = new PrismaClient();
const STAMP = Date.now();
const SUFFIX = String(STAMP).slice(-6);
const TZ = "Asia/Kolkata";
const TODAY = todayKey(TZ);
/** An instant at hh:mm on a day of the college's. */
const at = (day: string, hhmm: string) => new Date(`${day}T${hhmm}:00+05:30`);

type Place = { id: string; admin: string; warden: string; librarian: string };
const made = { schools: [] as string[], users: [] as string[] };
let college: Place;
let school: Place;

async function person(schoolId: string, role: string, name: string, gender?: string | null) {
  const u = await db.user.create({ data: { name, email: `zz-gap-hostel-${made.users.length}-${STAMP}@test.invalid`, birthdate: new Date("2005-01-01T00:00:00Z"), isMinor: false }, select: { id: true } });
  made.users.push(u.id);
  const m = await db.membership.create({ data: { userId: u.id, schoolId, role, status: "ACTIVE", joinedAt: new Date("2024-06-01T06:30:00Z"), ...(role === "STUDENT" ? { studentCode: `ZGH${made.users.length}${SUFFIX}` } : {}) }, select: { id: true } });
  if (gender !== undefined) await db.pupilRecord.create({ data: { schoolId, studentMembershipId: m.id, gender } });
  return { userId: u.id, membershipId: m.id };
}

async function place(kind: string, tag: string): Promise<Place> {
  const s = await db.school.create({ data: { name: `ZZ Gap hostel ${tag} ${STAMP}`, slug: `zz-gap-hostel-${tag}-${STAMP}`, code: `ZG${tag.slice(0, 2).toUpperCase()}${SUFFIX}`, contactEmail: `zz-gap-hostel-${tag}-${STAMP}@test.invalid`, timezone: TZ, kind }, select: { id: true } });
  made.schools.push(s.id);
  await db.schoolModule.createMany({ data: ["HOSTEL", "TRANSPORT", "LIBRARY"].map((module) => ({ schoolId: s.id, module })) });
  const admin = await person(s.id, "ADMIN", "ZZ Gap Office");
  const warden = await person(s.id, "WARDEN", "ZZ Gap Warden");
  const librarian = await person(s.id, "LIBRARIAN", "ZZ Gap Librarian");
  return { id: s.id, admin: admin.userId, warden: warden.userId, librarian: librarian.userId };
}

async function as(p: Place, role: "ADMIN" | "WARDEN" | "LIBRARIAN") {
  __resetCookies();
  __setHeaders({});
  await createSession(role === "ADMIN" ? p.admin : role === "WARDEN" ? p.warden : p.librarian, { schoolId: p.id, role: role as never });
  return (await getSession())!;
}

async function house(p: Place, name: string, kind: "BOYS" | "GIRLS" | "MIXED", beds = 60) {
  const h = await db.hostel.create({ data: { schoolId: p.id, name, kind }, select: { id: true } });
  const r = await db.hostelRoom.create({ data: { schoolId: p.id, hostelId: h.id, number: "14", beds }, select: { id: true } });
  return { hostelId: h.id, roomId: r.id };
}

/** A boarder with a bed, written as the desk's own writer leaves it. */
async function boarder(p: Place, roomId: string, bed: number, name: string) {
  const s = await person(p.id, "STUDENT", name);
  const a = await db.hostelAllotment.create({ data: { schoolId: p.id, membershipId: s.membershipId, roomId, bed, fromDate: "2026-06-15", status: "ACTIVE", activePupilKey: s.membershipId, activeBedKey: `${roomId}:${bed}`, allottedByUserId: p.warden }, select: { id: true } });
  return { ...s, allotmentId: a.id };
}

const leaveData = (p: Place, b: { membershipId: string; allotmentId: string; userId: string }, fromAt: Date, toAt: Date, more: Record<string, unknown> = {}) => ({ schoolId: p.id, allotmentId: b.allotmentId, membershipId: b.membershipId, kind: "HOME", fromAt, toAt, destination: "ZZ Town", status: "APPROVED", requestedByUserId: b.userId, ...more });

const json = (path: string, body: unknown) => new Request(`http://localhost${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const get = (path: string) => new Request(`http://localhost${path}`);
const formOf = (fields: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.set(k, v);
  return f;
};

beforeAll(async () => {
  college = await place("COLLEGE", "college");
  school = await place("SCHOOL", "school");
});

afterAll(async () => {
  __resetCookies();
  if (made.users.length) {
    await db.notification.deleteMany({ where: { userId: { in: made.users } } });
    await db.session.deleteMany({ where: { userId: { in: made.users } } });
  }
  if (made.schools.length) await db.school.deleteMany({ where: { id: { in: made.schools } } });
  if (made.users.length) await db.user.deleteMany({ where: { id: { in: made.users } } });
  await db.$disconnect();
}, 120_000);

describe("EXTRA-P09: a bed against the student's record", () => {
  let boys: { hostelId: string; roomId: string }, girls: typeof boys, mixed: typeof boys;
  beforeAll(async () => {
    boys = await house(college, "ZZ Gap Boys", "BOYS");
    girls = await house(college, "ZZ Gap Girls", "GIRLS");
    mixed = await house(college, "ZZ Gap Both", "MIXED");
  });
  const give = async (membershipId: string, roomId: string, bed: number, confirmed?: boolean) => allotBed(await as(college, "WARDEN"), { membershipId, roomId, bed, fromDate: TODAY, feeDemandId: null, ...(confirmed === undefined ? {} : { confirmed }) } as never);

  it("does not give Kiran, a woman, bed 2 in room 14 of the boys' hostel", async () => {
    const kiran = await person(college.id, "STUDENT", "ZZ Gap Kiran", "F");
    const answer = await give(kiran.membershipId, boys.roomId, 2).then((b) => `given bed ${b.bed}`, (e: { key?: string; vars?: unknown }) => ({ key: e.key, vars: e.vars }));
    expect(answer).toEqual({ key: "hostel.refuseBedDoesNotFit", vars: { gender: "Female", hostel: "Boys" } });
    // A yes does not carry a recorded woman into the men's hostel either: the record is corrected first.
    await expect(give(kiran.membershipId, boys.roomId, 2, true)).rejects.toMatchObject({ key: "hostel.refuseBedDoesNotFit" });
    expect(await db.hostelAllotment.count({ where: { membershipId: kiran.membershipId } })).toBe(0);
    // The girls' hostel takes her without a word.
    await expect(give(kiran.membershipId, girls.roomId, 2)).resolves.toMatchObject({ bed: 2 });
  });

  it("asks, with both facts, where no gender is on record, a transgender student is given a one-gender hostel, or the hostel takes both; an explicit yes gives the bed", async () => {
    const blank = await person(college.id, "STUDENT", "ZZ Gap Blank", null);
    const noRecord = await person(college.id, "STUDENT", "ZZ Gap NoRecord");
    const trans = await person(college.id, "STUDENT", "ZZ Gap Trans", "T");
    const man = await person(college.id, "STUDENT", "ZZ Gap Man", "M");
    const cases = [
      { who: blank, room: boys.roomId, vars: { gender: "not recorded", hostel: "Boys" } },
      { who: noRecord, room: girls.roomId, vars: { gender: "not recorded", hostel: "Girls" } },
      { who: trans, room: girls.roomId, vars: { gender: "Transgender", hostel: "Girls" } },
      { who: man, room: mixed.roomId, vars: { gender: "Male", hostel: "Boys and girls" } },
    ];
    for (const [i, c] of cases.entries()) {
      await expect(give(c.who.membershipId, c.room, 20 + i)).rejects.toMatchObject({ key: "hostel.askBedFits", status: 409, field: "confirmed", vars: c.vars });
      const given = await give(c.who.membershipId, c.room, 20 + i, true);
      const row = await db.auditLog.findFirstOrThrow({ where: { schoolId: college.id, action: "hostel.allot", targetId: given.allotmentId }, select: { meta: true } });
      expect(JSON.parse(row.meta)).toMatchObject({ fitConfirmed: true });
    }
    // Nothing is written into the student's record by the yes.
    expect((await db.pupilRecord.findUniqueOrThrow({ where: { studentMembershipId: blank.membershipId } })).gender).toBeNull();
    expect(await db.pupilRecord.count({ where: { studentMembershipId: noRecord.membershipId } })).toBe(0);
  });

  it("answers the door 409 about `confirmed` with the sentence, and 200 with the yes", async () => {
    const s = await person(college.id, "STUDENT", "ZZ Gap Door", null);
    await as(college, "WARDEN");
    const body = { membershipId: s.membershipId, roomId: boys.roomId, bed: 30, fromDate: TODAY };
    const asked = await allotPost(json("/api/v1/hostel/allotments", body));
    expect(asked.status).toBe(409);
    const said = (await asked.json()) as { code: string; issues: Record<string, string> };
    expect(said.code).toBe("CONFLICT");
    expect(said.issues.confirmed).toContain("not recorded");
    expect(said.issues.confirmed).toContain("Boys");
    expect((await allotPost(json("/api/v1/hostel/allotments", { ...body, confirmed: true }))).status).toBe(200);
  });

  it("asks again on a move into another hostel, not on one within it", async () => {
    const man = await person(college.id, "STUDENT", "ZZ Gap Mover", "M");
    const first = await give(man.membershipId, boys.roomId, 40);
    const w = await as(college, "WARDEN");
    const within = await changeRoom(w, { allotmentId: first.allotmentId, roomId: boys.roomId, bed: 41 });
    await expect(changeRoom(w, { allotmentId: within.allotmentId, roomId: girls.roomId, bed: 41 })).rejects.toMatchObject({ key: "hostel.refuseBedDoesNotFit" });
    await expect(changeRoom(w, { allotmentId: within.allotmentId, roomId: mixed.roomId, bed: 41 })).rejects.toMatchObject({ key: "hostel.askBedFits" });
    await expect(changeRoom(w, { allotmentId: within.allotmentId, roomId: mixed.roomId, bed: 41, confirmed: true })).resolves.toMatchObject({ allotmentId: expect.any(String) });
  });

  it("takes the page's yes only for the student and the bed it was asked about", async () => {
    const one = await person(college.id, "STUDENT", "ZZ Gap Form One", null);
    const two = await person(college.id, "STUDENT", "ZZ Gap Form Two", null);
    await as(college, "WARDEN");
    const bed = `${boys.roomId}:50`;
    const fields = { back: "/hostel/rooms", membershipId: one.membershipId, bed, fromDate: TODAY };
    expect(await allotAction(FORM_IDLE, formOf(fields))).toMatchObject({ ok: false, field: "confirmed" });
    const yes = `${one.membershipId}|${bed}`;
    expect(await allotAction(FORM_IDLE, formOf({ ...fields, membershipId: two.membershipId, confirmed: yes }))).toMatchObject({ ok: false, field: "confirmed" });
    expect(await allotAction(FORM_IDLE, formOf({ ...fields, confirmed: yes }))).toMatchObject({ ok: true });
    const placed = await db.hostelAllotment.findFirstOrThrow({ where: { membershipId: one.membershipId, status: "ACTIVE" }, select: { id: true } });
    const move = { back: "/hostel/rooms", allotmentId: placed.id, bed: `${mixed.roomId}:51` };
    expect(await moveBoarderAction(FORM_IDLE, formOf(move))).toMatchObject({ ok: false, field: "confirmed" });
    expect(await moveBoarderAction(FORM_IDLE, formOf({ ...move, confirmed: `${placed.id}|${move.bed}` }))).toMatchObject({ ok: true });
  });

  it("shows the recorded gender in the picker, and reaches a name past the first 2,000", async () => {
    const woman = await person(college.id, "STUDENT", "ZZ Gap Picker Woman", "F");
    const blank = await person(college.id, "STUDENT", "ZZ Gap Picker Blank", null);
    const w = await as(college, "WARDEN");
    const list = await pupilsWithoutBed(w);
    expect(list.find((p) => p.membershipId === woman.membershipId)).toMatchObject({ gender: "F" });
    expect(list.find((p) => p.membershipId === blank.membershipId)).toMatchObject({ gender: null });
    // 2,000 names that sort before hers.
    const users = await db.user.createManyAndReturn({ data: Array.from({ length: 2000 }, (_, i) => ({ name: `AA Gap ${String(i).padStart(4, "0")}`, email: `zz-gap-hostel-crowd-${i}-${STAMP}@test.invalid` })), select: { id: true } });
    made.users.push(...users.map((u) => u.id));
    await db.membership.createMany({ data: users.map((u) => ({ userId: u.id, schoolId: college.id, role: "STUDENT", status: "ACTIVE" })) });
    const full = await pupilsWithoutBed(w);
    expect(full).toHaveLength(2000);
    expect(full.some((p) => p.membershipId === woman.membershipId)).toBe(false);
    expect((await pupilsWithoutBed(w, "picker wom")).map((p) => p.membershipId)).toEqual([woman.membershipId]);
    const cut = await html(RoomsPage as never);
    expect(cut).toMatch(/Only the first 2,?000 names are listed below\./);
    const found = await html(RoomsPage as never, { find: "picker" });
    expect(found).toMatch(/ZZ Gap Picker Woman[^<]*Female/);
    expect(found).toMatch(/ZZ Gap Picker Blank[^<]*gender not on record/);
  }, 60_000);

  it("leaves a school's desk as it was: the bed is given and the picker carries no gender", async () => {
    const h = await house(school, "ZZ Gap School Boys", "BOYS");
    const girl = await person(school.id, "STUDENT", "ZZ Gap School Girl", "F");
    const w = await as(school, "WARDEN");
    expect(await pupilsWithoutBed(w)).toContainEqual({ membershipId: girl.membershipId, name: "ZZ Gap School Girl", className: null });
    await expect(allotBed(w, { membershipId: girl.membershipId, roomId: h.roomId, bed: 1, fromDate: TODAY, feeDemandId: null })).resolves.toMatchObject({ bed: 1 });
  });
});

describe("EXTRA-P09: the yes on the page", () => {
  let dom: Dom;
  beforeAll(async () => {
    dom = await setUpDom("http://localhost:3000/hostel/rooms");
  });
  afterAll(async () => {
    await dom.unmountAll();
    dom.window.close();
    vi.unstubAllGlobals();
    (globalThis as { React?: typeof React }).React = React;
  });

  it("is offered only once the form was answered with the question, unticked, for the student and the bed it was about", async () => {
    const { ActionForm } = await import("@/components/ui/action-form");
    const { BedConfirm } = await import("@/components/hostel/bed-confirm");
    const sent: string[] = [];
    const action = async (_: unknown, form: FormData) => {
      sent.push(String(form.get("confirmed")));
      return { ok: false, message: "ZZ both facts", field: "confirmed", values: { membershipId: String(form.get("membershipId")), bed: String(form.get("bed")) } } as never;
    };
    const h = dom.React.createElement;
    const { host } = await dom.mount(h(ActionForm, { action, children: [h("input", { key: "m", name: "membershipId", defaultValue: "zz-one" }), h("input", { key: "b", name: "bed", defaultValue: "zz-room:2" }), h(BedConfirm, { key: "c", about: ["membershipId", "bed"] })] }));
    const box = () => host.querySelector<HTMLInputElement>('input[name="confirmed"]');
    const submit = () => dom.act(async () => void host.querySelector("form")!.dispatchEvent(new dom.window.Event("submit", { bubbles: true, cancelable: true })));
    expect(box()).toBeNull();
    await submit();
    expect([box()!.value, box()!.checked]).toEqual(["zz-one|zz-room:2", false]);
    expect(host.textContent).toContain("ZZ both facts");
    await dom.click(box());
    host.querySelector<HTMLInputElement>('input[name="membershipId"]')!.value = "zz-two";
    await submit();
    // The tick was for the first student: the next question comes with an empty box.
    expect([box()!.value, box()!.checked]).toEqual(["zz-two|zz-room:2", false]);
    expect(sent).toEqual(["null", "zz-one|zz-room:2"]);
  });
});

describe("EXTRA-C02: a boarder who never came back", () => {
  // Monday 14 and Tuesday 15 September 2026.
  const MON = "2026-09-14", TUE = "2026-09-15", WED = "2026-09-16";
  let h: { hostelId: string; roomId: string };
  let meena: Awaited<ReturnType<typeof boarder>>, home: typeof meena, gone: typeof meena;
  beforeAll(async () => {
    h = await house(college, "ZZ Gap Night", "MIXED");
    meena = await boarder(college, h.roomId, 1, "ZZ Gap Meena");
    home = await boarder(college, h.roomId, 2, "ZZ Gap Home");
    gone = await boarder(college, h.roomId, 3, "ZZ Gap Gave Up");
    // Out on Monday evening, due back at 9.30 pm, not back.
    await db.hostelLeave.create({ data: leaveData(college, meena, at(MON, "18:00"), at(MON, "21:30"), { outAt: at(MON, "18:05") }) });
    // At home until Wednesday, as allowed.
    await db.hostelLeave.create({ data: leaveData(college, home, at(MON, "10:00"), at(WED, "18:00"), { outAt: at(MON, "10:00") }) });
    // Never signed in either, but the bed was given up on the Monday.
    await db.hostelLeave.create({ data: leaveData(college, gone, at("2026-09-12", "10:00"), at("2026-09-13", "18:00"), { outAt: at("2026-09-12", "10:00") }) });
    await db.hostelAllotment.update({ where: { id: gone.allotmentId }, data: { status: "ENDED", toDate: MON, activeBedKey: null, activePupilKey: null } });
  });

  it("shows Meena overdue on Tuesday's register, first, due back on Monday at 9.30 pm", async () => {
    const w = await as(college, "WARDEN");
    const tuesday = await nightRegister(w, undefined, at(TUE, "20:00"));
    expect(tuesday.dateKey).toBe(TUE);
    expect(tuesday.leaves.filter((l) => l.state === "OVERDUE").map((l) => [l.name, l.backBy])).toEqual([["ZZ Gap Meena", at(MON, "21:30").toISOString()]]);
    expect(tuesday.leaves.map((l) => l.name)).toEqual(["ZZ Gap Meena", "ZZ Gap Home"]);
    // The night still to come does not call her late for it.
    expect((await nightRegister(w, WED, at(TUE, "20:00"))).leaves.map((l) => l.name)).toEqual(["ZZ Gap Home"]);
  });

  it("opens Tuesday's roll call with Meena absent and since when, and the one still allowed out on leave", async () => {
    const w = await as(college, "WARDEN");
    const sheet = await rollCallSheet(w, h.hostelId, "NIGHT", TUE, at(TUE, "21:00"));
    expect(sheet.entries.map((e) => [e.name, e.status, e.onLeave])).toEqual([["ZZ Gap Meena", "ABSENT", false], ["ZZ Gap Home", "ON_LEAVE", true]]);
    expect(sheet.entries.map((e) => e.overdueSince ?? null)).toEqual([at(MON, "21:30").toISOString(), null]);
    // Monday's own sheet at 9 pm: she was on leave then.
    const monday = await rollCallSheet(w, h.hostelId, "NIGHT", MON, at(MON, "21:00"));
    expect(monday.entries.find((e) => e.name === "ZZ Gap Meena")).toMatchObject({ status: "ON_LEAVE", onLeave: true });
    // Through the door, as the phone reads it.
    const door = (await (await rollGet(get(`/api/v1/hostel/rollcall?hostelId=${h.hostelId}&slot=NIGHT`))).json()) as { entries: { name: string; status: string; overdueSince?: string }[] };
    expect(door.entries.find((e) => e.name === "ZZ Gap Meena")).toMatchObject({ status: "ABSENT", overdueSince: at(MON, "21:30").toISOString() });
  });

  it("says on the roll call's page since when each is missing: by now the one allowed until Wednesday too", async () => {
    await as(college, "WARDEN");
    const page = await html(RollCallPage as never, { hostel: h.hostelId, slot: "NIGHT" });
    expect(page).toContain("ZZ Gap Meena");
    expect(page.match(/Was due back .*? and has not been signed in\./g)).toHaveLength(2);
  });

  it("keeps her in today's leave on the leave page and the office's overview", async () => {
    const w = await as(college, "WARDEN");
    expect((await listLeave(w, "TODAY", at(TUE, "20:00"))).items.map((l) => l.name)).toEqual(["ZZ Gap Home", "ZZ Gap Meena"]);
    expect((await hostelOverview(w, at(TUE, "20:00"))).leaveToday.map((l) => l.name)).toContain("ZZ Gap Meena");
  });

  it("leaves a school's register and roll call as they were", async () => {
    const sh = await house(school, "ZZ Gap School Night", "MIXED");
    const b = await boarder(school, sh.roomId, 1, "ZZ Gap School Late");
    await db.hostelLeave.create({ data: leaveData(school, b, at(MON, "18:00"), at(MON, "21:30"), { outAt: at(MON, "18:05") }) });
    const w = await as(school, "WARDEN");
    expect((await nightRegister(w, undefined, at(TUE, "20:00"))).leaves).toEqual([]);
    const sheet = await rollCallSheet(w, sh.hostelId, "NIGHT", TUE, at(TUE, "21:00"));
    expect(sheet.entries[0]).toMatchObject({ status: "ON_LEAVE", onLeave: true });
    expect(sheet.entries[0]).not.toHaveProperty("overdueSince");
  });
});

describe("EXTRA-C03: the leave list", () => {
  let p: Place;
  let b: Awaited<ReturnType<typeof boarder>>;
  const NOW = at("2026-09-15", "12:00");
  const from = (i: number) => new Date(at("2026-06-01", "08:00").getTime() + i * 3 * 3_600_000);
  beforeAll(async () => {
    p = await place("AUTONOMOUS_COLLEGE", "leave");
    const h = await house(p, "ZZ Gap List", "MIXED");
    b = await boarder(p, h.roomId, 1, "ZZ Gap Lister");
    // 640 leaves granted since June and never used, numbers 1 to 640, the last in the third week of August.
    await db.hostelLeave.createMany({ data: Array.from({ length: 640 }, (_, i) => leaveData(p, b, from(i + 1), new Date(from(i + 1).getTime() + 2 * 3_600_000), { destination: `No ${i + 1}` })) });
  });

  it("shows the newest hundred of the 640 first, says there are 640, and reaches the rest", async () => {
    const w = await as(p, "WARDEN");
    const list = await listLeave(w, "ALL", NOW);
    expect([list.items.length, list.items[0]!.destination, list.items[99]!.destination]).toEqual([100, "No 640", "No 541"]);
    expect(list).toMatchObject({ total: 640, page: 1 });
    const last = await listLeave(w, "ALL", NOW, 7);
    expect([last.items.length, last.items.at(-1)!.destination]).toEqual([40, "No 1"]);
    const door = (await (await leaveGet(get("/api/v1/hostel/leave?status=ALL&page=2"))).json()) as { items: { destination: string }[]; total: number; page: number };
    expect([door.items[0]!.destination, door.total, door.page]).toEqual(["No 540", 640, 2]);
  });

  it("prints on the page which of the 640 are shown, and links to the older", async () => {
    await as(p, "WARDEN");
    const page = await html(LeavePage as never, { show: "ALL" });
    expect(page).toContain("1 to 100 of 640, newest first.");
    expect(page).toMatch(/href="[^"]*page=2[^"]*"/);
    expect(await html(LeavePage as never, { show: "ALL", page: "7" })).toContain("601 to 640 of 640, newest first.");
  });

  it("does not push this week's request off the open list with approved leave that nobody used", async () => {
    const w = await as(p, "WARDEN");
    const asked = await db.hostelLeave.create({ data: leaveData(p, b, at("2026-09-16", "10:00"), at("2026-09-17", "10:00"), { status: "PENDING", destination: "This week" }), select: { id: true } });
    const out = await db.hostelLeave.create({ data: leaveData(p, b, at("2026-09-10", "10:00"), at("2026-09-11", "10:00"), { outAt: at("2026-09-10", "10:00"), destination: "Still out" }), select: { id: true } });
    const list = await listLeave(w, "OPEN", NOW);
    expect(list.items.map((l) => l.id)).toEqual([out.id, asked.id]);
    expect(list.total).toBe(2);
  });

  it("keeps the latest asks when even the open list is cut, and says so", async () => {
    const w = await as(p, "WARDEN");
    await db.hostelLeave.createMany({ data: Array.from({ length: 510 }, (_, i) => leaveData(p, b, from(i + 1), new Date(from(i + 1).getTime() + 3_600_000), { status: "PENDING", destination: `Ask ${i + 1}` })) });
    const list = await listLeave(w, "OPEN", NOW);
    expect([list.items.length, list.total]).toEqual([500, 512]);
    expect(list.items.at(-1)!.destination).toBe("This week");
  });

  it("leaves a school's list as it was", async () => {
    const h = await house(school, "ZZ Gap School List", "MIXED");
    const s = await boarder(school, h.roomId, 1, "ZZ Gap School Lister");
    await db.hostelLeave.createMany({ data: Array.from({ length: 101 }, (_, i) => leaveData(school, s, from(i + 1), new Date(from(i + 1).getTime() + 3_600_000), { destination: `S ${i + 1}` })) });
    const list = await listLeave(await as(school, "WARDEN"), "ALL", NOW);
    expect([list.items.length, list.items[0]!.destination]).toEqual([100, "S 1"]);
    expect(list).not.toHaveProperty("total");
  });
});

describe("EXTRA-C11: the bus seat ends with the leaving", () => {
  async function route(p: Place) {
    const driver = await person(p.id, "DRIVER", "ZZ Gap Driver");
    const r = await db.transportRoute.create({ data: { schoolId: p.id, name: "Route 2", direction: "BOTH" }, select: { id: true } });
    const stop = await db.transportStop.create({ data: { schoolId: p.id, routeId: r.id, order: 1, name: "ZZ Stop", lat: 18.5, lng: 73.8, morningMinute: 420, eveningMinute: 1020 }, select: { id: true } });
    const bus = await db.bus.create({ data: { schoolId: p.id, registration: `ZZ12GH${SUFFIX.slice(-4)}`, capacity: 50 }, select: { id: true } });
    const assignment = await db.busAssignment.create({ data: { schoolId: p.id, busId: bus.id, routeId: r.id, driverMembershipId: driver.membershipId, fromDateKey: "2026-06-01" }, select: { id: true } });
    return { routeId: r.id, stopId: stop.id, busId: bus.id, assignmentId: assignment.id };
  }
  const seat = (p: Place, r: { routeId: string; stopId: string }, studentMembershipId: string, fromDateKey = "2026-06-15", toDateKey: string | null = null) => db.transportAllotment.create({ data: { schoolId: p.id, studentMembershipId, routeId: r.routeId, stopId: r.stopId, fromDateKey, toDateKey }, select: { id: true } });
  const ridersOn = async (p: Place, r: { routeId: string }) => (await transportOverview(await as(p, "ADMIN"))).routes.find((x) => x.id === r.routeId)!.riders;
  const YESTERDAY = addDaysToKey(TODAY, -1);
  const LEFT = addDaysToKey(TODAY, -2);

  it("has 34 riders left of 48 once 14 have graduated, on the page, the driver's list and the file; the history stays", async () => {
    const r = await route(college);
    const seats: { id: string; membershipId: string }[] = [];
    for (let i = 0; i < 48; i++) {
      const s = await person(college.id, "STUDENT", `ZZ Gap Rider ${String(i + 1).padStart(2, "0")}`);
      seats.push({ id: (await seat(college, r, s.membershipId)).id, membershipId: s.membershipId });
    }
    expect(await ridersOn(college, r)).toBe(48);
    const office = await as(college, "ADMIN");
    for (const s of seats.slice(0, 14)) expect(await recordDeparture(office, s.membershipId, { reason: "GRADUATED", leftOn: at(LEFT, "12:00") })).toMatchObject({ ok: true });
    expect(await ridersOn(college, r)).toBe(34);
    const admin = await as(college, "ADMIN");
    expect((await listAllotments(admin, { routeId: r.routeId })).allotments).toHaveLength(34);
    expect((await rosterExport(admin, r.busId)).csv.trim().split("\n")).toHaveLength(35);
    const trip = (dateKey: string) => db.trip.create({ data: { schoolId: college.id, assignmentId: r.assignmentId, dateKey, direction: "MORNING" }, select: { id: true } });
    expect((await tripDetail(admin, (await trip(YESTERDAY)).id)).roster).toHaveLength(34);
    expect((await dayTrips(admin, YESTERDAY)).trips[0]).toMatchObject({ riders: 34 });
    // The last day itself, and the days before it, keep the 48 who rode.
    expect((await tripDetail(admin, (await trip(LEFT)).id)).roster).toHaveLength(48);
    expect(await db.transportAllotment.findUniqueOrThrow({ where: { id: seats[0]!.id }, select: { fromDateKey: true, toDateKey: true } })).toEqual({ fromDateKey: "2026-06-15", toDateKey: LEFT });
    // Somebody who left before a leaving ended the seat, and whose seat is still open, is not counted either.
    await db.membership.update({ where: { id: seats[20]!.membershipId }, data: { leftAt: at(LEFT, "12:00") } });
    expect(await ridersOn(college, r)).toBe(33);
    await db.membership.update({ where: { id: seats[20]!.membershipId }, data: { leftAt: null } });

    // A leaving recorded by mistake and undone gives the seat back.
    expect(await undoDeparture(await as(college, "ADMIN"), seats[0]!.membershipId)).toEqual({ ok: true });
    expect(await db.transportAllotment.findUniqueOrThrow({ where: { id: seats[0]!.id }, select: { toDateKey: true } })).toEqual({ toDateKey: null });
    expect(await ridersOn(college, r)).toBe(35);
  }, 120_000);

  it("gives back only what the leaving took: a seat the office had ended stays ended, one with a last day keeps it, one booked ahead begins again", async () => {
    const p = await place("AUTONOMOUS_COLLEGE", "seats");
    const r = await route(p);
    const s = await person(p.id, "STUDENT", "ZZ Gap Three Seats");
    const old = await seat(p, r, s.membershipId, "2026-06-15", addDaysToKey(TODAY, -10));
    const now = await seat(p, r, s.membershipId, addDaysToKey(TODAY, -9), addDaysToKey(TODAY, 5));
    const ahead = await seat(p, r, s.membershipId, addDaysToKey(TODAY, 6), null);
    const ends = async () => (await db.transportAllotment.findMany({ where: { id: { in: [old.id, now.id, ahead.id] } }, orderBy: { fromDateKey: "asc" }, select: { toDateKey: true } })).map((x) => x.toDateKey);
    const office = await as(p, "ADMIN");
    expect(await recordDeparture(office, s.membershipId, { reason: "LEFT", leftOn: at(YESTERDAY, "12:00") })).toMatchObject({ ok: true });
    expect(await ends()).toEqual([addDaysToKey(TODAY, -10), YESTERDAY, addDaysToKey(TODAY, 5)]);
    expect(await undoDeparture(await as(p, "ADMIN"), s.membershipId)).toEqual({ ok: true });
    expect(await ends()).toEqual([addDaysToKey(TODAY, -10), addDaysToKey(TODAY, 5), null]);
  });

  it("leaves a school's seat as it was", async () => {
    const r = await route(school);
    const s = await person(school.id, "STUDENT", "ZZ Gap School Rider");
    const held = await seat(school, r, s.membershipId);
    expect(await recordDeparture(await as(school, "ADMIN"), s.membershipId, { reason: "LEFT", leftOn: at(LEFT, "12:00") })).toMatchObject({ ok: true });
    expect(await db.transportAllotment.findUniqueOrThrow({ where: { id: held.id }, select: { toDateKey: true } })).toEqual({ toDateKey: null });
    expect(await ridersOn(school, r)).toBe(1);
  });
});

describe("EXTRA-C07: a forgotten sign-out in the reading room", () => {
  // Monday 14 and Tuesday 15 September 2026.
  const MON = "2026-09-14", TUE = "2026-09-15";
  const visits = (membershipId: string) => db.readingRoomVisit.findMany({ where: { membershipId }, orderBy: { inAt: "asc" }, select: { dayKey: true, outAt: true } });

  it("records Asha's Tuesday with 120 minutes, and asks the desk to close Monday with the time she left", async () => {
    const asha = await person(college.id, "STUDENT", "ZZ Gap Asha");
    const desk = await as(college, "LIBRARIAN");
    await scanReader(desk, { action: "IN", membershipId: asha.membershipId }, at(MON, "10:00"));
    const tuesday = await scanReader(desk, { action: "IN", membershipId: asha.membershipId }, at(TUE, "10:00"));
    await scanReader(desk, { action: "OUT", membershipId: asha.membershipId }, at(TUE, "12:00"));
    expect(await readingRoomDay(desk, TUE, at(TUE, "12:30"))).toMatchObject({ readers: 1, averageMinutes: 120, inside: 0 });
    expect(tuesday).toMatchObject({ changed: true, earlierOpenDay: MON });
    const monday = await readingRoomDay(desk, MON, at(TUE, "12:30"));
    expect(monday).toMatchObject({ readers: 1, averageMinutes: null, inside: 1, askOutTime: true });

    expect(await html(ReadingRoomPage as never, { day: MON })).toContain('name="outTime"');
    expect(await html(ReadingRoomPage as never)).not.toContain('name="outTime"');

    // "Now" does not close it: the desk is asked for the time.
    await expect(scanReader(desk, { action: "OUT", membershipId: asha.membershipId }, at(TUE, "12:35"))).rejects.toMatchObject({ key: "readingRoom.refuseEarlierVisit", vars: { day: "14/09/2026" } });
    await expect(scanReader(desk, { action: "OUT", membershipId: asha.membershipId, day: MON, outTime: "09:00" }, at(TUE, "12:35"))).rejects.toMatchObject({ key: "readingRoom.refuseOutTime" });
    await scanReader(desk, { action: "OUT", membershipId: asha.membershipId, day: MON, outTime: "13:30" }, at(TUE, "12:35"));
    expect(await readingRoomDay(desk, MON, at(TUE, "12:40"))).toMatchObject({ averageMinutes: 210, inside: 0 });
    expect((await visits(asha.membershipId)).map((v) => [v.dayKey, v.outAt!.toISOString()])).toEqual([[MON, at(MON, "13:30").toISOString()], [TUE, at(TUE, "12:00").toISOString()]]);
  });

  it("still signs out a reader who stayed past midnight, and does not take a visit of the evening before for one", async () => {
    const night = await person(college.id, "STUDENT", "ZZ Gap Night Reader");
    const desk = await as(college, "LIBRARIAN");
    await scanReader(desk, { action: "IN", membershipId: night.membershipId }, at(MON, "23:00"));
    const out = await scanReader(desk, { action: "OUT", membershipId: night.membershipId }, at(TUE, "01:00"));
    expect(out.visit).toMatchObject({ dayKey: MON, minutes: 120 });
    const evening = await person(college.id, "STUDENT", "ZZ Gap Evening Reader");
    await scanReader(desk, { action: "IN", membershipId: evening.membershipId }, at(MON, "21:00"));
    await scanReader(desk, { action: "IN", membershipId: evening.membershipId }, at(TUE, "08:00"));
    // The same press twice is the same visit, on its own day.
    expect((await scanReader(desk, { action: "IN", membershipId: evening.membershipId }, at(TUE, "08:01"))).changed).toBe(false);
    await scanReader(desk, { action: "OUT", membershipId: evening.membershipId }, at(TUE, "08:30"));
    await expect(scanReader(desk, { action: "OUT", membershipId: evening.membershipId }, at(TUE, "08:31"))).rejects.toMatchObject({ key: "readingRoom.refuseEarlierVisit" });
  });

  it("closes a day through the door with the day and the time together, or not at all", async () => {
    const r = await person(college.id, "STUDENT", "ZZ Gap Door Reader");
    await db.readingRoomVisit.create({ data: { schoolId: college.id, membershipId: r.membershipId, dayKey: MON, inAt: at(MON, "10:00") } });
    await as(college, "LIBRARIAN");
    const post = (body: unknown) => roomPost(json("/api/v1/library/reading-room", body));
    expect((await post({ action: "OUT", membershipId: r.membershipId, day: MON })).status).toBe(422);
    expect((await post({ action: "IN", membershipId: r.membershipId, day: MON, outTime: "11:00" })).status).toBe(422);
    expect((await post({ action: "OUT", membershipId: r.membershipId })).status).toBe(409);
    const shut = await post({ action: "OUT", membershipId: r.membershipId, day: MON, outTime: "11:00" });
    expect(await shut.json()).toMatchObject({ visit: { dayKey: MON, minutes: 60 } });
    expect(await (await roomGet(get("/api/v1/library/reading-room"))).json()).not.toHaveProperty("askOutTime");
  });

  it("leaves a school's register as it was", async () => {
    const s = await person(school.id, "STUDENT", "ZZ Gap School Reader");
    const desk = await as(school, "LIBRARIAN");
    await scanReader(desk, { action: "IN", membershipId: s.membershipId }, at(MON, "10:00"));
    const again = await scanReader(desk, { action: "IN", membershipId: s.membershipId }, at(TUE, "10:00"));
    expect(again.changed).toBe(false);
    expect(again).not.toHaveProperty("earlierOpenDay");
    expect((await scanReader(desk, { action: "OUT", membershipId: s.membershipId }, at(TUE, "12:00"))).visit).toMatchObject({ dayKey: MON, minutes: 1560 });
  });
});
