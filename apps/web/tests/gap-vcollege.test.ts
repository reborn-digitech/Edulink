/**
 * A college's own words (COL-1 to COL-6): a sentence that names a school, its pupils or its headteacher has a college's
 * form under `atCollege`, and the translator answers with it wherever the place is a college: on the server, in the
 * browser, and in what is said outside a request (a notice, a mail, the week's summary, a certificate).
 *
 * Two ZZ institutions of this suite's own, a college and a school, removed afterwards by the ids collected here.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PrismaClient } from "@prisma/client";
import { DICTIONARIES, translator, type Translate, type TranslationKey } from "@/lib/i18n/dictionary";
import { lookup, translatorFor } from "@/lib/i18n/core";
import type { Locale } from "@/lib/i18n/locales";
import type { ActiveContext } from "@/lib/session";

const who = vi.hoisted(() => ({ session: null as unknown }));
vi.mock("@/lib/session", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/session")>()), sessionForLocale: async () => who.session, getSession: async () => who.session }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }), headers: async () => new Headers() }));
vi.mock("next/navigation", async (importOriginal) => ({ ...(await importOriginal<typeof import("next/navigation")>()), usePathname: () => "/", useRouter: () => ({ push: () => undefined, replace: () => undefined, refresh: () => undefined, prefetch: () => undefined }) }));

const { getT, readerAtCollege } = await import("@/lib/i18n/server");
const { I18nProvider, useT, WordsOf } = await import("@/lib/i18n");
const { dictionaryAsset } = await import("@/lib/i18n/asset");
const { notify } = await import("@/lib/notify");
const { kindForPerson, readsDifferentlyAtCollege, wordsOfNotices } = await import("@/lib/notice-words");
const { listNotifications } = await import("@/lib/api-reads/shared");
const { sendWeeklyDigests } = await import("@/lib/digest");
const { allPresets } = await import("@/lib/certificate-rules");
const { paperKindOf, verifyByCode } = await import("@/lib/certificates");
const { default: CertificateCheckPage } = await import("@/app/certificates/check/page");

vi.stubGlobal("React", React);
const db = new PrismaClient();
const STAMP = Date.now();
const MAILBOX = `zz-gap-vcollege-mail-${STAMP}@test.invalid`;
vi.stubEnv("EMAIL_TRANSPORT", "devbox");
const schools: string[] = [];
const users: string[] = [];
const place: Record<"COLLEGE" | "SCHOOL", string> = { COLLEGE: "", SCHOOL: "" };

const LOCALES = ["en", "hi", "mr"] as const satisfies readonly Locale[];
type Tree = { [k: string]: string | Tree };
const flat = (tree: Tree, prefix = ""): [string, string][] => Object.entries(tree).flatMap(([k, v]) => (typeof v === "string" ? [[prefix + k, v] as [string, string]] : flat(v, `${prefix}${k}.`)));
const own = Object.fromEntries(LOCALES.map((l) => [l, new Map(flat(DICTIONARIES[l].atCollege as unknown as Tree))])) as Record<Locale, Map<string, string>>;
const holes = (s: string) => (s.match(/\[\[[\w.]+\]\]|\{\w+\}/g) ?? []).sort().join(" ");

async function person(name: string): Promise<string> {
  const id = (await db.user.create({ data: { name: `ZZ Gap vcollege ${name}`, email: `zz-gap-vcollege-${users.length}-${STAMP}@test.invalid`, prefs: "{}" }, select: { id: true } })).id;
  users.push(id);
  return id;
}
const member = async (userId: string, kind: "COLLEGE" | "SCHOOL", role: string) =>
  (await db.membership.create({ data: { userId, schoolId: place[kind], role, status: "ACTIVE", ...(role === "STUDENT" ? { gradeLevel: "10" } : {}) }, select: { id: true } })).id;
const child = async (parent: string, kind: "COLLEGE" | "SCHOOL", name: string) => {
  const m = await member(await person(name), kind, "STUDENT");
  await db.guardianship.create({ data: { parentUserId: parent, studentMembershipId: m, studentSchoolId: place[kind], status: "ACTIVE" } });
  return m;
};
const session = (userId: string, role: string, schoolId: string | null) =>
  ({ sessionId: `zz-gap-vcollege-${STAMP}`, membershipId: null, schoolId, role, user: { id: userId, name: "ZZ", preferredName: null, email: null, avatarKey: null, isMinor: false, prefs: { locale: "en" } } }) as unknown as ActiveContext;

const AT_COLLEGE = "The college office sets this up. You can read it here, not change it.";
const AT_SCHOOL = "The school office sets this up. You can read it here, not change it.";
const said = async () => (await getT())("common.officeSetsThis");

let staff: string, mixed: string, collegeOnly: string;
beforeAll(async () => {
  for (const kind of ["COLLEGE", "SCHOOL"] as const) {
    const tag = kind.toLowerCase();
    place[kind] = (await db.school.create({ data: { name: `ZZ Gap vcollege ${tag} ${STAMP}`, slug: `zz-gap-vcollege-${tag}-${STAMP}`, code: `ZW${kind[0]}${String(STAMP).slice(-7)}`, contactEmail: `zz-gap-vcollege-${tag}-${STAMP}@test.invalid`, timezone: "Asia/Kolkata", kind, isTestFixture: true }, select: { id: true } })).id;
    schools.push(place[kind]);
  }
  staff = await person("staff");
  await member(staff, "COLLEGE", "ADMIN");
  mixed = await person("guardian of both");
  await child(mixed, "COLLEGE", "older child");
  await child(mixed, "SCHOOL", "younger child");
  collegeOnly = await person("guardian at the college");
  await child(collegeOnly, "COLLEGE", "only child");
}, 60_000);
afterAll(async () => {
  if (users.length) await db.notification.deleteMany({ where: { userId: { in: users } } });
  if (schools.length) await db.school.deleteMany({ where: { id: { in: schools } } });
  if (users.length) await db.user.deleteMany({ where: { id: { in: users } } });
  await db.outboundEmail.deleteMany({ where: { to: MAILBOX } });
  await db.$disconnect();
}, 60_000);
beforeEach(() => {
  who.session = null;
});

describe("the college's sentences in the dictionaries (COL-1, COL-6)", () => {
  it("each stand for a sentence the dictionary has, in all three languages, with the same blanks", () => {
    expect(own.en.size).toBeGreaterThan(400);
    for (const l of LOCALES) {
      expect([...own[l].keys()], l).toEqual([...own.en.keys()]);
      const wrong = [...own[l]].filter(([k, v]) => {
        const shared = lookup(DICTIONARIES[l], k);
        return shared === undefined || holes(shared) !== holes(v);
      });
      expect(wrong.map(([k]) => `${l}:${k}`)).toEqual([]);
    }
  });

  it("have a form for one wherever the sentence they stand for has, or neither", () => {
    const wrong = [...own.en.keys()].filter((k) => !k.endsWith("One") && lookup(DICTIONARIES.en, `${k}One`) !== undefined && !own.en.has(`${k}One`) && /school|pupil|grade|headteacher/i.test(lookup(DICTIONARIES.en, `${k}One`)!));
    expect(wrong).toEqual([]);
    expect([...own.en.keys()].filter((k) => k.endsWith("One") && lookup(DICTIONARIES.en, k.slice(0, -3)) !== undefined && !own.en.has(k.slice(0, -3)) && /school|pupil|headteacher/i.test(lookup(DICTIONARIES.en, k.slice(0, -3))!))).toEqual([]);
  });

  /** Sentences of a college that do mean a school: where somebody studied before, or a school elsewhere on the platform. */
  const MEANS_A_SCHOOL = new Set([
    "audit.birthdateChangedElsewhere",
    "access.onlySchoolStaffReadTheBoard", "certificateDefaults.rowPreviousSchool", "certificatePlaceholders.pupil_previousSchool", "notifTitle.birthdateChangedElsewhere",
    "pupilRecord.previousSchool", "pupilRecord.previousSchoolTcNumber", "pupilRecord.tcHint", "pupilRecord.penElsewhereActive", "pupilRecord.penElsewhereLeft",
    "record.schoolsOne", "record.schoolsMany", "record.selfIntro", "record.otherIntro", "record.reasonTransferred", "record.noRecordBody", "record.childrenIntro",
    "refusal.mergePenOtherBringOver", "refusal.mergeOfficeMayCorrect",
  ]);
  const SCHOOL_WORDS = {
    en: /\b(?:school|pupil|headteacher|class teacher)/i,
    hi: /स्कूल|प्रधानाचार्य|प्रधानाध्यापक|कक्षा.?शिक्षक/,
    // A workshop and a laboratory end in the same word.
    mr: /(?<!कार्य|प्रयोग)(?:शाळ|शाले)|मुख्याध्यापक|वर्गशिक्षक/,
  } as const;
  it("hold no school's word, but for those that mean a real school", () => {
    const wrong = LOCALES.flatMap((l) =>
      [...own[l]].filter(([k, v]) => !MEANS_A_SCHOOL.has(k) && SCHOOL_WORDS[l].test(v.replace(/\{\w+\}|\[\[[\w.]+\]\]|शाळाघर/g, ""))).map(([k, v]) => `${l}:${k}: ${v}`));
    expect(wrong).toEqual([]);
    expect([...MEANS_A_SCHOOL].filter((k) => !own.en.has(k))).toEqual([]);
  });

  it("are chosen by the translator alone, and a school's sentence stays as it was", () => {
    for (const l of LOCALES) {
      const [school, college] = [translatorFor(DICTIONARIES[l]), translatorFor(DICTIONARIES[l], true)];
      for (const [k, v] of own[l]) {
        expect(college(k as TranslationKey), k).toBe(v);
        expect(school(k as TranslationKey), k).toBe(lookup(DICTIONARIES[l], k));
      }
      expect(college("common.homeLink")).toBe(school("common.homeLink"));
    }
    expect(translator("en", "AUTONOMOUS_COLLEGE")("common.officeSetsThis")).toBe(AT_COLLEGE);
    for (const kind of [undefined, null, "SCHOOL", "anything else"]) expect(translator("en", kind)("common.officeSetsThis")).toBe(AT_SCHOOL);
    const t: Translate = translator("en");
    // @ts-expect-error a caller never names the college's form
    t("atCollege.common.officeSetsThis");
  });
});

describe("the reader's place on the server (COL-2)", () => {
  it("is the college of the active membership", async () => {
    who.session = session(staff, "ADMIN", place.COLLEGE);
    expect(await said()).toBe(AT_COLLEGE);
    who.session = session(staff, "ADMIN", place.SCHOOL);
    expect(await said()).toBe(AT_SCHOOL);
  });

  it("is a college for a guardian only when every child is at one", async () => {
    who.session = session(collegeOnly, "PARENT", null);
    expect(await said()).toBe(AT_COLLEGE);
    who.session = session(mixed, "PARENT", null);
    expect(await said()).toBe(AT_SCHOOL);
  });

  it("is a school's for nobody signed in, no place, or one that cannot be found", async () => {
    expect(await said()).toBe(AT_SCHOOL);
    who.session = session(staff, "ADMIN", null);
    expect(await said()).toBe(AT_SCHOOL);
    who.session = session(staff, "ADMIN", "zz-no-such-place");
    expect(await said()).toBe(AT_SCHOOL);
  });

  it("gives way to the institution a public page is about", async () => {
    expect((await getT("COLLEGE"))("common.officeSetsThis")).toBe(AT_COLLEGE);
    who.session = session(staff, "ADMIN", place.COLLEGE);
    expect((await getT("SCHOOL"))("common.officeSetsThis")).toBe(AT_SCHOOL);
  });
});

describe("the words in the browser (COL-3)", () => {
  const Says = () => React.createElement("p", null, useT()("common.officeSetsThis"));
  const says = React.createElement(Says);
  const draw = (college: boolean, children: React.ReactNode = says) => renderToStaticMarkup(React.createElement(I18nProvider, { locale: "en", href: dictionaryAsset("en").href, college } as React.ComponentProps<typeof I18nProvider>, children));
  it("are those of the server, from one file that holds both", async () => {
    expect(draw(true)).toBe(`<p>${AT_COLLEGE}</p>`);
    expect(draw(false)).toBe(`<p>${AT_SCHOOL}</p>`);
    who.session = session(staff, "ADMIN", place.COLLEGE);
    expect(draw(await readerAtCollege())).toBe(`<p>${await said()}</p>`);
    expect((JSON.parse(dictionaryAsset("en").json) as { atCollege: { common: Record<string, string> } }).atCollege.common.officeSetsThis).toBe(AT_COLLEGE);
  });
  it("follow the institution a part of the page is about", () => {
    expect(draw(false, React.createElement(WordsOf, { college: true } as React.ComponentProps<typeof WordsOf>, says))).toBe(`<p>${AT_COLLEGE}</p>`);
    expect(draw(true, React.createElement(WordsOf, { college: false } as React.ComponentProps<typeof WordsOf>, says))).toBe(`<p>${AT_SCHOOL}</p>`);
  });
});

describe("what is said outside a request (COL-4)", () => {
  const latest = (userId: string) => db.notification.findFirstOrThrow({ where: { userId }, orderBy: { createdAt: "desc" }, select: { title: true, body: true } });

  it("a notice speaks as the institution it is about", async () => {
    const to = await person("told");
    await notify({ userId: to, kind: "REMARK", schoolId: place.COLLEGE, titleKey: "notifTitle.newMessageFromSchool", bodyKey: "notifBody.birthdateSet" });
    expect(await latest(to)).toEqual({ title: "New message from your college", body: "The college office set your date of birth. If it is wrong, tell the office." });
    await notify({ userId: to, kind: "REMARK", schoolId: place.SCHOOL, titleKey: "notifTitle.newMessageFromSchool", bodyKey: "notifBody.birthdateSet" });
    expect(await latest(to)).toEqual({ title: "New message from your school", body: "The school office set your date of birth. If it is wrong, tell the office." });
  });

  it("the list says each stored notice again as its own institution, for a reader who has left it too", async () => {
    const to = await person("reader of both");
    for (const kind of ["COLLEGE", "SCHOOL"] as const) await notify({ userId: to, kind: "REMARK", schoolId: place[kind], titleKey: "notifTitle.newMessageFromSchool", bodyKey: "notifBody.birthdateSet" });
    who.session = session(to, "TEACHER", place.SCHOOL);
    const { items } = await listNotifications(who.session as ActiveContext, { limit: 10 });
    expect(items.map((n) => n.title).sort()).toEqual(["New message from your college", "New message from your school"]);
    const words = await wordsOfNotices([{ schoolId: place.COLLEGE }, { schoolId: null }], "en", translator("en"));
    expect(words({ schoolId: place.COLLEGE })("common.officeSetsThis")).toBe(AT_COLLEGE);
    expect(words({ schoolId: null })("common.officeSetsThis")).toBe(AT_SCHOOL);
  });

  it("a message about a person's own account speaks as all their places do", async () => {
    expect(await kindForPerson(staff)).toBe("COLLEGE");
    expect(await kindForPerson(collegeOnly)).toBe("COLLEGE");
    expect(await kindForPerson(mixed)).toBe("SCHOOL");
    expect(await kindForPerson(await person("nowhere"))).toBeNull();
    expect(readsDifferentlyAtCollege("notifTitle.newMessageFromSchool")).toBe(true);
    expect(readsDifferentlyAtCollege("common.homeLink")).toBe(false);
  });

  it("the changed-address mail names the college", async () => {
    const { sendEmailChangedNotice } = await import("@/lib/email");
    await sendEmailChangedNotice(MAILBOX, "zz2@test.invalid", "en", await kindForPerson(staff));
    await sendEmailChangedNotice(MAILBOX, "zz2@test.invalid", "en");
    const mails = await db.outboundEmail.findMany({ where: { to: MAILBOX }, select: { text: true } });
    expect(mails.map((m) => /contact your (school|college)/.exec(m.text)?.[1]).sort()).toEqual(["college", "school"]);
  });

  it("the week's summary is the college's when every child is at one", async () => {
    for (const parent of [mixed, collegeOnly])
      for (const g of await db.guardianship.findMany({ where: { parentUserId: parent }, select: { studentMembershipId: true, studentSchoolId: true } })) {
        const klass = await db.class.create({ data: { schoolId: g.studentSchoolId, name: `ZZ vcollege ${g.studentMembershipId.slice(-6)}`, gradeLevel: "10", joinCode: g.studentMembershipId.slice(-10).toUpperCase() }, select: { id: true } });
        await db.enrollment.create({ data: { schoolId: g.studentSchoolId, classId: klass.id, studentMembershipId: g.studentMembershipId, status: "ACTIVE" } });
        await db.earnedBadge.create({ data: { schoolId: g.studentSchoolId, studentMembershipId: g.studentMembershipId, badgeId: "zz-vcollege", label: "ZZ", permanent: true } });
      }
    expect((await sendWeeklyDigests({ onlyParentUserIds: [mixed, collegeOnly] })).sent).toBe(2);
    expect((await latest(collegeOnly)).title).toBe("This week at college");
    expect((await latest(mixed)).title).toBe("This week at school");
  });

  it("a record says each place in its own words: an earlier school's grade and leaving stay a school's for a reader at a college", async () => {
    const { RecordView } = await import("@/app/record/record-view");
    const block = (over: Record<string, unknown>) => ({ membershipId: "m", schoolId: "s", schoolName: "ZZ", gradeLevel: "10", joinedAt: new Date("2021-08-01"), leftAt: new Date("2025-05-01"), current: false, attendanceMarked: 0, attendancePresent: 0, attendancePercent: null, gradeCards: null, programme: null, certificate: { id: "c", reason: "LEFT", destination: null, note: null, reportCardCount: 0 }, cards: [], badges: [], withheld: { attendance: false, results: false }, ...over });
    const record = { studentUserId: "u", name: "ZZ", preferredName: null, avatarKey: null, schools: [block({})], totals: { schools: 1, cards: 0, badges: 0, attendanceMarked: 0, attendancePresent: 0, attendancePercent: null } };
    who.session = session(staff, "ADMIN", place.COLLEGE);
    const html = renderToStaticMarkup(await RecordView({ record: record as unknown as Parameters<typeof RecordView>[0]["record"], self: true }));
    expect(html).toContain(translator("en")("record.gradeLevel", { level: "10" }));
    expect(html).toContain(translator("en")("record.reasonLeft"));
    expect(html).not.toContain(translator("en", "COLLEGE")("record.reasonLeft"));
  });

  it("a certificate's own text names students and a college, in the ready texts and on the page that checks one", async () => {
    const text = (kind?: string) => JSON.stringify(allPresets(kind));
    expect(text("COLLEGE")).not.toBe(text());
    const about = await member(await person("certified"), "COLLEGE", "STUDENT");
    const code = `ZW${String(STAMP).slice(-9)}`;
    const paper = await db.issuedCertificate.create({ data: { schoolId: place.COLLEGE, studentMembershipId: about, kind: "BONAFIDE", locale: "en", serial: "ZZ/1", number: 1, title: "ZZ", code, dataJson: JSON.stringify({ "school.name": "ZZ College" }) } });
    expect(await paperKindOf(paper.id)).toBe("COLLEGE");
    expect(await verifyByCode(code)).toMatchObject({ valid: true, place: "COLLEGE", schoolName: "ZZ College" });
    const page = renderToStaticMarkup(await CertificateCheckPage({ searchParams: Promise.resolve({ code }) }));
    expect(page).toContain("Only the kind, serial, college and date are shown.");
  });
});
