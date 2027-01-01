import type { LibraryAnyCategory, LibraryCopySource, LibraryRegisterRow, LibraryTitleRow } from "@edulink/contracts";
import type { Translate, TranslationKey } from "@/lib/i18n/dictionary";

/** The library's coded words that the pages, the sheet and the PDF all print. */
export const SOURCE_KEY: Record<LibraryCopySource, TranslationKey> = { PURCHASE: "library.sourcePURCHASE", GIFT: "library.sourceGIFT", GRANT: "library.sourceGRANT", BOOK_BANK: "library.sourceBOOK_BANK", OTHER: "library.sourceOTHER" };
export const COPY_STATUS_KEY: Record<LibraryRegisterRow["status"], TranslationKey> = { AVAILABLE: "library.copyAVAILABLE", ISSUED: "library.copyISSUED", LOST: "library.copyLOST", WITHDRAWN: "library.copyWITHDRAWN", REPAIR: "library.copyREPAIR" };
export const CATEGORY_KEY: Record<LibraryAnyCategory, TranslationKey> = { GENERAL: "library.catGENERAL", FICTION: "library.catFICTION", NON_FICTION: "library.catNON_FICTION", REFERENCE: "library.catREFERENCE", TEXTBOOK: "library.catTEXTBOOK", PERIODICAL: "library.catPERIODICAL", CHILDREN: "library.catCHILDREN", THESIS: "library.catTHESIS", BOUND_VOLUME: "library.catBOUND_VOLUME", LAW_REPORT: "library.catLAW_REPORT" };
/** A book's kind: a college's own stands beside the older list (libraryTitleRowSchema `kind`). */
export const kindOf = (title: Pick<LibraryTitleRow, "category" | "kind">): LibraryAnyCategory => title.kind ?? title.category;
/** Where a copy is; one a stock check did not find is missing, not on the shelf. */
export const copyStateWords = (t: Translate, c: Pick<LibraryRegisterRow, "status" | "missingSince">): string => t(c.missingSince && (c.status === "AVAILABLE" || c.status === "REPAIR") ? "library.copyMissing" : COPY_STATUS_KEY[c.status]);
