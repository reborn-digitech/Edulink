import { z } from "zod";
import { realDateKey } from "./calendar-keys";
import { ELIGIBILITY_TESTS } from "./teacher-history";
import { facultyAppointmentExactSchema, facultyDesignationSchema, facultyQualificationSchema, selectionModeSchema } from "./iqac";

/**
 * teacher-list: the teachers of a year row by row, as the national survey and the ranking ask for them, and the other
 * staff counted by group, sex and category (module IQAC, 24 December 2026). Read from the records; nothing is kept.
 */

/** The four groups of the survey's table of staff who do not teach (AISHE manual for colleges, 2025-26, page 22), a clerk, a driver and a laboratory attendant being of group C. */
export const STAFF_GROUPS = ["A", "B", "C", "D"] as const;
export const staffGroupSchema = z.enum(STAFF_GROUPS);
export type StaffGroup = z.infer<typeof staffGroupSchema>;

/** What a row still lacks for the returns. */
export const TEACHER_LIST_GAPS = ["RECORD", "SEX", "CATEGORY", "BIRTH", "SELECTION", "SUBJECT", "SERVICE", "JOINED"] as const;
export const teacherListGapSchema = z.enum(TEACHER_LIST_GAPS);
export type TeacherListGap = z.infer<typeof teacherListGapSchema>;

export const teacherListQuerySchema = z.object({ year: z.coerce.number().int().min(2000).max(2100).optional() });

const sex = z.enum(["M", "F", "T"]).nullable();
export const teacherListRowSchema = z.object({
  membershipId: z.string(),
  name: z.string(),
  sex,
  /** As the staff record holds it; null: not on record. */
  category: z.string().nullable(),
  bornOn: realDateKey.nullable(),
  department: z.string().nullable(),
  designation: facultyDesignationSchema.nullable(),
  appointment: facultyAppointmentExactSchema.nullable(),
  selectionMode: selectionModeSchema.nullable(),
  qualification: facultyQualificationSchema.nullable(),
  degreeSubject: z.string().nullable(),
  tests: z.array(z.enum(ELIGIBILITY_TESTS)),
  netSetQualified: z.boolean(),
  /** The first day in service anywhere, the day of joining the college, and the leaving day where it falls in the year. */
  serviceFrom: realDateKey.nullable(),
  joinedOn: realDateKey.nullable(),
  leftOn: realDateKey.nullable(),
  /** Whether the survey counts them: in service on its day. */
  onTheDay: z.boolean(),
  /** Teaching before joining and the time here, up to the survey's day or the leaving day; null where the joining day or the faculty record is missing. */
  experienceMonths: z.number().int().nullable(),
  missing: z.array(teacherListGapSchema),
});
export type TeacherListRow = z.infer<typeof teacherListRowSchema>;

export const otherStaffRowSchema = z.object({
  /** The survey's table keeps the library's staff apart. */
  library: z.boolean(),
  group: staffGroupSchema.nullable(),
  category: z.string().nullable(),
  men: z.number().int(),
  women: z.number().int(),
  transgender: z.number().int(),
  sexNotSaid: z.number().int(),
  total: z.number().int(),
  /** Of the total, those on contract or part-time. */
  onContract: z.number().int(),
});
export type OtherStaffRow = z.infer<typeof otherStaffRowSchema>;

export const teacherListSchema = z.object({
  year: z.number().int(),
  /** The survey's day: 31 December of the year, or today while that is still ahead. */
  day: realDateKey,
  /** Those in service on the day first, then whoever else served in the year. */
  teachers: z.array(teacherListRowSchema),
  others: z.object({ total: z.number().int(), rows: z.array(otherStaffRowSchema), /** Those whose record names no group. */ noGroup: z.array(z.object({ membershipId: z.string(), name: z.string() })) }),
});
export type TeacherList = z.infer<typeof teacherListSchema>;

/** The words of the two files, in English as the survey prints them (iqac-filing-text.ts says why these are not dictionary keys). */
export const TEACHER_LIST_TEXT = {
  serial: "No.",
  sex: "Gender",
  category: "Social category",
  bornOn: "Date of birth",
  department: "Department",
  selection: "Selection mode",
  selectionModes: { DIRECT: "Direct", CAS: "Career Advancement Scheme (CAS)", PROMOTION: "Promotion" },
  degreeSubject: "Subject of the highest qualification",
  tests: "Eligibility tests passed",
  netSet: "NET, SET or SLET",
  serviceFrom: "First joined service",
  joinedOn: "Joined the college",
  leftOn: "Left the college in the year",
  onTheDay: "In service on {day}",
  experience: "Experience in months up to {day} or the leaving day",
  religion: "Religious community",
  disability: "Person with benchmark disability (PwBD)",
  yes: "Yes",
  no: "No",
  who: "Listed: every teacher in service at any time in {year}, with the principal and with visiting and part-time teachers. The survey asks for those in service on {day}; the ranking's table of teachers also asks who has left.",
  months: "Experience is the teaching years before joining, as the faculty record has them, and the time at the college, to the nearest month.",
  notHeld: "Religious community and disability are not kept on the platform, so these two columns are blank.",
  pan: "The income tax number (PAN) is left out of this file. The survey asks for it: the office enters it on the survey's site itself.",
  notInFile: "The survey also asks for each teacher's country, e-mail address, mobile number and job status and the discipline group of the degree. They are not in this file.",
  staffType: "Staff type",
  library: "Library staff",
  other: "Other non-teaching staff",
  group: "Group",
  noGroup: "Group not on record",
  onContract: "Of these on contract or part-time",
  all: "All",
  whoOthers: "Counted: staff who do not teach, in service on {day}, each person once. Somebody who also teaches is in the list of teachers.",
  groups: "Group A: senior officers. Group B: middle-level officials. Group C: clerks, drivers, technical and laboratory staff. Group D: messengers and peons.",
  notHeldOthers: "Disability and religious minorities are not kept on the platform, and the staff record does not ask about the economically weaker section (EWS), so none of them is counted here.",
  physical: "The survey also keeps the physical education staff apart. The platform does not tell them from the others.",
} as const;
