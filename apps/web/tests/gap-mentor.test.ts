/**
 * AN ADULT COLLEGE STUDENT'S MENTOR (EXTRA-P06; the owner's answer of 22 December 2026, "Yes, the student", decision
 * 0002's amendment of that day). From eighteen a college student alone agrees to an outside mentor; a guardian reads the
 * conversation, sees it in their list and is told of new messages only where the student shares MESSAGES with them; the
 * office reads as before. Under eighteen, with no date of birth on record, and at a school, a guardian agrees, reads and
 * is told as before.
 *
 * The entry's own case: Meera is 20 and has shared nothing with her father, and writes to her mentor about leaving her
 * course. src/lib/db.ts connects as the app role, so every read and write runs under the row policies as a request's
 * does; set-up, clean-up and read-back use a second, owner client. One ZZ college and one ZZ school of this suite's own,
 * removed by the ids it collected.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";

const ENV = await vi.hoisted(async () => {
  const app = process.env.DATABASE_APP_URL;
  const admin = process.env.DATABASE_ADMIN_URL;
  let split = false;
  try {
    split = Boolean(app && admin && new URL(app).username !== new URL(admin).username);
  } catch {
    split = false;
  }
  if (split) process.env.DATABASE_URL = app;
  return { split, admin };
});
vi.mock("next/cache", () => ({ revalidatePath: () => undefined, revalidateTag: () => undefined }));

import { PrismaClient } from "@prisma/client";
import { PLATFORM_FEATURES } from "@edulink/contracts";
import { en } from "@/lib/i18n/en";
import { createSession, getSession, type ActiveContext } from "@/lib/session";
import { setFeaturesForTests } from "@/lib/platform-features";
import { setActivePlansForTests } from "@/lib/person-plans";
import { setStudentConsent } from "@/lib/student-consent";
import { forSchool } from "@/lib/tenant-context";
import { decideMentorRequest, endLeaversMentorships, requestMentor } from "@/lib/mentoring";
import { __resetCookies, __setHeaders } from "../tests/stubs/next-headers";
import { GET as listGet } from "@/app/api/v1/shared/mentoring/route";
import { GET as threadGet } from "@/app/api/v1/shared/mentoring/[threadId]/route";
import { POST as messagePost } from "@/app/api/v1/shared/mentoring/[threadId]/messages/route";
import { POST as pairPost } from "@/app/api/v1/community/mentoring/pair/route";
import { POST as consentPost } from "@/app/api/v1/community/mentoring/[threadId]/consent/route";
import { POST as closePost } from "@/app/api/v1/community/mentoring/[threadId]/close/route";
import { GET as optionsGet } from "@/app/api/v1/community/mentoring/options/route";
import MentorThreadPage from "@/app/(app)/mentoring/[threadId]/page";
import MentoringPage from "@/app/(app)/mentoring/page";
import { consent as consentAct } from "@/app/(app)/mentoring/actions";

(globalThis as { React?: typeof React }).React = React;
const owner = new PrismaClient(ENV.admin ? { datasourceUrl: ENV.admin } : undefined);
const STAMP = Date.now();
const MAIL = (who: string) => `zz-gap-mentor-${who}-${STAMP}@test.invalid`;
const DAY = 86_400_000;
const LEAVING = "I am thinking of leaving my course.";
const id: Record<string, string> = {};
const member: Record<string, string> = {};
const school = { college: "", school: "" };
const people: string[] = [];
let profile = "";

/** The date of birth of somebody who turns eighteen on the college's own day after today. */
const eighteenTomorrow = (): Date => {
  const [y, m, d] = new Date(Date.now() + DAY).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }).split("-").map(Number);
  return new Date(Date.UTC(y! - 18, m! - 1, d!));
};

const outside = { PARENT: true, EXPERT: true } as Record<string, boolean>;
async function signIn(who: string, role: string, at: keyof typeof school = "college"): Promise<ActiveContext> {
  __resetCookies();
  __setHeaders({});
  await createSession(id[who]!, outside[role] ? { schoolId: null, role: role as never } : { schoolId: school[at], role: role as never });
  return (await getSession())!;
}
type Answer = { status: number; body: Record<string, unknown> };
async function door(route: string, call: () => Promise<Response>): Promise<Answer> {
  __setHeaders({ "x-edulink-route": route });
  try {
    const res = await call();
    return { status: res.status, body: (await res.json()) as Record<string, unknown> };
  } finally {
    __setHeaders({});
  }
}
const req = (path: string, body?: unknown) => new Request(`http://localhost${path}`, body === undefined ? undefined : { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const p = (threadId: string) => ({ params: Promise.resolve({ threadId }) });
const S = "/api/v1/shared/mentoring";
const C = "/api/v1/community/mentoring";
const list = () => door(`GET ${S}`, () => listGet(req(S)));
const read = (t: string) => door(`GET ${S}/${t}`, () => threadGet(req(`${S}/${t}`), p(t)));
const say = (t: string, body: string) => door(`POST ${S}/${t}/messages`, () => messagePost(req(`${S}/${t}/messages`, { body }), p(t)));
const agree = (t: string) => door(`POST ${C}/${t}/consent`, () => consentPost(req(`${C}/${t}/consent`, {}), p(t)));
const end = (t: string) => door(`POST ${C}/${t}/close`, () => closePost(req(`${C}/${t}/close`, {}), p(t)));
const listed = (a: Answer) => ((a.body.threads ?? []) as { id: string }[]).map((t) => t.id);
const rowOf = (a: Answer, t: string) => ((a.body.threads ?? []) as Record<string, unknown>[]).find((x) => x.id === t);

/** The school's office pairs the pupil by the door. */
async function pair(pupil: string, at: keyof typeof school = "college"): Promise<string> {
  await signIn(at === "college" ? "office" : "head", "ADMIN", at);
  const made = await door(`POST ${C}/pair`, () => pairPost(req(`${C}/pair`, { expertProfileId: profile, studentMembershipId: member[pupil], purpose: "Finding a way into marine biology" })));
  expect(made.status, JSON.stringify(made.body)).toBe(201);
  return made.body.threadId as string;
}
const told = async (who: string, threadId: string) => (await owner.notification.findMany({ where: { userId: id[who]!, url: `/mentoring/${threadId}` }, orderBy: { createdAt: "asc" }, select: { titleKey: true } })).map((n) => n.titleKey);
const status = async (t: string) => (await owner.mentorThread.findUniqueOrThrow({ where: { id: t }, select: { status: true } })).status;
const places = async () => (await owner.expertProfile.findUniqueOrThrow({ where: { id: profile }, select: { activeMentorships: true } })).activeMentorships;

/** Every element of a returned tree, and every text in it, read without drawing it. */
function walk(node: unknown, out: { elements: React.ReactElement[]; text: string[] } = { elements: [], text: [] }) {
  for (const child of React.Children.toArray(node as React.ReactNode)) {
    if (typeof child === "string") out.text.push(child);
    if (!React.isValidElement(child)) continue;
    out.elements.push(child);
    walk((child.props as { children?: unknown }).children, out);
  }
  return out;
}
/** The mentorship's own page as the person signed in meets it: its words, and the flags its panel gets. */
async function page(t: string) {
  const seen = walk(await MentorThreadPage({ params: Promise.resolve({ threadId: t }) }));
  const panel = seen.elements.find((e) => (e.props as { threadId?: string }).threadId === t)!.props as Record<string, unknown>;
  return { words: seen.text.join(" "), panel };
}

beforeAll(async () => {
  for (const [k, kind] of [["college", "COLLEGE"], ["school", "SCHOOL"]] as const) {
    school[k] = (await owner.school.create({ data: { name: `ZZ Gap Mentor ${k} ${STAMP}`, slug: `zz-gap-mentor-${k}-${STAMP}`, code: `ZGM${k[0]!.toUpperCase()}${String(STAMP).slice(-6)}`, contactEmail: MAIL(k), timezone: "Asia/Kolkata", kind, isTestFixture: true }, select: { id: true } })).id;
  }
  const person = async (who: string, name: string, role: string | null, at: keyof typeof school = "college", extra: { birthdate?: Date; isMinor?: boolean } = {}) => {
    id[who] = (await owner.user.create({ data: { name, email: MAIL(who), prefs: "{}", isTestFixture: true, ...extra }, select: { id: true } })).id;
    people.push(id[who]);
    if (role) member[who] = (await owner.membership.create({ data: { userId: id[who], schoolId: school[at], role, status: "ACTIVE" }, select: { id: true } })).id;
  };
  const year = new Date().getUTCFullYear();
  const twenty = { birthdate: new Date(Date.UTC(year - 21, 0, 15)), isMinor: false };
  await person("office", "ZZ Gap Office", "ADMIN");
  await person("principal", "ZZ Gap Principal", "PRINCIPAL");
  await person("head", "ZZ Gap Head", "ADMIN", "school");
  await person("meera", "ZZ Gap Meera", "STUDENT", "college", twenty);
  await person("asks", "ZZ Gap Asks", "STUDENT", "college", twenty);
  await person("leaves", "ZZ Gap Leaves", "STUDENT", "college", twenty);
  await person("turning", "ZZ Gap Turning", "STUDENT", "college", { birthdate: eighteenTomorrow(), isMinor: true });
  await person("waiting", "ZZ Gap Waiting", "STUDENT", "college", { birthdate: eighteenTomorrow(), isMinor: true });
  await person("undated", "ZZ Gap Undated", "STUDENT", "college", { isMinor: false });
  await person("pupil", "ZZ Gap Pupil", "STUDENT", "school", twenty);
  await person("father", "ZZ Gap Father", null);
  await person("aunt", "ZZ Gap Aunt", null);
  await person("mentor", "ZZ Gap Mentor", null);
  for (const child of ["meera", "asks", "leaves", "turning", "waiting", "undated", "pupil"]) {
    await owner.guardianship.create({ data: { parentUserId: id.father!, studentMembershipId: member[child]!, studentSchoolId: child === "pupil" ? school.school : school.college, relation: "PARENT", status: "ACTIVE" } });
  }
  await owner.guardianship.create({ data: { parentUserId: id.aunt!, studentMembershipId: member.meera!, studentSchoolId: school.college, relation: "GUARDIAN", status: "ACTIVE" } });
  profile = (await owner.expertProfile.create({ data: { userId: id.mentor!, headline: "ZZ Gap marine biologist", offering: "MENTORING", mentorCapacity: 40, publishedAt: new Date(), verifiedAt: new Date() }, select: { id: true } })).id;
  setFeaturesForTests([...PLATFORM_FEATURES]);
  setActivePlansForTests([]);
}, 120_000);

afterEach(() => {
  vi.useRealTimers();
  setFeaturesForTests([...PLATFORM_FEATURES]);
  setActivePlansForTests([]);
  __resetCookies();
  __setHeaders({});
});

afterAll(async () => {
  const schools = [school.college, school.school].filter(Boolean);
  await owner.mentorThread.deleteMany({ where: { schoolId: { in: schools } } });
  await owner.expertProfile.deleteMany({ where: { userId: { in: people } } });
  await owner.notification.deleteMany({ where: { userId: { in: people } } });
  await owner.auditLog.deleteMany({ where: { OR: [{ schoolId: { in: schools } }, { actorUserId: { in: people } }] } });
  await owner.session.deleteMany({ where: { userId: { in: people } } });
  await owner.school.deleteMany({ where: { id: { in: schools } } });
  await owner.user.deleteMany({ where: { id: { in: people } } });
  await owner.$disconnect();
}, 60_000);

describe("EXTRA-P06: Meera is 20, at a college, and has shared nothing with her father", () => {
  let t = "";

  it("the pairing asks her and not her father, and her own yes starts it, whatever the plan", async () => {
    t = await pair("meera");
    expect({ meera: await told("meera", t), father: await told("father", t) }).toEqual({ meera: ["notifTitle.mentorSuggestedForYou"], father: [] });

    await signIn("father", "PARENT");
    expect([listed(await list()).includes(t), (await read(t)).status, (await agree(t)).status, (await end(t)).status], "her father: list, page, yes, end").toEqual([false, 404, 404, 404]);
    expect(await status(t)).toBe("PENDING_CONSENT");

    // Her mentor's list says whose yes it waits for, and still names neither her nor the college.
    await signIn("mentor", "EXPERT");
    expect(rowOf(await list(), t)).toMatchObject({ awaitingConsent: true, studentDecides: true });

    setActivePlansForTests(["STUDENT"]);
    await signIn("meera", "STUDENT");
    expect(rowOf(await list(), t)).toMatchObject({ awaitingConsent: true, studentDecides: true });
    expect((await say(t, "Hello")).body).toMatchObject({ error: expect.stringContaining("until the student has agreed") });
    const before = await page(t);
    expect(before.panel).toMatchObject({ canAgree: true, ownWord: true });
    expect(before.words).toContain(en.mentoring.awaitingYou);
    expect((await agree(t)).status).toBe(200);
    expect(await owner.mentorThread.findUnique({ where: { id: t }, select: { status: true, parentConsentUserId: true } })).toEqual({ status: "ACTIVE", parentConsentUserId: id.meera });
    expect(await told("mentor", t)).toEqual(["notifTitle.mentorshipApproved"]);
  });

  it("⚠ her father is told nothing when the mentor writes, and cannot open what she wrote; the office reads it", async () => {
    // Under way however it was agreed to: this case is about who reads, and stands without the one before it.
    await owner.mentorThread.updateMany({ where: { id: t }, data: { status: "ACTIVE" } });
    await signIn("meera", "STUDENT");
    expect((await say(t, LEAVING)).status).toBe(201);
    await signIn("mentor", "EXPERT");
    expect((await say(t, "Tell me what has changed.")).status).toBe(201);
    expect({ father: (await told("father", t)).filter((k) => k !== "notifTitle.mentorSuggested"), aunt: (await told("aunt", t)).filter((k) => k !== "notifTitle.mentorSuggested") }).toEqual({ father: [], aunt: [] });
    expect(await told("meera", t)).toContain("notifTitle.personSentYouMessage");

    await signIn("father", "PARENT");
    const his = await read(t);
    expect({ status: his.status, read: JSON.stringify(his.body).includes(LEAVING), listed: listed(await list()).includes(t) }).toEqual({ status: 404, read: false, listed: false });
    // Since 23 December 2026 the page tells him whose it is (ODDS-02), where it was not found; still not a word of hers.
    const closed = renderToStaticMarkup(await MentorThreadPage({ params: Promise.resolve({ threadId: t }) }));
    expect([closed.includes(en.mentoring.studentsOwnTitle), closed.includes(LEAVING), closed.includes("Tell me what has changed.")]).toEqual([true, false, false]);

    for (const [who, role] of [["office", "ADMIN"], ["principal", "PRINCIPAL"]] as const) {
      await signIn(who, role);
      expect(JSON.stringify((await read(t)).body), who).toContain(LEAVING);
      expect(listed(await list()), who).toContain(t);
    }
  });

  it("her page says in plain words who can read it, and names a guardian once she shares her messages with him, and him alone", async () => {
    const meera = await signIn("meera", "STUDENT");
    const alone = await page(t);
    expect(alone.words).toContain("You are 18 or older, so a guardian can read it only if you share your messages with them.");
    expect(alone.words).toContain(en.mentoring.ownSharedNone);
    expect(alone.words).not.toContain("guardians and");

    const link = await owner.guardianship.findFirstOrThrow({ where: { parentUserId: id.father!, studentMembershipId: member.meera! }, select: { id: true } });
    await setStudentConsent(meera, "MESSAGES", true, link.id);
    const shared = await page(t);
    expect(shared.words).toContain("You share your messages with ZZ Gap Father now");
    expect(shared.words).not.toContain("ZZ Gap Aunt");

    await signIn("father", "PARENT");
    expect(listed(await list())).toContain(t);
    const his = await read(t);
    expect(his.status).toBe(200);
    expect(his.body).toMatchObject({ isGuardian: true, canPost: false, canAgree: false, canEnd: false });
    expect(his.body.sharedWith, "whom she shares with is told to her alone").toBeUndefined();
    expect(JSON.stringify(his.body)).toContain(LEAVING);
    // Reading what she shares is not deciding for her.
    expect((await end(t)).status).toBe(403);
    expect(await status(t)).toBe("ACTIVE");

    await signIn("mentor", "EXPERT");
    await say(t, "Shall we look at the options together?");
    expect({ father: await told("father", t), aunt: await told("aunt", t) }).toEqual({ father: ["notifTitle.personMessagedChild"], aunt: [] });
    await signIn("aunt", "PARENT");
    expect((await read(t)).status).toBe(404);

    await setStudentConsent(await signIn("meera", "STUDENT"), "MESSAGES", false, link.id);
    await signIn("father", "PARENT");
    expect([(await read(t)).status, listed(await list()).includes(t)], "taken back").toEqual([404, false]);
  });

  it("she may end it herself, and the mentor's place is given back", async () => {
    const before = await places();
    await signIn("meera", "STUDENT");
    expect((await end(t)).status).toBe(200);
    expect([await status(t), before - (await places())]).toEqual(["CLOSED", 1]);
  });
});

describe("EXTRA-P06: an adult student's own ask, and one who leaves", () => {
  it("once the office agrees she is asked and her father is not; a guardian who reads her messages cannot answer for her, and her no gives the place back", async () => {
    const asks = await signIn("asks", "STUDENT");
    expect((await door(`GET ${C}/options`, () => optionsGet())).body).toMatchObject({ adultsDecide: true });
    const asked = await requestMentor(asks, { expertProfileId: profile, purpose: "I would like help choosing a master's course." });
    if (!asked.ok) throw new Error(asked.errorKey);
    const t = asked.threadId;
    await setStudentConsent(asks, "MESSAGES", true);
    expect((await agree(t)).status, "before the college has decided").toBe(403);

    const before = await places();
    expect(await decideMentorRequest(await signIn("office", "ADMIN"), t, { approve: true })).toEqual({ ok: true });
    expect({ asks: await told("asks", t), father: await told("father", t) }).toEqual({ asks: ["notifTitle.yourMentorAskAgreed"], father: [] });

    await signIn("father", "PARENT");
    const his = await agree(t);
    expect([his.status, his.body.error]).toEqual([403, en.access.onlyTheStudentCanAgree]);
    expect(await status(t)).toBe("PENDING_CONSENT");

    await signIn("asks", "STUDENT");
    expect((await end(t)).status).toBe(200);
    expect([await status(t), await places()]).toEqual(["CLOSED", before]);
  });

  it("when an adult student leaves the college, the student is told that it ended, and no guardian they share nothing with", async () => {
    const t = await pair("leaves");
    await signIn("leaves", "STUDENT");
    await agree(t);
    const ended = async () => owner.notification.count({ where: { userId: id.father!, titleKey: "mentoring.leaverEndedTitle" } });
    await owner.membership.update({ where: { id: member.leaves! }, data: { leftAt: new Date(Date.now() - 1000) } });
    // The nightly job runs as the database's owner; here, as the app role, it is bound to the one college it is asked about.
    await forSchool(school.college, () => endLeaversMentorships(new Date(), { schoolIds: [school.college] }));
    expect([await status(t), await ended()]).toEqual(["CLOSED", 0]);
    expect(await owner.notification.count({ where: { userId: id.leaves!, titleKey: "mentoring.leaverEndedTitle" } })).toBe(1);
  });
});

describe("EXTRA-P06: the day the student turns eighteen", () => {
  it("a conversation a guardian agreed to closes to that guardian from the birthday, old messages too, and a pairing still waiting passes to the student", async () => {
    const running = await pair("turning");
    const waiting = await pair("waiting");
    expect({ turning: await told("turning", running), father: await told("father", running) }, "at 17").toEqual({ turning: [], father: ["notifTitle.mentorSuggested"] });
    await signIn("turning", "STUDENT");
    expect((await agree(running)).status, "at 17 the yes is not theirs").toBe(403);
    expect((await end(running)).status).toBe(403);
    await signIn("father", "PARENT");
    expect((await agree(running)).status).toBe(200);
    await signIn("mentor", "EXPERT");
    await say(running, "Written while you were seventeen.");
    expect(await told("father", running)).toEqual(["notifTitle.mentorSuggested", "notifTitle.personMessagedChild"]);
    await signIn("turning", "STUDENT");
    expect((await page(running)).words).toContain("guardians and");
    await signIn("father", "PARENT");
    expect(JSON.stringify((await read(running)).body)).toContain("while you were seventeen");

    vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + DAY });
    await signIn("father", "PARENT");
    expect([(await read(running)).status, listed(await list()), (await agree(waiting)).status], "her father, from the birthday").toEqual([404, expect.not.arrayContaining([running, waiting]), 404]);
    await signIn("mentor", "EXPERT");
    await say(running, "Written on your birthday.");
    expect(await told("father", running)).toHaveLength(2);
    await signIn("turning", "STUDENT");
    expect((await page(running)).words).toContain("those from before you turned 18 too");
    await signIn("waiting", "STUDENT");
    expect((await agree(waiting)).status).toBe(200);
    expect(await status(waiting)).toBe("ACTIVE");
  });
});

describe("EXTRA-P06: where nothing changes", () => {
  it("a college student with no date of birth on record counts as under eighteen: a guardian is asked and reads, and the student is told why the yes is not theirs", async () => {
    const t = await pair("undated");
    expect([await told("undated", t), await told("father", t)]).toEqual([[], ["notifTitle.mentorSuggested"]]);
    await signIn("undated", "STUDENT");
    expect((await read(t)).body).toMatchObject({ canAgree: false, birthdateNotOnRecord: { college: true } });
    expect([(await agree(t)).status, (await end(t)).status, await status(t)]).toEqual([403, 403, "PENDING_CONSENT"]);
    await signIn("father", "PARENT");
    expect((await agree(t)).status).toBe(200);
    expect((await read(t)).body).toMatchObject({ isGuardian: true, canEnd: true });
  });

  it("at a school a pupil of 20 is as before: the guardian is asked, agrees, reads, is told and may end it, and the pupil may do neither", async () => {
    const t = await pair("pupil", "school");
    expect([await told("pupil", t), await told("father", t)]).toEqual([[], ["notifTitle.mentorSuggested"]]);
    await signIn("pupil", "STUDENT", "school");
    expect([(await agree(t)).status, (await end(t)).status]).toEqual([403, 403]);
    expect((await list()).body.adultsDecide ?? false).toBe(false);
    await signIn("father", "PARENT");
    expect((await agree(t)).status).toBe(200);
    await signIn("mentor", "EXPERT");
    await say(t, "Hello, shall we begin?");
    expect(await told("father", t)).toEqual(["notifTitle.mentorSuggested", "notifTitle.personMessagedChild"]);
    await signIn("pupil", "STUDENT", "school");
    expect((await page(t)).words).toContain("guardians and");
    await signIn("father", "PARENT");
    expect((await page(t)).panel).toMatchObject({ canClose: true });
    expect((await end(t)).status).toBe(200);
    expect(await status(t)).toBe("CLOSED");
  });

  it("the pages' words follow: an adult student's list asks for their own yes by the page's act too, and a college's office reads who is asked", async () => {
    // Ended above; paired again by the college, which revives it as a fresh ask.
    const t = await pair("meera");
    setActivePlansForTests(["STUDENT"]);
    await signIn("meera", "STUDENT");
    const hers = walk(await MentoringPage({ searchParams: Promise.resolve({}) })).text.join(" ");
    expect(hers).toContain("1 mentorship needs your agreement");
    expect(hers).toContain(en.mentoring.waitingForYou);
    expect(await consentAct(t)).toEqual({ ok: true });
    setActivePlansForTests([]);
    await signIn("office", "ADMIN");
    const office = walk(await MentoringPage({ searchParams: Promise.resolve({}) }));
    expect(office.elements.some((e) => (e.props as { college?: boolean }).college === true)).toBe(true);
    expect((await read(t)).body).toMatchObject({ isStaff: true, studentDecides: true, canEnd: true });
  });
});
