/**
 * THE TWO CARDS OF ASSIGNED SETS, TOLD HIDDEN (decision 0012, decision 8). Where practice is hidden from a pupil at
 * their school, the Practice layout tells the pupil's card `hidden` and the guardian's practice page tells the child's
 * card the same; tests/premium-sets-alone.test.ts holds both tellings. This suite draws each card: told hidden, it
 * reads its sentence for hidden practice above the assigned set, with nothing of a plan or a price; not told, it reads
 * its sentence that names the Student plan.
 *
 * Each card is a server component: a case awaits it and draws its tree to markup inside the providers a page stands in,
 * under a session of the card's own reader. On a ZZ school, a pupil with one assigned set, the pupil's guardian and a
 * teacher of this suite's own, removed after.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PrismaClient } from "@prisma/client";
import { createSession } from "@/lib/session";
import { translator } from "@/lib/i18n/dictionary";
import { I18nProvider } from "@/lib/i18n/provider";
import { dictionaryAsset } from "@/lib/i18n/asset";
import { ToastProvider } from "@/components/ui/toast";
import { OnceSetsCard } from "@/components/practice/once-sets";
import { ChildOnceSetsCard } from "@/components/practice/child-once-sets";
import { __resetCookies, __setHeaders } from "../tests/stubs/next-headers";

(globalThis as { React?: typeof React }).React = React;
const db = new PrismaClient();
const STAMP = Date.now();
const t = translator("en");
/** The pupil's name as the fixture gives it, which the guardian's page hands the child's card. */
const CHILD = "ZZ SetCards pupil";
const CHAPTER = `ZZ SetCards Fractions ${STAMP}`;
const email = (who: string) => `zz-setcards-${who}-${STAMP}@test.invalid`;
const ids = { school: "", pupil: "", pupilMembership: "", guardian: "" };
const people: string[] = [];
const topics: string[] = [];
/** Each card's two sentences as the dictionary gives them, and the Student plan's name. */
const PUPIL = { hidden: t("practiceOnce.hiddenIntro"), plan: t("practiceOnce.intro", { n: 10 }) };
const GUARDIAN = { hidden: t("practiceOnce.guardianHiddenIntro", { name: CHILD }), plan: t("practiceOnce.guardianIntro", { name: CHILD }) };
const PLAN = t("plans.nameStudent");

/** A session of the suite's own person, as the card's reader holds one. */
async function signedIn(userId: string, opts: { schoolId?: string | null; role: "STUDENT" | "PARENT" }) {
  __resetCookies();
  __setHeaders({});
  await createSession(userId, opts);
}

/** A card as its reader reads it: awaited, its tree drawn inside the providers, the markup's marks taken out. */
const drawn = async (card: Promise<React.ReactElement | null>) =>
  renderToStaticMarkup(React.createElement(I18nProvider, { locale: "en", href: dictionaryAsset("en").href } as Parameters<typeof I18nProvider>[0], React.createElement(ToastProvider, null, await card)))
    .replace(/<[^>]*>/g, " ")
    .replace(/&#x27;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();

/**
 * A card's text in short: which of its two sentences it holds, and whether it names the plan or a price. The
 * guardian's sentence for hidden practice stands inside the one that names the plan, so a text that holds the plan's
 * sentence reads "plan", and "hidden" only where the plan's sentence does not stand.
 */
const reads = (text: string, sentences: { hidden: string; plan: string }) => [
  text.includes(sentences.plan) ? "plan" : text.includes(sentences.hidden) ? "hidden" : "neither",
  [text.includes(PLAN) ? "plan" : "", text.includes("₹") ? "price" : ""].filter(Boolean).join("+") || "none",
];

beforeAll(async () => {
  ids.school = (await db.school.create({ data: { name: `ZZ SetCards ${STAMP}`, slug: `zz-setcards-${STAMP}`, code: `ZXK${String(STAMP).slice(-6)}`, contactEmail: email("school"), timezone: "Asia/Kolkata", isTestFixture: true }, select: { id: true } })).id;
  const user = async (who: string) => {
    const id = (await db.user.create({ data: { name: `ZZ SetCards ${who}`, email: email(who), isTestFixture: true }, select: { id: true } })).id;
    people.push(id);
    return id;
  };
  ids.pupil = await user("pupil");
  ids.guardian = await user("guardian");
  const teacher = await user("teacher");
  ids.pupilMembership = (await db.membership.create({ data: { userId: ids.pupil, schoolId: ids.school, role: "STUDENT", status: "ACTIVE", studentCode: `ZXK1${STAMP}`, gradeLevel: "5" }, select: { id: true } })).id;
  const teacherMembership = (await db.membership.create({ data: { userId: teacher, schoolId: ids.school, role: "TEACHER", status: "ACTIVE" }, select: { id: true } })).id;
  await db.membership.create({ data: { userId: ids.guardian, schoolId: ids.school, role: "PARENT", status: "ACTIVE" } });
  await db.guardianship.create({ data: { parentUserId: ids.guardian, studentMembershipId: ids.pupilMembership, studentSchoolId: ids.school, status: "ACTIVE" } });
  // One class with the pupil in it, and one set assigned to it.
  const classId = (await db.class.create({ data: { schoolId: ids.school, name: `ZZ SetCards Class ${STAMP}`, gradeLevel: "5", joinCode: `ZXK${String(STAMP).slice(-6)}` }, select: { id: true } })).id;
  await db.classTeacher.create({ data: { classId, schoolId: ids.school, teacherMembershipId: teacherMembership, role: "LEAD" } });
  await db.enrollment.create({ data: { classId, schoolId: ids.school, studentMembershipId: ids.pupilMembership, status: "ACTIVE" } });
  topics.push((await db.quizTopic.create({ data: { subject: "MATHS", classLevel: 5, chapter: "ZZ SetCards", name: CHAPTER, slug: `zz-setcards-fractions-${STAMP}`, summary: "ZZ halves." }, select: { id: true } })).id);
  await db.practiceAssignment.create({ data: { schoolId: ids.school, classId, topicId: topics[0]!, targetLevel: 2, createdById: teacherMembership } });
}, 60_000);

afterAll(async () => {
  __resetCookies();
  __setHeaders({});
  // The school's id is the empty text until the school is made, and each list is empty until a person or a chapter is:
  // every removal here names what it removes, whatever the set-up reached.
  const schools = [ids.school];
  await db.practiceAssignment.deleteMany({ where: { schoolId: { in: schools } } });
  await db.quizTopic.deleteMany({ where: { id: { in: topics } } });
  await db.enrollment.deleteMany({ where: { schoolId: { in: schools } } });
  await db.classTeacher.deleteMany({ where: { schoolId: { in: schools } } });
  await db.class.deleteMany({ where: { schoolId: { in: schools } } });
  await db.auditLog.deleteMany({ where: { OR: [{ schoolId: { in: schools } }, { actorUserId: { in: people } }] } });
  await db.session.deleteMany({ where: { userId: { in: people } } });
  await db.guardianship.deleteMany({ where: { studentSchoolId: { in: schools } } });
  await db.membership.deleteMany({ where: { schoolId: { in: schools } } });
  await db.school.deleteMany({ where: { id: { in: schools } } });
  await db.user.deleteMany({ where: { id: { in: people } } });
  await db.$disconnect();
}, 60_000);

describe("the two cards of assigned sets, told hidden (decision 0012, decision 8)", () => {
  it("told hidden, the pupil's card reads the sentence for hidden practice, and nothing of a plan or a price", async () => {
    await signedIn(ids.pupil, { schoolId: ids.school, role: "STUDENT" });
    const text = await drawn(OnceSetsCard({ hidden: true }));
    expect(reads(text, PUPIL), "the pupil's card told hidden: its sentence, and what its text names").toEqual(["hidden", "none"]);
    expect(text).toContain(PUPIL.hidden);
    expect(text).toContain(CHAPTER);
    expect(text).not.toContain(PUPIL.plan);
    expect(text).not.toContain(PLAN);
    expect(text).not.toContain("₹");
  });

  it("told hidden, the guardian's card reads the sentence for hidden practice with the child's name, and nothing of a plan or a price", async () => {
    await signedIn(ids.guardian, { role: "PARENT" });
    const text = await drawn(ChildOnceSetsCard({ parentUserId: ids.guardian, studentMembershipId: ids.pupilMembership, name: CHILD, locale: "en", hidden: true }));
    expect(reads(text, GUARDIAN), "the guardian's card told hidden: its sentence, and what its text names").toEqual(["hidden", "none"]);
    expect(text).toContain(GUARDIAN.hidden);
    expect(text).toContain(t("practiceOnce.guardianTitle", { name: CHILD }));
    expect(text).toContain(CHAPTER);
    expect(text).not.toContain(GUARDIAN.plan);
    expect(text).not.toContain(PLAN);
    expect(text).not.toContain("₹");
  });

  it("not told hidden, each of the two cards reads its sentence that names the Student plan", async () => {
    await signedIn(ids.pupil, { schoolId: ids.school, role: "STUDENT" });
    const pupil = await drawn(OnceSetsCard());
    await signedIn(ids.guardian, { role: "PARENT" });
    const guardian = await drawn(ChildOnceSetsCard({ parentUserId: ids.guardian, studentMembershipId: ids.pupilMembership, name: CHILD, locale: "en" }));
    expect([reads(pupil, PUPIL)[0], reads(guardian, GUARDIAN)[0]], "not told hidden: the sentence of the pupil's card, and of the guardian's").toEqual(["plan", "plan"]);
    expect(pupil).toContain(PUPIL.plan);
    expect(pupil).not.toContain(PUPIL.hidden);
    expect(pupil).toContain(CHAPTER);
    expect(guardian).toContain(GUARDIAN.plan);
    expect(guardian.replace(GUARDIAN.plan, "")).not.toContain(GUARDIAN.hidden);
    expect(guardian).toContain(CHAPTER);
    // The sentence each card then reads is the one that names the plan.
    expect([PUPIL.plan.includes(PLAN), GUARDIAN.plan.includes(PLAN)]).toEqual([true, true]);
  });
});
