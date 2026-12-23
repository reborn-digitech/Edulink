/**
 * A DATE OF BIRTH THAT IS NOT ON RECORD IS TOLD TO THE PERSON, AS THE APPLICATION ROLE (decision 0012's amendment to
 * point 32, clauses (e) and (h); decision 0013, rule 1). A student or a former pupil with no date of birth on record,
 * who counts as under eighteen for that reason, reads "Your date of birth is not on your school's record. Ask your
 * school's office to add it." where the app makes them wait for a guardian or refuses them: a seat at a session, a
 * permission slip, hostel leave, a placement, the end of a guardian's link, a competition entry and joining the alumni
 * directory. At a college it says college. It follows the place's own words; on the page of a college student's
 * guardians and on the directory's card for joining it is the line the page opens with; and a refusal answers it in
 * place of the place's own words. Where no office can add the date until Shalaghar has checked the school, the sentence
 * that says so follows it. The person alone reads it: never a guardian, a teacher or the office, never a person with a
 * date of birth on record, and never one a staff post makes an adult.
 *
 * Held here place by place, as the web draws it and as each door answers it for the phone; at a school and at a college
 * where the place turns on age in both; at a college for a placement, which is a college's desk; and at a college for
 * the end of a guardian's link and a competition entry, which read no age at a school.
 *
 * src/lib/db.ts connects as the app role (DATABASE_URL put back to it before anything imports db.ts): a person's places
 * at other schools, and a school's mark, are read only under the binding each read gives itself. Each product call runs
 * under the session's cookie, as its request would. Set-up, clean-up and every read-back go through a second, owner
 * client; a school's check is given and withdrawn there too, by the owner client's own update of the school's row.
 * Skipped where the configuration has one role.
 *
 * ZZ schools marked as test fixtures and ZZ-named accounts of this suite's own, removed afterwards. The operator's gig
 * settings are read and never written. The priced seats of these cases wait at teachers of this suite's own, who hold
 * no payee, and each is refused before any checkout is opened. The allowances its doors count are removed by this
 * suite's own keys.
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
/** The accounts whose places cannot be read, each with how many reads of them are let through first: how a read across schools comes to fail. */
const UNREADABLE = vi.hoisted(() => ({ after: new Map<string, number>() }));

vi.mock("next/cache", () => ({ revalidatePath: () => undefined, revalidateTag: () => undefined }));
vi.mock("next/navigation", async (importOriginal) => ({ ...(await importOriginal<typeof import("next/navigation")>()), useRouter: () => ({ refresh() {}, push() {} }) }));
vi.mock("@/components/leave-balance-card", () => ({ LeaveBalanceCard: () => null }));
vi.mock("@/lib/tenant-context", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/tenant-context")>();
  return {
    ...real,
    forUser: <T>(userId: string, work: () => Promise<T>): Promise<T> => {
      const left = UNREADABLE.after.get(userId);
      if (left === undefined) return real.forUser(userId, work);
      if (left > 0) {
        UNREADABLE.after.set(userId, left - 1);
        return real.forUser(userId, work);
      }
      return Promise.reject(new Error("the places of this account could not be read"));
    },
  };
});

import { inspect } from "node:util";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PrismaClient } from "@prisma/client";
import { en } from "@edulink/i18n/en";
import { __resetCookies, __setHeaders } from "../tests/stubs/next-headers";
import { db } from "@/lib/db";
import type { Role } from "@/lib/constants";
import { todayKey } from "@/lib/dates";
import { createSession, getSession, type ActiveContext } from "@/lib/session";
import { getT } from "@/lib/i18n/server";
import { I18nProvider } from "@/lib/i18n/provider";
import { dictionaryAsset } from "@/lib/i18n/asset";
import { ToastProvider } from "@/components/ui/toast";
import { bookSeat, seatCheckout } from "@/lib/gig-sessions";
import { answerSlip, slipForReader } from "@/lib/permission-slips";
import { familyHostel, requestLeave } from "@/lib/hostel";
import { applyToDrive } from "@/lib/placement";
import { endGuardianLinkAsStudent } from "@/lib/guardianship";
import { setStudentConsent } from "@/lib/student-consent";
import { joinAlumniDirectory } from "@/lib/alumni";
import { GET as sessionsGet } from "@/app/api/v1/gigs/sessions/route";
import { POST as checkoutPost } from "@/app/api/v1/gigs/sessions/[bookingId]/checkout/route";
import { GET as slipGet, POST as slipPost } from "@/app/api/v1/shared/bulletin/[postId]/consent/route";
import { GET as hostelGet } from "@/app/api/v1/family/hostel/route";
import { GET as placementGet } from "@/app/api/v1/student/placement/route";
import { GET as consentGet, POST as consentPost } from "@/app/api/v1/student/consent/route";
import { POST as endPost } from "@/app/api/v1/student/guardians/[guardianshipId]/end/route";
import { GET as competitionsGet } from "@/app/api/v1/shared/competitions/route";
import { GET as competitionGet } from "@/app/api/v1/shared/competitions/[competitionId]/route";
import { POST as enterPost } from "@/app/api/v1/shared/competitions/[competitionId]/enter/route";
import { GET as directoryGet, PUT as directoryPut } from "@/app/api/v1/alumni/directory/route";
import { GET as staffGet } from "@/app/api/v1/staff/profile/route";
import { enterAction } from "@/app/(app)/competitions/actions";
import SessionsPage from "@/app/(app)/sessions/page";
import { SlipAnswers } from "@/app/(app)/bulletin/[postId]/slip";
import { FamilyHostelView } from "@/components/hostel/family";
import StudentPlacementPage from "@/app/(app)/student/placement/page";
import ConsentPage from "@/app/(app)/student/consent/page";
import CompetitionsPage from "@/app/(app)/competitions/page";
import CompetitionPage from "@/app/(app)/competitions/[competitionId]/page";
import AlumniDirectoryPage from "@/app/(app)/alumni/directory/page";
import TeacherProfilePage from "@/app/(app)/teacher/profile/page";

/** The pages are compiled to calls of React by its name. */
(globalThis as { React?: typeof React }).React = React;

const owner = new PrismaClient(ENV.admin ? { datasourceUrl: ENV.admin } : undefined);
const STAMP = Date.now();
const TAIL = String(STAMP).slice(-9);
const PREFIX = `ZZ Not On Record ${STAMP.toString(36)}`;
const MAIL = (who: string) => `zz-not-on-record-${who}-${STAMP}@test.invalid`;

/**
 * The suite's schools. S: a school the operator has checked. K: a college the operator has checked. U: a school, and
 * V: a college, that the operator has not checked. O: a second checked school, where a place was held and left.
 */
type At = "S" | "K" | "U" | "V" | "O";
const KIND: Record<At, { checked: boolean; college: boolean }> = {
  S: { checked: true, college: false }, K: { checked: true, college: true }, U: { checked: false, college: false },
  V: { checked: false, college: true }, O: { checked: true, college: false },
};
const schoolName = (at: At) => `${PREFIX} School ${at}`;

/** The sentences, as the record words them, in a school's form and a college's. */
const NOT_ON_RECORD = {
  school: "Your date of birth is not on your school's record. Ask your school's office to add it.",
  college: "Your date of birth is not on your college's record. Ask your college's office to add it.",
};
const AFTER_CHECK = {
  school: "Your school's office can do this once Shalaghar has checked your school.",
  college: "Your college's office can do this once Shalaghar has checked your college.",
};
const NOT_UNTIL_CHECKED_COLLEGE = "Nobody at this college, its office included, can enter or change your date of birth until Shalaghar has checked the college.";
const form = (college: boolean) => (college ? "college" : "school");
/** What the reader reads: the sentence in its form, and after it, where it follows, the sentence on the check. */
const told = (college: boolean, afterCheck = false) => (afterCheck ? `${NOT_ON_RECORD[form(college)]} ${AFTER_CHECK[form(college)]}` : NOT_ON_RECORD[form(college)]);
/** The one key a refusal answers for such a reader. */
const toldKey = (college: boolean, afterCheck = false) => `common.birthdateNotOnRecord${afterCheck ? "AfterCheck" : ""}${college ? "College" : ""}`;

/** Each place's own words, as the dictionary has them. */
const OWN = {
  seat: en.gigs.bookingStatusPENDING_CONSENT,
  slip: en.collegeDesks.slipNoChild,
  leave: en.hostel.statusAWAITING_CONSENT,
  placement: en.placement.awaitingGuardian,
  guardians: en.atCollege.consent.notApplies, // At a college, in its own words; a school's page says en.consent.notApplies.
  entry: en.competitions.waitingForGrownUp,
  handIn: en.competitions.handInOnceYes,
  asked: en.competitions.askedToEnterMsg,
  directory: en.alumni.directoryMinor,
};

const PURPOSE = "a purpose of this suite's own";
const SEVENTEEN = "2009-08-01";
const JOIN = { city: "", occupation: "", contactPref: "OFFICE" as const };

const ids: Record<string, string> = {};
const people: string[] = [];
const schools: string[] = [];
/** The allowances this suite's own asks count against, each by its own key. */
const budgets: string[] = [];
let seq = 0;
let beds = 0;
let seatKind: "ONE_TO_ONE" | "WORKSHOP" = "ONE_TO_ONE";

const daysBack = (days: number) => new Date(Date.now() - days * 86_400_000);
const born = (key: string) => new Date(`${key}T00:00:00.000Z`);
const inHours = (hours: number) => new Date(Date.now() + hours * 3_600_000).toISOString();

async function school(at: At): Promise<string> {
  const id = (
    await owner.school.create({
      data: {
        isTestFixture: true, name: schoolName(at), slug: `zz-not-on-record-${at.toLowerCase()}-${STAMP}`, code: `ZNR${at}${TAIL}`, contactEmail: MAIL(`school-${at.toLowerCase()}`), timezone: "Asia/Kolkata", teacherGuidanceOn: true,
        ...(KIND[at].checked ? { verifiedAt: new Date() } : {}),
        ...(KIND[at].college ? { kind: "COLLEGE" } : {}),
      },
      select: { id: true },
    })
  ).id;
  schools.push(id);
  return id;
}
/** A school's check, given or withdrawn, as the fixtures set it. */
const checked = (at: At, on: boolean) => owner.school.update({ where: { id: ids[at]! }, data: { verifiedAt: on ? new Date() : null } });

/** An account of this suite: no date of birth and the mark "not under eighteen", unless said otherwise. */
async function person(tag: string, data: Record<string, unknown> = {}): Promise<string> {
  seq += 1;
  const label = `${tag}${seq}`;
  const id = (await owner.user.create({ data: { name: `${PREFIX} ${label}`, email: MAIL(label.toLowerCase()), prefs: "{}", isTestFixture: true, birthdate: null, isMinor: false, ...data }, select: { id: true } })).id;
  people.push(id);
  return id;
}
/** A place of a role at one of the suite's schools: active, and held unless said to have been left; `since` days ago. */
async function seat(account: string, at: At, role: string, how: { left?: boolean; since?: number } = {}): Promise<string> {
  seq += 1;
  const data = {
    userId: account, schoolId: ids[at]!, role, status: "ACTIVE", joinedAt: daysBack(how.since ?? 300), leftAt: how.left ? daysBack(30) : null,
    ...(role === "STUDENT" ? { studentCode: `STU-ZNR${TAIL.slice(-5)}-${seq}` } : {}),
  };
  return (await owner.membership.create({ data, select: { id: true } })).id;
}
/** Who reads a place: the account, its place at the school, and for a student a parent with the link to them. */
type Who = { account: string; place: string; parent: string; link: string };
/** A student of one of the suite's schools with a parent linked: no date of birth, and the mark stored as "under eighteen", unless said otherwise. */
async function student(at: At, data: Record<string, unknown> = {}): Promise<Who> {
  const account = await person("Student", { isMinor: true, ...data });
  const place = await seat(account, at, "STUDENT");
  const parent = await person("Parent");
  const link = (await owner.guardianship.create({ data: { parentUserId: parent, studentMembershipId: place, studentSchoolId: ids[at]!, relation: "PARENT", status: "ACTIVE" }, select: { id: true } })).id;
  return { account, place, parent, link };
}
/** A former pupil of one of the suite's schools, with the same of a date of birth and of the mark. */
async function formerPupil(at: At, data: Record<string, unknown> = {}): Promise<Who> {
  const account = await person("FormerPupil", { isMinor: true, ...data });
  return { account, place: await seat(account, at, "ALUMNUS"), parent: "", link: "" };
}

/** Work done as a person signed in at one of the suite's schools in a role, or as a parent: under that session's cookie, removed again. */
async function as<T>(account: string, at: At | null, role: string, work: (ctx: ActiveContext) => Promise<T>): Promise<T> {
  __resetCookies();
  __setHeaders({});
  const own = await createSession(account, { schoolId: at ? ids[at]! : null, role: role as Role });
  try {
    const ctx = await getSession();
    if (!ctx) throw new Error(`no session for ${role}`);
    return await work(ctx);
  } finally {
    __resetCookies();
    await owner.session.deleteMany({ where: { id: own } });
  }
}
const asStudent = <T>(who: Who, at: At, work: (ctx: ActiveContext) => Promise<T>) => as(who.account, at, "STUDENT", work);
const asParent = <T>(who: Who, work: (ctx: ActiveContext) => Promise<T>) => as(who.parent, null, "PARENT", work);

/** A page as its reader reads it: its words in their order, the marks of the markup taken out. */
const render = async (page: Promise<React.ReactElement> | React.ReactElement) =>
  renderToStaticMarkup(React.createElement(I18nProvider, { locale: "en", href: dictionaryAsset("en").href } as Parameters<typeof I18nProvider>[0], React.createElement(ToastProvider, null, await page)))
    .replace(/<[^>]*>/g, " ")
    .replace(/&#x27;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ");
/** The words that stand straight after a place's own words on a page, as many as the sentence expected there has. */
const after = (page: string, own: string, sentence: string) => (page.includes(own) ? page.slice(page.indexOf(own) + own.length).trim().slice(0, sentence.length) : `the page does not say "${own}"`);

const get = (path: string) => new Request(`http://localhost/api/v1/${path}`);
const send = (path: string, method: string, body: unknown) => new Request(`http://localhost/api/v1/${path}`, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const body = async (res: Response): Promise<unknown> => res.json();
/** One value of an answer, by its path. */
const dig = (value: unknown, ...path: (string | number)[]): unknown => path.reduce<unknown>((node, key) => (node !== null && typeof node === "object" ? (node as Record<string | number, unknown>)[key] : undefined), value);
/** A reader's own entry for one competition, wherever a list or a page carries it. */
const entryOf = (value: unknown, competitionId: string): unknown => {
  if (value === null || typeof value !== "object") return undefined;
  const node = value as Record<string, unknown>;
  if (node.id === competitionId && "entry" in node) return node.entry;
  for (const child of Object.values(node)) {
    const found = entryOf(child, competitionId);
    if (found !== undefined) return found;
  }
  return undefined;
};
/** What a refusal answers: the key the library refuses with, and the door's status and sentence, as the phone reads them. */
type Refusal = { key: unknown; door: { status: number; error: unknown } };
async function refusal(asked: Promise<unknown>, door: () => Promise<Response>): Promise<Refusal> {
  const key = await asked.then(() => "not refused", (error: unknown) => (error as { key?: unknown }).key ?? String(error));
  const res = await door();
  return { key, door: { status: res.status, error: dig(await body(res), "error") } };
}
const refusedWith = (key: string, sentence: string): Refusal => ({ key, door: { status: 403, error: sentence } });

/** What a reader finds at a place: whether they wait, the field of the door's answer, the page's words, and what a refusal answers. */
type Reading = { waits: unknown; field: unknown; page: string; refusal: Refusal | null };
type Place<H> = { arrange: (at: At, who: Who) => Promise<H>; read: (at: At, who: Who, handle: H) => Promise<Reading> };
const reads = async <H,>(place: Place<H>, at: At, who: Who): Promise<Reading & { handle: H }> => {
  const handle = await place.arrange(at, who);
  return { handle, ...(await place.read(at, who, handle)) };
};

/** A time a teacher of one of the suite's schools offers: free unless a price is given. */
async function slot(at: At, pricePaise = 0): Promise<string> {
  seq += 1;
  const startsAt = new Date(Date.now() + 72 * 3_600_000 + seq * 60_000);
  const data = { providerUserId: ids[`teacher${at}`]!, providerKind: "TEACHER", teacherSchoolId: ids[at]!, kind: seatKind, title: `${PREFIX} time ${seq}`, startsAt, endsAt: new Date(startsAt.getTime() + 3_600_000), meetingUrl: `https://meet.jit.si/zz-not-on-record-${STAMP}-${seq}`, pricePaise };
  return (await owner.gigSlot.create({ data, select: { id: true } })).id;
}

/** A seat at a session: the student asks for a free one, and a priced one waits for its payment. */
const aSeat: Place<{ asked: unknown; booking: string }> = {
  async arrange(at, who) {
    const free = await slot(at);
    const asked = await asStudent(who, at, (ctx) => bookSeat(ctx, { slotId: free, purpose: PURPOSE }));
    const waiting = await owner.gigBooking.create({
      data: { schoolId: ids[at]!, slotId: await slot(at, 15_000), studentMembershipId: who.place, providerUserId: ids[`teacher${at}`]!, kind: seatKind, bookedByUserId: who.parent, purpose: PURPOSE, status: "PENDING_PAYMENT", paid: true },
      select: { id: true },
    });
    budgets.push(`gig-checkout:${who.account}`);
    return { asked: asked.ok ? asked.status : asked.errorKey, booking: waiting.id };
  },
  read: (at, who, handle) =>
    asStudent(who, at, async (ctx) => ({
      waits: handle.asked,
      field: dig(await body(await sessionsGet()), "children", 0, "birthdateNotOnRecord"),
      page: await render(SessionsPage({ searchParams: Promise.resolve({}) })),
      refusal: await refusal(seatCheckout(ctx, handle.booking), () => checkoutPost(get("gigs/sessions/checkout"), { params: Promise.resolve({ bookingId: handle.booking }) })),
    })),
};

/** A permission slip on a circular for the whole school. */
const aSlip: Place<{ post: string }> = {
  async arrange(at, who) {
    seq += 1;
    const post = (
      await owner.post.create({
        data: { schoolId: ids[at]!, authorUserId: ids[`office${at}`]!, scope: "SCHOOL", title: `${PREFIX} slip ${seq}`, body: "ZZ", tags: "[]", media: "[]", status: "APPROVED", reviewedAt: new Date(), audience: "ALL", consentQuestion: "May your child go?", consentBy: null },
        select: { id: true },
      })
    ).id;
    budgets.push(`slip-answer:${who.account}`);
    return { post };
  },
  read: (at, who, { post }) =>
    asStudent(who, at, async (ctx) => {
      const slip = await slipForReader(ctx, post);
      const mine = { studentMembershipId: who.place, answer: "YES" as const };
      return {
        waits: slip.children.length === 0,
        field: dig(await body(await slipGet(get("shared/bulletin/consent"), { params: Promise.resolve({ postId: post }) })), "birthdateNotOnRecord"),
        page: await render(SlipAnswers({ postId: post, slip, t: await getT(), day: (key) => key })),
        refusal: await refusal(answerSlip(ctx, post, mine), () => slipPost(send("shared/bulletin/consent", "POST", mine), { params: Promise.resolve({ postId: post }) })),
      };
    }),
};

/** Hostel leave: the boarder has a bed, and asks for leave. */
const hostelLeave: Place<{ asked: unknown }> = {
  async arrange(at, who) {
    beds += 1;
    await owner.hostelAllotment.create({
      data: { schoolId: ids[at]!, membershipId: who.place, roomId: ids[`room${at}`]!, bed: beds, fromDate: todayKey("Asia/Kolkata"), status: "ACTIVE", activePupilKey: who.place, activeBedKey: `${ids[`room${at}`]!}:${beds}`, allottedByUserId: ids[`office${at}`]! },
    });
    const asked = await asStudent(who, at, (ctx) => requestLeave(ctx, { kind: "HOME", fromAt: inHours(1), toAt: inHours(30), destination: "ZZ a town", reason: "" }));
    return { asked: asked.status };
  },
  read: (at, who, handle) =>
    asStudent(who, at, async (ctx) => ({
      waits: handle.asked,
      field: dig(await body(await hostelGet(get("family/hostel"))), "birthdateNotOnRecord"),
      page: await render(FamilyHostelView({ ctx, schoolId: ids[at]!, path: "/student/hostel" })),
      refusal: null,
    })),
};

/** A placement: the student applies to the college's drive. */
const aPlacement: Place<{ consent: unknown }> = {
  async arrange(at, who) {
    const applied = await asStudent(who, at, (ctx) => applyToDrive(ctx, ids[`drive${at}`]!));
    return { consent: applied.consentAt };
  },
  read: (at, who, handle) =>
    asStudent(who, at, async () => ({
      waits: handle.consent === null,
      field: dig(await body(await placementGet()), "birthdateNotOnRecord"),
      page: await render(StudentPlacementPage({ searchParams: Promise.resolve({}) })),
      refusal: null,
    })),
};

/** The end of a guardian's link: the page of the student's guardians, and the ending of the link. */
const linkEnd: Place<null> = {
  arrange: async () => null,
  read: (at, who) =>
    asStudent(who, at, async (ctx) => {
      const answer = await body(await consentGet());
      return {
        waits: dig(answer, "applies") === false,
        field: dig(answer, "birthdateNotOnRecord"),
        page: await render(ConsentPage()),
        refusal: await refusal(endGuardianLinkAsStudent(ctx, who.link), () => endPost(send("student/guardians/end", "POST", {}), { params: Promise.resolve({ guardianshipId: who.link }) })),
      };
    }),
};

/** A grant on the page of the student's guardians, which the student asks to take back: the key the asking is refused with. */
const grantRefusal = (at: At, who: Who) =>
  asStudent(who, at, (ctx) => setStudentConsent(ctx, "RESULTS", false).then(() => "not refused", (error: unknown) => (error as { key?: unknown }).key ?? String(error)));

/** The same asking at the door: its status and sentence, as the phone reads them. */
const grantDoor = (at: At, who: Who) =>
  asStudent(who, at, async () => {
    const res = await consentPost(send("student/consent", "POST", { grant: "RESULTS", on: false }));
    return { status: res.status, error: dig(await body(res), "error") };
  });

/** A competition entry: the student asks to enter, at the door; what the list and the competition's own page then carry. */
type Entered = { entered: unknown; list: unknown; detail: unknown; listPage: string; again: unknown };
const aCompetition: Place<Entered> = {
  arrange: (at, who) =>
    asStudent(who, at, async () => {
      const competitionId = ids[`competition${at}`]!;
      const entered = await body(await enterPost(send("shared/competitions/enter", "POST", {}), { params: Promise.resolve({ competitionId }) }));
      return {
        entered,
        list: entryOf(await body(await competitionsGet(get("shared/competitions?show=all"))), competitionId),
        detail: dig(await body(await competitionGet(get("shared/competitions/one"), { params: Promise.resolve({ competitionId }) })), "entry"),
        listPage: await render(CompetitionsPage({ searchParams: Promise.resolve({ show: "all" }) })),
        // Asked once more, through the web's own action: the entry is there, and the answer is the same.
        again: await enterAction({ id: competitionId }),
      };
    }),
  read: (at, who, handle) =>
    asStudent(who, at, async () => ({
      waits: dig(handle.entered, "awaitingConsent"),
      field: dig(handle.entered, "birthdateNotOnRecord"),
      page: await render(CompetitionPage({ params: Promise.resolve({ competitionId: ids[`competition${at}`]! }), searchParams: Promise.resolve({}) })),
      refusal: null,
    })),
};

/** The alumni directory: the card for joining, and joining. */
const theDirectory: Place<null> = {
  arrange: async () => null,
  read: (at, who) =>
    as(who.account, at, "ALUMNUS", async (ctx) => {
      const answer = await body(await directoryGet());
      return {
        waits: dig(answer, "canJoin") === false,
        field: dig(answer, "me", "birthdateNotOnRecord"),
        page: await render(AlumniDirectoryPage()),
        refusal: await refusal(joinAlumniDirectory(ctx, JOIN), () => directoryPut(send("alumni/directory", "PUT", JOIN))),
      };
    }),
};

/** The profile of a teacher at one of the suite's schools: the reason their date of birth is not theirs to enter, and the words of the page. */
const teacherProfile = (account: string, at: At) =>
  as(account, at, "TEACHER", async () => ({ lock: dig(await body(await staffGet()), "user", "birthdateLock"), page: await render(TeacherProfilePage()) }));

/** What the log holds of one account at one place: the lines written for a read that failed. */
const loggedFor = (spy: { mock: { calls: unknown[][] } }, place: string, account: string) =>
  spy.mock.calls.map((call) => inspect(call, { depth: 4 })).filter((line) => line.includes("[birthdate]") && line.includes(place) && line.includes(account)).length;

beforeAll(async () => {
  if (!ENV.appUser) return;
  process.env.EMAIL_TRANSPORT ??= "devbox";
  const settings = await owner.gigSettings.findUnique({ where: { id: "gigs" }, select: { pupilFreeOneToOnes: true, pupilFreeWorkshops: true } });
  if (!settings) throw new Error("GigSettings has no row: run any gig door once first");
  seatKind = settings.pupilFreeOneToOnes >= 1 ? "ONE_TO_ONE" : "WORKSHOP";
  for (const at of ["S", "K", "U", "V", "O"] as const) ids[at] = await school(at);
  ids.company = (await owner.company.create({ data: { name: `${PREFIX} company`, identifier: `ZZ-NOR-${STAMP}`, sectors: JSON.stringify(["IT_SOFTWARE"]), pointOfContact: "ZZ", verifiedAt: new Date() }, select: { id: true } })).id;
  for (const at of ["S", "K", "U", "V"] as const) {
    ids[`office${at}`] = await person("Office");
    await seat(ids[`office${at}`]!, at, "ADMIN");
    ids[`teacher${at}`] = await person("Teacher");
    await seat(ids[`teacher${at}`]!, at, "TEACHER");
    await owner.schoolModule.createMany({ data: [{ schoolId: ids[at]!, module: "HOSTEL" }, { schoolId: ids[at]!, module: "ALUMNI" }, ...(KIND[at].college ? [{ schoolId: ids[at]!, module: "PLACEMENT" }] : [])] });
    const hostel = (await owner.hostel.create({ data: { schoolId: ids[at]!, name: `${PREFIX} hostel ${at}`, kind: "MIXED" }, select: { id: true } })).id;
    ids[`room${at}`] = (await owner.hostelRoom.create({ data: { schoolId: ids[at]!, hostelId: hostel, number: "101", beds: 500 }, select: { id: true } })).id;
    ids[`competition${at}`] = (
      await owner.competition.create({ data: { organizerSchoolId: ids[at]!, organizerName: schoolName(at), title: `${PREFIX} quiz ${at}`, summary: "ZZ a quiz", status: "PUBLISHED", requiresParentConsent: true, enrolmentOpen: true }, select: { id: true } })
    ).id;
    if (KIND[at].college) {
      ids[`drive${at}`] = (
        await owner.drive.create({ data: { schoolId: ids[at]!, companyId: ids.company, kind: "ON_CAMPUS", title: `${PREFIX} drive ${at}`, packageMinRupees: 600_000, packageMaxRupees: 800_000, status: "OPEN", createdByUserId: ids[`office${at}`]! }, select: { id: true } })
      ).id;
    }
  }
}, 120_000);

afterAll(async () => {
  __resetCookies();
  __setHeaders({});
  UNREADABLE.after.clear();
  if (schools.length > 0 || people.length > 0) {
    // The allowances of this suite's own asks, each by its own key.
    if (budgets.length > 0) await owner.rateLimit.deleteMany({ where: { bucket: { in: budgets } } });
    await owner.auditLog.deleteMany({ where: { OR: [{ schoolId: { in: schools } }, { actorUserId: { in: people } }, { targetId: { in: people } }] } });
    await owner.notification.deleteMany({ where: { userId: { in: people } } });
    await owner.session.deleteMany({ where: { userId: { in: people } } });
    // The times this suite's teachers offered, with every seat asked at them.
    await owner.gigSlot.deleteMany({ where: { providerUserId: { in: people } } });
    await owner.guardianship.deleteMany({ where: { studentSchoolId: { in: schools } } });
    // The schools' own rows go with them: places, modules, hostels, posts, drives with their applications, competitions with their entries.
    await owner.school.deleteMany({ where: { id: { in: schools } } });
    if (ids.company) await owner.company.deleteMany({ where: { id: ids.company } });
    await owner.user.deleteMany({ where: { id: { in: people } } });
  }
  await owner.$disconnect();
});

describe.skipIf(!ENV.appUser)("a date of birth that is not on record is told to the person where they wait for a guardian or are refused, as the application role", () => {
  it("arrange: the app's own client is the app role, which neither owns the tables nor bypasses row security", async () => {
    const [who] = await db.$queryRaw<{ name: string; bypass: boolean; superuser: boolean }[]>`SELECT current_user::text AS name, r.rolbypassrls AS bypass, r.rolsuper AS superuser FROM pg_roles r WHERE r.rolname = current_user`;
    expect(who).toEqual({ name: ENV.appUser, bypass: false, superuser: false });
  });

  it("a seat at a session: a student with no date of birth on record reads, after the words that their seat waits for a guardian, that the date is not on their school's record and whom to ask, and at a college the same in a college's words; a priced seat, which is not theirs to pay, answers that sentence", async () => {
    for (const at of ["S", "K"] as const) {
      const college = KIND[at].college;
      const r = await reads(aSeat, at, await student(at));
      expect(r.field, `the door's answer, at the ${form(college)}`).toEqual({ college, afterCheck: false });
      expect(r.waits, "the free seat asked for").toBe("PENDING_CONSENT");
      expect(after(r.page, OWN.seat, told(college)), `the page, at the ${form(college)}`).toBe(told(college));
      expect(r.refusal, `the priced seat's refusal, at the ${form(college)}`).toEqual(refusedWith(toldKey(college), told(college)));
    }
  }, 120_000);

  it("a permission slip: such a student, from whom the slip is withheld, reads the sentence after the slip's own words, and at a college the same in a college's words; their own answer, which is refused, answers that sentence", async () => {
    for (const at of ["S", "K"] as const) {
      const college = KIND[at].college;
      const r = await reads(aSlip, at, await student(at));
      expect(r.field, `the door's answer, at the ${form(college)}`).toEqual({ college, afterCheck: false });
      expect(r.waits, "the slip is withheld").toBe(true);
      expect(after(r.page, OWN.slip, told(college)), `the slip as its post draws it, at the ${form(college)}`).toBe(told(college));
      expect(r.refusal, `the refusal of their own answer, at the ${form(college)}`).toEqual(refusedWith(toldKey(college), told(college)));
    }
  }, 120_000);

  it("hostel leave: such a boarder reads the sentence under their own ask, which waits for a guardian, and at a college the same in a college's words", async () => {
    for (const at of ["S", "K"] as const) {
      const college = KIND[at].college;
      const r = await reads(hostelLeave, at, await student(at));
      expect(r.field, `the door's answer, at the ${form(college)}`).toEqual({ college, afterCheck: false });
      expect(r.waits, "the boarder's own ask").toBe("AWAITING_CONSENT");
      expect(after(r.page, OWN.leave, told(college)), `the page, at the ${form(college)}`).toBe(told(college));
    }
  }, 120_000);

  it("a placement, at a college: such a student reads the sentence beside their application, which waits for a guardian's consent", async () => {
    const r = await reads(aPlacement, "K", await student("K"));
    expect(r.field, "the door's answer").toEqual({ college: true, afterCheck: false });
    expect(r.waits, "the application waits").toBe(true);
    expect(after(r.page, OWN.placement, told(true)), "the page").toBe(told(true));
  }, 120_000);

  it("the end of a guardian's link, at a college: such a student reads the sentence as the line the page of their guardians opens with, and the ending, which is refused, answers that sentence", async () => {
    const who = await student("K");
    const r = await reads(linkEnd, "K", who);
    expect(r.field, "the door's answer").toEqual({ college: true, afterCheck: false });
    expect(r.waits, "the grants are not the student's to give").toBe(true);
    expect([r.page.includes(told(true)), r.page.includes(OWN.guardians)], "the page: the sentence, and not the page's other opening line").toEqual([true, false]);
    expect(r.refusal, "the refusal of the ending").toEqual(refusedWith(toldKey(true), told(true)));
    expect(await grantRefusal("K", who), "the refusal of a grant").toBe(toldKey(true));
    expect(await grantDoor("K", who), "the refusal of a grant, at the door").toEqual({ status: 403, error: told(true) });
  }, 120_000);

  it("a competition entry, at a college: such a student reads the sentence after the words that their entry waits for a grown-up: in the answer to their asking to enter, in the list, and on the competition's own page after the line on handing in", async () => {
    const r = await reads(aCompetition, "K", await student("K"));
    const note = { college: true, afterCheck: false };
    expect([r.field, r.handle.list && dig(r.handle.list, "birthdateNotOnRecord"), r.handle.detail && dig(r.handle.detail, "birthdateNotOnRecord")], "the answers of the three doors").toEqual([note, note, note]);
    expect(r.waits, "the entry waits").toBe(true);
    expect(after(r.handle.listPage, OWN.entry, told(true)), "the list").toBe(told(true));
    expect([r.page.includes(OWN.entry), after(r.page, OWN.handIn, told(true)), r.page.split(told(true)).length - 1], "the competition's own page: the waiting words, the sentence after the line on handing in, and how often it stands").toEqual([true, told(true), 1]);
    expect(r.handle.again, "the web's answer to asking again").toEqual({ ok: true, message: `${OWN.asked} ${told(true)}` });
  }, 120_000);

  it("the alumni directory: a former pupil with no date of birth on record, who cannot join, reads the sentence as the line of the card for joining, and at a college the same in a college's words; joining, which is refused, answers that sentence", async () => {
    for (const at of ["S", "K"] as const) {
      const college = KIND[at].college;
      const r = await reads(theDirectory, at, await formerPupil(at));
      expect(r.field, `the door's answer, at the ${form(college)}`).toEqual({ college, afterCheck: false });
      expect(r.waits, "they cannot join").toBe(true);
      expect([r.page.includes(told(college)), r.page.includes(OWN.directory)], `the page, at the ${form(college)}: the sentence, and not the card's other line`).toEqual([true, false]);
      expect(r.refusal, `the refusal of joining, at the ${form(college)}`).toEqual(refusedWith(toldKey(college), told(college)));
    }
  }, 120_000);

  it("a student who is under eighteen by their date of birth reads each place's own words and no more, and each refusal answers the place's own words", async () => {
    const dated = { birthdate: born(SEVENTEEN) };
    const sentence = "Your date of birth is not on your";
    const atSchool = await student("S", dated);
    const atCollege = await student("K", dated);
    const seatRead = await reads(aSeat, "S", atSchool);
    expect([seatRead.waits, seatRead.field, seatRead.page.includes(OWN.seat), seatRead.page.includes(sentence), seatRead.refusal], "a seat").toEqual(["PENDING_CONSENT", undefined, true, false, refusedWith("seats.askYourParent", en.seats.askYourParent)]);
    const slipRead = await reads(aSlip, "S", atSchool);
    expect([slipRead.waits, slipRead.field, slipRead.page.includes(OWN.slip), slipRead.page.includes(sentence), slipRead.refusal], "a permission slip").toEqual([true, undefined, true, false, refusedWith("collegeDesks.refuseSlipMinor", en.collegeDesks.refuseSlipMinor)]);
    const leaveRead = await reads(hostelLeave, "S", atSchool);
    expect([leaveRead.waits, leaveRead.field, leaveRead.page.includes(OWN.leave), leaveRead.page.includes(sentence)], "hostel leave").toEqual(["AWAITING_CONSENT", undefined, true, false]);
    const placementRead = await reads(aPlacement, "K", atCollege);
    expect([placementRead.waits, placementRead.field, placementRead.page.includes(OWN.placement), placementRead.page.includes(sentence)], "a placement").toEqual([true, undefined, true, false]);
    const linkRead = await reads(linkEnd, "K", atCollege);
    expect([linkRead.waits, linkRead.field, linkRead.page.includes(OWN.guardians), linkRead.page.includes(sentence), linkRead.refusal], "the end of a guardian's link").toEqual([true, undefined, true, false, refusedWith("consent.refuseEndNotAdult", en.consent.refuseEndNotAdult)]);
    expect(await grantRefusal("K", atCollege), "the refusal of a grant").toBe("consent.refuseNotAdult");
    expect(await grantDoor("K", atCollege), "the refusal of a grant, at the door").toEqual({ status: 403, error: en.consent.refuseNotAdult });
    const entryRead = await reads(aCompetition, "K", atCollege);
    expect([entryRead.waits, entryRead.field, dig(entryRead.handle.list, "birthdateNotOnRecord"), entryRead.page.includes(OWN.entry), entryRead.page.includes(sentence), entryRead.handle.again], "a competition entry").toEqual([true, undefined, undefined, true, false, { ok: true, message: OWN.asked }]);
    const directoryRead = await reads(theDirectory, "S", await formerPupil("S", dated));
    expect([directoryRead.waits, directoryRead.field, directoryRead.page.includes(OWN.directory), directoryRead.page.includes(sentence), directoryRead.refusal], "the alumni directory").toEqual([true, undefined, true, false, refusedWith("alumni.refuseMinor", en.alumni.refuseMinor)]);
  }, 240_000);

  it("a guardian reads their child's seat, permission slip, hostel leave and competition entry without the sentence, and the office reads the alumni directory without it", async () => {
    const atSchool = await student("S");
    const atCollege = await student("K");
    const seated = await reads(aSeat, "S", atSchool);
    const slipped = await reads(aSlip, "S", atSchool);
    const boarding = await reads(hostelLeave, "S", atSchool);
    const entered = await reads(aCompetition, "K", atCollege);
    expect([seated.field, slipped.field, boarding.field, entered.field], "the child reads it in each of the four").toEqual([{ college: false, afterCheck: false }, { college: false, afterCheck: false }, { college: false, afterCheck: false }, { college: true, afterCheck: false }]);
    const guardian = await asParent(atSchool, async () => ({
      seat: await body(await sessionsGet()),
      slip: await body(await slipGet(get("shared/bulletin/consent"), { params: Promise.resolve({ postId: slipped.handle.post }) })),
      leave: await body(await hostelGet(get(`family/hostel?childId=${atSchool.place}`))),
    }));
    expect([dig(guardian.seat, "children", 0, "id"), dig(guardian.seat, "children", 0, "birthdateNotOnRecord")], "the guardian's read of the child's seats").toEqual([atSchool.place, undefined]);
    expect([dig(guardian.slip, "children", 0, "studentMembershipId"), dig(guardian.slip, "birthdateNotOnRecord")], "the guardian's read of the slip").toEqual([atSchool.place, undefined]);
    expect([dig(guardian.leave, "child", "membershipId"), dig(guardian.leave, "leave", 0, "status"), dig(guardian.leave, "birthdateNotOnRecord")], "the guardian's read of the child's leave").toEqual([atSchool.place, "AWAITING_CONSENT", undefined]);
    const entry = await asParent(atCollege, async () => entryOf(await body(await competitionsGet(get("shared/competitions?show=all"))), ids.competitionK!));
    expect([dig(entry, "studentMembershipId"), dig(entry, "awaitingConsent"), dig(entry, "birthdateNotOnRecord")], "the guardian's read of the child's entry").toEqual([atCollege.place, true, undefined]);
    const office = await as(ids.officeS!, "S", "ADMIN", async () => ({ answer: await body(await directoryGet()), page: await render(AlumniDirectoryPage()) }));
    expect([dig(office.answer, "me"), office.page.includes("Your date of birth is not on your")], "the office's read of the directory").toEqual([null, false]);
  }, 240_000);

  it("a student with no date of birth on record whom a staff post makes an adult waits for nobody at hostel leave, and reads no sentence there", async () => {
    const who = await student("S");
    await seat(who.account, "K", "TEACHER");
    const r = await reads(hostelLeave, "S", who);
    expect([r.waits, r.field, r.page.includes("Your date of birth is not on your")], "hostel leave").toEqual(["PENDING", undefined, false]);
  }, 120_000);

  it("at a school, where neither the end of a guardian's link nor a competition's consent turns on age, a pupil with no date of birth on record reads each place's own words and no more, and the ending, which is refused, answers the place's own words", async () => {
    const who = await student("S");
    const sentence = "Your date of birth is not on your";
    const linkRead = await reads(linkEnd, "S", who);
    expect([linkRead.waits, linkRead.field, linkRead.page.includes(en.consent.notApplies), linkRead.page.includes(sentence), linkRead.refusal], "the end of a guardian's link").toEqual([true, undefined, true, false, refusedWith("consent.refuseEndNotAdult", en.consent.refuseEndNotAdult)]);
    expect(await grantRefusal("S", who), "the refusal of a grant").toBe("consent.refuseNotAdult");
    expect(await grantDoor("S", who), "the refusal of a grant, at the door").toEqual({ status: 403, error: en.consent.refuseNotAdult });
    const entryRead = await reads(aCompetition, "S", who);
    expect([entryRead.waits, entryRead.field, dig(entryRead.handle.list, "birthdateNotOnRecord"), dig(entryRead.handle.detail, "birthdateNotOnRecord"), entryRead.page.includes(OWN.entry), entryRead.page.includes(sentence), entryRead.handle.again], "a competition entry").toEqual([true, undefined, undefined, undefined, true, false, { ok: true, message: OWN.asked }]);
  }, 120_000);

  it("where no office can add the date until Shalaghar has checked the school, the sentence that says so follows the first in each place, and each refusal answers the two as one sentence; once the school has been checked it follows no longer; and it does not follow for a student who also studies at a college that has been checked, who reads the first sentence in that college's words", async () => {
    // A place held and left at another school, and a place on the roll of a school or a college the operator has not checked.
    const elsewhere = async (who: Who) => {
      await seat(who.account, "O", "STUDENT", { left: true });
      return who;
    };
    const pupil = await elsewhere(await student("U"));
    const collegian = await elsewhere(await student("V"));
    const leaver = await elsewhere(await formerPupil("U"));
    const both = await student("U");
    await seat(both.account, "K", "STUDENT");
    try {
      const seated = await reads(aSeat, "U", pupil);
      const slipped = await reads(aSlip, "U", pupil);
      const boarding = await reads(hostelLeave, "U", pupil);
      const applied = await reads(aPlacement, "V", collegian);
      const linked = await reads(linkEnd, "V", collegian);
      const entered = await reads(aCompetition, "V", collegian);
      const listed = await reads(theDirectory, "U", leaver);
      const atSchool = { college: false, afterCheck: true };
      const atCollege = { college: true, afterCheck: true };
      expect([seated.field, slipped.field, boarding.field, listed.field], "the doors' answers at the school").toEqual([atSchool, atSchool, atSchool, atSchool]);
      expect([applied.field, linked.field, entered.field, dig(entered.handle.list, "birthdateNotOnRecord"), dig(entered.handle.detail, "birthdateNotOnRecord")], "the doors' answers at the college").toEqual([atCollege, atCollege, atCollege, atCollege, atCollege]);
      expect([after(seated.page, OWN.seat, told(false, true)), after(slipped.page, OWN.slip, told(false, true)), after(boarding.page, OWN.leave, told(false, true)), listed.page.includes(told(false, true))], "the pages at the school").toEqual([told(false, true), told(false, true), told(false, true), true]);
      expect([after(applied.page, OWN.placement, told(true, true)), linked.page.includes(told(true, true)), after(entered.handle.listPage, OWN.entry, told(true, true)), after(entered.page, OWN.handIn, told(true, true)), entered.handle.again], "the pages at the college").toEqual([
        told(true, true), true, told(true, true), told(true, true), { ok: true, message: `${OWN.asked} ${told(true, true)}` },
      ]);
      expect([seated.refusal, slipped.refusal, listed.refusal], "the refusals at the school").toEqual([refusedWith(toldKey(false, true), told(false, true)), refusedWith(toldKey(false, true), told(false, true)), refusedWith(toldKey(false, true), told(false, true))]);
      expect(linked.refusal, "the refusal at the college").toEqual(refusedWith(toldKey(true, true), told(true, true)));

      // A student who also studies at a college that has been checked: that college's office can add the date.
      const second = await reads(aSeat, "U", both);
      expect([second.field, after(second.page, OWN.seat, told(true)), second.page.includes(AFTER_CHECK.college), second.refusal], "a student of both").toEqual([{ college: true, afterCheck: false }, told(true), false, refusedWith(toldKey(true), told(true))]);

      // Once the school and the college have been checked.
      await checked("U", true);
      await checked("V", true);
      const seatedNow = await aSeat.read("U", pupil, seated.handle);
      const boardingNow = await hostelLeave.read("U", pupil, boarding.handle);
      const linkedNow = await linkEnd.read("V", collegian, null);
      const listedNow = await theDirectory.read("U", leaver, null);
      expect([seatedNow.field, boardingNow.field, linkedNow.field, listedNow.field], "the doors' answers after the check").toEqual([{ college: false, afterCheck: false }, { college: false, afterCheck: false }, { college: true, afterCheck: false }, { college: false, afterCheck: false }]);
      expect([seatedNow.page.includes(AFTER_CHECK.school), boardingNow.page.includes(AFTER_CHECK.school), linkedNow.page.includes(AFTER_CHECK.college), listedNow.page.includes(AFTER_CHECK.school)], "the second sentence on the pages after the check").toEqual([false, false, false, false]);
      expect([seatedNow.refusal, linkedNow.refusal, listedNow.refusal], "the refusals after the check").toEqual([refusedWith(toldKey(false), told(false)), refusedWith(toldKey(true), told(true)), refusedWith(toldKey(false), told(false))]);
    } finally {
      await checked("U", false);
      await checked("V", false);
    }
  }, 360_000);

  it("the sentence names a school whose office can add the date, and follows the sentence that nobody at the profile's own school can enter it until that school has been checked", async () => {
    // A reader who studies nowhere: a school of their former pupil's row, where rule 1's limit does not hold for them, is named before the profile's own.
    const reader = await person("Reader");
    await seat(reader, "S", "ALUMNUS", { since: 900 });
    await seat(reader, "V", "TEACHER");
    const r = await teacherProfile(reader, "V");
    expect(r.lock, "the door's answer").toEqual({ reason: "SCHOOL_NOT_CHECKED", college: true, afterCheck: false, notOnRecord: { college: false, afterCheck: false } });
    expect([after(r.page, NOT_UNTIL_CHECKED_COLLEGE, told(false)), r.page.includes(AFTER_CHECK.school), r.page.includes(AFTER_CHECK.college)], "the page: the sentence after the first, in a school's words, and no sentence on a check after it").toEqual([told(false), false, false]);
  }, 120_000);

  it("where no school's office can add the date until a check, the sentence names the school of the profile, and the sentence that the office can do this once the school has been checked follows it", async () => {
    const reader = await person("Reader");
    await seat(reader, "U", "ALUMNUS", { since: 900 });
    await seat(reader, "V", "TEACHER");
    const r = await teacherProfile(reader, "V");
    expect(r.lock, "the door's answer").toEqual({ reason: "SCHOOL_NOT_CHECKED", college: true, afterCheck: false, notOnRecord: { college: true, afterCheck: true } });
    expect(after(r.page, NOT_UNTIL_CHECKED_COLLEGE, told(true, true)), "the page").toBe(told(true, true));
  }, 120_000);

  it("a person with no date of birth on record who is neither a student nor a former pupil reads, on their profile at a college that has not been checked, its one sentence and no more", async () => {
    const reader = await person("Reader");
    await seat(reader, "V", "TEACHER");
    const child = await student("S");
    await owner.guardianship.create({ data: { parentUserId: reader, studentMembershipId: child.place, studentSchoolId: ids.S!, relation: "PARENT", status: "ACTIVE" } });
    const r = await teacherProfile(reader, "V");
    expect(r.lock, "the door's answer").toEqual({ reason: "SCHOOL_NOT_CHECKED", college: true, afterCheck: false });
    expect([r.page.includes(NOT_UNTIL_CHECKED_COLLEGE), r.page.includes("Your date of birth is not on your")], "the page").toEqual([true, false]);
  }, 120_000);

  it("where the places of such a boarder cannot be read, hostel leave is drawn with its own words and no sentence, and the failure is logged with the place and the account", async () => {
    const who = await student("S");
    const { handle } = await reads(hostelLeave, "S", who);
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      const r = await asStudent(who, "S", async (ctx) => {
        UNREADABLE.after.set(who.account, 0);
        return { field: (await familyHostel(ctx)).birthdateNotOnRecord, page: await render(FamilyHostelView({ ctx, schoolId: ids.S!, path: "/student/hostel" })) };
      });
      expect(loggedFor(logged, "hostel leave", who.account), "the lines logged for the two reads that failed").toBe(2);
      expect([handle.asked, r.field, r.page.includes(OWN.leave), r.page.includes("Your date of birth is not on your")], "the answer and the page").toEqual(["AWAITING_CONSENT", undefined, true, false]);
    } finally {
      UNREADABLE.after.delete(who.account);
      logged.mockRestore();
    }
  }, 120_000);

  it("where they cannot be read as a permission slip's answer is refused, the refusal answers the slip's own words, and the failure is logged with the place and the account", async () => {
    const who = await student("S");
    const { post } = await aSlip.arrange("S", who);
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      const key = await asStudent(who, "S", (ctx) => {
        // The slip's own read of the student's age is let through; the read that follows it fails.
        UNREADABLE.after.set(who.account, 1);
        return answerSlip(ctx, post, { studentMembershipId: who.place, answer: "YES" }).then(() => "not refused", (error: unknown) => (error as { key?: unknown }).key ?? String(error));
      });
      expect(loggedFor(logged, "a permission slip", who.account), "the line logged for the read that failed").toBe(1);
      expect(key, "the refusal").toBe("collegeDesks.refuseSlipMinor");
    } finally {
      UNREADABLE.after.delete(who.account);
      logged.mockRestore();
    }
  }, 120_000);
});
