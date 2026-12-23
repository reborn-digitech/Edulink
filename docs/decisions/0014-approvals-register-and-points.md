# 0014 — A college's approval letters, the seats they give, and the points a council raises

Status: in force from 23 December 2026. One answer of the owner (22 December 2026) is quoted below; every other rule is this record's reading of the code and stands unless the owner says otherwise. Read with [0002](0002-minors-data-policy.md) (amendment of 24 December 2026, "A council's letter and its points", for who reads a name in it) and [0018](0018-what-a-colleges-rules-follow.md). Governs `apps/web/src/lib/approvals.ts`, `approvedSeats` (`apps/web/src/lib/approval-seats.ts`), `apps/web/src/lib/approval-points.ts`, `remindApprovals` (`apps/web/src/lib/approval-reminders.ts`), `apps/web/src/lib/aicte-sheet.ts` and the lists in `packages/contracts/src/v1/approvals.ts`. The tables came with the migration `20261224100000_approvals_cases_marks_report`, the table of the councils' moved dates with `20261223100000_college_facts_ground`. Colleges only.

## Context

A college runs on letters: a council's, the State's and the university's for the seats of each course and session, and others with a last day of their own (a recognition, a fire certificate, a lease). The seats were one typed number a course, with no letter behind it, and what a council asked back in a letter was kept nowhere. The councils' yearly dates were a fixed list, wrong in every year a council moved one.

## The decision

**1. The register keeps the letters.** Each has its kind, its body, its number and day, the sessions or days it holds for, its file, and for a letter that gives seats the number of each course it names.

- The office and the quality cell's coordinator write; the principal reads; nobody else opens the register (`apps/web/src/lib/approvals.ts`).
- A wrong entry is withdrawn with its reason and stays readable. No letter and no point is deleted; the paper of a reply goes when another is put in its place. The points still open under a withdrawn letter are closed as no longer asked.
- A letter that gives seats needs its first session. Without a last one it holds until a newer letter of the same body is entered. A letter that says 0 for a course admits nobody to it; a letter that leaves a course out says nothing about it.

**2. The seats of a course in a session are the lowest number among the letters on file from its council, the State and the university** (`approvedSeats`).

- Where a letter that is expected is not on file, the typed number stands in and the page names the missing letter. A State permission is never called missing, as not every State gives one.
- With no letter at all the number typed on the programme counts, as before, and a typed 0 is read as "no limit".
- Everybody asks this one function: admission, the councils' returns, the quality cell's figures, the ranking, the engineering report and the operator's list. A return that was filed keeps the seats it was filed with.
- Admission refuses the student who would go over the number, and the sentence names the letter. Students admitted above a number typed in later stay. The principal's seat over the intake stands outside it, with its reason.

**3. A point a council raises is a row of its own** (`apps/web/src/lib/approval-points.ts`), under a letter, a filing or a visit.

- The office names one person to answer it: anybody of the staff who signs in to work, not a support worker, whose sign-in opens the payslips and profile alone.
- That person reads the point and its letter while they are named and at the college, and nothing else of the register. They write the reply until the office has marked it as sent.
- The platform sends nothing to a council. The office sends the reply outside and marks the day; what the council said is marked later, and a point asked again opens a new one that names the first.
- No notice and no line of the log carries a word of a point.

**4. Reminders** go out in the app at 08:40 (`approvals:remind`), each stage once, and once more after the last day (`APPROVAL_REMINDERS`):

- a lease, a structural certificate, the engineering board's award and NAAC's grade: 365, 180 and 60 days before, to the office, the quality cell and the principal;
- any other paper: 180, 60 and 14 days before, to the office and the quality cell; the upkeep of fire equipment: 30 and 7, to the office;
- a point: 7, 3 and 1 day before, to its person; to the office from 3 days before, or from the first where nobody is named; and to the principal for a condition of the university.

For a show-cause notice the form suggests 30 days to answer and for a question of NAAC 15, which the office can change. For any other point it suggests none.

**5. A council's moved dates are entered once, by the operator, for every college.** The owner's words: "The operator, once". `saveRegulatorNotice` (`apps/web/src/lib/operator-college.ts`) writes them, `enteredNotices` (`apps/web/src/lib/regulator-calendar.ts`) is the one reader, and each college's calendar, home page and reminders follow. A year with nothing entered keeps the usual dates.

**6. The letters are never evidence and never read by the assistant.** The public disclosure page shows only the letters a college publishes there. The working sheet for AICTE's form (`apps/web/src/lib/aicte-sheet.ts`) is a sheet to copy from and is sent nowhere.

**Gone ahead with on 23 December 2026, unless the owner says otherwise:** NAAC's yearly report is reminded, and counted among the returns that are due on the principal's home, only at a college where a NAAC grade is recorded, whether or not it keeps the quality cell (`deadlineApplies`, `packages/contracts/src/v1/regulator-calendar.ts`). The quality cell's own calendar shows the date at every college.

## How it was decided

| Asked | Answered by the owner | When |
|---|---|---|
| Who enters the dates when a council moves them? | "The operator, once" | 22 December 2026 |

## What this does not change

The number typed on a programme stays typed and is never written by a letter. Nothing about the trust that runs a college is kept. The platform files nothing with any council.

## Still to be asked

- How firmly a letter holds admission: it refuses the next student now; it could warn.
- Whether the trust's own papers (deed, trustees) are ever to be kept. They are not.
- Whether a support worker may be named for a point.
- Whether an AICTE letter other than the yearly approval goes on the public page.
