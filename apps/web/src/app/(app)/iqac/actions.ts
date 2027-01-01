"use server";

import {
  actionTakenSaveSchema,
  benchmarksSignSchema,
  activityChangeSchema,
  activitySaveSchema,
  collegeFilingGenerateSchema,
  committeeChangeSchema,
  committeeMeetingChangeSchema,
  committeeMeetingSaveSchema,
  committeeMemberChangeSchema,
  committeeMemberPickSchema,
  committeeSaveSchema,
  grievanceAppealTo,
  facultyRecordSaveSchema,
  filingFiledSchema,
  grievanceActionSchema,
  grievanceAddSchema,
  grievanceBenchActionSchema,
  grievanceFileSchema,
  grievanceTakeBackSchema,
  grievanceWithdrawSchema,
  ombudspersonSaveSchema,
  iqacCycleCreateSchema,
  iqacCycleDatesSchema,
  iqacCycleReopenSchema,
  iqacInputsSaveSchema,
  iqacOptionSaveSchema,
  iqacScoreSchema,
  iqacYearlyAnswerSchema,
  isResearchDetailKind,
  NEAREST_RESEARCH_KIND,
  researcherIdsSaveSchema,
  RESEARCHER_IDS,
  researchItemSaveSchema,
  researchItemUpdateSchema,
  surveySaveSchema,
  IQAC_ENTERED_INPUTS,
} from "@edulink/contracts";
import { requireApiUser } from "@/lib/tenancy";
import { answerForm } from "@/lib/form-action";
import { saveResearcherIds } from "@/lib/researcher-ids";
import type { FieldMap, FormState } from "@/lib/form-state";
import type { TranslationKey } from "@/lib/i18n/dictionary";
import type { ActiveContext } from "@/lib/session";
import { RuleRefusal } from "@/lib/rule-refusal";
import { discard, storeAttachments } from "@/lib/uploads";
import { dropUnlessHeld, ticketForStored } from "@/lib/fresh-file";
import { aboutOf, withOwnPaper } from "@/lib/cases/party-form";
import { answered, isComplaintKind } from "@/lib/cases/party";
import { db } from "@/lib/db";
import { workAsCommittee } from "@/lib/grievance-committee";
import { formatDateKey } from "@/lib/dates";
import { getLocale } from "@/lib/i18n/server";
import { makeSurveyLink,
  actOnGrievance,
  addToMyGrievance,
  saveOmbudsperson,
  takeBackMyGrievanceStep,
  withdrawMyGrievance,
  addActivity,
  addMeeting,
  addResearchItem,
  answerSurvey,
  changeCommittee,
  changeMeeting,
  changeCycleDates,
  closeCycle,
  closeSurvey,
  confirmMember,
  createSurvey,
  escalateMyGrievance,
  sayWhomMyGrievanceIsAbout,
  fileGrievance,
  changeCommitteeMember,
  memberLeft,
  removeCommitteeMember,
  openCycle,
  moveCycle,
  pickMember,
  recomputeCycle,
  registerStoredFile,
  removeCommittee,
  removeMeeting,
  removeActivity,
  checkResearchItem,
  removeResearchItem,
  reopenCycle,
  updateResearchItem,
  saveActionTaken,
  saveCommittee,
  saveEnteredInputs,
  saveFacultyRecord,
  scoreQualitative,
  transcribeResponse,
  updateActivity,
  writeYearlyAnswer,
} from "@/lib/iqac";
import { ACTIVITY_BOXES, moreOf, staffOfForm } from "@/lib/activity-form";
import { generateFiling, markFiled, setDisclosure, signOffFiling, submitFiling } from "@/lib/iqac-filings";
import { signBenchmarks } from "@/lib/iqac-benchmarks";

/**
 * The IQAC module's forms (4 Oct 2026): every one posts here with `back`, the
 * page it came from, and returns there with ?ok= or ?error= in the reader's
 * language. Who may do what is decided in lib/iqac.ts and lib/iqac-filings.ts,
 * exactly as for the /api/v1 doors. A form's document is stored first and
 * registered as the college's (IqacFile), and thrown away again if the write
 * is refused.
 */

const BACK = /^\/(iqac|admin\/committees|admin\/faculty-records|faculty\/research|hod\/research|student\/voice|staff\/voice|alumni\/survey|principal\/accreditation)(\/[\w.-]*)*$/;

function backOf(formData: FormData): string {
  const raw = String(formData.get("back") ?? "");
  const [path, query = ""] = raw.split("?");
  if (!path || !BACK.test(path)) return "/iqac";
  const keep = new URLSearchParams(query);
  keep.delete("ok");
  keep.delete("error");
  const q = keep.toString();
  return q ? `${path}?${q}` : path;
}

const DAY = { day: "numeric", month: "short", year: "numeric" } as const;
const str = (f: FormData, name: string) => String(f.get(name) ?? "").trim();
const numOrNull = (f: FormData, name: string) => {
  const v = str(f, name);
  return v === "" ? null : Number(v);
};

type Done = TranslationKey | { key: TranslationKey; vars: Record<string, string | number> } | null;
class FormError extends Error {
  override name = "FormError";
}
function parsed<T>(result: { success: true; data: T } | { success: false; error?: unknown }): T {
  if (!result.success) throw Object.assign(new FormError(), { cause: result.error });
  return result.data;
}

/**
 * Every form answers in place (A3-journeys-27, risks batch): through
 * <ActionForm>, a refusal keeps what was typed and sits under the box it is
 * about (lib/form-state.ts), a done is a toast and the page it came from is
 * refreshed. Nothing redirects with ?error= any more.
 */
async function run(previous: FormState, formData: FormData, work: (ctx: ActiveContext) => Promise<Done>, fields?: FieldMap): Promise<FormState> {
  return answerForm(previous, formData, async () => work(await requireApiUser()), { revalidate: [backOf(formData)], fields });
}

/**
 * The form's file (field `file`), stored and registered as the college's; null when none was chosen. `title` is what the
 * lists of documents read (a visit's evidence index among them): left empty, it is the file's own name.
 */
async function withFile<T>(ctx: ActiveContext, formData: FormData, purpose: string, title: string, work: (fileId: string | null) => Promise<T>): Promise<T> {
  const file = formData.get("file");
  const stored = file instanceof File && file.size > 0 ? await storeAttachments([file], { max: 1 }) : [];
  const fileId = stored[0]?.fileId ?? null;
  try {
    if (fileId) await registerStoredFile(ctx, fileId, purpose, title || (file instanceof File ? file.name : purpose));
    return await work(fileId);
  } catch (error) {
    if (fileId) {
      await db.iqacFile.deleteMany({ where: { fileId } });
      await discard([fileId]);
    }
    throw error;
  }
}

/** A meeting's minutes, stored and put on the caller's own ticket as the phone's upload is: the write takes the ticket and registers the file, for the two confidential committees only from whoever has just sent it. */
async function withMinutes<T>(ctx: ActiveContext, formData: FormData, work: (fileId: string | null) => Promise<T>): Promise<T> {
  const file = formData.get("file");
  const [stored] = file instanceof File && file.size > 0 ? await storeAttachments([file], { max: 1 }) : [];
  try {
    return await work(stored ? await ticketForStored(ctx.user.id, stored) : null);
  } catch (error) {
    if (stored) {
      await db.uploadTicket.deleteMany({ where: { fileId: stored.fileId, userId: ctx.user.id } });
      await db.iqacFile.deleteMany({ where: { fileId: stored.fileId } });
      await discard([stored.fileId]);
    }
    throw error;
  }
}

/** Answers come as fields q_<CODE>. */
function answersOf(formData: FormData): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [k, v] of formData.entries()) if (k.startsWith("q_") && typeof v === "string" && v !== "") out[k.slice(2)] = Number(v);
  return out;
}

/* Cycles and the predictor ------------------------------------------------- */

export async function openCycleAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    await openCycle(ctx, parsed(iqacCycleCreateSchema.safeParse({ windowFrom: str(formData, "windowFrom"), windowTo: str(formData, "windowTo"), fromCycleId: str(formData, "fromCycleId") || undefined })));
    return "iqac.openedCycle";
  });
}
export async function recomputeAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    await recomputeCycle(ctx, str(formData, "cycleId"));
    return "iqac.recomputed";
  });
}
export async function moveCycleAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    await moveCycle(ctx, str(formData, "cycleId"));
    return "iqac.movedCycle";
  });
}
export async function closeCycleAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    await closeCycle(ctx, str(formData, "cycleId"));
    return "iqac.closedCycle";
  });
}
export async function changeCycleDatesAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    await changeCycleDates(ctx, str(formData, "cycleId"), parsed(iqacCycleDatesSchema.safeParse({ windowFrom: str(formData, "windowFrom"), windowTo: str(formData, "windowTo") })));
    return "iqac.changedDates";
  });
}
export async function reopenCycleAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    await reopenCycle(ctx, str(formData, "cycleId"), parsed(iqacCycleReopenSchema.safeParse({ reason: str(formData, "reason") })));
    return "iqac.reopenedCycle";
  });
}
export async function scoreMetricAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    const row = str(formData, "evidenceRow");
    const [type, id] = row ? row.split(":") : [];
    const file = formData.get("file");
    return withFile(ctx, formData, "EVIDENCE", file instanceof File ? `${str(formData, "metricCode")}: ${file.name}` : "", async (fileId) => {
      const input = parsed(iqacScoreSchema.safeParse({ score: Number(str(formData, "score")), note: str(formData, "note"), fileIds: fileId ? [fileId] : [], evidence: type && id ? [{ type, id }] : [] }));
      await scoreQualitative(ctx, str(formData, "cycleId"), str(formData, "metricCode"), input);
      return "iqac.scored" as const;
    });
  }, { fileIds: "file", evidence: "evidenceRow" });
}
/** An answer to a described question of the yearly report: the text and its evidence, no score. */
export async function saveYearlyAnswerAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(
    previous,
    formData,
    async (ctx) => {
      const [type, id] = str(formData, "evidenceRow").split(":");
      return withFile(ctx, formData, "EVIDENCE", str(formData, "metricCode"), async (fileId) => {
        const input = parsed(iqacYearlyAnswerSchema.safeParse({ note: str(formData, "note"), fileIds: fileId ? [fileId] : [], evidence: type && id ? [{ type, id }] : [] }));
        await writeYearlyAnswer(ctx, str(formData, "cycleId"), str(formData, "metricCode"), input);
        return "iqac.yearlySaved" as const;
      });
    },
    { fileIds: "file", evidence: "evidenceRow" },
  );
}
/** The library names a figure by its key, and one of a year `<key>.<year>`; the form's boxes are `in_<key>` and `yr_<key>_<year>`. */
function figureField(name: string): [string, string][] {
  const [, key, year] = /^(?:in|yr)_([A-Z_]+?)(?:_(\d{4}))?$/.exec(name) ?? [];
  return key ? [[year ? `${key}.${year}` : key, name]] : [];
}
export async function saveInputsAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    // The form sends every box, and a save gives its document to what it names: only what was changed is saved, so that
    // the other figures keep their own. With nothing changed, all that stand get the new document.
    const boxes = IQAC_ENTERED_INPUTS.filter((k) => formData.has(`in_${k}`)).map((k) => ({ key: k, value: numOrNull(formData, `in_${k}`), changed: !formData.has(`was_in_${k}`) || str(formData, `in_${k}`) !== str(formData, `was_in_${k}`) }));
    const named = [boxes.filter((b) => b.changed), boxes.filter((b) => b.value !== null)].find((some) => some.length) ?? boxes;
    const values = named.map(({ key, value }) => ({ key, value }));
    // The amounts of a financial year, `yr_<key>_<year>`: only those that changed are sent, so that the others keep the
    // document they came with; where none changed, the document is a new one for all of them.
    const typed = [...formData.keys()].flatMap((name) => {
      const [, key, year] = /^yr_([A-Z_]+)_(\d{4})$/.exec(name) ?? [];
      if (!key || !year) return [];
      // "Take the accounts office's amounts" fills the boxes left empty in that year, and only those.
      const offered = str(formData, `take_${year}`) === "1" && !str(formData, name) ? numOrNull(formData, `accounts_${key}_${year}`) : null;
      const value = offered ?? numOrNull(formData, name);
      return [{ key, year: Number(year), value, changed: offered !== null || str(formData, name) !== str(formData, `was_${name}`) }];
    });
    const byYear = (typed.some((y) => y.changed) ? typed.filter((y) => y.changed) : typed.filter((y) => y.value !== null)).map(({ key, year, value }) => ({ key, year, value }));
    // Under the file's own name: the metrics that read the figures link to it by that.
    return withFile(ctx, formData, "EVIDENCE", "", async (fileId) => {
      await saveEnteredInputs(ctx, str(formData, "cycleId"), parsed(iqacInputsSaveSchema.safeParse({ values, fileIds: fileId ? [fileId] : [], ...(byYear.length ? { byYear } : {}) })));
      return "iqac.enteredSaved" as const;
    });
  }, { fileIds: "file", ...Object.fromEntries([...formData.keys()].flatMap((name) => figureField(name))) });
}
/** One tick with its own document or link, or one taken off. */
export async function saveTickAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    const on = str(formData, "on") === "1";
    const link = on ? str(formData, "link") : "";
    return withFile(ctx, formData, "EVIDENCE", "", async (fileId) => {
      const option = iqacOptionSaveSchema.safeParse({ list: str(formData, "list"), code: str(formData, "code"), on, fileId, link: link || null });
      if (!option.success && on) throw new RuleRefusal("iqac.refuseTick", 422, undefined, "link");
      await saveEnteredInputs(ctx, str(formData, "cycleId"), { values: [], fileIds: [], options: [parsed(option)] });
      return "iqac.enteredSaved" as const;
    });
  });
}

/* Filings ------------------------------------------------------------------- */

export async function generateFilingAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    // An NBA SAR's `programmeId` (the Board's present formats) or its engineering department (the former one); every other kind ignores both.
    await generateFiling(ctx, parsed(collegeFilingGenerateSchema.safeParse({ kind: str(formData, "kind"), year: Number(str(formData, "year")), cycleId: str(formData, "cycleId") || null, departmentId: str(formData, "departmentId") || null, programmeId: str(formData, "programmeId") || null, again: str(formData, "again") === "1" })));
    return "iqac.generated";
  });
}
export async function submitFilingAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    await submitFiling(ctx, str(formData, "filingId"));
    return "iqac.submitted";
  });
}
export async function filedAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(
    previous,
    formData,
    async (ctx) => {
      // A box the page did not draw, or that stands as it was drawn, is not sent: what somebody else recorded meanwhile stays. One emptied says "not recorded".
      const days = Object.fromEntries((["filedOn", "approvedOn"] as const).flatMap((k) => (formData.has(k) && str(formData, k) !== formData.get(`${k}Was`) ? [[k, str(formData, k) || null]] : [])));
      const input = parsed(filingFiledSchema.safeParse(days));
      const file = formData.get("file");
      const stored = file instanceof File && file.size > 0 ? (await storeAttachments([file], { max: 1 }))[0] : undefined;
      try {
        await markFiled(ctx, str(formData, "filingId"), { ...input, fileId: stored ? await ticketForStored(ctx.user.id, stored) : null });
      } catch (error) {
        if (stored) await dropUnlessHeld(stored);
        throw error;
      }
      return formData.has("approvedOn") ? "iqac.filedChanged" : "iqac.filedOk";
    },
    { fileId: "file" },
  );
}
export async function signoffAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    const decision = str(formData, "decision") === "RETURN" ? "RETURN" : "SIGN";
    await signOffFiling(ctx, str(formData, "filingId"), { decision, note: str(formData, "note") });
    return decision === "SIGN" ? "iqac.signedOk" : "iqac.returnedOk";
  });
}
export async function disclosureAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    const publish = str(formData, "publish") === "1";
    await setDisclosure(ctx, publish, { finance: str(formData, "finance") === "1" });
    return publish ? "iqac.publishedOk" : "iqac.unpublishedOk";
  });
}

/* Surveys -------------------------------------------------------------------- */

export async function createSurveyAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    const input = parsed(surveySaveSchema.safeParse({ kind: str(formData, "kind"), title: str(formData, "title"), opensOn: str(formData, "opensOn"), closesOn: str(formData, "closesOn"), offeringId: str(formData, "offeringId") || null }));
    await createSurvey(ctx, input);
    const locale = await getLocale();
    return { key: "surveyDesk.made", vars: { from: formatDateKey(input.opensOn, DAY, locale), to: formatDateKey(input.closesOn, DAY, locale) } };
  });
}
export async function closeSurveyAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    await closeSurvey(ctx, str(formData, "surveyId"));
    return "iqac.closed";
  });
}
export async function atrAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) =>
    withFile(ctx, formData, "ATR", "", async (fileId) => {
      await saveActionTaken(ctx, str(formData, "surveyId"), parsed(actionTakenSaveSchema.safeParse({ text: str(formData, "text"), fileId, publish: formData.get("publish") === "on" })));
      return "iqac.atrSaved" as const;
    }),
  );
}
/** G-5: one signed link for one respondent of an employer's or a parent's survey, shown back to the desk to send. */
export async function surveyLinkAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    const link = await makeSurveyLink(ctx, str(formData, "surveyId"));
    const origin = process.env.NEXT_PUBLIC_APP_URL?.trim().replace(/\/$/, "") || "";
    return { key: "iqac.linkMade" as const, vars: { url: `${origin}${link.path}` } };
  });
}

export async function transcribeAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    await transcribeResponse(ctx, str(formData, "surveyId"), { answers: answersOf(formData), source: str(formData, "source") });
    return "iqac.transcribed";
  });
}
export async function answerSurveyAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    await answerSurvey(ctx, str(formData, "surveyId"), answersOf(formData));
    return "iqac.answered";
  });
}

/* Registers ------------------------------------------------------------------- */

/** What the research form says of an entry beyond its five first boxes: the boxes named `detail.…` and the lines of citations. */
function researchTyped(f: FormData) {
  const of = (at: string) => Object.fromEntries([...f.keys()].filter((k) => k.startsWith(at) && !k.slice(at.length).includes(".")).map((k): [string, string] => [k.slice(at.length), str(f, k)]).filter(([, v]) => v !== ""));
  const { authors, usedPaise, ...words } = of("detail.");
  const { prototype, ...patent } = of("detail.patent.");
  const lines = [...f.keys()].filter((k) => /^cite\.\d+\.count$/.test(k) && str(f, k) !== "").map((k) => k.slice(0, -"count".length));
  const kind = str(f, "kind");
  const first = str(f, "facultyMembershipId");
  return {
    // A kind that came later goes by the nearest old one with the exact one beside it, as a phone sends it.
    kind: isResearchDetailKind(kind) ? NEAREST_RESEARCH_KIND[kind] : kind,
    detailKind: isResearchDetailKind(kind) ? kind : null,
    title: str(f, "title"),
    indexing: str(f, "indexing") || "NONE",
    year: Number(str(f, "year")),
    amountLakhs: numOrNull(f, "amountLakhs"),
    endsOn: str(f, "endsOn") || null,
    facultyIds: [...(first ? [first] : []), ...f.getAll("colleagues").map(String).filter((id) => id && id !== first)],
    detail: {
      ...words,
      ...(authors ? { authors: authors.split(/\r?\n/).map((a) => a.trim()).filter(Boolean) } : {}),
      ...(usedPaise ? { usedPaise: Math.round(Number(usedPaise) * 100) } : {}),
      ...(prototype || Object.keys(patent).length ? { patent: { ...patent, ...(prototype ? { prototype: true } : {}) } } : {}),
      ...(lines.length ? { citations: lines.map((at) => ({ source: str(f, `${at}source`), count: Number(str(f, `${at}count`)), on: str(f, `${at}on`) })) } : {}),
    },
  };
}
export async function addResearchAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) =>
    withFile(ctx, formData, "RESEARCH", str(formData, "title"), async (fileId) => {
      const { facultyIds, ...typed } = researchTyped(formData);
      await addResearchItem(ctx, parsed(researchItemSaveSchema.safeParse({ ...typed, facultyMembershipId: str(formData, "facultyMembershipId") || null, facultyIds, joinDoi: formData.get("joinDoi") === "on", fileId })));
      return "iqac.researchAdded" as const;
    }),
  );
}
/** The whole form is sent, so a box that was emptied is emptied; the file alone stays where none is chosen. */
export async function updateResearchAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) =>
    withFile(ctx, formData, "RESEARCH", str(formData, "title"), async (fileId) => {
      await updateResearchItem(ctx, str(formData, "itemId"), parsed(researchItemUpdateSchema.safeParse({ ...researchTyped(formData), retractedOn: str(formData, "retractedOn") || null, seen: str(formData, "seen") || undefined, ...(fileId ? { fileId } : {}) })));
      return "papers.saved" as const;
    }),
  );
}
export async function checkResearchAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    const checked = str(formData, "checked") === "1";
    await checkResearchItem(ctx, str(formData, "itemId"), { checked, seen: str(formData, "seen") || undefined });
    return checked ? "papers.checkSaved" : "papers.checkTaken";
  });
}
export async function saveResearcherIdsAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    await saveResearcherIds(ctx, parsed(researcherIdsSaveSchema.safeParse({ membershipId: str(formData, "membershipId") || undefined, ids: Object.fromEntries(RESEARCHER_IDS.map((k) => [k, str(formData, `ids.${k}`)])) })));
    return "papers.numbersSaved";
  });
}
export async function removeResearchAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    await removeResearchItem(ctx, str(formData, "itemId"));
    return "iqac.removed";
  });
}
export async function addActivityAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) =>
    withFile(ctx, formData, "ACTIVITY", str(formData, "title"), async (fileId) => {
      await addActivity(ctx, parsed(activitySaveSchema.safeParse({ ...(await activityOf(formData)), fileId })));
      return "iqac.activityAdded" as const;
    }),
    ACTIVITY_BOXES,
  );
}
export async function updateActivityAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) =>
    withFile(ctx, formData, "ACTIVITY", str(formData, "title"), async (fileId) => {
      // No new document leaves the one that is there, unless it is to be taken off.
      const document = fileId ? { fileId } : str(formData, "dropFile") ? { fileId: null } : {};
      await updateActivity(ctx, str(formData, "activityId"), parsed(activityChangeSchema.safeParse({ ...(await activityOf(formData)), ...document, version: str(formData, "version") })));
      return "iqac.activityDetail.changed" as const;
    }),
    ACTIVITY_BOXES,
  );
}
async function activityOf(formData: FormData) {
  const { ids, parts } = staffOfForm(formData);
  const { endsOn, detail } = moreOf(formData);
  return { kind: str(formData, "kind"), title: str(formData, "title"), at: str(formData, "at"), participants: Number(str(formData, "participants") || "0"), participantMembershipIds: ids, theme: str(formData, "theme") || null, hours: numOrNull(formData, "hours"), agreementId: str(formData, "agreementId") || null, mark: str(formData, "mark") || null, awareness: str(formData, "awareness") || null, endsOn, detail: { ...detail, parts } };
}

export async function removeActivityAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    await removeActivity(ctx, str(formData, "activityId"));
    return "iqac.removed";
  });
}

/* Committees ------------------------------------------------------------------ */

/** Members come one per line: a name, then a comma and the role. */
const membersOf = (formData: FormData) =>
  str(formData, "members")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => {
      const [name, ...role] = l.split(",");
      return { name: name!.trim(), role: role.join(",").trim(), membershipId: null };
    });

export async function saveCommitteeAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    await saveCommittee(ctx, parsed(committeeSaveSchema.safeParse({ kind: str(formData, "kind"), name: str(formData, "name"), members: membersOf(formData), orderedOn: str(formData, "orderedOn") || null })));
    return "iqac.savedCommittee";
  });
}
export async function changeCommitteeAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    await changeCommittee(ctx, str(formData, "committeeId"), parsed(committeeChangeSchema.safeParse({ name: str(formData, "name"), ...(formData.has("members") ? { members: membersOf(formData) } : {}), ...(formData.has("orderedOn") ? { orderedOn: str(formData, "orderedOn") || null } : {}), ...(formData.has("version") ? { version: str(formData, "version") } : {}) })));
    return "iqac.savedCommittee";
  });
}
export async function removeCommitteeAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    await removeCommittee(ctx, str(formData, "committeeId"));
    return "iqac.committeeRemoved";
  });
}
const lines = (formData: FormData, name: string) => str(formData, name).split("\n").map((l) => l.trim()).filter(Boolean);
/** What a meeting's form says beside its day: only the parts the form has, so that the others stay as they are. */
const recordFields = (formData: FormData) => ({
  ...(formData.has("time") ? { time: str(formData, "time") || null } : {}),
  ...(formData.has("place") ? { place: str(formData, "place") } : {}),
  ...(formData.has("agenda") ? { agenda: lines(formData, "agenda") } : {}),
  ...(formData.has("attendance") ? { present: formData.getAll("present").map(String), others: lines(formData, "others") } : {}),
  ...(formData.has("quorumNeeded") ? { quorumNeeded: numOrNull(formData, "quorumNeeded") } : {}),
  ...(formData.has("decisionRows") ? { decisions: decisionsOf(formData).map(([, d]) => d) } : {}),
});
/** The rows of decisions that say anything, each with its place on the form. */
const decisionsOf = (formData: FormData) =>
  Array.from({ length: Math.min(80, Number(str(formData, "decisionRows")) || 0) }, (_, i) => [i, { text: str(formData, `decision${i}`), who: str(formData, `who${i}`), by: str(formData, `by${i}`) || null, doneOn: str(formData, `done${i}`) || null }] as const).filter(([, d]) => d.text || d.who || d.by || d.doneOn);
/** A refusal about a decision stands at the box it was typed in. */
const meetingFields = (formData: FormData): FieldMap => Object.fromEntries(decisionsOf(formData).flatMap(([row], i) => [[`decisions.${i}.text`, `decision${row}`], [`decisions.${i}.who`, `who${row}`], [`decisions.${i}.by`, `by${row}`], [`decisions.${i}.doneOn`, `done${row}`]]));
export async function callMeetingAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    const input = parsed(committeeMeetingSaveSchema.safeParse({ at: str(formData, "at"), call: true, ...recordFields(formData) }));
    const id = str(formData, "committeeId");
    const made = (await addMeeting(ctx, id, input)).items.find((c) => c.id === id)?.called?.find((m) => m.state === "CALLED" && m.at === input.at && "time" in m && m.time === input.time);
    return made && "nobodyTold" in made && made.nobodyTold ? "iqac.meetingCalledNobody" : "iqac.meetingCalled";
  });
}
/** Change what was called, or call it off: the members are told of either. */
export async function changeCallAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    const off = str(formData, "state") === "CALLED_OFF";
    const [id, meetingId] = [str(formData, "committeeId"), str(formData, "meetingId")];
    const { items } = await changeMeeting(ctx, id, meetingId, parsed(committeeMeetingChangeSchema.safeParse({ at: str(formData, "at"), version: str(formData, "version"), ...recordFields(formData), ...(off ? { state: "CALLED_OFF", calledOffWhy: str(formData, "calledOffWhy") } : {}) })));
    if (!off) return "iqac.meetingSaved";
    const m = items.find((c) => c.id === id)?.called?.find((x) => x.id === meetingId);
    return m && "nobodyTold" in m && m.nobodyTold ? "iqac.meetingOffNobody" : "iqac.meetingOff";
  });
}
export async function addMeetingAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) =>
    withMinutes(ctx, formData, async (fileId) => {
      await addMeeting(ctx, str(formData, "committeeId"), parsed(committeeMeetingSaveSchema.safeParse({ at: str(formData, "at"), minutesFileId: fileId, actionTaken: str(formData, "actionTaken"), ...recordFields(formData) })));
      return "iqac.meetingAdded" as const;
    }),
    meetingFields(formData),
  );
}

export async function changeMeetingAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) =>
    withMinutes(ctx, formData, async (fileId) => {
      await changeMeeting(ctx, str(formData, "committeeId"), str(formData, "meetingId"), parsed(committeeMeetingChangeSchema.safeParse({ at: str(formData, "at"), ...(fileId ? { minutesFileId: fileId } : {}), actionTaken: str(formData, "actionTaken"), ...(formData.has("version") ? { version: str(formData, "version") } : {}), ...(str(formData, "state") === "HELD" ? { state: "HELD" } : {}), ...recordFields(formData) })));
      return "iqac.meetingSaved" as const;
    }),
    meetingFields(formData),
  );
}
export async function removeMeetingAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    await removeMeeting(ctx, str(formData, "committeeId"), str(formData, "meetingId"));
    return "iqac.meetingRemoved";
  });
}

/** A member of a committee: a colleague chosen from the list, or anybody else by name. */
export async function pickMemberAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    await pickMember(ctx, str(formData, "committeeId"), parsed(committeeMemberPickSchema.safeParse({ membershipId: str(formData, "membershipId") || null, name: str(formData, "name"), seat: str(formData, "seat"), role: str(formData, "role"), joinedOn: str(formData, "joinedOn") || null, termEndsOn: str(formData, "termEndsOn") || null })));
    return "iqac.memberPicked";
  });
}
export async function confirmMemberAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    await confirmMember(ctx, str(formData, "committeeId"), str(formData, "memberId"));
    return "iqac.memberConfirmed";
  });
}
export async function memberLeftAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    await memberLeft(ctx, str(formData, "committeeId"), str(formData, "memberId"));
    return "iqac.memberLeft";
  });
}
/** Put right, of a committee that works no cases. */
export async function changeMemberAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    await changeCommitteeMember(ctx, str(formData, "committeeId"), str(formData, "memberId"), parsed(committeeMemberChangeSchema.safeParse({ name: str(formData, "name"), seat: str(formData, "seat"), role: str(formData, "role"), joinedOn: str(formData, "joinedOn") || null, termEndsOn: str(formData, "termEndsOn") || null, version: str(formData, "version") })));
    return "iqac.memberChanged";
  });
}
/** Entered by mistake. */
export async function removeMemberAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    await removeCommitteeMember(ctx, str(formData, "committeeId"), str(formData, "memberId"));
    return "iqac.memberRemoved";
  });
}

/* Grievances ------------------------------------------------------------------- */

export async function fileGrievanceAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    const kind = str(formData, "kind");
    const typed = { kind, text: str(formData, "text") };
    if (isComplaintKind(kind)) {
      // This form asks whom it is about, so an answer left out is refused; and the paper goes on the sender's own ticket, as the phone's does.
      const about = aboutOf(formData);
      answered(about);
      const input = { ...typed, incidentOn: str(formData, "incidentOn") || null, ...about };
      parsed(grievanceFileSchema.safeParse(input));
      await withOwnPaper(ctx, formData, async (fileId) => fileGrievance(ctx, parsed(grievanceFileSchema.safeParse({ ...input, fileId }))));
      return "voiceCase.filed" as const;
    }
    const about = aboutOf(formData);
    answered(about);
    await withOwnPaper(ctx, formData, async (fileId) => fileGrievance(ctx, parsed(grievanceFileSchema.safeParse({ ...typed, ...about, fileId, anonymousToStaff: formData.get("anonymousToStaff") === "on" }))));
    return "iqac.filedSimple" as const;
  });
}
export async function escalateGrievanceAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    const note = str(formData, "note");
    if (note.length < 2) throw new FormError();
    const id = str(formData, "grievanceId");
    const mine = (await escalateMyGrievance(ctx, id, note)).grievances.find((g) => g.id === id);
    return mine && grievanceAppealTo(mine.kind) !== "OMBUDSPERSON" ? "iqac.appealRecorded" : "iqac.escalated";
  });
}
export async function actGrievanceAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    const id = str(formData, "grievanceId");
    const desk = await withOwnPaper(ctx, formData, async (fileId) =>
      actOnGrievance(ctx, id, parsed(grievanceActionSchema.safeParse({ action: str(formData, "action"), note: str(formData, "note"), on: str(formData, "on") || null, time: str(formData, "time") || null, fileId, stepId: str(formData, "stepId") || undefined, version: str(formData, "version") || undefined }))),
    );
    // Nobody was told of a paper complaint whose writer has no account.
    return desk.items.find((g) => g.id === id)?.hasAccount === false ? "voiceCase.actedNotTold" : "iqac.acted";
  });
}

/** What a member writes for the grievance committee. */
export async function benchGrievanceAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    await withOwnPaper(ctx, formData, async (fileId) =>
      workAsCommittee(ctx, str(formData, "grievanceId"), parsed(grievanceBenchActionSchema.safeParse({ action: str(formData, "action"), note: str(formData, "note"), on: str(formData, "on") || null, time: str(formData, "time") || null, fileId, stepId: str(formData, "stepId") || undefined, version: str(formData, "version") || undefined, memberIds: formData.getAll("memberIds").map(String) }))),
    );
    return "iqac.benchSaved";
  });
}
/** Whom a complaint is about, said later or put right by the student. */
export async function sayWhomGrievanceAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    const { membershipIds, noneOfThese } = answered(aboutOf(formData));
    await sayWhomMyGrievanceIsAbout(ctx, str(formData, "grievanceId"), { membershipIds, noneOfThese });
    return "voiceCase.askDone";
  });
}

/** The student's own three: take the complaint back, add to it or answer, and take back a step. */
export async function withdrawGrievanceAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    await withdrawMyGrievance(ctx, str(formData, "grievanceId"), parsed(grievanceWithdrawSchema.safeParse({ note: str(formData, "note") })).note);
    return "iqac.withdrawnDone";
  });
}
export async function addToGrievanceAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    await withOwnPaper(ctx, formData, async (fileId) => addToMyGrievance(ctx, str(formData, "grievanceId"), parsed(grievanceAddSchema.safeParse({ text: str(formData, "text"), fileId, answer: str(formData, "answer") === "1", representative: str(formData, "representative") === "1" }))));
    return "iqac.addedDone";
  });
}
export async function takeBackGrievanceStepAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    const { stepId, note } = parsed(grievanceTakeBackSchema.safeParse({ stepId: str(formData, "stepId"), note: str(formData, "note") }));
    await takeBackMyGrievanceStep(ctx, str(formData, "grievanceId"), stepId, note);
    return "iqac.takenBackDone";
  });
}
export async function saveOmbudspersonAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    await saveOmbudsperson(ctx, parsed(ombudspersonSaveSchema.safeParse({ name: str(formData, "name"), contact: str(formData, "contact"), university: str(formData, "university"), termFrom: str(formData, "termFrom") || null, termTo: str(formData, "termTo") || null, version: str(formData, "version") || undefined })));
    return "iqac.ombudspersonSaved";
  });
}

/* Faculty records -------------------------------------------------------------- */

export async function saveFacultyRecordAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    const pan = str(formData, "pan").toUpperCase();
    const appointment = str(formData, "appointment");
    await saveFacultyRecord(
      ctx,
      parsed(
        facultyRecordSaveSchema.safeParse({
          membershipId: str(formData, "membershipId"),
          designation: str(formData, "designation"),
          // The form offers the exact list; the old field takes the word an installed phone knows.
          appointment: appointment === "PART_TIME" ? "VISITING" : appointment,
          appointmentExact: appointment,
          highestQualification: str(formData, "highestQualification"),
          netSetQualified: formData.get("netSetQualified") === "on",
          experienceBeforeYears: Number(str(formData, "experienceBeforeYears") || "0"),
          joinedOn: str(formData, "joinedOn") || null,
          // Not on this form: left out, the record keeps its department.
          ...(formData.has("departmentId") ? { departmentId: str(formData, "departmentId") || null } : {}),
          apaarFacultyId: str(formData, "apaarFacultyId") || null,
          ...(formData.has("masterInEngineering") ? { masterInEngineering: str(formData, "masterInEngineering") ? str(formData, "masterInEngineering") === "YES" : null } : {}),
          ...(formData.has("loadRelief") ? { loadRelief: str(formData, "loadRelief") === "YES" } : {}),
          ...(formData.has("degreeSubject") ? { degreeSubject: str(formData, "degreeSubject") || null } : {}),
          ...(formData.has("selectionMode") ? { selectionMode: str(formData, "selectionMode") || null } : {}),
          ...(pan ? { pan } : {}),
          apiScoreInputs: { teaching: Number(str(formData, "apiTeaching") || "0"), research: Number(str(formData, "apiResearch") || "0"), service: Number(str(formData, "apiService") || "0") },
        }),
      ),
    );
    return "iqac.recordSaved";
  });
}

/** The IQAC coordinator signs the benchmark list they read (G4-15): the version sent is the one shown, so a list that changed in between is refused (409). */
export async function signBenchmarksAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    await signBenchmarks(ctx, parsed(benchmarksSignSchema.safeParse({ version: str(formData, "version") })));
    return "risksWeb.benchmarkSignedToast";
  });
}
