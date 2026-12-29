import type { TranslationKey } from "./i18n/dictionary";
import { codeFromList, MOTHER_TONGUES, NATIONALITIES, PIN_CODE } from "@edulink/contracts";
import { normalisePhone } from "./phone";
import "server-only";
import { isCollegeKind, PUPIL_CATEGORIES, type PupilRecordField, type PupilRecordSave, type PupilRecordView, type SocialCategory } from "@edulink/contracts";
import { db } from "./db";
import { AccessError, assertGuardianAccess, assertStudentAccess } from "./tenancy";
import { RuleRefusal } from "./rule-refusal";
import { isDateKey } from "./dates";
import { audit } from "./audit";
import { notify, notifyGuardians } from "./notify";
import { REQUIRED_RECORD_FIELDS } from "./certificate-rules";
import type { ActiveContext } from "./session";
import type { Role } from "./constants";
import { assignPen, normalisePen } from "./pen";
import { carriesYear, yearsOfAdmission } from "./admission-number";
import { schoolMark, uncheckedSchoolRefusal } from "./unchecked-school";
import { pendingPenChange } from "./pen-changes";
import { pendingRecordChange } from "./record-changes";
import { categoriesOffered, categoryOnRecord, recordedCategory } from "./category-seat";
import { collegeNumbersOf } from "./student-numbers";

/**
 * The pupil record: the identity and admission details a certificate names.
 *
 * WHO WRITES IT: the office, an admin or the head, and nobody else. The
 * family — a guardian, or the pupil themselves — reads all of it and asks
 * for a change (record-changes.ts), which the office applies or declines.
 * A teacher of the pupil's class may read it (a class teacher fills a
 * TC's rows from it) but not write it. Classmates never see it. The date of
 * birth stays on the user, under birthdate.ts's own rules; the record shows
 * it and says whom to ask.
 */
const READER_ROLES: readonly Role[] = ["ADMIN", "PRINCIPAL", "TEACHER", "STUDENT"];
const OFFICE: readonly Role[] = ["ADMIN", "PRINCIPAL"];

type Viewer = { userId: string; schoolId: string; role: Role; canEdit: boolean; family: boolean; studentName: string; studentCode: string | null; birthdateKey: string | null; studentUserId: string; accountPen: string | null };

/** Who is looking at this pupil's record, or a refusal. The family reads; the office writes. */
export async function recordViewer(ctx: ActiveContext, studentMembershipId: string): Promise<Viewer> {
  if (ctx.role === "PARENT") {
    const link = await assertGuardianAccess(ctx.user.id, studentMembershipId);
    const acct = await db.membership.findUniqueOrThrow({ where: { id: studentMembershipId }, select: { userId: true, user: { select: { penNumber: true } } } });
    return { userId: ctx.user.id, schoolId: link.student.schoolId, role: "PARENT", canEdit: false, family: true, studentName: link.student.user.preferredName ?? link.student.user.name, studentCode: link.student.studentCode ?? null, birthdateKey: link.student.user.birthdate?.toISOString().slice(0, 10) ?? null, studentUserId: acct.userId, accountPen: acct.user.penNumber };
  }
  if (!ctx.schoolId || !ctx.role || !ctx.membershipId || !READER_ROLES.includes(ctx.role)) throw new AccessError("access.notAllowed");
  if (ctx.role === "STUDENT") {
    if (ctx.membershipId !== studentMembershipId) throw new AccessError("access.notAllowed", "NOT_FOUND");
    const me = await db.membership.findUniqueOrThrow({ where: { id: studentMembershipId }, select: { studentCode: true, userId: true, user: { select: { name: true, preferredName: true, birthdate: true, penNumber: true } } } });
    return { userId: ctx.user.id, schoolId: ctx.schoolId, role: "STUDENT", canEdit: false, family: true, studentName: me.user.preferredName ?? me.user.name, studentCode: me.studentCode, birthdateKey: me.user.birthdate?.toISOString().slice(0, 10) ?? null, studentUserId: me.userId, accountPen: me.user.penNumber };
  }
  // The class's own teachers and the office: identity and category data is not a subject teacher's (owner's item 1, 27 Oct 2026).
  const student = await assertStudentAccess({ schoolId: ctx.schoolId, membershipId: ctx.membershipId, role: ctx.role }, studentMembershipId, { formTeacher: true });
  const row = await db.membership.findUniqueOrThrow({ where: { id: studentMembershipId }, select: { studentCode: true, userId: true, user: { select: { birthdate: true, penNumber: true } } } });
  return { userId: ctx.user.id, schoolId: ctx.schoolId, role: ctx.role, canEdit: OFFICE.includes(ctx.role), family: false, studentName: student.user.preferredName ?? student.user.name, studentCode: row.studentCode, birthdateKey: row.user.birthdate?.toISOString().slice(0, 10) ?? null, studentUserId: row.userId, accountPen: row.user.penNumber };
}

export type RecordRow = {
  fatherName: string | null; motherName: string | null; placeOfBirth: string | null; nationality: string | null; religion: string | null; caste: string | null; category: string | null; motherTongue: string | null;
  addressLine: string | null; city: string | null; postalCode: string | null; admissionNumber: string | null; admissionDate: Date | null; admittedToGrade: string | null; previousSchool: string | null; penNumber: string | null;
  gender: string | null; nameLocal: string | null; fatherNameLocal: string | null; motherNameLocal: string | null; bpl: boolean | null; ews: boolean | null; cwsnType: string | null; bloodGroup: string | null;
  previousSchoolTcNumber: string | null; previousSchoolTcDate: Date | null; fatherOccupation: string | null; motherOccupation: string | null; annualIncome: number | null; guardianPhone: string | null; rte: boolean | null;
  alternatePhone: string | null; freeUniform: boolean | null; freeTextbook: boolean | null; extracurricular: boolean | null; stream: string | null; vocationalCourse: boolean | null; vocationalTradeId: string | null; vocationalJobRoleId: string | null; vocationalExamAppeared: boolean | null;
  /** A college student's own; neither is a sign-in and nothing is sent to either (decision 0002). */
  studentPhone: string | null; studentEmail: string | null;
  requestedAt: Date | null; familyFilledAt: Date | null; updatedAt: Date;
};

/**
 * What the UDISE+ student sheet cannot be filled without, beyond the
 * certificate fields. The impairment and the RTE answer are among them: a
 * blank used to be filed as "No", which is an answer nobody gave. "None" is
 * now said (cwsnType NONE), and until it or a type is, the sheet's cell is
 * blank and the record is not ready.
 */
export const FILING_RECORD_FIELDS = ["gender", "category", "motherTongue", "bpl", "ews", "rte", "cwsnType", "admissionNumber", "admissionDate", "addressLine", "postalCode"] as const;

const yesNo = (v: boolean | null | undefined) => (v === true ? "yes" : v === false ? "no" : null);
/** A yes/no as the form sends it: "yes", "no", "" to clear, or nothing to leave as it stands. */
const flag = (v: "yes" | "no" | "" | undefined) => (v === undefined ? undefined : v === "" ? null : v === "yes");

/** The filing fields still blank on a record; every one of them when there is no record. A category the sheet cannot code counts as blank; at a college the list is the college's own. */
export function missingFilingFields(record: RecordRow | null, college = false): PupilRecordField[] {
  return FILING_RECORD_FIELDS.filter((f) => {
    const v = record?.[f];
    if (f === "category" && college) return typeof v !== "string" || recordedCategory(v) === null;
    if (f === "category") return typeof v !== "string" || !(PUPIL_CATEGORIES as readonly string[]).includes(v.trim().toUpperCase());
    // A language typed before the list, or a PIN that is not six digits, is a blank to a sheet that reads them.
    if (f === "motherTongue") return typeof v !== "string" || codeFromList(MOTHER_TONGUES, v) === null;
    if (f === "postalCode") return typeof v !== "string" || !PIN_CODE.test(v.trim());
    return v === null || v === undefined || (typeof v === "string" && v.trim() === "");
  }) as PupilRecordField[];
}

export const EMPTY_RECORD: RecordRow = { fatherName: null, motherName: null, placeOfBirth: null, nationality: null, religion: null, caste: null, category: null, motherTongue: null, addressLine: null, city: null, postalCode: null, admissionNumber: null, admissionDate: null, admittedToGrade: null, previousSchool: null, penNumber: null, gender: null, nameLocal: null, fatherNameLocal: null, motherNameLocal: null, bpl: null, ews: null, cwsnType: null, bloodGroup: null, previousSchoolTcNumber: null, previousSchoolTcDate: null, fatherOccupation: null, motherOccupation: null, annualIncome: null, guardianPhone: null, rte: null, alternatePhone: null, freeUniform: null, freeTextbook: null, extracurricular: null, stream: null, vocationalCourse: null, vocationalTradeId: null, vocationalJobRoleId: null, vocationalExamAppeared: null, studentPhone: null, studentEmail: null, requestedAt: null, familyFilledAt: null, updatedAt: new Date(0) };

/** The certificate fields still blank on a record; every one of them when there is no record. */
export function missingFields(record: RecordRow | null): PupilRecordField[] {
  return REQUIRED_RECORD_FIELDS.filter((f) => {
    const v = record?.[f];
    return v === null || v === undefined || (typeof v === "string" && v.trim() === "");
  }) as PupilRecordField[];
}

export function recordView(record: RecordRow | null, rollNumber: number | null = null, repeating: boolean | null = null) {
  if (!record) return null;
  return {
    previousSchoolTcNumber: record.previousSchoolTcNumber, previousSchoolTcDate: record.previousSchoolTcDate?.toISOString().slice(0, 10) ?? null,
    fatherOccupation: record.fatherOccupation, motherOccupation: record.motherOccupation, annualIncome: record.annualIncome === null ? null : String(record.annualIncome),
    guardianPhone: record.guardianPhone,
    rte: yesNo(record.rte),
    alternatePhone: record.alternatePhone, freeUniform: yesNo(record.freeUniform), freeTextbook: yesNo(record.freeTextbook), extracurricular: yesNo(record.extracurricular), stream: record.stream, vocationalCourse: yesNo(record.vocationalCourse), vocationalTradeId: record.vocationalTradeId, vocationalJobRoleId: record.vocationalJobRoleId, vocationalExamAppeared: yesNo(record.vocationalExamAppeared),
    repeating: repeating === null ? null : repeating ? "yes" : "no",
    rollNumber: rollNumber === null ? null : String(rollNumber),
    fatherName: record.fatherName, motherName: record.motherName, placeOfBirth: record.placeOfBirth, nationality: record.nationality, religion: record.religion, caste: record.caste, category: record.category, motherTongue: record.motherTongue,
    addressLine: record.addressLine, city: record.city, postalCode: record.postalCode, admissionNumber: record.admissionNumber, admissionDate: record.admissionDate?.toISOString().slice(0, 10) ?? null, admittedToGrade: record.admittedToGrade, previousSchool: record.previousSchool, penNumber: record.penNumber,
    gender: record.gender, nameLocal: record.nameLocal, fatherNameLocal: record.fatherNameLocal, motherNameLocal: record.motherNameLocal, bpl: yesNo(record.bpl), ews: yesNo(record.ews), cwsnType: record.cwsnType, bloodGroup: record.bloodGroup,
    requestedAt: record.requestedAt?.toISOString() ?? null, familyFilledAt: record.familyFilledAt?.toISOString() ?? null, updatedAt: record.updatedAt.toISOString(),
  };
}

export async function pupilRecordFor(ctx: ActiveContext, studentMembershipId: string): Promise<PupilRecordView> {
  const viewer = await recordViewer(ctx, studentMembershipId);
  const [record, enrolment] = await Promise.all([
    db.pupilRecord.findUnique({ where: { studentMembershipId } }),
    db.enrollment.findFirst({ where: { studentMembershipId, status: "ACTIVE" }, select: { rollNumber: true, repeating: true, class: { select: { name: true } } } }),
  ]);
  // The PEN shown is the account's, and where the account holds none the record's: at a school the operator has not
  // checked, a first PEN stands on the record alone until the check (decision 0013).
  const merged = record ? { ...record, penNumber: viewer.accountPen ?? record.penNumber } : viewer.accountPen ? ({ ...EMPTY_RECORD, penNumber: viewer.accountPen } as RecordRow) : null;
  const missing = missingFields(merged);
  const penChange = await pendingPenChange(ctx, studentMembershipId);
  // A number on this school's record with none on the account, at a school the operator has not checked: kept there until
  // the check (decision 0013), which the form says under the field.
  // And a number on this school's record other than the one the account holds, at a school the operator has checked:
  // the school's own copy, which its admin may clear, as the form says under the field.
  const copyDiffers = Boolean(viewer.accountPen && record?.penNumber && record.penNumber !== viewer.accountPen);
  const mark = (!viewer.accountPen && record?.penNumber) || copyDiffers ? await schoolMark(viewer.schoolId) : null;
  const place = await collegePlace(viewer.schoolId);
  const penOnRecordOnly = mark !== null && !mark.checked && !viewer.accountPen;
  const penCopyClearable = ctx.role === "ADMIN" && copyDiffers && mark !== null && mark.checked;
  const base = recordView(merged, enrolment?.rollNumber ?? null, enrolment?.repeating ?? null);
  // The student's own phone and email are the college office's and the student's own to read (decision 0002, 23 December 2026).
  const ownContact = viewer.canEdit || viewer.role === "STUDENT" ? { studentPhone: merged?.studentPhone ?? null, studentEmail: merged?.studentEmail ?? null } : {};
  // The national numbers, the university's registration and a second programme: the office's and the student's own to read,
  // and a guardian's who may open the record at all; never a teacher's (decision 0002, 24 December 2026).
  const collegeNumbers = place && (viewer.canEdit || viewer.family) ? await collegeNumbersOf(viewer.schoolId, studentMembershipId, viewer.role) : null;
  return { studentMembershipId, studentName: viewer.studentName, className: enrolment?.class.name ?? null, studentCode: viewer.studentCode, birthdate: viewer.birthdateKey, record: base && place ? { ...base, ...ownContact } : base, missing, missingForFiling: missingFilingFields(merged, place !== null), complete: missing.length === 0, canEdit: viewer.canEdit, canRequest: viewer.family, change: await pendingRecordChange(ctx, studentMembershipId), penEditable: ctx.role === "ADMIN" && !viewer.accountPen, penChange, penOnRecordOnly, penOnRecordAtCollege: (penOnRecordOnly || penCopyClearable) && mark!.college, ...(penCopyClearable ? { penCopyClearable: true } : {}), ...(place ? { collegeCategories: categoriesOffered(place.state)?.slice() ?? null } : {}), ...(collegeNumbers ? { collegeNumbers } : {}) };
}

/** A college's State, by its own address, which says which categories it picks from; null at a school or a junior college, whose record keeps the schools' list. */
export async function collegePlace(schoolId: string): Promise<{ state: string | null } | null> {
  const s = await db.school.findUniqueOrThrow({ where: { id: schoolId }, select: { kind: true, region: true } });
  return isCollegeKind(s.kind) ? { state: s.region } : null;
}

/** A category that a college may put on a record: one its State has. The State is asked first, since the later groups are Maharashtra's own. */
export function assertCategoryOffered(state: string | null, category: string, field = "socialCategory"): asserts category is SocialCategory {
  const offered = categoriesOffered(state);
  if (!offered) throw new RuleRefusal("collegeOffice.stateFirst", 422, undefined, field);
  if (!(offered as readonly string[]).includes(category)) throw new RuleRefusal("collegeOffice.refuseCategoryOfState", 422, undefined, field);
}

/**
 * What a save puts on record for the category. At a school the answer as it is sent, as ever. At a college the student's
 * own category by the college's list (`socialCategory`, or `category` from a phone in use, whose list is the schools'),
 * with the record's yes to the weaker section where the category is EWS: it has one answer there. A value sent back as it
 * stands is never refused.
 */
export async function categoryToSave(place: { state: string | null } | null, studentMembershipId: string, input: PupilRecordSave): Promise<{ category?: string | null; ews?: true }> {
  const sent = input.category === undefined ? undefined : input.category.trim() || null;
  if (!place) return { category: sent };
  const stored = (await db.pupilRecord.findUnique({ where: { studentMembershipId }, select: { category: true } }))?.category ?? null;
  const wanted = input.socialCategory === undefined ? sent : input.socialCategory || null;
  const stands = wanted === undefined ? stored : wanted;
  // A phone in use may still send any code of the schools' list, whatever the State.
  if (wanted && wanted !== stored && !(input.socialCategory === undefined && (PUPIL_CATEGORIES as readonly string[]).includes(wanted))) assertCategoryOffered(place.state, wanted, input.socialCategory === undefined ? "category" : "socialCategory");
  if (stands !== "EWS") return { category: wanted };
  // Picking EWS answers the yes or no; a no against a category that already says EWS is not dropped without a word.
  if (stored === "EWS" && input.ews === "no") throw new RuleRefusal("collegeOffice.refuseEwsNo", 422, undefined, "ews");
  return { category: wanted, ews: categoryOnRecord("EWS").ews };
}

/** The category alone, put on a college student's record by the office's "Category and seat" list, inside its transaction. */
export async function putCategory(tx: typeof db, c: { schoolId: string; studentMembershipId: string; category: SocialCategory; userId: string }): Promise<void> {
  const data = { ...categoryOnRecord(c.category), updatedByUserId: c.userId };
  await tx.pupilRecord.upsert({ where: { studentMembershipId: c.studentMembershipId }, create: { schoolId: c.schoolId, studentMembershipId: c.studentMembershipId, ...data }, update: data });
}

/**
 * The body of a phone in use, which sends the whole record back. Its list is the schools', so a college's own code that it
 * sends back as it stands (SEBC, NT_C) would be refused with everything else on the form: it is left out, and stays.
 */
export async function withoutCategorySentBack(studentMembershipId: string, body: unknown): Promise<unknown> {
  const sent = body && typeof body === "object" ? (body as { category?: unknown }).category : undefined;
  if (typeof sent !== "string" || recordedCategory(sent) === null || (PUPIL_CATEGORIES as readonly string[]).includes(sent)) return body;
  const stored = await db.pupilRecord.findUnique({ where: { studentMembershipId }, select: { category: true } });
  return stored?.category === sent ? Object.fromEntries(Object.entries(body as object).filter(([k]) => k !== "category")) : body;
}

/**
 * The values a sheet reads, checked and coded, or a refusal — apart from the
 * write, so that a family's ask is refused for a PIN of five digits when it
 * is made and not when the office comes to approve it.
 */
export async function codedValues(studentMembershipId: string, input: PupilRecordSave) {
  // A refused VALUE is a RuleRefusal, a 422 naming its field at the door (TA-602); a role stays an AccessError, 403.
  // A day on the calendar (TA-113, TA-420): new Date("2019-06-31") is 1 July, a day nobody typed, and month 13 a 500.
  if (input.admissionDate && !isDateKey(input.admissionDate)) throw new RuleRefusal("pupilRecord.dayNotReal", 422, undefined, "admissionDate");
  if (input.previousSchoolTcDate && !isDateKey(input.previousSchoolTcDate)) throw new RuleRefusal("pupilRecord.dayNotReal", 422, undefined, "previousSchoolTcDate");
  // The number the school rings: kept as E.164 or refused, never reduced to whichever digits were typed.
  let contact: string | null | undefined = undefined;
  if (input.guardianPhone !== undefined) {
    contact = input.guardianPhone.trim() === "" ? null : normalisePhone(input.guardianPhone);
    if (input.guardianPhone.trim() !== "" && !contact) throw new RuleRefusal("pupilRecord.phoneNotANumber", 422, undefined, "guardianPhone");
  }
  let alternate: string | null | undefined = undefined;
  if (input.alternatePhone !== undefined) {
    alternate = input.alternatePhone.trim() === "" ? null : normalisePhone(input.alternatePhone);
    if (input.alternatePhone.trim() !== "" && !alternate) throw new RuleRefusal("pupilRecord.phoneNotANumber", 422, undefined, "alternatePhone");
  }
  /**
   * CODED AT THE DOOR. Mother tongue and nationality are names from a list
   * and the PIN is six digits, because a sheet reads them: typed freely they
   * were "Marathi", "marathi" and "मराठी", and an Indian national was
   * whoever's nationality contained "india". A value typed before the lists
   * and sent back untouched is left as it stands, so an old record can still
   * be saved for its other fields; it counts as blank for a filing until it
   * is picked from the list.
   */
  const stored = await db.pupilRecord.findUnique({ where: { studentMembershipId }, select: { motherTongue: true, nationality: true, postalCode: true } });
  const fromList = <T extends string>(list: readonly T[], typed: string | undefined, was: string | null | undefined, refusal: TranslationKey, field: string): string | null | undefined => {
    if (typed === undefined) return undefined;
    if (typed.trim() === "") return null;
    const code = codeFromList(list, typed);
    if (code) return code;
    if (was && typed.trim() === was.trim()) return was;
    throw new RuleRefusal(refusal, 422, undefined, field);
  };
  const motherTongue = fromList(MOTHER_TONGUES, input.motherTongue, stored?.motherTongue, "pupilRecord.chooseMotherTongue", "motherTongue");
  const nationality = fromList(NATIONALITIES, input.nationality, stored?.nationality, "pupilRecord.chooseNationality", "nationality");
  const pin = input.postalCode === undefined ? undefined : input.postalCode.replace(/\s+/g, "") || null;
  if (pin && !PIN_CODE.test(pin) && pin !== (stored?.postalCode ?? "").trim()) throw new RuleRefusal("pupilRecord.pinSixDigits", 422, undefined, "postalCode");
  return { contact, alternate, motherTongue, nationality, pin };
}

/** At a college one admission number is one student's, whoever left included, in the college or in the year of admission (admission-number.ts): its register and certificates find a student by it. */
async function assertAdmissionNumberFree(client: Pick<typeof db, "pupilRecord" | "membership">, schoolId: string, studentMembershipId: string, number: string, typedDate?: string | null): Promise<void> {
  const others = await client.pupilRecord.findMany({ where: { schoolId, admissionNumber: { equals: number, mode: "insensitive" }, studentMembershipId: { not: studentMembershipId } }, select: { studentMembershipId: true } });
  if (others.length === 0) return;
  const years = await yearsOfAdmission(client, schoolId, [studentMembershipId, ...others.map((o) => o.studentMembershipId)]);
  const mine = years.get(studentMembershipId) ?? (typedDate ? Number(typedDate.slice(0, 4)) : null);
  if (carriesYear(number) || others.some((o) => (years.get(o.studentMembershipId) ?? null) === mine)) throw new RuleRefusal("pupilRecord.refuseAdmissionNumberTaken", 409, { number }, "admissionNumber");
}

/**
 * Writes the whole record. A blank clears the field. THE OFFICE'S ALONE:
 * until 2026-09-29 a guardian or the pupil wrote the family's fields here,
 * and a name or an address on a certificate could change with nobody at the
 * school having looked. The family now reads the record and asks
 * (record-changes.ts); the office applies the ask through this same
 * function, so a value a family proposed passes every check a value the
 * office typed does.
 */
export async function savePupilRecord(ctx: ActiveContext, studentMembershipId: string, raw: PupilRecordSave, opts: { fromFamily?: boolean } = {}): Promise<PupilRecordView> {
  const viewer = await recordViewer(ctx, studentMembershipId);
  if (!viewer.canEdit) throw new AccessError(viewer.family ? "pupilRecord.askTheOffice" : "access.notAllowed");
  const input: PupilRecordSave = raw;
  const text = (v: string | undefined) => (v === undefined ? undefined : v.trim() || null);
  // Every value is checked BEFORE anything is written (TA-378): the first PEN used to go onto the account, audited,
  // and then the save was refused for a five-digit PIN, so a number no screen showed as saved could only be changed
  // by the head and a guardian.
  const { contact, alternate, motherTongue, nationality, pin } = await codedValues(studentMembershipId, input);
  const place = await collegePlace(viewer.schoolId);
  const { category, ews } = await categoryToSave(place, studentMembershipId, input);
  // A college student's own phone and email, which a school's record does not hold: from a school they change nothing.
  const ownPhone = place && input.studentPhone !== undefined ? (input.studentPhone.trim() === "" ? null : normalisePhone(input.studentPhone)) : undefined;
  if (place && input.studentPhone?.trim() && !ownPhone) throw new RuleRefusal("pupilRecord.phoneNotANumber", 422, undefined, "studentPhone");
  // A roll another pupil of the class holds is refused before anything is written (TA-518), as a college seat's is.
  if (input.rollNumber !== undefined && input.rollNumber !== "") {
    const roll = Number(input.rollNumber);
    const classIds = (await db.enrollment.findMany({ where: { studentMembershipId, status: "ACTIVE" }, select: { classId: true } })).map((e) => e.classId);
    const clash = classIds.length ? await db.enrollment.findFirst({ where: { classId: { in: classIds }, rollNumber: roll, status: "ACTIVE", NOT: { studentMembershipId } }, select: { id: true } }) : null;
    if (clash) throw new RuleRefusal("pupilRecord.refuseRollTaken", 409, { roll }, "rollNumber");
  }
  // A college's admission number typed anew. The form sends the stored one back on every save, so a number already
  // repeated does not stop the rest of the record; a school's own register numbers are left to the school.
  const typedNumber = input.admissionNumber?.trim() || null;
  const numberWas = input.admissionNumber === undefined ? null : ((await db.pupilRecord.findUnique({ where: { studentMembershipId }, select: { admissionNumber: true } }))?.admissionNumber ?? null);
  const numberChanged = input.admissionNumber !== undefined && typedNumber !== numberWas && place !== null;
  const newNumber = numberChanged ? typedNumber : null;
  if (newNumber) await assertAdmissionNumberFree(db, viewer.schoolId, studentMembershipId, newNumber, input.admissionDate);
  // The PEN is the admin's to enter, once (at a school the operator has not checked, onto this record alone until
  // the check: decision 0013): the family's form shows it and never sends it, a
  // principal reads it, and a correction after the first entry goes through a change request
  // the head and a guardian both approve (pen-changes.ts).
  let pen: string | null | undefined = undefined;
  let copyCleared = false;
  if (input.penNumber !== undefined) {
    const wanted = normalisePen(input.penNumber);
    if (ctx.role !== "ADMIN") {
      if ((wanted ?? null) !== (viewer.accountPen ?? null)) throw new AccessError("pupilRecord.penOnlyAdmin");
    } else if (viewer.accountPen && wanted !== viewer.accountPen) {
      // A blank clears this school's own copy where the copy holds another number than the account's, at a school the
      // operator has checked: the account is not written, and the school's log says so. Any other number, and a blank
      // where the copy holds the account's number or none, would change the account's number: its state is in the way,
      // a 409 (TA-602).
      const onRecord = wanted === null ? ((await db.pupilRecord.findUnique({ where: { studentMembershipId }, select: { penNumber: true } }))?.penNumber ?? null) : null;
      if (!onRecord || onRecord === viewer.accountPen || !(await schoolMark(viewer.schoolId)).checked) throw new RuleRefusal("pupilRecord.penChangeNeedsApproval", 409, undefined, "penNumber");
      pen = null;
      copyCleared = true;
    } else if (!viewer.accountPen && wanted) {
      // The office's form sends the record's number back on every save: a save that sends back, unchanged, the number this
      // school's record already holds while the account holds none enters nothing, at a school checked or not; nothing of
      // the PEN is read against the accounts, refused or written, and the rest of the save goes on.
      const onRecord = (await db.pupilRecord.findUnique({ where: { studentMembershipId }, select: { penNumber: true } }))?.penNumber ?? null;
      if (wanted !== onRecord) {
        // The school's mark, read once here, before the save's first write (decision 0013), decides both the limit below and where the number goes.
        const mark = await schoolMark(viewer.schoolId);
        // A first PEN is entered only from a school where the pupil's place has not been left, as the office's writers of a
        // date of birth and a legal name, and a change of PEN, already ask; otherwise it is refused before anything is written.
        const placeHere = await db.membership.findFirst({ where: { id: studentMembershipId, schoolId: viewer.schoolId, status: { not: "REMOVED" }, leftAt: null }, select: { id: true } });
        if (!placeHere) throw new RuleRefusal("pupilRecord.penPupilLeft", 409, undefined, "penNumber");
        // A school the operator has not checked does not enter a first PEN for a person who is or was at another school
        // or college here, or who has a child at one (decision 0013, rule 1): the whole save is refused at the PEN, before
        // anything is written.
        const unchecked = await uncheckedSchoolRefusal(viewer.schoolId, viewer.studentUserId, mark);
        if (unchecked) throw new RuleRefusal(unchecked, 409, undefined, "penNumber");
        if (mark.checked) {
          // Written only where the account still holds none as the record is saved: a number it has come to hold since the
          // record was read is left as it is, and the save is refused as changed meanwhile, before the rest is written.
          await assignPen(viewer.studentUserId, wanted, { holds: null });
          await audit({ schoolId: viewer.schoolId, actorUserId: viewer.userId, action: "pen.set", targetType: "Membership", targetId: studentMembershipId });
        } else {
          // At a school the operator has not checked, a first PEN stays on this school's own record of the pupil and goes
          // onto the account when the school is checked, where the check's conditions hold (decision 0013); a number another
          // account holds is refused as assignPen refuses it, before anything is written.
          const other = await db.user.findUnique({ where: { penNumber: wanted }, select: { id: true } });
          if (other && other.id !== viewer.studentUserId) throw new RuleRefusal("pupilRecord.penTaken", 409, undefined, "penNumber");
        }
        pen = wanted;
      }
    } else if (!viewer.accountPen) {
      // A blank where the account holds none clears the number this school's own record holds.
      pen = null;
    }
    // Where the save sends back the number the account holds, nothing of the PEN is written: the record's copy is left as it stands.
  }
  const data = {
    fatherName: text(input.fatherName), motherName: text(input.motherName), placeOfBirth: text(input.placeOfBirth), nationality, religion: text(input.religion), caste: text(input.caste), category, motherTongue,
    addressLine: text(input.addressLine), city: text(input.city), postalCode: pin, admissionNumber: text(input.admissionNumber),
    admissionDate: input.admissionDate === undefined ? undefined : input.admissionDate ? new Date(`${input.admissionDate}T00:00:00Z`) : null,
    admittedToGrade: text(input.admittedToGrade), previousSchool: text(input.previousSchool), penNumber: pen,
    gender: text(input.gender), nameLocal: text(input.nameLocal), fatherNameLocal: text(input.fatherNameLocal), motherNameLocal: text(input.motherNameLocal),
    bpl: input.bpl === undefined ? undefined : input.bpl === "" ? null : input.bpl === "yes",
    ews: ews ?? (input.ews === undefined ? undefined : input.ews === "" ? null : input.ews === "yes"),
    cwsnType: text(input.cwsnType), bloodGroup: text(input.bloodGroup),
    previousSchoolTcNumber: text(input.previousSchoolTcNumber),
    previousSchoolTcDate: input.previousSchoolTcDate === undefined ? undefined : input.previousSchoolTcDate ? new Date(`${input.previousSchoolTcDate}T00:00:00Z`) : null,
    fatherOccupation: text(input.fatherOccupation), motherOccupation: text(input.motherOccupation),
    annualIncome: input.annualIncome === undefined ? undefined : input.annualIncome === "" ? null : Number(input.annualIncome),
    guardianPhone: contact,
    rte: input.rte === undefined ? undefined : input.rte === "" ? null : input.rte === "yes",
    alternatePhone: alternate,
    freeUniform: flag(input.freeUniform), freeTextbook: flag(input.freeTextbook), extracurricular: flag(input.extracurricular), vocationalCourse: flag(input.vocationalCourse), vocationalExamAppeared: flag(input.vocationalExamAppeared),
    stream: text(input.stream), vocationalTradeId: text(input.vocationalTradeId), vocationalJobRoleId: text(input.vocationalJobRoleId),
    ...(place ? { studentPhone: ownPhone, studentEmail: text(input.studentEmail) } : {}),
    updatedByUserId: viewer.userId,
    ...(opts.fromFamily ? { familyFilledAt: new Date() } : {}),
  };
  if (newNumber) {
    // Looked for again under the lock an admission takes its number under (admission-number.ts, nextAdmissionNumber).
    await db.$tenantTransaction(async (raw) => {
      const tx = raw as typeof db;
      await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtext(${`college-seats:${viewer.schoolId}`}))`;
      await assertAdmissionNumberFree(tx, viewer.schoolId, studentMembershipId, newNumber, input.admissionDate);
      await tx.pupilRecord.upsert({ where: { studentMembershipId }, create: { schoolId: viewer.schoolId, studentMembershipId, ...data }, update: data });
    });
  } else await db.pupilRecord.upsert({ where: { studentMembershipId }, create: { schoolId: viewer.schoolId, studentMembershipId, ...data }, update: data });
  // The roll number lives on the present enrolment and is the office's to set; a family's form never sends it and a family's body is ignored if it does.
  if (input.rollNumber !== undefined) {
    await db.enrollment.updateMany({ where: { studentMembershipId, status: "ACTIVE" }, data: { rollNumber: input.rollNumber === "" ? null : Number(input.rollNumber) } });
  }
  // Repeating the class is the enrolment's too, and the office's: a blank is "no".
  if (input.repeating !== undefined) {
    await db.enrollment.updateMany({ where: { studentMembershipId, status: "ACTIVE" }, data: { repeating: input.repeating === "yes" } });
  }
  // The school's own copy of a PEN cleared: one row in the school's log, with no number in it.
  if (copyCleared) await audit({ schoolId: viewer.schoolId, actorUserId: viewer.userId, action: "pen.copyCleared", targetType: "Membership", targetId: studentMembershipId });
  // Which fields, never their values: a caste or an address is not for the audit log. A college's admission number that
  // was replaced is the one exception: the series reads it here, so that it is never given to another student.
  await audit({ schoolId: viewer.schoolId, actorUserId: viewer.userId, action: "pupilRecord.update", targetType: "Membership", targetId: studentMembershipId, meta: { fields: Object.keys(input).filter((k) => (input as Record<string, unknown>)[k] !== undefined), family: opts.fromFamily === true, ...(numberChanged && numberWas ? { admissionNumberWas: numberWas } : {}) } });
  return pupilRecordFor(ctx, studentMembershipId);
}

/** Every pupil on the roll with what is still blank, for the office. */
export async function officeRecords(ctx: ActiveContext, missingOnly: boolean, opts: { keptBack?: boolean } = {}) {
  if (!ctx.schoolId || !ctx.role || !OFFICE.includes(ctx.role)) throw new AccessError("access.notAllowed");
  // At a checked school, a record whose PEN is not on its pupil's account is marked (decision 0013): worked out on read.
  const { checked, college } = await schoolMark(ctx.schoolId);
  const pupils = await db.membership.findMany({
    where: { schoolId: ctx.schoolId, role: "STUDENT", status: "ACTIVE", leftAt: null },
    select: { id: true, user: { select: { name: true, preferredName: true, penNumber: true } }, pupilRecord: true, enrollments: { where: { status: "ACTIVE" }, select: { class: { select: { name: true } } }, take: 1 } },
    // The whole roll, with no cap (TA-508): a cap of 2,000 was reported as the total, and requestRecords refused a
    // named pupil sorting past it. A school's roll is the bound.
    orderBy: [{ user: { name: "asc" } }],
  });
  const rows = pupils.map((p) => ({
    studentMembershipId: p.id,
    studentName: p.user.preferredName ?? p.user.name,
    className: p.enrollments[0]?.class.name ?? null,
    missing: missingFields(p.pupilRecord),
    missingForFiling: missingFilingFields(p.pupilRecord, college),
    requestedAt: p.pupilRecord?.requestedAt?.toISOString() ?? null,
    familyFilledAt: p.pupilRecord?.familyFilledAt?.toISOString() ?? null,
    ...(checked && p.pupilRecord?.penNumber && p.pupilRecord.penNumber !== p.user.penNumber ? { penKeptBack: true } : {}),
  }));
  const incomplete = rows.filter((r) => r.missing.length > 0).length;
  return {
    rows: missingOnly ? rows.filter((r) => r.missing.length > 0) : rows,
    total: rows.length,
    complete: rows.length - incomplete,
    incomplete,
    ...(opts.keptBack ? { keptBack: checked ? await keptBackPupils(ctx, ctx.schoolId) : [] } : {}),
  };
}

/**
 * The pupils whose record at a school holds a PEN that is not on their account (decision 0013): every STUDENT place,
 * a pupil who has left and one paused among them, and one whose place is not on the roll though it has not been left,
 * marked so; named and never numbered. Worked out on read under the caller's
 * binding of the school; its callers ask it only where the school is checked, since at a school not checked every
 * number waits for the check. It asks its own access: the school's own office, or the operator, who reads inside the
 * school through withSchoolAccess; anybody else is refused.
 */
export async function keptBackPupils(ctx: ActiveContext, schoolId: string): Promise<{ studentMembershipId: string; studentName: string; className: string | null; left: boolean; notOnRoll: boolean }[]> {
  if (!ctx.user.isSuperuser && !(ctx.schoolId === schoolId && ctx.role !== null && OFFICE.includes(ctx.role))) throw new AccessError("access.notAllowed");
  const places = await db.membership.findMany({
    where: { schoolId, role: "STUDENT", pupilRecord: { penNumber: { not: null } } },
    select: { id: true, leftAt: true, status: true, user: { select: { name: true, preferredName: true, penNumber: true } }, pupilRecord: { select: { penNumber: true } }, enrollments: { where: { status: "ACTIVE" }, select: { class: { select: { name: true } } }, take: 1 } },
    orderBy: [{ user: { name: "asc" } }],
  });
  return places
    .filter((p) => p.pupilRecord?.penNumber && p.pupilRecord.penNumber !== p.user.penNumber)
    .map((p) => ({ studentMembershipId: p.id, studentName: p.user.preferredName ?? p.user.name, className: p.enrollments[0]?.class.name ?? null, left: p.leftAt !== null, notOnRoll: p.leftAt === null && p.status !== "ACTIVE" && p.status !== "SUSPENDED" }));
}

/**
 * Ask the families to fill what is blank: every incomplete pupil, or the
 * ones named. Each guardian and the pupil get a notification that opens the
 * form; the record remembers when it was asked so the office can see who
 * has not answered.
 */
export async function requestRecords(ctx: ActiveContext, membershipIds?: string[]): Promise<{ asked: number; families: number }> {
  if (!ctx.schoolId || !ctx.role || !OFFICE.includes(ctx.role)) throw new AccessError("access.notAllowed");
  // Unnamed: every pupil a certificate cannot be issued for. Named: those of
  // them with anything blank at all, so the filings page can ask for a gender
  // or a ration-card answer from a family whose certificate details are done.
  const all = await officeRecords(ctx, false);
  const wanted = membershipIds && membershipIds.length > 0 ? new Set(membershipIds) : null;
  // Every named pupil must be one of this school's: an id from another school (or
  // none at all) is refused, not quietly skipped (the cross-school probe of 6 Oct 2026).
  if (wanted) {
    const own = new Set(all.rows.map((r) => r.studentMembershipId));
    for (const id of wanted) if (!own.has(id)) throw new AccessError("access.entryNotFound", "NOT_FOUND");
  }
  const targets = all.rows.filter((r) => (wanted ? wanted.has(r.studentMembershipId) && (r.missing.length > 0 || r.missingForFiling.length > 0) : r.missing.length > 0));
  const now = new Date();
  const families = new Set<string>();
  for (const t of targets) {
    await db.pupilRecord.upsert({ where: { studentMembershipId: t.studentMembershipId }, create: { schoolId: ctx.schoolId, studentMembershipId: t.studentMembershipId, requestedAt: now }, update: { requestedAt: now } });
    const guardians = await db.guardianship.findMany({ where: { studentMembershipId: t.studentMembershipId, status: "ACTIVE" }, select: { parentUserId: true } });
    for (const g of guardians) families.add(g.parentUserId);
    await notifyGuardians(t.studentMembershipId, (childName) => ({
      schoolId: ctx.schoolId,
      kind: "SYSTEM",
      titleKey: "pupilRecord.requestTitle",
      titleVars: { name: childName },
      bodyKey: "pupilRecord.requestBody",
      url: `/parent/record?child=${t.studentMembershipId}`,
      meta: { studentMembershipId: t.studentMembershipId },
    }));
    const pupil = await db.membership.findUnique({ where: { id: t.studentMembershipId }, select: { userId: true } });
    if (pupil) {
      await notify({ userId: pupil.userId, schoolId: ctx.schoolId, kind: "SYSTEM", titleKey: "pupilRecord.requestTitle", titleVars: { name: t.studentName }, bodyKey: "pupilRecord.requestBody", url: "/student/record", meta: { studentMembershipId: t.studentMembershipId } });
    }
  }
  await audit({ schoolId: ctx.schoolId, actorUserId: ctx.user.id, action: "pupilRecord.request", targetType: "School", targetId: ctx.schoolId, meta: { asked: targets.length, families: families.size } });
  return { asked: targets.length, families: families.size };
}
