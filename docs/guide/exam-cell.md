Roles: EXAM_CONTROLLER

# The exam controller's guide (college)

This guide is for the controller of examinations at a college, whose home is `/exam-cell` ("Exam cell"). Every page here is behind the Exams module; while the college has it off the home says so and nothing else opens. An affiliated college's cell takes forms with eligibility and no-dues, issues hall tickets, seats the halls, assigns invigilation, enters the university's marks twice or imports its result file, computes results under the scheme, decides revaluations and backlogs and issues grade cards. An autonomous college does all that and conducts its own papers: question papers in a sealed store, printing lists, central assessment, degrees and the convocation. The menu's "Day to day" holds "Messages"; "Running things" holds "Account", "Leave", "Staff attendance", "My letters" and "Exam flying squad". The office and the principal read the cell's pages; only you write them, except where this guide says the principal decides. Fees are recorded as demands on each student's ledger and paid there; nothing is paid in the app.

## How is a session's life laid out?

Open `/exam-cell`. "Exam sessions" lists each session with its term, kind, "{forms} forms, {submitted} submitted, {approved} approved" and its status: "Draft", "Taking forms", "Sittings", "Assessment", "Published" or "Closed". A session moves forward in that order and never back. Press a session to open its tabs: "Forms", "Sittings", "Marks", "Results" and, at an autonomous college, "Conduct". The buttons "After results" and "Results analytics" at the top open the pages that stand outside any one session. When a grace proposal is waiting the home shows "Grace proposals waiting" with "The principal decides each proposal."

## How do I create a session?

Open `/exam-cell` and use "New session". If the college has no terms yet the card says "The college has no terms yet; the office adds them in academics first."

1. Give the "Name", choose the "Term" and the "Kind" ("Regular" or "Supplementary").
2. Choose the "Fee head for exam fees", or "None (no demand is raised)".
3. Set "Forms open" and "Forms close", "Fee per course (₹)", "Fee per backlog course (₹)", "Photocopy fee (₹)" and "Revaluation fee (₹)".
4. Set the late fee: "Late fee from" and "Late fee (₹)".
5. Press "Create session".

The session starts as a "Draft". While it is a draft or taking forms, "Change the session" on its Forms tab rewrites every field and "Save" keeps it; after that the window and fees are fixed.

## How do I put my signature on the papers I issue?

Open `/exam-cell`. "Your signature" says "No signature yet: papers you issue print a bare line until you add one." Choose "A PNG of your signature" and press "Save signature". It then reads "Your signature is on file: it is printed on the grade cards and transcripts you issue." The image is kept in the record, never as a link, and is drawn with the college's seal on every grade card, transcript and degree certificate issued after it; a hall ticket prints the "Controller of examinations" line. A new PNG replaces the old one for the papers issued from then on; papers already issued keep what they printed. Only the controller's own signature is used here; the office and the principal do not sign the cell's papers.

## How do I generate forms and open the window?

Open the session (its first tab is "Forms"). "The form window" reads "Opens {opens}, closes {closes}. {course} a course, {backlog} a backlog."

1. Press "Generate forms". Every registered student gets a draft form from their registrations and open backlogs; a course the student has already passed is left off it, and the message says "Forms written: {count}." Pressing it again writes nothing twice.
2. Press "Open the form window". The session becomes "Taking forms" and each student may submit from their own exams page.
3. "Forms" lists every form with its courses (a backlog marked "backlog"), "Not submitted", "Submitted", "Approved" or "Refused", its fee and "on the ledger: {status}".

A student's own submission is refused without attendance eligibility (from the term's eligibility list, condonations counted) or with a no-dues line open; the fee becomes a demand on their ledger when they submit. "Submit for the student" submits a draft form on their behalf while the session takes forms. A refused form can be sent again: by the student while the window is open, or by you with "Send again for the student", and it then waits for your decision like any other. The conditions are checked afresh, the late fee stays the one of the first sending, and a fee already paid is not asked twice. Papers added to a form whose fee is already paid are charged by themselves, at the session's rate for each: the form then shows "Papers added after the fee was paid: {fee}", and reads as paid only when every charge is. One paper changed for another at the same rate costs nothing.

What a shortage of attendance bars is the college's choice, made by the office on "Set-up". Where it bars the whole form, the form is refused. Where it bars only that subject, the form goes in without it and says "Not entered, as attendance is short: {courses}. Its classes are attended again with the next batch, and then its examination is sat."; the subject is not charged, seated, printed on the hall ticket or marked. When the session's result is published it becomes one of the student's backlogs, with no attempt used, and the term is not passed until it is passed. The student attends its classes again before sitting it, as the next part says. If the shortage is condoned after you approved such a form, or the teacher has to correct the register, write the reason and press "Send back to the student" under the form while the session still takes forms: the register opens again for that student, and once the form is sent again the subject is judged afresh. A fee already paid is not asked twice.

A student may leave a backlog for a later session. The form then says "Left for a later examination: {courses}", the paper is not charged, and "Generate forms" does not put it back.

A subject barred for attendance is attended again with the next batch before it is sat. "Generate forms" leaves it off, the student cannot add it, and the university's order does not bring it in. Once the student is registered on its class in a term that teaches it, it is on the form of that term's session as one of the term's own courses, at the ordinary fee and held to attendance as they are, and its college marks are those of the new class. Barred again, the student attends again; sat and failed, it is an ordinary backlog from then on. If the shortage is condoned afterwards, it is sat as an ordinary backlog with no more classes. "To attend again" on the exam cell's page opens the list: each student, the subject, the term and percentage of the bar, "may be sat until {date}", and "Not taught this term", "Taught this term, not registered yet" or "Registered this term". The office registers the student.

"Generate forms" leaves two other kinds of backlog off the forms: one whose last day has passed, and one with no paper to sit. The second is a course with its own table of marks in which the student passed every part of the examination and failed only the college's own marks. It stays a backlog, marked "no paper to sit, waits for new marks from the college", and is not charged. Once the college has locked new marks for the student, the next "Generate forms" puts it on, and it is then charged like any backlog, though nothing is sat again. A paper already on a form not yet sent comes off when you generate the forms again; until then the form cannot be sent. If the form was already sent, it cannot be approved: refuse it with the reason, generate the forms again, and it can be sent without the paper.

## How do I let a student sit an old paper after its last day?

Only by the university's written order. While the session is a "Draft" or "Taking forms", its "Forms" tab has the card "Old papers past their last day" when a course of the college has its own table of marks or a programme its own "Most years from admission to finish". A college with neither does not have the card.

1. Choose the "Student and paper". Only papers past their last day are listed, with that day.
2. Enter the "Number of the order" and the "Day of the order", as written on it.
3. Press "Add the paper". The student is told, the order is shown on the form, and the paper stays on it when the forms are generated again.

A form already sent without the paper goes back to be sent again with it, by the student or by you; an unpaid fee is cancelled and raised afresh, and a fee already paid is not asked twice. Typed the number or day wrongly? Choose the same paper again and enter them as they should be. After the forms are locked no paper can be added.

Put it on the wrong student's form? In the same card press "Take back" on that line. The paper comes off with its seat and its share of an unpaid fee, the student is told, and it stays an old paper as before. Where it was the only paper of the form and nothing was charged for it, the form goes too; a form whose charge was forgiven stays, says "No paper is on this form." and cannot be sent. A form that had gone back to be sent with it is sent again without it. Once a mark, an absence or an unfair-means case stands for the paper, or its fee is paid or was reduced by the office, it stays on the form.

## How do I approve or refuse a form?

Open the session's "Forms" tab. Under a "Submitted" form that is not yet locked:

1. Write a "Reason" if you refuse, or if you waive the fee.
2. Tick "Waive the fee" when the college waives it; the reason is recorded against the form.
3. Press "Approve" or "Refuse".

An approved form is the student's seat in the session; its courses are what the marks sheets and results read. "Forms for the university" cuts the submitted and approved forms as a CSV on the export page: copy it or press "Download". Its headings are the university's and stay in English.

## How do I move the session on?

Open the session's "Forms" tab. One button offers the next step: "Open the form window" (a draft), "Lock forms and start sittings" (taking forms), "Move to assessment" (sittings), and once results are published, "Close the session". Locking the forms freezes every approved form (each is marked "Locked") and starts the sittings; nothing more can be submitted or decided. Each move says "The session has moved on." What each stage allows: forms are generated and the session rewritten only as a "Draft" or while "Taking forms"; marks are entered during "Sittings" and "Assessment" and before publication; a run is computed at any stage and publishing makes the session "Published"; "Close the session" is offered only after that. A closed session changes no more, though its after-results work (revaluations, backlogs, papers) goes on from "After results".

## How do I make the date sheet and the halls?

Open the session's "Sittings" tab. "Date sheet" says "Each paper with its halls. Seating is on alternate seats; two papers at one hour may share a hall."

1. Choose the "Course", the "When" (date and time) and the "Minutes", and press "Add paper". Adding a course already on the sheet moves it. Moved to an hour at which another paper sits on some of the same chairs, it loses its seats and the message says so: seat it again. Once a hall of the paper is marked or closed, its day, time and length stay. If an invigilator of the paper watches another hall at the new time, the move is saved, the message names them and stays, and the exam cell gets a notice. "Invigilation" on the same page lists everybody who has two duties at once until you swap one of them.
2. Each paper shows its time, length and "{count} sitting". Under it, add a hall with its "Hall" name and "Seats" (at least two) and press "Add hall".
3. Press "Seat this paper" to seat it on alternate seats, or "Seat every paper" under "Hall tickets and seating" for all at once. A paper that does not fit says "{count} did not fit: add a hall."
4. "Seating" opens the paper's plan hall by hall: "Seat {n}" with the student and seat number, and "{count} without a seat: add a hall" if any.
5. "Attendance sheet" on a hall is the hall's sheet for its paper as a PDF, with seat, name, answer-book number and a signature column. Once the hall is marked in the app, it prints what was marked.

Two papers whose times overlap may share a hall: one takes the odd seats, the other the even ones, even when they do not start together. Once anybody of a paper is marked present or absent, its seats are not made again. A student still without a seat is given one under "{count} without a seat" on the paper's "Seating" page, with "Give a seat".

The papers are also what the exam flying squad sees on its desk.

## How do I issue hall tickets?

Open the session's "Sittings" tab. "Hall tickets and seating" says "{count} approved forms have no hall ticket yet." Press "Issue hall tickets": every approved form without a ticket gets one, numbered, with a box to stick a photograph in and a QR to the public check, and the message says "{count} hall tickets issued." The student (and a minor's guardian) opens the PDF from their own exams page; the form on the Forms tab shows the ticket number. Seat first or after; the ticket carries the seats that are built.

## How do I put the university's seat numbers on the hall tickets?

At an affiliated college, issue the hall tickets, then open the session's "Sittings" tab, "The university's seat numbers". Paste one line for each student, the PRN, a comma and the seat number, and press "Save the seat numbers". The message counts what was saved and says of each line it could not use why: a PRN that no approved form has, a student without a hall ticket, a number given twice or already another student's. The number is then the "Seat number" on the hall ticket, with the college's own number beside it; the student is told to take a new print. It goes out in the file of forms, in a last column "SEAT_NO", and in the file of results, and it finds the student in the university's result file. To change two students' numbers round, paste both lines together; a PRN with nothing after the comma takes the number off. A closed session takes no more.

## How do I assign and swap invigilation?

Open the session's "Sittings" tab. Under "Invigilation":

1. Choose the "Hall" (shown as paper and hall) and the "Member of staff", and press "Assign duty".
2. To swap, choose the "Duty", the "Swap to" member, write the "Reason" and press "Swap".
3. On the date sheet each hall shows its invigilators as "Assigned", "Swapped" or "Done"; press "Done" beside one after the paper.

The member of staff sees the duty on their "Exam duties" page. Remuneration for invigilation is recorded separately below.

## How is attendance marked in the hall, and who corrects it?

Whoever watches a hall marks it from their "Exam duties" page; you can mark any hall. Open the paper's "Seating" from the "Sittings" tab and press "Attendance and answer books" under the hall. It opens from the day of the paper, once the sittings have begun.

1. Choose "Present" or "Absent" for each student and type the number printed on the "Answer book", and any "Supplements" with a comma between two. A number that another seat already has is shown there; it is not refused.
2. Press "Save" as often as you like. "Save, and mark the rest present" marks everybody still open.
3. Press "Save and close the hall" once everybody is marked, then print the "Packing slip": the present with their book numbers and the absent, by seat number and without names. The seat number is the one on the hall ticket: the university's where you pasted it, else the college's own.
4. After closing only you can correct a seat, until the results are published. "Open the hall again", with a reason, gives it back to its invigilators, who are told.
5. On the paper's "Seating" page, "Blank answer books of this paper" keeps how many were "Received", "Used", "Spoilt" and "Left". Where they do not add up the page says so.

The "Marks" tab shows beside each student what the hall says: "Absent in the hall", or the number of the answer book. It refuses no mark and types none. Students of other colleges who sit at your centre, and the centre's bill, are not kept here.

## How do I record a case of unfair means and the committee's decision?

Open the session's "Sittings" tab, "Unfair means". Choose the "Paper", the "Student" (any student sitting the session) and "What was found", write "What happened" and press "Record a case". The case gets a number and opens on a page of its own, which you and the principal alone read. A case the flying squad reported is there already, in the squad's words. Where the student had an open case on that paper, what the squad wrote is a "Note of the exam cell" on it, in the member's name.

1. Under "Enter a step" enter each thing that is done, with its day: "Taken from the student", "Notice to the student", "The student's reply" when it comes on paper, the "Hearing" with who sits at it, and a "Note of the exam cell". You can add a "Paper or photograph" to each. The student is told of a notice and of a hearing, and from then on reads the report and the steps, but not your notes, who sits at the hearing or its paper. Do not name another student in them.
2. Under "Decide the case" choose the "Committee's decision" ("No action", "Warning", "Paper cancelled", "Whole session cancelled" or "Debarred from the next session"), give the day and the words, and press "Record". Whoever reported the case cannot decide it: another controller or the principal does. Where the college has nobody else, the page says so and the office is told: ask it to give a second person the post of exam controller. The page says what the record lacks, such as a notice or a hearing.
3. When the student appeals, or you enter an "Appeal" that came on paper, the same place says "Decide the appeal".

A wrong step is struck out with its reason and stays readable; when it is a notice or a hearing, the student is told that it is taken back. A decision is never struck out: "Put a new decision in its place" enters another, and the earlier one stays on the record. If the results were published before a decision that changes them, compute them again and publish the corrected run.

The page counts the days since the report. Five years after the last decision the report, the steps and the papers are deleted; the number, what was found and the decision stay. If a court, the police or a council asks for the case, say so under "How long this case is kept".

## How do I record remuneration?

Open the session's "Sittings" tab, "Remuneration": "A record of what is owed; the college pays it outside the app." Choose the "Member of staff", "For" ("Paper setter", "Moderator", "Invigilator" or "Assessor"), "How many" and the "Rate (₹)", and press "Save". The line reads "{count} × {rate} = {amount} · duties on record: {duties}", the last figure being the duties the session holds for that person, so a count that differs from it is yours to explain. Somebody who has left the college is given no new duty, and stays in this list, marked "(no longer at the college)", if they worked at the session or left after it was made, so that they can still be paid. The member of staff sees the same line on their "Exam duties" page under "Remuneration", with the same words: "A record of what is owed; the college pays it outside the app." No money moves and nothing reaches payroll; it is a record for the college's own accounts.

## How do I enter marks, or import the university's result file?

Open the session's "Marks" tab. "Marks by course" shows each course of the approved forms with "{matched} of {expected} agreed, {mismatched} disagree"; press a course to open its sheet. The sheet's heading says "External out of {external}; internal out of {internal}, from the HOD's lock. Type AB for absent."

1. Each row shows the student, the "Internal" marks (from the HOD's lock; "(university's)" when they came from the file instead), "Entry one", "Entry two" and the standing "External" mark with its version, or "Waiting" or "Entries differ".
2. Type each mark in "Your entry" ("marks or AB") and press "Save my entry". A mark outside the paper's range is refused with the student's name, at that student's box, and the rest of what you typed stays. A mark stands only when two people's entries agree; the office may make the second entry. The message says "Saved: {matched} agree, {mismatched} differ, {pending} wait for a second entry."
3. Or paste the university's file under "The university's result file": "Paste the CSV with a header row naming PRN, SEAT_NO, COURSE_CODE, INTERNAL and EXTERNAL; AB is absent. Rows that match nobody are listed. With the columns TOTAL and GRADE, the university's own total and grade are kept and compared on the Results tab; they change no mark." Press "Import". The message counts "{created} written, {updated} rewritten, {unchanged} unchanged, {unmatched} not written." A total that is no plain number, as "70/100", is not kept: the message names those lines, and their marks are read all the same.

Entries are taken while the session is in sittings or assessment and before publication. The file is reconciled student by student by PRN or seat number; a row whose student was entered twice by hand is refused with "These marks were entered twice by hand; correct them there."

Where the office has given a course its own table of marks, the sheet has a column for each examination part, for example "Theory, out of 70" and "Practical, out of 25", and "Marks by course" counts the parts: "{matched} of {expected} agreed, counted by part, {mismatched} disagree".

1. Type each part in its own box. The parts may be typed on different days and by different people; each still needs two people who type the same mark, and neither sees the other's before typing. Where the two differ in one part, the other parts stand. The "External" mark appears once every part of the student agrees.
2. Type AB in the part a student was absent from. The other parts still count.
3. A student sitting again may keep a part passed earlier. It reads "{marks}, carried from {session}" and has no box.
4. A course whose marks all come from the college asks nothing: "All marks of this course come from the college. The exam cell types nothing here."
5. In the university's file such a course takes one line for each part, with two more columns, PART and MARKS; INTERNAL and EXTERNAL stay empty on those lines. PART is the part's name or its short code; one that two parts of the course share is refused. With a part missing nothing is stored for that student, and the message names the part. A file without the two columns still works where the course has one internal and one examination part.

In a session with such a course the phone takes these marks too: open the session in the app and press the course under "Marks by course".

## How do I propose grace marks or record the moderation committee's note?

Open the session's "Marks" tab with a course chosen.

1. Under "Grace" ("Under the scheme's rule, with the principal's approval."), choose the "Student", the "Marks" (half marks allowed, up to twenty), the "Rule" ("To pass the course" or "To reach the next class") and the "Reason"; press "Propose". The line reads "Waiting for the principal" until the principal approves or refuses it on the exam cell's home; approved grace becomes the mark's next version. If a correction since then has already brought the student to the pass mark, or has marked them absent, the principal's "Approve" is refused with the reason and the proposal is refused instead.
   For a course that has its own table of marks, grace goes to a part the examination gives, never to one the college gives; where there are several, choose the "Examination part". The scheme's limits for a course and for a session count the grace of all parts together. With 12 inside and 26 in the paper, two grace marks on the paper make 40.
2. Under "Moderation committee", write the committee's "Note" and press "Record". It is kept against the chosen course, or the "Whole session" when none is chosen.

## How do I compute and publish the results?

Open the session's "Results" tab. "Result runs" says "Each run is kept. Publishing one supersedes the one before; a change after publication is a new run."

1. Press "Compute results". The run is computed under each programme's scheme from the locked internal marks and the agreed external marks; the message says "Results computed. Students: {count}."
2. Press "Run {number}" to read it: each student's card lists every course with credits, internal, external, total, grade and "Pass", "Fail", "ATKT" or "Absent", then the SGPA, credits earned and class. Where old papers were sat with the term's own courses it reads "credits of this term's own courses: {earned} of {of}" and, if any were passed, "credits of old papers passed: {credits}". A subject the student was kept from for attendance is named: "Not entered, as attendance was short: {courses}". So is any other paper of this examination the student was not entered for: "Not entered: {courses}". With either the term is not a pass and has no class.
3. The run's line summarises "Students: {students} · passed {passed}, ATKT {atkt}, failed {failed} ({rate}%)".
4. Press "Publish". The students are told; the session becomes "Published"; backlogs open for each failed course and the term's credits wait for the Academic Bank.
5. "Results for the university" cuts the run as a CSV on the export page.

A run cannot be published while a student in it has an unfair-means case that nobody has decided, also one opened after the run was computed: decide it, or hold that result back and compute again. After publication a new run needs "Why a new run", and a run that changes a published result is the principal's to publish: beside it the page says "This run corrects a published result: the principal publishes it." The placement cell reads the published CGPA; the IQAC's predictor counts the passes.

### How do I check the results against the university's own total and grade?

If the result file had the columns TOTAL and GRADE, the session's "Results" tab has a card, "The university's total and grade". It compares them with the run you are reading and says "Different: {count}, of {compared} compared with run {number}."; the list below shows the university's total and grade beside this run's, fifty to a page. Nothing is changed by it. Look into each difference; if a mark is wrong here, correct the mark and compute again. A result that is not in the run, as one held back, is only counted. A file imported again replaces the total and grade it gives anew.

### How do I publish when one student's mark or case is still open?

On the "Results" tab, under "Results held back", the list puts whoever the run waits for first, with the courses. Choose the "Student" and the "Reason", add a "Note for the exam cell" if you need one, and press "Hold this result back". Then compute and publish: the others' results come out, and this student reads on "My exams" that the result is held back and why, never the note. For an open case of unfair means the reason is given only once a notice or a hearing has been put to the student; until then, and always while a student's record is being checked, the page and the notice say only to ask the exam cell. A result is never held back for unpaid fees, so that is not among the reasons. When the mark or the decision has come, two people type the mark on the "Marks" tab, where that student's box is still open (the college's own marks come when the head of department locks the class's), and you press "Release", compute a corrected run and the principal publishes it. The student's days to ask for a photocopy or a revaluation begin then.

### What happens to a paper a student was not entered for?

With a regular session's first result, every paper of that examination that a student is registered for and was not entered for becomes an old paper, with no attempt used: the form was not sent or was refused, attendance was short, or the student was debarred. The term is not passed until it is. The student is told, and it goes on a later form. One missed for short attendance waits until its classes are attended again. The student reads why; a guardian reads only that the paper is open and since which examination. A paper is of this examination where it stands on its date sheet or on an approved form as a paper of the term; those of another year, whose examination comes later, are counted under "Of another examination", and nothing is opened for them. "Papers students were not entered for" on the "Results" tab lists them. For a session published before 24 December 2026 press "Open them as old papers" there; above the button the controller reads whose papers they are and why, and more than ten are folded under "Whose papers these are". "Take back" undoes one opened by mistake, such as for a registration that should have been dropped, until the student has sent a form with it. The button does not open it again: it stands under "Taken back", where "Open again" brings that one back, and where the office presses "Drop the registration" if the registration was the mistake, also after the term has ended. Compute a corrected run after opening papers with the button and after taking one back. Until it is published, a paper taken back still counts as not passed in the student's result, and one opened with the button counts there, but not yet in the run and the pass rates: the card says how many students' published result still says that the term is passed.

### How many days may a result take?

The exam cell's home and the "Results" tab count the days from the last paper on the date sheet until the result is out. The controllers are told in the morning when it is not out 25, 30 and 45 days after, and at 45 the principal too, who reads that you write the reason. Where the reason is written already, nobody is asked for it. In Maharashtra a result is due within 30 days and no later than 45. Once it has taken more than 30, write "Why the result is late" on the "Results" tab, without naming a student.

### When a course has its own table of marks

A session whose courses all go by their schemes is published as described above. Where one has its own table:

- Before the first publication of the session the tab shows "Before you publish run {number}": every course of the run with its maximum and its pass marks, part by part, in marks. Compare them with the university's rules, tick "I have compared these figures with the university's rules, and they are right." and press "Publish". If one is wrong, do not publish: the office corrects it, and you compute the results again. Once the results are out the figures cannot be changed; the right ones then go into a new scheme, for later students. From the phone, a session that has a course with its own table is published on the website, where the list is.
- In a student's card a course with its own table names what was missed with its pass mark, as "Self-learning 9 of 25, needs 10", and "Marks by part" opens every part, with any grace in it and the session a carried mark was won in. A paper cancelled for unfair means shows its grade alone, with "This paper was cancelled, so its marks do not count."; the student reads the same.
- "Results by part" cuts a second file, one line for each part. "Results for the university" keeps its columns.
- "Results analytics" says under such a course how many reached each pass mark. The pass rate itself counts the course once.

## How do I correct a published mark?

Open the session's "Marks" tab with the course chosen; after publication the card "Correct a published mark" appears: "A new version with your reason; then compute a new run." Choose the "Student", type the new "External" mark, write the "Reason" and press "Correct". The message says "Corrected as a new version; compute a new run." Then compute the run on the Results tab, and the principal publishes it. A revaluation that changes marks does the same; the Results tab warns "Revaluations that changed marks and wait for a corrected run: {count}."

In a course that has its own table of marks and several examination parts, choose the "Examination part" too: that part alone changes and the others stay as they are. A mark carried from an earlier session is corrected in the session it was won in, and marks the college gives are corrected by the course's teacher and head on their "Internal marks" tab, not here. Grace approved to pass the course goes along with a corrected mark, and comes off when the course now passes without it or no longer passes with it.

### What do I do when an internal mark is corrected after the result?

"Corrections of internal marks" on `/exam-cell` lists the requests that wait for the controller of examinations: those for a mark whose result is out, those the head of department asked for, and those of a department that has no head. One that you asked for yourself waits for another controller or, where the college has none, for the principal, who answers it on the same page. Press "Agree", or type a note and press "Refuse". The published result does not move by itself: the correction stays on the card with the session it belongs to until you press "Open the results", compute a corrected run with its reason, and the principal publishes it. Where the university's own file gave a different internal figure, that figure stands and the card asks for nothing. Importing the university's file again does not bring the old total back: where its internal mark is the college's own from before the correction, the corrected one stays, and the message names those lines.

## How do I conduct the college's own papers (autonomous)?

Only at an autonomous college; elsewhere the "Conduct" tab says "The university conducts this college's exams; question papers, printing and central assessment are its own." Open the session's "Conduct" tab.

1. "Question papers" says "Kept sealed. Opening one is logged and audited." Choose the "Paper" (a course on the date sheet) and the "Setter" (a faculty member or HOD) and press "Appoint". The setter uploads and seals the paper from their "Exam duties" page; it then reads "Sealed" with "sealed {date}".
2. Press "Open the sealed paper" to open the PDF; every opening is counted ("opened {count} times") and audited. Write the "Moderation note" and press "Mark moderated"; a moderated paper can no longer be replaced by its setter.
3. Under "Printing lists", set "Spare per hall" and press "Draw printing lists": each hall's line reads "{seated} seated + {spare} spare = {count} to print".
4. Under "Central assessment", choose the "Paper", the "Assessor", a "Bundle" name and "How many" answer books, and press "Allot". When the bundle comes back press "Returned".

The assessor sees the bundle on their "Exam duties" page as "with you" until it is returned.

## How do I decide a photocopy or revaluation request?

Open `/exam-cell/after` ("After results"). "Photocopies and revaluations" lists each request with the student, course, kind ("Photocopy" or "Revaluation"), session, "asked {date}", the fee and "on the ledger: {status}". The student asks from their own exams page while the revaluation window is open, and the fee goes on their ledger.

1. Choose the "Outcome": "Photocopy given" for a photocopy; "Marks unchanged" or "Marks changed" for a revaluation.
2. For a change, type the "New external marks".
3. Write a "Note" if needed and press "Decide".

In a course that has its own table of marks, only written papers sat in that session are revalued. The form has a box for each of them, "New mark in {paper} (now {marks} of {of})"; leave a paper empty where its mark stands. A new mark typed beside "Marks unchanged" is refused at its box: choose "Marks changed", or empty it. The practical, the viva and the term work stay as they are: a theory paper raised from 26 to 31 beside a practical of 20 takes the external marks from 46 to 51. A paper carried from an earlier session is asked for in the session it was won in. One request covers the course and is charged once, whichever of its papers is looked at. Once decided, the line says what changed in which paper.

A changed mark is a new version; the request then reads "The marks changed: compute a corrected run." with "Open the session's results", and after the run "A corrected run is computed: the principal publishes it." The student's result shows "Under correction" until the corrected run is published.

## What happens to a supplementary form when a revaluation passes the paper?

When the corrected result is published, the paper comes off the student's supplementary form, whether or not the form was sent or approved, and the student is told. An unpaid fee is lowered or cancelled; a fee already paid is the office's to return. Once the session is in sittings the form and the hall ticket stay as printed, but the student need not sit the paper: staying away does not count as a failure.

## How do I follow backlogs?

Open `/exam-cell/after`. "Backlogs" says "A failed course may be sat again for seven years from the first failure." Where the college has set a programme's most years, the last day is that many years from the student's day of admission instead, whenever the paper was failed: admitted on 17 August 2026 with nine years at most, the last day is 17 August 2035. A student with no day of admission on record keeps the seven years. Each line shows the student, the course, "Attempts: {count}", "may be sat until {date}" ("could be sat until {date}" once past the limit, and no day once cleared) and "Open", "Cleared" or "Past the limit", and "no paper to sit, waits for new marks from the college" where only the college's own marks were failed. When there are more than 300 the card says "{shown} of {total} are listed, those still open first." A backlog opens when a result publishes a fail, when the student was barred from the subject for attendance, or when the student was not entered for a paper of the term (the line then says "not entered in {session}" and why). It is added to the student's next form from their own exams page ("Add backlog {course}") or by the form generation (one barred for attendance only once its classes have been attended again) and clears when a later run passes it. Nothing is typed here.

## How do I issue a grade card, transcript or degree certificate?

Open `/exam-cell/after`. "Grade cards and transcripts" says "Numbered, signed with your signature and the seal, each with a code anyone can check."

1. Choose the "Student" and the "Paper": "Grade card", "Transcript" or, at an autonomous college, the paper of a finished course. That one reads "Degree certificate" on a course that ends in a degree and "Certificate" on a certificate or diploma course, on the paper as in the choice; a college with both reads "Degree certificate, or certificate where the course gives no degree".
2. For a grade card, choose the examination under "Grade card of", or leave "The latest term". It lists every paper of that term at the student's latest result, so a paper passed later in a supplementary session prints its new grade, names that session, and counts in the term's average.
3. Press "Issue".

For a whole class, use "Grade cards for a whole class": choose the "Examination" and the "Class", press "Issue to the class", then "Print the class" for one PDF with a page for each student. A class with no card issued yet is told so beside the button, until another class is chosen or a card is issued. A student whose card already says the same keeps it.

Under a course with its own table of marks, a grade card or a transcript issued now also prints its total and each part with its marks and maximum, whether it was passed, and the pass mark where it was missed. A course cancelled for malpractice prints its grade alone. Papers issued earlier stay as they were printed.

Where the office has typed the least credits a scheme asks under each head, a degree waits for each of them as it waits for the total, and the convocation list leaves the student out until then. The refusal names each head that is short and by how much, and says when passed courses have no head: the office gives them one under "Credits by head".

Under a term's table the card and the transcript name the subjects not sat for a shortage of attendance, until they are sat; a guardian who may not see attendance opens the paper without that line. They name the other papers the student was not entered for as "Not entered: {courses}", without a reason. Credits of old papers passed in the same examination stand beside those of the term's own courses.

Under each term the card and the transcript print the class or, where the term has none, the result ("Pass", "ATKT" or "Fail"). The credits at the foot of a grade card and a transcript count credited internships, and say how many they are. A degree's year of passing is the year the student's last result first came out; a later correction does not move it. For a certificate, a diploma or a postgraduate diploma the paper is headed "Certificate" and says that the student has passed the programme, and does not call it a degree. A degree waits while a backlog is open and until the programme's credits are earned or, where the scheme is finished by its courses, until every core course and every elective the student registered for is passed; the convocation list and the leaving certificates read the same rule.

Where the scheme gives classes by the percentage of marks, each term prints that percentage and its class, and a distinction in one subject is printed beside that subject only. No class is worked out from the CGPA: the transcript, the degree certificate and the convocation list then give none for the whole programme.

A finished minor or honours is named on the degree certificate and on the transcript with its credits. If its credits are no longer all passed, the certificate is refused until the office has put it right. A transcript says how many of its credits are for a minor or honours not completed in the programme, one of a former programme among them. A transcript also has one line for a student's approved activity points, outside the average.

The paper is listed with its serial, kind, student and date; press the serial for the PDF. The student opens it from their own exams page. Each paper carries a QR and a check code: anyone can confirm it at `/certificates/exam` ("Check an exam paper"), which says whether a grade card, transcript, degree certificate or hall ticket is real, from which college and when, never whose.

## How do I send credits to the Academic Bank, or draw the convocation list?

Open `/exam-cell/after`. "Academic Bank of Credits" lists each student's term credits as "Waiting to be sent", "Sent" or "Not sent". When the bank is connected the card says "Sending is a test stand-in: rows are marked sent with a made-up reference. The real Academic Bank is not connected." and offers "Send waiting credits"; otherwise "The Academic Bank is not connected yet: credits wait here until it is." At an autonomous college, "Convocation" draws the year's graduates: type the "Year", tick "Final list" to finalise, and press "Draw the list". Each year reads "{count} graduates" and "Draft" or "Final". A student whose result was corrected after the list of the year they finished in was final is taken into the next list drawn, once, and named there with the year they finished. A failed course of a minor or honours keeps nobody off the list, as the degree is given without it. Somebody whose minor, honours or research year is marked as finished but no longer has all its credits is left off, as their degree is refused too: the page names them under the form with the credits passed and asked, and the next list takes them in once the college office has put it right.

## How do I read the pass rates and the first-year index?

Open `/exam-cell/analytics` ("Results analytics"): "Pass rates from published results only: the students who sat the paper, at their first attempt." The line of a run on the session's results page gives the same pass rate, of those who sat. Choose a term from the row of terms. "First year" reads "{appeared} appeared · {wentOn} went on · mean SGPA of those who went on {mean} · index {api} · passed without a backlog {rate}%", for the academic year of the term you chose; a figure not known yet is left out. NBA's academic performance index is the mean SGPA of the students who went on to the second year, times the share of those who appeared; a student who passed, or who keeps terms with ATKT, has gone on. Of ten who appeared, six passed and two kept terms: eight went on, and a mean of 7.5 gives 7.5 × 0.8 = 6.0. Who went on is known once every programme's results of the year's last semester are published; until then the card says so. The mean and the index are shown when five or more went on. The accreditation report works its first-year figure out in the same way, for one programme; here it is the whole college. The students of a certificate of one semester have no second year to go on to and are left out; the card says so. A student absent from a paper has not appeared for it, and an old paper sat again is not counted. "By course", "By faculty" and "By division" list "{passed} of {appeared} passed" with the rate; "Over sessions" gives each published session's rate. Until somebody has sat a paper of a published result each reads "No published results yet."

### How do I read the results by programme, gender and category, or draw a rank list?

The tables above "By course" count students, not papers: how many sat this term's main examination, and how many passed every paper of the term's own. A student kept from a paper, or whose form was not sent, did not pass all; an old paper on the same form changes nothing. "Final year by programme" is for the academic year of the term and is counted as the accreditation reports count it: old papers and papers of a minor or honours are left out, so a student who failed only one of those stands there among the passed. A group of fewer than five students reads "Not shown", and so does the next group where the small one's result could be worked out from it. Where everybody passed, or nobody did, beside so small a group, the total and the tables that add up to it read "Not shown" too. "By gender" and "By social category" are shown to the exam cell, the IQAC coordinator and the principal, not to the office.

Press a programme to see its grades and its rank list, semester by semester: the students who passed every paper of their form, best average first, by SGPA or, where the scheme classes by percentage, by marks. Equal averages share a place. The page says how many sat and are not in the list. A result held back is in no figure and in no list; it comes in when the corrected run is published, and places can change. "Save the analysis" gives the term's tables as a CSV file, without the list over sessions, the first-year figures and the one programme's grades; "Save the rank list" gives the rank list as another. The IQAC coordinator reads no rank list.

## How do I read the flying squad's desk?

Open `/duties/exam-squad` ("Exam flying squad"). You read what the squad's members log: "Papers" from two days ago to sixty days ahead with their halls and visit counts, "The squad's visits" newest first, each "All in order" or "Something found" with its note, and "Cases of unfair means" with how each stands and a link to its page. A visit that found something tells the exam controllers, and opens a case for each student the squad names. Where a student named has an open case already, the visit says "What was written stands on a case that was open already" with its number, and you read the words there. Where it names nobody, choose the "Student it was found on" beside the visit and press "Open a case"; for a student with an open case that enters the words on it. If you strike the squad's words off a case, the visit then reads "What was written was taken back" with your reason, and no case is opened from it. Where the words are right and only the student was wrong, tick "The words are right, but it was another student" as you strike them, and the choice stands beside the visit again. In the app the case is opened the same way, under the visit. Only a faculty member or HOD holding the squad duty logs a visit; the office gives that duty. "No paper is being sat" offers "Exam cell" to schedule the papers.

## How do I answer a point the office has named me on?

At a college, a council, the university or a visiting team asks things of the college, and the office may name you to answer one. You get a notice, and the point stands at `/staff/points` ("Points I answer"), in the menu under your name. You see the point, its last day and the letter it stands under, and no other letter.

1. Press "Open the letter" to read it.
2. Write under "Your reply" and, if a paper goes with it, choose one PDF or picture under "Paper with your reply".
3. Press "Save my reply". You can change it until the office has sent it.

The office sends your reply and marks the day; you send nothing to the council yourself. When the office names another person, or the point is closed, it leaves your page. In the Shalaghar app on your phone the same points are under "More", "Points I answer"; there "Attach" takes a PDF, or a photograph you have already taken.

## How do I decide students' complaints as a member of the grievance committee?

The office adds you with a last day, and the principal confirms you. From then until your last day "Students' complaints" at `/iqac/grievances/committee` is in your menu, on the web and in the app. It lists the students' complaints but those of harassment and ragging. One that is about you is never listed, nor one whose student has not said yet whom it is about; where the student kept their name back you read "Name withheld".

On a complaint you read the student's words and papers and the college's comments, which are due within fifteen days. Three days before the day of the decision, and once more when it is past, the members who can decide it are told. You can press "Ask the student a question" or "Fix a hearing", which tells the student, the office and the other members of the day. After the hearing use "Enter a hearing that was held" and tick the members who sat. "Make the committee's report" then decides the complaint, within fifteen working days of its filing; it needs at least three members who sat, a student member not counted. While fewer than three can sit on a complaint, the office and the principal decide it and the page tells you so. The student reads the report at once and may appeal within fifteen days. If the student has left the college, send them a copy and then use "Enter that the student has a copy".

## What does a seat on the Internal Complaints Committee or the anti-ragging committee open?

The office adds a member with a last day and the principal confirms them; you are then told by a notice. "Cases" at `/cases` is in your menu while you are a confirmed member of the Internal Complaints Committee or the anti-ragging committee. It lists your own committee's cases by a reference of eight letters and digits, with the state, the next legal day ("Due by {date}" or "Late: it was due by {date}") and "Waits for you" where you decide a proposal. No name stands in the list. Press the reference to open a case: the page says "Your opening is recorded", since the head of the college and the presiding officer read "Who has looked in". A case that names you is not on your list, and a case opens to you no more from the minute you leave the committee. Papers open one at a time, and each opening is recorded too. On a case you "Enter a step" with its day, "Enter a hearing" with who of the committee was there, members entered by name among them, "Enter the finding" after the inquiry has ended, "Propose an action", and enter an appeal and its result; a wrong step is struck out with the reason and stays to be read. If you are too close to a case, open "Step aside from this case": it closes to you at once, and this is not taken back.

"Papers to print" on a case lists what can be printed now, each in English, Hindi and Marathi: the copy of the complaint for the other side (in a case of ragging the committee's own words in its place, without the name of whoever reported it), the notice of a hearing, the cover of the committee's report, the show-cause notice, an order and, where ragging was not upheld, the reply to whoever complained. A paper appears once what it says is entered. Each print is recorded with your name, like any opening. The witnesses' names are left out; a name spelt another way, or half a name in small letters, is not found, so read a paper before you hand it over. "Figures of the year" on "Cases" (`/cases/report`) shows your own committee's numbers for a year: received, decided, pending for more than 90 days, awareness programmes, and the actions ordered. "Print the sheet" gives them on paper, with numbers and no person. A case that names you is in none of them, and the page always says so.

In the Shalaghar app on your phone, "More", "Cases" opens the same cases with a connection. There you read a case, enter a step or a hearing with a photograph from the camera, take off a person entered by mistake, let a member in, step aside and, where it is yours, decide. Nothing of a case stays on the phone, a step without a signal is refused, and the phone blocks a picture of the screen where it can. A photograph opens in the app and any other paper on the web; the finding, a proposal, an appeal, adding a person, striking out a step and printing are on the web too.

## How do I complain of harassment or ragging?

At a college, open `/staff/voice` ("Raise a complaint"), in the menu under your name. A new complaint needs the IQAC module; a case already open stays on the page without it.

1. Choose "What it is about". Under "When did it happen?" give the day if you know it, and write "What happened, and what you would like done". Add a document if you have one.
2. Under "Is it about one of these people?" tick everybody it is about, or "None of these". The list holds the principal, the members of that committee and the office. Whoever you tick cannot open the case and is not told of it. Type anybody else's name, one on each line.
3. Press "Send to the committee".

For harassment, the person you complain about is later given a copy of your words and learns who wrote them. The rules ask for this, so your name cannot be hidden. For ragging it is the other way: the college must protect the identity of whoever reports it. Only those at the college who read the complaint see who you are, and the person you complain about is told what they are said to have done, in the committee's own words and without your name. If you tick everybody who could read the complaint, nobody at the college reads it, and the page says whom to go to outside. It says the same where nobody else at the college could open it yet.

"My cases" on the same page shows each step with its date, the days to know, what the committee found, what the college decided and, while it is open, a box to appeal. It shows no witness, and what others wrote only where it is for you: what an order about you means, the result of your own appeal and, where you are complained of for ragging, what the committee says you are said to have done. If a complaint is about you, its case appears there once your copy has been sent, and a notice tells you to look; write "Your answer" there, once. If the page asks you to "Say whom it is about", the committee does not see your complaint until you have answered.

In the Shalaghar app on your phone the same page is under "More", "Raise a complaint", with a photograph or a file. What you write is not kept on the phone, and without a signal it is not sent.

## How do I use Vidura, and manage my own account?

Vidura is Shalaghar's assistant. Its one way in is the round button at the bottom right of every page, labelled "Ask Vidura" for screen readers; on a phone-width screen it sits above the bottom bar, and above the page's own round quick-action button where one is shown. The button is there only while Shalaghar's operator has Vidura switched on for the platform and for your college; the office does not switch it. There is no menu entry for Vidura, and opening `/assistant` takes you back to the page you came from with its drawer open.

Pressing the button opens Vidura's drawer. On a computer it docks at the right of the window and the page stays usable beside it, so you can follow the steps while you read them, and it stays open as you move between pages. On a phone it opens as a sheet from the bottom of the screen, and following a link from inside it closes it. Escape closes it, and so does "Close Vidura" (the cross).

For you it answers how to use Shalaghar, which page to open and the steps to take there, and your own records; topic questions from the books are for pupils, teachers, faculty and heads of department. It is not a general chatbot: anything else gets one sentence saying what it is for. Vidura knows the page it opened beside: "How do I use this page?" or "how do I do this here?" is answered from that page's own help and your own figures shown there. Under "My records", or when Vidura picks it, it answers counts from the exam cell's own pages (forms waiting, open backlogs, revaluations pending, credits to push), from the platform's own figures and never a list of students, and under "Sources" it links the post or the message thread it read.

1. Type in "Your question" and press "Ask". Do not type names, phone numbers or anyone's details. An empty conversation shows "What Vidura is for" and, under "Try asking", three questions for your role and the page you are on (on a page other than your home the first is "How do I use this page?"); pressing one asks it.
2. To send one question a particular way, choose under "Mode for your next question": "Vidura picks" (the default), "Using Shalaghar" (how the platform works, which page and which steps) or "My records" (your own figures, counts and links, read from the pages you already see). The pick sends only your next question that way, then Vidura picks again, and no pick gets past a refusal. Each answer wears a small label naming the mode it was answered in.
3. Answer "Was this helpful?" with "Yes" or "No".
4. "New conversation" starts afresh. "Your conversations" lists the conversations of the last thirty days inside the drawer: press one to re-read it and ask more in it, "Delete this conversation" removes one sooner, and "Back to the conversation" returns.

Answers are set out with headings, numbered steps, bold for what matters, and a small table when your own figures have several rows. A definition is short (about sixty words) and a how-to gives numbered steps (up to about 250 words). If an answer stops at its length limit it says "The answer stopped at its length limit." and "Go on" continues it; "Go on" counts as one of your questions for the day, and an answer can be continued at most twice. Each person has twenty questions a day, a conversation remembers what was said in it only, and each conversation is deleted thirty days after it was last used.

When Vidura cannot answer (its one sentence saying what it is for, a refusal, or an answer saying it is not sure), the answer shows "Vidura could not answer this; a person at your school can." and one button: "Ask the registrar's office", which opens a message conversation with them. Nothing of your question is copied into the message; you write your own.

Your own leave is at `/account/leave` ("Leave": "Apply for leave" with "First day away", "Last day away", "Kind of leave" and "Why"; the office or the principal decides), your check-in at `/account/attendance` ("I'm in"), your appointment letters at `/account/letters` ("My letters", each with a "PDF"), and `/account` holds your sign-in, language, appearance and devices. `/remarks` ("Messages", "New message") and `/bulletin` ("Social Media", "New post") are the college's messages and feed.
