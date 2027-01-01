Roles: PRINCIPAL

# The head's guide

This guide is for the head of a school, and for a college principal under the headings that say at a college. You sign in with the Principal role and start at `/principal`, the "Dashboard"; at a college the dashboard sends you on to "The college" at `/principal/college`. A head reads and decides. There is no register, no gradebook and no class set-up on these pages: the teachers mark and the office sets up, and the head's pages read what they wrote and decide what the rules leave to the head. The menu's first five entries are "Dashboard", "Classes", "Leave", "Teacher reviews" and "Exams"; the rest sit under "More" in "Day to day" (messages), "School life" (the feed, the student council, vacancies, enquiries, sessions, past years) and "Running things" (every office page the head reads, and the ones the head decides on). A page behind a module is in the menu only while the school has that module on. The command palette's quick actions are "Review leave requests" and "Class insights". At a college the pages say "college" and "student" where this guide, quoting a school's pages, says "school" and "pupil".

## What do I see on the dashboard?

The "Dashboard" at `/principal` reads the school over a window you choose with "How far back".

1. The year strip says which term runs ("{name} runs to {date}.") and offers "Finish {name}" when a term or the year has run its course; "Set up the year" when there is none.
2. "Attendance not marked today" names the classes with no register yet; "Attendance" and "Pupils" give the window's figures, with "Past attendance" for a class's month at `/attendance/history`.
3. "{count} leave requests waiting" opens the leave queue; approving arranges cover for the attendance they mark.
4. "PEN corrections" lists the office's proposals with "{count} waiting", each with "Approve" or "Reject" ("Why not").
5. "Syllabus coverage" shows "Overall", "{percent}% of the year gone" and "{count} classes behind"; "Classes worth a look" lists classes with "Attendance below {percent}% over this window".
6. "Teacher reviews" shows the ratings so far, with "Manage rounds".

Nothing on the dashboard is stored; it is worked out from the registers, marks and syllabus progress every time you open it.

## How do I approve or decline leave?

"Staff leave" at `/principal/leave` ("Review leave requests" quick action) lists "Waiting for you ({count})" and "Already decided". The office may decide leave too, so a school whose head is away is not stuck.

1. Open a request. It shows the days, the balance ("{used} of {entitlement} used this year · {remaining} left", or "No entitlement on file · {used} days approved this year") and "This request would go {over} days over" when it would.
2. Under "Who covers their classes" read the classes they are due in ("Applies to {count} classes they are due in.") and "They suggested {name}."; choose "Cover, subject by subject", each colleague marked "free for every lesson" or with "{count} clashes", or leave "Nobody — arrange it later".
3. Press "Approve and arrange cover", or "Approve" when "They mark no attendance and have no timetabled lessons, so no cover is needed."
4. Or press "Decline", write "Why (they will see this)" and press "Confirm decline".

The person is told. Approved leave shows on the calendar's "Staff away", on the staff register as "On leave", on the substitutions board and on the class's staffing page as cover "from approved leave". The decision is written to your decision log.

## How do I read a class?

"Classes" at `/principal/classes` ("Class insights" quick action) reads every class over the window: "Class by class" with "Attendance" and "Progress", sorted "By name", "Lowest attendance first" or "Lowest progress first", filtered by "Grade".

1. Each row shows "{count} pupils", "{count} attendance sessions marked", "{count} with no marks yet" and the report cards' state ("{title}: {published} published, {drafts} draft").
2. Open a class at `/principal/classes/{classId}`. "Worth a look" lists pupils with "Attendance below {percent}%" or "No marks recorded yet" (usually work not yet marked rather than anything about them); "Everybody" lists the roll "In alphabetical order" with each pupil's attendance, progress and report card ("draft" or "No report card").
3. "Past attendance" opens the class's month.

When you are named the class's teacher the page offers "Write report cards": "You are this class’s teacher, so these are yours to write". Otherwise the cards are the class teacher's; the head reads them.

## How do I read the staff roster and write an appraisal?

"Staff" at `/principal/staff` lists everyone on the staff with the record the office keeps ("Staff number", "Designation", "Qualification", "Joined the school on", "Class teacher of {classes}") and "Leave this year" ("{used} of {entitlement} days used · {remaining} left", "{pending} more being asked for"). "Search by name, staff number or designation", filter by "Role" and "Subject".

1. The office keeps these records; "Nothing on file yet — the office fills this in." means so. The page only reads them.
2. Press "Observations and appraisal" on a person (`/principal/staff/{membershipId}/appraisal`).
3. Press "Add an entry": "Kind", "Date", "Rating" (1 to 5, or "No rating"), "What you saw or agreed", and tick "Visible to them" when they should read it; "Save". Until it is ticked, only you and the office can read the entry.
4. On an entry: "Edit", "Hide from them", "Show them", "Remove" ("Yes, remove it").

Entries are filed under the current academic year and listed newest first. The office reads the head's notes and cannot write them.

## How do I run a college's yearly appraisal?

Only at a college. Open `/principal/appraisals` ("Yearly appraisal") and choose the academic year.

1. Choose the form, the first day and the last day, and press "Open it and tell them". The UGC's form gives grades and AICTE's gives 100 marks; all teachers of a year are on one of them, and librarians have a form of their own. Full-time staff alone get a sheet.
2. The page counts whose turn it is and lists everybody. A sheet goes from the person to the head of department and then to you. Past the last day, or where a department has no head, open it and press "Take it on".
3. Open a sheet that is with you, say how much you accept, give the marks for the confidential report on AICTE's form, add your remarks and press "Finish". Or send it back with a reason. The person then reads your part and the head's.
4. "Close the appraisal" ends all writing in it, and you can open it again. One opened by mistake can be removed while nobody has written in it.

A line with nothing on record is left out and never counted as 0, so a total may be out of less than 100. The notes under "Observations and appraisal" stay as they are.

## How do I read the timetable and cover the gaps?

"Class timetables" at `/principal/timetable` shows any class, any week, with cover and closures already worked in.

1. "Choose a class" and move by "Week" ("← Previous", "This week", "Next →").
2. The page says "{count} lessons have a teacher on leave and no cover this week." with "Arrange cover", or "Every lesson has a teacher assigned."; "{count} lessons have no teacher assigned at all." means the office has a lesson to staff.
3. "Substitutions" at `/admin/substitutions` is the day's board: on an "Uncovered" lesson press "Choose who covers" (the list marks who is "Free", "Busy that period" and "Teaches {subject}"), add a "Note for the substitute" and press "Assign"; "Clear" uncovers it. "Print the board" prints the day.
4. "Staff attendance" at `/admin/staff-attendance` is the staff register: the head may mark it ("Mark everyone present", "Save the register") and read "The month, person by person"; the check-in time is the office's to set.

A lesson of a teacher marked absent or on leave appears on the board by itself. The substitute is told and the board shows "Taken", "Declined" or "Not answered yet".

## How do I follow exams and report cards?

"Exams" at `/exams` has the tabs "Marks", "Upcoming", "Date sheet" and "Report cards": marks as they come in, the exams ahead, the published date sheets and the cards issued ("{count} cards issued"). Filter by "Exam kind".

1. The office schedules the series and publishes the date sheets at `/admin/exams`; the head reads them here.
2. "Report card rules" at `/admin/report-cards` show the grading scale, the co-scholastic areas, the exam-kind weights, each term's share and the printed layout; "The school office sets this up. You can read it here, not change it." "Preview a card" draws a sample.
3. A set of report cards whose layout asks for "The principal" on a signature line waits for you on "Signatures" (below) once the class teacher publishes it.

"Report cards are built class by class by the class teacher."; the head builds a set only for a class the head is named teacher of.

## How do I sign papers?

"Signatures and seal" at `/admin/signatures` holds "Your signature" and "Papers waiting for your signature". The seal is the office's: "Only a school admin sets the seal."

1. Under "Your signature" sign inside the box with a mouse, a finger or a pen, or "Upload a picture" (a PNG or JPEG), then save. "Clear" and "Remove" undo it.
2. Under "Papers waiting for your signature" each paper says "Issued by {name} on {date}" (a set says "{count} report cards"). Press "Open the paper" and read it.
3. Press "Sign" or "Decline". One signature signs every card of a set.

Your signature is drawn at once on a paper you issue yourself, and on a paper somebody else issues only after you sign it here. A paper already signed keeps its own copy even if you remove your signature later. A template that names "The principal" on a line and finds no signature on file prints the line empty until you add one. Under a line you have signed, the paper also prints "Signed by {name}, {office}" with your name and "Principal", whatever words the office typed under the line.

## How do I issue or revoke a certificate?

"Certificates" at `/admin/certificates` lists the templates the office designed; the head reads them ("The school office sets this up. You can read it here, not change it.") and may issue from them.

1. Open "Issue a certificate" at `/admin/certificates/issue`. Under "Requests from families" press "Issue this" on a request, or "Decline" with "Why not"; the family is told.
2. Or choose the "Pupil" ("Find a pupil by name or code") and the "Template", add "Purpose", "Remark" and, for a transfer certificate before the last day, "Date of leaving", then "Issue". At a college a transfer, leaving or migration certificate also asks "Was this student punished for ragging?" and whether they showed persistent violent or aggressive behaviour during the course, and a provisional or course completion certificate asks you to confirm the earlier terms where the college has no results here for them. The page warns which fields the record has nothing for, and that a blank prints as a dash.
3. "Issued certificates" at `/admin/certificates/issued` lists every paper with "Open" and "Revoke" ("Why it is revoked"). A revoked paper stays on the list and the public check says so.

The paper is numbered, frozen, and the family told. The decision is written to your decision log.

## How do I approve a PEN correction or a family's record change?

"Pupil records" at `/admin/records` is the head's to read and correct as the office does; two decisions there are the head's own.

1. A PEN correction the office proposed ("From {from} to {to}", "Proposed by {name}", "Reason: {reason}") needs the principal and a guardian to both approve before it changes: press "Approve" or "Reject" with "Why not", on the dashboard's "PEN corrections" or on the pupil's record. With no guardian linked the row says "No guardian linked; the principal’s word settles it".
2. Under "Changes families have asked for" read "{field}: {from} → {to}" and press "Approve and update" or "Decline" with "A sentence for the family (optional)".
3. "Ask the families" or "Ask this family" asks for what is blank; "Edit the record" corrects a pupil's record yourself; "Find a pupil by PEN" looks a number up.

A family cannot change a record itself. "Filings" at `/admin/filings` shows what the portals know the school as and "Ready to file" ("Pupils with every UDISE+ field: {ready} of {total}"); the sheets themselves do not download for the head: "Only an admin can download the sheets, because each names children."

## How do I decide an admission?

"Admissions" at `/admin/admissions` shows each cycle's "Grades and seats" with "Applied", "Offered", "Accepted", "Admitted", "Waitlisted" and "Seats left", and the "Applications". The office opens a cycle; the head may edit it, open or close it, publish sittings and decide applications.

1. Open an application. Press "Mark the documents checked", "Record the result" ("Score", "Note"), then "Offer the seat" with "Answer by", the "Fee structure for admitted pupils" and a "Note to the family".
2. Or "Waitlist", "Decline the application" or "Back to the pool", each with a "Note".
3. Once the family accepts, "Admit to the roll" with "Class" and "Admission register number".
4. On the cycle, "Publish sittings" for the entrance test ("First sitting starts", "Minutes each", "How many in a row", "Children per sitting", "Where") and "Cancel" a sitting; "Open", "Close" and "Edit" the cycle.

Admitting creates the pupil's account, links the applicant as guardian, starts the pupil record and puts the pupil on the fee structure. Offers and admissions are written to your decision log.

## What do I read on fees, texts and the calendar?

These office pages are in the head's menu to read.

1. "Fees" at `/admin/fees`: "Asked for", "Collected", "Outstanding", "Overdue", "Pupils on a plan", "Pupils without a plan", "By grade", "How old the outstanding is", "This month, by method" and "Recent payments"; "Dues" lists every pupil with what is due, paid and overdue; "Structures" and "Fee heads" show what each grade pays. The office takes payments, grants concessions and confirms UPI claims.
2. "Texts & WhatsApp" at `/admin/messaging`: "Sent this month", "Delivered", "Failed", "Not sent", "SMS segments used", "Guardians with a number", the "Notices sent" and each notice's report person by person. The office switches the channels and sends.
3. "School calendar" at `/admin/calendar`: the "Academic year", the "Terms", the closures, "Staff away" and "Birthdays". The head may add a year ("Add this year") and terms ("Add"), and close or reopen the year ("End {name}", "Reopen"); the office adds and edits the closures.
4. "Circulars" at `/admin/circulars`: each notice's "Told", "Opened" and "Acknowledged", class by class, and "Chase the rest" once a day for the families still waiting.
5. "Syllabus" at `/admin/syllabus`: the office's chapter lists, read-only, and "Syllabus coverage" at `/admin/syllabus/coverage` with each class's "Where we are".

"Trends" at `/principal/trends` (below) reads the fees collected per term beside attendance and marks.

## How do I start a teacher review round?

"Teacher reviews" at `/admin/reviews` is the head's as much as the office's: "Ratings" and "Review rounds".

1. Under "Open a new round" choose "Teachers to include" ("Everyone" or named ones), "Who is asked" ("Students", "Parents" or "Students and parents") and "Open until", then "Start a review round".
2. The round shows "{count} answers"; "Close now" ends it early.

Answers are only ever aggregated; nobody can see who said what. The dashboard's "Teacher reviews" card shows the ratings and "Unchanged since the previous round ({latest})" when they are.

Review rounds are a school's. At a college the menu has "Surveys" at `/iqac/surveys` in their place, where the quality cell asks students for feedback on their courses. You can correct a survey there, give it more days or remove one that nobody has answered, as the quality cell can.

## How do I record an incident or write a health card?

The "Incident log" at `/admin/incidents` is the whole school's ("Open", "Closed", "All"), with "When", "Pupil", "Class", "What kind", "How serious", "Family" and "Follow-up".

1. From a pupil's profile press "Record an incident" (`/incidents/new`): "What kind", "How serious", "When", "Where", "In one line", "What happened", "What was done" and "Tell the family now", then "Record it". Switch the family notice off only for something the head will raise in person.
2. On an incident "Add a note" for follow-up and, once done, "Close the incident"; nothing more can be added after.
3. On the same profile the "Health card" has "Edit the card" ("Blood group", "Allergies", "Conditions", "Medicines", "Diet", "Teachers should know", "Family doctor", "Who to call"), "Save the card", "Record a check-up" ("Date", "Height (cm)", "Weight (kg)", "Sight", "Notes") and "Print the card".

The office and the head write the card and close incidents; a teacher of the class reads the card and records incidents for their own pupils.

## What do I do when Vidura tells me a pupil may need someone?

When a pupil asks Vidura something that reads as self-harm, the pupil is given a helpline sentence and a caring adult at the school is told: the school's counsellor (a member of staff whose designation on the staff record names a counsellor; one for admissions, business or legal matters does not count), else the head, else the office.

1. The notice arrives among your notifications, marked urgent: "A pupil may need someone to talk to" — "{name} ({className}) asked Vidura something that suggests they may be struggling. Their words are not shared; please check in with them today."
2. Check in with the pupil that day. Nobody is told twice for the same pupil in a school day, and the pupil's words are never shown to anyone.
3. The office sets the "Helpline sentence" on the "Vidura" card of `/admin`; left blank, the national helpline is named.

## How do I ask Vidura, and what will it answer?

Vidura is Shalaghar's assistant. Its one way in is the round button at the bottom right of every page, labelled "Ask Vidura" for screen readers; on a phone-width screen it sits above the bottom bar, and above the page's own round quick-action button where one is shown. The button is there only while Shalaghar's operator has Vidura switched on for the platform and for your school or college; the office does not switch it. There is no menu entry for Vidura, and opening `/assistant` takes you back to the page you came from with its drawer open.

Pressing the button opens Vidura's drawer. On a computer it docks at the right of the window and the page stays usable beside it, so you can follow the steps while you read them, and it stays open as you move between pages. On a phone it opens as a sheet from the bottom of the screen, and following a link from inside it closes it. Escape closes it, and so does "Close Vidura" (the cross).

For the head it answers questions about using the platform, naming the page and the steps; topic questions from the books are for pupils, teachers, faculty and heads of department. It is not a general chatbot: anything else gets one sentence saying what it is for. Vidura knows the page it opened beside: "How do I use this page?" or "how do I do this here?" is answered from that page's own help and your own figures shown there. Under "My records", or when Vidura picks it, it answers counts from the pages you already see (leave requests waiting, classes behind on the syllabus, fees overdue, open incidents), from the platform's own figures, with class names and never a list of children, and under "Sources" it links the circular or the message thread it read.

1. Type in "Your question" and press "Ask". Do not type names, phone numbers or anyone's details. An empty conversation shows "What Vidura is for" and, under "Try asking", three questions for your role and the page you are on (on a page other than your home the first is "How do I use this page?"); pressing one asks it.
2. To send one question a particular way, choose under "Mode for your next question": "Vidura picks" (the default), "Using Shalaghar" (how the platform works, which page and which steps) or "My records" (your own figures, counts and links, read from the pages you already see). The pick sends only your next question that way, then Vidura picks again, and no pick gets past a refusal. Each answer wears a small label naming the mode it was answered in.
3. Answer "Was this helpful?" with "Yes" or "No".
4. "New conversation" starts afresh. "Your conversations" lists the conversations of the last thirty days inside the drawer: press one to re-read it and ask more in it, "Delete this conversation" removes one sooner, and "Back to the conversation" returns.

Answers are set out with headings, numbered steps, bold for what matters, and a small table when your own figures have several rows. A definition is short (about sixty words) and a how-to gives numbered steps (up to about 250 words). If an answer stops at its length limit it says "The answer stopped at its length limit." and "Go on" continues it; "Go on" counts as one of your questions for the day, and an answer can be continued at most twice. Each person has twenty questions a day, a conversation remembers what was said in it only, and each conversation is deleted thirty days after it was last used.

When Vidura cannot answer (its one sentence saying what it is for, a refusal, or an answer saying it is not sure), the answer shows "Vidura could not answer this; a person at your school can." and one button: "Ask the school office" (at a college, "Ask the registrar's office"), which opens a message conversation with them. Nothing of your question is copied into the message; you write your own.

## How do I read my decisions and the school's trends?

"Decisions" at `/principal/decisions` is your own log: "What you have decided, newest first: leave, PEN changes, record changes, certificates, joins and admissions. Each line is written as the decision is made and cannot be edited." Filter by "Kind" and "Month". The office reads this log and cannot change it.

"Trends" at `/principal/trends` reads each term as numbers, worked out afresh every time you open the page.

1. Choose "How far back" ("Last {count} years").
2. "Term by term" gives "Attendance", "Exam average", "Over the pass line", "Fees collected" and "Incidents"; "By subject" the mean of every marked paper per term; "By teacher" credits papers to whoever the timetable has teaching that class and subject, else the class's lead teacher; "The same grade, two years" sets this year's grade against last year's.

Nothing here ranks anyone. "Past years" at `/archive` opens a closed year as the head saw it; the current year lives on the ordinary pages.

## Who is waiting to join, and who reads what?

"Waiting to join" at `/joins` shows "Pupils asking to join" by the school's or a class's code and "Guardians asking to be linked" ("{claimant} asks to be linked to {child}"); the entry is in the menu only while somebody waits. The head reads both lists and may make a claimant a child's guardian or decline with "A sentence for them (optional)"; a pupil's join is let in by the office or a teacher of the class the code named. Nobody here can see anything of the school until they are let in.

"Messages" at `/remarks` holds every conversation between staff, pupils and families; "New message" writes to anyone at the school. "Social Media" at `/bulletin` is the feed, where "Share something" posts to everyone you choose; "Student council" at `/bulletin/council` shows the council's members and notices, and at a college every year's council, how it was chosen, and the students on the other committees. "Vacancies" at `/admin/vacancies` lists the school's postings and the enquiries each drew; "Enquiries" at `/enquiries` the conversations about admission and vacancies, which the head may answer and close. A competition the school runs is an event on the "School calendar"; `/competitions` lists them, and a competition's page shows "This school's board" where the office switched it on. "Sessions" at `/admin/sessions` lists every session the pupils asked for or booked, with the switch "Let our teachers offer free one-to-one guidance to our pupils". "Account" at `/account` holds your own settings; "My payslips" (`/account/payslips`), "My letters" (`/account/letters`) and "Things issued to me" (`/account/items`) are your own, where the school has those modules on.

## What do I read in the modules?

Each of these is in the menu only when the school has that module on.

1. "Attendance devices" at `/admin/attendance-devices`: the readers, their badges and "Last punches" with "What became of it". The office registers devices.
2. "Transport" at `/admin/transport`: "Trips today" with "{boarded} of {riders} on board", "Buses on the road" on the map, "Missed starts", the routes, buses, drivers and seats. "Open trip" shows a trip's stops and roster.
3. "HR and payroll" at `/admin/payroll`: "You read the summary and the runs' totals. A run's payslips appear here once the office shares them." The office may "Share the payslips with the head" on a run.
4. "Inventory and assets" at `/admin/inventory`: "You can read the stores and the register here; the school office makes the entries."
5. "Library" at `/library`: the desk's counts ("Overdue", "Ready to collect", "Waiting in the queue", "Fines due"), the catalogue and the reports.
6. "Hostel" at `/admin/hostel`: "Boarders", "Out on leave", "Absent at roll call", "Visitors today" and the houses' beds; "Open the hostel pages" for the warden's pages. A proposal to end a boarder's place at `/hostel/expulsions` is decided by the principal alone: "Approve" or "Refuse" with "Note (optional)"; an approval ends the place on the day and tells the student and the family.

The head does not lend books, mark roll calls or record stock; those are the librarian's, the warden's and the office's.

## What do I see at a college?

At a college the head's home is "The college" at `/principal/college`: "Waiting for your word", "The college at a glance · {date}", "Today's lectures by department", "The ten cheapest metrics to move", "Results and outcomes", "Faculty", "Governance", "Placements and alumni", "Money" and "The accreditation file".

1. "Waiting for your word" lists what the regulations leave to the principal, each with "Decide" to its own page; "Nothing waits for you today." otherwise.
2. "The college at a glance · {date}" shows "Faculty present" ("{n} of {total}", with those on leave, absent and not marked), "Fees received, {year}" (with any refundable deposits and any money collected for the university inside it said beneath), "Scholarships disbursed, {year}" (this year's claims alone), "Hostel occupancy", "Open grievances" ("{overdue} past their time limit"; ragging or harassment is no longer past it once its inquiry has ended, though the complaint is still open), "Open incidents", the "NAAC predictor" ("{distance} short of {grade}") and the "NIRF estimate" with its three years (a dash and the reason where the college's NIRF category is not "College"). "The platform's estimate from the college's own rows. It does not score for NAAC."
3. "Today's lectures by department" gives each "Department" its lectures, "Marked" and "Present". "Results and outcomes" shows the exam cell's published results for the term of the latest main examination ("Passed", "Open backlogs", "Toppers") with "Analytics"; a paper of a minor or honours is not among the open backlogs, and a supplementary examination of that term is counted on a line of its own. "Faculty" gives for each department the teachers needed and how many are short (a course under AICTE by its approved seats, any other by its students), how many teachers are over or under the hours asked of them, and the research items. "Governance" lists the committees and when each last met, with "Decision log" and "Committees and minutes". "Money" gives three years of "Fees demanded", "Fees paid by families", "Scholarships paid to the college" (the two add up to what came in, less the refundable deposits and the money collected for the university), "Salaries", "Purchases", "Deposits received" and "Deposits given back", with "Accounts". "The accreditation file" offers "Sign off".

Every figure is one of the other pages' own numbers, computed on read; no payment is made in the app.

## How do I decide academic and money matters at a college?

Each decision is made on its own page and written to the decision log at `/principal/decisions`; "Waiting for your word" on "The college" links each one.

1. A late registration: "Academics" at `/admin/academics/registration`, under "Late registrations", "Approve" or "Refuse" the office's ask ("Term", "Open until", "Reason").
2. A condonation the head of department forwarded: `/admin/academics/condonations`, each with "Attendance {percent} · the department's floor {floor}%"; "Approve" or "Refuse". Below the department's floor the decision is always the principal's. For a law degree the ask also shows the Bar Council's rule, 65% in the subject and 70% over all subjects together, the student's figure over all subjects, and whether the rule is met. Where it is not met there is no "Approve": nobody at the college, you included, may excuse that shortage, and the ask can only be refused. "The list for the Bar Council" on the same page prints the law students excused in a term, with the ground and who excused them.
3. A concession above the office's limit: "Concessions" at `/accounts/concessions` under "Waiting for the principal", with the student, what it is "Worth", the "Reason" and who it was "Sanctioned by"; "Approve" or "Refuse". It is not applied until approved.
   A fee above the amount the authority approved: "Fees above the approved amount" on "Fee structures" at `/accounts/structures`, with the tuition and development charged and the amount the order allows. Write why and press "Save the reason and publish", or ask the office to lower it; until then no student is asked for it. One published before the amount was typed stays published and still needs your reason. The Shalaghar app takes the reason too.
   The yearly fee proposal: the accounts office prepares it at `/accounts/fee-proposal`, and you read there what is asked, whether it was sent in time and the orders. You are told when the final order is recorded, with the last day to ask the authority for a review where the page works out the days.
4. A refund other than the rule gives on a cancelled seat: "Refunds other than the rule gives" at `/admin/college-admissions/refunds` (each row "{amount} asked; {slab} by {rule} · {name} · {date}"), "Approve" or "Refuse" with "Note (optional)". An approval becomes the refund the college pays from its own account.
5. A seat beyond the limits: on an application at `/admin/college-admissions/{applicationId}`, under "A seat beyond the limits", give the "Reason for the supernumerary seat" and press "Approve as supernumerary"; the register carries the reason.
The office prepares each ask and reads your answer on the same page.

## How do I decide a hostel expulsion, grace marks or a grievance at a college?

The first two are the principal's alone; the warden, the exam cell and the office bring them.

1. A hostel expulsion: `/hostel/expulsions`, "Approve" or "Refuse" the warden's or the office's proposal with its reason, the incident it rests on and the day it takes effect.
2. Grace marks: "Exam cell" at `/exam-cell` under "Grace proposals waiting" ("{marks} grace marks for {student} in {course}"), "Approve" or "Refuse". "The exam cell proposes; you decide. Approved grace becomes the mark's next version." On the same page "Corrections of internal marks" waits for you only where the college has no controller of examinations but whoever asked: press "Agree", or type a note and press "Refuse". "Waiting for your word" names it while one waits.

3. A student grievance at `/iqac/grievances` is decided by the grievance committee within fifteen working days, once you have confirmed its members from the staff at `/admin/committees`; the office gives each a last day first. On those you and the office can reply and send the college's comments, and not decide; you are both told three days before the day for the comments, and once more when it is past. When you confirm a member, each student whose complaint waits is told who it is, and can still say that the complaint is about this person. A next or a longer term of somebody who sat already when the complaint came tells nobody. While fewer than three members, a student member not counted, can sit on a complaint, it is yours and the office's to "Acknowledge", "Resolve" or "Send to the Ombudsperson". A complaint about you is not shown to you. You can also ask the student a question, and take back a wrong reply with a reason. You are told when a student appeals to the Ombudsperson; you or the office then enter the hearing, the order and that it is carried out, and keep the Ombudsperson's name at the top of the page. Ragging and harassment are not decided there: the page shows only that a case exists, its reference, the next day the college must keep and its state.

"A case needs you" is a morning notice, in the app and on the phone but never by text message, on the days a ragging or harassment case you may open asks for something: the police report on ragging when its 24 hours end and the next morning if it is missing, the inquiry into ragging on its fifth and seventh day, your college's action and the last day for an appeal. It does not say which kind of case it is or who is in it; open it to see. "A committee member's term is ending" comes once, within thirty days of the last day of a member of any committee on "Committees and minutes" but the student council.

"Cases" at `/cases` lists the ragging complaints from the first minute and the harassment complaints from the internal committee's report onward, or at once where whoever complained is under 18, each by a reference and with no name. Before that report you see of a harassment case only a request for interim relief, "Interim relief is asked for", which you decide. A case that names you is not shown to you at all. Each case opens with "Your opening is recorded", and you and the presiding officer read "Who has looked in".

1. "Enter a step" takes what is yours to enter: the report to the police, the district and the university told, the squad's report, a student suspended for the inquiry, and in a harassment case the show-cause notice and its answer. A wrong step is struck out with the reason.
2. "Waits for you" in the list means that somebody proposed an action. Open the case and under "Decide on this" choose "Approve" or "Refuse, with the reasons" and "In whose name"; what the governing body or the disciplinary authority decided needs its paper. A punishment for harassment waits for the committee's report, the show-cause notice and its answer or ten days. In a ragging case tick who of the committee was there.
3. "Enter an appeal", "Enter the result of an appeal" and "Keep the case beyond five years" stand on the same page.
4. Where a committee has nobody who is confirmed, or a term has ended, the page says so under "The committees need something first" and leads to "Committees and minutes"; members named by the office wait there for you: "Confirm them".
5. "Papers to print" on a case lists what you can print now, in English, Hindi and Marathi: the show-cause notice, an order and, where ragging was not upheld, the reply to whoever complained. The copy of the complaint and the call to a hearing are the committee's to print. Each print is recorded with your name. The witnesses' names are left out; a name spelt another way, or half a name in small letters, is not found, so read a paper before you hand it over.
6. "Figures of the year" on "Cases" (`/cases/report`) shows both committees' numbers for a year (received, decided, pending for more than 90 days, awareness programmes, the actions ordered), and "Print the sheet" gives them on paper for the yearly report. A case that names you is in none of them, and the page always says so. "Reports sent" on the same page counts a week, a month or a year of ragging, or the Internal Committee's year: choose the report and its "First day", press "Count", print the sheet and send it yourself. The counts of ragging also say how many students were asked for the year's undertaking and how many students and parents had given it by the last day counted. Then "Record that it was sent" keeps the day, whom it went to, a copy or the acknowledgement, and the counts as they were sent. In June, while last year's report of the Internal Committee is not recorded, you and the committee are told once, and once more in the last week; AICTE asks its colleges to upload it by the 30th.

While no confirmed member of a committee is free to take a complaint up, you read it whole. The office reads it beside you only until you have confirmed that committee's first member; once a committee has had members and they have all left, you alone read its cases, and what needs two people waits until you have confirmed a new member. Faculty leave is decided on "Staff leave" at `/principal/leave` as at a school. Each request says how many lectures fall on the leave days and lists them; the head of department arranges the cover, and the colleague you choose under "Who covers their classes" is shown to them on "Substitutions" as the suggestion.

In the Shalaghar app on your phone, "More", "Cases" opens the same cases with a connection. There you read a case, enter a step or a hearing with a photograph from the camera, take off a person entered by mistake, let a member in, step aside and, where it is yours, decide. Nothing of a case stays on the phone, a step without a signal is refused, and the phone blocks a picture of the screen where it can. A photograph opens in the app and any other paper on the web; the finding, a proposal, an appeal, adding a person, striking out a step and printing are on the web too.

## How do I decide a matter of discipline at a college?

"Discipline" at `/cases/discipline` lists the matters about students. The office opens a matter, enters its steps and its finding, and proposes an order; you decide the order. "Waits for a decision" marks a matter with an order to decide. Every opening is recorded, and you read under "Who has opened it" who has looked. A matter in which you are named is not open to you.

1. Press "Open {reference}" and read what the student is said to have done, the "Steps" with the student's reply, and the "Finding".
2. Under "Order" choose the "Decision" ("Order it" or "Do not order it") and "In the name of". For the governing body or the disciplinary authority attach their "Paper". Give your reasons, which are needed when you do not order it, and press "Save the decision". The student is told and reads your reasons, and the decision cannot be changed here. "Papers to print" gives the notice and the order on paper in three languages; each print is recorded with your name.

The student may appeal; the office enters the result. An order changes no attendance, result or seat. Five years after a matter closes, its words, names and papers are deleted and only figures stay; if a court, the police or a council has asked for it to be kept, mark that under "Keep this matter", and nothing is deleted until you press "Mark as ended".

"Code of conduct" at `/cases/conduct` shows you the college's rules, their versions, and who has signed, class by class. The office writes them.

## How do I decide a case of unfair means in an examination?

You are told "Unfair-means case {number} waits for a decision" when the exam cell records one; the notice opens it, and so does the list on "Exam flying squad" (`/duties/exam-squad`). You read the report, what was taken, the notice, the student's reply and the hearing, each with its day. Under "Decide the case" choose the decision, write your words and press "Record"; the student is told and reads them. Whoever reported the case cannot decide it, so where the college has one exam controller who reported it, the decision is yours. If you reported it yourself and the college has no exam controller, the page says so and the office is told that somebody has to be named. An appeal is decided in the same place. A decision is not struck out; a new one can be put in its place, and the earlier one stays on the record.

## How do I sign off the accreditation file at a college?

"Accreditation file" at `/principal/accreditation` holds "The IQAC's predictor to read and its documents to sign off or return with a note." Only when the college has the IQAC module on. The desk link "Accreditation history" at `/iqac/history` shows each accreditation the college has had, with its points and dates, and what NAAC's notice says of a grade that has ended.

1. Read the "Predicted CGPA" and "Band" ("{distance} below {grade}, which starts at {min}."), the "Grievances" count and "Actionable insights": "How to move to the next band: the cheapest steps first, each with the page where it is made and who makes it." "NAAC predictor" opens the IQAC's full predictor. A college that teaches law, teacher education or health sciences alone is graded by NAAC on a manual of its own: its pages say so and show no score or band.
2. Under "Waiting for your sign-off" press "Download" to read a document the IQAC sent.
3. Write "Your note (it goes into the AQAR; a return needs one)" and press "Sign off", or "Return with a note".

The IQAC generates each filing from the live records at `/iqac/documents`, sends the NAAC ones to you with "Send to the principal" (one that would read differently if it were made on that day is not sent), and marks them filed on the portal after your sign-off. "Compare the figures" on the same page sets the students, the teachers and the students placed of a year side by side across the returns, with whom each counts and why they differ; at its end you can take the list of teachers and the count of other staff that the national survey and the ranking ask for. An NBA report that waits for you names the department or the course it is about, as one department can send two. A course's report in the Board's present format gives its marks with the number of open items, both as the paper kept them on the day it was made, and "When it was made, this was still missing". You sign that paper, and not the page the records keep changing; "Open the report" shows it item by item. Sign it, or return it with a note: its answers cannot be changed while it is with you or signed, and they open again when you return it. "Filed with the councils", at the end of your page, shows for each return the day it was filed on the council's portal, the day the council approved it, the portal's acknowledgement, and "Points to answer", which holds what the council asks about it. What the college has written for the yearly report is at `/iqac/documents/yearly`: you read it there, the quality cell or the office fills it, and the page says when the year's report waits for your sign-off. The platform's NAAC and NIRF figures read as provisional until the IQAC coordinator signs the benchmark list.

## Where do I read the college's sanctioned posts?

At a college, open `/admin/posts` ("Sanctioned posts"). "To be filled within a month" comes first: the principal's post and the registrar's while they are vacant, with the last day to fill it. Below stand the posts sanctioned, filled and vacant by rank on the day you choose, the teachers on contract against the 10% limit, and every post with its holder. "Teaching posts by category, men and women" is read by you and the office alone. The office writes the register; you only read it.

## Where do I read the college's approvals?

At a college, open `/admin/approvals` ("Approvals"). "Running out" lists the papers with a last day, the nearest first; "Session" shows which yearly letters are on file and each programme's seats, in red where more were admitted than the letters allow; "All letters" opens each letter and its paper. You read it and may download the spreadsheets; the office and the IQAC coordinator make the entries. In the Shalaghar app on your phone, "More", "Approvals" shows what runs out, this session with its seats, the open points, and a letter with its paper.

At a college with a programme under AICTE, "Working sheet for AICTE" on the same page sets a session's papers, seats, teachers and computers against AICTE's numbers and lists what is short. It is the college's own reckoning and not a form of AICTE. You read it and may download it; the office and the IQAC coordinator make points of what is short. "Rooms and area" at `/admin/academics/rooms` does the same for the rooms: how many of which size are asked, how many there are, and what is short.

The sheet also says which of AICTE's five tests for an approval of three years are met, shows any charge or penalty of the session with its reference, and, at every college, whether it may offer a degree with apprenticeship. "Dates" at `/iqac/dates` lists the councils' windows and the college's own dates with who sees to each; you read it, and a date in your own name stands at `/staff/points`. For the college's autonomy you are reminded nine, six and four months before its last day, with the day by which to ask the UGC for more years, or word that the day is past and to write to the UGC at once.

## Where do I read the development plan and the annual report?

Open `/iqac/plan` ("Plan and audits"), which needs the IQAC module. It shows the development plan with its goals year by year, the quality cell's own targets, and what each audit and review found, with who sees to it and what was done. "Development Committee's report" and "Annual report" are on the same page; you read both and may download them as a PDF, and the office and the IQAC coordinator write. In Maharashtra you are reminded of the committee's report before its year ends on 30 June, and after it until it is marked sent.

## Where are the public papers and the anti-ragging undertakings?

At a college, `/admin/public-papers` ("Public papers") holds the PDFs anybody may open, such as the self-study report; you and the office put them up and take them down, and "Asked for, with nothing up yet" names what is missing. `/admin/undertakings` ("Anti-ragging undertakings") shows for each course how many students have something missing this academic year, and who they are. The office records the undertakings and sends the reminders; you read them.

## Who answers requests about personal data?

At a college, you and the office: `/admin/privacy` ("Data requests and breaches") lists what people ask about their own data with the day to answer by, the data breaches, and how many people have been shown the privacy notice. You answer what somebody of the office asked about themselves, and the office answers what you asked. The steps are in the college office's guide.

## How do I follow what a council asks of the college?

At a college, open `/admin/approvals/points` ("Points to answer") to read what a council, the university or a visiting team asks, who answers each point, by when, and the reply. "Closed" shows those that are done, and one letter's points, opened by its name, download with "Points and replies, as a PDF". The office and the quality coordinator write here; you read. When you yourself are named on a point, answer it at `/staff/points` ("Points I answer"), in the menu under your name. In the app it is under "More", "Points I answer".

## How do I complain of harassment or ragging?

At a college, open `/staff/voice` ("Raise a complaint"), in the menu under your name. A new complaint needs the IQAC module; a case already open stays on the page without it.

1. Choose "What it is about". Under "When did it happen?" give the day if you know it, and write "What happened, and what you would like done". Add a document if you have one.
2. Under "Is it about one of these people?" tick everybody it is about, or "None of these". The list holds the principal, the members of that committee and the office. Whoever you tick cannot open the case and is not told of it. Type anybody else's name, one on each line.
3. Press "Send to the committee".

For harassment, the person you complain about is later given a copy of your words and learns who wrote them. The rules ask for this, so your name cannot be hidden. For ragging it is the other way: the college must protect the identity of whoever reports it. Only those at the college who read the complaint see who you are, and the person you complain about is told what they are said to have done, in the committee's own words and without your name. If you tick everybody who could read the complaint, nobody at the college reads it, and the page says whom to go to outside. It says the same where nobody else at the college could open it yet.

"My cases" on the same page shows each step with its date, the days to know, what the committee found, what the college decided and, while it is open, a box to appeal. It shows no witness, and what others wrote only where it is for you: what an order about you means, the result of your own appeal and, where you are complained of for ragging, what the committee says you are said to have done. If a complaint is about you, its case appears there once your copy has been sent, and a notice tells you to look; write "Your answer" there, once. If the page asks you to "Say whom it is about", the committee does not see your complaint until you have answered.

In the Shalaghar app on your phone the same page is under "More", "Raise a complaint", with a photograph or a file. What you write is not kept on the phone, and without a signal it is not sent.

## Where do I read the college's safety register?

Open "Safety register" at `/admin/safety-register`: fires, thefts, damage, injuries to staff or visitors, drills, trainings, risk assessments and hostel checks, with "Still to do" for what is not finished. You may write, correct and take back an entry as the office may. You are told when the office or the warden writes down such an event, or a hostel check that found faults. The anti-ragging register and "Seniors for freshers" open from "Committees and minutes".

## What else does a college head read?

These pages are in the college head's menu to read; the office or the module's role writes them.

1. "Academics" at `/admin/academics`: the departments and their heads, programmes, schemes and courses, terms, rooms and divisions, students' seats, "Offerings and load", the "Weekly timetable", attendance against each programme's rule and the day's "Lectures to cover on {date}".
2. "Accounts" at `/accounts`: "Collection against demand", "Defaulters", "Scholarship receivable by age", "Income and expense" and "The auditor's schedules"; "Fee structures", "Scholarships", "No-dues", "A student's account" and "Money for the university" (what was collected for the university and what the college has paid on), and "Year's accounts by head" (what the auditor's paper gives for each April to March, as the accounts office typed it), and "Yearly fee proposal" (what is asked of the State's fee authority and what it ordered).
3. "College admissions" at `/admin/college-admissions`: the rounds, "Vacancies after {round}", the applications and the "Admission register".
4. "Exam cell" at `/exam-cell`: the sessions, their forms, seating, marks and results, and "Results analytics".
5. "Placement" at `/placement`: "Final year", "Placed", "Median salary", "Placement index" and the drives.
6. "Committees and minutes" at `/admin/committees` (each committee with its members, seats, last days and what the rules ask and the list does not show; for the Internal Complaints Committee and the anti-ragging committee you press "Confirm this member" beside each colleague the office added; from then on the member opens the committee's cases and minutes, and you read the minutes of the anti-ragging committee and not the internal committee's), "Faculty records" at `/admin/faculty-records` ("{students} students to {fullTime} full-time teachers", each teacher's designation, qualification and API score, whether the master's degree is an M.E. or M.Tech, and "Other duties" where these lower the teaching hours; under "Degrees, past posts and ranks" you can confirm what a teacher has entered once you have seen the paper, or send it back with a reason, on the web and in the app, and enter your own, which the office confirms), "Teachers' approvals" at `/admin/faculty-records/credentials` (each teacher's university approval, AICTE number and council registration, who has no approval that holds today, and whose ends soon; the office writes them, yours too), and "Stream records" at `/admin/stream-records` (lab batches, the practical record, moot courts, teaching practice, NSS and NCC).

In the app you are told, 365, 180 and 60 days before and once after, when a lease, a structural stability certificate, an NBA award or the college's NAAC grade reaches its last day; and from 3 days before the last day, when a condition of the university is not marked as sent yet.

"Staff" at `/principal/staff` and the appraisal pages cover a college's faculty and heads of department as they do a school's teachers.
