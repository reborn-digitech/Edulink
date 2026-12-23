import { dictionaryFor, translatorFor, type Locale } from "@edulink/i18n";
import { designationText } from "@/lib/role-label";
import { coverageText, weeksTaughtText } from "@/screens/academics/words";
import { choicesFor } from "@/screens/staff/staff-record";

jest.mock("expo-router", () => ({ useRouter: () => ({}), useLocalSearchParams: () => ({}) }));

/** WOR-9, WOR-14, LIST-12 and LIST-13 (23 December 2026) on the phone, as the web's tests/gap-vwords.test.ts holds them. */
const say = (locale: Locale) => translatorFor(dictionaryFor(locale));
const t = say("en");

describe("the words the phone makes in code", () => {
  it("a plan of no week, of one and of more", () => {
    expect(weeksTaughtText(t, 0, 0)).toBe(t("academics.planNone"));
    expect(weeksTaughtText(t, 1, 1)).toBe(t("academics.weeksTaughtOne", { taught: 1 }));
    expect(weeksTaughtText(t, 2, 12)).toBe(t("academics.weeksTaught", { taught: 2, planned: 12 }));
    expect(coverageText(t, { taught: 0, planned: 0, expected: 0, elapsed: 40 })).toBeNull();
    expect(coverageText(t, { taught: 1, planned: 1, expected: 1, elapsed: 40 })).toBe(t("academics.coverageLineOne", { taught: 1, expected: 1, elapsed: 40 }));
  });

  it("a designation stored as its rank's code is the rank's name; one the office typed is as typed", () => {
    expect(designationText(t, "ASSISTANT_PROFESSOR")).toBe("Assistant professor");
    expect(designationText(say("mr"), "PRINCIPAL")).toBe("प्राचार्य");
    expect(designationText(t, "Lab assistant")).toBe("Lab assistant");
    expect(designationText(t, null)).toBeNull();
  });

  it("a college is not offered a diploma for teaching small children, but one on record stays", () => {
    const codes = (college: boolean, recorded: string | null) => choicesFor("professionalQualification", college, recorded).map((c) => c.value);
    expect(codes(false, null)).toContain("11");
    expect(codes(true, null)).toEqual(expect.arrayContaining(["3", "4"]));
    expect(codes(true, null)).not.toContain("11");
    expect(codes(true, "11")).toContain("11");
  });
});
