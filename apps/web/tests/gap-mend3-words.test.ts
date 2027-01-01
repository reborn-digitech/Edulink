/**
 * WHAT THE SENTENCES SAY (29 December 2026): one thing has one name on the pages that speak of it, in Hindi and Marathi as in
 * English, and a sentence says what the code does. The cases of the sentences that code chooses stand in the suites of
 * their own pages (gap-rooms, gap-committee, gap-safety).
 */
import { describe, expect, it } from "vitest";
import { en } from "@edulink/i18n/en";
import { hi } from "@edulink/i18n/hi";
import { mr } from "@edulink/i18n/mr";

type Tree = { [key: string]: string | Tree };
const walk = (tree: Tree, at = ""): [string, string][] => Object.entries(tree).flatMap(([k, v]) => (typeof v === "string" ? [[at + k, v] as [string, string]] : walk(v, `${at}${k}.`)));
const words = Object.fromEntries(Object.entries({ en, hi, mr }).map(([l, tree]) => [l, new Map(walk(tree as unknown as Tree))])) as Record<"en" | "hi" | "mr", Map<string, string>>;
const say = (locale: "en" | "hi" | "mr", key: string) => words[locale].get(key) ?? `no ${key}`;
const saying = (locale: "en" | "hi" | "mr", what: RegExp, keys = /./) => [...words[locale]].filter(([k, v]) => keys.test(k) && what.test(v)).map(([k]) => k);

describe("one name for one thing", () => {
  it("names a core course by the word of its own label", () => {
    for (const l of ["hi", "mr"] as const) for (const key of ["academics.refuseTrackCore", "academics.trackCoursesBody"]) expect([l, key, say(l, key).includes(say(l, "academics.kindCORE"))]).toEqual([l, key, true]);
  });

  it("calls a programme, a course and a topic by three words in Marathi", () => {
    expect(saying("mr", /कार्यक्रम/, /^sideBySide\./)).toEqual([]);
    expect(saying("mr", /अभ्यासक्रम/, /^appraisalRound\.(colCourse|allCourses|feedbackFew)$/)).toEqual([]);
    expect(saying("mr", /विषय/, /^academics\.(fieldTopic|colTopic|saveTopic|topicSaved|topicKept|topicKeptEmpty)$/)).toEqual([]);
    // A programme, and not a course, has a last semester.
    expect(saying("hi", /पाठ्यक्रम/, /^academics\.refuseSemester(One)?$/)).toEqual([]);
  });

  it("keeps Marathi's own name of the transcript, the credit bank, the self-study, the NBA's award and a boarder", () => {
    expect(saying("mr", /ट्रान्सक्रिप्ट|क्रेडिट|स्वयं-अध्ययन|एनबीए मूल्यां|मूल्यांकन मंडळ/)).toEqual([]);
    expect(saying("mr", /(^|\s)निवासी/, /^hostel\.doctor/)).toEqual([]);
    expect(saying("mr", /खाजगी/, /^duties\.antiRagging\./)).toEqual([]);
  });

  it("calls the reading room what its page is called", () => {
    const keys = ["readingRoom.yearIntro", "library.measureSeats", "library.ltReaders", "audit.libraryReadingRoomExport"];
    for (const [l, name] of [["hi", say("hi", "readingRoom.title")], ["mr", say("mr", "readingRoom.title")]] as const) for (const key of keys) expect([l, key, say(l, key).includes(name)]).toEqual([l, key, true]);
    expect(saying("hi", /नियुक्त/, /^sideBySide\./)).toEqual([]);
  });
});

describe("a sentence says what the code does", () => {
  it("promises the head of department's reading to nobody whose sheet goes straight to the principal", () => {
    for (const key of ["partsHidden", "fieldWordsHint", "resultOwn"]) for (const [l, head] of [["en", /head of department/i], ["hi", /विभागाध्यक्ष/], ["mr", /विभागप्रमुख/]] as const) expect([key, l, head.test(say(l, `appraisalRound.${key}`))]).toEqual([key, l, false]);
    expect(say("en", "appraisalRound.mineIntro")).toContain("where the sheet goes to one");
    // The principal finishes a librarian's sheet with the same words as a teacher's.
    expect(say("en", "appraisalRound.decideBody")).not.toMatch(/head of department/);
  });

  it("does not say who decided a complaint where the office or the principal may have", () => {
    const keys = /^(iqac\.(refuseWithdrawDecided|refuseAddDecided|refuseTakeBackDecided|notifyGrievanceResolved|grievanceStep\.DECISION)|deskParity\.grievanceResponse)$/;
    for (const [l, committee] of [["en", /committee/i], ["hi", /समिति/], ["mr", /समिती/]] as const) expect([l, saying(l, committee, keys)]).toEqual([l, []]);
  });

  it("tells whoever is refused on a complaint at the Ombudsperson who enters what follows, as the committee's members read it too", () => {
    for (const [l, who] of [["en", "the office or the principal"], ["hi", "कार्यालय या प्राचार्य"], ["mr", "कार्यालय किंवा प्राचार्य"]] as const) expect(say(l, "iqac.refuseWithOmbudsperson")).toContain(who);
  });

  it("names the three days a survey's reminder needs, all that the approvals job tells, and the third notice of a late charge", () => {
    for (const key of ["surveyDesk.tellIntro", "root.jobDescSurveysTell"]) for (const [l, three] of [["en", /three days or more/], ["hi", /तीन दिन/], ["mr", /तीन किंवा अधिक दिवस/]] as const) expect([key, l, three.test(say(l, key))]).toEqual([key, l, true]);
    for (const [l, report] of [["en", "Development Committee's report"], ["hi", "विकास समिति की रिपोर्ट"], ["mr", "विकास समितीचा अहवाल"]] as const) expect(say(l, "root.jobDescApprovalsRemind")).toContain(report);
    for (const [l, late] of [["en", "late charge"], ["hi", "विलंब शुल्क"], ["mr", "विलंब शुल्का"]] as const) expect(say(l, "operatorCollege.calendarIntro")).toContain(late);
  });

  it("ends the hint of the review's last day", () => {
    expect(say("en", "collegeOffice.proposalReviewHint")).toMatch(/last day\.$/);
  });

  it("names the page where the office gives a course its head", () => {
    for (const l of ["en", "hi", "mr"] as const) for (const key of ["examCell.refuseDegreeHeads", "certificates.refuseHeads"]) for (const part of ["academics.title", "academics.headsTitle"]) expect([l, key, say(l, key).includes(say(l, part))]).toEqual([l, key, true]);
  });
});
