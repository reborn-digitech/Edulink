/**
 * THE TWO KEYS THAT HOLD BOTH SENTENCES (decision 0012's amendment to point 32, clause (e)). A refusal answers one
 * sentence, so where "Your date of birth is not on your school's record. Ask your school's office to add it." is
 * followed by the sentence that the office can do this once Shalaghar has checked the school, one key holds the two, in
 * a school's form and a college's. Each is its two sentences word for word, one space between them, in English, Hindi
 * and Marathi, so that a refusal reads as the page beside it does.
 */
import { describe, expect, it } from "vitest";
import { en } from "@edulink/i18n/en";
import { hi } from "@edulink/i18n/hi";
import { mr } from "@edulink/i18n/mr";

const common = (dictionary: unknown) => (dictionary as { common: Record<string, string | undefined> }).common;
const LANGUAGES = [
  ["English", en],
  ["Hindi", hi],
  ["Marathi", mr],
] as const;

describe("the sentence that a date of birth is not on record, held in one key with the sentence that follows it", () => {
  for (const [language, dictionary] of LANGUAGES) {
    it(`in ${language}, each of the two keys is the first sentence and the sentence that follows it, word for word, one space between them, for a school and for a college`, () => {
      const words = common(dictionary);
      expect(words.birthdateNotOnRecordAfterCheck).toBe(`${words.birthdateNotOnRecord} ${words.birthdateOfficeAfterCheck}`);
      expect(words.birthdateNotOnRecordAfterCheckCollege).toBe(`${words.birthdateNotOnRecordCollege} ${words.birthdateOfficeAfterCheckCollege}`);
    });
  }

  it("the Hindi ends each of its three sentences with the danda, says स्कूल or महाविद्यालय and शालाघर, and holds no ळ; the Marathi ends each with a full stop and says शाळा or महाविद्यालय and शाळाघर", () => {
    const [hindi, hindiCollege] = [common(hi).birthdateNotOnRecordAfterCheck ?? "", common(hi).birthdateNotOnRecordAfterCheckCollege ?? ""];
    const [marathi, marathiCollege] = [common(mr).birthdateNotOnRecordAfterCheck ?? "", common(mr).birthdateNotOnRecordAfterCheckCollege ?? ""];
    expect([hindi.split("।").length - 1, hindi.endsWith("।"), hindi.includes("स्कूल"), hindi.includes("शालाघर"), /ळ/.test(hindi)], "Hindi, a school's").toEqual([3, true, true, true, false]);
    expect([hindiCollege.split("।").length - 1, hindiCollege.endsWith("।"), hindiCollege.includes("महाविद्यालय"), hindiCollege.includes("स्कूल"), /ळ/.test(hindiCollege)], "Hindi, a college's").toEqual([3, true, true, false, false]);
    expect([marathi.split(".").length - 1, marathi.endsWith("."), marathi.includes("शाळे"), marathi.includes("शाळाघर"), marathi.includes("स्कूल")], "Marathi, a school's").toEqual([3, true, true, true, false]);
    expect([marathiCollege.split(".").length - 1, marathiCollege.endsWith("."), marathiCollege.includes("महाविद्यालय"), marathiCollege.includes("शाळाघर"), marathiCollege.includes("स्कूल")], "Marathi, a college's").toEqual([3, true, true, true, false]);
  });
});
