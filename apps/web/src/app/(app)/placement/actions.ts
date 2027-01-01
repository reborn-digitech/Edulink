"use server";

import { redirect } from "next/navigation";
import {
  alumniGiftSaveSchema,
  alumniMeetSaveSchema,
  alumniMentorSlotSaveSchema,
  alumniReferralSaveSchema,
  alumniCompanyLinkSaveSchema,
  companySaveSchema,
  driveSaveSchema,
  driveUpdateSchema,
  internshipCancelSchema,
  internshipDecideSchema,
  internshipDiarySchema,
  internshipEditSchema,
  internshipEvaluateSchema,
  internshipExtendSchema,
  internshipProposeSchema,
  internshipTeacherSchema,
  offerJoinedSchema,
  offerKindSaveSchema,
  offerSaveSchema,
  placementProfileSaveSchema,
  placementSettingsSchema,
  projectReviewSchema,
  projectSaveSchema,
  recruiterColleagueSchema,
  recruiterFeedbackSchema,
  requirementSaveSchema,
  roundResultsSaveSchema,
  seasonPublishSchema,
  type DriveStatus,
} from "@edulink/contracts";
import { AccessError, requireApiUser } from "@/lib/tenancy";
import { RuleRefusal } from "@/lib/rule-refusal";
import { indiaInstantOfLocalInput, isoToDisplayDate } from "@/lib/dates";
import { lakhOf, offerNeedsConfirm } from "@/lib/placement-rules";
import { getT } from "@/lib/i18n/server";
import { answerForm } from "@/lib/form-action";
import type { FieldMap, FormState } from "@/lib/form-state";
import { readJson } from "@/lib/json";
import type { TranslationKey } from "@/lib/i18n/dictionary";
import type { ActiveContext } from "@/lib/session";
import { storeAttachments } from "@/lib/uploads";
import {
  acceptRequirement,
  addCompany,
  answerOffer,
  applyToDrive,
  cellActor,
  cellActorForOffer,
  inviteEligible,
  openDrive,
  recordJoined,
  recordOffer,
  recordRoundResults,
  remindApplicants,
  saveMyProfile,
  savePlacementSettings,
  setDreamFlag,
  setOfferKind,
  updateDrive,
  verifyCompany,
  withdrawApplication,
} from "@/lib/placement";
import { publishSeason } from "@/lib/placement-analytics";
import { guardianConsentToApplication } from "@/lib/placement-student";
import { addDiaryEntry, attachInternshipFile, cancelInternship, changeInternshipTeacher, decideInternship, editInternship, evaluateInternship, extendInternship, proposeInternship, removeDiaryEntry } from "@/lib/placement-internships";
import { changeProjectGuide, createProject, reviewProject } from "@/lib/placement-projects";
import { addColleague, answerInvitation, inviteCompanyRecruiter, postRequirement, recruiterActor, recruiterActorForOffer, recruiterFeedback, registerCompany, removeColleague } from "@/lib/placement-recruiter";
import { createMeet, linkMyCompany, offerMentorSlot, recordGift, referOpening, registerForMeet } from "@/lib/placement-alumni";
import { closeBooking } from "@/lib/gig-sessions";
import { consume, retryHintKey } from "@/lib/rate-limit";
import { FANOUT_BUDGET, NOTICE_WRITE_BUDGET } from "@/lib/api-v1";

/**
 * The placement module's web forms (4 October 2026): the cell's, the
 * student's, the recruiter's, the supervisors' and the alumni's. Every one
 * posts here with a `back` path and returns there with ?ok= or ?error= in the
 * reader's language. Who may do what is decided in src/lib/placement*.ts, as
 * for the /api/v1 doors, so the page and the phone keep the same rules.
 */

const BACK = /^\/(placement|student\/placement|recruiter|faculty\/supervision|hod\/projects|parent\/placement|alumni\/college|admin\/alumni\/college)(\/[\w-]*)*$/;

function backOf(formData: FormData): string {
  const raw = String(formData.get("back") ?? "");
  const [path, query = ""] = raw.split("?");
  if (!path || !BACK.test(path)) return "/placement";
  const keep = new URLSearchParams(query);
  keep.delete("ok");
  keep.delete("error");
  const q = keep.toString();
  return q ? `${path}?${q}` : path;
}


const str = (formData: FormData, name: string) => String(formData.get(name) ?? "").trim();
const num = (formData: FormData, name: string): number | null => {
  const v = str(formData, name);
  if (v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};
const all = (formData: FormData, name: string) => formData.getAll(name).map((v) => String(v).trim()).filter(Boolean);
const lines = (formData: FormData, name: string) => str(formData, name).split(/\r?\n|,/).map((x) => x.trim()).filter(Boolean);
/** Lakh rupees a year as typed (6.5), as rupees. */
const lakh = (formData: FormData, name: string) => {
  const v = num(formData, name);
  return v === null ? NaN : Math.round(v * 100_000);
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
 * The API doors' hourly budgets, on the same buckets, for the forms that do the same work (campaign S-18, 5 Oct 2026):
 * a requirement to many colleges and a colleague's invitation spend `fanout`, round results and offers (each tells the
 * students) spend `notice-write` — so the web is no way around POST /api/v1/recruiter/requirements and the rest. A
 * refusal is the form's error line, "Too many requests. Try again in about N minutes."
 */
async function spend(ctx: ActiveContext, bucket: "fanout" | "notice-write", allowance: { limit: number; windowMs: number }): Promise<void> {
  const gate = await consume(`${bucket}:${ctx.user.id}`, allowance.limit, allowance.windowMs);
  if (gate.allowed) return;
  const t = await getT();
  const h = retryHintKey(gate.retryAfterSeconds);
  throw new AccessError("refusal.tooManyRequests", "FORBIDDEN", { hint: t(h.key, h.vars) });
}

async function oneFile(formData: FormData, name: string): Promise<string | null> {
  const file = formData.get(name);
  if (!(file instanceof File) || file.size === 0) return null;
  const stored = await storeAttachments([file], { max: 1 });
  return stored[0]?.fileId ?? null;
}

/* ------------------------------------------------------------------ the cell */

export async function saveSettingsAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    await savePlacementSettings(ctx, parsed(placementSettingsSchema.safeParse({ seasonBatchYear: num(formData, "seasonBatchYear"), dreamRatio: num(formData, "dreamRatio"), allowGenderRule: formData.get("allowGenderRule") === "on" })));
    return "placement.settingsSaved";
  });
}

export async function addCompanyAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    const c = await addCompany(ctx, parsed(companySaveSchema.safeParse({ name: str(formData, "name"), identifier: str(formData, "identifier"), sectors: all(formData, "sectors"), pointOfContact: str(formData, "pointOfContact") })));
    return { key: "placement.companyAdded", vars: { name: c.name } };
  });
}

export async function verifyCompanyAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    const c = await verifyCompany(ctx, str(formData, "companyId"));
    return { key: "placement.companyVerified", vars: { name: c.name } };
  });
}

/** The cell that verified a company invites its first recruiter (TA-090); the toast is the colleagues' one, the same for any address. */
export async function inviteRecruiterAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    await spend(ctx, "fanout", FANOUT_BUDGET);
    const body = parsed(recruiterColleagueSchema.safeParse({ email: str(formData, "email") }));
    await inviteCompanyRecruiter(ctx, str(formData, "companyId"), body.email);
    return "placement.colleagueInvited";
  });
}

export async function acceptRequirementAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    await acceptRequirement(ctx, str(formData, "requirementId"));
    return "placement.requirementAccepted";
  });
}

function ruleFrom(formData: FormData) {
  return {
    cgpaMin: num(formData, "cgpaMin"),
    noLiveBacklogs: formData.get("noLiveBacklogs") === "on",
    programmeIds: all(formData, "programmeIds"),
    batchYear: num(formData, "batchYear"),
    genders: all(formData, "genders"),
  };
}

function roundsFrom(formData: FormData) {
  return all(formData, "roundKinds").map((kind, i) => ({ n: i + 1, kind, note: "", at: null }));
}

/** A new drive opens on its own page; a refusal keeps the whole form as typed, the box it is about marked. */
const DRIVE_FIELDS: FieldMap = { packageMinRupees: "packageMin", packageMaxRupees: "packageMax", "schedule.0.at": "firstAt", "schedule.0.label": "firstLabel" };
export async function openDriveAction(previous: FormState, formData: FormData): Promise<FormState> {
  let id = "";
  const t = await getT();
  const answer = await answerForm(
    previous,
    formData,
    async () => {
      const ctx = await requireApiUser();
      const at = str(formData, "firstAt");
      const input = parsed(
        driveSaveSchema.safeParse({
          companyId: str(formData, "companyId"),
          requirementId: null,
          kind: str(formData, "kind") || "ON_CAMPUS",
          title: str(formData, "title"),
          jd: str(formData, "jd"),
          packageMinRupees: lakh(formData, "packageMin"),
          packageMaxRupees: lakh(formData, "packageMax"),
          bond: str(formData, "bond"),
          rounds: roundsFrom(formData),
          schedule: at ? [{ label: str(formData, "firstLabel") || t("placement.scheduleVisit"), at: indiaInstantOfLocalInput(at) ?? "" }] : [],
          venues: str(formData, "venues"),
          rule: ruleFrom(formData),
          poolSchoolIds: all(formData, "poolSchoolIds"),
        }),
      );
      id = (await openDrive(ctx, input)).id;
      return null;
    },
    { revalidate: ["/placement"], fields: DRIVE_FIELDS },
  );
  if (!answer.ok) return answer;
  redirect(`/placement/drives/${id}?ok=${encodeURIComponent(t("placement.driveOpened"))}`);
}

export async function moveDriveAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    const status = str(formData, "status") as DriveStatus;
    await updateDrive(ctx, str(formData, "driveId"), parsed(driveUpdateSchema.safeParse({ status })));
    return { key: "placement.driveMoved", vars: { status } };
  });
}

export async function saveRuleAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    await updateDrive(ctx, str(formData, "driveId"), parsed(driveUpdateSchema.safeParse({ rule: ruleFrom(formData) })));
    return "placement.ruleSaved";
  });
}

export async function inviteAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    const r = await inviteEligible(ctx, str(formData, "driveId"));
    return { key: "placement.invited", vars: { told: r.told, eligible: r.eligible } };
  });
}

export async function remindAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    const r = await remindApplicants(ctx, str(formData, "driveId"));
    return { key: "placement.reminded", vars: { told: r.told } };
  });
}

/** A round's outcomes from the table: one select per candidate named `outcome_<membershipId>`, blank for "not this round". */
export async function resultsAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    const driveId = str(formData, "driveId");
    const results = [...formData.keys()]
      .filter((k) => k.startsWith("outcome_"))
      .map((k) => ({ studentMembershipId: k.slice("outcome_".length), outcome: str(formData, k), feedback: str(formData, `feedback_${k.slice("outcome_".length)}`) || null, feedbackShared: formData.get(`share_${k.slice("outcome_".length)}`) === "on" }))
      .filter((r) => r.outcome);
    const input = parsed(roundResultsSaveSchema.safeParse({ round: num(formData, "round"), results }));
    const actor = ctx.role === "RECRUITER" ? await recruiterActor(ctx, driveId) : await cellActor(ctx, driveId);
    await spend(ctx, "notice-write", NOTICE_WRITE_BUDGET);
    const r = await recordRoundResults(actor, input);
    return { key: "placement.resultsSaved", vars: { count: r.saved } };
  });
}

export async function offerAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    const driveId = str(formData, "driveId");
    // The door's own schema first (campaign S-19): a negative or absurd package skews the NIRF
    // median and the dream rule, and the letter is stored only for an offer that will be made.
    const input = parsed(offerSaveSchema.safeParse({ studentMembershipId: str(formData, "studentMembershipId"), packageRupees: lakh(formData, "package"), letterFileId: null, kind: str(formData, "kind") || undefined }));
    const actor = ctx.role === "RECRUITER" ? await recruiterActor(ctx, driveId) : await cellActor(ctx, driveId);
    // Far above the drive's top package (A3-journeys-18): refused under the package box, before the letter is stored,
    // until the recorder ticks "the figure is right"; then recorded, and the audit row says it was confirmed.
    const confirmedHigh = formData.get("confirmedHigh") === "on";
    if (!confirmedHigh && offerNeedsConfirm(input.packageRupees, actor.drive.packageMaxRupees)) {
      throw new RuleRefusal("placement.confirmHighOffer", 409, { offer: lakhOf(input.packageRupees), max: lakhOf(actor.drive.packageMaxRupees) }, "package");
    }
    await spend(ctx, "notice-write", NOTICE_WRITE_BUDGET);
    const storedFileId = await oneFile(formData, "letter");
    const o = await recordOffer(actor, { ...input, confirmedHigh }, { storedFileId });
    return { key: "placement.offerRecorded", vars: { name: o.studentName } };
  }, OFFER_FIELDS);
}
/** The library names the schema's field; the form's box is "package" (typed in lakh). */
const OFFER_FIELDS: FieldMap = { packageRupees: "package" };

export async function offerKindAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    const offerId = str(formData, "offerId");
    const input = parsed(offerKindSaveSchema.safeParse({ kind: str(formData, "kind"), packageRupees: str(formData, "package") ? lakh(formData, "package") : undefined, confirmedHigh: formData.get("confirmedHigh") === "on" }));
    const o = await setOfferKind(await cellActorForOffer(ctx, offerId), offerId, input.kind, input);
    return { key: "placement.offerKindSaved", vars: { name: o.studentName } };
  }, OFFER_FIELDS);
}

export async function joinedAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    const offerId = str(formData, "offerId");
    const actor = ctx.role === "RECRUITER" ? await recruiterActorForOffer(ctx, offerId) : await cellActorForOffer(ctx, offerId);
    // The door's schema, as the other forms here (TA-314); the library holds the day itself (TA-313).
    await recordJoined(actor, offerId, parsed(offerJoinedSchema.safeParse({ joinedOn: str(formData, "joinedOn") })).joinedOn);
    return "placement.joinedRecorded";
  });
}

export async function dreamAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    const on = str(formData, "on") === "1";
    await setDreamFlag(ctx, str(formData, "studentMembershipId"), on);
    return on ? "placement.dreamGranted" : "placement.dreamWithdrawn";
  });
}

export async function publishSeasonAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    const s = await publishSeason(ctx, parsed(seasonPublishSchema.safeParse({ batchYear: num(formData, "batchYear") })).batchYear);
    return { key: "placement.seasonPublished", vars: { batch: s.batchYear } };
  });
}

/* ------------------------------------------------------------- internships */

export async function decideInternshipAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    const approve = str(formData, "approve") === "1";
    await decideInternship(ctx, str(formData, "internshipId"), parsed(internshipDecideSchema.safeParse({ approve, facultyMembershipId: str(formData, "facultyMembershipId") || null, reason: str(formData, "reason") })));
    return approve ? "placement.internshipApproved" : "placement.internshipRefused";
  });
}

/** The rows of the marks by item as typed; a row left wholly blank is no item. */
function itemRows(formData: FormData) {
  const rows = Array.from({ length: Math.min(20, num(formData, "itemRows") ?? 0) }, (_, n) => ({ n, item: str(formData, `itemName${n}`), marks: num(formData, `itemMarks${n}`), outOf: num(formData, `itemOutOf${n}`) }));
  return rows.filter((x) => x.item !== "" || x.marks !== null || x.outOf !== null);
}

export async function evaluateInternshipAction(previous: FormState, formData: FormData): Promise<FormState> {
  const items = formData.has("itemRows") ? itemRows(formData) : null;
  // The schema names an item by its place among those typed; the form's boxes by their row.
  const fields: FieldMap = { "visit.on": "visitOn", "visit.note": "visitNote", itemName: "", ...Object.fromEntries((items ?? []).flatMap((x, at) => [[`itemMarks.${at}.item`, `itemName${x.n}`], [`itemMarks.${at}.marks`, `itemMarks${x.n}`], [`itemMarks.${at}.outOf`, `itemOutOf${x.n}`]])) };
  return run(previous, formData, async (ctx) => {
    const input = parsed(
      internshipEvaluateSchema.safeParse({
        ...(str(formData, "industryGrade") ? { industryGrade: str(formData, "industryGrade") } : {}),
        ...(num(formData, "vivaMarks") !== null ? { vivaMarks: num(formData, "vivaMarks") } : {}),
        ...(num(formData, "credits") !== null ? { credits: num(formData, "credits") } : {}),
        ...(formData.has("visitOn") ? { visit: { on: str(formData, "visitOn"), mode: str(formData, "visitMode"), note: str(formData, "visitNote") } } : {}),
        ...(formData.has("removeVisitAt") ? { removeVisit: { at: num(formData, "removeVisitAt"), on: str(formData, "removeVisitOn"), ...(str(formData, "removeVisitMode") ? { mode: str(formData, "removeVisitMode") } : {}) } } : {}),
        ...(formData.has("daysConfirmed") ? { daysConfirmed: num(formData, "daysConfirmed") } : {}),
        ...(items ? { itemMarks: items.map(({ item, marks, outOf }) => ({ item, marks, outOf })) } : {}),
        ...(formData.has("was") ? { was: readJson<unknown>(str(formData, "was"), {}) } : {}),
      }),
    );
    const v = await evaluateInternship(ctx, str(formData, "internshipId"), input);
    if (input.visit) return "placement.visitSaved";
    if (input.removeVisit) return "placement.visitRemoved";
    if (input.daysConfirmed !== undefined) return "placement.daysSaved";
    return v.status === "CREDITED" ? { key: "placement.internshipCredited", vars: { credits: v.credits ?? 0 } } : "placement.internshipEvaluated";
  }, fields);
}

/** Where and how an internship is done, as typed: blank says nothing, and a stipend of 0 says none. The contact only from a form that asks for it. */
function internshipDetailsOf(formData: FormData) {
  const stipend = num(formData, "stipend");
  const [role, phone, email] = [str(formData, "hostRole"), str(formData, "hostPhone"), str(formData, "hostEmail")];
  const name = str(formData, "hostName") || (role || phone || email ? str(formData, "supervisorName") : "");
  return {
    city: str(formData, "city") || null,
    mode: str(formData, "mode") || null,
    sector: str(formData, "sector") || null,
    stipendPaise: stipend === null ? null : Math.round(stipend * 100),
    ...(formData.has("contactAsked") ? { host: name || role || phone || email ? { name, role, phone, email } : null } : {}),
  };
}
const internshipFactsOf = (formData: FormData) => ({ companyName: str(formData, "companyName"), kind: str(formData, "kind"), from: str(formData, "from"), to: str(formData, "to"), hours: num(formData, "hours"), windowSemester: num(formData, "windowSemester"), supervisorName: str(formData, "supervisorName") });
const INTERNSHIP_FIELDS: FieldMap = { stipendPaise: "stipend", "host.name": "hostName", "host.role": "hostRole", "host.phone": "hostPhone", "host.email": "hostEmail" };

/** A correction, by the student of a proposal and by the cell or the HOD after it; the library says which. */
export async function editInternshipAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    await editInternship(ctx, str(formData, "internshipId"), parsed(internshipEditSchema.safeParse({ ...(formData.has("companyName") ? internshipFactsOf(formData) : {}), ...internshipDetailsOf(formData), ...(formData.has("companyId") ? { companyId: str(formData, "companyId") || null } : {}), ...(str(formData, "seen") ? { seen: str(formData, "seen") } : {}) })));
    return "placement.internCorrected";
  }, INTERNSHIP_FIELDS);
}

export async function extendInternshipAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    const v = await extendInternship(ctx, str(formData, "internshipId"), parsed(internshipExtendSchema.safeParse({ to: str(formData, "to"), ...(num(formData, "hours") !== null ? { hours: num(formData, "hours") } : {}) })));
    return { key: "placement.internExtended", vars: { date: isoToDisplayDate(v.to) } };
  });
}

export async function changeInternshipTeacherAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    await changeInternshipTeacher(ctx, str(formData, "internshipId"), parsed(internshipTeacherSchema.safeParse({ facultyMembershipId: str(formData, "facultyMembershipId") })));
    return "placement.internTeacherChanged";
  });
}

export async function cancelInternshipAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    const undo = str(formData, "undo") === "1";
    await cancelInternship(ctx, str(formData, "internshipId"), parsed(internshipCancelSchema.safeParse({ reason: str(formData, "reason"), undo })));
    return undo ? "placement.internRestored" : ctx.role === "STUDENT" ? "placement.internWithdrawn" : "placement.internCancelled";
  });
}

/* ---------------------------------------------------------------- projects */

export async function createProjectAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    await createProject(ctx, parsed(projectSaveSchema.safeParse({ title: str(formData, "title"), guideMembershipId: str(formData, "guideMembershipId"), studentMembershipIds: all(formData, "studentMembershipIds") })));
    return "placement.projectCreated";
  });
}

export async function changeProjectGuideAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    await changeProjectGuide(ctx, str(formData, "projectId"), { guideMembershipId: str(formData, "guideMembershipId") });
    return "placement.projectGuideChanged";
  });
}

export async function reviewProjectAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    await reviewProject(ctx, str(formData, "projectId"), parsed(projectReviewSchema.safeParse({ on: str(formData, "on"), note: str(formData, "note"), marks: num(formData, "marks"), final: formData.get("final") === "on" })));
    return "placement.projectReviewed";
  });
}

/* ------------------------------------------------------------------ student */

export async function saveProfileAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    const projects = lines(formData, "projects").map((title) => ({ title, note: "" }));
    await saveMyProfile(ctx, parsed(placementProfileSaveSchema.safeParse({ skills: lines(formData, "skills"), certifications: lines(formData, "certifications"), projects, optedOut: formData.get("optedOut") === "on", higherStudies: formData.get("higherStudies") === "on", entrepreneur: formData.get("entrepreneur") === "on" })));
    return "placement.profileSaved";
  });
}

export async function applyAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    if (formData.get("consent") !== "on") throw new RuleRefusal("placement.refuseNeedConsent", 422);
    const app = await applyToDrive(ctx, str(formData, "driveId"));
    return app.consentAt ? "placement.applied" : "placement.appliedAwaitsGuardian";
  });
}

export async function withdrawAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    await withdrawApplication(ctx, str(formData, "driveId"));
    return "placement.withdrawn";
  });
}

export async function answerOfferAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    const accept = str(formData, "accept") === "1";
    await answerOffer(ctx, str(formData, "offerId"), accept);
    return accept ? "placement.offerAccepted" : "placement.offerDeclined";
  });
}

export async function proposeInternshipAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    await proposeInternship(ctx, parsed(internshipProposeSchema.safeParse({ ...internshipFactsOf(formData), ...internshipDetailsOf(formData) })));
    return "placement.internshipProposed";
  }, INTERNSHIP_FIELDS);
}

export async function diaryAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    await addDiaryEntry(ctx, str(formData, "internshipId"), parsed(internshipDiarySchema.safeParse({ on: str(formData, "on"), hours: num(formData, "hours"), text: str(formData, "text") })));
    return "placement.diarySaved";
  });
}

export async function removeDiaryAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    await removeDiaryEntry(ctx, str(formData, "internshipId"), parsed(internshipDiarySchema.safeParse({ on: str(formData, "on"), hours: num(formData, "hours"), text: str(formData, "text") })));
    return "placement.diaryRemoved";
  });
}

export async function internshipFileAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    const typed = str(formData, "kind");
    const kind = typed === "DECLARATION" || typed === "CERTIFICATE" ? typed : "REPORT";
    const storedFileId = await oneFile(formData, "file");
    if (!storedFileId) throw new FormError();
    await attachInternshipFile(ctx, str(formData, "internshipId"), { kind, fileId: null }, { storedFileId });
    return kind === "REPORT" ? "placement.reportSaved" : kind === "CERTIFICATE" ? "placement.certificateSaved" : "placement.declarationSaved";
  });
}

/* ---------------------------------------------------------------- recruiter */

export async function registerCompanyAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    await registerCompany(ctx, parsed(companySaveSchema.safeParse({ name: str(formData, "name"), identifier: str(formData, "identifier"), sectors: all(formData, "sectors"), pointOfContact: str(formData, "pointOfContact") })));
    return "placement.companyRegistered";
  });
}

export async function addColleagueAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    await spend(ctx, "fanout", FANOUT_BUDGET);
    await addColleague(ctx, str(formData, "email"));
    return "placement.colleagueInvited";
  });
}

/** A guardian's consent to a minor's drive application, from /parent/placement (campaign S-6). */
export async function guardianConsentAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    await guardianConsentToApplication(ctx, str(formData, "applicationId"), str(formData, "childId"));
    return "placement.consentGiven";
  });
}

export async function answerInvitationAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    const accept = str(formData, "accept") === "1";
    await answerInvitation(ctx, str(formData, "companyId"), accept);
    return accept ? "placement.invitationAccepted" : "placement.invitationDeclined";
  });
}

export async function removeColleagueAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    await removeColleague(ctx, str(formData, "email"));
    return "placement.colleagueRemoved";
  });
}

export async function postRequirementAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    await spend(ctx, "fanout", FANOUT_BUDGET);
    const r = await postRequirement(
      ctx,
      parsed(
        requirementSaveSchema.safeParse({
          role: str(formData, "role"),
          packageRupees: lakh(formData, "package"),
          bond: str(formData, "bond"),
          locations: str(formData, "locations"),
          eligibilityAsked: ruleFrom(formData),
          rounds: all(formData, "roundKinds").map((kind) => ({ kind, note: "" })),
          datesProposed: str(formData, "datesProposed"),
          targetSchoolIds: all(formData, "targetSchoolIds"),
        }),
      ),
    );
    return { key: "placement.requirementSent", vars: { count: r.targetSchools.length } };
  });
}

export async function recruiterFeedbackAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    await recruiterFeedback(ctx, str(formData, "driveId"), parsed(recruiterFeedbackSchema.safeParse({ rating: num(formData, "rating"), feedback: str(formData, "feedback") })));
    return "placement.feedbackSaved";
  });
}

/* ------------------------------------------------------------------- alumni */

export async function mentorSlotAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    const at = str(formData, "startsAt");
    await offerMentorSlot(ctx, parsed(alumniMentorSlotSaveSchema.safeParse({ title: str(formData, "title"), startsAt: indiaInstantOfLocalInput(at) ?? "", minutes: num(formData, "minutes") ?? 30, meetingUrl: str(formData, "meetingUrl") })));
    return "placement.slotOffered";
  });
}

export async function closeMentorBookingAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    const outcome = str(formData, "outcome") === "MISSED" ? "MISSED" : "DELIVERED";
    const r = await closeBooking(ctx, str(formData, "bookingId"), outcome);
    if (!r.ok) throw new RuleRefusal(r.errorKey, 409, r.vars);
    return "placement.bookingClosed";
  });
}

export async function referralAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    await referOpening(ctx, parsed(alumniReferralSaveSchema.safeParse({ driveId: str(formData, "driveId") || null, companyName: str(formData, "companyName"), note: str(formData, "note") })));
    return "placement.referralSent";
  });
}

export async function companyLinkAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    const r = await linkMyCompany(ctx, parsed(alumniCompanyLinkSaveSchema.safeParse({ identifier: str(formData, "identifier") || null, role: str(formData, "role") })));
    return r.linked ? "placement.companyLinked" : "placement.companyUnlinked";
  });
}

export async function meetAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    const going = str(formData, "going") === "1";
    await registerForMeet(ctx, str(formData, "meetId"), going);
    return going ? "placement.meetRegistered" : "placement.meetCancelled";
  });
}

export async function giftAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    const amount = num(formData, "amount");
    await recordGift(ctx, parsed(alumniGiftSaveSchema.safeParse({ alumnusMembershipId: str(formData, "alumnusMembershipId"), kind: str(formData, "kind"), amountRupees: amount === null ? null : Math.round(amount), receiptRef: str(formData, "receiptRef"), note: str(formData, "note"), on: str(formData, "on") })));
    return "placement.giftRecorded";
  });
}

export async function createMeetAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx) => {
    await createMeet(ctx, parsed(alumniMeetSaveSchema.safeParse({ title: str(formData, "title"), on: str(formData, "on"), venue: str(formData, "venue"), note: str(formData, "note"), batchYear: num(formData, "batchYear") })));
    return "placement.meetCreated";
  });
}
