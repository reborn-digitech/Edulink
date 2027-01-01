/**
 * THE SHAPE OF AN AADHAAR NUMBER, which is never kept here (decision 0002): twelve digits, the first of them 2 to 9, as
 * none is given out that begins with 0 or 1. A council's own id may have twelve digits too and is no such number:
 * AICTE's are "1-" and up to eleven digits. Digits typed in Devanagari count as the ordinary ones.
 */
const ascii = (s: string) => s.normalize("NFKC").replace(/[०-९]/g, (d) => String(d.charCodeAt(0) - 0x0966));
const GAPS = /[\s\-\u2010-\u2015\u200b-\u200d\u2060\ufeff]/g;

/** Whether what stands in a field for a number is one, whatever is typed between its digits. */
export const isIdentityNumber = (s: string) => /^[2-9]\d{11}$/.test(ascii(s).replace(GAPS, ""));

/** Whether a sentence holds one, in one piece or in groups of four. */
export const holdsIdentityNumber = (s: string) => /(?<!\d)[2-9]\d{3}[\s-]?\d{4}[\s-]?\d{4}(?!\d)/.test(ascii(s));
