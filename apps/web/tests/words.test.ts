/**
 * Numbers and dates in words, the way an Indian certificate writes a date of
 * birth twice: the figures and the words, in the document's own language.
 */
import { describe, expect, it } from "vitest";
import { dateInFigures, dateInWords, numberToWords } from "@/lib/words";

describe("numbers in words", () => {
  it("English", () => {
    expect(numberToWords(0)).toBe("zero");
    expect(numberToWords(16)).toBe("sixteen");
    expect(numberToWords(42)).toBe("forty-two");
    expect(numberToWords(100)).toBe("one hundred");
    expect(numberToWords(2016)).toBe("two thousand and sixteen");
    expect(numberToWords(2024)).toBe("two thousand and twenty-four");
    expect(numberToWords(1999)).toBe("one thousand nine hundred and ninety-nine");
    expect(numberToWords(12_345)).toBe("twelve thousand three hundred and forty-five");
  });

  it("Hindi", () => {
    expect(numberToWords(1, "hi")).toBe("एक");
    expect(numberToWords(19, "hi")).toBe("उन्नीस");
    expect(numberToWords(45, "hi")).toBe("पैंतालीस");
    expect(numberToWords(99, "hi")).toBe("निन्यानवे");
    expect(numberToWords(2016, "hi")).toBe("दो हज़ार सोलह");
    expect(numberToWords(1998, "hi")).toBe("एक हज़ार नौ सौ अट्ठानवे");
  });

  it("Marathi", () => {
    expect(numberToWords(1, "mr")).toBe("एक");
    expect(numberToWords(16, "mr")).toBe("सोळा");
    expect(numberToWords(21, "mr")).toBe("एकवीस");
    expect(numberToWords(99, "mr")).toBe("नव्व्याण्णव");
    expect(numberToWords(2016, "mr")).toBe("दोन हजार सोळा");
    expect(numberToWords(1998, "mr")).toBe("एक हजार नऊशे अठ्ठ्याण्णव");
  });

  it("writes a lakh and a crore, as a payslip and an invoice pay them", () => {
    expect(numberToWords(100_000)).toBe("one lakh");
    expect(numberToWords(110_320)).toBe("one lakh ten thousand three hundred and twenty");
    expect(numberToWords(2_00_005)).toBe("two lakh and five");
    expect(numberToWords(1_00_00_000)).toBe("one crore");
    expect(numberToWords(99_99_99_999)).toBe("ninety-nine crore ninety-nine lakh ninety-nine thousand nine hundred and ninety-nine");
    expect(numberToWords(110_320, "hi")).toBe("एक लाख दस हज़ार तीन सौ बीस");
    expect(numberToWords(1_25_00_000, "hi")).toBe("एक करोड़ पच्चीस लाख");
    expect(numberToWords(110_320, "mr")).toBe("एक लाख दहा हजार तीनशे वीस");
    expect(numberToWords(1_25_00_000, "mr")).toBe("एक कोटी पंचवीस लाख");
  });

  it("refuses what it cannot say", () => {
    expect(numberToWords(1_00_00_00_000)).toBe("1000000000");
    expect(numberToWords(1.5)).toBe("1.5");
    expect(numberToWords(-3)).toBe("-3");
  });
});

describe("dates in words", () => {
  it("writes the day, month and year in the document's language", () => {
    expect(dateInWords("2016-03-10", "en")).toBe("Tenth March Two Thousand and Sixteen");
    expect(dateInWords("2011-08-22", "en")).toBe("Twenty-Second August Two Thousand and Eleven");
    expect(dateInWords("2016-03-10", "hi")).toBe("दस मार्च दो हज़ार सोलह");
    expect(dateInWords("2016-03-10", "mr")).toBe("दहा मार्च दोन हजार सोळा");
    expect(dateInFigures("2016-03-10")).toBe("10/03/2016");
    expect(dateInWords("not a date", "en")).toBe("not a date");
  });
});
