"use server";

import {
  academicEntryRemoveSchema,
  academicsSettingsSchema,
  attainmentRulesSchema,
  condonationDecideSchema,
  courseMappingSaveSchema,
  courseSaveSchema,
  departmentSaveSchema,
  divisionSaveSchema,
  lateRegistrationAskSchema,
  offeringSaveSchema,
  programmeOutcomesSaveSchema,
  programmeSaveSchema,
  programmeSeatsSaveSchema,
  REGISTRATION_LEFT_REASONS,
  registrationSaveSchema,
  RESULT_CLASSES,
  roomSaveSchema,
  schemeSaveSchema,
  seatEntriesSaveSchema,
  seatSaveSchema,
  termSaveSchema,
  timetableSlotSaveSchema,
} from "@edulink/contracts";
import { requireApiUser } from "@/lib/tenancy";
import { field, intField, runAction } from "@/lib/module-actions";
import { RuleRefusal } from "@/lib/rule-refusal";
import { answerForm } from "@/lib/form-action";
import { getT } from "@/lib/i18n/server";
import { PLAN_FIELDS, planFromForm } from "@/lib/marks-plan-posted";
import type { FieldMap, FormState } from "@/lib/form-state";
import { AccessError } from "@/lib/access-error";
import {
  academicsStructure,
  assertExitCreditsRise,
  createDivision,
  removeTimetableSlot,
  saveAcademicsSettings,
  saveAttainmentRules,
  saveCourse,
  saveCourseMapping,
  saveDepartment,
  saveOffering,
  saveProgramme,
  saveProgrammeIntake,
  saveProgrammeOutcomes,
  saveRoom,
  saveScheme,
  saveSeat,
  saveSeatEntries,
  saveTerm,
  saveTimetableSlot,
  setFacultyDepartment,
  setLectureSubstitute,
  typedIntake,
} from "@/lib/academics";
import { closeProgramme, removeUnused } from "@/lib/academics-remove";
import { askLateRegistration, decideLateRegistration, saveRegistration } from "@/lib/academics-registration";
import { decideCondonation } from "@/lib/academics-attendance";

/**
 * The college office's academics writes (4 October 2026). Who may make each
 * is the library's to decide; this file reads the form, checks its shape
 * with the contract the API uses, and goes back with the outcome. Only async
 * functions are exported (tests/use-server-exports).
 */
/** A term, a room and a scheme go by their name and have no code: the refusal of one already in use belongs to that box. */
const NAME_TAKEN: FieldMap = { "academics.refuseCodeTaken": "name" };
const orNull = (v: string) => (v ? v : null);
const intOrNull = (form: FormData, name: string) => {
  const v = field(form, name);
  return v ? Number.parseInt(v, 10) : null;
};

/** "CO1 | Explain …" lines, one outcome each ("|", ":" or a tab between code and text). */
async function outcomesOf(text: string): Promise<{ code: string; text: string }[]> {
  return text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => {
      const m = /^([A-Za-z]{1,4}\d{1,2})\s*[|:\t-]\s*(.+)$/.exec(l);
      if (!m) throw new RuleRefusal("academics.refuseOutcomeLine", 422, { line: l.slice(0, 40) }, "outcomes");
      return { code: m[1]!.toUpperCase(), text: m[2]!.trim() };
    });
}

export async function saveSettingsAction(previous: FormState, form: FormData): Promise<FormState> {
  return answerForm(previous, form, async () => {
    // The save schema refuses fewest above most with no sentence of its own; the library has one.
    await saveAcademicsSettings(await requireApiUser(), academicsSettingsSchema.parse({ loadMinHours: intField(form, "loadMinHours"), loadMaxHours: intField(form, "loadMaxHours"), studentsPerFaculty: intField(form, "studentsPerFaculty"), menteesPerMentor: intField(form, "menteesPerMentor"), shortageBars: field(form, "shortageBars") || undefined }));
    return "academics.saved";
  }, { revalidate: ["/admin/academics"] });
}

export async function saveDepartmentAction(previous: FormState, form: FormData): Promise<FormState> {
  return answerForm(previous, form, async () => {
    await saveDepartment(await requireApiUser(), departmentSaveSchema.parse({ id: field(form, "id") || undefined, code: field(form, "code"), name: field(form, "name"), hodMembershipId: orNull(field(form, "hodMembershipId")), condoneFloorPercent: intField(form, "condoneFloorPercent") || 65 }));
    return "academics.saved";
  }, { revalidate: ["/admin/academics"] });
}

export async function setFacultyDepartmentAction(previous: FormState, form: FormData): Promise<FormState> {
  return answerForm(previous, form, async () => {
    await setFacultyDepartment(await requireApiUser(), { membershipId: field(form, "membershipId"), departmentId: orNull(field(form, "departmentId")) });
    return "academics.saved";
  }, { revalidate: ["/admin/academics"] });
}

/** The exits a form names, each with the credits typed for it: none is worked out here, the university's scheme decides them. */
function exitsOf(form: FormData): { afterYear: number; award: string; credits: number; extraCredits: number }[] {
  return ["1", "2", "3", "4"].flatMap((y) => {
    const award = field(form, `exit${y}`);
    if (!award) return [];
    const blank = [`exitCredits${y}`, `exitExtra${y}`].find((name) => !field(form, name));
    if (blank) throw new RuleRefusal("academics.refuseExitCredits", 422, { year: y }, blank);
    return [{ afterYear: Number(y), award, credits: Number(field(form, `exitCredits${y}`)), extraCredits: Number(field(form, `exitExtra${y}`)) }];
  });
}

/** The box a refusal about one exit belongs to: the schema and the library count the exits from 0, the form names them by their year. */
function exitBoxes(form: FormData): FieldMap {
  const years = ["1", "2", "3", "4"].filter((y) => field(form, `exit${y}`));
  return Object.fromEntries(years.flatMap((y, i) => [[`exitPoints.${i}.credits`, `exitCredits${y}`], [`exitPoints.${i}.extraCredits`, `exitExtra${y}`]]));
}

export async function saveProgrammeAction(previous: FormState, form: FormData): Promise<FormState> {
  return answerForm(previous, form, async () => {
    const exits = exitsOf(form);
    const threshold = field(form, "attendanceThreshold");
    await saveProgramme(await requireApiUser(), programmeSaveSchema.parse({ id: field(form, "id") || undefined, departmentId: field(form, "departmentId"), code: field(form, "code"), name: field(form, "name"), level: field(form, "level"), durationYears: intField(form, "durationYears"), intake: intField(form, "intake"), regulator: field(form, "regulator") || undefined, stream: field(form, "stream") || undefined, attendanceThreshold: threshold ? Number(threshold) : undefined, exitPoints: exits, maxYears: intOrNull(form, "maxYears") ?? undefined, months: intOrNull(form, "months") ?? undefined }));
    return "academics.saved";
  }, { revalidate: ["/admin/academics/programmes"], fields: exitBoxes(form) });
}

/** An existing programme's exits and their credits; everything else the programme holds is sent back as it is, its seats as typed and not as a letter gives them. */
export async function saveProgrammeExitsAction(previous: FormState, form: FormData): Promise<FormState> {
  return answerForm(previous, form, async () => {
    const ctx = await requireApiUser();
    const p = (await academicsStructure(ctx)).programmes.find((x) => x.id === field(form, "id"));
    if (!p) throw new AccessError("access.entryNotFound", "NOT_FOUND");
    // The form offers years 1 to 4 within the programme's length; an exit after a later year is kept as it stands.
    const exitPoints = [...exitsOf(form), ...p.exitPoints.filter((e) => e.afterYear > 4)];
    // Asked here as well: the library lets exits through that are as they were stored, and this form is where they are put right.
    assertExitCreditsRise(exitPoints);
    await saveProgramme(ctx, programmeSaveSchema.parse({ id: p.id, departmentId: p.departmentId, code: p.code, name: p.name, level: p.level, durationYears: p.durationYears, intake: await typedIntake(ctx, p.id), regulator: p.regulator, attendanceThreshold: p.attendanceThreshold, exitPoints }));
    return "academics.saved";
  }, { revalidate: ["/admin/academics/programmes"], fields: exitBoxes(form) });
}

/** An existing programme's code, name, level, years and department; everything else it holds is sent back as it is. */
export async function saveProgrammeBasicsAction(previous: FormState, form: FormData): Promise<FormState> {
  return answerForm(previous, form, async () => {
    const ctx = await requireApiUser();
    const p = (await academicsStructure(ctx)).programmes.find((x) => x.id === field(form, "id"));
    if (!p) throw new AccessError("access.entryNotFound", "NOT_FOUND");
    // The exits stand in a form of their own on this row: which of them is in the way of the years typed is said at the years.
    const durationYears = intField(form, "durationYears");
    const past = durationYears > 0 ? p.exitPoints.map((e) => e.afterYear).filter((y) => y > durationYears).sort((a, b) => a - b) : [];
    if (past.length) throw new RuleRefusal(past.length === 1 ? "academics.refuseYearsUnderExitOne" : "academics.refuseYearsUnderExit", 422, { years: past.join(", ") }, "durationYears");
    await saveProgramme(ctx, programmeSaveSchema.parse({ id: p.id, departmentId: field(form, "departmentId"), code: field(form, "code"), name: field(form, "name"), level: field(form, "level"), durationYears, ...(form.has("months") ? { months: intOrNull(form, "months") } : {}), intake: await typedIntake(ctx, p.id), regulator: p.regulator, attendanceThreshold: p.attendanceThreshold, exitPoints: p.exitPoints }));
    return "academics.saved";
  }, { revalidate: ["/admin/academics/programmes"] });
}

/** What the yearly national return asks of an existing programme; an answer left empty is taken away, and everything else it holds is sent back as it is. */
export async function saveProgrammeReturnAction(previous: FormState, form: FormData): Promise<FormState> {
  return answerForm(previous, form, async () => {
    const ctx = await requireApiUser();
    const p = (await academicsStructure(ctx)).programmes.find((x) => x.id === field(form, "id"));
    if (!p) throw new AccessError("access.entryNotFound", "NOT_FOUND");
    const facts = { startYear: intOrNull(form, "startYear"), mode: orNull(field(form, "mode")), examSystem: orNull(field(form, "examSystem")), admissionBasis: orNull(field(form, "admissionBasis")), languages: { teaching: form.getAll("teaching").map(String), examination: form.getAll("examination").map(String) } };
    await saveProgramme(ctx, programmeSaveSchema.parse({ id: p.id, departmentId: p.departmentId, code: p.code, name: p.name, level: p.level, durationYears: p.durationYears, intake: await typedIntake(ctx, p.id), regulator: p.regulator, attendanceThreshold: p.attendanceThreshold, exitPoints: p.exitPoints, ...facts }));
    return "academics.saved";
  }, { revalidate: ["/admin/academics/programmes"] });
}

/** A programme closed, or a closed one opened again. Answered in place: the row stands far below the top of a long page. */
export async function closeProgrammeAction(previous: FormState, form: FormData): Promise<FormState> {
  return answerForm(previous, form, async () => {
    const closed = field(form, "closed") === "1";
    await closeProgramme(await requireApiUser(), field(form, "programmeId"), closed);
    return closed ? "academics.programmeClosed" : "academics.programmeOpened";
  }, { revalidate: ["/admin/academics/programmes"] });
}

/** An entry made by mistake taken off, from the list it stands on, and answered there. */
export async function removeEntryAction(previous: FormState, form: FormData): Promise<FormState> {
  const back = field(form, "back");
  return answerForm(previous, form, async () => {
    await removeUnused(await requireApiUser(), academicEntryRemoveSchema.parse({ kind: field(form, "kind"), id: field(form, "id") }));
    return "academics.entryRemoved";
  }, { revalidate: [back.startsWith("/admin/academics/") || back === "/hod" ? back : "/admin/academics"] });
}

/** The box a refusal about one year's seats belongs to, as `exitBoxes`. */
function seatBoxes(form: FormData): FieldMap {
  const years = form.getAll("year").map(String).filter((y) => field(form, `seats${y}`));
  return Object.fromEntries(years.flatMap((y, i) => ["seats", "letter", "letterOn"].map((part) => [`years.${i}.${part}`, `${part}${y}`])));
}

/** An existing programme's most years from admission; left empty, none. Everything else the programme holds is sent back as it is. */
export async function saveProgrammeYearsAction(previous: FormState, form: FormData): Promise<FormState> {
  return answerForm(previous, form, async () => {
    const ctx = await requireApiUser();
    const p = (await academicsStructure(ctx)).programmes.find((x) => x.id === field(form, "id"));
    if (!p) throw new AccessError("access.entryNotFound", "NOT_FOUND");
    await saveProgramme(ctx, programmeSaveSchema.parse({ id: p.id, departmentId: p.departmentId, code: p.code, name: p.name, level: p.level, durationYears: p.durationYears, intake: await typedIntake(ctx, p.id), regulator: p.regulator, attendanceThreshold: p.attendanceThreshold, exitPoints: p.exitPoints, maxYears: intOrNull(form, "maxYears") }));
    return "academics.saved";
  }, { revalidate: ["/admin/academics/programmes"] });
}

/** An existing programme's seats, a line for each year with the letter that approved them; a year left blank is not typed. */
export async function saveProgrammeIntakeAction(previous: FormState, form: FormData): Promise<FormState> {
  return answerForm(previous, form, async () => {
    const years = form.getAll("year").map(String).flatMap((y) => {
      const seats = field(form, `seats${y}`);
      const letter = field(form, `letter${y}`) || null;
      const letterOn = field(form, `letterOn${y}`) || null;
      // A letter with no number of seats beside it is not dropped unsaid.
      if (!seats && (letter || letterOn)) throw new RuleRefusal("academics.refuseSeatsBlank", 422, { year: y }, `seats${y}`);
      return seats ? [{ year: Number(y), seats: Number(seats), letter, letterOn }] : [];
    });
    await saveProgrammeIntake(await requireApiUser(), programmeSeatsSaveSchema.parse({ programmeId: field(form, "programmeId"), years }));
    return "academics.saved";
  }, { revalidate: ["/admin/academics/programmes"], fields: seatBoxes(form) });
}

/**
 * An existing programme's regulator corrected (the owner's decision on TA-538, 14 Nov 2026): everything else the
 * programme holds is sent back as it is, and the threshold is the one the form showed (left blank, the regulator's).
 */
export async function saveProgrammeRegulatorAction(previous: FormState, form: FormData): Promise<FormState> {
  return answerForm(previous, form, async () => {
    const ctx = await requireApiUser();
    const p = (await academicsStructure(ctx)).programmes.find((x) => x.id === field(form, "id"));
    if (!p) throw new AccessError("access.entryNotFound", "NOT_FOUND");
    const threshold = field(form, "attendanceThreshold");
    await saveProgramme(ctx, programmeSaveSchema.parse({ id: p.id, departmentId: p.departmentId, code: p.code, name: p.name, level: p.level, durationYears: p.durationYears, intake: await typedIntake(ctx, p.id), regulator: field(form, "regulator") || undefined, attendanceThreshold: threshold ? Number(threshold) : undefined, exitPoints: p.exitPoints }));
    return "academics.saved";
  }, { revalidate: ["/admin/academics/programmes"] });
}

export async function saveOutcomesAction(previous: FormState, form: FormData): Promise<FormState> {
  return answerForm(previous, form, async () => {
    await saveProgrammeOutcomes(await requireApiUser(), programmeOutcomesSaveSchema.parse({ programmeId: field(form, "programmeId"), outcomes: await outcomesOf(field(form, "outcomes")) }));
    return "academics.saved";
  }, { revalidate: ["/admin/academics/programmes"] });
}

/** The scheme's own numbers: a part left empty has no pass mark of its own (0), a class left empty is not given. A form without the fields sends none. */
function ownNumbers(form: FormData) {
  if (!form.has("minInternalPercent")) return {};
  return {
    minInternalPercent: intField(form, "minInternalPercent"),
    minExternalPercent: intField(form, "minExternalPercent"),
    graceMaxPerCourse: Number(field(form, "graceMaxPerCourse")),
    graceMaxPerSession: Number(field(form, "graceMaxPerSession")),
    classBands: RESULT_CLASSES.filter((cls) => field(form, `class${cls}`)).map((cls) => ({ cls, minSgpa: Number(field(form, `class${cls}`)) })),
  };
}

/** What the class and the finish are worked out from (EXAM-04). A form without the fields sends none; the percentages go only with a class by marks. */
function marksRules(form: FormData) {
  if (!form.has("classBy")) return {};
  const classBy = field(form, "classBy");
  if (classBy !== "PERCENT") return { classBy, finishBy: field(form, "finishBy") };
  const percentBands = RESULT_CLASSES.filter((cls) => field(form, `percent${cls}`)).map((cls) => ({ cls, minPercent: Number(field(form, `percent${cls}`)) }));
  return { classBy, finishBy: field(form, "finishBy"), percentBands, subjectDistinctionPercent: intOrNull(form, "subjectDistinctionPercent") ?? undefined };
}

/** The box a refusal about one of the scheme's figures belongs to: the schema and the library keep them under `passingRules`. */
function schemeBoxes(form: FormData): FieldMap {
  const bands = RESULT_CLASSES.filter((cls) => field(form, `class${cls}`));
  return {
    ...Object.fromEntries([...form.keys()].map((name) => [`passingRules.${name}`, name])),
    ...Object.fromEntries(bands.map((cls, i) => [`passingRules.classBands.${i}.minSgpa`, `class${cls}`])),
    ...Object.fromEntries(RESULT_CLASSES.filter((cls) => field(form, `percent${cls}`)).map((cls, i) => [`passingRules.percentBands.${i}.minPercent`, `percent${cls}`])),
    "passingRules.percentBands": `percent${RESULT_CLASSES[0]}`,
    ...NAME_TAKEN,
    "academics.refuseCreditRange": "minTermCredits",
    "academics.refuseInternalMaxLocked": "internalMax",
  };
}

/** The grading table as lines "O 10 90" — grade, points, lowest percentage. */
export async function saveSchemeAction(previous: FormState, form: FormData): Promise<FormState> {
  return answerForm(previous, form, async () => {
    const gradingTable = field(form, "gradingTable")
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean)
      .map((l) => {
        const [grade, points, minPercent] = l.split(/[\s,|]+/);
        return { grade, points: Number(points), minPercent: Number(minPercent) };
      });
    await saveScheme(
      await requireApiUser(),
      schemeSaveSchema.parse({
        id: field(form, "id") || undefined,
        programmeId: field(form, "programmeId"),
        name: field(form, "name"),
        effectiveYear: intField(form, "effectiveYear"),
        gradingTable,
        passingRules: { minPercentPerCourse: intField(form, "minPercentPerCourse"), atktLimit: intField(form, "atktLimit"), totalCredits: intField(form, "totalCredits"), internalMax: intField(form, "internalMax"), externalMax: intField(form, "externalMax"), minTermCredits: intField(form, "minTermCredits"), maxTermCredits: intField(form, "maxTermCredits"), ...ownNumbers(form), ...marksRules(form) },
      }),
    );
    return "academics.saved";
  }, { revalidate: ["/admin/academics/programmes"], fields: schemeBoxes(form) });
}

/** How a scheme's courses work out attainment; an empty share for the final examination leaves it uncounted. */
export async function saveAttainmentRulesAction(previous: FormState, form: FormData): Promise<FormState> {
  return answerForm(previous, form, async () => {
    await saveAttainmentRules(await requireApiUser(), field(form, "id"), attainmentRulesSchema.parse({ finalPercent: intOrNull(form, "finalPercent"), targetPercent: intField(form, "targetPercent"), level3: intField(form, "level3"), level2: intField(form, "level2"), level1: intField(form, "level1"), surveyPercent: intField(form, "surveyPercent") }));
    return "academics.saved";
  }, { revalidate: ["/admin/academics/programmes"] });
}

export async function saveCourseAction(previous: FormState, form: FormData): Promise<FormState> {
  return answerForm(previous, form, async () => {
    await saveCourse(await requireApiUser(), courseSaveSchema.parse({ id: field(form, "id") || undefined, schemeId: field(form, "schemeId"), code: field(form, "code"), name: field(form, "name"), semester: intField(form, "semester"), creditsL: intField(form, "creditsL"), creditsT: intField(form, "creditsT"), creditsP: intField(form, "creditsP"), kind: field(form, "kind"), outcomes: await outcomesOf(field(form, "outcomes")), noCredit: field(form, "noCredit") ? true : undefined }));
    return "academics.saved";
  }, { revalidate: ["/admin/academics/programmes"] });
}

/** A course's own table of marks, or its way back to the scheme's (EXAM-01), and the other courses ticked to take the same. Everything else the course holds is sent back as it is. */
export async function saveCourseMarksAction(previous: FormState, form: FormData): Promise<FormState> {
  return answerForm(previous, form, async () => {
    const ctx = await requireApiUser();
    const k = (await academicsStructure(ctx)).courses.find((x) => x.id === field(form, "courseId"));
    if (!k) throw new AccessError("access.entryNotFound", "NOT_FOUND");
    await saveCourse(ctx, courseSaveSchema.parse({ id: k.id, schemeId: k.schemeId, code: k.code, name: k.name, semester: k.semester, creditsL: k.creditsL, creditsT: k.creditsT, creditsP: k.creditsP, kind: k.kind, outcomes: k.outcomes, marksPlan: planFromForm(form), copyTo: form.getAll("copyTo").map(String) }));
    return "academics.saved";
  }, { revalidate: ["/admin/academics/programmes"], fields: PLAN_FIELDS });
}

/** A course's articulation matrix as lines "CO1 PO2 3" — course outcome, programme outcome, strength 1–3. */
export async function saveMappingAction(previous: FormState, form: FormData): Promise<FormState> {
  return answerForm(previous, form, async () => {
    const rows = field(form, "mapping")
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean)
      .map((l) => {
        const [coCode = "", poCode = "", level = ""] = l.split(/[\s,|]+/);
        if (!/^[1-3]$/.test(level)) throw new RuleRefusal("academics.refuseMappingLine", 422, { line: l.slice(0, 40) }, "mapping");
        return { coCode: coCode.toUpperCase(), poCode: poCode.toUpperCase(), level: Number(level) };
      });
    await saveCourseMapping(await requireApiUser(), field(form, "courseId"), courseMappingSaveSchema.parse({ rows }));
    return "academics.saved";
  }, { revalidate: ["/admin/academics/programmes"], fields: { rows: "mapping" } });
}

/** The term form answers in place (A3-journeys-27): a refusal keeps the dates typed and sits under the field it is about. */
export async function saveTermAction(previous: FormState, form: FormData): Promise<FormState> {
  return answerForm(previous, form, async () => {
    await saveTerm(await requireApiUser(), termSaveSchema.parse({ id: field(form, "id") || undefined, name: field(form, "name"), academicYear: field(form, "academicYear"), startsOn: field(form, "startsOn"), endsOn: field(form, "endsOn"), registrationOpensOn: field(form, "registrationOpensOn"), registrationClosesOn: field(form, "registrationClosesOn") }));
    return "academics.saved";
  }, { revalidate: ["/admin/academics/terms"], fields: NAME_TAKEN });
}

export async function saveRoomAction(previous: FormState, form: FormData): Promise<FormState> {
  return answerForm(previous, form, async () => {
    await saveRoom(await requireApiUser(), roomSaveSchema.parse({ id: field(form, "id") || undefined, name: field(form, "name"), capacity: intField(form, "capacity"), kind: field(form, "kind") || "CLASSROOM" }));
    return "academics.saved";
  }, { revalidate: ["/admin/academics/terms"], fields: NAME_TAKEN });
}

export async function createDivisionAction(previous: FormState, form: FormData): Promise<FormState> {
  return answerForm(previous, form, async () => {
    await createDivision(await requireApiUser(), divisionSaveSchema.parse({ programmeId: field(form, "programmeId"), yearOfStudy: intField(form, "yearOfStudy"), name: field(form, "name"), academicYear: field(form, "academicYear") }));
    return "academics.saved";
  }, { revalidate: ["/admin/academics/terms"] });
}

/** The way of entry as the form showed it when it opened. */
const entryAsShown = (form: FormData): boolean => form.get("entryShown") === `${field(form, "entryKind")}|${field(form, "entryYearOfStudy")}`;

export async function saveSeatAction(form: FormData): Promise<void> {
  // Back to the list as it was searched, so that a division is gone through without finding it again after each seat.
  const list = new URLSearchParams(field(form, "list"));
  const kept = new URLSearchParams(["q", "programme", "division", "page"].flatMap((k) => { const v = list.get(k); return v ? [[k, v]] : []; })).toString();
  await runAction(`/admin/academics/students${kept ? `?${kept}` : ""}`, async () => {
    // The fields are one student's seat; sent for another they would overwrite it with a stranger's.
    if (field(form, "seatShown") !== field(form, "studentMembershipId")) throw new RuleRefusal("academics.refuseSeatNotShown", 422, undefined, "studentMembershipId");
    const { registrations: moved } = await saveSeat(await requireApiUser(), seatSaveSchema.parse({ studentMembershipId: field(form, "studentMembershipId"), programmeId: field(form, "programmeId"), schemeId: field(form, "schemeId"), entryYear: intField(form, "entryYear"), yearOfStudy: intField(form, "yearOfStudy"), semester: intField(form, "semester"), divisionId: orNull(field(form, "divisionId")), rollNumber: intOrNull(form, "rollNumber"), prn: orNull(field(form, "prn")), ...(form.has("entryKind") && !entryAsShown(form) ? { entryKind: orNull(field(form, "entryKind")), entryYearOfStudy: intOrNull(form, "entryYearOfStudy") } : {}) }));
    if (!moved) return "academics.saved";
    const t = await getT();
    // A flash message holds eighty characters of each list, so a longer one says that it goes on.
    const list = (names: string[]) => { const s = names.join(", ") || "—"; return s.length > 80 ? `${s.slice(0, 79)}…` : s; };
    const vars = {
      moved: list(moved.carried.map((r) => r.courseCode)),
      left: list(REGISTRATION_LEFT_REASONS.flatMap((reason) => { const of = moved.left.filter((r) => r.reason === reason); return of.length ? [t(`academics.seatLeft${reason}`, { course: of.map((r) => r.courseCode).join(", ") })] : []; })),
      marks: list((moved.marksLeft ?? []).map((r) => `${r.courseCode} ${r.test}`)),
    };
    const [left, marks] = [moved.left.length > 0, (moved.marksLeft ?? []).length > 0];
    if (moved.carried.length === 0) return { key: left && marks ? "academics.seatStayedLeftMarks" : left ? "academics.seatStayedLeft" : "academics.seatStayedMarks", vars };
    return { key: left && marks ? "academics.seatMovedLeftMarks" : left ? "academics.seatMovedLeft" : marks ? "academics.seatMovedMarks" : "academics.seatMoved", vars };
  });
}

/** One way of entry for the students ticked on the list of those who have none on record. */
export async function saveSeatEntriesAction(previous: FormState, form: FormData): Promise<FormState> {
  return answerForm(previous, form, async () => {
    const { saved, kept } = await saveSeatEntries(await requireApiUser(), seatEntriesSaveSchema.parse({ studentMembershipIds: form.getAll("studentMembershipIds"), entryKind: field(form, "entryKind"), entryYearOfStudy: intOrNull(form, "entryYearOfStudy") }));
    return { key: kept ? "academics.entrySavedSome" : "academics.entrySaved", vars: { saved, kept } };
  }, { revalidate: ["/admin/academics/students"] });
}

export async function saveOfferingAction(previous: FormState, form: FormData): Promise<FormState> {
  return answerForm(previous, form, async () => {
    await saveOffering(await requireApiUser(), offeringSaveSchema.parse({ id: field(form, "id") || undefined, termId: field(form, "termId"), courseId: field(form, "courseId"), divisionId: orNull(field(form, "divisionId")), facultyMembershipId: orNull(field(form, "facultyMembershipId")), lectureHours: intField(form, "lectureHours"), tutorialHours: intField(form, "tutorialHours"), practicalHours: intField(form, "practicalHours"), roomId: orNull(field(form, "roomId")), capacity: intOrNull(form, "capacity"), teacherFrom: field(form, "teacherFrom") || undefined }));
    return "academics.saved";
  }, { revalidate: ["/admin/academics/offerings", "/hod"], fields: { "academics.refuseCodeTaken": "courseId" } });
}

export async function saveSlotAction(form: FormData): Promise<void> {
  await runAction(`/admin/academics/timetable?termId=${encodeURIComponent(field(form, "termId"))}`, async () => {
    await saveTimetableSlot(await requireApiUser(), timetableSlotSaveSchema.parse({ offeringId: field(form, "offeringId"), weekday: intField(form, "weekday"), periodId: field(form, "periodId"), kind: field(form, "kind") || "LECTURE", roomId: orNull(field(form, "roomId")), labBatchId: orNull(field(form, "labBatchId")) }));
    return "academics.slotSaved";
  });
}

export async function removeSlotAction(form: FormData): Promise<void> {
  await runAction(`/admin/academics/timetable?termId=${encodeURIComponent(field(form, "termId"))}`, async () => {
    await removeTimetableSlot(await requireApiUser(), field(form, "slotId"));
    return "academics.slotRemoved";
  });
}

export async function registerOnBehalfAction(form: FormData): Promise<void> {
  const student = field(form, "studentMembershipId");
  await runAction(`/admin/academics/registration?student=${encodeURIComponent(student)}`, async () => {
    await saveRegistration(await requireApiUser(), registrationSaveSchema.parse({ termId: field(form, "termId"), offeringIds: form.getAll("offeringId").map(String), studentMembershipId: student }));
    return "academics.registered";
  });
}

export async function askLateAction(form: FormData): Promise<void> {
  await runAction("/admin/academics/registration", async () => {
    await askLateRegistration(await requireApiUser(), lateRegistrationAskSchema.parse({ studentMembershipId: field(form, "studentMembershipId"), termId: field(form, "termId"), reason: field(form, "reason"), openUntil: field(form, "openUntil") }));
    return "academics.lateAsked";
  });
}

export async function decideLateAction(form: FormData): Promise<void> {
  await runAction("/admin/academics/registration", async () => {
    await decideLateRegistration(await requireApiUser(), field(form, "id"), field(form, "approve") === "1");
    return "academics.decided";
  });
}

export async function decideCondonationAction(form: FormData): Promise<void> {
  const back = field(form, "back") || "/admin/academics/condonations";
  await runAction(back, async () => {
    await decideCondonation(await requireApiUser(), field(form, "condonationId"), condonationDecideSchema.parse({ decision: field(form, "decision"), note: field(form, "note") }));
    return "academics.decided";
  });
}

export async function setSubstituteAction(form: FormData): Promise<void> {
  const back = field(form, "back") || "/admin/academics/substitutions";
  await runAction(back, async () => {
    await setLectureSubstitute(await requireApiUser(), { lectureId: field(form, "lectureId"), substituteMembershipId: orNull(field(form, "substituteMembershipId")) });
    return "academics.saved";
  });
}
