/**
 * What a reader saw as the teacher, the exam controller, the quality coordinator and the placement officer, and who may
 * be a mentor (December 2026). The server's half; the phone's stands in apps/mobile/test/screens/gap-vteach.test.tsx.
 *
 *   TEA-1   the list of mentors offered an expert the pairing always refuses
 *   TEA-2   an approved examination form sent back was answered as refused
 *   TEA-3   a practical record nobody changed was answered with two reasons, one of them untrue
 *   TEA-8, TEA-9, TEA-11  sentences that spoke of an API, of the wrong page, and of "1 publications"
 *   TEA-10, FAM-11  a school's words for a pupil at a college
 *
 * One scratch ZZ college and one ZZ school of this suite's own, removed afterwards by their ids.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";

const held = vi.hoisted(() => ({ practicals: null as null | { count: number; kept?: { studentMembershipId: string; name: string; marks: number | null; performedOn: string }[] } }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined, revalidateTag: () => undefined }));
vi.mock("next/navigation", async (importOriginal) => ({ ...(await importOriginal<typeof import("next/navigation")>()), useRouter: () => ({ refresh() {}, push() {}, replace() {}, prefetch() {} }), usePathname: () => "/mentoring", useSearchParams: () => new URLSearchParams() }));
// Which rows a colleague changed is tests/gap-desks.test.ts's matter; here only what the teacher is told of the answer.
vi.mock("@/lib/stream-records", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/stream-records")>();
  return { ...real, savePracticals: async (...args: Parameters<typeof real.savePracticals>) => held.practicals ?? real.savePracticals(...args) };
});

import { PLATFORM_FEATURES } from "@edulink/contracts";
import { createSession, getSession, type ActiveContext } from "@/lib/session";
import { setFeaturesForTests } from "@/lib/platform-features";
import { setActivePlansForTests } from "@/lib/person-plans";
import { createMentorship, pairingOptions } from "@/lib/mentoring";
import { FORM_IDLE } from "@/lib/form-state";
import { LOCALES } from "@/lib/i18n/locales";
import { translator } from "@/lib/i18n/dictionary";
import { I18nProvider } from "@/lib/i18n/provider";
import { dictionaryAsset } from "@/lib/i18n/asset";
import { ToastProvider } from "@/components/ui/toast";
import { __resetCookies, __setHeaders } from "./stubs/next-headers";
import { savePracticalsAction } from "@/app/(app)/admin/stream-records/actions";
import { decideFormAction } from "@/app/(app)/exam-cell/actions";
import SessionFormsPage from "@/app/(app)/exam-cell/sessions/[sessionId]/page";
import MentoringPage from "@/app/(app)/mentoring/page";
import { PairForm } from "@/app/(app)/mentoring/pair-form";
import { db, makeCollege, refusalOf, type College } from "./ta-college-exam-cell-fixture";

(globalThis as { React?: typeof React }).React = React;
const STAMP = Date.now();
const MAIL = (who: string) => `zz-gap-vteach-${who}-${STAMP}@test.invalid`;
const t = translator("en");
const id: Record<string, string> = {};
const people: string[] = [];
let c: College;

async function signIn(userId: string, schoolId: string | null, role: string): Promise<ActiveContext> {
  __resetCookies();
  __setHeaders({});
  await createSession(userId, { schoolId, role: role as never });
  return (await getSession())!;
}
const person = async (who: string, name: string, data: { birthdate?: Date; isMinor?: boolean } = {}) => {
  id[who] = (await db.user.create({ data: { name, email: MAIL(who), isTestFixture: true, ...data }, select: { id: true } })).id;
  people.push(id[who]);
  return id[who];
};
const draw = (page: React.ReactElement) => renderToStaticMarkup(React.createElement(I18nProvider, { locale: "en", href: dictionaryAsset("en").href } as Parameters<typeof I18nProvider>[0], React.createElement(ToastProvider, null, page))).replaceAll("&#x27;", "'").replaceAll("&amp;", "&");
const words = (html: string) => html.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ");
const mentoring = async () => words(draw(await MentoringPage({ searchParams: Promise.resolve({}) })));

beforeAll(async () => {
  c = await makeCollege("Vteach", { students: 2 });
  const born = new Date(Date.UTC(new Date().getUTCFullYear() - 16, 0, 15));
  await db.user.update({ where: { id: c.user.s1! }, data: { birthdate: born, isMinor: true } });
  id.school = (await db.school.create({ data: { name: `ZZ Gap Vteach School ${STAMP}`, slug: `zz-gap-vteach-${STAMP}`, code: `ZGV${String(STAMP).slice(-7)}`, contactEmail: MAIL("school"), timezone: "Asia/Kolkata", kind: "SCHOOL", isTestFixture: true }, select: { id: true } })).id;
  await db.membership.create({ data: { userId: await person("office", "ZZ Gap Office"), schoolId: c.id, role: "ADMIN", status: "ACTIVE" } });
  await db.membership.create({ data: { userId: await person("head", "ZZ Gap Head"), schoolId: id.school, role: "ADMIN", status: "ACTIVE" } });
  id.pupilM = (await db.membership.create({ data: { userId: await person("pupil", "ZZ Gap Pupil", { birthdate: born, isMinor: true }), schoolId: id.school, role: "STUDENT", status: "ACTIVE" }, select: { id: true } })).id;
  await person("father", "ZZ Gap Father");
  await db.guardianship.create({ data: { parentUserId: id.father!, studentMembershipId: c.students[0]!, studentSchoolId: c.id, relation: "PARENT", status: "ACTIVE" } });
  await person("mother", "ZZ Gap Mother");
  await db.guardianship.create({ data: { parentUserId: id.mother!, studentMembershipId: id.pupilM, studentSchoolId: id.school, relation: "PARENT", status: "ACTIVE" } });
  for (const [who, name, offering] of [["captain", "ZZ Captain", "SESSIONS"], ["guide", "ZZ Guide", "MENTORING"], ["both", "ZZ Both", "BOTH"]] as const) {
    const userId = await person(who, name);
    id[`${who}P`] = (await db.expertProfile.create({ data: { userId, headline: `${name} headline`, offering, mentorCapacity: 5, publishedAt: new Date(), verifiedAt: new Date() }, select: { id: true } })).id;
  }
  setFeaturesForTests([...PLATFORM_FEATURES]);
  setActivePlansForTests([]);
}, 120_000);

afterEach(() => {
  held.practicals = null;
  __resetCookies();
  __setHeaders({});
});

afterAll(async () => {
  const users = [...people, ...(c ? Object.values(c.user) : [])];
  await db.session.deleteMany({ where: { userId: { in: users } } });
  await db.mentorThread.deleteMany({ where: { schoolId: { in: [c?.id, id.school].filter((s): s is string => Boolean(s)) } } });
  await db.expertProfile.deleteMany({ where: { userId: { in: people } } });
  await db.notification.deleteMany({ where: { userId: { in: users } } });
  await db.auditLog.deleteMany({ where: { actorUserId: { in: users } } });
  await c?.drop();
  if (id.school) await db.school.deleteMany({ where: { id: id.school } });
  await db.user.deleteMany({ where: { id: { in: people } } });
  await db.$disconnect();
}, 60_000);

describe("TEA-1: who may be chosen as a mentor", () => {
  it("the list holds everybody the pairing takes, and not the expert who gives sessions alone", async () => {
    const office = await signIn(id.office!, c.id, "ADMIN");
    const mine = new Set([id.captainP, id.guideP, id.bothP]);
    const offered = (await pairingOptions(office)).experts.map((e) => e.id).filter((e) => mine.has(e));
    expect(offered.sort()).toEqual([id.guideP, id.bothP].sort());
    expect(await refusalOf(createMentorship(office, { expertProfileId: id.captainP!, studentMembershipId: c.students[1]!, purpose: "ZZ Finding a way into law" }))).toMatchObject({ key: "access.offersSessionsNotMentoring" });
  });
});

describe("TEA-2: an examination form the exam cell decides", () => {
  it("an approved one is answered as sent back to the student, one that waits as refused", async () => {
    const session = (await db.examSession.create({ data: { schoolId: c.id, name: `ZZ Winter ${STAMP}`, kind: "REGULAR", termId: c.term, status: "FORMS" }, select: { id: true } })).id;
    const form = async (student: string, status: string, coursesJson: unknown) => (await db.examForm.create({ data: { schoolId: c.id, sessionId: session, studentMembershipId: student, coursesJson: JSON.stringify(coursesJson), eligibilityJson: "{}", eligible: true, noDues: true, status, submittedAt: new Date() }, select: { id: true } })).id;
    const approved = await form(c.students[0]!, "APPROVED", [{ courseId: c.c1, kind: "REGULAR", mark: "BARRED" }, { courseId: c.c2, kind: "REGULAR" }]);
    const waiting = await form(c.students[1]!, "SUBMITTED", [{ courseId: c.c1, kind: "REGULAR" }]);
    await signIn(c.user.ctrl!, c.id, "EXAM_CONTROLLER");
    const html = draw(await SessionFormsPage({ params: Promise.resolve({ sessionId: session }), searchParams: Promise.resolve({}) }));
    for (const [formId, button, answer] of [[approved, t("examCell.sendBack"), "The form is sent back to the student."], [waiting, t("examCell.refuse"), "Form refused."]] as const) {
      // What the page itself sends: the hidden fields of the form that holds the button, and the button's own name.
      const own = html.split("<form").find((f) => f.includes(`value="${formId}"`) && f.includes(`${button}</`))!;
      expect(own, button).toBeTruthy();
      const data = new FormData();
      for (const [tag] of own.matchAll(/<input type="hidden"[^>]*>/g)) data.set(/name="([^"]*)"/.exec(tag)![1]!, /value="([^"]*)"/.exec(tag)?.[1] ?? "");
      if (!data.has("approve")) data.set("approve", "0");
      data.set("reason", "ZZ shortage condoned");
      expect(await decideFormAction(FORM_IDLE, data), button).toMatchObject({ ok: true, message: answer });
      expect((await db.examForm.findUniqueOrThrow({ where: { id: formId } })).status).toBe("REFUSED");
    }
  });
});

describe("TEA-3: the practical record's answer", () => {
  const save = async () => {
    await signIn(c.user.ctrl!, c.id, "EXAM_CONTROLLER");
    const form = new FormData();
    for (const [k, v] of Object.entries({ offeringId: c.o1, experimentNo: "1", title: "ZZ Ohm's law", performedOn: "2026-10-01", student: c.students[0]!, [`marks:${c.students[0]}`]: "14" })) form.append(k, v);
    return savePracticalsAction(FORM_IDLE, form);
  };
  const kept = [{ studentMembershipId: "m1", name: "ZZ Asha", marks: 17, performedOn: "2026-10-01" }];

  it("nothing changed is said once and truly; a colleague's change is the one reason given; a save beside one is still said", async () => {
    held.practicals = { count: 0 };
    expect(await save()).toMatchObject({ ok: true, message: "Nothing was changed: the marks are as they were saved." });
    held.practicals = { count: 0, kept };
    const answer = await save();
    expect(answer).toMatchObject({ ok: true, note: expect.stringContaining("ZZ Asha (17") });
    expect(answer.message).toBeUndefined();
    held.practicals = { count: 1, kept };
    expect(await save()).toMatchObject({ ok: true, message: t("streamRecords.practicalSaved"), note: expect.stringContaining("ZZ Asha (17") });
  });
});

describe("sentences a reader met on the desks", () => {
  it("TEA-11: a count of one never stands before a plural", () => {
    expect(t("iqac.countsLine", { fdps: 1, publications: 1 })).toBe("FDPs of five days or more: 1 · Publications: 1");
    expect(t("placement.sectorLine", { companies: 1, offers: 1 })).toBe("Companies: 1 · Offers: 1");
    for (const key of ["examCell.attempts", "deskParity.backlogAttempts"] as const) expect(t(key, { count: 1 }), key).toBe("Attempts: 1");
    expect(t("deskParity.publicationsN", { n: 1 })).toBe("Publications: 1");
    expect(t("deskParity.fdpsN", { n: 1 })).toBe("FDPs of five days or more: 1");
  });

  it("TEA-8, TEA-9: the moot form names no API, and only the web's is sent to the phone; the phone's placement line names the web, the web's its own page", () => {
    for (const { code: locale } of LOCALES) {
      const tr = translator(locale);
      expect(tr("streamRecords.moots.addBodyByKind"), locale).not.toMatch(/API|एपीआ|phone|फ़ोन|फोन/i);
      expect(tr("streamRecords.moots.moreTeams"), locale).not.toMatch(/API|एपीआ/i);
      expect(tr("deskParity.seasonNoneBody", { batch: "2027" }), locale).toMatch(/2027.*(web|वेब)/);
      expect(tr("deskParity.seasonNoneBody", { batch: "2027" }), locale).not.toContain(tr("placement.tabAnalytics"));
    }
    expect(t("streamRecords.moots.moreTeams")).toBe("For more than four teams, use the phone app.");
  });
});

describe("mentoring's words, by the kind of the school as well as by age", () => {
  it("TEA-10: a college's office chooses a student, a school's a pupil", async () => {
    const props = { experts: [{ id: "e1", name: "ZZ Guide", headline: "ZZ", verified: true }], pupils: [] };
    expect(words(draw(React.createElement(PairForm, { ...props, college: true })))).toContain("There is no student to pair yet.");
    expect(words(draw(React.createElement(PairForm, props)))).toContain("You have no pupils to pair.");
    const html = draw(React.createElement(PairForm, { experts: [], pupils: [], college: true }));
    expect(words(html)).toContain("nobody to pair a student with");
  });

  it("FAM-11: a college student under 18 reads of the college and their guardians; so does one with no date of birth on record", async () => {
    for (const who of ["s1", "s2"]) {
      await signIn(c.user[who]!, c.id, "STUDENT");
      const page = await mentoring();
      expect(page, who).toContain("Your college and your guardians can read every conversation.");
      expect(page, who).toContain("sets up mentoring between a student and an expert");
      expect(page, who).toContain("Your college looks at it first. If they agree, your guardian has to say yes too.");
      expect(page, who).not.toMatch(/pupil|outside school|your school/i);
    }
  });

  it("FAM-11: a guardian of a college student reads a college's words; a pupil, and a guardian, at a school read as before", async () => {
    await signIn(id.father!, null, "PARENT");
    expect(await mentoring()).toContain("between a student and an expert");
    for (const [who, at, role] of [["mother", null, "PARENT"], ["pupil", id.school!, "STUDENT"]] as const) {
      await signIn(id[who]!, at, role);
      const page = await mentoring();
      expect(page, who).toContain("can be read by the pupil’s guardians and by the school");
      expect(page, who).toContain("between a pupil and an expert");
    }
    expect(await mentoring()).toContain("Someone from outside school");
  });
});
