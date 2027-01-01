/**
 * What a phone keeps of a fetched language: the shape of the copy, and how it is read back. By itself, as lib/i18n-words.ts
 * and the file that keeps the copy (lib/i18n-words-platform) both need it, and files that import each other cannot be bundled
 * with plain exports (scripts/contracts-exports.cjs): the second to run would find nothing where the first is to be.
 */
import type { Locale } from "@edulink/i18n";

/** A language's sentences, nested as the dictionary is: only the keys the phone's English has. */
export type Words = Record<string, unknown>;
export type KeptWords = { hash: string | null; words: Words };

export type WordsCache = {
  read(locale: Locale): Promise<KeptWords | null>;
  write(locale: Locale, kept: KeptWords): Promise<void>;
};

/** A kept copy as written by write(); anything else is no copy. */
export function parseKept(text: string): KeptWords | null {
  try {
    const value = JSON.parse(text) as Partial<KeptWords>;
    if (!value || typeof value !== "object" || !value.words || typeof value.words !== "object") return null;
    return { hash: typeof value.hash === "string" ? value.hash : null, words: value.words as Words };
  } catch {
    return null;
  }
}
