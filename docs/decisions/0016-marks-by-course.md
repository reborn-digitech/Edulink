# 0016 — Marks by course: a course's own parts, passes and result

Status: in force from 23 December 2026. No answer of the owner decides a rule of this record alone: "Classes again", which it leans on, is in [0018](0018-what-a-colleges-rules-follow.md). Every rule here is this record's reading of the code and stands unless the owner says otherwise. Governs the plan in `packages/contracts/src/v1/marks-plan.ts`, `apps/web/src/lib/marks-plan.ts`, `apps/web/src/lib/marks-entry.ts`, `apps/web/src/lib/marks-carry.ts`, `apps/web/src/lib/exam-cell-marks.ts`, `apps/web/src/lib/exam-cell-after.ts`, `apps/web/src/lib/exam-old-papers.ts` and `refusePlanChange` (`apps/web/src/lib/academics.ts`). Its columns came with the migration `20261224100000_approvals_cases_marks_report`. Colleges only.

## Context

A course was judged by two figures, one inside the college and one in the examination, with one pair of minimums for the whole scheme. Many ordinances give a course a theory paper, a practical and an oral, each with a pass of its own, and say which of them is sat again after a failure.

## The decision

**1. A course may have a table of its own.** It lists its parts, each with its maximum, who gives the marks (the college or the examination) and a pass, and the heads they add up to. The platform fills in no figure: they are the ordinance's, typed by the college. A course with no table is judged exactly as before.

- A pass is a whole percentage and is compared exactly: 34.9 per cent does not meet 35.
- A table that would let a student pass below the scheme's lowest passing grade is refused.
- What is sat again after a failure is one of three: the parts that failed, their heads, or the whole course.

**2. A pass is a pass of every part, every head and the course** (`courseVerdict`). Marks are typed twice for each part of the examination, and the two are compared (`apps/web/src/lib/marks-entry.ts`).

**3. Marks that stand are carried** into the next sitting from the last published result, and the student is asked only for the parts to be sat (`apps/web/src/lib/marks-carry.ts`).

**4. Grace** goes to one part of the examination and is never split between parts. The scheme's limits count every part together, and nothing changes until the principal approves it (`proposeGrace`).

**5. Revaluation** is of a written examination paper that was sat now. A changed mark is a new version beside the old one, and reaches the student through a corrected result (`decideRevaluation`).

**6. The result by term.** Where a course of an examination session has a table of its own, the session's first results are published only after the examination cell has read the figures of its courses and confirmed that they are the ordinance's (`refuseUnconfirmed`). A term is passed, passed with papers to clear, or failed. Where a scheme gives its class by the percentage of marks, the class is a first attempt's alone: none is given in a supplementary session, nor where one of the term's courses was failed before (`classByMarks`, `apps/web/src/lib/marks-plan.ts`). An examination cancelled for unfair means counts for nothing.

**7. What a published result rests on stays.** From the first published result of a course on, its table, its maximums, its pass marks and its scheme's grades cannot be changed, and it stays under the scheme it was graded by. New figures go into a new scheme. Credits and the limits on grace can still be changed.

**8. Old papers** (`apps/web/src/lib/exam-old-papers.ts`). An old paper is offered until the programme's most years from admission are over, or, where that is not recorded, seven years after the first failure (`lastDayOf`, `BACKLOG_LIMIT_YEARS`, `apps/web/src/lib/exam-cell-rules.ts`).

**Gone ahead with on 23 December 2026, unless the owner says otherwise:**

- an old paper may be left for a later examination; only the student may leave it, and is warned when its last day is less than a year away;
- the scheme of a published result stays fixed (rule 7).

## How it was decided

The rules were built from what ordinances commonly say, with no figure preset. The switch that opened the table for a real course is `MARKS_PLAN_OPEN` (`apps/web/src/lib/marks-plan.ts`), open since 23 December 2026.

## What this does not change

A course without a table, and every result published before. Schools' examinations and report cards.

## Still to be asked

- What to do about a wrong maximum that is found after the result was published. Today a new scheme is the only way.
- Whether grace may be split between the parts of a course.
- How a test counts that a student was released from.
- How a student absent from one part counts in the course's attainment.
- Which term's result counts a subject whose classes were attended again.
- Whether the wording "the whole course again" fits a nursing council's rule.
