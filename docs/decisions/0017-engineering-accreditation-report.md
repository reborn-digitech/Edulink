# 0017 — The report for the Accreditation Board of an engineering programme

Status: the report is built and shut for real colleges on 23 December 2026. One answer of the owner (22 December 2026) is quoted below; every other rule is this record's reading of the code and stands unless the owner says otherwise. Read with [0014](0014-approvals-register-and-points.md) (the approved seats) and [0018](0018-what-a-colleges-rules-follow.md) (who counts as a teacher elsewhere). Governs `packages/contracts/src/v1/nba-formats.ts`, `apps/web/src/lib/nba-report.ts`, `apps/web/src/lib/nba-facts.ts`, `apps/web/src/lib/nba-rules.ts`, `apps/web/src/lib/nba-paper.ts` and `apps/web/src/lib/nba-what-if.ts`. Its table came with the migration `20261224100000_approvals_cases_marks_report`.

## Context

The National Board of Accreditation asks an engineering programme for a self-assessment report, in one format for autonomous institutions and another for affiliated ones. The older page prepared ten criteria of an earlier format. The Board's current files were read from copies held elsewhere, not from the Board's own downloads.

## The decision

**1. Engineering comes first.** The owner's word: "Engineering". Nothing is decided for pharmacy, health, law, agriculture or any other kind until the owner turns to it, and no page says that one is coming.

**2. The two formats are tables** (`packages/contracts/src/v1/nba-formats.ts`): the one of July 2024 for an autonomous college and the one of January 2025 for an affiliated one, for degree programmes only. Each line says how it is found: worked out from the college's records, typed, judged by a person, or open. **What is open is said to be open and is never counted as 0.** The list `NBA_OPEN_POINTS` names each thing the copies left unclear.

**3. It counts by the Board's own dates** (`NBA_DATES`), not by those of the college's other returns. A teacher counts who had joined by 31 August and was still there on 30 April; one who does not is listed with the reason. Until 30 September the report is for the year before.

- Seats come only from the letters in the register of approvals.
- A year with no records may be typed as a total, and is printed as typed. A year with neither is open.

**4. Who does what.** The quality cell's coordinator sets the report up and writes it; a head of department writes the answers and the typed figures of their own programmes; the office and the principal read. What the whole college answers once is typed once a year for all its programmes. A head opens a file of the quality cell only where the coordinator named it on a visit made for that programme (`apps/web/src/lib/visit-files.ts`).

**5. The paper is kept whole** as it was made (`apps/web/src/lib/nba-paper.ts`), and the data audit makes it again from the same facts and compares. The page where figures can be tried out changes nothing.

**6. It stays shut for real colleges until a person has compared the Board's own files.** `NBA_COMPARISONS` is empty, and only a person who has done the comparison fills a line in: the file's name and checksum, the day, the name, and the checksum of the table compared with it. `nbaReportOpen` opens a format when every file it needs has such a line, and a later change to the table shuts it again. `npm run nba:sheet -- <folder>` (in `apps/web`) prints what to compare. Until then a real college has the older ten-criteria page, and only the test and the demo colleges see this one (`nbaFormatsFor`).

## How it was decided

| Asked | Answered by the owner | When |
|---|---|---|
| Which kind of college is finished first? | "Engineering" | 22 December 2026 |

"Yes, and name them" ([0018](0018-what-a-colleges-rules-follow.md), rule 13) was asked about NAAC's yearly report and accreditation, not about this report, which goes by the Board's dates.

## What this does not change

The older page and what is typed on it. NAAC's figures. No score here is a forecast of the Board's decision.

## Still to be asked

- **Who compares the Board's files, and when.** Nothing opens before that.
- Which reading holds for the items in which the two formats' copies differ.
- Whether a principal who teaches counts as a professor of the programme.
- Whether a typed total may stand where a part of the year's records exists.
- Whether postgraduate and diploma programmes follow. Neither has a table.
