import { z } from "zod";
import { realDateKey } from "./calendar-keys";

/**
 * teacher-credentials: a college teacher's council registrations, AICTE faculty number and university approvals (module
 * IQAC, 24 December 2026), as TeacherCredential rows. The office writes them from the letter; the teacher reads their own.
 */

export const TEACHER_CREDENTIAL_KINDS = ["UNIVERSITY_APPROVAL", "AICTE_FACULTY_ID", "COUNCIL_REGISTRATION"] as const;
export const teacherCredentialKindSchema = z.enum(TEACHER_CREDENTIAL_KINDS);
export type TeacherCredentialKind = z.infer<typeof teacherCredentialKindSchema>;
/** What a university's approval may be. */
export const TEACHER_APPROVAL_TYPES = ["FULL", "TEMPORARY", "CLOCK_HOUR"] as const;
export const teacherApprovalTypeSchema = z.enum(TEACHER_APPROVAL_TYPES);
/** Why a row no longer stands: another took its place, it was typed wrongly, or it was refused, withdrawn or given up. */
export const CREDENTIAL_END_REASONS = ["RENEWED", "MISTAKE", "NO_LONGER"] as const;
export const credentialEndReasonSchema = z.enum(CREDENTIAL_END_REASONS);
/** Days before the last day at which the teacher and the office are told, and once more after it. */
export const CREDENTIAL_WARN_DAYS = [60, 15] as const;

const id = z.string().min(1).max(64);
const row = { id, version: z.string().max(40) };
const text = (most: number) => z.string().trim().max(most);
const day = realDateKey.nullable().default(null);
/** What a letter says. Without a `number` it is a proposal, which has the day it was sent and no days of the letter. */
const letter = {
  number: text(80).nullable().default(null).transform((n) => n || null),
  /** Of a university's approval, and of nothing else. */
  approvalType: teacherApprovalTypeSchema.nullable().default(null),
  issuedOn: day,
  /** The last day it holds; null where the letter names none. */
  validUntil: day,
  proposalSentOn: day,
  /** The letter itself, just uploaded by the caller. */
  fileId: z.string().min(1).max(200).nullable().default(null),
};
/** The council or the university; left out for AICTE's own number. */
const body = text(160).default("");
const subject = text(120).default("");
/** The day the joining was entered on the council's own site; never of a university's approval. */
const portalJoinedOn = day;

export const teacherCredentialAddSchema = z.object({ membershipId: id, kind: teacherCredentialKindSchema, body, subject, ...letter, portalJoinedOn });
/** Puts a row right, and answers a proposal by giving it its number. The kind stays; without a new `fileId` the letter stays too, unless `dropFile`. */
export const teacherCredentialChangeSchema = z.object({ ...row, body, subject, ...letter, portalJoinedOn, dropFile: z.boolean().default(false) });
/** A newer letter from the same council or university for the same subject takes the row's place. */
export const teacherCredentialRenewSchema = z.object({ ...row, ...letter });
export const teacherCredentialEndSchema = z.object({ ...row, reason: z.enum(["MISTAKE", "NO_LONGER"]) });
export const teacherCredentialReopenSchema = z.object(row);
/** The day the leaving was entered on the council's own site; null takes it back. The one thing written of somebody who has left. */
export const teacherCredentialLeavingSchema = z.object({ ...row, portalLeftOn: realDateKey.nullable() });

/** POST /api/v1/iqac/faculty-records/credentials: one of the six at a time. */
export const teacherCredentialSaveSchema = z
  .object({
    add: teacherCredentialAddSchema.optional(),
    change: teacherCredentialChangeSchema.optional(),
    renew: teacherCredentialRenewSchema.optional(),
    end: teacherCredentialEndSchema.optional(),
    reopen: teacherCredentialReopenSchema.optional(),
    leaving: teacherCredentialLeavingSchema.optional(),
  })
  .refine((b) => Object.values(b).filter(Boolean).length === 1, { message: "one" });

/** PROPOSED: sent, no answer yet. ENDING: its last day is within the first warning. ENDED: closed, with `endedReason`. */
export const CREDENTIAL_STATES = ["PROPOSED", "HOLDS", "ENDING", "LAPSED", "ENDED"] as const;
export const teacherCredentialSchema = z.object({
  id: z.string(),
  version: z.string(),
  kind: teacherCredentialKindSchema,
  body: z.string(),
  subject: z.string(),
  number: z.string().nullable(),
  approvalType: teacherApprovalTypeSchema.nullable(),
  issuedOn: z.string().nullable(),
  validUntil: z.string().nullable(),
  proposalSentOn: z.string().nullable(),
  portalJoinedOn: z.string().nullable(),
  portalLeftOn: z.string().nullable(),
  fileId: z.string().nullable(),
  state: z.enum(CREDENTIAL_STATES),
  /** Another one that stands, of the same council or university and subject, runs longer: nothing is chased for this one. */
  replaced: z.boolean(),
  endedReason: credentialEndReasonSchema.nullable(),
  endedOn: z.string().nullable(),
});
export type TeacherCredentialView = z.infer<typeof teacherCredentialSchema>;
export const credentialTeacherSchema = z.object({
  membershipId: z.string(),
  name: z.string(),
  /** The day they left the college; null for whoever is on the staff. */
  leftOn: z.string().nullable(),
  /** Whether a university's approval holds today. */
  approved: z.boolean(),
  rows: z.array(teacherCredentialSchema),
});
export type CredentialTeacher = z.infer<typeof credentialTeacherSchema>;
export const teacherCredentialsSchema = z.object({
  canWrite: z.boolean(),
  /** The college's own university, as its profile says. */
  university: z.string().nullable(),
  /** Whoever teaches and is on the staff today, the principal among them, each once; for a teacher, themselves. */
  items: z.array(credentialTeacherSchema),
  /** Whoever has left with a council's registration or number that stood: the leaving is entered on the council's site too. Empty for a teacher. */
  left: z.array(credentialTeacherSchema),
  /** People, not rows. Null for a teacher. */
  counts: z.object({ teachers: z.number().int(), unapproved: z.number().int(), ending: z.number().int(), lapsed: z.number().int(), joiningNotEntered: z.number().int(), leavingNotEntered: z.number().int() }).nullable(),
});
export type TeacherCredentials = z.infer<typeof teacherCredentialsSchema>;
export const teacherCredentialsQuerySchema = z.object({ membershipId: id.optional() });
