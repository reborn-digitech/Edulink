# 0015 — The case desk: harassment, ragging and discipline at a college

Status: in force from 23 December 2026. Two answers of the owner (22 and 23 December 2026) are quoted below; every other rule is this record's reading of the rules named here and of the code, and stands unless the owner says otherwise. Read with [0002](0002-minors-data-policy.md) (amendments of 24 December 2026: every fact of a case, who reads it and when it goes) and [0009](0009-operator-access-always-on.md) (the company's team opens no case). Governs everything under `apps/web/src/lib/cases/`, `apps/web/src/lib/committee-members.ts`, `apps/web/src/lib/committee-confirm.ts`, `apps/web/src/lib/conduct.ts`, `forCaseDesk` (`apps/web/src/lib/tenant-context.ts`) and the lists in `packages/contracts/src/v1/cases.ts`. The tables came with the migration `20261224100000_approvals_cases_marks_report`. Colleges only.

## Context

A college must inquire into a complaint of sexual harassment through its internal committee, and into ragging through its anti-ragging committee, each inside days the rules fix (UGC's regulations of 2015, the Act and the Rules of 2013; UGC's and AICTE's regulations on ragging of 2009; in Maharashtra also the Act of 1999). The grievance desk held such a complaint as one text with a state, and no committee member could open it.

## The decision

**1. Who opens what.** The owner's words: "Yes, own cases only". A member of the internal committee opens cases of harassment and a member of the anti-ragging committee cases of ragging, each only its own kind. `apps/web/src/lib/cases/access.ts` is the one rule, asked by every page, door, file, print and notice.

- A seat opens cases while its holder sits: an account of the college, added by the office, confirmed by the principal, begun and not ended (`apps/web/src/lib/committee-members.ts`). When the person leaves or the term ends, it ends at once. The internal committee takes neither the principal, nor a head of department, nor the office.
- A committee member named in a case cannot open it as a member, under any account of theirs. Whoever is named has the party's page only.
- A member confirmed by somebody who is named in the case waits until the presiding member lets them in.
- The principal, or the office where there is no principal, reads ragging from the first minute, and harassment from the committee's report on. Sooner only where the person affected was under 18 on the day of the complaint, or for a request for relief alone. The office reads neither kind and sees only that a case exists, but for the rule below on a case that nobody may take. The committee's own notes, its hearings and anything about a witness stay with the committee.
- Students, people from outside and support workers can sit on a committee as names. They open no case, nobody confirms them, and they are named among those who were at a hearing and count there, unless somebody of the same name stands in the case: without an account nobody can tell the two apart.
- Somebody whose name was typed is shut out of nothing. When their account is added, the committee says whose typed name it is: the account takes that place in the case, with every step and order of it, and is shut out from then on. A note keeps the name as it was typed.
- A case that nobody may take is not lost: with no free member the principal reads it whole. Asked on 23 December 2026 who should read the open cases of a committee that has no members left, the owner answered: "Principal only". The office marks who has left, so it could empty a committee and then read a complaint about one of its own people. Once a committee of the kind has had a confirmed member, the office therefore reads none of its cases, minutes or yearly figures, whether the members have left, their terms have ended, their accounts are paused or they are named in the case; it is told only that members must be named, in the same words whether there is a case or not. What needs two people waits until the principal has confirmed a new member. `officeStandsIn` (`apps/web/src/lib/committee-members.ts`) is the one rule, and a member once confirmed stays on record for it.
- The office reads beside the principal while the committee never had a confirmed member, a complaint whose writer has not yet said whom it is about, and one decided before there was a case desk. Where a harassment complaint is about the principal, no member is free and no other principal is there to read it, the office reads it, as the owner was told with the question of 23 December 2026. A principal who complained or is a witness hands it to nobody, and nor does a second principal whose account is paused. Where ragging names every principal who can act and no member is free, the office enters the police report and the letters and reads nothing else. At a college without a principal the office is the head: a college's only principal can therefore be neither paused nor recorded as having left before the next one is added (`apps/web/src/lib/membership.ts`, `apps/web/src/lib/staff-leaving.ts`), and the principal is told when the office invites somebody else to the post.
- Discipline has no committee: the office opens it and proposes, the principal decides.
- **Every opening is recorded** (the case, a paper, a print) before anything is shown. The principal and the presiding member read who looked. What a party reads on their own page is not an opening. The app can neither change nor remove such a line; it goes with the case after five years (rule 6), and the database answers for a case only inside the case desk.

**2. The steps and the days.** Each step has its day and is never edited: a wrong one is struck out with its reason (`apps/web/src/lib/cases/state.ts`). The page shows the days the rules give (`caseDays`): 24 hours for the police where ragging is a crime, 7 days for the copy, 10 for the answer, 90 days for an inquiry into harassment and 7 into ragging, 10 for the report, 30 for the college's action and 30 for an appeal, 90 for an employee's, which only an appeal to a court or tribunal meets. A complaint after three months of the incident, and within six, waits for the committee's reasons. While the complainant is under 18, neither the copy, nor a notice of a hearing, nor a hearing is entered before the police report, or the reason why none is due. The actions are the rules' own lists.

**3. Two people make an order.** Whoever proposes an order does not decide it (`apps/web/src/lib/cases/orders.ts`). In a complaint nobody is punished before the step is entered that they were told of it, or sent the copy: that step is what opens the case to them on their own page, to answer, to read the order and to appeal. An order changes nothing else in the platform by itself: not a result, a room, a scholarship or an attendance day.

**4. The two sides.** In a case of harassment the complaint reaches the person complained of as a copy, with the name of whoever made it and without the names of the witnesses, on paper and on their page, one to each where there are more. In a case of ragging it does not, as the rules bind the college to protect the identity of whoever reports ragging: the committee writes what the person is said to have done, and that person reads those words alone. Neither the complaint, nor the paper sent with it, nor the name of whoever reported it or of the student it was done to reaches them by their page, the phone, a file, a printed paper or their own download; a name written into those words, an order or a result is left out as a witness's is. A step marked before this rule, with no such words, shows them only that a complaint came. Until the committee marks the copy or these words as sent that person sees nothing; then a quiet notice leads them to it. The answer, the order and an appeal are read and written on the party's own page (`apps/web/src/lib/cases/party.ts`). What is meant by an order stands on the page of the person it is about. The result of an appeal is told to both, and its words to whoever appealed. Nobody is told that a case about them is open before that, and a witness is never named to either side.

**5. The papers** are printed from the case in English, Hindi or Marathi: the copy of the complaint or, in ragging, the committee's words in its place, the call to a hearing, the cover of the report, a show-cause notice, the order, and the answer where ragging was not found (`apps/web/src/lib/cases/papers.ts`). Each is addressed to one person and leaves out the witnesses' names as they are entered, and in ragging those of whoever reported it on every paper that is not their own; whoever prints it reads it first, as a name spelt otherwise would stand. Each print is an opening on record.

**6. Five years.** The words, names, papers, steps and openings of a case are deleted five years after its last closing (`apps/web/src/lib/cases/purge.ts`, `RETENTION_CASES_YEARS`). The kind, the days, the finding and the action stay without a person. A case closes on the day of the appeal's result, or the day after the last day to appeal; a ragging or discipline case on the 31st day after the order or the finding (`closingDay`, `apps/web/src/lib/cases/closing.ts`).

**7. Holds.** A court, the police or a council can ask for a case to be kept. Each request is a hold of its own, and the deletion waits until the last one is lifted. A ragging order waits also until its student has left.

**8. What goes out of the desk** is counts for the yearly report and the quality cell, and a person's own download of their own data: their own complaint with its result, and an order against them, with nobody else's name. A guardian's download, page and notices say nothing. Reminders (`cases:remind`, 08:10) go only to people who may open the case and say neither its kind nor a name.

**Gone ahead with on 23 December 2026, unless the owner says otherwise:**

- an appeal in a ragging case goes to the Vice-Chancellor;
- somebody entered in a case by mistake can be taken off it, with a reason that stays;
- the words of a closed case are deleted five years after its last closing (rule 6);
- the leaving certificate prints "Punished for ragging: yes or no". The certificate desk is told only whether an order stands (`apps/web/src/lib/cases/ragging-order.ts`), and the office answers.

## How it was decided

| Asked | Answered by the owner | When |
|---|---|---|
| May the members of the two committees open the cases? | "Yes, own cases only" | 22 December 2026 |
| If a committee has no members left, who should read its open cases? | "Principal only" | 23 December 2026 |

## What this does not change

An ordinary grievance stays on the grievance desk. A school's incident log stays as it is. No amount, no caste and nothing about health is asked for in a case. The assistant reads none of it.

## Still to be asked

- Whether the closing days above are the right start of the five years.
- Whether the principal should read the minutes of the internal committee.
- Whether an outside or a student member should ever open a case, and whether a support worker should have a page to complain from.
- What a hearing does without a presiding member. The platform refuses nothing there.
- Whether a student's name belongs on the public list of a committee.
- The list of actions for discipline and who hears that appeal, which no council's rule read here fixes.
