import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import * as React from "react";
import { PrismaClient } from "@prisma/client";
import { PLATFORM_FEATURES } from "@edulink/contracts";
import { PAGE_NOT_FOUND_DIGEST } from "@/lib/access-error";
import { closeMentorship, consentToMentorship, createMentorship, requestMentor } from "@/lib/mentoring";
import { setFeaturesForTests } from "@/lib/platform-features";
import { setActivePlansForTests } from "@/lib/person-plans";
import { searchEverything } from "@/lib/search";
import { createSession, getSession, type ActiveContext } from "@/lib/session";
import { SignedInShell } from "@/components/nav/signed-in-shell";
import { __resetCookies, __setHeaders } from "../tests/stubs/next-headers";
import { GET as meGet } from "@/app/api/v1/me/route";
import { GET as listGet } from "@/app/api/v1/shared/mentoring/route";
import { GET as threadGet } from "@/app/api/v1/shared/mentoring/[threadId]/route";
import { POST as messagePost } from "@/app/api/v1/shared/mentoring/[threadId]/messages/route";
import { POST as askPost } from "@/app/api/v1/community/mentoring/ask/route";
import { GET as optionsGet } from "@/app/api/v1/community/mentoring/options/route";

vi.mock("next/cache", () => ({ revalidatePath: () => undefined, revalidateTag: () => undefined }));

/**
 * A MENTORSHIP THE SCHOOL HAS PAIRED, FOR A PUPIL WITHOUT THE STUDENT PLAN (decision 0012, decision 3; the owner's
 * decision of 18 December 2026). While the plan is asked for, the pupil reads and carries on a mentorship their school
 * paired, at a school not enabled for its students and at one enabled: its doors, its page and its own page, and a
 * message written from either. Where the feature is hidden from them, the menu, the search and /api/v1/me for the
 * phone keep Mentoring while a mentorship their school paired for them lasts; a pupil's own ask, and a mentorship that
 * has ended, are drawn to them on the page and keep nothing of the menu. A new ask for a mentor stays behind the plan,
 * a pupil with none of their own is answered as before, the guardian reads as before, the doors answer each person for
 * their own, and the mentor reads and writes whether they hold the Expert plan or not, with no plan card. The
 * database's owner, with sessions of the suite's own people; on two ZZ schools of its own, removed afterwards.
 */
(globalThis as { React?: typeof React }).React = React;
const db = new PrismaClient();
const STAMP = Date.now();
const ALL = [...PLATFORM_FEATURES];
// Each id is the empty text until it is made, and `people` holds none until one is: every removal below names what it
// removes, whatever the set-up reached.
const school = { n: "", e: "" };
const id: Record<string, string> = {};
const member: Record<string, string> = {};
const thread = { pn: "", pe: "", askN: "", endedN: "", pendN: "" };
const profile = { mentor: "", other: "" };
const people: string[] = [];
const BY_DOOR = "ZZ paired, a word by the door";
const BY_PAGE = "ZZ paired, a word from the page";
const BY_MENTOR = "ZZ paired, a word from the mentor";
const NOT_THEIRS = "ZZ paired, a word in another pupil's";
const ASKED = "ZZ help with a science project, please";
type At = "n" | "e";
type Opts = { schoolId: string | null; role: "STUDENT" | "PARENT" | "EXPERT" };
const pupilAt = (k: At): Opts => ({ schoolId: school[k], role: "STUDENT" });
const EXPERT: Opts = { schoolId: null, role: "EXPERT" };
const PARENT: Opts = { schoolId: null, role: "PARENT" };

const ctx = (key: string, role: ActiveContext["role"], schoolId: string | null): ActiveContext =>
  ({ sessionId: "test", membershipId: member[key] ?? null, schoolId, role, user: { id: id[key]!, name: key, preferredName: null, email: null, avatarKey: null, isMinor: false, isSuperuser: false, isAppAdmin: false } }) as ActiveContext;

/** A session of the suite's own person, as the doors, the shell and the search read it. */
async function signIn(key: string, opts: Opts): Promise<void> {
  __resetCookies();
  __setHeaders({});
  await createSession(id[key]!, opts);
}
async function signedIn(key: string, opts: Opts): Promise<ActiveContext> {
  await signIn(key, opts);
  return (await getSession()) as ActiveContext;
}
const url = (path: string) => `http://localhost${path}`;
const get = (path: string) => new Request(url(path));
const post = (path: string, body: unknown) => new Request(url(path), { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const p = (threadId: string) => ({ params: Promise.resolve({ threadId }) });
type Answer = { status: number; code: string; body: unknown };
/** A door asked under its own route's stamp, as the middleware names it: its status, its refusal's code, its body. */
async function at(route: string, call: () => Promise<Response>): Promise<Answer> {
  __setHeaders({ "x-edulink-route": route });
  try {
    const res = await call();
    const body = (await res.json()) as { code?: string };
    return { status: res.status, code: res.status < 300 ? "" : (body.code ?? ""), body };
  } finally {
    __setHeaders({});
  }
}
const LIST = "/api/v1/shared/mentoring";
const listDoor = () => at(`GET ${LIST}`, () => listGet(get(LIST)));
const threadDoor = (t: string) => at(`GET ${LIST}/${t}`, () => threadGet(get(`${LIST}/${t}`), p(t)));
const messageDoor = (t: string, body: string) => at(`POST ${LIST}/${t}/messages`, () => messagePost(post(`${LIST}/${t}/messages`, { body }), p(t)));
const askDoor = (expertProfileId: string) => at("POST /api/v1/community/mentoring/ask", () => askPost(post("/api/v1/community/mentoring/ask", { expertProfileId, purpose: ASKED })));
const optionsDoor = () => at("GET /api/v1/community/mentoring/options", () => optionsGet());
const meDoor = () => at("GET /api/v1/me", () => meGet());
type Thread = { canPost?: boolean; isGuardian?: boolean; messages?: { body: string; mine: boolean }[] };
const idsOf = (a: Answer) => ((a.body as { threads?: { id: string }[] }).threads ?? []).map((t) => t.id);
const rows = (body: string) => db.mentorMessage.count({ where: { body, threadId: { in: [thread.pn, thread.pe] } } });

/** The session the page modules read, stood in for, as premium-sets-alone.test.ts stands one in. */
function standIn(key: string, role: string, schoolId: string | null) {
  vi.resetModules();
  vi.doMock("@/lib/session", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@/lib/session")>()),
    getSession: async () => ({ user: { id: id[key]!, name: `ZZ Paired ${key}`, preferredName: null, isSuperuser: false, prefs: { locale: "en" } }, schoolId, role, membershipId: member[key] ?? null, sessionId: "zz" }),
  }));
}
function letGo() {
  vi.doUnmock("@/lib/session");
  vi.resetModules();
}
/** The pages, the card, the ask, the panel and the acts, from one registry after the stand-in. */
async function modules() {
  const layout = await import("@/app/(app)/mentoring/layout");
  const page = await import("@/app/(app)/mentoring/page");
  const own = await import("@/app/(app)/mentoring/[threadId]/page");
  const card = await import("@/components/plan-card");
  const ask = await import("@/app/(app)/mentoring/ask-form");
  const panel = await import("@/app/(app)/mentoring/[threadId]/panel");
  const acts = await import("@/app/(app)/mentoring/actions");
  return { Layout: layout.default, Page: page.default, Own: own.default, PlanCard: card.PlanCard, AskForm: ask.AskForm, MentorPanel: panel.MentorPanel, acts };
}
/** Every element of a returned tree, depth first through its children, read without drawing it. */
function elements(node: unknown, out: React.ReactElement[] = []): React.ReactElement[] {
  for (const child of React.Children.toArray(node as React.ReactNode)) {
    if (!React.isValidElement(child)) continue;
    out.push(child);
    elements((child.props as { children?: unknown }).children, out);
  }
  return out;
}
const notFound = (error: unknown) => String((error as { digest?: unknown }).digest ?? "") === PAGE_NOT_FOUND_DIGEST;
/**
 * Mentoring's page as the person stood in for meets it, in words, in this order: "card" (the plan card), "ask" (the
 * form that asks), "thread" (a link to the mentorship named); "nothing" where none is; "not found".
 */
async function pageWords(key: string, role: string, schoolId: string | null, threadId: string): Promise<string> {
  standIn(key, role, schoolId);
  try {
    const m = await modules();
    const all = elements(await m.Layout({ children: await m.Page({ searchParams: Promise.resolve({}) }) }));
    const words = [
      all.some((e) => e.type === m.PlanCard) ? "card" : "",
      all.some((e) => e.type === m.AskForm) ? "ask" : "",
      all.some((e) => (e.props as { href?: unknown }).href === `/mentoring/${threadId}`) ? "thread" : "",
    ].filter(Boolean);
    return words.length > 0 ? words.join(" ") : "nothing";
  } catch (error) {
    if (notFound(error)) return "not found";
    throw error;
  } finally {
    letGo();
  }
}
/** The mentorship's own page, in a word: "thread" where its panel stands, "card", "nothing", or "not found". */
async function threadWords(key: string, role: string, schoolId: string | null, threadId: string): Promise<string> {
  standIn(key, role, schoolId);
  try {
    const m = await modules();
    const all = elements(await m.Layout({ children: await m.Own({ params: Promise.resolve({ threadId }) }) }));
    return all.some((e) => e.type === m.MentorPanel) ? "thread" : all.some((e) => e.type === m.PlanCard) ? "card" : "nothing";
  } catch (error) {
    if (notFound(error)) return "not found";
    throw error;
  } finally {
    letGo();
  }
}
/** A message written from the mentorship's own page, by its act: "posted" or "refused". */
async function sayWord(key: string, schoolId: string, threadId: string, body: string): Promise<string> {
  standIn(key, "STUDENT", schoolId);
  try {
    return (await (await modules()).acts.say(threadId, body)).ok ? "posted" : "refused";
  } finally {
    letGo();
  }
}
/** The page's own ask, by its act, as a pupil stood in for. */
async function askAct(key: string, schoolId: string) {
  standIn(key, "STUDENT", schoolId);
  try {
    return await (await modules()).acts.askForMentor({ expertProfileId: profile.other, purpose: ASKED });
  } finally {
    letGo();
  }
}
/** The hidden entries of the menu the shell draws for a pupil's own session. */
async function hiddenHrefsOf(key: string, k: At): Promise<string[]> {
  const session = (await signedIn(key, pupilAt(k))) as ActiveContext & { role: string };
  const shell = (await SignedInShell({ session, children: null })) as React.ReactElement<{ hiddenHrefs: string[] }>;
  return shell.props.hiddenHrefs;
}
const menuWord = async (key: string, k: At) => ((await hiddenHrefsOf(key, k)).includes("/mentoring") ? "gone" : "kept");
const searchWord = async (key: string, k: At) =>
  (await searchEverything(await signedIn(key, pupilAt(k)), { q: "/mentoring", limit: 50 })).pages.some((h) => h.href === "/mentoring") ? "found" : "none";
const meWord = async (key: string, k: At) => {
  await signIn(key, pupilAt(k));
  return String(((await meDoor()).body as { hidden?: { mentorships?: unknown } }).hidden?.mentorships);
};
const FIVE = ["pn", "bareN", "askN", "endedN", "pendN"];

beforeAll(async () => {
  // The school enabled for its students; no switch of decision 0012 is set on the other.
  for (const k of ["n", "e"] as const) {
    const s = await db.school.create({ data: { name: `ZZ Paired School ${k} ${STAMP}`, slug: `zz-paired-${k}-${STAMP}`, code: `ZMQ${k.toUpperCase()}${String(STAMP).slice(-6)}`, contactEmail: `zz-paired-${k}-${STAMP}@test.invalid`, isTestFixture: true, ...(k === "e" ? { studentPlanOpen: true } : {}) }, select: { id: true } });
    school[k] = s.id;
    await db.academicYear.create({ data: { schoolId: s.id, name: "2026–27", startDate: new Date("2026-06-01T00:00:00Z"), endDate: new Date("2027-04-30T00:00:00Z"), isCurrent: true } });
  }
  const person = async (key: string, role: string | null, schoolId: string | null, flags: Record<string, unknown> = {}) => {
    const user = await db.user.create({ data: { name: `ZZ Paired ${key} ${STAMP}`, email: `zz-paired-${key.toLowerCase()}-${STAMP}@test.invalid`, isTestFixture: true, ...flags }, select: { id: true } });
    id[key] = user.id;
    people.push(user.id);
    if (role && schoolId) member[key] = (await db.membership.create({ data: { userId: user.id, schoolId, role, status: "ACTIVE" }, select: { id: true } })).id;
  };
  for (const key of ["mentor", "other"] as const) {
    await person(key, null, null);
    profile[key] = (await db.expertProfile.create({ data: { userId: id[key]!, headline: `ZZ Paired ${key}`, offering: "MENTORING", publishedAt: new Date() }, select: { id: true } })).id;
  }
  await person("adminN", "ADMIN", school.n);
  await person("adminE", "ADMIN", school.e);
  for (const key of FIVE) await person(key, "STUDENT", school.n, { isMinor: true });
  for (const key of ["pe", "bareE"]) await person(key, "STUDENT", school.e, { isMinor: true });
  for (const [guardian, pupil, k] of [["gn", "pn", "n"], ["ge", "pe", "e"], ["gx", "endedN", "n"]] as const) {
    await person(guardian, null, null);
    await db.guardianship.create({ data: { parentUserId: id[guardian]!, studentMembershipId: member[pupil]!, studentSchoolId: school[k], status: "ACTIVE" } });
  }
  // Paired by the school and agreed to by the guardian, as the office's door and the guardian's do; endedN's is then
  // closed by the school, pendN's waits for a guardian's yes, and askN's is the pupil's own ask; no plan is asked for
  // while they are made.
  for (const [pupil, admin, guardian, k] of [["pn", "adminN", "gn", "n"], ["pe", "adminE", "ge", "e"], ["endedN", "adminN", "gx", "n"]] as const) {
    thread[pupil] = (await createMentorship(ctx(admin, "ADMIN", school[k]), { expertProfileId: profile.mentor, studentMembershipId: member[pupil]!, purpose: `ZZ Paired ${pupil}: engineering routes` })).threadId;
    await consentToMentorship(ctx(guardian, "PARENT", null), thread[pupil]);
  }
  await closeMentorship(ctx("adminN", "ADMIN", school.n), thread.endedN);
  thread.pendN = (await createMentorship(ctx("adminN", "ADMIN", school.n), { expertProfileId: profile.mentor, studentMembershipId: member.pendN!, purpose: "ZZ Paired pendN: engineering routes" })).threadId;
  const asked = await requestMentor(ctx("askN", "STUDENT", school.n), { expertProfileId: profile.mentor, purpose: ASKED });
  expect(asked).toMatchObject({ ok: true });
  if (asked.ok) thread.askN = asked.threadId;
}, 120_000);

afterEach(() => {
  setFeaturesForTests([...PLATFORM_FEATURES]);
  setActivePlansForTests([]);
  __resetCookies();
  __setHeaders({});
});

afterAll(async () => {
  setFeaturesForTests([...PLATFORM_FEATURES]);
  setActivePlansForTests([]);
  __resetCookies();
  __setHeaders({});
  const schools = [school.n, school.e];
  await db.mentorMessage.deleteMany({ where: { schoolId: { in: schools } } });
  await db.mentorThread.deleteMany({ where: { schoolId: { in: schools } } });
  await db.expertProfile.deleteMany({ where: { userId: { in: people } } });
  await db.notification.deleteMany({ where: { userId: { in: people } } });
  await db.auditLog.deleteMany({ where: { OR: [{ schoolId: { in: schools } }, { actorUserId: { in: people } }] } });
  await db.session.deleteMany({ where: { userId: { in: people } } });
  await db.guardianship.deleteMany({ where: { studentSchoolId: { in: schools } } });
  await db.membership.deleteMany({ where: { schoolId: { in: schools } } });
  await db.academicYear.deleteMany({ where: { schoolId: { in: schools } } });
  await db.school.deleteMany({ where: { id: { in: schools } } });
  await db.user.deleteMany({ where: { id: { in: people } } });
  await db.$disconnect();
}, 60_000);

describe("a mentorship paired, without the plan", () => {
  it("a mentorship the school paired is read and carried on by its pupil without the Student plan, at a school not enabled for its students and at one enabled: its doors show it, take a message, and read it back", async () => {
    setActivePlansForTests(["STUDENT"]);
    const seen: Answer[] = [];
    for (const [pupil, k] of [["pn", "n"], ["pe", "e"]] as const) {
      await signIn(pupil, pupilAt(k));
      seen.push(await listDoor(), await messageDoor(thread[pupil], BY_DOOR), await threadDoor(thread[pupil]));
    }
    expect(seen.map((a) => a.status), "the doors, not enabled then enabled").toEqual([200, 201, 200, 200, 201, 200]);
    expect([idsOf(seen[0]!), idsOf(seen[3]!)]).toEqual([[thread.pn], [thread.pe]]);
    for (const read of [seen[2]!, seen[5]!]) {
      const body = read.body as Thread;
      expect(body.canPost).toBe(true);
      expect((body.messages ?? []).filter((m) => m.body === BY_DOOR && m.mine)).toHaveLength(1);
    }
    expect(await rows(BY_DOOR)).toBe(2);
    setFeaturesForTests(ALL.filter((c) => c !== "EXPERT_SESSIONS"));
    await signIn("pn", pupilAt("n"));
    const off = await listDoor();
    expect([off.status, off.code], "the first door, the feature off").toEqual([404, "FEATURE_OFF"]);
  });

  it("nothing a new sign-up reaches is opened: asking for a mentor, and whom to ask, are refused that pupil 404 FEATURE_OFF at the school not enabled and 402 at the one enabled, the page's own ask likewise, a pupil with no mentorship of their own meets the first door as before, and nothing is written", async () => {
    setActivePlansForTests(["STUDENT"]);
    const seen: Answer[] = [];
    for (const [pupil, bare, k] of [["pn", "bareN", "n"], ["pe", "bareE", "e"]] as const) {
      await signIn(pupil, pupilAt(k));
      seen.push(await askDoor(profile.other), await optionsDoor());
      await signIn(bare, pupilAt(k));
      seen.push(await listDoor());
    }
    expect(seen.map((a) => a.status), "a new sign-up and a pupil with none, not enabled then enabled").toEqual([404, 404, 404, 402, 402, 402]);
    expect([seen[0]!.code, seen[3]!.code], "the ask's codes").toEqual(["FEATURE_OFF", "PLAN_REQUIRED"]);
    expect(await askAct("pn", school.n)).toMatchObject({ ok: false });
    expect(await askAct("pe", school.e)).toMatchObject({ ok: false });
    expect(await db.mentorThread.count({ where: { expertProfileId: profile.other } })).toBe(0);
  });

  it("Mentoring's page draws that pupil the mentorship and nothing that offers a new ask, alone at the school not enabled and with the plan card for asking at the one enabled; its own page draws it and takes a message; a pupil with none of their own meets not found, or the plan card alone; a pupil's own ask, or a mentorship that has ended, is drawn to them", async () => {
    setActivePlansForTests(["STUDENT"]);
    const page = [await pageWords("pn", "STUDENT", school.n, thread.pn), await pageWords("pe", "STUDENT", school.e, thread.pe)];
    expect(page, "the page, not enabled then enabled").toEqual(["thread", "card thread"]);
    const own = [await threadWords("pn", "STUDENT", school.n, thread.pn), await threadWords("pe", "STUDENT", school.e, thread.pe)];
    expect(own, "the mentorship's own page").toEqual(["thread", "thread"]);
    const said = [await sayWord("pn", school.n, thread.pn, BY_PAGE), await sayWord("pe", school.e, thread.pe, BY_PAGE)];
    expect(said, "a message from that page").toEqual(["posted", "posted"]);
    expect(await rows(BY_PAGE)).toBe(2);
    const none = [await pageWords("bareN", "STUDENT", school.n, thread.pn), await pageWords("bareE", "STUDENT", school.e, thread.pe)];
    expect(none, "a pupil with none of their own").toEqual(["not found", "card"]);
    const theirs = [await pageWords("askN", "STUDENT", school.n, thread.askN), await pageWords("endedN", "STUDENT", school.n, thread.endedN)];
    expect(theirs, "the page of an ask alone and of an ended one, not enabled").toEqual(["thread", "thread"]);
  });

  it("where signing up with an expert is hidden from a pupil, the menu keeps Mentoring while a mentorship their school paired for them lasts, and not for a pupil with none, an ask alone or one that has ended; nothing else of the feature comes with it, the search follows the menu, /api/v1/me says so for the phone, and with the feature off for everyone nothing is kept", async () => {
    setActivePlansForTests(["STUDENT"]);
    const menu: string[] = [];
    for (const key of FIVE) menu.push(await menuWord(key, "n"));
    expect(menu.join(" "), "the menu: paired, none, an ask alone, an ended one, waiting for a guardian").toBe("kept gone gone gone kept");
    expect([await searchWord("pn", "n"), await searchWord("bareN", "n")], "the search, paired then none").toEqual(["found", "none"]);
    const me: string[] = [];
    for (const key of FIVE) me.push(await meWord(key, "n"));
    expect(me.join(" "), "what /me says: paired, none, an ask alone, an ended one, waiting for a guardian").toBe("true false false false true");
    setFeaturesForTests(ALL.filter((c) => c !== "TEACHER_SESSIONS"));
    const hidden = await hiddenHrefsOf("pn", "n");
    expect([hidden.includes("/mentoring"), hidden.includes("/sessions")], "Mentoring, Sessions").toEqual([false, true]);
    setFeaturesForTests(ALL);
    expect(await menuWord("pe", "e"), "the menu at the school enabled").toBe("kept");
    setFeaturesForTests(ALL.filter((c) => c !== "EXPERT_SESSIONS"));
    expect(await menuWord("pn", "n"), "with the feature off for everyone").toBe("gone");
  });

  it("each pupil's guardian reads the mentorship and its messages at either school, plan or not, at its doors and on its page, as before, and not the other family's", async () => {
    setActivePlansForTests(["STUDENT"]);
    const seen: Answer[] = [];
    for (const [guardian, pupil] of [["gn", "pn"], ["ge", "pe"]] as const) {
      await signIn(guardian, PARENT);
      seen.push(await listDoor(), await threadDoor(thread[pupil]));
    }
    expect(seen.map((a) => a.status), "the guardians' doors").toEqual([200, 200, 200, 200]);
    for (const read of [seen[1]!, seen[3]!]) expect(read.body).toMatchObject({ isGuardian: true, canPost: false });
    const pages = [await pageWords("gn", "PARENT", null, thread.pn), await pageWords("ge", "PARENT", null, thread.pe)];
    expect(pages, "the guardians' pages").toEqual(["thread", "thread"]);
    const others: number[] = [];
    for (const [guardian, theirs] of [["gn", "pe"], ["ge", "pn"]] as const) {
      await signIn(guardian, PARENT);
      others.push((await threadDoor(thread[theirs])).status);
    }
    expect(others, "another family's, the guardians").toEqual([404, 404]);
  });

  it("the doors answer each person for their own: another pupil's mentorship is not found to a pupil without the plan at either school, and nothing is written in it", async () => {
    setActivePlansForTests(["STUDENT"]);
    const read: number[] = [];
    const wrote: number[] = [];
    for (const [bare, theirs, k] of [["bareN", "pn", "n"], ["bareE", "pe", "e"]] as const) {
      await signIn(bare, pupilAt(k));
      read.push((await threadDoor(thread[theirs])).status);
      wrote.push((await messageDoor(thread[theirs], NOT_THEIRS)).status);
    }
    expect(read, "another pupil's, not enabled then enabled").toEqual([404, 404]);
    expect(wrote, "writing in another pupil's").toEqual([404, 404]);
    expect(await rows(NOT_THEIRS)).toBe(0);
  });

  it("its mentor reads it and writes in it without the Expert plan, at its doors and on its page, with no plan card; another expert without the plan finds it at neither door", async () => {
    setActivePlansForTests(["STUDENT", "EXPERT"]);
    await signIn("mentor", EXPERT);
    const seen = [await listDoor(), await messageDoor(thread.pn, BY_MENTOR), await threadDoor(thread.pn)];
    expect(seen.map((a) => a.status), "the mentor's doors").toEqual([200, 201, 200]);
    expect(idsOf(seen[0]!)).toEqual(expect.arrayContaining([thread.pn, thread.pe]));
    expect(await pageWords("mentor", "EXPERT", null, thread.pn), "the mentor's page").toBe("thread");
    await signIn("other", EXPERT);
    const other = [(await threadDoor(thread.pn)).status, (await messageDoor(thread.pn, NOT_THEIRS)).status];
    expect(other, "another expert's, the thread and a word").toEqual([404, 404]);
    expect(await rows(NOT_THEIRS)).toBe(0);
  });
});
