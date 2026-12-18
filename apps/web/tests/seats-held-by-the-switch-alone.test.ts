import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import React from "react";
import { PrismaClient } from "@prisma/client";
import { gigSettings } from "@/lib/gig-questions";
import { bookSeat, closeBooking, offerSlot, setTeacherGuidance } from "@/lib/gig-sessions";
import { setActivePlansForTests } from "@/lib/person-plans";
import { PLATFORM_FEATURES, setFeaturesForTests } from "@/lib/platform-features";
import { PAGE_NOT_FOUND_DIGEST } from "@/lib/access-error";
import { createSession, type ActiveContext } from "@/lib/session";
import { PlanCard } from "@/components/plan-card";
import { __resetCookies, __setHeaders } from "../tests/stubs/next-headers";
import { GET as seatsGet } from "@/app/api/v1/gigs/sessions/route";
import { POST as bookPost } from "@/app/api/v1/gigs/sessions/book/route";
import { GET as joinGet } from "@/app/api/v1/gigs/sessions/[bookingId]/join/route";
import { POST as cancelPost } from "@/app/api/v1/gigs/sessions/[bookingId]/cancel/route";
import { POST as unheldPost } from "@/app/api/v1/gigs/sessions/[bookingId]/unheld/route";
import { POST as ratePost } from "@/app/api/v1/gigs/sessions/[bookingId]/rate/route";
import Layout from "@/app/(app)/sessions/layout";
import SessionsPage from "@/app/(app)/sessions/page";
import JoinSessionPage from "@/app/(app)/sessions/[bookingId]/join/page";
import { cancelSeatAction, rateAction, unheldAction } from "@/app/(app)/sessions/actions";

vi.mock("next/cache", () => ({ revalidatePath: () => undefined, revalidateTag: () => undefined }));

/**
 * A SEAT ALREADY HELD STAYS THE FAMILY'S WHATEVER THE PLAN (decision 0008's amendment of 16 December 2026; decision
 * 0012, point 22). The family's doors of a seat held (its seats read, giving one up, saying it was not held, rating
 * it), the family's sessions page and its three acts ask no plan of a family that holds the seat, as joining it does.
 * Giving one up, saying it was not held and rating it ask the platform switch of the seat's own kind, as joining it
 * does, so a seat in an expert's time is not acted on while expert sessions are switched off, nor one in a teacher's
 * time while teacher sessions are. So, with teacher sessions switched off for the platform, a pupil without the
 * Student plan reads, joins, gives up, says was not held and rates the seats they hold in an expert's times, at a
 * school enabled for its students and at one that is not, and their guardian does the same. Where no seat is listed,
 * a pupil who may book neither kind is answered as booking answers them, and a seat that is none of theirs is not
 * found; the booking door still refuses that pupil an expert's time. A provider whose plan has ended cancels a seat
 * in their own time, and opens its room, by the switch alone (decision 0006). The database's owner, with sessions of
 * the suite's own people; on two ZZ schools of its own, removed afterwards.
 */
(globalThis as { React?: typeof React }).React = React;
const db = new PrismaClient();
const STAMP = Date.now();
const HOUR = 3_600_000;
const PURPOSE = "ZZ a question about marine biology";
const WITHOUT_TEACHER = PLATFORM_FEATURES.filter((c) => c !== "TEACHER_SESSIONS");
const WITHOUT_EXPERT = PLATFORM_FEATURES.filter((c) => c !== "EXPERT_SESSIONS");
let saved: Awaited<ReturnType<typeof gigSettings>> | null = null;
// Each school's id is the empty text until it is made, and the people's ids are kept as each is made: every removal
// below names what it removes, whatever the set-up reached.
const school = { enabled: "", shut: "" };
const id: Record<string, string> = {};
const member: Record<string, string> = {};
const people: string[] = [];
const slotOf: Record<string, string> = {};
const seat: Record<string, string> = {};
// Each time is named by its seat's words, and a page is read for that name as a whole text.
const title = (key: string) => `ZZ Seats Held ${STAMP} ${key}`;
// The seats a guardian books for their child at each school; at the enabled school also the expert's own seat and
// three seats that the switches of their own kind decide, one of them in a teacher's time.
const WORDS = ["doorsAhead", "doorsEnded", "doorsHeld", "actsAhead", "actsEnded", "actsHeld", "guardianAhead", "guardianEnded", "guardianHeld"];
const MORE = ["expertsOwn", "offAhead", "offEnded", "offHeld"];
type At = "enabled" | "shut";
const PUPIL: Record<At, string> = { enabled: "pupilEnabled", shut: "pupilShut" };
const GUARDIAN: Record<At, string> = { enabled: "guardianEnabled", shut: "guardianShut" };
const PLAIN: Record<At, string> = { enabled: "plainEnabled", shut: "plainShut" };

const ctx = (key: string, role: ActiveContext["role"], schoolId: string | null): ActiveContext =>
  ({ sessionId: "test", membershipId: member[key] ?? null, schoolId, role, user: { id: id[key]!, name: key, preferredName: null, email: null, avatarKey: null, isMinor: false, isSuperuser: false, isAppAdmin: false } }) as ActiveContext;

let n = 0;
const offer = async (who: ActiveContext, key: string) => {
  n += 1;
  const result = await offerSlot(who, { kind: "ONE_TO_ONE", title: title(key), startsAt: new Date(Date.now() + 72 * HOUR + n * 90 * 60_000).toISOString(), meetingUrl: `https://meet.jit.si/zz-seatsheld-${STAMP}-${n}` });
  if (!result.ok) throw new Error(`offer refused: ${result.errorKey}`);
  slotOf[key] = result.slotId;
  return result.slotId;
};
/** A guardian takes a seat for their child: confirmed at once, the guardian's own booking. */
const book = async (at: At, slotId: string) => {
  const booked = await bookSeat(ctx(GUARDIAN[at], "PARENT", null), { slotId, studentMembershipId: member[PUPIL[at]]!, purpose: PURPOSE });
  if (!booked.ok || booked.status !== "CONFIRMED") throw new Error(`booking refused: ${booked.ok ? booked.status : booked.errorKey}`);
  return booked.bookingId;
};

/** A session of the suite's own person, as the doors, the pages and the acts read it. */
async function signedIn(key: string, opts: { schoolId: string | null; role: "STUDENT" | "PARENT" | "EXPERT" }): Promise<void> {
  __resetCookies();
  __setHeaders({});
  await createSession(id[key]!, opts);
}
const url = (path: string) => `http://localhost${path}`;
const post = (path: string, body: unknown) => new Request(url(path), { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const params = (bookingId: string) => ({ params: Promise.resolve({ bookingId }) });
type Answer = { status: number; code: string; body: unknown };
/** A door asked under its own route's stamp, as the middleware names it: its status, its refusal's code, its body. */
async function door(route: string, call: () => Promise<Response>): Promise<Answer> {
  __setHeaders({ "x-edulink-route": route });
  const res = await call();
  const body = (await res.json()) as { code?: string };
  return { status: res.status, code: res.status === 200 ? "" : (body.code ?? ""), body };
}
const seatsDoor = () => door("GET /api/v1/gigs/sessions", () => seatsGet());
const joinDoor = (b: string) => door(`GET /api/v1/gigs/sessions/${b}/join`, () => joinGet(new Request(url(`/api/v1/gigs/sessions/${b}/join`)), params(b)));
const cancelDoor = (b: string, reason = "") => door(`POST /api/v1/gigs/sessions/${b}/cancel`, () => cancelPost(post(`/api/v1/gigs/sessions/${b}/cancel`, { reason }), params(b)));
const unheldDoor = (b: string) => door(`POST /api/v1/gigs/sessions/${b}/unheld`, () => unheldPost(post(`/api/v1/gigs/sessions/${b}/unheld`, {}), params(b)));
const rateDoor = (b: string, rating: number) => door(`POST /api/v1/gigs/sessions/${b}/rate`, () => ratePost(post(`/api/v1/gigs/sessions/${b}/rate`, { rating }), params(b)));
const SHORT: Record<string, string> = { NOT_FOUND: "nf", PLAN_REQUIRED: "plan", FEATURE_OFF: "off" };
const short = (a: Answer) => SHORT[a.code] ?? (a.code || String(a.status));

/** The words of an element tree, read without drawing it: every text under each element's children. */
function texts(node: unknown, out: string[] = []): string[] {
  if (typeof node === "string" || typeof node === "number") out.push(String(node));
  else if (Array.isArray(node)) for (const part of node) texts(part, out);
  else if (node && typeof node === "object" && "props" in node) texts((node as { props: { children?: unknown } }).props.children, out);
  return out;
}
const THE_PAGE = React.createElement("p", null, "ZZ the page");
/**
 * A page under the sessions layout, under its own path's stamp, in a word: "card" where the plan card is drawn in its
 * place, "gone" where it is not found, "room" where the browser is sent on to the room, "page" where it draws the seat
 * named, and "empty" where it draws without it.
 */
async function page(route: string, draw: () => Promise<unknown>, named: string): Promise<string> {
  __setHeaders({ "x-edulink-route": route });
  try {
    const gated = (await Layout({ children: THE_PAGE })) as React.ReactElement | null;
    if (gated !== THE_PAGE) return gated?.type === PlanCard ? "card" : "other";
    const drawn = (await draw()) as React.ReactElement | null;
    if (drawn?.type === PlanCard) return "card";
    return texts(drawn).includes(named) ? "page" : "empty";
  } catch (error) {
    const digest = String((error as { digest?: unknown }).digest ?? "");
    if (digest === PAGE_NOT_FOUND_DIGEST) return "gone";
    if (digest.startsWith("NEXT_REDIRECT")) return "room";
    throw error;
  }
}
const sessionsPage = (named: string) => page("GET /sessions", () => SessionsPage({ searchParams: Promise.resolve({}) }), named);
const joinPage = (b: string) => page(`GET /sessions/${b}/join`, () => JoinSessionPage({ params: Promise.resolve({ bookingId: b }) }), "");
/** One of the family's three acts on the sessions page, as the page posts it: "ok", or "no" with its sentence. */
async function act(call: () => Promise<{ ok: boolean }>): Promise<string> {
  __setHeaders({ "x-edulink-route": "POST /sessions" });
  return (await call()).ok ? "ok" : "no";
}
const statusOf = async (key: string) => (await db.gigBooking.findUniqueOrThrow({ where: { id: seat[key]! }, select: { status: true } })).status;
const ratingOf = async (key: string) => String((await db.gigBooking.findUniqueOrThrow({ where: { id: seat[key]! }, select: { rating: true } })).rating);
type Family = { children: { bookings: { id: string }[]; open: unknown[]; series: unknown[] }[] };

/** The first two cases' reading, as the pupil at one school: the five doors, then the two pages and the three acts. */
async function asThePupil(at: At) {
  const k = (word: string) => seat[`${at} ${word}`]!;
  await signedIn(PUPIL[at], { schoolId: school[at], role: "STUDENT" });
  const seats = await seatsDoor();
  const joined = await joinDoor(k("doorsAhead"));
  const room = await joinPage(k("doorsAhead"));
  const given = await cancelDoor(k("doorsAhead"));
  const unheld = await unheldDoor(k("doorsEnded"));
  const rated = await rateDoor(k("doorsHeld"), 5);
  const acts = [await act(() => cancelSeatAction(k("actsAhead"), "")), await act(() => unheldAction(k("actsEnded"))), await act(() => rateAction(k("actsHeld"), 5, ""))];
  const drawn = await sessionsPage(title(`${at} actsEnded`));
  return { doors: [seats, joined, given, unheld, rated].map((a) => a.status).join(" "), drawn: [room, ...acts, drawn].join(" "), body: seats.body as Family };
}
/** …and what the seats came to: given up, said not held and rated, by the doors and by the acts. */
const seatsNow = async (at: At) =>
  [await statusOf(`${at} doorsAhead`), await statusOf(`${at} actsAhead`), await statusOf(`${at} doorsEnded`), await statusOf(`${at} actsEnded`), await ratingOf(`${at} doorsHeld`), await ratingOf(`${at} actsHeld`)].join(" ");
const SIX = ["doorsAhead", "doorsEnded", "doorsHeld", "actsAhead", "actsEnded", "actsHeld"];

beforeAll(async () => {
  saved = await gigSettings();
  // Fourteen free seats for the pupil at the enabled school.
  await db.gigSettings.update({ where: { id: "gigs" }, data: { pupilFreeOneToOnes: 16, pupilFreeWorkshops: 5, freeCancelHours: 12, workshopMaxSeats: 30, expertStartOneToOnes: 10, expertStartWorkshops: 4, expertMonthlyOneToOnes: 2, expertQuarterlyWorkshops: 1, teacherMonthlyGuidance: 4 } });
  // The enabled school is enabled for its students; no switch of decision 0012 is set on the other.
  for (const [at, open] of [["enabled", true], ["shut", false]] as const) {
    const s = await db.school.create({ data: { name: `ZZ Seats Held School ${at} ${STAMP}`, slug: `zz-seatsheld-${at}-${STAMP}`, code: `ZXH${at === "enabled" ? "E" : "S"}${String(STAMP).slice(-6)}`, contactEmail: `zz-seatsheld-${at}-${STAMP}@test.invalid`, isTestFixture: true, studentPlanOpen: open }, select: { id: true } });
    school[at] = s.id;
    await db.academicYear.create({ data: { schoolId: s.id, name: "2026–27", startDate: new Date("2026-06-01T00:00:00Z"), endDate: new Date("2027-04-30T00:00:00Z"), isCurrent: true } });
  }
  const person = async (key: string, role: string | null, schoolId: string | null, flags: Record<string, unknown> = {}) => {
    const user = await db.user.create({ data: { name: `ZZ Seats Held ${key} ${STAMP}`, email: `zz-seatsheld-${key.toLowerCase()}-${STAMP}@test.invalid`, isTestFixture: true, ...flags }, select: { id: true } });
    id[key] = user.id;
    people.push(user.id);
    if (role && schoolId) member[key] = (await db.membership.create({ data: { userId: user.id, schoolId, role, status: "ACTIVE" }, select: { id: true } })).id;
  };
  await person("expert", null, null);
  await db.expertProfile.create({ data: { userId: id.expert!, headline: "ZZ Marine biologist", offering: "BOTH", publishedAt: new Date() } });
  await person("teacher", "TEACHER", school.enabled);
  await person("office", "ADMIN", school.enabled);
  for (const at of ["enabled", "shut"] as const) {
    await person(PUPIL[at], "STUDENT", school[at], { isMinor: true });
    await person(GUARDIAN[at], null, null);
    await db.guardianship.create({ data: { parentUserId: id[GUARDIAN[at]]!, studentMembershipId: member[PUPIL[at]]!, studentSchoolId: school[at], status: "ACTIVE" } });
    await person(PLAIN[at], "STUDENT", school[at], { isMinor: true });
  }
  expect(await setTeacherGuidance(ctx("office", "ADMIN", school.enabled), true)).toMatchObject({ ok: true, guidanceOn: true });
  const expert = ctx("expert", "EXPERT", null);
  for (const at of ["enabled", "shut"] as const) {
    for (const word of at === "enabled" ? [...WORDS, ...MORE] : WORDS) seat[`${at} ${word}`] = await book(at, await offer(expert, `${at} ${word}`));
  }
  seat["enabled teacherAhead"] = await book("enabled", await offer(ctx("teacher", "TEACHER", school.enabled), "enabled teacherAhead"));
  await offer(expert, "openTime");
  // Each ended time and each held one is put in the past, and the expert closes each held one as held.
  for (const key of Object.keys(seat).filter((k) => k.endsWith("Ended") || k.endsWith("Held"))) {
    await db.gigSlot.update({ where: { id: slotOf[key]! }, data: { startsAt: new Date(Date.now() - 2 * HOUR), endsAt: new Date(Date.now() - HOUR) } });
    if (key.endsWith("Held")) expect(await closeBooking(expert, seat[key]!, "DELIVERED")).toMatchObject({ ok: true });
  }
}, 120_000);

afterEach(() => {
  setFeaturesForTests([...PLATFORM_FEATURES]);
  setActivePlansForTests([]);
  __resetCookies();
  __setHeaders({});
});

afterAll(async () => {
  if (saved) await db.gigSettings.update({ where: { id: "gigs" }, data: saved });
  setFeaturesForTests([...PLATFORM_FEATURES]);
  setActivePlansForTests([]);
  __resetCookies();
  __setHeaders({});
  const schools = [school.enabled, school.shut];
  await db.gigSlot.deleteMany({ where: { providerUserId: { in: people } } });
  await db.notification.deleteMany({ where: { userId: { in: people } } });
  await db.auditLog.deleteMany({ where: { OR: [{ schoolId: { in: schools } }, { actorUserId: { in: people } }] } });
  await db.session.deleteMany({ where: { userId: { in: people } } });
  await db.entitlement.deleteMany({ where: { userId: { in: people } } });
  await db.guardianship.deleteMany({ where: { studentSchoolId: { in: schools } } });
  await db.membership.deleteMany({ where: { schoolId: { in: schools } } });
  await db.school.deleteMany({ where: { id: { in: schools } } });
  await db.user.deleteMany({ where: { id: { in: people } } });
  await db.$disconnect();
}, 60_000);

describe("a seat already held, by the platform switch alone (decision 0008, amendment of 16 December 2026)", () => {
  it("with teacher sessions off, a pupil without the plan at a school enabled for its students reads, joins, gives up, says was not held and rates the seats they hold in an expert's times, at the doors, on the pages and by the acts", async () => {
    setFeaturesForTests(WITHOUT_TEACHER);
    setActivePlansForTests(["STUDENT"]);
    const met = await asThePupil("enabled");
    expect(met.doors, "the doors").toBe("200 200 200 200 200");
    expect(met.drawn, "the pages and the acts").toBe("room ok ok ok page");
    const child = met.body.children[0]!;
    expect(SIX.every((word) => child.bookings.some((b) => b.id === seat[`enabled ${word}`])), "the six seats listed").toBe(true);
    expect(`${child.open.length} ${child.series.length}`, "times and series open").toBe("0 0");
    expect(await seatsNow("enabled"), "the seats now").toBe("CANCELLED CANCELLED UNHELD UNHELD 5 5");
  });

  it("the same at a school not enabled for its students, from whose pupils without the plan signing up with an expert is hidden", async () => {
    setFeaturesForTests(WITHOUT_TEACHER);
    setActivePlansForTests(["STUDENT"]);
    const met = await asThePupil("shut");
    expect(met.doors, "the doors").toBe("200 200 200 200 200");
    expect(met.drawn, "the pages and the acts").toBe("room ok ok ok page");
    const child = met.body.children[0]!;
    expect(SIX.every((word) => child.bookings.some((b) => b.id === seat[`shut ${word}`])), "the six seats listed").toBe(true);
    expect(`${child.open.length} ${child.series.length}`, "times and series open").toBe("0 0");
    expect(await seatsNow("shut"), "the seats now").toBe("CANCELLED CANCELLED UNHELD UNHELD 5 5");
  });

  it("through a guardian, at either school, the five doors of a seat held answer the guardian 200 (a guardian needs no plan of their own)", async () => {
    setFeaturesForTests(WITHOUT_TEACHER);
    setActivePlansForTests(["STUDENT"]);
    const through: string[] = [];
    for (const at of ["enabled", "shut"] as const) {
      const k = (word: string) => seat[`${at} ${word}`]!;
      await signedIn(GUARDIAN[at], { schoolId: null, role: "PARENT" });
      const answers = [await seatsDoor(), await joinDoor(k("guardianAhead")), await cancelDoor(k("guardianAhead")), await unheldDoor(k("guardianEnded")), await rateDoor(k("guardianHeld"), 4)];
      through.push(answers.map((a) => a.status).join(" "));
    }
    expect(through[0], "through the guardian, enabled").toBe("200 200 200 200 200");
    expect(through[1], "through the guardian, shut").toBe("200 200 200 200 200");
    for (const at of ["enabled", "shut"] as const) {
      expect([await statusOf(`${at} guardianAhead`), await statusOf(`${at} guardianEnded`), await ratingOf(`${at} guardianHeld`)].join(" ")).toBe("CANCELLED UNHELD 4");
    }
  });

  it("where no seat is listed, a pupil who may book neither kind is answered at the door and on the page as booking answers them, the plan at the enabled school and not found at the other, and a seat that is none of theirs is not found", async () => {
    setFeaturesForTests(WITHOUT_TEACHER);
    setActivePlansForTests(["STUDENT"]);
    const doors: string[] = [];
    const pages: string[] = [];
    const others: string[] = [];
    for (const at of ["enabled", "shut"] as const) {
      const k = (word: string) => seat[`${at} ${word}`]!;
      await signedIn(PLAIN[at], { schoolId: school[at], role: "STUDENT" });
      doors.push(String((await seatsDoor()).status));
      pages.push(await sessionsPage(title(`${at} actsEnded`)));
      // The other family's three seats at the same school, at the three doors that act on a seat.
      others.push(short(await cancelDoor(k("guardianAhead"))), short(await unheldDoor(k("guardianEnded"))), short(await rateDoor(k("guardianHeld"), 1)));
    }
    expect([...doors, ...pages].join(" "), "no seat listed").toBe("402 404 card gone");
    expect(others.join(" "), "another family's seats").toBe("nf nf nf nf nf nf");
  });

  it("nothing a sign-up reaches is opened: the booking door refuses an expert's time to that pupil, the plan's 402 at the enabled school and 404 at the other, and no seat is written", async () => {
    setFeaturesForTests(WITHOUT_TEACHER);
    setActivePlansForTests(["STUDENT"]);
    const booking: string[] = [];
    for (const at of ["enabled", "shut"] as const) {
      await signedIn(PUPIL[at], { schoolId: school[at], role: "STUDENT" });
      booking.push(String((await door("POST /api/v1/gigs/sessions/book", () => bookPost(post("/api/v1/gigs/sessions/book", { slotId: slotOf.openTime, purpose: PURPOSE })))).status));
    }
    expect(booking.join(" "), "booking an expert's time").toBe("402 404");
    expect(await db.gigBooking.count({ where: { slotId: slotOf.openTime! } })).toBe(0);
  });

  it("a provider whose plan has ended cancels a seat in their own time, and opens its room on the join page, by the platform switch alone (decision 0006)", async () => {
    setFeaturesForTests(WITHOUT_TEACHER);
    setActivePlansForTests(["STUDENT", "EXPERT"]);
    // The expert's Expert plan ended an hour ago.
    await db.entitlement.create({ data: { userId: id.expert!, feature: "EXPERT_SESSIONS", source: "GRANT", planCode: "EXPERT", validFrom: new Date(Date.now() - 48 * HOUR), validTo: new Date(Date.now() - HOUR) } });
    await signedIn("expert", { schoolId: null, role: "EXPERT" });
    const room = await joinPage(seat["enabled expertsOwn"]!);
    const cancelled = await cancelDoor(seat["enabled expertsOwn"]!, "ZZ the expert cannot hold it");
    expect(`${room} ${cancelled.status}`, "the expert").toBe("room 200");
    expect(await statusOf("enabled expertsOwn")).toBe("CANCELLED");
  });

  it("a seat is given up, said not held and rated only while its own kind of session is switched on, as it is joined: with expert sessions off a guardian's three acts on their child's seats in an expert's times, and with teacher sessions off a pupil's on a seat in a teacher's time, answer 404 FEATURE_OFF and change nothing", async () => {
    setActivePlansForTests(["STUDENT"]);
    setFeaturesForTests(WITHOUT_EXPERT);
    await signedIn("guardianEnabled", { schoolId: null, role: "PARENT" });
    const answers = [await cancelDoor(seat["enabled offAhead"]!), await unheldDoor(seat["enabled offEnded"]!), await rateDoor(seat["enabled offHeld"]!, 4)];
    setFeaturesForTests(WITHOUT_TEACHER);
    await signedIn("pupilEnabled", { schoolId: school.enabled, role: "STUDENT" });
    answers.push(await cancelDoor(seat["enabled teacherAhead"]!));
    expect(answers.map((a) => a.status).join(" "), "switched off").toBe("404 404 404 404");
    expect(answers.map((a) => a.code)).toEqual(["FEATURE_OFF", "FEATURE_OFF", "FEATURE_OFF", "FEATURE_OFF"]);
    expect([await statusOf("enabled offAhead"), await statusOf("enabled offEnded"), await ratingOf("enabled offHeld"), await statusOf("enabled teacherAhead")].join(" ")).toBe("CONFIRMED CONFIRMED null CONFIRMED");
  });
});
