# 0002 — Minors' data: what EduLink holds about a child, who sees it, and why

Status: accepted (Phase 6). Fulfils decision 4 of [0001](0001-mobile-monorepo-and-production.md). Amended 14 November 2026 (texts, bus boardings, enquiries and expert applications kept one year, and a STOP never forgotten, [below](#amendment-of-14-november-2026--one-year-then-deleted-and-a-stop-never-forgotten)). Amended 23 December 2026 (whom a college seat was set aside for, and a college student's own phone and email, [at the end](#amendment-of-23-december-2026--whom-a-college-seat-was-set-aside-for-and-a-students-own-phone-and-email)); 22 December 2026 (an adult college student's mentor), 23 December 2026 (what of a person the assistant never reads) and 24 December 2026 (a college's case desk, its councils' letters, the code of conduct and four facts about teaching; and a college student's national numbers, registration with the university and second programme), each at the end.
Written from the code as it stands on 2026-09-08 — every row cites the file it was read from. Where the code does less than a policy should, the [Gaps](#gaps) section says so; nothing below is a promise the code does not keep. See also decision 0012 (its points accepted 26 November 2026, its text 4 December 2026), "The amendment to point 32", which decides who counts as under eighteen where no date of birth is on record, and that only a school's office adds or changes a student's date of birth; row 2 of the inventory below is read with it. See also decision 0013 (accepted 5 December 2026), which says which school's office writes a person's date of birth, legal name and PEN where the person belongs to more than one school, how a school the operator has not checked keeps a pupil's PEN on its own record until the check, when two accounts are joined, and what another school is told; rows 2 and 28 of the inventory below and the section on rights and requests are read with it.

## Frame

- **The school is the data fiduciary** (DPDP Act 2023 s.2(i)): every row about a pupil belongs to one school's tenant (`apps/web/prisma/schema.prisma` header; `apps/web/prisma/rls.sql`), the school's office creates the account or issues the code that does (`apps/web/src/lib/intake.ts`, `apps/web/src/app/join/actions.ts`), and that school's staff, the child's own guardians and the child read it, with the people a consent opens it to (rows 13, 16 and 36) and the company's team as said next. Whoever runs the server is a **processor** (s.2(k)): the operator flag by itself opens three tables, `School`, `Invite` and `SchoolModule` (`SUPERUSER_TABLES` in `apps/web/scripts/gen-rls.ts`), and every other row is reached by binding the one school being looked at (`withSchoolAccess`, `apps/web/src/lib/superuser.ts`). **That access is always on**, as it has been since 9 August 2026: the company's team can open any school at any time, with no request and no reason, and sees its numbers, its bulletin posts and the list of its people by name and role, with search; each visit is an `OperatorAccess` row (at most one an hour) the school reads in its Safety Centre, and each read is an audit row of counts ([decision 0009](0009-operator-access-always-on.md); corrected on 14 November 2026, [below](#amendment-of-14-november-2026--what-the-public-texts-say)).
- **A child is anyone under 18** (s.2(f)). The code agrees: `isMinor = age < 18` (`apps/web/src/app/join/actions.ts:246`, `apps/web/src/lib/birthdate.ts`). `CONSENT_AGE = 13` (`apps/web/src/lib/constants.ts:339`) only sets a `needsConsent` flag in audit metadata — see Gaps.
- **Verifiable parental consent** (s.9(1)) is the guardianship. It is recorded as `Guardianship.consentSharingAt` / `consentNotificationsAt` (schema) and is set in exactly three places: a parent claiming the child with the student code **and** the child's date of birth as second factor (`apps/web/src/app/join/actions.ts` `claimChild`); a parent accepting the office's invitation, which the office cannot accept on their behalf (`apps/web/src/lib/parent-link.ts`, `apps/web/src/app/invite/[token]/actions.ts`); and the school's **stand-in guardianship** for a pupil no parent has claimed yet, revoked the moment a real parent arrives (`apps/web/src/lib/standin-guardian.ts`). A second, separate consent gates anything that sends a child's name out of the school: competition entries (`CompetitionEntry.parentConsentAt`, `giveConsent` in `apps/web/src/lib/competitions.ts`) and an outside mentor's first message (`apps/web/src/lib/mentoring.ts`).
- **No behavioural monitoring, no targeted advertising, no tracking library** (s.9(3)): see [What the app does not do](#what-the-app-does-not-do). Since the transport module the platform does keep where a school **bus** was during a trip and when each pupil was ticked on and off it (rows 31 and 34), so the bare words "no tracking" are no longer used in any public text ([amendment below](#amendment-of-14-november-2026--what-the-public-texts-say)); whether either is "tracking" of a child in the Act's sense is **counsel's to say**. The DPDP Rules 2025 exempt educational institutions from parts of s.9 for educational activities and pupil safety (Fourth Schedule) — **counsel to confirm** the final text and that a school using EduLink is covered; this policy does not rely on it.
- Store guidance mapped: Apple App Review Guidelines 5.1.1 (data minimisation, consent), 5.1.2 (use and sharing), 5.1.4 (Kids: no personal or device information to third parties); the app is **not** submitted in the Kids Category (1.3). Google Play: Families policy (mixed audience), Data safety, Permissions, Account deletion. The store forms are answered row by row in `apps/mobile/store/privacy-answers.md`.

Access rules cited below: the row-level policies in `apps/web/prisma/rls.sql` (generated by `apps/web/scripts/gen-rls.ts`; `app.school_ids` per transaction, `app.user_id` for a person's own rows, `OWN_RECORD_READABLE` for a child's portable record); the application chokepoint `apps/web/src/lib/tenancy.ts` (`assertStudentAccess` — a teacher sees only pupils in a class they teach; `assertGuardianAccess` — an ACTIVE guardianship; `assertClassAccess`); the per-endpoint access lists in `apps/web/src/lib/api-catalog/*.ts`, which the OpenAPI document carries as `x-access` and the contract suite proves. "Office" below means ADMIN, and PRINCIPAL where the catalog lists it.

## Data inventory

Stored on the server means the Postgres database (`DATABASE_URL`); uploaded files sit under `STORAGE_DIR` on the server's disk or, when `STORAGE_BUCKET` is set, in an S3-compatible bucket the server alone holds the keys to (`apps/web/src/lib/storage.ts`, `blob-store.ts`). On the phone the only stores are: **expo-secure-store** for the keys in `KEYS` (`apps/mobile/src/lib/storage.ts`, `storage-platform.native.ts`); the **SQLite outbox** `edulink-outbox.db` for writes queued while offline, each row deleted the moment the server accepts it (`apps/mobile/src/lib/outbox.ts`, `outbox-platform.native.ts`); and **React Query in memory**, fresh for 5 minutes and dropped after 30 minutes unused or when the process ends (`apps/mobile/src/lib/query.ts`). Basis codes: **E** = the school processing for education under the guardianship consent above; **C** = a separate consent; **P** = the person's own preference; **S** = security and integrity of the service (s.8(5)).

| # | Data about a child (model / file) | Purpose | Who can see it (rule) | Stored | Retention as coded | Basis |
|---|---|---|---|---|---|---|
| 1 | **Identity**: name, preferred name, login handle or email, avatar (preset or an uploaded photo), bio (`User`; `apps/web/src/app/(app)/student/profile/form.tsx`) | Naming the pupil on the roll, the register, the bulletin | School staff (directory, `GET /api/v1/admin/people` ADMIN); teachers of the child's classes (`assertStudentAccess`); guardians (`assertGuardianAccess`); the child; classmates see name and avatar on approved bulletin posts and comments | Server. Phone: `Me` from `/api/v1/me` in memory | Kept. A membership ends with `leftAt`, never a delete (`apps/web/src/lib/school-record.ts`, `membership.ts`). `User` rows are deleted only as orphans of an operator's whole-school deletion (`deleteSchoolEntirely`, `apps/web/src/lib/superuser.ts`) or by the office's `removeMembership`, which refuses when any mark, register line, hand-in or report card exists (`apps/web/src/lib/membership.ts`) | E |
| 2 | **Date of birth** (`User.birthdate`) | Second factor when a parent claims the child; age (`isMinor`); staff birthday calendar | Office (`birthdate-panel.tsx`); staff calendar; **pupils' birthdays are shown to staff only**, never to classmates (`apps/web/src/lib/birthdays.ts`); guardians; the child (locked once set, `student.birthdateLocked`) | Server only; the phone never asks for or shows it | Kept; the office may correct it (`setBirthdateAction`) | E, S |
| 3 | **Class, roll, student code, grade** (`Membership.studentCode/gradeLevel`, `Enrollment`, `Class`) | Placing the child in a class; the code a parent claims with | Staff; teachers of the class; guardians; the child (own code on the profile). The code is unique platform-wide and rate-limited per code on a claim (`claimChild`) | Server; phone in memory | Kept; enrolments are marked REMOVED, not deleted (`superuser.ts`, `cohort.ts`) | E |
| 4 | **Guardianship**: who the parent is, relation, status, the two consent timestamps (`Guardianship`) | The consent record itself; which schools a parent may see (`apps/web/src/lib/tenant-request.ts`) | The office (directory, invites); the parent; a class teacher sees only that a guardian exists or not (`teacher/class-detail.tsx`) | Server | Kept; REVOKED on departure for the school's stand-in only, a real parent's link deliberately survives the school (`school-record.ts:280-292`) | E (this *is* the consent) |
| 5 | **Attendance**: status, note, when and by whom (`AttendanceSession`, `AttendanceRecord`) | The register | Teachers allowed to take that class's register (`ClassTeacher.canTakeAttendance`, `assertClassAccess`); office and principal (`/api/v1/admin/attendance/history`); guardians (`GET /api/v1/family/attendance` PARENT); the child as figures on the overview and report card | Server. Phone: the teacher's marks wait in the SQLite outbox until sent (`teacher/register.tsx`, `writeOrQueue` in `teacher/support.tsx`) | Kept for the school's record (`school-record.ts` "NOTHING IS DELETED"); the leaving certificate carries counts only. **After the window only the office writes**, as decided on 2026-11-14 (TA-285): a class teacher or a cover may save or change a day's register for 14 days after its date, worked out on the school's clock when saving (`REGISTER_CORRECTION_DAYS`, `registerClosedFor` in `apps/web/src/lib/register-duty.ts`), and after that only the office (ADMIN), a register never taken that day included; a waiting register the phone sends later than that is refused and goes to the office; reading a past day and an attendance device's punch are unchanged, nothing is stamped into `finalizedAt`, and college lecture registers keep their own rule. Every save's audit row (`attendance.mark`) names each pupil whose mark changed, by membership id, with the old and the new mark, never a name or a note | E |
| 6 | **Marks and grades**: score, letter, comment, exam grid (`Assignment`, `Grade`, `ExamSlot`) | Assessment | Teachers of the class and the office (`POST /api/v1/marks` TEACHER, ADMIN; sheets also PRINCIPAL); guardians and the child (`GET /api/v1/family/exams` STUDENT, PARENT) | Server. Phone: queued marks in the outbox; **screenshots refused** while the marks sheet or a report card is up (`usePrivateScreen`, `apps/mobile/src/lib/private-screen.native.ts`, used by `teacher/marks.tsx` and `family/exams.tsx`) | Kept; a grade change is audited ("who changed this child's grade", `apps/web/src/lib/audit.ts`) | E |
| 7 | **Report cards**: snapshot marks, attendance figures, the teacher's remark, practice annexure (`ReportCard`, `ReportCardItem`) | A document issued to the family | Class teacher and office; guardians and the child (`/api/v1/family/report-cards`). **Outlives the membership**: readable by the child and their active guardians with no school bound (`OWN_RECORD_READABLE` in `gen-rls.ts`; `apps/web/src/lib/student-record.ts`) | Server; phone in memory, screenshots refused | Permanent by design (a document, not a query — schema comment on `ReportCard`) | E |
| 8 | **Assignments and hand-ins**: text, attachments (`Submission`; `UploadTicket` for a phone upload) | Homework | The child, active guardians, teachers of the class, the office — **not classmates** (`authorizeFileRead`, `apps/web/src/lib/files.ts`) | Server (files on disk, random names, outside `public/`); **EXIF (including GPS) is stripped** from a photographed page before it touches disk. Phone: words and photographs of the work — the camera (`apps/mobile/src/lib/camera.ts`, the one permission the app asks for beyond notifications, at the first hand-in) or one picture through the system document picker; never the photo library — each uploaded under an `UploadTicket` and named in `POST /api/v1/family/student/submissions`, which attaches only this pupil's own unspent tickets (`SubmitPanel` in `family/assignments.tsx`) | Kept; unreferenced files are reclaimed by `files:reclaim` (`apps/web/src/lib/orphans.ts`, `jobs.ts`) | E |
| 9 | **Remark threads** about one pupil (`RemarkThread`, `RemarkMessage`) | Teacher ↔ guardian notes | The teacher who owns it, the office, the child's active guardians; **not other teachers and not the child** (`apps/web/src/lib/remarks.ts`) | Server; phone in memory | Kept | E |
| 10 | **Direct messages** (`Conversation*`) | A person writing to a person inside one school | Participants only. A pupil may write to staff and only staff, never another pupil or a parent (`mayConverse`, `apps/web/src/lib/conversations.ts`) | Server. Phone: a queued message waits in the outbox (`teacher/room.tsx`, `writeOrQueue`) | Kept | E |
| 11 | **Bulletin**: posts, comments, reactions, "seen" acks, and the **photos** in posts (`Post`, `Comment`, `Reaction`, `PostAck`; `Post.media`) | The school's notice board | The whole school for SCHOOL posts, the class for CLASS posts; a **pupil's post is PENDING until a teacher or admin approves it**, pupils' comments held the same way, the reaction set is fixed and kid-safe (`apps/web/src/lib/bulletin.ts`); a GLOBAL post crosses schools only when APPROVED and published by the school. A circular (a post asking for an acknowledgement) also records who was told, who opened it (`PostRead`) and who acknowledged (`PostAck`), read family by family by the office, the head and the class's teachers (`apps/web/src/lib/circulars.ts`) — a delivery checklist, never a ranking | Server; **EXIF (including GPS) is stripped before a photo touches disk** (`apps/web/src/lib/image-metadata.ts`). Phone: drawn through `/api/files` with the bearer token by `expo-image` (`family/bulletin.tsx`); the phone cannot post a photo in this release | Kept; a school may hide a global post for its own people (`GlobalPostHide`) | E |
| 12 | **Practice progress**: attempts, every answer, mastery level, badges (`QuizAttempt`, `QuizResponse`, `QuizMastery`, `EarnedBadge`, `PracticeAssignment`) | Adaptive practice | The child; guardians (`GET /api/v1/family/practice` PARENT); the class's teacher (`/api/v1/staff/practice` TEACHER, `practice-insights.ts`). School-scoped on purpose: "a list of a nine-year-old's wrong answers … must not cross a school boundary" (schema, `QuizTopic`) | Server; phone in memory | Kept; badges outlive the year and the membership (`EarnedBadge.permanent`, `student-record.ts`) | E |
| 13 | **Competition entries**: the child's name, score and rank against an organiser (`CompetitionEntry`) | Entering a competition | The child's school; the organiser; **never another school** — standings carry no children (`CompetitionStanding`, schema). Inert until a guardian consents (`competitions.ts`) | Server | Kept; a refused consent is not left as a row (`competitions.ts:425`) | **C** (s.9(1) for each entry) |
| 14 | **Parent–teacher meetings** (`MeetingBooking`: child, parent, note) | Booking a slot | The teacher, the parent, the office | Server; phone in memory | Kept, cancelled rows kept with the reason | E |
| 15 | **Teacher-review answers** by a pupil (`ReviewResponse`) | The school's review round | **Stored and never shown**: every read aggregates, the respondent is never traceable (schema comment) | Server | Kept | E |
| 16 | **Mentoring / expert messages** with a child (`MentorThread`, `MentorMessage`) | A school-arranged mentor | Always the child's guardians and the school's admins as well as the child and the mentor; the expert has no tenant access until a guardian consents (`mentoring.ts`, `tenant-request.ts`). For a college student of 18 or more, see the [amendment of 22 December 2026](#amendment-of-22-december-2026--an-adult-college-students-mentor) | Server | Kept; closing removes the expert's access on the next request | **C** |
| 17 | **Leaving certificate / portable record** (`SchoolRecord`: name, code, birthdate, class, conduct, counts; frozen at issue) | What a child carries to the next school | The child, active guardians, the issuing school's admin (`certificateFor`, `school-record.ts`); travels on `studentUserId` and survives even the school's removal (`School.removedAt` comment) | Server | Permanent; a mistaken departure can be undone (`undoDeparture`) | E |
| 18 | **Notifications** about the child (e.g. "absent today" to a guardian) (`Notification`) | Telling people | The recipient only | Server; phone in memory (`(app)/notifications.tsx`). The **title and body also pass through Expo's push service and Apple/Google** to reach the phone (`apps/web/src/lib/expo-push.ts`) | **Auto-read after 90 days, read ones deleted after 365, unread never deleted by the tidy**; a school may set its own numbers (`School.notifAutoReadDays/notifExpireDays`, `apps/web/src/lib/notification-housekeeping.ts`; job `notifications:tidy` 03:30 daily, `jobs.ts`); the person can clear read ones (`apps/web/src/app/(app)/notifications/actions.ts`) | E, P |
| 19 | **Push token and device model** (`DeviceToken`: Expo push token, platform, `Device.modelName`) | Delivering push | The server only; sent to Expo to route the message | Server. Registered after sign-in and on every start (`apps/mobile/src/lib/push.ts`) | **Deleted on sign-out** (`unregisterPush` → `DELETE /api/v1/me/devices`), retired when Expo says `DeviceNotRegistered` or after five failures (`expo-push.ts`) | S |
| 20 | **Session** (`Session`: token hash, active school and role, `userAgent` = "EduLink app", `ip` from `x-forwarded-for`, timestamps) | Staying signed in | The person (device list, `/api/v1/me/sessions`, `apps/web/src/app/account/device-list.tsx`); the server | Server holds the **hash** only. Phone: the raw token and `{sessionId, expiresAt}` in **expo-secure-store** (`KEYS.token`, `KEYS.session`), read per request, never in React state (`apps/mobile/src/lib/session.tsx`, `api.ts`) | A web sign-in lasts a fixed 30 days from signing in and does not slide (the cookie's life cannot be reset from a page read); the phone's 30 days slide when it is used, to at most 180 days from signing in (`SESSION_TTL_DAYS`, `SESSION_ABSOLUTE_MAX_DAYS`, `apps/web/src/lib/session.ts`; an operator's is 7 days); removed from the phone on sign-out and on any 401; a person can sign out every other device. The row itself is deleted 7 days after it expires or is revoked (`retention:sweep`, `apps/web/src/lib/retention.ts`; `RETENTION_SESSION_DAYS`) | S |
| 21 | **Sign-in tokens** (`AuthToken`: magic link, first-sign-in code, parent claim, email verify; `Invite`) | Getting in | Nobody reads them; hashes only | Server | Magic link 20 min, email verify 48 h, invite 14 days (`constants.ts`); marked consumed. An `AuthToken` row is deleted 7 days after it expires or is used (`retention:sweep`; `RETENTION_TOKEN_DAYS`); `Invite` rows stay as the school's list | S |
| 22 | **Audit log** (`AuditLog`: actor, action, target, ip, meta) | "Who changed this child's grade" | The school's admin in the Safety Centre (`apps/web/src/lib/safety.ts`); operator-only rows carry no school | Server | **Two years** (`RETENTION_AUDIT_DAYS`, default 730; 0 keeps every row forever), pruned by `retention:sweep` — the one deletion of this table, and it writes its own row saying how many it took and from which school | S |
| 23 | **Safety reports** filed by or about a child (`Report`) | Reporting a post, comment or person | The school's admin (`safety.ts`) | Server | Kept with the decision | S |
| 24 | **Problem and crash reports** from the app (`POST /api/v1/app/report`; `apps/mobile/src/lib/crash.ts`, `version.ts`; `apps/web/src/lib/app-release.ts` — landing this phase) | Fixing the app | Written as an `AuditLog` row of the person's school; a PROBLEM report notifies the school's admins; the operator reads the crash rows | Server: kind, message (truncated), the **screen name**, platform, OS, model, app version and build, and only **whether** a stack was present. Phone: the last crash waits in secure store (`KEYS.crash`) until the next signed-in start posts it, then is removed | As the audit log: two years. Rate-limited per person | S |
| 25 | **Preferences** (`User.prefs`: theme, language, notification channels, quiet hours) | The person's choices | The person | Server; the language also in the phone's key store (`KEYS.locale`) | Kept | P |
| 26 | **Health and emergency card**: blood group, allergies, conditions, medicines, diet, notes for teachers, the family doctor, up to three people to call; the school's check-ups (`HealthCard`, `HealthCheck`; `apps/web/src/lib/health.ts`) | Knowing what to do before the ambulance question is asked; the dining hall and the school trip | The office and the head for any pupil of the school; a teacher for the pupils of their own classes (`assertStudentAccess`); active guardians (`assertGuardianAccess`); **not the child in this release, never classmates**. Written by the office, the head and the guardians as a whole card; only the office and the head record a check-up. Every write is audited as a kind of change, never the text (`health.update`, `health.check`) | Server. Phone: in memory, drawn from `/api/v1/family/health` and `/api/v1/staff/pupils/{id}/health`; a printable card at `/health/cards/<id>` for the school bag | Kept with the membership; health is sensitive personal data under the DPDP Act and the card is a whole the family can clear field by field | E |
| 27 | **Incident and sick-room log**: what happened, what was done, kind and severity, the follow-up notes, whether and when the family was told (`Incident`, `IncidentNote`; `apps/web/src/lib/incidents.ts`) | The school's record of a child's bad day, and telling the family at once | Recorded by the teacher who was there (own classes, `assertStudentAccess`) or the office; read by the same staff and the head; active guardians read their child's, read-only (`GET /api/v1/family/incidents`); **not the child, never classmates**. The record is never edited; follow-up is appended as notes; the office or the head closes it. Guardians are told at recording time by push and, where the school has texts on, by text (`incident` template), and the record carries the time. Audit rows carry kind and severity, never the words (`incident.record`, `incident.note`, `incident.close`). **A safeguarding concern** (kind `SAFEGUARDING`, `INCIDENT_STAFF_ONLY_KINDS` in `packages/contracts`) is narrower, as the owner decided on 2026-11-14 (TA-108), because the person it is about may be a guardian: it is read only by the office, the head and the person who recorded it, and other teachers of the class neither find it in the list nor open it by its id nor count it on the roster; it is left out of the family's list, notices, texts and export and of the pupil's own page, those recorded before the decision included; and the form has no "Tell the family" box for it, the server telling nobody whatever a request asks — **counsel to confirm** leaving it out of a guardian's export (s.11) | Server; phone in memory | Kept with the membership; a child protection record a school is expected to hold | E |
| 28 | **Pupil record for certificates and filings**: father's and mother's names, place of birth, nationality, religion, caste and category, mother tongue, home address, admission register number and date, class at admission, last school, UDISE+ PEN; and for the UDISE+ and board filings, gender, the name and the parents' names in the school's script, below-poverty-line and economically-weaker-section flags, the type of disability from the portal's list, and blood group; and since 2026-09-24 the previous school's transfer certificate number and date, each parent's occupation and the family's annual income (the RTE and EWS verifications), the roll number the school assigned in the present class (on the enrolment, the office's to set), and religion and category as coded choices so the filings code them exactly (`PupilRecord`, `Enrollment.rollNumber`; `apps/web/src/lib/pupil-records.ts`). The staff record likewise carries the teacher's date of birth and first day in service for the DCF (`StaffRecord.birthdate`, `serviceJoinedOn`). **No Aadhaar**: the app has no column for it and never asks; the UDISE+ sheet's Aadhaar columns go out blank. The **PEN lives on the account** (`User.penNumber`, eleven digits, unique across the platform) and the record mirrors it: the office finds a pupil by it, the people search matches it, and an intake row or an admission that carries it with the date of birth links the pupil's existing account rather than minting a second — the other school's name, class and record stay behind the fence; a PEN alone opens only whether the pupil is on a roll on Shalaghar or has left one. The number is the admin's to enter once; a correction is a `PenChangeRequest` the principal and an active guardian must both approve (the head alone when no guardian is linked), audited by action and never by number. | Filling a transfer, leaving, bonafide, character or study certificate the way the board's format requires, without asking the family each time; and the UDISE+ student sheet, the enrolment tables and the board's candidate list (`apps/web/src/lib/filings.ts`), which only an admin cuts and every cut of which is audited as `compliance.export` with the kind and the count — the same sensitive action as the register export — and never a child's name in the log. A family's request for a certificate (`CertificateRequest`: the kind and what it is for, e.g. "a bus pass") is read by the pupil, their guardians and the office, answered by issuing or declining with a reason, and audited by kind, never by purpose. | The office (reads, corrects, asks); the family — an active guardian or the pupil — reads and writes it; a teacher of the pupil's class reads it. Classmates never. The audit log records which fields changed, never their values. | `PupilRecord`, one row per membership. | Kept while the membership stands; goes with the membership on removal. An issued certificate keeps its own frozen copy of the values it printed (`IssuedCertificate.dataJson`). | E |
| 29 | **Admission application**: the child's name, date of birth, grade applied for, last school and home address, the applicant's name, phone and email, the documents the family attached (a birth certificate, a photograph, a report), the entrance-test sitting and result, the offer and the answer (`Application`; `apps/web/src/lib/admissions.ts`). **No Aadhaar**: the cycle's document list is the school's own words and the app never names it. | Taking a child from a family's form to a seat on the roll without a paper file in the office. | The applicant — the guardian account that applied — reads and writes their own; the school's office (admin, principal) reads every application to its school and moves it along; a teacher never; another school never. A document is readable by the applicant and the office alone. The audit log records the step and the document keys, never the child's details or a score. | `Application`, `EntranceSlot`, under the cycle. | A family the school did not admit is kept while the cycle stands and deleted, documents and all, when the office purges a CLOSED cycle; an admitted child's application stays as the record of how they arrived, and their details move onto the membership and its pupil record (row 28). | E |

**27 rows.** Not about a child and left out: staff leave and staff records, school profile and vacancies, enquiries from prospective parents (an admission application is row 29), the rate-limit buckets (`RateLimit`, keyed by an email, phone or code before any session exists).

## What the app does not do

Verified against `apps/mobile/package.json` and `apps/web/package.json` (no analytics, advertising, attribution, crash-SDK or social packages in either; the jest `transformIgnorePatterns` names `@sentry/react-native` as a boilerplate pattern only — it is not installed).

- **No advertising, no analytics, no tracking SDK, no behavioural profiling, no sale of data.** The only "adaptive" logic is the practice ladder in row 12, which serves the next question and nothing else.
- **No location of a pupil's, a guardian's or a teacher's phone.** The one location the app reads is a **driver's** phone during a bus trip that driver started, which is the bus's position (`expo-location` in `apps/mobile/app.json`; `apps/mobile/src/lib/trip-location-platform.native.ts`; `TripPosition`, row 34 in the [amendment below](#amendment-of-14-november-2026--what-the-public-texts-say)). This line said "No location" until 14 November 2026, which had stopped being true on 4 October 2026. EXIF GPS is still stripped from photos on the server (row 11). **No contacts**, **no cross-app tracking**, no advertising identifier is read.
- **Every network destination the phone talks to:**
  1. the school's own API at `EXPO_PUBLIC_API_URL`, which a release build refuses unless it is `https://` (`apps/mobile/src/lib/api.ts`);
  2. **Expo's push service** — the phone asks Expo for a push token (`getExpoPushTokenAsync`) and the server posts notification titles and bodies to `https://exp.host/--/api/v2/push/send` (`apps/web/src/lib/expo-push.ts`), from where Apple (APNs) and Google (FCM) deliver them;
  3. **Expo's update service** `https://u.expo.dev/<EAS_PROJECT_ID>` for over-the-air JavaScript updates when a project id is configured (`apps/mobile/app.config.ts`, `expo-updates`);
  4. the system browser, opened only on `API_BASE` paths — SSO start and the web pages the app hands off to (`Linking.openURL` sites in `apps/mobile/src`, all prefixed with `API_BASE`).
- **Every third-party destination the server talks to:** the SSO providers on the web sign-in — Google, Microsoft, Apple as plain OIDC, no SDK, each present only when its env vars are (`apps/web/src/lib/sso.ts`; the phone's sign-in screen offers Google); the email transport — SMTP through nodemailer, whichever relay the deployment sets (`apps/web/src/lib/email.ts`); the SMS transport — Twilio by a form POST, no SDK (`apps/web/src/lib/sms.ts`); Web Push endpoints for browser subscriptions (`web-push`, `apps/web/src/lib/notify.ts`); and **Anthropic's API**, used by `apps/web/src/lib/translate.ts` to translate a **question-bank question** the content team types, and since the gigs of 30 September 2026 a question a teacher writes for the bank when that teacher asks for a draft (`draftTranslations`, `apps/web/src/lib/gig-questions.ts`; added here on 14 November 2026) — the input is the question text, never a pupil's data, and it runs only when `ANTHROPIC_API_KEY` is set. And **the assistant's model endpoints** (`ASSISTANT_MODEL_URL`, `ASSISTANT_EMBED_URL`; [decision 0005](0005-assistant-model-endpoint.md)): a person's question, stripped of names, ids, codes, e-mails, phone numbers and links, with public textbook passages, the platform's own help and the person's own allow-listed doors' answers, likewise stripped; the owner's machine during Phases A to D, a zero-retention host only by 0005's amendment.

## What the app deliberately does not hold

Decided 2026-09-29, from the data audit's list of columns no table holds (docs/data-audit/README.md §4). A
column that is absent on purpose is written down here, so that its absence is not taken for an oversight
and filled.

| What | Decision | Why |
|---|---|---|
| Aadhaar number | Never held | As above: the UDISE+ sheet's two Aadhaar columns go out blank and the office enters them on the portal. |
| A bank account for scholarship transfer (DBT) | Never held | An account number beside a child's name is a target with no use inside the app; the scholarship portals take it from the family. |
| Caste certificate and income certificate numbers | Never held | The record holds the category and the income the family states; the certificate is shown to the office, which does not need the app to keep its number. |
| Disability certificate number and percentage; immunisation records | Not held | The record holds the UDISE+ impairment type and the health card holds what a teacher needs on the day. Nothing the app produces prints more. |
| A pupil's photograph | Not held | No paper the app prints carries one, and a photograph of every child is the most sensitive thing a school could store here. |
| Sibling links, transport route or stop, hostel or day scholar, house | Not held for now | No filing, certificate or receipt reads them. To be added when a feature needs one, with its own row above. |
| Free uniform and textbooks, extracurricular activity, stream, vocational course with its trade and job role ids, alternate mobile | Held since 2026-09-30 | Plain answers about schooling, none an identifier or a welfare, health or income fact; on the record's form and the UDISE+ sheet. |
| AAY beneficiary, scholarships received and the NSP code, scholarship amount, the CWSN facility, SLD/ASD/ADHD screening and the SLD type, mainstreamed date, the teacher's national code | Left blank on the sheet | Welfare, income and health facts about a child (and the teacher's portal identifier) are the office's to enter on the portal; each is a decision of its own if a school asks for it (2026-09-30). |
| A pass or fail, a promotion result, a rank | Deliberately not computed | The report card states marks and a band. The UDISE+ sheet states a pass only for a pupil who moved up with last year's card; a repeater's result is left for the office. |

Since the audit these were added and are no longer on its list: each parent's occupation and the family's
income, the previous school's TC number and date, the assigned roll number, a teacher's date of birth and
first day in service, the family's contact number, and up to three people to call on the health card.

## Child-specific rules on the phone

- **Permissions asked for** (`apps/mobile/app.json`): **notifications** (asked after sign-in, refusal is silent, `push.ts`) and the **camera** (asked at a pupil's first photo hand-in, refusal shows a way to the phone's settings and leaves the picker beside it, `camera.ts`). The camera, photo-library and Face ID permissions and their plugins that the foundations had declared were removed in Phase 6 once this inventory found no screen using them (Gap 1, closed); the camera returned with photo hand-ins, alone: `expo-image-picker` is configured with its photos and microphone permissions off, and Android's storage and media-read permissions are blocked in `app.json`, so nothing already on the phone is reachable through the app.
- **Screenshots and screen recording are refused** on the marks sheet and on exams/report cards (`expo-screen-capture` via `usePrivateScreen`, row 6–7).
- **A rooted or jailbroken phone is warned, not blocked** (`useRootedWarning` / `RootedBanner`, `apps/mobile/src/app/_layout.tsx`; strings `security.rootedTitle/Body` in the three dictionaries).
- **The session never leaves secure storage**: the token is read from expo-secure-store on each request and is not held in React state (`session.tsx`, `api.ts`); sign-out removes it, the session meta and the push registration, and calls `POST /api/v1/auth/logout` so the server row is revoked.
- **The pupil's channels are bounded**: messages to staff only (row 10), posts and comments reviewed before anyone sees them (row 11), remark threads not readable by the child (row 9), no private channel with an outside adult (row 16).
- **Nobody creates an account in the app**: sign-in is a password, a magic link, a school-issued first-sign-in code or Google SSO against an account that already exists (`apps/mobile/src/app/(auth)/index.tsx`; "SSO signs people in; it never signs them up", `sso.ts`).

## Rights and requests (DPDP ss.11–13)

- **See**: a guardian sees everything the school holds about the child in the parent views (`/parent/*` on the web, `/api/v1/family/*` on the phone); the child sees their own (`/student/*`, `/api/v1/family/student/*`); the report cards and certificates stay reachable after leaving at `/record` (`apps/web/src/app/account/page.tsx` → `account.recordAction`; `student-record.ts`).
- **Correct**: the child edits preferred name, avatar and bio at `/student/profile`; the office corrects name, class, date of birth and departure in the directory (`apps/web/src/app/(app)/admin/people/actions.ts`: `setBirthdateAction`, `recordLeaving`, `undoLeaving`); a teacher withdraws and reissues a report card; a grade edit is audited.
- **Choose**: a guardian sets which channels and quiet hours at `/parent/settings` (`POST /api/v1/family/settings`); anyone signs out other devices at `/account` (Devices tab).
- **Erase**: the request goes to the **school**, the fiduciary. The office ends the membership (`recordLeaving` — the record is kept, access ends the same moment) or, for an account with no history at all, removes it (`removeMembership`). The operator can remove a school without deleting anyone's records (`removeSchool`) or, on a typed confirmation, **delete a school entirely** with every row that cascades from it and the accounts that then belong to nothing (`deleteSchoolEntirely`, `superuser.ts`). There is **no self-service deletion** in the app or on the web — see Gaps and `ACCOUNT_DELETION_URL` in the store listing; a person's own data export and a guardian's unlink are self-service (Gap 5).
- **Grievance**: `SUPPORT_EMAIL` in the store listing; a problem report from the app (`More → Report a problem`, row 24) reaches the school's admins with a reference the person can quote.

## Store-submission checklist

Cited by `apps/mobile/store/privacy-answers.md` and both listings.

1. [ ] Privacy policy published at `PRIVACY_URL`, written from this document; `SUPPORT_EMAIL` and `ACCOUNT_DELETION_URL` filled in.
2. [ ] Apple App Privacy answers and Google Data safety answers copied from `privacy-answers.md`; every "collected" line maps to a row above.
3. [ ] No Kids Category (Apple) and no Designed for Families enrolment (Play); Play target audience declared as a mixed audience that includes children under 13; Families policy self-certification: no ads, no analytics SDK, no AAID.
4. [ ] IARC / Apple age questionnaire: users interact (messages, bulletin), UGC moderated (row 11), no location sharing, no purchases, no unrestricted web.
5. [x] Permissions in `app.json` match shipped features and each is named in `privacy-answers.md`: notifications, the camera for a photographed hand-in, and location while the app is in use on a driver's phone during a bus trip (Gap 1; this line said "notifications only" until 14 November 2026). `apps/mobile/test/lib/ta-decision-261-store-permissions.test.ts` fails when `app.json` asks for something the store answers do not name.
6. [ ] Apple Guideline 4.8: the iOS sign-in offers Google SSO; confirm the education-account exception applies, or hide the button on iOS, or add Sign in with Apple (the server already supports `apple`, `sso.ts`).
7. [x] Sign-out on a shared phone clears the outbox, an unsent crash report, the query cache, `expo-image`'s caches and the files handed to the share sheet (Gap 2, closed in Phase 6 and on 2026-10-01).
8. [ ] Push notification text sent through Expo/APNs/FCM is reviewed so a notification never carries more than the app screen would (row 18).
9. [ ] Retention statement in the privacy policy matches rows 18–24 exactly, including "kept for the school's record" where that is the truth.
10. [ ] Counsel's read of DPDP Rules 2025 Fourth Schedule and of `CONSENT_AGE` (Gap 4) recorded here before submission.

## Gaps

Things a policy would like to say that the code does not yet do. Each is a decision or a ticket, not a sentence to soften.

1. **Closed in Phase 6 — permissions declared for features that are not in the code.** `app.json` carried camera, photo-library and Face ID purpose strings, the Android `CAMERA`, `USE_BIOMETRIC` and `USE_FINGERPRINT` permissions and the `expo-image-picker` and `expo-local-authentication` plugins, and no file under `apps/mobile/src` used any of them (hand-ins are text only; the phone cannot upload). The permissions, the plugins and the two modules were removed the day this inventory named them; `KEYS.lock` stays defined for the lock that is still to come. The camera permission and `expo-image-picker` returned later with photo hand-ins (row 8), under the rule this gap set: a permission is declared only by the feature that uses it, and the library permission is still not.
2. **Closed in Phase 6 — sign-out did not clear the outbox or the query cache.** `signOut` removed the token, the session meta and the push registration, and queued rows in `edulink-outbox.db` survived to be replayed under the *next* person's token on a shared phone; React Query's cache survived until it expired. `signOut` now clears the outbox (`clearQueue`, `outbox.ts`) and an unsent crash report before the token goes, and the root layout drops the query cache on the way to signed-out — pinned in `test/lib/session.test.tsx`. The last part closed on 2026-10-01: `expo-image`'s disk and memory caches, which kept bulletin photos after sign-out, are cleared by `signOut` too, and the files the share sheet was handed (a report card, a certificate) are named `relay-shared-*` and removed with them. A shared phone in a staff room is not an edge case.
3. **No retention period is enforced for the school's records** (rows 1–17): the code keeps marks, registers, hand-ins and messages indefinitely, by design ("a school is required to hold them long after the child has gone", `school-record.ts`). That is defensible only if the privacy policy says so and the school, as fiduciary, owns the schedule. The second half of this gap is closed: `retention:sweep` (`apps/web/src/lib/retention.ts`, nightly at 04:00) removes expired and revoked sessions and spent or lapsed sign-in tokens after a week, rate-limit buckets a day after their window, spent upload tickets after a month, the dev outbox after a month, job runs after ninety days keeping each job's last success, and audit rows — which also hold crash and problem reports — after two years, every count a `RETENTION_*` variable the operator may raise, and the audit horizon one they may set to 0 to keep the old promise. It touches none of rows 1–17. Since 14 November 2026 it also takes texts, bus boarding times, closed enquiries and refused or withdrawn expert applications after a year, none of which is the school's record ([amendment below](#amendment-of-14-november-2026--one-year-then-deleted-and-a-stop-never-forgotten)).
4. **`CONSENT_AGE = 13` is a flag, not a gate.** The DPDP threshold is 18 and `isMinor` follows it, but nothing refuses a pupil under 13 (or 18) any action for want of a parent's consent: the stand-in guardianship gives the *school* the consenting seat until a parent claims the child. Whether that is verifiable parental consent under s.9(1), or rests on the educational-institution exemption in the Rules, is the question in checklist item 10.
5. **Partly closed (brought up to date 2026-10-04, campaign finding G-9) — erasure goes through the school; export and unlinking are self-service.** Export: `GET /api/v1/family/export` hands a person their own data as one JSON document (DPDP s.11) — a pupil's own, or one child's for a guardian (`?student=`), with the profile, the record and what the school holds about them (`apps/web/src/lib/api-catalog/family.ts`); an adult college student exports from `/student/account`. Unlinking: a guardian ends their own link from `/parent/settings` (`apps/web/src/app/(app)/parent/settings/unlink-child.tsx`, `DELETE /api/v1/family/children/{membershipId}/link`), refused only when it would leave the child with no guardian and nobody at the school to stand in — so the parent sign-up's "You can unlink from your settings at any time" (`invite.parentSignupNote` in `packages/i18n/src/en.ts`) is now true. What stays open by decision: there is **no self-service deletion**. `/delete-account` (public, the store's `ACCOUNT_DELETION_URL`) explains that the request goes to the school, the fiduciary, which ends the membership (`recordLeaving`) or removes a history-less account (`removeMembership`); the platform-level erasure is still only the operator's whole-school deletion. A self-service delete that silently took a child out of last term's register would be the wrong answer; the privacy policy must say so in these words before a store form is answered from this document.
6. **Closed — uploads may live in a bucket.** `apps/web/src/lib/blob-store.ts` puts uploads in an S3-compatible bucket when `STORAGE_BUCKET` and the `STORAGE_S3_*` variables are set (`src/lib/s3.ts` signs the requests itself; no SDK), and on the server's disk under `STORAGE_DIR` otherwise. The bucket's own versioning or replication rule covers the uploads; the nightly dump covers the database. Row 18 of the network table above gains one destination when a bucket is configured: the bucket's endpoint, which receives the cleaned bytes and never a pupil's name.
7. **Session IP and user agent are stored** for every sign-in, including from the phone (`issueApiSession`, `apps/web/src/lib/api-v1.ts`), and the audit log records an IP with each action. Both are security context; the privacy policy has to name them.
8. **The Hindi and Marathi copy is not native-reviewed** (`packages/i18n/src/hi.ts` header says so of the app; the store listings in `apps/mobile/store/` inherit the caveat).
   Since 2026-10-01 the question bank's Hindi and Marathi carry a per-language reviewed flag (`QuizQuestion.hiReviewedAt` / `mrReviewedAt`, stamped from `/appadmin/translations` and cleared when the English is re-translated): the app records which translations a native speaker has read, and nothing more — native review is a person's job, not the app's, and an unreviewed draft is still served to a child by design.

## Amendment of 14 November 2026 — one year, then deleted, and a STOP never forgotten

The testing analysis of 13 November 2026 (TA-457) found four tables no retention rule covered and nothing deleted: every
text the platform decided on, sent or not (`OutboundMessage`, with the number and the rendered words — a child's name,
an amount, an incident's title — written even while the platform's texting switch is off, and kept after the person
was gone); each pupil's bus boarding and alighting times (`TripBoarding`, though the bus's positions beside them go
after thirty days); closed job and admission enquiries (`Enquiry` and its messages); and refused or withdrawn expert
applications with the identity or qualification document attached (`ExpertApplication`). None of them is the school's
record of a child (rows 1–17, gap 3). Asked, the owner chose the recommendation put to them, on 14 November 2026,
without asking for alternatives:

**Keep one year, then delete, and never forget a STOP. Texts, bus boarding times, closed job and admission enquiries,
and refused or withdrawn expert applications with their document are deleted by the nightly clean-up after one year,
each period an operator dial; the words of a skipped text are blanked at once; the record that a number replied STOP
is never deleted; numbers and words are blanked when a pupil or guardian leaves the school (not on account deletion,
which nobody can do). Counsel to confirm the one-year figure** (the Act's erasure duty, s.8(7), and the Rules'
reported one-year minimum for logs were read only in secondary sources).

How it is built (`apps/web/src/lib/retention.ts`, `apps/web/src/lib/text-retention.ts`, `RetentionConfig` in
`apps/web/src/lib/env.ts`; the operator's Jobs page and `GET /api/v1/operator/retention` show each dial and what is
waiting):

| # | What | Kept | Dial (default, range) |
|---|---|---|---|
| 30 | **Texts** (`OutboundMessage`): the number, the channel, the template, the rendered words and their variables, the status and why it was skipped | One year after the row was written, then deleted by `retention:sweep`. A **skipped** text is written with no words (an empty body, no variables: it was never sent, and the office's report reads who, why and when), and the sweep blanks the words of any skipped text written before. | `RETENTION_TEXTS_DAYS` (365, 32–3650: never under a month and a day, because the school's monthly cap counts this month's rows) |
| 31 | **Bus boarding and alighting times** (`TripBoarding`) | One year after the row, then deleted. | `RETENTION_TRIP_BOARDINGS_DAYS` (365, 30–3650) |
| 32 | **Closed job and admission enquiries** (`Enquiry`, kind `JOB` or `ADMISSION`, status `CLOSED`, with their `EnquiryMessage` rows) | One year after `closedAt`, then deleted with their messages. An open enquiry is not touched. | `RETENTION_ENQUIRIES_DAYS` (365, 30–3650) |
| 33 | **Refused or withdrawn expert applications** (`ExpertApplication`, status `REFUSED` or `WITHDRAWN`) and the stored document they name | One year after the decision (`decidedAt`, or the application's own date where a withdrawal carries none), then the row is deleted and its document with it. A pending or approved application is not touched. | `RETENTION_EXPERT_APPLICATIONS_DAYS` (365, 30–3650) |

- **The STOP rule.** The only record that a number replied STOP is the text the provider refused with error 21610
  (the status callback's "21610: …" or a refusal at send time's "… (code 21610)", `STOP_REPLY`), and the office-entered
  number is never texted again while it stands (`answeredStop`, `messaging.ts`). That row is **never deleted**: past
  the year it loses its words and keeps the number, the error and the school. A notice's resend never picks it up
  or rewrites it, and never clears its error (`resendBroadcastFailures`, `deliverToUser`).
- **Leaving the school.** Nobody can delete their own account (Rights, Erase above), so the moment is the person
  leaving the school: a pupil's departure (`recordDeparture`, every door that records one), a history-less pupil's
  removal (`removeMembership`), a seat given up at a college (`cancelAdmission`), and a guardian whose last active
  link to a pupil on the roll ends (their own unlink, the office's ending of the link, or that pupil's departure or
  removal). Then the number and the words of every text to that person at that school are blanked in the leaving's
  own transaction, a STOP row keeping its number, and the leaving's audit row counts the rows blanked
  (`textsBlanked`), never a number or a word. A guardian with another child still on the roll, a member of staff,
  and the same person's texts at another school are left as they are.
- Each sweep's audit row (`retention.sweep`) carries the counts and the four day dials; nothing deleted here names a
  person in it.

## Amendment of 14 November 2026 — a browser's notices belong to the sign-in that turned them on

The testing analysis of 13 November 2026 (TA-041) found that a browser's push registration named only the person:
pressing Sign out, signing that browser out from another device, or the sign-in running out left the registration
live, and a shared family, library or office computer went on showing the person's notices (a child marked absent, a
new mark, a message) to whoever sat at it. This was taken on the owner's instruction of 14 November 2026, "lets do all
the recommendations for all decisions in one go", given without reading the option list, so the choice is the
coordinating session's recommendation and can be revisited:

**A browser's notices belong to the sign-in that turned them on. Pressing Sign out first switches that browser's
notices off and tells the server; ending the sign-in from anywhere, or its running out after its fixed 30 days, stops
them; no notice is sent to a registration whose sign-in has ended or that names none. A registration made before the
link is neither deleted nor sent to until its own person next opens the site signed in, when the browser links itself
again; a different person signing in on that browser turns notices on themselves and never inherits them.**

Row 20 above is corrected with this: a web sign-in lasts a fixed 30 days and does not slide; only the phone's does.
The inventory gains one row, in the columns of the table above:

| # | Data about a child (model / file) | Purpose | Who can see it (rule) | Stored | Retention as coded | Basis |
|---|---|---|---|---|---|---|
| 34 | **Browser push registration** (`PushSubscription`: the push service's endpoint and the two keys the browser made, the browser's user agent, the sign-in it was made under, counts of failed sends) | Delivering notices to a browser | The server only; the endpoint is called at the browser's own push service (Google, Mozilla, Apple, Microsoft) with the notice encrypted to the browser's key | Server. Written when the person turns notices on (`POST /api/push`), under the sign-in that did it (`sessionId`). The browser keeps its own subscription and, in its local storage, the id of the person who turned notices on there (`apps/web/src/lib/push-client.ts`) | **Sent to only while its sign-in is alive** (`sendPush`, `apps/web/src/lib/notify.ts`). **Deleted on Sign out** (the page unsubscribes the browser and calls `DELETE /api/push` before the form posts, `sign-out-form.tsx`; `destroySession` removes the sign-in's registration as well), when that browser is signed out from another device (`revokeSession`), on sign out everywhere, a password reset or two-step sign-in being turned on (`revokeAllAccess`), when the person turns notices off, and when the push service says the browser dropped it (404/410) or after eight refusals. A registration whose sign-in ran out stays unsent and goes with the sign-in's row seven days later (`retention:sweep`, row 20); one made before the link stays unsent until its own person's next signed-in visit links it (`PATCH /api/push`) | S |

- **The same person only.** A signed-in page asks the server to link the subscription its browser holds to the sign-in
  it now carries (`relinkPush`, from the root layout's runtime). The server links a registration of that same person
  and no other; where it holds none, the browser registers afresh only for the person its local note names. A
  registration that turns out to belong to somebody other than the person now signed in on that browser is unlinked,
  not deleted, so the first person's notices stop there until they sign in on it again.
- **The switch tells the truth.** `GET /api/push` answers "on" only for a registration that belongs to the sign-in
  asking, and counts only registrations whose sign-in is alive; the settings card says that signing out turns
  notices off on this browser (`push.signOutTurnsOff`, in English, Hindi and Marathi).
- **On the record.** Turning notices on (`push.subscribe`), a link made at sign-in (`push.relink`) and a registration
  unlinked because another person signed in on its browser (`push.unlink`) each write an audit row in the same
  transaction as the change; none carries an endpoint, a key or a name.

## Amendment of 14 November 2026 — what the public texts say

The testing analysis of 13 November 2026 found the public texts out of step with the product. TA-261: the privacy
page, the store listings and the store forms' answers said the app holds no location, asks one permission and texts
only reset codes, and that nobody outside the school sees a pupil's data, while since 4 October 2026 a driver's phone
sends the bus's position and each pupil's boarding is timed, absence, fee, circular and incident notices go by text
and WhatsApp, and this document itself still said "No location" and had "notifications only" ticked. TA-410: the
same page, the Safety Centre and this document's first paragraph said the company's team sees nothing inside a
school and looks only for a written reason and a bounded time, while access has been always on since 9 August 2026.

**Decided by the owner on 14 November 2026.** On TA-261 with the words "Yes to all six", answering one table that
gave, for each of six items, what happens today, the coordinating session's recommendation and its main
alternative; the owner had been told beforehand that this one needs their own word because it is a published
statement of what the company collects and keeps, and did not choose among the fuller option lists, so the choice
can be revisited. On TA-410 first on their instruction "lets do all the recommendations for all decisions in one
go", and then, told that it states publicly for the first time that the company's team can read every pupil's name
at any time and that a middle option would instead ask for a reason before names or search, in their own words:
"Yes, say so" ([decision 0009](0009-operator-access-always-on.md)).

**One rewrite of every public privacy text, in English, Hindi and Marathi**, so that counsel reads once: the privacy
page (`privacy.*` in `packages/i18n/src`, drawn by `apps/web/src/app/privacy/page.tsx`), the account-closing page
(`deletion.*`), the home page's sentence (`landing.dataMinors`), the school's sign-up note (`register.dataNote`,
which also no longer promises an export-or-delete-everything setting that does not exist), the Safety Centre's
sentence (`safety.operatorBody`), the three store listings (`apps/mobile/store/listing.*.md`) and the store forms'
answers (`apps/mobile/store/privacy-answers.md`). The bare phrase "no tracking" is gone from all of them: each says
what is kept and for how long. The page's date is 14 November 2026. **Counsel and a native speaker of each language
read the text before go-live step 0.17 and before any school is shown it; that stays on the owner's list.** The Act
and its Rules were read only in secondary copies, so the text claims no legal exemption and nothing here is legal
advice.

### Rows added to the inventory

| # | Data about a child (model / file) | Purpose | Who can see it (rule) | Stored | Retention as coded | Basis |
|---|---|---|---|---|---|---|
| 35 | **The bus's position during a trip**: latitude, longitude, speed, accuracy and the instant, from the **driver's** phone every 10 to 15 seconds of a live trip (`TripPosition`; `apps/mobile/src/lib/trip-location-platform.native.ts`, `trip-positions.ts`; `recordPositions` in `apps/web/src/lib/transport.ts`). The bus, never the rider: no pupil's, guardian's or teacher's phone is asked for a location. The driver agrees to the location sentence once (`consentToLocation`) and the phone asks its own permission at the first trip | Showing the families of the pupils on a bus where it is | The guardians of a pupil allotted to that bus and the school's office, on a map (`apps/web/src/components/transport/family-view.tsx`, `bus-map.tsx`); the driver | Server. Phone: a batch waits in the outbox while there is no signal | **30 days**, then deleted by `retention:sweep` (`RETENTION_TRIP_POSITIONS_DAYS`). Each pupil's boarding and alighting times are row 31: one year | E; the driver's own consent for their phone |
| 36 | **A conversation with the assistant**: what the person typed and the answer shown, and the question as the model saw it, with names, ids, codes, e-mail addresses and phone numbers replaced by placeholders (`AssistantConversation`, `AssistantMessage`; `apps/web/src/lib/assistant/strip.ts`). The assistant is **off unless the company switches it on** (the `ASSISTANT` module, which the operator switches for a school and the school's admin cannot, itself behind a platform switch the operator holds) | Answering a question about the app or a chapter | The person who asked; the use is counted for the school by number, never by word (`AssistantUsage`) | Server. The model **runs on the company's own machine** (`ASSISTANT_MODEL_URL`, `apps/web/src/lib/assistant-env.ts`); nothing is sent to an outside AI company, and a hosted endpoint would be [decision 0005](0005-assistant-model-endpoint.md)'s to allow and this row's to say first | **30 days** after the conversation's last message (`RETENTION_ASSISTANT_DAYS`) | E, P |
| 37 | **A college student's placement application**: the frozen record the student applied with, the offer and the answer (`PlacementProfile`, `DriveApplication`; `apps/web/src/lib/placement.ts`) | Applying to a company's recruitment drive through the college's placement cell | The student, the placement cell, and the **recruiter** of the company whose drive it is, for consented applications only: an adult's applying is the consent, and a student under 18's application waits with no `consentAt` until a guardian agrees (`guardianConsentToApplication`) | Server | Kept with the membership | **C** |
| 38 | **Fees**: what the school asked of a pupil, what was paid, when and by which method, the receipt and any refund (`FeeDemand`, `FeePayment`, `FeeReceipt`, `FeeRefund`; `apps/web/src/lib/fees.ts`) | The school's fee register; money never touches the platform ([decision 0003](0003-fees-money-never-touches-platform.md)) | The office; the pupil's guardians; the pupil from the age the school sets | Server. Card and bank details are typed on the gateway's own page and never reach the server | Kept: the school's financial record | E |
| 39 | **A college result held back**: which student's result of which session, one of five reasons (a mark or the college's marks missing, an answer book being traced, unfair means still to be decided, a record being checked), the exam cell's own note, by whom, and when it was released (`ExamWithheld`; `apps/web/src/lib/exam-withheld.ts`). Unpaid fees are no reason. Also why a student was not entered for a paper of a term, with the attendance percentage where it was short (`Backlog.missedJson`) | Publishing the others' results while one mark or case is open; keeping a missed paper open to be sat later | The controller, the office and the principal; the student reads the reason and never the note; a guardian under the results grant reads that it is held back, not why | Server | Kept with the results | **C** |
| 40 | **A correction of a college student's internal mark**: which student's mark in which test, the mark before and the mark asked for, the reason as it was typed, who asked, who agreed or refused, their note, and when (`InternalCorrection`; `apps/web/src/lib/internal-corrections.ts`) | Putting right a mark typed wrong, or giving one to a student who joined late, after the marks are closed, with two people answerable for it | The course's teacher, the department's head, the controller, the office and the principal; the student reads the mark before and the day it changed, for a released test, and never the reason; the assistant is not given the reason or the note | Server | Kept with the marks | **C** |
| 41 | **A college student's internship**: the company, the city, whether it is on site or online, the sector, the monthly stipend as the student or the cell noted it, the diary, the report and the host's certificate, the supervising teacher's visits with a note, the days of attendance and the marks by item, and why one was cancelled (`Internship`; `apps/web/src/lib/placement-internships.ts`). With it the contact of **one person at the host**, who is not of the college: a name, a post, a telephone number and an e-mail address | Approving, following and judging an internship, and proving it to the councils | The student, the supervising teacher, the placement cell, the head of the department, the office and the principal; a guardian under the placement grant, without the typed reason or the teacher's notes. The contact at the host is shown to the student, the supervising teacher and the placement and quality desks alone; it is not in the student's own export and the assistant does not read it. No stipend is paid here | Server | Kept with the membership | **C** |
| 42 | **Who sat in an examination hall**: present or absent on one paper, the number printed on the answer book and on its supplements, who marked it and when (`Seating`; `apps/web/src/lib/exam-hall.ts`). Never why somebody was absent | The university's packing slip and attendance sheet; telling an absence from a missing mark | The invigilators of that hall, the controller, the office and the principal. The student and the guardians are not shown it: they read the result | Server; nothing is kept on the phone | Kept with the results | **C** |
| 43 | **A case of unfair means in an examination**: its number, what was found as a code, the report, what was taken from the student, the notice, the student's reply, the hearing with who sat at it, the decision, an appeal and its decision, each with its day, and their papers (`Malpractice`, `MalpracticeStep`; `apps/web/src/lib/exam-unfair.ts`) | A fair hearing before a paper is cancelled, and a record that stands in an appeal | The exam controller and the principal; the student reads their own once a notice or a hearing stands or it is decided, with nobody named. The office and the flying squad read that there is a case and how it stands. A guardian, another student and the assistant read nothing of it | Server; a paper is opened through the case alone and held in no cache | Five years after the last decision (`RETENTION_CASES_YEARS`) the words, the steps and the papers are deleted unless a court, the police or a council asked for them or an appeal is open; the number, the code and the decision stay with the results | **C** |
| 44 | **Who holds a sanctioned post of a college**: the post with its order, the category it is reserved for and who pays for it, who holds it since when, who held it before and until when, and why it fell vacant, which can say that its last holder died (`StaffPost`; `apps/web/src/lib/staff-posts.ts`). The category is the post's, from its order, and never its holder's; as it may still say something about them, no page, answer or download puts the two side by side | The register of posts that the accreditation, the national survey and the University Grants Commission ask for; the month in which a principal's or a registrar's post is to be filled | The office writes; the principal and the IQAC coordinator read. The counts by category, men and women are for the office and the principal. The assistant is given neither those counts nor a post's category or the reason it is vacant | Server | Kept with the college; an entry made by mistake can be removed while nobody has held the post | E |
| 45 | **A yearly appraisal of a teacher or a librarian at a college**: what they wrote of their year; the classes they were to take and took, the number of days of approved leave (never which kind, nor why), their papers and, where five or more students answered, the students' average; what the head of department and the principal accepted and remarked; why a sheet was sent back; and what it came to by the UGC's or AICTE's form (`AppraisalSheet`; `apps/web/src/lib/appraisal-rounds.ts`) | The yearly self-appraisal and assessment that the UGC's Regulations of 2018 and AICTE's pay regulations of 2019 ask of a college | The person, their head of department and the principal, and nobody else: not the office, the quality cell or the assistant. The two read nothing of a sheet before it is sent, and the person reads what they wrote once the principal has finished. A notice says only that a sheet has come, come back or is done, and the audit log never what is in it | Server | Kept with the college; a round opened by mistake can be removed while nobody has written in it | E |

### Permissions the phone asks for

Three, each by the feature that uses it (Gap 1's rule), and each named in the table "Permissions the app asks for"
of `apps/mobile/store/privacy-answers.md`, which a test holds to `app.json`: **notifications** (after sign-in);
the **camera** (a pupil's first photographed hand-in); and **location while the app is in use**, precise, on a
**driver's** phone when a bus trip is started, kept sending while the phone is locked for the length of that trip
(iPhone's background location mode and an Android foreground service; "always" location is not requested on either).
The paragraph under "Child-specific rules on the phone" names the first two only and is to be read with this one.

### Every outside company, named

The list under "Every third-party destination the server talks to" predates most of these. As the code stands:

| Company or service | What it carries | When | Where in the code |
|---|---|---|---|
| **Twilio** | Text messages **and WhatsApp messages**: the mobile number and the words, which can name a child. A reset code; and a notice of an absence, of a fee due, overdue or received, of a circular or of an incident | A reset code whenever one is sent to a mobile number; the notices only where the school has turned texts on and the platform's switch is on | `apps/web/src/lib/sms.ts`, `messaging.ts`, `message-templates.ts` (row 30) |
| **Meta** (Facebook, Instagram) | What the school's office chooses to post to the school's own Page or account | Only where a school has connected one and the platform has a Meta app configured | `apps/web/src/lib/social-meta.ts`, `social.ts` |
| **OpenStreetMap** | Map pictures for the bus map: its tile server sees the device's network address and which tiles were asked for, nothing about a pupil | When a bus map is drawn, in the browser or on a driver's phone | `apps/web/src/lib/csp.ts`, `components/transport/bus-map.tsx`, `apps/mobile/src/screens/driver/map.tsx` |
| **Razorpay** | The amount, a reference (our payment's id) and what the payer types on its page. On a school fee, a plan and a paid session alike, its page is handed the payer's name and e-mail as prefill and, as the line under the title, the pupil's name (on a plan, the name of the person the plan is for); the title and the order's notes carry the school's name, the session's title or the plan. Of an expert who is paid through it: name, e-mail, mobile number, address, PAN and bank account, to open the linked account | Where a school takes fees online (the school's own account) and for a plan or a paid session bought from the platform; an expert's details when the expert, or the operator, presses to link the account | `apps/web/src/lib/gateway.ts`, `gig-gateway.ts`, `app/(app)/parent/fees/online-flow.tsx`, `components/gigs/seat-checkout.tsx` (a paid session and, through `app/account/plan/buy.tsx`, a plan; the phone opens these web pages), `linkExpert` in `gig-payments.ts` |
| **Anthropic** | The text of a question for the shared bank, for translation: one the content team types, and one a teacher writes for the bank when that teacher asks for a draft; the stem, the choices and the solution only, never anything from a pupil's record | Only when `ANTHROPIC_API_KEY` is set; the content team's on saving the question, a teacher's on pressing for a draft | `apps/web/src/lib/translate.ts`, called by `app-admin.ts` and by `draftTranslations` in `gig-questions.ts` |
| Apple, Google and Expo | A notification's title and body, for push | Row 18 | `apps/web/src/lib/expo-push.ts` |
| Google, Microsoft, Apple | Sign-in, where a school turns it on | As before | `apps/web/src/lib/sso.ts` |
| The mail relay the deployment sets | Sign-in links, invitations, digests | As before | `apps/web/src/lib/email.ts` |
| A storage bucket, where one is configured | Uploaded files, cleaned; the server alone holds the keys | Gap 6 | `apps/web/src/lib/blob-store.ts` |

The assistant's model endpoint is **not** on this list: it is the company's own machine (row 36).

### The keeping periods the page states

The privacy page states these as **defaults the operator may change** (`RETENTION_DEFAULTS` in
`apps/web/src/lib/env.ts`), and `apps/web/tests/ta-decision-410-261-privacy-texts.test.ts` holds the three it
names in days to the code: the bus's positions 30 days; a pupil's boarding times, texts with their number and
words, closed enquiries and refused or withdrawn expert applications one year; an assistant conversation 30 days
after its last message; the audit log two years; a read notification a year, unless the school sets another
period; a sign-in session and a sign-in link or code a week after they end. When a default changes, the page's
sentence and its date change with it.

### The company's team

The first paragraph of the Frame now says it: access to every school is always on, each visit is recorded and shown
to the school, and the privacy page, the sign-up note, the home page, the store listings and the Safety Centre say
so in the same words. What a visit row holds, how the school's screens word it, and the record of the decision are
in [decision 0009](0009-operator-access-always-on.md).

## Amendment of 22 December 2026 — an adult college student's mentor

Asked who agrees to an outside mentor for a college student of 18 or more, and who may read the conversation, the owner answered on 22 December 2026 "Yes, the student". From 18 a college student alone agrees to a mentor, with no guardian's yes, and a pairing that waited for a guardian's yes waits for the student's own. A guardian reads the conversation, sees it in their list and is told of new messages only if the student has shared messages with them (the MESSAGES consent the other pages ask); this holds from the day the student turns 18, also for a conversation already running and what was written in it before. The office reads as before. Under 18 nothing changes, a college student with no date of birth on record counts as under 18, and schools stay as they are. (`apps/web/src/lib/mentoring.ts`; `apps/web/tests/gap-mentor.test.ts`.)

## Amendment of 23 December 2026 — whom a college seat was set aside for, and a student's own phone and email

This concerns colleges alone. A school's pupil record, its screens and its papers stay as they were.

### The seat

A college keeps, beside a student's enrolment in a programme, the kind of seat the student was admitted on and whom
that seat was set aside for: women, other States, disability, defence families or orphans
(`ProgrammeEnrolment.seatKind` and `seatShare`, and the same two on the `CollegeApplication` it came from). The
owner was asked on 22 December 2026, "May a seat record that it was set aside for disability, a defence family or an
orphan?", and answered "Yes, the kind only", after reading: "The seat is marked as set aside for one of these three
groups, with no certificate number, percentage or type of disability."

- **It says whom a seat was set aside for. It is never a fact about the student**, and nothing in the app may read it
  as one: no list, paper or return says from it that a student has a disability, is an orphan or belongs to a defence
  family. A return that asks for the student's own fact takes it from the student's record, or leaves it blank.
- **Nothing beside the kind is kept or asked for**: no certificate number, no percentage and no type of disability, and
  no field stands for any of them. The table "What the app deliberately does not hold" stands as it is.
- **Who may see it is who may see the seat today**: the college's office and the desks that read a student's enrolment.
  No teacher's list, no other student and no public page shows it.
- **The assistant is not given it.**

### The student's own phone and email

A college student's record can hold the student's own phone and email (`PupilRecord.studentPhone` and `studentEmail`,
and `CollegeApplication.studentPhone` before admission), beside the family's contact number of row 28. The accreditation
council's student survey takes a list with each student's own email and phone, which the family's number is not.

- **They are never a sign-in.** An account is not made, found or opened by them.
- **They are never messaged.** No text, WhatsApp message or email goes to them.
- **They are never shown to the assistant.**
- The college's office writes and reads them. They go out only on a paper that asks for them, and with the person's own
  copy of their data. They are kept and deleted with the pupil record they stand on (row 28).

### Where it stands in the code

The columns came with the migration `20261223100000_college_facts_ground`. It filled in the kind of seat where the old
word was itself one (management, institute, NRI, minority or fee waiver), and left whom a seat was set aside for and the
student's own phone and email empty for everybody. The office's page "Category and seat" (`/admin/academics/placing`) and
the application for admission ask for them now, and are held to the points above.

## Amendment of 23 December 2026 — what of a person the assistant never reads

Asked whether the assistant may read private facts about a student or a member of staff, the owner answered on
23 December 2026: "Close the private ones". It holds for schools and colleges alike. The pages themselves are as they
were: whoever may open one still reads all of it there, and the assistant still names the page where it can.

**Answers it does not read at all** (`apps/web/src/lib/assistant/doors.ts`, `NEVER_DOORS`), beside health, incidents and
the pupil record, which were closed before:

- a college mentor's notes on their students; what a student and an outside mentor wrote to each other;
- a college's safety register, with its thefts and its injuries to staff and visitors (29 December 2026);
- the examination squad's desk, with its cases of unfair means, and the page of such a case with the student's own reading
  of it; the anti-ragging desk, which says when each complaint came
  and how it stands; a boarder's expulsion and what an anti-ragging round found;
- complaints and the committees' meetings; the case desk, the code of conduct and the members of the two committees;
- each student's social category and kind of seat; the year's teachers with why one is left out; the safety centre;
- the register of the councils' letters, and a point put to a person by name;
- a college's teaching posts counted by category, men and women;
- the yearly appraisal of a teacher or a librarian at a college.

**What is taken out of an answer it otherwise reads** (`apps/web/src/lib/assistant/summary.ts`, `TAKEN_OUT`):

- why somebody was away, on leave or excused a shortage of attendance, and why a teacher could not take a colleague's
  lesson: the words, the kind ("sick" says it too), where a boarder went and what was answered. The days, the state and
  the number of requests are still read;
- cases of unfair means, on the page of a whole examination session, and why grace marks were asked for or refused;
- a person's social category wherever another answer carries it, and on an application for admission the papers asked for,
  the quota and the seat, which say it too;
- why a person's access was paused, or an expert's pay;
- the bank, UPI, PAN, provident-fund and ESI numbers a person is paid and taxed by, even their last digits, and an
  expert's GSTIN, which has the PAN in it;
- the words written to ask for, give or cancel something on account of a person's circumstances: a late registration, a
  salary advance, a fee concession, a waived library fine, a cancelled seat or a seat over the intake, a refund beyond the
  rules, a cancelled posting at a practice school, an outside mentor;
- what stands under the title of a notice, which may be any of these: the words a leave was refused with, a mentor's
  message, why messages were paused, the last digits of a new bank account, which pupil may be struggling. The title and
  the day are still read, but for the titles that say such a thing themselves: unfair means, a case, a complaint under
  appeal, an illness at school, a pupil who may need someone to talk to.

**Still read**: a student's scholarships and concessions, their kind, their money and how they stand, because students ask
about them. What people type for other ends is read as before, whatever they wrote: the first words of the last message in
a conversation of their own, what a session with an expert was booked for, the note left for a substitute.

A new page is held to the same: `apps/web/tests/gap-leaks.test.ts` makes an answer for every page the assistant may read
from the page's own description, and fails if a field that bears the name of one of these facts reaches the model, or the
reason or the kind of a leave. A fact under another name, or in words that somebody typed, it cannot know: whoever makes
such a page adds it to `TAKEN_OUT` and to the list in that file.

## Amendment of 24 December 2026 — a college's case desk, its councils' letters, the code of conduct and four facts about teaching

This concerns colleges alone. A school's records, screens and papers stay as they were. The tables came with the
migration `20261224100000_approvals_cases_marks_report`. The pages that ask for and show what follows are the case desk
(`/cases`), the two sides' own page (`/staff/voice`, `/student/voice`), the register of approvals (`/admin/approvals`), a
person's points (`/staff/points`) and the forms of a programme, a seat and a teacher. Each is held to the points below. The
rules of the desk are decision [0015](0015-case-desk.md), those of the register decision
[0014](0014-approvals-register-and-points.md).

### A case of harassment, ragging or discipline

Complaints were held before this and had no line here. A case holds the complaint, its people, its papers and its dated
steps. "The committee" means the confirmed members who sit now on the internal committee (harassment) or on the
anti-ragging committee (ragging), each only its own kind. "The head" is the principal, or, where the college has none, the
office account that holds the head's pages. Whoever is named in a case has the party's page only, never the committee's or
the head's.

| Fact | Why it is needed | Who reads it | When it goes |
|---|---|---|---|
| The complaint, the day of the incident, the attachment | the inquiry; the three months' limit | the complainant, the committee, the head; in harassment the person complained of once the copy is sent, and in ragging never (0015, rule 4) | five years after the case closes |
| The name of the complainant or of the person affected | relief and notices; to shut them out if they sit on the committee | the committee, the head; in harassment the person complained of, and in ragging never | the same |
| The name of the person complained of | the copy, the answer, the order | the committee, the head, the complainant | the same; a ragging order also until the student has left |
| The name of a witness | the hearing; to shut a member out | the committee only | the same |
| Interim relief | the college must carry it out | the committee, the head, the complainant; the person complained of, what binds them | the same |
| A hearing's note, a reply, terms of conciliation | fairness; proof on appeal | the committee; the head, for the settlement and the report | the same |
| The police report: station, number, time | proof of the 24 hours | the committee, the head | the same |
| Finding, order, reasons, period | to carry it out; the appeal | the committee, the head, both parties; in a matter of discipline the office, the head and the student | the same; a ragging order also until the student has left |
| An appeal: to whom, its day, its result | the order may change | the same as the order | the same |
| When and how it was received; the reason for a late complaint | every legal day runs from it; the rule asks for the reason in writing | as the complaint; the day also the office and the quality cell | the reason after five years; the day stays |
| A random reference of eight letters and digits | to name a case in a notice without naming a person | whoever may know that the case exists | stays |
| A hold (court, police, council) | it stops the deletion | the committee, the head | when it is lifted |
| Who opened a case, when, in which seat | to show who looked | the head, the presiding member | with the case |
| Somebody entered by mistake: the name and why it was taken off | so that the record of the case stays true | the committee, and whoever took it off | with the case |
| A committee member's seat and term | the right to read; the public list | everybody (names and seats); the access rule (the account) | kept |
| A student's signature under the code of conduct | the Act asks for it | the student, the office | with the student's record |

After five years the words, the names, the papers, the steps and the openings are deleted. The kind, the days received,
ended and closed, the finding and the action stay, with no person, for the yearly report. A hold stops the deletion.
`retention:sweep` does it in the night after the day five years on, by the college's own calendar, counted from the last
closing; `RETENTION_CASES_YEARS` holds the figure (5, from 3 to 100). The complaint's row is emptied and stays, as the old
counts read it, and the lines of the college's log about it go too. A ragging order entered against a name without an
account goes after five years, as nobody can say when its student leaves. Dumps hold the deleted words 14 days more.
Caste, health and category are never asked, and no amount is recorded.

Where a case of ragging names the principal and no member of the committee is free to take it, the office opens a narrow
part of it alone: the police report and the letters to the district and the university, and the days they are due. It reads
what it entered itself, and neither the complaint nor a name.

**A person's own download** of their own data says what they already know: a complaint of theirs with its result, once they
were told it, and an order against them, with nobody else's name (`apps/web/src/lib/cases/export.ts`). It never says that a
case about them is open or that they are a witness. The college's log records the download and not that it held a case. The
certificate desk is told one thing of a student, yes or no: whether an order for ragging stands
(`apps/web/src/lib/cases/ragging-order.ts`).

**Never** in a guardian's page, notice or download, the assistant, search, evidence for accreditation, a peer visit, a
list to export, or the phone's offline store. The company's team opens no case
([0009](0009-operator-access-always-on.md)). The college's log gets one line for a case, with its reference and no
person. The database itself answers for these tables only inside the case desk (`app.case_desk`, set by `forCaseDesk` in
`apps/web/src/lib/tenant-context.ts`), and an opening once written can be neither changed nor removed by the app.

What existed before: each harassment and ragging complaint received a case with the same dates, its words left where they
were. One that was decided is closed, with the finding "not recorded". An open one is not shown to the committee until the
student has said whom it is about. The committees' members were copied as names alone, so nobody gained access.

### A council's letter and its points

The register of approvals holds the college's letters, not people. Two names stand in it: who typed a letter, and the one
person of the staff who is asked to answer a council's point. That person reads the point and its letter while they are
named on it, writes only the reply, and their name goes from it when they leave. The letters are read by the office, the
quality cell's coordinator and the principal, are never evidence and are never shown to the assistant.
**The trust that runs a college is not kept**: a lease or a registration can be kept as a paper with its last day,
without the trustees' names.

### Four facts about study and teaching

- **How a student came into the programme** (first year, lateral, into a vacant place in the second year, multiple entry,
  by transfer) and the year of study joined: the councils count first-year seats and direct entry apart. The office
  writes it. Read where the seat is read. "Not said" stays "not said".
- **A programme's most years from admission**: a fact of the programme, not of a student.
- **Whether a teacher's master's degree is in engineering**: AICTE's rule on the teachers of an engineering programme
  asks. Read by the teacher, the office and the quality cell.
- **Whether other duties lower a teacher's hours**, yes or no. **Which duties, or why, is not asked and not kept**: the
  reason could be one of health.

## Amendment of 24 December 2026 — a college student's national numbers, registration with the university and second programme

Three facts of a college student, on the student's record. No school's pupil has any of them.

| What | Why it is held | Who writes | Who reads |
|---|---|---|---|
| **The APAAR number and the credit bank's number** (`PupilRecord.apaarId`, `.abcId`; `apps/web/src/lib/student-numbers.ts`), which were asked at admission alone and can now be added, corrected or taken back | A term's credits can go to the national credit bank under no other number | The college's office | The office, the principal and the student |
| **The registration with the university** (`UniversityRegistration`; `apps/web/src/lib/university-registration.ts`): the day the college sent the papers and its reference, each objection of the university with the college's reply, whether the student is eligible, and the number given (the PRN) | The college has to know whom the university has not accepted yet, and what it asked for | The college's office | The office, the principal and the student |
| **A second programme at another institution** (`PupilRecord.otherProgrammeJson`): its name, the institution, whether it is in class, by distance or online, and the day the office saw that the hours do not clash | The office has to see that the class hours of the two programmes do not clash | The college's office | The office, the principal and the student |

- **Never Aadhaar.** The forms say so beside both numbers. An objection or a reply with twelve digits in it is refused.
- **An objection names a paper**, and never a caste, a disability or an identity number: the form says so where it is
  typed, and says that the student reads it.
- **A guardian reads them only where the guardian may open the student's record at all**: a minor's. An adult student's
  guardian is refused the record, and with it these. A teacher who may open the record is not sent them.
- **The assistant never reads them.** The doors of both lists are closed to it, as the student's record already was, and
  the number beside a term's credits is taken out of what it is given.
- **No number of the other institution is asked**, and no council's number (nursing, medicine, the bar).
- **The notice a student is sent** says that there is news from the university, not what it is.
- The college's log holds who changed which part and when, and no number, no objection and no answer.
- **Kept and deleted with the student's record**, and in the person's own export, which reads the record's own page.

## Amendment of 24 December 2026 — a college teacher's degrees, past posts, ranks, subjects and eligibility tests

Facts of a member of a college's teaching staff, not of a child. They stand here because this record lists the personal
facts that are added. No school's teacher has any of them.

| What | Why it is held | Who writes | Who reads |
|---|---|---|---|
| **Degrees** (`TeacherDegree`; `apps/web/src/lib/teacher-history.ts`): level, name, subject, university, year, class | Every council's teacher table asks for them, and the highest one decides whether a teacher may hold the post | The teacher; the office or the principal confirms, never one's own | The teacher, the office, the principal and the quality cell |
| **Past posts and ranks here** (`TeacherPost`): the employer, the post, the kind of work, the first and the last day | The teaching years before joining, and the years in each rank | The same | The same |
| **What is to be put right** where an entry was sent back | The teacher has to know it | Whoever sends it back | The teacher, the office and the principal, not the quality cell |
| **Subjects that may be given, and eligibility tests** (`FacultyRecord.subjectsJson`, `.eligibilityJson`): the test, its subject, its year | Who may teach a subject | The teacher and the office | The teacher, the office, the principal and the quality cell |

- **No scan of a certificate, no roll number, no salary and no reason for leaving a post** is asked or kept.
- **They are not on the teacher's public page**, which shows the highest qualification and the years of teaching as before.
- **The assistant never reads why an entry was sent back.** It may read the rest to whoever may open it.
- The college's log holds who changed or confirmed an entry and when, and nothing of what it says.
- **Kept and deleted with the person's place at the college.** They stay when a teacher leaves, as the returns of past
  years are answered from them.

## Amendment of 24 December 2026 — a college teacher's council registrations, AICTE number and university approvals

Facts of a member of a college's teaching staff, not of a child, listed here as the ones above are. No school's teacher
has any of them. The university's approval, AICTE's number and a council's register are what a college is asked to show
for each teacher, and the first two lapse or fall due unseen.

| What | Why it is held | Who writes | Who reads |
|---|---|---|---|
| **A university's approval** (`TeacherCredential`; `apps/web/src/lib/teacher-credentials.ts`): its number, its kind, the subject, the date, the last day, the day the proposal was sent | A teacher without one that holds may not count for the affiliation | The office | The teacher, the office and the principal |
| **AICTE's faculty number, and a registration with a council**: the body, the number, the date, the last day | The councils' sites and inspections name each teacher by it | The office | The same |
| **The days the joining and the leaving were entered on a council's site** | AICTE asks for both within the month | The office | The same |
| **The letter itself**, where the office keeps it | It is shown at an inspection | The office | The same |

- **A number that may be an Aadhaar number is refused** (twelve digits, the first of them 2 to 9), in the name and the
  subject too. AICTE's own numbers can have twelve digits, the first a 1, and are taken.
- **No identity of an attendance system, no renewal points and no state of a council's own profile** is kept.
- **They are not on the teacher's public page**, and the quality cell does not read them.
- **The assistant never reads the number.** It may read the rest to whoever may open it.
- The college's log holds who changed one, when and of which kind, and no number.
- One that was renewed or closed stays, marked so. **Kept and deleted with the person's place at the college**; they
  stay when a teacher leaves, as the leaving has still to be entered on the council's site.

## Amendment of 24 December 2026 — a college teacher's way of selection, the other staff's group, and the list of teachers for the returns

Facts of a member of a college's staff, not of a child, listed here as the ones above are. No school's staff has either.

| What | Why it is held | Who writes | Who reads |
|---|---|---|---|
| **How a teacher was selected** (`FacultyRecord.selectionMode`): directly, by the Career Advancement Scheme or by promotion | The national survey asks it of each teacher | The office | The teacher, the office, the principal and the quality cell |
| **The survey's group of somebody who does not teach** (`StaffRecord.staffGroup`): A to D | The survey counts the other staff by it | The office | The office and the principal |

- **The list of teachers of a year** (`apps/web/src/lib/teacher-list.ts`) holds nothing new. It sets the two staff records
  side by side, a row for each teacher, with the birth date and the social category, for the office and the principal,
  who read those records already. The quality cell sees the numbers and not the rows.
- **Religion and disability are not held**: their columns are printed blank. **The income tax number is left out**, and the
  file says so.
- The other staff are counted, never listed in the file.
- **The assistant never reads the list.** The college's log holds who took which file of which year and how many rows it
  had, and no name.
- **Kept and deleted with the person's place at the college.**

## Amendment of 29 December 2026 — a college student's minor or honours, and activity points

Two facts of a college student. No school's pupil has either.

| What | Why it is held | Who writes | Who reads |
|---|---|---|---|
| **A minor, honours or honours with research** (`StudentTrack`; `apps/web/src/lib/academics-tracks.ts`): its subject, the semester it begins in, the credits it asks, the guide, the average that admitted the student to the research year, and whether it is under way, finished or left | Its courses count to it and not to the ordinary degree, and the degree certificate names it | The college's office | The office, the principal, the exam cell, the heads for their own department's programmes, and the student; the guide is told whom they guide, and lists those students with the day they were put on it, their semester and whether it is under way or finished, without credits or marks |
| **Points for work in the community** (`ActivityPoint`; `apps/web/src/lib/activity-points.ts`): the activity from the technical council's list, what the student did, the day, the hours, a proof, the points asked and given, and the decider's note | AICTE's activity point programme asks a total of an engineering or diploma student, and the transcript shows it | The student claims; the teacher named, or the office, decides | The student, the teacher named, the office and the principal |

- **The council's list has a fixed set of activities**, and none asks about a person's health, caste or belief. The form
  asks the student to leave other people's private papers out of the proof.
- **The proof is opened by those who decide it alone**: the student, the teacher named, the office and the principal.
- **The college's log holds who decided what and when**, and no title, no note and no file.
- **The assistant is not given the note** a claim was refused or lowered with.
- **When a teacher leaves**, the claims that waited for them go to the office. A research guide's name stays on the
  record of the years they guided, and the office is told to name another.
- **Kept with the student's record**, and in the student's own export.

## Amendment of 29 December 2026 — the anti-ragging undertakings of every year

| What | Why it is held | Who writes | Who reads |
|---|---|---|---|
| **A year's anti-ragging undertakings of a college student** (`RaggingUndertaking`; `apps/web/src/lib/ragging-undertakings.ts`): the days the student and a parent gave them, on the portal with its reference or on paper; whether the student lives at home, in a hostel or in private lodging that year; and the day of the further one that a hostel or lodging asks for | UGC's ragging regulations of 2009 ask for them in every academic year, not only at admission | The college's office | The office, the principal, the student, and a guardian where the student is a minor or lets them see the attendance. Of guardians, where an adult student lives is read only by one the student lets see the hostel |

- **Never an address**: home, hostel or lodging is one of three words. A school's pupil has none of it.
- **The undertaking itself is not kept**, nor what it says: only that it was given, and when.
- The log holds who recorded, and the year. The assistant never reads any of it.
- **Kept and deleted with the student's record**, and in the person's own export.

## Amendment of 29 December 2026 — requests about personal data, breaches, the notice, and a fuller copy

| What | Why it is held | Who writes | Who reads |
|---|---|---|---|
| **A request to a college about personal data** (`DataRequest`; `apps/web/src/lib/data-requests.ts`): who asked, about which student, one of six kinds, their words, the days it was received, is due and was answered, and the college's answer | The Digital Personal Data Protection Act, 2023 gives people the right to ask, and the college has to show that it answered; its duties begin on 13 May 2027 | The person, or the office for a request on paper; the office or the principal answers | The person; the college's office and principal |
| **A data breach** (`DataBreach`; `apps/web/src/lib/data-breaches.ts`): when it was found, what happened in general words, how many people, and when the Data Protection Board and the people were told | The college has to tell both, and to show when it did | The office and the principal | The same |
| **That a version of the privacy notice was shown** (`NoticeSeen`; `apps/web/src/lib/privacy-notice.ts`): to whom, when, in which language | The college has to show that people were told | The page that shows it | The person; the office and the principal |

- **Shown, never agreed.** Opening the notice is no consent, and no page says that it is.
- **No number of days is written in the product**: the college types the day a request is due. A request without one
  stands first in its list.
- **The data itself is not in the register**, and the forms ask for no Aadhaar number, password or illness.
- **From eighteen a student asks alone.** A guardian asks for a child under eighteen, and stops reading the college's
  answers about them on the day the child turns eighteen.
- **Nobody answers their own request.** An answer is given once.
- The log holds the kind and the outcome, and no word of either side. The assistant never reads any of it.
- **The person's own copy** (`apps/web/src/lib/person-export.ts`) now also holds, at a college, attendance by course and
  released marks for every term, exam results, scholarships, placement, hostel, library, requests about the data, and
  in the student's own copy their complaints and the mentor's name. The page beside it names what is left out: a
  mentor's notes, the hostel's nightly roll and past rooms, and the uploaded papers themselves.
- **Schools are as they were**: no register, no notice line, and the same copy.
- **Kept as long as the college's records**: no job deletes these rows yet. Not here either: a copy of a whole
  college's data when it leaves, and a security audit's record, for which there is no table.

## Amendment of 29 December 2026 — whom a college's library asked a provider to give access to

| What | Why it is held | Who writes | Who reads |
|---|---|---|---|
| **The people given access to an e-resource** (`LibraryEResource.usersJson`; `apps/web/src/lib/library-eresource-users.ts`): the member of the college and the day the library asked the provider | The library has to know whose access to have closed when they leave | The library's desk and the office, at a college alone | The library's desk and the office |

- **No password and no login** is asked for or kept, and no new fact of the person: the name, the code and the e-mail
  address are read from the membership when the list is drawn.
- **The principal, the quality coordinator, the person and the guardian are not shown the list**; the first two read the
  membership's number, days and cost. **The assistant never reads it**: its door is closed whole.
- **A file goes to the desk, for the provider**, and holds the name, the student code, the e-mail address and the day of
  those who are still here. The college's log holds that a file was taken and of how many people, and no name.
- **One who has left stays on the list, marked**, until the desk takes the line off; the list goes with the e-resource.

## Amendment of 29 December 2026 — a senior for each fresher

The ragging rules of 2009 ask a college for a mentoring cell that gives small groups of freshers a senior student. The college keeps who was given to whom for an academic year, and no note on either.

| What | Why | Who writes | Who reads |
|---|---|---|---|
| **A fresher's senior** (`FresherMentor`; `apps/web/src/lib/fresher-mentors.ts`): which student of an earlier year guides which student in their first year at the college, in which academic year | A fresher should know whom to turn to, and the college has to show that its mentoring cell exists | The college's office, the principal and the anti-ragging committee | Those who write it; and each of the two students, the other one's name, on their own page, on the phone and in their export. A guardian reads nothing of it |

The safety register of the same day (`SafetyEvent`) names no student: one who is hurt is an incident, and ragging and harassment are cases. The form says so.

## Amendment of 29 December 2026 — the steps of an ordinary complaint

An ordinary complaint (not of harassment or ragging, which are cases) used to hold one reply. The UGC's rules of 2023 ask for a committee that hears it, a hearing, a report within days, and an appeal to the Ombudsperson, and that nobody judges a complaint about themselves.

| What | Why | Who writes | Who reads |
|---|---|---|---|
| **Whom it is about** (`Grievance.againstIdsJson`): people of the college the student ticks, or "none of these" | Nobody it is about may read or decide it | The student, until it is decided | The student; the office and the principal, unless it is about them; the committee's members who are free to work it. The quality cell is not told |
| **Its dated steps** (`GrievanceStep`; `apps/web/src/lib/grievance-steps.ts`): what the student adds or answers, each reply and question, the college's comments, the committee's notice, hearing and report, the appeal, the Ombudsperson's hearing and order | What was said and done, each with its day; a reply no longer writes over the one before | The student their own; the office and the principal the college's; a confirmed, sitting member of the grievance committee the committee's | The student; the office and the principal; the committee's members who are free to work it; the quality cell the words, without the student's name where they asked for that, and none of the papers |

- **Whoever it is about reads nothing of it**, whatever post they hold, the principal and the office included, and no notice of it reaches them.
- **A step is struck, never rewritten**: a wrong one keeps its day and the reason, and its words and paper are gone.
- **A paper of a step opens at the complaint's own door only**, never in the college's store of documents.
- **The student's own copy of their data holds it. A guardian does not read it. The assistant never does.** The log holds that a step was made, and no word of it.
- **Kept with the complaint.** No job deletes an ordinary complaint yet: how long they are kept is for the owner to say.
