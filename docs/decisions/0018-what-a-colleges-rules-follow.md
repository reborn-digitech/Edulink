# 0018 — What a college's rules follow: fees, seats, attendance, placement, teachers

Status: decided by the owner on 22 and 23 December 2026, point by point, in the words quoted below. What follows each quotation is this record's reading of the code. It collects the answers that have no record of their own. Those that have one: the operator enters the councils' dates ([0014](0014-approvals-register-and-points.md)), committee members open cases ([0015](0015-case-desk.md)), engineering first ([0017](0017-engineering-accreditation-report.md)), an adult student's own fees ([0003](0003-fees-money-never-touches-platform.md)), an adult student's mentor, whom a seat was set aside for, and what the assistant does not read ([0002](0002-minors-data-policy.md)). Colleges only. The columns came with the migrations `20261222141500_provident_fund_2026`, `20261222220000_teaching_practice_cancelled` and `20261223100000_college_facts_ground`.

## Seats and fees

**1. "Two separate facts"** (22 December 2026). A student's social category and the kind of seat they were admitted on are recorded apart. A student of a reserved category on a management seat keeps the category on the record and in the returns, and is counted under the seat for the seats. `apps/web/src/lib/category-seat.ts`, `createEnrolment` (`apps/web/src/lib/programme-enrolment.ts`), the lists in `packages/contracts/src/v1/college-office.ts`.

**2. "Their group's fee"** (22 December 2026). A student is asked the fee of their own group, also on an open, minority or fee-waiver seat. Management, institute and NRI seats alone have a fee of their own (`feeGroupFor`, `apps/web/src/lib/category-seat.ts`). Where the group is not on record it is asked first.

**3. "Yes, reduce it"** (22 December 2026). A concession given after part of a term was paid lowers that term by a credit line of its own, dated and with its reason. What was asked and what was paid stay as they were (`regenerateDemands`, `apps/web/src/lib/fees.ts`). Schools are as they were.

**4. "Yes, once applied"** (22 December 2026). Once a State scholarship is applied for, its share comes off what the student is asked and stands beside it as awaited (`awaitedByDemand`, `apps/web/src/lib/scholarship-awaited.ts`). A claim that is refused is asked of the student again.

**5. "Once per round"** (23 December 2026). The office confirms the refund rule once, on the admission round, and every cancellation in it follows (`refundRulesSchema`, `packages/contracts/src/v1/college-office.ts`; `apps/web/src/lib/college-admissions.ts`). The platform suggests the rule of the programme's council. A round with none confirmed cannot cancel a seat.

## Attendance and examinations

**6. "Only that student"** (22 December 2026). An examination form that was sent closes that student's attendance marks up to its day, and nobody else's in the class (`closedStudents`, `apps/web/src/lib/academics-attendance.ts`). It amends the answer of 5 October 2026, which closed the lecture for all.

**7. "Yes, count it"** (22 December 2026). A change of division carries the student's registrations, attendance and test marks into the new one, also for whoever was moved before (`saveSeat`, `apps/web/src/lib/academics.ts`). Marks that are locked are not touched.

**8. "No, stop it"** (22 December 2026). Nobody, the principal included, excuses a law student below 65 per cent in a subject or 70 over all, the Bar Council's rule 12 of 2008 (`condoneRule`, `excusedForCouncil`, `apps/web/src/lib/academics-attendance.ts`). Moot courts and training days count as lectures first. An earlier approval below the rule no longer opens a form.

**9. "Each college chooses"** (23 December 2026) whether a shortage in one subject keeps that subject or the whole form back (`shortageBars`, set on the academics page, read by `submitForm` in `apps/web/src/lib/exam-cell.ts`). A college that has not chosen keeps the whole form back, as before.

**10. "Classes again"** (23 December 2026). A subject barred for attendance is attended again with the next batch and sat once the limit is reached (`barsStanding`, `apps/web/src/lib/attendance-bars.ts`; `offeringsAgain`, `apps/web/src/lib/academics-registration.ts`). It is not sat later without classes. The same holds where the college kept the whole form back: with the first result the subject whose attendance was short is opened as an old paper that waits for its classes, and the form's other papers as old papers that do not (`papersMissed`, `apps/web/src/lib/exam-missed-papers.ts`).

## Courses, placement and people

**11. "Change both"** (22 December 2026), of two limits on teaching practice kept on 14 November 2026. A posting can be corrected or cancelled with a reason, and a cancelled one counts for nothing and stays in the history; and each teacher-education course is held to the figure its council's rules give it (`TEACHER_COURSE_PRACTICE`, `packages/contracts/src/v1/stream-records.ts`; `apps/web/src/lib/teaching-practice.ts`).

**12. "Leave them out"** (23 December 2026). An internship is no placement and stands in no placement figure. An offer whose purpose nobody marked still counts as a job, and its number is given beside the figure (`apps/web/src/lib/placement-rules.ts`).

**13. "Yes, and name them"** (22 December 2026). A teacher who served part of a year counts in that year for NAAC's yearly report and accreditation, and is listed with the days joined and left. The quality cell or the office can take one off with a reason (`teachersOfYear`, `apps/web/src/lib/on-the-rolls.ts`; `apps/web/src/lib/teachers-counted.ts`). The engineering report goes by the Board's own dates.

**14. "No, none yet"** (22 December 2026), to whether any college has a salary month locked under the former provident-fund limit. So nothing was built to correct one.

## A closed internal mark

**15. "Head, then controller"** (29 December 2026), to who has to agree when an internal mark is corrected after the marks were closed. The head of the department agrees until a result with that mark is out; from then on the controller of examinations, and the principal where the college has no other controller. Nobody agrees to their own request, so the controller answers the head's (`agreesTo`, `apps/web/src/lib/internal-corrections.ts`). Set aside: the controller for every correction, as each small slip would wait for one person.

## Gone ahead with on 23 December 2026, unless the owner says otherwise

- Papers added to an examination form that was refused after it was paid are charged at the session's rate for a paper (`apps/web/src/lib/exam-cell.ts`).
- A refused form closes nothing in the attendance register until it is sent again (rule 6).
- The credits of a subject attended again do not count towards the most a term allows; and in a term in which nothing of their own semester is taught, such a student may register for that subject alone (`apps/web/src/lib/academics-registration.ts`).
- A shortage excused later lifts the need to attend again. A subject attended again, sat and failed is an ordinary old paper.
- Somebody who left with no joining day on record counts in each year up to the day they left (`apps/web/src/lib/on-the-rolls.ts`).
- A text about an overdue fee reaches the guardian of an adult student only where the student shares their fees with them (`apps/web/src/lib/messaging.ts`).
- A salary that changes inside a month is paid by the days on each (`computeSlip`, `apps/web/src/lib/payroll-rules.ts`), at schools too.

## What this does not change

A school's fees, registers and examinations, but for the salary line above. What was filed, issued or published before stays as it was.

## Still to be asked

- The technical council's clause on what is kept after classes begin was read only as other sites quote it. A person has to read the council's own handbook.
- An internship under AICTE may now follow any semester; on 14 November 2026 the owner had named semesters 2, 4 and 6.
- Whether seats set aside for women, defence families and others are to be enforced at admission. They are shown and not enforced.
