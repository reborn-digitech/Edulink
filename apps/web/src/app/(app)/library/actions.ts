"use server";

import { afterResponse } from "@/lib/after-response";
import {
  eResourceSaveSchema,
  eResourceUsersSaveSchema,
  isbnImportBodySchema,
  libraryCopySaveSchema,
  libraryCopyUpdateSchema,
  libraryFineCreateSchema,
  libraryFineWaiveSchema,
  libraryIssueCreateSchema,
  libraryMinimumSaveSchema,
  libraryReturnSchema,
  librarySettingsSaveSchema,
  libraryStockTakeSeenSchema,
  libraryTitleCreateSchema,
  libraryTitleSaveSchema,
  libraryVolumeSaveSchema,
  periodicalSubscriptionSaveSchema,
} from "@edulink/contracts";
import { parseRupees } from "@edulink/i18n";
import { displayDateToIso, formatDateKey, isDateKey } from "@/lib/dates";
import { getLocale, getT } from "@/lib/i18n/server";
import { RuleRefusal } from "@/lib/access-error";
import { addEResourceUsers, removeEResourceUser } from "@/lib/library-eresource-users";
import { saveLibraryMinimum } from "@/lib/library-register";
import { AccessError, requireApiUser } from "@/lib/tenancy";
import { answerForm, type FormDone } from "@/lib/form-action";
import type { FieldMap, FormState } from "@/lib/form-state";
import type { ActiveContext } from "@/lib/session";
import {
  addCopy,
  cancelReservation,
  createTitle,
  importCatalogue,
  issueCopy,
  raiseFine,
  renewLoan,
  reserveTitle,
  returnCopy,
  saveLibrarySettings,
  sendOverdueNotices,
  settleFine,
  stockTakeAction,
  stockTakeSeen,
  updateCopy,
  updateTitle,
  waiveFine,
} from "@/lib/library";
import { addVolume, removeVolume, savePeriodicalSubscription } from "@/lib/library-periodicals";
import { importIsbnList, isbnImportSentence, saveEResource } from "@/lib/college-campus";

/**
 * The library's forms (module LIBRARY, 3 Oct 2026): every one posts here with
 * a `back` path — the page it came from — and returns there with ?ok= or
 * ?error= carrying a sentence in the reader's language. Who may do what is
 * decided in src/lib/library.ts, as it is for the /api/v1 doors, so the page
 * and the phone are held to the same rules.
 */

const BACK = /^\/(library|admin\/library|student\/library|parent\/library|teacher\/library)(\/[\w-]*)*$/;

function backOf(formData: FormData): string {
  const raw = String(formData.get("back") ?? "");
  const [path, query = ""] = raw.split("?");
  if (!path || !BACK.test(path)) return "/library";
  // Keep the page's own selection (the child, the search) and drop any older message.
  const keep = new URLSearchParams(query);
  keep.delete("ok");
  keep.delete("error");
  const q = keep.toString();
  return q ? `${path}?${q}` : path;
}


const str = (formData: FormData, name: string) => String(formData.get(name) ?? "").trim();
const num = (formData: FormData, name: string) => {
  const v = str(formData, name);
  return v === "" ? NaN : Number(v);
};

type Done = FormDone;

/**
 * Every form answers in place (A3-journeys-27, risks batch): through
 * <ActionForm>, a refusal keeps what was typed and sits under the box it is
 * about (lib/form-state.ts), a done is a toast and the page it came from is
 * refreshed. Nothing redirects with ?error= any more.
 */
async function run(previous: FormState, formData: FormData, work: (ctx: ActiveContext) => Promise<Done>, fields?: FieldMap): Promise<FormState> {
  return answerForm(previous, formData, async () => work(await requireApiUser()), { revalidate: [backOf(formData)], fields });
}

/** A date box: empty is no date, and what is no date is refused beside the box, not taken as none. */
function dateOf(formData: FormData, name: string): string | null {
  const raw = str(formData, name);
  if (!raw) return null;
  const key = isDateKey(raw) ? raw : displayDateToIso(raw);
  if (!key) throw Object.assign(new FormError(), { formField: name });
  return key;
}
function rupeesOf(formData: FormData, name: string): number | null {
  const raw = str(formData, name);
  if (!raw) return null;
  const paise = parseRupees(raw);
  if (paise === null) throw new RuleRefusal("library.refuseAmount", 422, undefined, name);
  return paise;
}
/** What the accession register keeps of a copy, on a college's forms alone; a school's form has none of these boxes. */
const factsOf = (formData: FormData) => (formData.has("price") ? { receivedOn: dateOf(formData, "receivedOn"), pricePaise: rupeesOf(formData, "price"), supplier: str(formData, "supplier"), billRef: str(formData, "billRef"), source: str(formData, "source") || null } : {});
const collegeTitleOf = (formData: FormData) => (formData.has("edition") ? { edition: str(formData, "edition"), departmentId: str(formData, "departmentId") || null } : {});

class FormError extends Error {
  override name = "FormError";
}
function parsed<T>(result: { success: true; data: T } | { success: false; error?: unknown }): T {
  if (!result.success) throw Object.assign(new FormError(), { cause: result.error });
  return result.data;
}

/** A day as the desk's own lists print it. */
const dayOf = async (key: string) => formatDateKey(key, { day: "numeric", month: "short", year: "numeric" }, await getLocale());

export async function issueAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx): Promise<Done> => {
    const input = parsed(libraryIssueCreateSchema.safeParse({ accession: str(formData, "accession"), membershipId: str(formData, "membershipId") }));
    const loan = await issueCopy(ctx, input);
    return { key: "library.lentTo", vars: { title: loan.title, name: loan.memberName, due: await dayOf(loan.dueOn) } };
  });
}

export async function returnAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx): Promise<Done> => {
    const r = await returnCopy(ctx, parsed(libraryReturnSchema.safeParse({ accession: str(formData, "accession") })));
    if (r.heldFor) return { key: "library.returnedHeld", vars: { title: r.loan.title, name: r.heldFor.memberName } };
    if (r.fine) return { key: "library.returnedFine", vars: { title: r.loan.title, days: r.loan.overdueDays || Math.round(r.fine.paise / 100) } };
    return { key: "library.returnedOk", vars: { title: r.loan.title } };
  });
}

export async function renewAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx): Promise<Done> => {
    const loan = await renewLoan(ctx, str(formData, "issueId"));
    return { key: "library.renewedTo", vars: { due: await dayOf(loan.dueOn) } };
  });
}

export async function createTitleAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx): Promise<Done> => {
    const accessions = str(formData, "accessions").split(/[\s,;]+/).filter(Boolean);
    const year = str(formData, "year");
    const input = parsed(
      libraryTitleCreateSchema.safeParse({
        title: str(formData, "title"),
        author: str(formData, "author"),
        isbn: str(formData, "isbn") || null,
        publisher: str(formData, "publisher"),
        year: year ? Number(year) : null,
        subject: str(formData, "subject"),
        language: str(formData, "language") || "OTHER",
        category: str(formData, "category") || "GENERAL",
        ...collegeTitleOf(formData),
        ...(formData.has("price") ? { facts: factsOf(formData) } : {}),
        copies: accessions.map((accession) => ({ accession, rack: str(formData, "rack") })),
      }),
    );
    await createTitle(ctx, input);
    return { key: "library.titleAdded", vars: { title: input.title } };
  });
}

export async function updateTitleAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx): Promise<Done> => {
    const year = str(formData, "year");
    const input = parsed(
      libraryTitleSaveSchema.safeParse({
        title: str(formData, "title"),
        author: str(formData, "author"),
        isbn: str(formData, "isbn") || null,
        publisher: str(formData, "publisher"),
        year: year ? Number(year) : null,
        subject: str(formData, "subject"),
        language: str(formData, "language") || "OTHER",
        category: str(formData, "category") || "GENERAL",
        ...collegeTitleOf(formData),
        version: str(formData, "version") || undefined,
      }),
    );
    await updateTitle(ctx, str(formData, "titleId"), input);
    return "library.saved";
  });
}

export async function addCopyAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx): Promise<Done> => {
    await addCopy(ctx, parsed(libraryCopySaveSchema.safeParse({ titleId: str(formData, "titleId"), accession: str(formData, "accession"), rack: str(formData, "rack"), ...factsOf(formData) })));
    return "library.saved";
  });
}

export async function copyStatusAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx): Promise<Done> => {
    const status = str(formData, "status");
    const rack = formData.has("rack") ? str(formData, "rack") : undefined;
    await updateCopy(ctx, str(formData, "copyId"), parsed(libraryCopyUpdateSchema.safeParse({ ...(status ? { status } : {}), ...(rack !== undefined ? { rack } : {}) })));
    return "library.saved";
  });
}

/** A college's form for one copy: its state is sent only where it was changed, so a corrected price does not say that a missing book is back. */
export async function copySaveAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx): Promise<Done> => {
    const status = str(formData, "status");
    const input = parsed(
      libraryCopyUpdateSchema.safeParse({
        accession: str(formData, "accession"),
        rack: str(formData, "rack"),
        ...(status && status !== str(formData, "drawnStatus") ? { status } : {}),
        ...factsOf(formData),
        ...((status || str(formData, "drawnStatus")) === "WITHDRAWN" ? { withdrawnReason: str(formData, "withdrawnReason"), ...(str(formData, "withdrawnOn") ? { withdrawnOn: str(formData, "withdrawnOn") } : {}) } : {}),
        version: str(formData, "version") || undefined,
      }),
    );
    await updateCopy(ctx, str(formData, "copyId"), input);
    return "library.saved";
  }, { pricePaise: "price" });
}

/** A copy a stock-take did not find has turned up. */
export async function copyFoundAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx): Promise<Done> => {
    await updateCopy(ctx, str(formData, "copyId"), { found: true });
    return "library.foundDone";
  });
}

/** The college's own numbers for a department, or for the whole college; an empty box is not asked. */
export async function minimumAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx): Promise<Done> => {
    const n = (name: string) => (str(formData, name) ? num(formData, name) : undefined);
    await saveLibraryMinimum(ctx, parsed(libraryMinimumSaveSchema.safeParse({ departmentId: str(formData, "departmentId"), titles: n("titles"), volumes: n("volumes"), journals: n("journals"), eResources: n("eResources"), seats: n("seats"), version: str(formData, "version") || undefined })));
    return "library.saved";
  });
}

/** What a sheet left out, line by line, on the page until the next one: the first forty, and how many more. */
const NAMED = 40;
export async function importAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx): Promise<Done> => {
    const text = str(formData, "text");
    if (!text) throw new FormError();
    const r = await importCatalogue(ctx, text);
    if (r.noHeader) return "library.importNoHeader";
    const done = { key: "library.importDone" as const, vars: { titles: r.titlesCreated, matched: r.titlesMatched, copies: r.copiesCreated, skipped: r.skipped.length } };
    // A school's answer is as it was; a college's also names what was filled and what could not be read.
    if (!r.notRead) return done;
    const t = await getT();
    const lines = [...r.skipped.map((s) => ({ line: s.line, text: t(`library.skip${s.reason}`, { line: s.line }) })), ...r.notRead.map((c) => ({ line: c.line, text: t(`library.notRead${c.field}`, { line: c.line, value: c.value }) }))].sort((a, b) => a.line - b.line);
    const answer = [
      t(done.key, done.vars),
      r.copiesCompleted ? t(r.copiesCompleted === 1 ? "library.importCompletedOne" : "library.importCompleted", { count: r.copiesCompleted }) : "",
      ...lines.slice(0, NAMED).map((l) => l.text),
      lines.length > NAMED ? t("library.importMoreLines", { count: lines.length - NAMED }) : "",
      r.linesLeft ? t("library.importLinesLeft", { count: r.linesLeft }) : "",
    ].filter(Boolean).join(" ");
    return { text: answer, stays: lines.length > 0 || Boolean(r.linesLeft) };
  });
}

export async function reserveAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx): Promise<Done> => {
    const childId = str(formData, "childId") || undefined;
    const membershipId = str(formData, "membershipId") || undefined;
    const r = await reserveTitle(ctx, { titleId: str(formData, "titleId"), childId, membershipId });
    return r.ready ? { key: "library.reservedReady", vars: { title: r.title } } : { key: "library.reservedPlace", vars: { title: r.title, position: r.position } };
  });
}

export async function cancelReservationAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx): Promise<Done> => {
    await cancelReservation(ctx, str(formData, "reservationId"));
    return "library.reservationCancelled";
  });
}

export async function noticesAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx): Promise<Done> => {
    const r = await sendOverdueNotices(ctx);
    return r.left > 0 ? { key: "library.noticesSentMore", vars: { sent: r.sent, already: r.already, left: r.left } } : { key: "library.noticesSent", vars: { sent: r.sent, already: r.already } };
  });
}

export async function raiseFineAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx): Promise<Done> => {
    const paise = rupeesOf(formData, "amount");
    if (!paise) throw new RuleRefusal("library.refuseAmount", 422, undefined, "amount");
    await raiseFine(ctx, parsed(libraryFineCreateSchema.safeParse({ issueId: str(formData, "issueId"), reason: str(formData, "reason"), paise })));
    return "library.fineRaised";
  });
}

export async function waiveFineAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx): Promise<Done> => {
    await waiveFine(ctx, str(formData, "fineId"), parsed(libraryFineWaiveSchema.safeParse({ reason: str(formData, "reason") })).reason);
    return "library.fineWaived";
  });
}

export async function settleFineAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx): Promise<Done> => {
    await settleFine(ctx, str(formData, "fineId"));
    return "library.fineSettled";
  });
}

export async function stockTakeFormAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx): Promise<Done> => {
    const asked = str(formData, "action");
    const action = asked === "FINISH" || asked === "REOPEN" ? asked : "START";
    const r = await stockTakeAction(ctx, action, afterResponse("library.stocktake"));
    if (action === "REOPEN") return "library.stockReopened";
    return action === "START" ? "library.stockStarted" : { key: "library.stockFinished", vars: { seen: r.seen, total: r.total } };
  });
}

export async function stockSeenAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx): Promise<Done> => {
    const input = parsed(libraryStockTakeSeenSchema.safeParse({ accession: str(formData, "accession") }));
    const r = await stockTakeSeen(ctx, input.accession);
    // It stays on the page: a book that stands as lent still has to be taken back.
    if (r.marked?.notCounted) return { note: { key: `library.stockNotCounted_${r.marked.notCounted}`, vars: { accession: input.accession } } };
    return { key: "library.stockSeen", vars: { accession: input.accession, seen: r.seen, total: r.total } };
  });
}

export async function saveSettingsAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx): Promise<Done> => {
    const fine = parseRupees(str(formData, "fine"));
    const input = parsed(
      librarySettingsSaveSchema.safeParse({
        pupilLimit: num(formData, "pupilLimit"),
        pupilLoanDays: num(formData, "pupilLoanDays"),
        staffLimit: num(formData, "staffLimit"),
        staffLoanDays: num(formData, "staffLoanDays"),
        maxRenewals: num(formData, "maxRenewals"),
        finePerDayPaise: fine ?? NaN,
        fineHeadId: str(formData, "fineHeadId") || null,
      }),
    );
    await saveLibrarySettings(ctx, input);
    return "library.saved";
  });
}

/* ---- a periodical's subscription and volumes (G4-21, risks batch 5 Oct 2026; library-periodicals.ts decides) ---- */

export async function saveSubscriptionAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx): Promise<Done> => {
    const input = parsed(periodicalSubscriptionSaveSchema.safeParse({ frequency: str(formData, "frequency"), subscriptionFrom: str(formData, "subscriptionFrom") || null, subscriptionUntil: str(formData, "subscriptionUntil") || null }));
    await savePeriodicalSubscription(ctx, str(formData, "titleId"), input);
    return "risksWeb.subscriptionSaved";
  });
}

export async function addVolumeAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx): Promise<Done> => {
    const input = parsed(libraryVolumeSaveSchema.safeParse({ volume: str(formData, "volume"), issue: str(formData, "issue"), receivedOn: str(formData, "receivedOn") }));
    await addVolume(ctx, str(formData, "titleId"), input);
    return { key: "risksWeb.volumeAdded", vars: { volume: input.volume, issue: input.issue || "—" } };
  });
}

export async function removeVolumeAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx): Promise<Done> => {
    await removeVolume(ctx, str(formData, "titleId"), str(formData, "volumeId"));
    return "risksWeb.volumeRemoved";
  });
}

/* ---- owner-batch-item9 (27 Oct 2026): the e-resources and a publisher's ISBN list at a school's desk ---- */
// The doors item 5 opened to a school (college-campus.ts, through campusDesk: the librarian and the office, LIBRARY on)
// get the desk's own forms; the rules stay the library functions'.

/** Add an e-resource, or correct one's link and kind: the name is the key, so a name already listed is corrected. */
export async function eResourceSaveAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(
    previous,
    formData,
    async (ctx): Promise<Done> => {
      const url = str(formData, "url");
      // Said in words beside the box, rather than as the schema's bare "not valid".
      if (url && !url.startsWith("https://")) throw new AccessError("collegeOffice.refuseUrl");
      const input = parsed(eResourceSaveSchema.safeParse({ name: str(formData, "name"), url, kind: str(formData, "kind") }));
      const saved = await saveEResource(ctx, input);
      return { key: "schoolForms.eresSaved", vars: { name: saved.name } };
    },
    { "collegeOffice.refuseUrl": "url" },
  );
}

/** A college's membership of an e-resource: its number, days and cost; a renewal, or a renewal taken back. Never a password. */
export async function eResourceTermAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(
    previous,
    formData,
    async (ctx): Promise<Done> => {
      const takeBack = formData.has("takeBack");
      const term = takeBack ? { takeBack } : { memberNumber: str(formData, "memberNumber"), validFrom: dateOf(formData, "validFrom"), validUntil: dateOf(formData, "validUntil"), costPaise: rupeesOf(formData, "cost"), ...(formData.has("renew") ? { renew: true } : {}) };
      const saved = await saveEResource(ctx, parsed(eResourceSaveSchema.safeParse({ name: str(formData, "name"), url: str(formData, "url"), kind: str(formData, "kind"), version: str(formData, "version") || undefined, ...term })));
      return { key: "schoolForms.eresSaved", vars: { name: saved.name } };
    },
    { costPaise: "cost" },
  );
}

/** People added to an e-resource's list by code; the codes nobody here answers to stay on the page. */
export async function eResourceUsersAddAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx): Promise<Done> => {
    const codes = str(formData, "codes").split(/[\s,;]+/).filter(Boolean);
    if (codes.length > 500) throw new RuleRefusal("library.refuseManyCodes", 422, undefined, "codes");
    const r = await addEResourceUsers(ctx, str(formData, "resourceId"), parsed(eResourceUsersSaveSchema.safeParse({ codes })).codes);
    const done = { key: r.added === 1 ? ("library.usersAddedOne" as const) : ("library.usersAdded" as const), vars: { count: r.added ?? 0, already: r.already ?? 0 } };
    return r.notFound?.length ? { ...done, note: { key: "library.usersNotFound", vars: { codes: r.notFound.join(", ") } } } : done;
  });
}

export async function eResourceUserRemoveAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx): Promise<Done> => {
    await removeEResourceUser(ctx, str(formData, "resourceId"), str(formData, "membershipId"));
    return "library.saved";
  });
}

/** A publisher's ISBN list pasted: titles added once by ISBN; an ISBN whose check digit fails is named back. */
export async function isbnListAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(
    previous,
    formData,
    async (ctx): Promise<Done> => {
      const text = String(formData.get("text") ?? "");
      // qb-C (QB-11): an empty paste is told what is wanted, beside the box, rather than "That is not valid."
      if (!text.trim()) throw new AccessError("campusForms.isbnEmpty");
      // One title or many (qb-C, QB-11): "1 title added", never "1 titles added".
      return isbnImportSentence(await importIsbnList(ctx, parsed(isbnImportBodySchema.safeParse({ text })).text));
    },
    { text: "text", "campusForms.isbnEmpty": "text" },
  );
}
