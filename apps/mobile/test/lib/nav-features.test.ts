import { meSchema, PLATFORM_FEATURES } from "@edulink/contracts";
import { FEATURES_BEFORE_SWITCHES, featuresOf, menuFor, TABS, tabFeaturesOf, tabShown } from "@/lib/nav";

/**
 * The platform's feature switches on the phone (15 Oct 2026): a tab or a More entry carrying `feature` is drawn only
 * while /api/v1/me's `features` names it (any of a list), and an answer from a server older than the switches (no
 * `features`) reads as everything as before, the teachers' question gig still off.
 */
const screens = (role: Parameters<typeof menuFor>[0], features: readonly string[]) =>
  menuFor(role, ["ALUMNI", "ASSISTANT"], [], [], features).flatMap((g) => g.items.map((i) => i.screen ?? i.web));

describe("the phone's menus follow the platform's features", () => {
  it("drops every feature's entry while all are off, and keeps the rest", () => {
    const teacher = screens("TEACHER", []);
    for (const screen of ["/(app)/practice", "/(app)/experts", "/(app)/vacancies", "/(app)/mentoring", "/(app)/sessions", "/(app)/contributions", "/(app)/assistant"]) expect(teacher).not.toContain(screen);
    expect(teacher).toContain("/(app)/timetable");
    expect(screens("PARENT", [])).not.toContain("/(app)/sessions");
    expect(screens("STUDENT", [])).not.toContain("/(app)/mentoring");
    expect(screens("ADMIN", [])).not.toContain("/(app)/vacancies");
  });

  it("shows each entry with its feature on, a shared one with either", () => {
    const all = screens("TEACHER", PLATFORM_FEATURES);
    for (const screen of ["/(app)/practice", "/(app)/experts", "/(app)/vacancies", "/(app)/mentoring", "/(app)/sessions", "/(app)/contributions"]) expect(all).toContain(screen);
    // Vidura has no menu entry since pass 1 (17 Oct 2026): the round button above the tab bar (screens/shared/vidura.tsx).
    expect(all).not.toContain("/(app)/assistant");
    // The family's sessions stay while expert OR teacher sessions are on.
    expect(screens("PARENT", ["TEACHER_SESSIONS"])).toContain("/(app)/sessions");
    expect(screens("PARENT", ["EXPERT_SESSIONS"])).toContain("/(app)/sessions");
    // A teacher's guidance is teacher sessions alone.
    expect(screens("TEACHER", ["EXPERT_SESSIONS"])).not.toContain("/(app)/sessions");
  });

  it("hides a feature's tab: a pupil's practice, an expert's availability, mentoring and sessions", () => {
    const shown = (role: keyof typeof TABS, features: readonly string[]) => TABS[role].filter((tab) => tabShown(tab, [], [], features)).map((tab) => tab.name);
    expect(shown("STUDENT", [])).not.toContain("practice");
    expect(shown("STUDENT", ["QUESTION_BANK"])).toContain("practice");
    expect(shown("EXPERT", [])).toEqual(["index"]);
    expect(shown("EXPERT", ["EXPERT_SESSIONS"])).toEqual(["index", "availability", "mentoring", "sessions"]);
  });

  it("reads an older server's /me as everything as before, the gig still off; an older phone ignores the field", () => {
    const old = meSchema.parse({ user: { id: "u", name: "A", preferredName: null, email: null, avatarKey: null, isMinor: false, locale: "en" }, active: { schoolId: null, role: null, membershipId: null }, contexts: [] });
    expect(old.features).toBeUndefined();
    expect(featuresOf(old)).toEqual(FEATURES_BEFORE_SWITCHES);
    expect(FEATURES_BEFORE_SWITCHES).not.toContain("QUESTION_GIG");
    expect(screens("TEACHER", featuresOf(old))).not.toContain("/(app)/contributions");
    expect(screens("TEACHER", featuresOf(old))).toContain("/(app)/practice");
    // The defaults of menuFor and tabShown are the same reading, so a caller that passes nothing keeps its menus.
    expect(menuFor("TEACHER")).toEqual(menuFor("TEACHER", undefined, [], [], FEATURES_BEFORE_SWITCHES));
    const now = meSchema.parse({ ...old, features: ["JOB_BOARD"] });
    expect(featuresOf(now)).toEqual(["JOB_BOARD"]);
  });

  it("drops what /me names hidden at the person's school (decision 0012): a pupil's practice tab and a teacher's practice, vacancies and gig entries go as a switched-off feature's do, and nothing else; an answer with no hidden field hides nothing", () => {
    const user = { id: "u", name: "A", preferredName: null, email: null, avatarKey: null, isMinor: false, locale: "en" };
    const pupil = meSchema.parse({ user, active: { schoolId: "s1", role: "STUDENT", membershipId: "m1" }, contexts: [], features: [...PLATFORM_FEATURES] });
    const pupilHidden = ["QUESTION_BANK", "ASSISTANT", "COMPETITIONS"] as const;
    const hiddenPupil = meSchema.parse({ ...pupil, hidden: { features: pupilHidden, onceSets: false } });
    expect(featuresOf(hiddenPupil)).toEqual(PLATFORM_FEATURES.filter((code) => !(pupilHidden as readonly string[]).includes(code)));
    expect(featuresOf(pupil)).toEqual(PLATFORM_FEATURES);
    const tabs = (me: typeof pupil) => TABS.STUDENT.filter((tab) => tabShown(tab, [], [], featuresOf(me))).map((tab) => tab.name);
    expect(tabs(hiddenPupil)).not.toContain("practice");
    expect(tabs(pupil)).toContain("practice");
    const teacher = meSchema.parse({ ...pupil, active: { schoolId: "s1", role: "TEACHER", membershipId: "m2" } });
    const hiddenTeacher = meSchema.parse({ ...teacher, hidden: { features: ["QUESTION_BANK", "JOB_BOARD", "QUESTION_GIG"], onceSets: false } });
    for (const screen of ["/(app)/practice", "/(app)/vacancies", "/(app)/contributions"]) {
      expect(screens("TEACHER", featuresOf(hiddenTeacher))).not.toContain(screen);
      expect(screens("TEACHER", featuresOf(teacher))).toContain(screen);
    }
    expect(screens("TEACHER", featuresOf(hiddenTeacher))).toContain("/(app)/experts");
    // An empty list hides nothing.
    expect(featuresOf(meSchema.parse({ ...pupil, hidden: { features: [], onceSets: false } }))).toEqual(PLATFORM_FEATURES);
  });

  it("keeps a hidden pupil's Practice tab while a teacher has assigned them a set (decision 0012, decision 8), and only the tab", () => {
    const user = { id: "u", name: "A", preferredName: null, email: null, avatarKey: null, isMinor: false, locale: "en" };
    const pupil = meSchema.parse({ user, active: { schoolId: "s1", role: "STUDENT", membershipId: "m1" }, contexts: [], features: [...PLATFORM_FEATURES] });
    const withSets = meSchema.parse({ ...pupil, hidden: { features: ["QUESTION_BANK", "ASSISTANT"], onceSets: true } });
    const withoutSets = meSchema.parse({ ...pupil, hidden: { features: ["QUESTION_BANK", "ASSISTANT"], onceSets: false } });
    const tabs = (me: typeof pupil) => TABS.STUDENT.filter((tab) => tabShown(tab, [], [], tabFeaturesOf(me))).map((tab) => tab.name);
    expect(tabs(withSets)).toContain("practice");
    expect(tabs(withoutSets)).not.toContain("practice");
    // The features the screens ask stay without practice: the sets open by their own doors.
    expect(featuresOf(withSets)).not.toContain("QUESTION_BANK");
    expect(tabFeaturesOf(withSets)).not.toContain("ASSISTANT");
  });

  it("keeps a pupil's Mentoring in More while /me says a mentorship their school paired for them lasts, where signing up with an expert is hidden, and nothing else with it; an older server's /me keeps nothing", () => {
    const user = { id: "u", name: "A", preferredName: null, email: null, avatarKey: null, isMinor: false, locale: "en" };
    const pupil = meSchema.parse({ user, active: { schoolId: "s1", role: "STUDENT", membershipId: "m1" }, contexts: [], features: PLATFORM_FEATURES.filter((code) => code !== "TEACHER_SESSIONS") });
    const keptOf = (jest.requireActual("@/lib/nav") as Partial<typeof import("@/lib/nav")>).menuScreensKeptOf;
    const more = (me: typeof pupil) => menuFor("STUDENT", [], [], [], featuresOf(me), false, keptOf?.(me) ?? []).flatMap((g) => g.items.map((item) => item.screen));
    const word = (me: typeof pupil) => (more(me).includes("/(app)/mentoring") ? "kept" : "gone");
    const held = meSchema.parse({ ...pupil, hidden: { features: ["EXPERT_SESSIONS"], onceSets: false, mentorships: true } });
    const none = meSchema.parse({ ...pupil, hidden: { features: ["EXPERT_SESSIONS"], onceSets: false, mentorships: false } });
    expect(`Mentoring in More, held then not: ${word(held)} ${word(none)}`).toBe("Mentoring in More, held then not: kept gone");
    // Nothing else of the feature comes back with it.
    expect(more(held)).not.toContain("/(app)/sessions");
    // An older server's /me says nothing of a mentorship, and nothing is kept.
    expect(word(meSchema.parse({ ...pupil, hidden: { features: ["EXPERT_SESSIONS"], onceSets: false } }))).toBe("gone");
  });
});
