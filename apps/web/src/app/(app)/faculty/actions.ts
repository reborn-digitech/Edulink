"use server";

import { courseFileItemSaveSchema, coursePlanWeekSchema, internalComponentSaveSchema, lectureCancelSchema, lectureMarkSaveSchema, lectureTaughtSchema, mentoringGroupSaveSchema, mentoringNoteSaveSchema, singleClassSaveSchema } from "@edulink/contracts";
import { requireApiUser } from "@/lib/tenancy";
import { field, intField, runAction } from "@/lib/module-actions";
import { RuleRefusal } from "@/lib/rule-refusal";
import { addSingleClass, markLecture, removeSingleClass } from "@/lib/academics-attendance";
import { cancelLecture, restoreLecture, saveLectureTopic } from "@/lib/lecture-changes";
import { parseTimeOfDay } from "@/lib/school-day";
import { lockInternal, moderateComponent, releaseComponent, removeComponent, saveComponent, saveInternalMarks } from "@/lib/academics-assessment";
import { addCourseFileItem, reviewCourseFile, saveCoursePlan } from "@/lib/academics-coursefile";
import { addMentoringNote, saveMentoringGroup } from "@/lib/academics-mentoring";
import { discard, storeAttachments } from "@/lib/uploads";
import { answerForm, type FormDone } from "@/lib/form-action";
import type { FieldMap, FormState } from "@/lib/form-state";

/**
 * The faculty member's and the HOD's academics writes (4 October 2026):
 * a lecture's marks, internal components and marks, the countersign,
 * release and lock, the course file, mentoring. Who may make each is the
 * library's to decide. Only async functions are exported.
 */
const offeringPath = (form: FormData, tab: string) => `/faculty/offerings/${encodeURIComponent(field(form, "offeringId"))}?tab=${tab}`;

const lecturePath = (form: FormData) => `/faculty/lectures/${encodeURIComponent(field(form, "lectureId"))}`;
/** What was taught as the form says it, with what it was drawn with. */
const taughtOf = (form: FormData) => ({ topic: field(form, "topic") || null, classKind: field(form, "classKind"), was: { topic: field(form, "wasTopic") || null, classKind: field(form, "wasKind") } });
/** Somebody else wrote the topic meanwhile: theirs stands, and what was typed is said back, as the form is drawn afresh. */
const keptNote = (standing: string, form: FormData): Extract<FormDone, { note: unknown }>["note"] => (standing ? { key: "academics.topicKept", vars: { standing, typed: field(form, "topic") || "—" } } : { key: "academics.topicKeptEmpty", vars: { typed: field(form, "topic") || "—" } });

/** The register with its topic answers in place (29 Dec 2026): a refusal keeps the marks chosen and the words typed. */
export async function markLectureAction(previous: FormState, form: FormData): Promise<FormState> {
  return answerForm(
    previous,
    form,
    async () => {
      const entries = form
        .getAll("student")
        .map(String)
        .map((id) => ({ studentMembershipId: id, status: field(form, `mark:${id}`) || "PRESENT" }));
      const r = await markLecture(await requireApiUser(), field(form, "lectureId"), lectureMarkSaveSchema.parse({ clientId: field(form, "clientId"), entries, ...(form.has("wasKind") ? { taught: taughtOf(form) } : {}) }));
      if (r.topicKept !== undefined) return { key: r.closedKept ? "academics.lectureMarkedClosed" : "academics.lectureMarked", note: keptNote(r.topicKept, form) };
      return r.closedKept ? { note: { key: "academics.lectureMarkedClosed" } } : "academics.lectureMarked";
    },
    { revalidate: [lecturePath(form)] },
  );
}

export async function lectureTopicAction(previous: FormState, form: FormData): Promise<FormState> {
  return answerForm(
    previous,
    form,
    async () => {
      const r = await saveLectureTopic(await requireApiUser(), field(form, "lectureId"), lectureTaughtSchema.parse(taughtOf(form)));
      return r.topicKept === undefined ? "academics.topicSaved" : { note: keptNote(r.topicKept, form) };
    },
    { revalidate: [lecturePath(form)] },
  );
}

export async function cancelLectureAction(previous: FormState, form: FormData): Promise<FormState> {
  return answerForm(
    previous,
    form,
    async () => {
      await cancelLecture(await requireApiUser(), field(form, "lectureId"), lectureCancelSchema.parse({ reason: field(form, "reason") }));
      return "academics.classNotHeldSaved";
    },
    { revalidate: [lecturePath(form)] },
  );
}

export async function restoreLectureAction(form: FormData): Promise<void> {
  await runAction(lecturePath(form), async () => {
    await restoreLecture(await requireApiUser(), field(form, "lectureId"));
    return "academics.classBackSaved";
  });
}

/** This, the plan, a resource, the review and the mentor's notes and groups answer in place (23 Dec 2026): a refusal stands at its box and what was typed stays. */
export async function addSingleClassAction(previous: FormState, form: FormData): Promise<FormState> {
  return answerForm(
    previous,
    form,
    async () => {
      const ctx = await requireApiUser();
      const startMinute = parseTimeOfDay(field(form, "from"));
      const endMinute = parseTimeOfDay(field(form, "to"));
      if (startMinute !== null && endMinute !== null && endMinute <= startMinute) throw new RuleRefusal("academics.refuseSingleOrder", 422, undefined, "to");
      await addSingleClass(ctx, singleClassSaveSchema.parse({ offeringId: field(form, "offeringId"), dateKey: field(form, "dateKey"), startMinute, endMinute, classKind: field(form, "classKind"), roomId: field(form, "roomId") || null, labBatchId: field(form, "labBatchId") || null }));
      return "academics.singleAdded";
    },
    { revalidate: [offeringPath(form, "attendance")], fields: { startMinute: "from", endMinute: "to" } },
  );
}

export async function removeSingleClassAction(form: FormData): Promise<void> {
  await runAction(offeringPath(form, "attendance"), async () => {
    await removeSingleClass(await requireApiUser(), field(form, "lectureId"));
    return "academics.singleRemoved";
  });
}

/** Internal marks answer in place (A3-journeys-27): a weight over the internal maximum stays typed and is said under the weight. */
export async function saveComponentAction(previous: FormState, form: FormData): Promise<FormState> {
  return answerForm(
    previous,
    form,
    async () => {
      const coCodes = field(form, "coCodes").split(/[\s,]+/).map((x) => x.trim().toUpperCase()).filter(Boolean);
      await saveComponent(await requireApiUser(), field(form, "offeringId"), internalComponentSaveSchema.parse({ id: field(form, "id") || undefined, name: field(form, "name"), kind: field(form, "kind"), maxMarks: intField(form, "maxMarks"), weight: intField(form, "weight"), coCodes, ...(form.has("partKey") ? { partKey: field(form, "partKey") || null } : {}) }));
      return "academics.componentSaved";
    },
    { revalidate: [offeringPath(form, "marks")] },
  );
}

/** An internal test put there by mistake, taken off while nobody has a mark in it. */
export async function removeComponentAction(previous: FormState, form: FormData): Promise<FormState> {
  return answerForm(previous, form, async () => {
    await removeComponent(await requireApiUser(), field(form, "componentId"));
    return "academics.entryRemoved";
  }, { revalidate: [offeringPath(form, "marks")] });
}

/** One component's marks from the grid ("mark:<membershipId>", blank skipped, "AB" absent) or a pasted sheet. */
export async function saveMarksAction(previous: FormState, form: FormData): Promise<FormState> {
  const fields: FieldMap = { entries: "" };
  return answerForm(previous, form, async () => {
    const ctx = await requireApiUser();
    const sheet = field(form, "sheet");
    if (sheet) {
      const r = await saveInternalMarks(ctx, field(form, "offeringId"), { componentId: field(form, "componentId"), sheet });
      // A roll number two divisions share is said as such (TA-055): the student code names one student.
      if (r.skipped.some((s) => s.reason === "AMBIGUOUS_STUDENT")) throw new RuleRefusal("academics.sheetAmbiguous", 422, { saved: r.saved, skipped: r.skipped.length }, "sheet");
      if (r.skipped.length) throw new RuleRefusal("academics.sheetSkipped", 422, { saved: r.saved, skipped: r.skipped.length }, "sheet");
      return "academics.marksSaved";
    }
    const entries: { studentMembershipId: string; marks: number | null; typed?: string }[] = [];
    for (const [k, v] of form.entries()) {
      if (!k.startsWith("mark:")) continue;
      const raw = String(v).trim();
      if (!raw) continue;
      if (/^ab$/i.test(raw)) entries.push({ studentMembershipId: k.slice(5), marks: null });
      else if (/^\d+(\.\d)?$/.test(raw)) entries.push({ studentMembershipId: k.slice(5), marks: Number(raw) });
      // Refused by saveInternalMarks, which knows the student's name.
      else entries.push({ studentMembershipId: k.slice(5), marks: null, typed: raw.slice(0, 10) });
    }
    if (!entries.length) return "academics.marksSaved";
    entries.forEach((e, i) => (fields[`entries.${i}.marks`] = `mark:${e.studentMembershipId}`));
    await saveInternalMarks(ctx, field(form, "offeringId"), { componentId: field(form, "componentId"), entries });
    return "academics.marksSaved";
  }, { revalidate: [offeringPath(form, "marks")], fields });
}

export async function moderateAction(form: FormData): Promise<void> {
  await runAction(offeringPath(form, "marks"), async () => {
    await moderateComponent(await requireApiUser(), field(form, "componentId"));
    return "academics.moderated";
  });
}

export async function releaseAction(form: FormData): Promise<void> {
  await runAction(offeringPath(form, "marks"), async () => {
    await releaseComponent(await requireApiUser(), field(form, "componentId"));
    return "academics.released";
  });
}

export async function lockAction(form: FormData): Promise<void> {
  await runAction(offeringPath(form, "marks"), async () => {
    await lockInternal(await requireApiUser(), field(form, "offeringId"));
    return "academics.locked";
  });
}

/** The plan as lines "week | topic | CO1 CO2 | taught on (20/07/2026, 2026-07-20 or blank)". */
export async function savePlanAction(previous: FormState, form: FormData): Promise<FormState> {
  return answerForm(previous, form, async () => {
    const plan = field(form, "plan")
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean)
      .map((l) => {
        const [week = "", topic = "", cos = "", taught = ""] = l.split("|").map((x) => x.trim());
        if (!/^\d{1,2}$/.test(week) || !topic) throw new RuleRefusal("academics.refusePlanLine", 422, { line: l.slice(0, 40) }, "plan");
        // A taught day written the way days are written here (15/07/2026) is read as that day (TA-062).
        const dmy = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(taught);
        const taughtOn = dmy ? `${dmy[3]}-${dmy[2]!.padStart(2, "0")}-${dmy[1]!.padStart(2, "0")}` : taught || null;
        const parsed = coursePlanWeekSchema.safeParse({ week: Number(week), topic, coCodes: cos.split(/[\s,]+/).map((x) => x.toUpperCase()).filter(Boolean), taughtOn });
        // Held to the door's contract (TA-062): a week the reader would drop is refused here, naming its line.
        if (!parsed.success) throw new RuleRefusal("academics.refusePlanWeek", 422, { week }, "plan");
        return parsed.data;
      });
    await saveCoursePlan(await requireApiUser(), field(form, "offeringId"), { plan });
    return "academics.planSaved";
  }, { revalidate: [offeringPath(form, "file")] });
}

/** A resource: a file picked on the page (stored here, removed again if the write is refused) or a link. */
export async function addItemAction(previous: FormState, form: FormData): Promise<FormState> {
  return answerForm(previous, form, async () => {
    const ctx = await requireApiUser();
    const files = form.getAll("file").filter((f): f is File => f instanceof File && f.size > 0);
    const stored = files.length ? await storeAttachments(files, { max: 1 }) : [];
    try {
      const input = courseFileItemSaveSchema.parse({ kind: field(form, "kind"), title: field(form, "title"), url: field(form, "url") || null, fileId: null, coCodes: field(form, "coCodes").split(/[\s,]+/).map((x) => x.toUpperCase()).filter(Boolean) });
      await addCourseFileItem(ctx, field(form, "offeringId"), input, { fileId: stored[0]?.fileId ?? null });
    } catch (e) {
      await discard(stored.map((s) => s.fileId));
      throw e;
    }
    return "academics.itemAdded";
  }, { revalidate: [offeringPath(form, "file")] });
}

export async function reviewAction(previous: FormState, form: FormData): Promise<FormState> {
  return answerForm(previous, form, async () => {
    await reviewCourseFile(await requireApiUser(), field(form, "offeringId"), field(form, "note"));
    return "academics.reviewed";
  }, { revalidate: [offeringPath(form, "file")] });
}

export async function mentoringNoteAction(previous: FormState, form: FormData): Promise<FormState> {
  return answerForm(previous, form, async () => {
    await addMentoringNote(await requireApiUser(), mentoringNoteSaveSchema.parse({ groupId: field(form, "groupId"), studentMembershipId: field(form, "studentMembershipId"), note: field(form, "note"), flag: field(form, "flag") || "NONE" }));
    return "academics.noteSaved";
  }, { revalidate: ["/faculty/mentoring"] });
}

export async function mentoringGroupAction(previous: FormState, form: FormData): Promise<FormState> {
  return answerForm(previous, form, async () => {
    await saveMentoringGroup(await requireApiUser(), mentoringGroupSaveSchema.parse({ id: field(form, "id") || undefined, termId: field(form, "termId"), facultyMembershipId: field(form, "facultyMembershipId"), name: field(form, "name"), studentMembershipIds: form.getAll("studentMembershipId").map(String) }));
    return "academics.groupSaved";
  }, { revalidate: ["/faculty/mentoring"], fields: { studentMembershipIds: "" } });
}
