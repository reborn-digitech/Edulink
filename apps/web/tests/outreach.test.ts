import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import { AccessError } from "@/lib/tenancy";
import {
  updateSchoolProfile,
  setProfilePublished,
  listDirectory,
  directoryPlaces,
  readSchoolProfile,
} from "@/lib/school-profile";
import { createPosting, closePosting, listBoard, readPosting } from "@/lib/vacancies";
import {
  openEnquiry,
  readEnquiry,
  replyToEnquiry,
  closeEnquiry,
  listEnquiries,
  anyEnquiries,
  findMyOpenEnquiry,
} from "@/lib/enquiries";
import type { ActiveContext } from "@/lib/session";

/**
 * Cross-school outreach — the directory, the job board, the enquiries.
 *
 * What must hold, in one sentence each: a school is in the directory only by
 * its own act and only with a person named to answer; a vacancy is everyone's
 * to read and only the poster's school's to manage; an enquiry belongs to its
 * opener and to the named contact's desk and to NOBODY else — not the staff
 * room, not another school — and every announcement lands in the recipient's
 * own language.
 */

const db = new PrismaClient();

function ctx(over: {
  userId: string;
  membershipId?: string | null;
  schoolId?: string | null;
  role?: ActiveContext["role"];
  name?: string;
}): ActiveContext {
  return {
    sessionId: "test",
    membershipId: over.membershipId ?? null,
    schoolId: over.schoolId ?? null,
    role: over.role ?? null,
    user: {
      id: over.userId, name: over.name ?? "ZZ Outreach Person", preferredName: null,
      email: null, avatarKey: null, isMinor: false, isSuperuser: false, isAppAdmin: false,
      prefs: { theme: "system", contrast: "normal", font: "default", motion: "full", locale: "en", channels: { push: false, email: false }, quietHours: null },
    },
  };
}

const TAG = "ZZ Outreach";
/** One stamp per run: the name of every school the suite makes, and every address, slug and code it gives, carry it. */
const STAMP = Date.now();
const RUN = STAMP.toString(36);
/** The first school's name: two expectations read it, and the directory's search word is its start in lower case. */
const A_NAME = `${TAG} ${RUN} A`;
/** Every school and person the suite makes, for its clean-up. */
const madeSchools: string[] = [];
const madePeople: string[] = [];

let aId: string;
let bId: string;
let aAdmin: ActiveContext;
let bAdmin: ActiveContext;
/** The named contact at the first school — a TEACHER, reading in Marathi. */
let contact: ActiveContext;
let contactMembershipId: string;
/** A teacher of the first school who is nobody's contact. */
let bystander: ActiveContext;
/** A teacher at the second school, who enquires about the first school's vacancy. */
let bTeacher: ActiveContext;
/** A parent with no school at all, reading in Hindi. */
let parent: ActiveContext;

async function school(tag: string, timezone: string, place: { country?: string } = {}) {
  const id = (
    await db.school.create({
      data: {
        name: `${TAG} ${RUN} ${tag}`,
        slug: `zz-outreach-${tag.toLowerCase()}-${RUN}`,
        code: `ZZOR${tag}${String(STAMP).slice(-6)}`,
        contactEmail: `zz-outreach-${tag.toLowerCase()}-${STAMP}@test.invalid`,
        timezone,
        isTestFixture: true,
        verifiedAt: new Date(),
        ...place,
      },
      select: { id: true },
    })
  ).id;
  madeSchools.push(id);
  return id;
}

async function mkUser(name: string, locale: string) {
  const user = await db.user.create({
    data: {
      name,
      email: `zz-outreach-${name.slice(TAG.length + 1).toLowerCase().replace(/ /g, "-")}-${STAMP}@test.invalid`,
      prefs: JSON.stringify({ locale, channels: { push: false, email: false } }),
      isTestFixture: true,
    },
  });
  madePeople.push(user.id);
  return user;
}

beforeAll(async () => {
  // Two schools of the suite's own, both test fixtures: the directory lists a fixture school to somebody whose own
  // school is one. The first has a country, so that the directory can be narrowed by it.
  aId = await school("A", "Europe/London", { country: "United Kingdom" });
  bId = await school("B", "America/New_York");

  // The first school's head holds a TEACHER and an ADMIN place there; the cases act as its admin.
  const headUser = await mkUser(`${TAG} Head`, "en");
  // Its TEACHER place joined first, so that only the picker's order by role keeps the ADMIN one.
  await db.membership.create({ data: { userId: headUser.id, schoolId: aId, role: "TEACHER", status: "ACTIVE", joinedAt: new Date(STAMP - 60_000) } });
  const headAdmin = await db.membership.create({ data: { userId: headUser.id, schoolId: aId, role: "ADMIN", status: "ACTIVE" } });
  aAdmin = ctx({ userId: headUser.id, membershipId: headAdmin.id, schoolId: aId, role: "ADMIN" });

  const bAdminUser = await mkUser(`${TAG} B Admin`, "en");
  const bAdminMembership = await db.membership.create({ data: { userId: bAdminUser.id, schoolId: bId, role: "ADMIN", status: "ACTIVE" } });
  bAdmin = ctx({ userId: bAdminUser.id, membershipId: bAdminMembership.id, schoolId: bId, role: "ADMIN" });

  const contactUser = await mkUser(`${TAG} Contact`, "mr");
  const contactMembership = await db.membership.create({
    data: { userId: contactUser.id, schoolId: aId, role: "TEACHER", status: "ACTIVE" },
  });
  contactMembershipId = contactMembership.id;
  contact = ctx({ userId: contactUser.id, membershipId: contactMembership.id, schoolId: aId, role: "TEACHER" });

  const bystanderUser = await mkUser(`${TAG} Bystander`, "en");
  const bystanderMembership = await db.membership.create({
    data: { userId: bystanderUser.id, schoolId: aId, role: "TEACHER", status: "ACTIVE" },
  });
  bystander = ctx({ userId: bystanderUser.id, membershipId: bystanderMembership.id, schoolId: aId, role: "TEACHER" });

  // A pupil in a class of the first school, so that its profile's numbers have a pupil and a class to count.
  const pupilUser = await mkUser(`${TAG} Pupil`, "en");
  const pupilMembership = await db.membership.create({ data: { userId: pupilUser.id, schoolId: aId, role: "STUDENT", status: "ACTIVE" } });
  const klass = await db.class.create({ data: { schoolId: aId, name: `${TAG} Class`, joinCode: `ZZORC${String(STAMP).slice(-6)}` } });
  await db.enrollment.create({ data: { classId: klass.id, schoolId: aId, studentMembershipId: pupilMembership.id } });

  const bTeacherUser = await mkUser(`${TAG} B Teacher`, "en");
  const bTeacherMembership = await db.membership.create({
    data: { userId: bTeacherUser.id, schoolId: bId, role: "TEACHER", status: "ACTIVE" },
  });
  bTeacher = ctx({ userId: bTeacherUser.id, membershipId: bTeacherMembership.id, schoolId: bId, role: "TEACHER" });

  const parentUser = await mkUser(`${TAG} Parent`, "hi");
  parent = ctx({ userId: parentUser.id, role: "PARENT" });

  // An admission enquiry at the first school, on no vacancy, from a person of the suite's own, so that a vacancy's
  // count of its enquiries meets an enquiry that is not that vacancy's.
  const askerUser = await mkUser(`${TAG} Asker`, "en");
  await db.enquiry.create({ data: { schoolId: aId, kind: "ADMISSION", fromUserId: askerUser.id, schoolName: A_NAME, subject: "" } });
});

afterAll(async () => {
  // The suite's own alone, by its lists: its schools' log and the rows with no school written by its people, their
  // notices, their enquiry buckets by their names, the enquiries and vacancies at its schools, then the enrolments,
  // classes and places there, the schools and the people.
  await db.auditLog.deleteMany({ where: { OR: [{ schoolId: { in: madeSchools } }, { schoolId: null, actorUserId: { in: madePeople } }] } });
  await db.notification.deleteMany({ where: { userId: { in: madePeople } } });
  await db.rateLimit.deleteMany({ where: { bucket: { in: madePeople.flatMap((id) => [`enquiry-msg:${id}`, `enquiry-open:${id}`]) } } });
  await db.enquiry.deleteMany({ where: { schoolId: { in: madeSchools } } });
  await db.jobPosting.deleteMany({ where: { schoolId: { in: madeSchools } } });
  await db.enrollment.deleteMany({ where: { schoolId: { in: madeSchools } } });
  await db.class.deleteMany({ where: { schoolId: { in: madeSchools } } });
  await db.membership.deleteMany({ where: { schoolId: { in: madeSchools } } });
  await db.school.deleteMany({ where: { id: { in: madeSchools } } });
  await db.user.deleteMany({ where: { id: { in: madePeople } } });
  await db.$disconnect();
});

describe("⚠ the directory opens by the school's own act", () => {
  it("refuses to publish with nobody behind the profile", async () => {
    const result = await setProfilePublished(aAdmin, true);
    expect(result).toMatchObject({ ok: false, errorKey: "explore.publishNeedsAContact" });
  });

  it("refuses a contact who is not active staff of this school", async () => {
    const result = await updateSchoolProfile(aAdmin, {
      about: "x",
      admissionsContactMembershipId: bTeacher.membershipId!,
    });
    expect(result).toMatchObject({ ok: false, errorKey: "explore.contactMustBeActiveStaff" });
  });

  it("publishes once a contact is named, and the directory shows it to another school", async () => {
    const saved = await updateSchoolProfile(aAdmin, {
      about: "A small school by the river.",
      admissionsContactMembershipId: contactMembershipId,
    });
    expect(saved.ok).toBe(true);
    const published = await setProfilePublished(aAdmin, true);
    expect(published.ok).toBe(true);

    const seenFromB = await listDirectory(bAdmin);
    const listed = seenFromB.find((s) => s.schoolId === aId);
    expect(listed).toBeDefined();
    expect(listed!.ours).toBe(false);
    expect(listed!.about).toContain("river");
  });

  it("refuses to clear the contact while the profile is up", async () => {
    const result = await updateSchoolProfile(aAdmin, {
      about: "x",
      admissionsContactMembershipId: null,
    });
    expect(result).toMatchObject({ ok: false, errorKey: "explore.publishedNeedsAContact" });
    // And the words on record were not half-applied.
    const school = await db.school.findUniqueOrThrow({ where: { id: aId } });
    expect(school.admissionsContactMembershipId).toBe(contactMembershipId);
  });

  it("narrows by place and words, and offers only places that exist", async () => {
    const byName = await listDirectory(bAdmin, { q: `zz outreach ${RUN}` });
    expect(byName.some((s) => s.schoolId === aId)).toBe(true);
    const byNonsense = await listDirectory(bAdmin, { q: "zzz-no-such-school" });
    expect(byNonsense).toHaveLength(0);

    const own = await db.school.findUniqueOrThrow({
      where: { id: aId },
      select: { country: true },
    });
    if (own.country) {
      const byCountry = await listDirectory(bAdmin, { country: own.country });
      expect(byCountry.some((s) => s.schoolId === aId)).toBe(true);
      const elsewhere = await listDirectory(bAdmin, { country: "ZZ Nowhere" });
      expect(elsewhere.some((s) => s.schoolId === aId)).toBe(false);
      const places = await directoryPlaces();
      expect(places.countries).toContain(own.country);
    }
  });

  it("the profile carries the prospectus numbers — counts, a year, a verified flag", async () => {
    const profile = await readSchoolProfile(bAdmin, aId);
    expect(profile).not.toBeNull();
    // The first school has a pupil, teachers and a class of the suite's making;
    // the SHAPE and the floor belong to this test.
    expect(profile!.metrics.pupils).toBeGreaterThan(0);
    expect(profile!.metrics.teachers).toBeGreaterThan(0);
    expect(profile!.metrics.classes).toBeGreaterThan(0);
    expect(profile!.sinceYear).toBeGreaterThanOrEqual(2020);
    expect(Array.isArray(profile!.achievements)).toBe(true);
    expect(Array.isArray(profile!.highlights)).toBe(true);
  });

  it("offers each person once in the contact picker, however many posts they hold", async () => {
    // The first school's head holds an ADMIN and a TEACHER membership there; the
    // picker must offer the person, not the posts.
    const { listContactCandidates } = await import("@/lib/school-profile");
    const candidates = await listContactCandidates(aAdmin);
    const heads = candidates.filter((c) => c.name === `${TAG} Head`);
    expect(heads).toHaveLength(1);
    expect(heads[0]!.role).toBe("ADMIN");
  });

  it("only an admin edits any of it", async () => {
    await expect(setProfilePublished(contact, false)).rejects.toThrow(AccessError);
    await expect(
      updateSchoolProfile(bAdmin, { about: "", admissionsContactMembershipId: null }).then(
        () => db.school.findUniqueOrThrow({ where: { id: aId } }),
      ),
    ).resolves.toMatchObject({ profilePublishedAt: expect.any(Date) });
  });
});

describe("⚠ a vacancy is posted by the office and read by every school", () => {
  let postingId: string;

  it("a teacher cannot post one", async () => {
    await expect(
      createPosting(bystander, {
        title: `${TAG} refused`, body: "x", subjects: [], employmentType: "FULL_TIME",
        hiringContactMembershipId: contactMembershipId,
      }),
    ).rejects.toThrow(AccessError);
  });

  it("the admin posts one and the named contact is told, in their own language", async () => {
    const result = await createPosting(aAdmin, {
      title: `${TAG} Mathematics teacher`,
      body: "Grades 6–8, starting next term.",
      subjects: ["Mathematics", " Mathematics ", ""],
      employmentType: "PART_TIME",
      hiringContactMembershipId: contactMembershipId,
    });
    expect(result.ok).toBe(true);
    postingId = (result as { postingId: string }).postingId;

    // Subjects deduped and trimmed.
    const row = await db.jobPosting.findUniqueOrThrow({ where: { id: postingId } });
    expect(JSON.parse(row.subjects)).toEqual(["Mathematics"]);

    // The contact reads Marathi, so the announcement is Marathi.
    const note = await db.notification.findFirstOrThrow({
      where: { userId: contact.user.id, kind: "ENQUIRY", url: `/vacancies/${postingId}` },
    });
    expect(note.title).toBe("एका नव्या जागेसाठी तुम्ही भरती संपर्क आहात");
  });

  it("another school's teacher sees it on the board, marked not-ours, with the school's name", async () => {
    const board = await listBoard(bTeacher);
    const posting = board.find((p) => p.id === postingId);
    expect(posting).toBeDefined();
    expect(posting!.ours).toBe(false);
    expect(posting!.schoolName).toBe(A_NAME);
    expect(posting!.employmentType).toBe("PART_TIME");

    const detail = await readPosting(bTeacher, postingId);
    expect(detail!.canEnquire).toBe(true);
    // The contact's NAME does not cross the boundary.
    expect(detail!.contactName).toBeNull();
    expect(detail!.enquiryCount).toBeNull();
  });

  it("the posting school's own staff see the contact and the count instead of the door", async () => {
    const detail = await readPosting(aAdmin, postingId);
    expect(detail!.ours).toBe(true);
    expect(detail!.canEnquire).toBe(false);
    expect(detail!.contactName).toBe(`${TAG} Contact`);
    expect(detail!.enquiryCount).toBe(0);
  });

  it("another school cannot close it; its own school can, and it leaves the board", async () => {
    const refused = await closePosting(bAdmin, postingId);
    expect(refused).toMatchObject({ ok: false, errorKey: "vacancies.notOpenHere" });

    // Close a SECOND posting so the main one stays open for the enquiry tests.
    const second = await createPosting(aAdmin, {
      title: `${TAG} ${RUN} closes`, body: "x", subjects: [], employmentType: "FULL_TIME",
      hiringContactMembershipId: contactMembershipId,
    });
    const closed = await closePosting(aAdmin, (second as { postingId: string }).postingId);
    expect(closed.ok).toBe(true);
    const board = await listBoard(bTeacher);
    expect(board.some((p) => p.title === `${TAG} ${RUN} closes`)).toBe(false);
  });
});

describe("⚠ an enquiry belongs to its opener and the desk it lands on", () => {
  let admissionId: string;
  let jobId: string;
  let postingId: string;

  beforeAll(async () => {
    const posting = await db.jobPosting.findFirstOrThrow({
      where: { schoolId: aId, title: `${TAG} Mathematics teacher` },
    });
    postingId = posting.id;
  });

  it("a parent cannot enquire at a school that is not taking enquiries", async () => {
    const result = await openEnquiry(parent, { schoolId: bId, kind: "ADMISSION", body: "Hello?" });
    expect(result).toMatchObject({ ok: false, errorKey: "enquiries.notTakingEnquiries" });
  });

  it("a teacher cannot open an ADMISSION enquiry, nor a parent a JOB one", async () => {
    await expect(
      openEnquiry(bTeacher, { schoolId: aId, kind: "ADMISSION", body: "x" }),
    ).rejects.toThrow(AccessError);
    await expect(
      openEnquiry(parent, { schoolId: aId, kind: "JOB", jobPostingId: postingId, body: "x" }),
    ).rejects.toThrow(AccessError);
  });

  it("a parent's admission enquiry reaches the named contact in the contact's language", async () => {
    const result = await openEnquiry(parent, {
      schoolId: aId, kind: "ADMISSION", body: "Do you have places in Grade 3?",
    });
    expect(result.ok).toBe(true);
    admissionId = (result as { enquiryId: string }).enquiryId;

    const row = await db.enquiry.findUniqueOrThrow({ where: { id: admissionId } });
    expect(row.schoolName).toBe(A_NAME);
    expect(row.subject).toBe("");

    const note = await db.notification.findFirstOrThrow({
      where: { userId: contact.user.id, kind: "ENQUIRY", url: `/enquiries/${admissionId}` },
    });
    expect(note.title).toBe("प्रवेशाची नवी चौकशी");
  });

  it("asking again while the thread is open appends instead of minting a sibling", async () => {
    const again = await openEnquiry(parent, {
      schoolId: aId, kind: "ADMISSION", body: "Also — when could we visit?",
    });
    expect(again).toMatchObject({ ok: true, enquiryId: admissionId });
    const thread = await readEnquiry(parent, admissionId);
    expect(thread.messages).toHaveLength(2);
    expect(await findMyOpenEnquiry(parent, aId, "ADMISSION", null)).toBe(admissionId);
  });

  it("a teacher's job enquiry rides the open posting and carries its title", async () => {
    const refusedOwn = await openEnquiry(bystander, {
      schoolId: aId, kind: "JOB", jobPostingId: postingId, body: "me!",
    });
    expect(refusedOwn).toMatchObject({ ok: false, errorKey: "enquiries.thisIsYourOwnSchool" });

    const result = await openEnquiry(bTeacher, {
      schoolId: aId, kind: "JOB", jobPostingId: postingId,
      body: "I teach maths at Oakfield and would like to apply.",
    });
    expect(result.ok).toBe(true);
    jobId = (result as { enquiryId: string }).enquiryId;
    const row = await db.enquiry.findUniqueOrThrow({ where: { id: jobId } });
    expect(row.subject).toBe(`${TAG} Mathematics teacher`);
  });

  it("the sides are exactly: the opener, the admins, the named contact — and nobody else", async () => {
    const asOpener = await readEnquiry(parent, admissionId);
    expect(asOpener.side).toBe("opener");
    const asAdmin = await readEnquiry(aAdmin, admissionId);
    expect(asAdmin.side).toBe("school");
    const asContact = await readEnquiry(contact, admissionId);
    expect(asContact.side).toBe("school");
    // A teacher who is nobody's contact is the staff room, not the desk.
    await expect(readEnquiry(bystander, admissionId)).rejects.toThrow(AccessError);
    // Another school's admin is another school.
    await expect(readEnquiry(bAdmin, admissionId)).rejects.toThrow(AccessError);
  });

  it("lists follow the same lines", async () => {
    const forAdmin = await listEnquiries(aAdmin);
    expect(forAdmin.inbox.map((e) => e.id)).toEqual(expect.arrayContaining([admissionId, jobId]));

    const forContact = await listEnquiries(contact);
    expect(forContact.inbox.map((e) => e.id)).toEqual(expect.arrayContaining([admissionId, jobId]));

    const forBystander = await listEnquiries(bystander);
    expect(forBystander.inbox).toHaveLength(0);
    expect(await anyEnquiries(bystander)).toBe(false);

    const forParent = await listEnquiries(parent);
    expect(forParent.sent.map((e) => e.id)).toEqual([admissionId]);
    expect(await anyEnquiries(parent)).toBe(true);
  });

  it("a reply from the desk lands on the opener in the opener's language", async () => {
    const result = await replyToEnquiry(contact, admissionId, "Yes — three places in Grade 3.");
    expect(result.ok).toBe(true);
    const note = await db.notification.findFirstOrThrow({
      where: { userId: parent.user.id, kind: "ENQUIRY", url: `/enquiries/${admissionId}` },
    });
    // The parent reads Hindi, so the news is Hindi.
    expect(note.title).toBe("आपकी पूछताछ पर नया उत्तर");
  });

  it("only the school closes, and a closed thread takes no more words", async () => {
    await expect(closeEnquiry(parent, admissionId)).rejects.toThrow(AccessError);
    const closed = await closeEnquiry(aAdmin, admissionId);
    expect(closed.ok).toBe(true);
    const late = await replyToEnquiry(parent, admissionId, "one more thing");
    expect(late).toMatchObject({ ok: false, errorKey: "enquiries.thisThreadIsClosed" });
    // A new question after closure is a NEW thread, not a resurrection.
    expect(await findMyOpenEnquiry(parent, aId, "ADMISSION", null)).toBeNull();
  });

  it("closing the vacancy closes the door to NEW enquiries while the thread lives on", async () => {
    await closePosting(aAdmin, postingId);
    // The opener with a LIVE thread is absorbed, exactly as if they had used
    // the reply box — closing the vacancy closes the door, not the mouth.
    const absorbed = await openEnquiry(bTeacher, {
      schoolId: aId, kind: "JOB", jobPostingId: postingId, body: "too late?",
    });
    expect(absorbed).toMatchObject({ ok: true, enquiryId: jobId });
    const freshUser = await mkUser(`${TAG} Late Teacher`, "en");
    const freshMembership = await db.membership.create({
      data: { userId: freshUser.id, schoolId: bId, role: "TEACHER", status: "ACTIVE" },
    });
    const fresh = ctx({ userId: freshUser.id, membershipId: freshMembership.id, schoolId: bId, role: "TEACHER" });
    const trulyRefused = await openEnquiry(fresh, {
      schoolId: aId, kind: "JOB", jobPostingId: postingId, body: "too late?",
    });
    expect(trulyRefused).toMatchObject({ ok: false, errorKey: "enquiries.vacancyNoLongerOpen" });
    // The existing thread still answers.
    const stillReadable = await readEnquiry(bTeacher, jobId);
    expect(stillReadable.status).toBe("OPEN");
  });
});
