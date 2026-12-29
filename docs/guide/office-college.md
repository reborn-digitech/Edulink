Roles: ADMIN

# The office's guide (college)

This guide is for the registrar's office of a college, a junior college or an autonomous college: the people who sign in with the Admin role at a college. You start at `/admin`, the "Overview", which at a college carries the college's stream tiles instead of the school checklist. Everything in the office's school guide still applies (people, the calendar, certificates, fees, filings, the modules); this guide covers what a college has besides: "Academics" (always on at a college), "College admissions", "Accounts", "Library, hostel and bus", "Exam cell", "Placement", "IQAC desk", "Committees and minutes", "Faculty records", "The college" and "Stream records", all under "Running things". Each of these is in the menu only while the college has its module on; "Academics" cannot be switched off. The college's streams, chosen when the college was made, decide which modules, filings, duties and records the office sees.

## How do I set the college's profile and streams?

The "College profile" at `/admin/settings/college` ("Open the college profile" on "College settings") holds the references the regulators know the college by; the IQAC desk and the filings read them from here.

1. Fill "Affiliating university", "AISHE code" (as AISHE issued it, like C-12345), "NIRF category", "AICTE approval reference", "UGC approval reference", "NAAC grade" and "NAAC grade valid until".
2. Under "Streams the college teaches" tick every stream the college teaches. Its modules, regulators, filings and duties follow them.
3. Press "Save the references". A college must keep at least one stream.

Changing streams later switches no module on or off; the modules a stream brought were switched on when the college was made, and "Modules" on "College settings" switches the rest. The streams decide which duties the office may give a faculty member and which stream records the college keeps.

## How do I invite faculty and give them duties?

"Invite people" at `/admin/invites/new` offers a college's six staff roles (faculty, head of department, exam controller, IQAC, placement officer, accounts) and no teacher role; the first choice is faculty. When you invite somebody as principal, the principal you have is told at once, with the address. The only principal cannot be recorded as having left: add the next one first. Students and parents are invited or admitted as at a school.

1. Choose "Invite them as", paste "Emails" or "Upload CSV or Excel", and press "Send {count} invitations".
2. On "People" at `/admin/people`, open a faculty member's or head's row menu and press "Duties".
3. Tick the duties the college's streams offer (a lab in-charge, the anti-ragging squad, an NSS or NCC officer, the research dean, the exam flying squad, a teaching-practice coordinator) and press "Save". Each duty opens its own pages for that person under `/duties/…`.

The row shows "Duties: {duties}". A college whose streams offer no duty says so and points to the college profile. "Staff record…" on the same menu holds the staff record an appointment letter quotes, and "Own starting time" for somebody whose day does not start at the college's time; "Faculty records" below hold what the regulators count.

## How do I set up departments and programmes?

"Academics" at `/admin/academics` has the tabs "Set-up", "Programmes and courses", "Terms, rooms, divisions", "Students", "Category and seat", "Offerings and load", "Timetable", "Registration", "Attendance", "Condonations" and "Substitutions". The office writes; the head reads.

1. On "Set-up" under "Load and ratios" set "Fewest hours a week" (for a faculty member with no rank on record, or whose council's hours are not held here), "Most hours a week", "Students per faculty member" (for courses outside AICTE) and "Students per mentor", choose under "What a shortage of attendance bars" either "The whole exam form" or "Only the subject in which attendance is short", then "Save". A subject barred by itself is attended again with the next batch before its examination is sat ("To attend again", under "Registration").
2. Under the departments press "Add department": "Code", "Name", "Head of department" and "Lowest the head may condone (%)". Below that floor a condonation goes to the principal. Under "Faculty and departments" place each faculty member in a department.
3. On "Programmes and courses" press "Add programme": "Code", "Name", "Level", "Years", "Intake", "Stream", "Regulator" ("As the stream says" unless you choose one), "Attendance rule (%)" (left blank: the regulator's; 75, pharmacy, nursing and teacher education 80, law 70) and the NEP exits ("Exit after year {year}"), each with "Credits by the end of year {year}" and "Extra credits to leave after year {year}" as your university's scheme asks; "Save exits" on a programme's row changes them later. The credits count from the start of the programme, so a later exit with fewer than an earlier one is refused. "Seats year by year" on the same row holds the seats approved for this year and the five before it, each with its approval letter and the date of the letter; "Save seats" keeps them. The row says what holds this session: "Seats in {year}: {seats}, by the letter of {body}." where approval letters on file give the programme seats (the lowest of the council's, the State's and the university's), else "Seats in {year}: {seats}, the number typed on the programme."; and "No letter on file gives this programme seats for {year} from: {bodies}." names the council or the university whose seats are missing, also where its letter is on file and gives no number for the programme. Admission holds to the number typed only while no letter gives one, and a 0 typed for this year sets no limit; a 0 on a letter admits nobody. The accreditation figures and the returns read each year's own seats in the same way. Students see an exit only once its credits are entered. "Programme outcomes" take one a line and "Save outcomes". The figure follows the level too: a pharmacy diploma starts at 75, postgraduate dentistry at 80, and an agriculture degree at a college in Maharashtra at 70. In medicine, B.Sc. Nursing, the BDS and the pharmacy diploma theory and practical classes are judged apart in each course: the figure holds for each, and medicine asks at least 80 in practical. For a teacher-education programme the form says that NCTE's 2014 regulations ask 80 % attendance in the course work of the B.Ed. and the four-year integrated B.Ed.; the school internship's 90 % is not tracked here, so check your programme's own rule (a D.El.Ed., an M.Ed. or ITEP starts at 80 only as a starting figure) and type its figure if it differs.
A department must exist before its programmes. The head of a department may write its programme outcomes too.

"Change, close or remove the programme" on a programme's row puts its code, name, department, level or years right. For a programme the college runs no longer, take no new application to it (a 0 typed as its intake sets no limit; only a 0 on an approval letter admits nobody); once nobody studies in it and no application waits, press "Close {name}". It leaves the lists here and stands under "Closed programmes", where "Open again" brings it back, and its past years stay in the returns. "Remove {name}" is for one typed by mistake: it works only while no scheme, division, student, application, fee or notice names it.

"Level" is "Undergraduate", "Postgraduate", "Diploma", "Certificate", "Postgraduate diploma", "Integrated (two degrees in one course)" or "Doctorate". For a course that is not of whole years, give the years begun under "Years" and the exact number under "Length in months": a six-month certificate is 1 and 6. A master's student who leaves after the first year can be given the exit "postgraduate diploma".

The yearly national return (AISHE) also asks for "First taught in the year", "Way of teaching" ("Regular", "Evening", "Distance" or "Online"), "Examination system", "Basis of admission", "Languages of teaching" and "Languages of examination". A programme's row says which of these are still missing; press "Change" beside them, fill the form and press "Save". In the years before "First taught in the year" a programme has no seats in any return, unless an approval letter gives it some. The students of a distance or an online programme then stand apart in that return. Such a programme is only marked: its study centres are not kept here.

## How do I add schemes and courses?

"Programmes and courses" at `/admin/academics/programmes` also holds the "Schemes" and the "Courses" of each programme.

1. Press "Add scheme" for the university's scheme: "Programme", "From the year", "Pass mark (%)", "ATKT limit", "Credits for the programme", "Internal marks", "University marks", "Fewest credits a term", "Most credits a term", "Pass mark of the internal part (%)" and "Pass mark of the university part (%)" (each left empty if the part has no pass mark of its own), "Most grace marks in a course" and "Most grace marks in an exam session", the lowest average of each class (empty for a class the university does not give) and the "Grading table" (one grade a line: the grade, in the university's own letters, its points and the lowest percentage for it). "Change the scheme and its rules" on a scheme's row corrects its name, its first year and its figures; once a result is published under it, only its credits and grace limits can change.
2. Press "Add course": "Scheme", "Code", "Name", "Semester", "Lecture credits", "Tutorial credits", "Practical credits", "Kind" ("Core", "Elective", "Minor", "Honours", "Open elective") and "Course outcomes". The "CO–PO map (CO1 PO2 3)" is written on the course's row and saved.

Under a scheme, "How outcome attainment is worked out" sets the target, the levels, the course feedback's share and the "Final examination's share of the marks (%)", then "Save attainment figures". Until that share is filled in, the final examination is not counted, and every page and report that shows a level says so.

"Change" on a course's row opens it to be corrected. Once a result of the course is published its credits and semester stay as they are, and its code, name, kind and outcomes can still change. An outcome taken away takes its lines of the CO–PO map with it. A scheme or a course that nothing uses can be removed from the same place.

A programme must exist before its scheme, and a scheme before its courses. The head of a department and the course's faculty may write a course's map too.

## How do I give a course its own marks and pass marks?

Most courses go by their scheme's internal and university marks. A practical marked 25 and 25, or a course with theory and practical each passed separately, needs a table of its own. This is on "Programmes and courses", under the list of courses, at "Marks for each course". Until your college has used any of this, one link under the list opens these fields and takes you to them: "Set a course's own parts and pass marks".

1. Choose the "Course", and under "How this course is marked" choose "By a table of its own". "Start the table from" puts in the usual parts ("Theory only", "Practical only", "Theory with practical", "Term work only" or "Blank") with no figures: type those of your own university or council.
2. For each part give the "Name of the part", a "Short code", its "Kind", who gives its marks ("The college" or "The examination"), the "Most marks" and its "Pass mark (%)". Leave the pass mark empty if the part has none of its own. The form shows the marks beside it: "40% = 10 of 25".
3. "Add a head" groups parts that are passed together, such as Theory, with one pass mark for the group. "Pass mark of the whole course (%)" left empty keeps the scheme's.
4. Under "A student who fails sits again" choose "The failed parts", "The failed heads" or "The whole course", as your rules say.
5. Tick the other courses of the scheme that take the same table, then "Save the marks of this course".

A table is refused if a student could pass by it below the scheme's lowest passing grade: give the scheme that grade first. Once a mark of the course is typed or its internal marks are locked, no part can be added or taken away and the college's maximums stay; the examination's maximum cannot go below a mark already typed. Once a result of the course is published, its table stays as it is, and so does a course that had none. If you find a wrong maximum after that, make a new scheme with the right figures for later students. A course of a later semester with no result yet can still be changed.

On the same page, once that link is pressed or a course has its table: "Carries no credit" on a new course makes one that must be passed and does not count in the average. "Most years from admission to finish" on a programme gives the last day of an old paper; a student who entered the second year directly is given the full number too. On a scheme, "The class is worked out from" is the grade average or the percentage of marks (each class must then start lower than the one above it: the class that does not is named at its box), and "The programme is finished when" is its credits or its courses, for a college that counts no credits.

## How do I set the academic year, the terms, rooms and divisions?

The college's academic year is made on the "College calendar" at `/admin/calendar` under "Academic year", as at a school. Its terms, with their registration windows, are made on "Terms, rooms, divisions" at `/admin/academics/terms`.

1. Under "Terms" press "Add term": "Name" (the odd and the even semester each as a term), "Academic year", "Starts", "Ends", "Registration opens" and "Registration closes". The row says "Registration opens {date}", "Registration open until {date}" or "Registration closed".
2. Under "Rooms and labs" press "Add room": "Name", "Capacity" and "Kind of room". The timetable refuses a room too small.
3. Under "Divisions" press "Add division": "Name", "Programme" and "Year of study". A division is a class of the college: its roll numbers, notices and feed are the class's.

"Change" on a term's or a room's row opens it to be corrected. A term, a room or a division made by mistake is removed there too, and only while nothing uses it: a room that holds the stores' equipment or stands on the timetable stays.

"The university's calendar" at `/admin/college-campus` pastes the academic calendar the university publishes ("One entry a line": first day, last day, HOLIDAY, EXAM or EVENT, name; then "Import"); each entry goes on the college's calendar once.

## How do I give students their seats and register them?

"Students" at `/admin/academics/students` holds each student's seat: programme and scheme, year and semester, division with roll number, the university's PRN, and how the student entered. It lists who studies here now, fifty to a page. Give part of a "Name, code or PRN", a "Programme" or a "Division" and press "Find"; a division comes in the order of its roll numbers. Whoever has left is in the records office's pages, not here.

1. On a student's row press "Change seat", or choose the "Student" in the form below the list. The form opens on the seat the student holds; change "Programme", "Scheme", "Year of entry", "Year of study", "Semester", "Division", "Roll number", "PRN", "How the student entered" or "Year of study joined", read "What will change when you save", then press "Save seat". A student with no seat yet starts at year 1, semester 1.
2. "Registration" at `/admin/academics/registration`: find the student with "Find" at the top, then under "Register on a student's behalf" choose the "Student" and press "Show", then register them on the term's offerings within the window and the scheme's credits.
3. "To attend again", at a college that bars only the subject, lists the students whose attendance in a subject was short: the term and percentage, "may be sat until {date}", and whether it is taught this term. Where it is taught, "Register {name}" opens that student's registration, with the subject's classes under "Classes to attend again": tick the one that fits their hours. Where it is not, open a class of it on "Offerings and load". When you change the student's division, such a class stays as it is.
4. Under "Late registrations", for a student who missed the window, fill "Term", "Open until" and "Reason" and press "Ask the principal". The principal's "Approve" or "Refuse" is shown on the row ("Late registration open until {until}"). A registration found to be a mistake only after the examination is dropped elsewhere: once the exam cell has taken back the old paper it opened, open the session's "Results" tab in the exam cell and press "Drop the registration" beside the name under "Taken back".

When you change the division of a student in the middle of a term, their courses move to the same courses' classes of the new division, attendance counts from both divisions, and test marks go along where the new class has the same test. The message after "Save seat" names the courses that moved and any that stayed with the old division, with the reason (not offered there, class full, hours clash, marks locked). Settle those, then save the seat again and they move too.

"How the student entered" is "First year", "Lateral entry" (a diploma holder admitted into the second year), "Empty place in the second year", "Multiple entry" (a student who comes back with credits earned earlier) or "Transfer from another college"; until you choose one it reads "Not said", and nobody is taken for a first-year entrant. A lateral entry and an empty place in the second year are always year 2; for the others choose the "Year of study joined", which cannot be past the programme's length. A student admitted through "College admissions" is recorded as "First year" for you.

Above the table, "Way of entry not said: {n}" tells how many students still need this answer. Press "Fill it in": tick the students who entered in the same way (the box at the top ticks the whole page), choose the answer and press "Save the way of entry". Answers already on record are not changed there; correct one with "Change seat".

A student admitted through "College admissions" gets a seat in the same step when the programme has a scheme; the seat keeps the record's PRN. Students register themselves from their own pages inside the window.

## How do I fill in the category and seat of students who were here before?

"Category and seat" at `/admin/academics/placing` lists the students of the running year of whom something is not on record: the enrolment in a programme, the social category or the kind of seat. "Students of the year", "Programme" and "Show" change the list. The college's State must be in its address first, as the list of categories depends on it. A student with no programme yet needs a seat under "Students" first.

1. Tick one student, or several who share an answer. Choose the "Social category", the "Kind of seat" and, where it applies, "Set aside for". For a student who is not enrolled yet on an open or reserved seat, also say "Who gave the seat".
2. Press "See what will change". It shows each student's fee group and this year's fee before anything is saved. Then press "Save these changes".
3. For many students press "Download this list", fill in the blank cells, put the list back under "From a sheet" and press "See what will change", then "Save these changes". A line that cannot be read is refused by its number, and a blank cell changes nothing.

For several students, and from a sheet, only what is blank is filled in; choose a student alone to correct an answer. The fee group of a student who is already enrolled stays as it is. If the college enrolled the student here, without an application, and the group was wrong, choose that student alone, correct the "Social category" or the "Kind of seat" and tick "The fee group is wrong too"; "See what will change" shows the other fee, and "Raise this year's demands" moves this year's fee where nothing is paid on it. A student who left and is back is listed as "Left and is back. No fee is asked until they are enrolled again.": choose them, check the seat, and save.

## How do I add a student's APAAR and credit bank numbers?

"National numbers" at `/admin/records/numbers`, opened from "Pupil records", lists the students with no APAAR or credit bank number. "Division", "Programme" and "Show" change the list; "Whose credits could not go to the credit bank" shows the students, those who have left among them, whose credits failed for want of the number.

1. For one student press the name. Under "National numbers and university" type the "APAAR id (12 digits)" and the "ABC id (12 digits)" and press "Save the numbers". Never type an Aadhaar number. A number that another student has is refused with that student's name. An empty box takes a number back.
2. For a class choose the "Division", press "Show the list" and paste one student on each line: the roll number, PRN or student code, then the two numbers. Press "See what will change", which names every line that is refused and why, then "Save these changes".

A sheet fills in what is blank and never changes a number on record. When the APAAR number is saved, that student's failed credits wait to be sent again; the exam cell sends them as before.

On the same record, "A second programme elsewhere" is for a student who also studies at another institution: "Name of the programme", "Institution", "How it is taught", and a tick once the office has seen that the class hours do not clash. If you change the programme, tick it again.

## How do I follow a student's registration with the university?

"Registration with the university" at `/admin/records/university`, opened from "Pupil records", shows where each student stands: "Not sent to the university", "Waiting for the university", "Objection to answer", "Eligible", "Eligible for now" or "Not eligible". "Number on record" is a student whose number you already have, with nothing written of how it came.

1. Choose a division and press "Show the list". Tick the students, choose "What happened" and "On which day", and press "Write this step". The steps are "The college sent the papers", "The university objected", "The college replied" and "The university decided". Whoever cannot take the step is refused by name; the others are saved.
2. In an objection name the paper that is missing or wrong, and never a caste, a disability or an Aadhaar number: the student reads it. The student is told once of an objection and once of the decision.
3. When the numbers come, paste them under "The university's numbers from a sheet": the roll number, PRN or student code, then the number, then the decision if you have it, with the "Day of the decision". The number goes on the record and the seat together.

When a student's seat is changed to another programme, the university has to answer again: the student is listed as "Not sent to the university", and their record keeps what it said for the programme before. Moved back to that programme, its answer stands again. The number stays.

To correct a step or take it back, press the student's name and change it under "Registration with the university" there. The principal reads both pages and does not write.

## How do I read offerings, build the timetable and cover lectures?

"Offerings and load" at `/admin/academics/offerings` lists each course offered this term, to a division or "Shared across divisions", its faculty member ("No faculty yet" when none) and its weekly "Hours (L+T+P)", then "Load and the ratio". Each faculty member's hours are held against those asked of the rank on their faculty record: 16 for an assistant professor, 14 for an associate professor or a professor, two less for a head of department and for one marked as having other duties; with no rank on record, or in pharmacy, law, architecture and other courses whose council's hours are not held here, your own "Fewest hours a week" and "Most hours a week". By department it gives the teachers needed and how many are short. A course under AICTE needs teachers by its approved seats of all its years (a degree in engineering one for 20 seats, a postgraduate one for 15, a BBA or BCA one for 25, an MBA or MCA one for 20, a B.Des. or M.Des. one for 15, a B.Plan. one for 16 and an M.Plan. one for 10), and a quarter fewer where admissions in the three years before this one were half the seats or less. This is the college's own reckoning, not AICTE's form, and it counts the same teachers as the working sheet for AICTE: the full-time ones on the staff at any time in the year, and visiting ones up to the share AICTE allows. Architecture is counted by its students, as its council's number is not held here. For it to be right, give each programme its stream and its approved seats, with 0 for the years before the course began. Any other course is counted by its students, at your own "Students per faculty member".

"Change" on an offering's row puts another faculty member, room, division, capacity or hours. When a course passes to another teacher in the middle of a term, give "The new teacher's first day": lectures before that day stay with whoever taught them, who can still correct their attendance, and the new teacher takes the rest. Both are told. The change is refused when the new teacher, the room or the division is already busy at one of the course's hours. Once students are registered or a lecture was held, the course and the term of an offering stay.

1. The college day's periods (the bells) are set on the "Timetable" page at `/admin/timetable` under "The college day"; the "Weekly timetable" at `/admin/academics/timetable` says "No bells yet" until they are.
2. On "Weekly timetable" choose a "Division" and press "Add the hour": "Offering", "Day", "Period", "Lecture, lab or tutorial", "Room" ("The offering's own room" or another) and, for a lab hour, the "Lab batch" ("The whole division" or one batch). "Take an hour off the grid" removes one.
3. "Substitutions" at `/admin/academics/substitutions` shows "Lectures to cover on {date}": lectures whose faculty member is on leave or absent on the staff register, and who stands in. The colleague named on the leave request is shown as the suggestion, and colleagues with a lecture at that hour are marked. The one standing in is told, and told again if the leave is withdrawn and the lecture goes back.

A clash of faculty, room, division or student, or a room too small, is refused. Faculty leave is approved by the office or the principal on "Staff leave" at `/principal/leave`, as at a school.

## How do I read attendance and send a condonation on?

"Attendance" at `/admin/academics/attendance` shows "Students", "Below the rule" (each student once, with the courses they are short in under it) and "Student-courses": lectures held and attended per course against each student's programme rule; condoned shortfalls count as eligible.

1. "Condonations" at `/admin/academics/condonations` lists each ask with "Attendance {percent} · the department's floor {floor}%".
2. The head of department presses "Approve" above the department's floor, or "Forward to the principal"; the principal decides what is forwarded; "Refuse" ends it. The office reads every ask. A law student under 65% in the subject or 70% over all subjects together is excused by nobody.
3. At a college with a law degree, "The list for the Bar Council" prints the law students excused in a term: the course, both percentages, the ground, who excused it and when.

The term's eligibility list, read by the exam cell when forms open, comes from these figures. Faculty mark lectures from their own pages; the office does not mark them.

## How do I run an admission round?

"College admissions" at `/admin/college-admissions` takes the intake from the CET Cell's rounds or the college's own: the seats, the allotment list, scrutiny, the anti-ragging undertaking, the offer, the fee and the seat. Only when the college has the Admissions module on.

1. Press "Open a round": "Name", "Kind" ("CAP round 1", "CAP round 2", "CAP round 3", "Institute-level round" or "Merit list"), "Intake year", "Programme" (or "Every programme"), "Opens on", "Closes on" and "Seats by kind" (open, reserved for each group, fee waiver, minority, institute level, management, non-resident Indian), and "This round's refund rule" (step 4), then "Save the round". Under "Seats set aside inside a kind" give how many of a kind's own seats are for women, another State, disability, defence families or orphans; these are shown and refuse nobody. The groups that are Maharashtra's own are offered only when the college's address is in Maharashtra.
2. On a CAP round paste "The CET Cell's allotment list" as the portal shows it, in the order the hint gives, and press "Import"; the same list twice adds nothing. A line that cannot be read is named under the box with its reason, and the pasted text stays: mend the line there and import again. Each allotment waits under "Allotted, no application yet" with "CET application id" and "Merit number"; open "Make the application" under the student, give the "Date of birth", "Gender" (filled in from the list where it says it), "Parent's or guardian's phone", "Student's own phone" and "Student's own email", and press "Make the application". The list's category and seat are read as two facts; a word that is not known is left blank for the office. In an institute-level or merit round the office types the application itself, with the "Social category", the "Kind of seat" and "Set aside for"; the college's State must be in its address first. At admission the category, the gender and the phones and email go onto the student's record; the student's own phone and email are not used to sign in and no message is sent to them.
3. "Vacancies after {round}" shows "Seats" against admissions by "Kind of seat", counted on the seat a student was given and not on the student's own category, the "Extra seats" the principal gave beyond them, which fill none, and what is "Vacant"; "Admission register" downloads the intake's register as the university inspects it. A round saved earlier without seats by kind, or an intake with a student whose seat is not on record, is counted by fee group, and the page says so.
4. "This round's refund rule" is confirmed once, and every cancellation in the round follows it. The page suggests it from the programme's council: "Technical council (AICTE): by the day classes begin" for a programme under the technical council, else "UGC policy of 2024-25: by the announced days"; a college still under the slabs of 2018 chooses "UGC rule of 2018: by days from the last date". A round for "Every programme" can take "Each programme by its own council". Enter the days the rule needs ("Last date of admission", "Whole fee returned until", "All but ₹1,000 returned until", "Classes begin on") and press "Confirm the refund rule"; for a new round, saving it with a rule chosen confirms it, and "Not decided yet" leaves it for later. A day not announced yet can be left empty and entered later with "Save the refund rule"; the page says which are "Still to be entered". Until the rule is confirmed the round says "Refund rule not confirmed" and no seat of it can be cancelled. A change made later touches no refund already recorded, and the page says how many there are.

Admission numbers are one series for each intake year across all the rounds: 2026/0001, 2026/0002 and so on. A number once given is not given again, even when the office changes it on the record. Where two students already hold one number, "Admission numbers given twice" lists them; open each record and give it a number of its own. A number another student holds is refused; a plain number such as 17, which does not say its year, is refused only within the same year of admission.

The rounds table shows "Opens on", "Closes on", "Open" or "Closed", "Allotted", "Applications" and "Admitted" per round.

## When does a round close, and how do I extend it?

A round is open up to and including its closing day by the college's own calendar, and "Closed" from the next day; the web and the phone both read it from the closing day. After that day the office cannot paste a new allotment list or type a new application into it. An allotment already imported still becomes an application with "Make the application", with no end date, so a candidate who reports late is not stranded. Nothing is refused before the opening day.

To extend a round, open it and use "Change the round's dates": change "Closes on" (or "Opens on") and press "Save the dates". Only the dates change; the seats stay as they are, so there is no need to retype the round. To close a round early, set its closing day to yesterday. Each change of dates is in the audit log.

## How do I scrutinise, offer and admit a college applicant?

Open an application from the round at `/admin/college-admissions/{applicationId}`.

1. Under "Document scrutiny" attach each document's "Scan or photo", mark it "Verified" or "Rejected" with a "Note", and "Save". The page says "Every document the category needs is verified." when done; a verified document needs a file. "Report on conduct from the last institution" is on every new application, because the UGC's ragging rules ask for it with the application: a scan of the last leaving or character certificate that speaks of conduct will do. The offer does not wait for it, and it can still be entered after the offer, for as long as the seat stands.
2. Under "Anti-ragging undertaking" record it as given by the student and a parent. The UGC's portal remains the legal record.
3. Under "Category and seat" check the applicant's "Social category", the "Kind of seat" and "Set aside for"; no seat is offered until the first two are filled in. The page shows the "Fee group" they give: the applicant's own group, except on management, institute-level and non-resident Indian seats, which have a fee of their own. Then under "The seat" press "Offer the seat"; while a paper, the undertaking or one of those two is missing, the button is off and the page names what is missing under it. The admission fee is the first term of that fee group's first-year structure. Once the fee is asked, a change of category or seat does not change it. Then "Record the fee received" with "Amount (₹)", "How it was paid" ("Bank transfer", "UPI", "Cheque", "Cash") and "Bank reference"; the fee is recorded, never collected here.
4. Fill "University PRN", "APAAR id (12 digits)" and "ABC id (12 digits)" and press "Admit": the account, membership, record, programme enrolment, academic seat and fee plan are made in one step. The page then gives the new "Student code", which opens the student's record.

Once the round's seats of that kind or the programme's seats are taken, an offer and an admission are refused. The programme's seats are the lowest given by the approval letters on file for the round's year, else the number typed on the programme; the refusal names the letter that holds and any that is not on file. Where the letters give fewer seats than the round offers or the first year already holds, the round and the application say both numbers before you admit; check then that a seat beyond the letters' number is one the rules allow. Students already admitted stay when a letter for fewer seats is entered later; the principal may give the seat as supernumerary under "A seat beyond the limits" with the "Reason for the supernumerary seat".

## How do I cancel a seat and record its refund?

A cancelled seat is handled on the same application page at `/admin/college-admissions/{applicationId}`; the refund follows the rule and the days confirmed on the round, and nothing about them is chosen here.

1. Under "Cancel the seat" the page shows the round's rule and its days, and what comes back and what is kept if the seat is cancelled today. Give the "Reason" and press "Cancel the seat". Under the technical council's rule, once classes have begun, also answer "Was the seat filled again?" and, where it was, enter the "Share of the monthly fee and hostel rent kept (₹)"; where it was not, the refundable deposit alone goes back, and if the seat is filled later, by the last date of admission, ask the principal for the refund that is then due. Where the round's rule is not confirmed, or a day it needs is missing, the page says so and leads to the round ("Open the round's refund rule"), and the seat stays as it is.
2. The page then shows "Refund allowed: {amount} ({slab}). The college pays it from its own bank." and the office records it with "Record the refund paid". For a refund other than the rule gives fill "Refund to ask for (₹)" and "Why the rule should not apply" and press "Ask the principal"; the bank reference waits for the answer. What the principal approved is then said as the principal's and not as the rule's. Once the refund is recorded the page keeps "Refund paid" with its amount, the day it was recorded and the bank reference.
3. "Refunds other than the rule gives" at `/admin/college-admissions/refunds` lists them with the principal's answer.

"Seats awaiting their refund" on "Accounts" lists cancelled seats with no bank reference yet, those past their last day to pay first.

## How do I set fee structures by programme, year and fee group?

"Accounts" at `/accounts` is the college's money as its books show it: "Demanded", "Collected", "Outstanding" and "Owed by the state", "Collection against demand" by programme and term, "Defaulters", "Scholarship receivable by age", "Income and expense" and "The auditor's schedules" to download. No money moves here.

1. Open "Fee structures" at `/accounts/structures` and press "Add a structure": "Name", "Programme", "Year of study", "Fee group", "Approval reference" (as the fee regulating authority's order gives it), each "Term" ("Odd semester", "Even semester") with its lines by head and "Due on", and the late-fee slabs ("Late fee {n}: after days", "Late fee {n}: amount (₹)"), then "Save and publish". An approved fee is not a draft: it is published as soon as it is saved.
2. Press "Raise this year's demands": each active student goes on the structure their programme, year and fee group call for, with each term's demand. Raising again asks for nothing twice; it only brings in what has changed since, such as a corrected fee group. A student listed under "Check the year of study first" is charged nothing until their seat is moved or you tick that the saved year is right. Students on the roll who are not enrolled in a programme are asked nothing: they are listed above the button under "Students no fee can be asked of yet", and the message says how many they are. Press "Fill in category and seat" to enrol them, then raise again.
3. Under "The office's concession limit" set "Limit (₹)" and "Save": a concession worth more waits for the principal.

Fee heads and programmes must exist first. Exam fees are raised by the exam cell as demands on the same ledgers; the mess and the bus are billed from "Library, hostel and bus". Payments are taken as at a school, from the pupil's ledger under "Fees".

## How do I grant a concession, record a scholarship or clear no-dues?

The accounts desk's pages sit beside "Accounts": "Concessions", "Scholarships", "No-dues" and "A student's account".

1. "Concessions" at `/accounts/concessions`: under "Grant a concession" look the student up by PRN, college code or name and press their name, then choose "On the head" (or "Every head"), "Kind" ("A percentage" or "An amount per term"), "Percentage or amount", the reason and "Sanctioned by" (the governing body, the trust, the fee regulating authority), then "Grant". One above the office's limit shows "Waits for the principal" and is not applied until approved.
2. "Scholarships" at `/accounts/scholarships`: "Record a claim" filed on the state portal (look the student up the same way; then "Scheme", "Applied on", "Portal application id", "Expected"; empty works it out from the scheme). On a claim, "Record the sanction" ("Amount (₹)", "On"), "Record the disbursement" (with "Bank reference"), or "Close it" as "Lapsed" or "Rejected" with a "Reason". "Download the reconciliation sheet" per scheme.
3. "No-dues" at `/accounts/no-dues`: before an exam form, on leaving the hostel and on leaving the college, every desk says the student owes it nothing. Each desk clears its own line with "Clear this line" and a "Note"; a new due reopens it. "Still open for {event}" lists who is not clear.

What the state still owes on claims applied for or sanctioned is shown by age on "Accounts". A rejected claim puts the demand back on the student and tells them.

## How do I read a student's ledger and record their leaving?

"A student's account" at `/accounts/students` shows one student's ledger with the scholarship set against each term, and their leaving.

1. "Choose a student" and press "Open". The ledger shows per "Term" the "Demand", what the "Scholarship covers", "Paid", "Still owed" and "Late fee if paid today".
2. Under "Leaving the college" the leaving clearance must be complete ("Every desk has cleared."); otherwise the page says "The leaving clearance is still open. Each desk must clear its line first." Fill "Left on", "Reason" ("Completed the programme", "Transferred", "Left"), "Conduct on the certificate", "Where they went" and "A line for where they study next" (the leaving paper prints these three, and the family reads them) and, if the bank has already paid it, "Caution deposit returned: bank reference", then "Record the leaving". A day after today is refused: a leaving still to come is set at the student's name on the "People" page. The message says how much of the caution deposit is still to be given back; what went back at an earlier leaving is taken off. A seat on the college bus ends on that day. A deposit paid later is recorded under "Refundable deposits" at `/accounts/deposits`.

The departure is recorded, the TC's record kept and the alumnus opened; a real parent's guardianship stays. A leaving recorded by mistake is undone from "People": the student's place in the programme opens again with it. The leaving paper counts lectures attended and grade cards; a figure nobody recorded is left out. A college certificate (migration, provisional, course completion) is issued from "Certificates" as below. Where the college keeps its results here, a provisional or course completion certificate is refused until the programme's credits are earned (or, where its scheme is finished by courses, until its courses are passed) and no paper is open. Where some of the student's terms have no result here (a college that began midway, a student who joined in the second year) you may tick that you checked those terms in the college's own records; the tick is kept with your name for that one certificate and is not printed. A paper still open is always refused. A migration certificate can go to a student who leaves earlier, and then prints a dash for the year of passing and the result.

## How do I issue college certificates?

"Certificates" at `/admin/certificates` works as at a school; at a college the "Kind" and "Start from" lists add "Migration certificate", "Provisional certificate" and "Course completion certificate" beside the transfer, leaving, bonafide, character and study certificates, the custom one and the "Letter of appointment", and a transfer certificate with the programme and the university's number ("Transfer certificate (college)"). For a transfer, leaving or migration certificate the form asks "Was this student punished for ragging?" and "During the course, did this student show persistent violent or aggressive behaviour, or an inclination to harm others?", as the UGC's rules require. Without both answers no certificate is issued; the paper prints only the yes or no to each. Where an order for ragging stands against the student, a line under the question says so and nothing more: ask the anti-ragging committee or the principal before you answer. Both answers are yours to give. An order against a name without an account, or in a case already deleted, shows no line, so its absence proves nothing.

1. Press "New template", choose "Start from", fill "Template name", "Kind", "Language of the document" and "Serial prefix", lay out the rows and signatures, and "Save the template".
2. On "Issue a certificate" at `/admin/certificates/issue` choose the "Student" and the "Template", add "Purpose" and "Remark", and press "Issue". The college's own facts fill the placeholders.
3. Answer a student's request under "Requests from families" with "Issue this", or "Decline" with "Why not"; "Set the fee" puts a demand on the student's ledger.

Grade cards, transcripts and degree certificates are the exam cell's documents, not these templates. An issued paper carries its public check code. Under each signature line already signed, the paper also prints "Signed by {name}, {office}" with the signer's name and office, as at a school; the words typed under the line stay as typed.

## How do I set the college's library, hostel and bus terms?

"Library, hostel and bus" at `/admin/college-campus` holds the college's settings for the modules it has on, and the university's calendar.

1. "The college library": read "Titles", "Periodicals", "E-resources", "Loans in {year}" and "Library spend this year"; set "Books a faculty member holds", "Days a faculty member keeps a book", "Books a student holds", "Days a student keeps a book" and "Book bank: extra books" (for a student holding a scholarship), then "Save". Add an "E-resource" with "Kind" and "Link" (https only) and "Add".
2. "The college hostel": read "Occupancy", "Boarders in {year}", "Hostel incidents", "Squad rounds" and "Late returns"; set "Curfew", "Mess charge a month (₹)" and "Night-outs allowed". Choose a "Month" and press "Bill the month's mess" to put the mess on each boarder's ledger; a month billed twice bills nobody twice.
3. "The college bus": set a route's "Kind" ("A route with a roster" or "A campus loop") and "Fee per term (₹)"; choose the "Term" ("Odd semester", "Even semester") and "Due on" and press "Raise the term's route fees" on each rider's ledger, once per student, route and term.

The houses, rooms, beds, routes and buses themselves are made on the module pages as at a school. The library's criterion-4 numbers and the hostel's occupancy table for the year are read by the IQAC desk.

## What does the office do in the exam cell?

"Exam cell" at `/exam-cell` is the exam controller's; the office reads it, and may make one of the two entries of a course's external marks. Only when the college has the Exams module on.

1. "Exam sessions" lists each session with "{forms} forms, {submitted} submitted, {approved} approved" and "published {date}"; the controller creates one with "New session" ("Name", "Term", "Kind", "Fee head for exam fees", "Forms open", "Forms close", "Fee per course (₹)", "Fee per backlog course (₹)"). Fees are recorded as demands on each student's ledger and paid there.
2. Open a session for its forms (exported as the university takes them), date sheet, halls and seating, invigilation, malpractice, the marks sheets and the results; "Results analytics" at `/exam-cell/analytics` gives pass rates by course, faculty and division, results by programme and in the final year, papers by grade, and rank lists.
3. On a course's marks sheet during conduct or assessment, "Your entry" takes your entry of the external marks; two people must agree before a mark stands. A course with its own table of marks has one box for each examination part.
4. Of a case of unfair means you see that there is one and how it stands, not what was found or written; the audit log leaves it out for you as well. If you are told "A case of unfair means waits for somebody who may decide it", nobody but its reporter could decide it: on "People" give a second person the post of exam controller, or name a principal who did not report it.

"Grace proposals waiting" are decided by the principal alone. Hall tickets, grade cards, transcripts and degree certificates are drawn by the exam cell; the office reads them with the student.

## What does the office see of placement and alumni?

"Placement" at `/placement` is the placement officer's; the office reads it. Only when the college has the Placement module on.

1. Read "Final year", "Placed", "Median salary" and "Placement index", "Waiting for you" ("{count} requirements from recruiters", "{count} internships to approve") and the "Drives" with their stage.
2. The office's side of the alumni is at `/admin/alumni/college` ("The college's alumni"): "Record the gift" ("Alumnus", "Kind of gift", "Amount in rupees", "Receipt number the college issued", "Received on", "Note"), since money never passes through the app; "Put it on the calendar" for a "Meet or reunion" ("On", "Venue", "Batch"); "Referrals from alumni"; and "Batches", the AQAR's alumni table.

The placement table's sheets for the NBA and NIRF are the placement officer's to cut; the office reads the counts on "The college".

## How do I keep the IQAC desk?

"IQAC desk" at `/iqac` is the IQAC coordinator's, and the office may do everything there. Only when the college has the IQAC module on.

1. Under "NAAC cycle" press "Open the cycle" with "Window from" and "Window to" (up to five years; one open at a time; its dates, closing it and opening it again are at the end of `/iqac/predictor`); the predictor fills itself from the college's records and "Recompute from the records" refreshes it. "The ten cheapest metrics to move" and the "NIRF estimate" are the platform's estimates; it does not score for NAAC. The "NIRF estimate" is made only for a college whose "NIRF category" is "College".
2. On "Filings" at `/iqac/documents` choose the "Filing" and press "Generate from the records"; "Send to the principal" sends a NAAC document for sign-off; "Mark as filed on the portal" records the filing with the day it went in. When the council approves it, give that day under "Change the days or the acknowledgement"; what the council asks goes under "Points to answer" on the return. A greyed filing says "Filed by a college teaching {streams}."
3. Under "Mandatory disclosure" read "What goes out", the AICTE approval letters from "Approvals" and the committees' names and seats, then press "Publish a fresh snapshot" (no student's record and no PAN; anyone can then open those letters' papers; tick "Also show the college's yearly income and spending" to add the ledger's yearly totals, marked as not audited) or "Take the page down", at a college whose streams bring the AICTE disclosure or that runs any course under AICTE. A BBA, BCA or BMS kept under the UGC carries a line on the programmes page: AICTE approves these courses, and its seats are left out of the disclosure until its regulator is AICTE.
Surveys, the research and activity registers, the earlier accreditations ("Accreditation history" at `/iqac/history`) and the regulators' calendar are on the same desk; the IQAC coordinator keeps them day to day.

## How do I keep the college's approvals?

Open `/admin/approvals` ("Approvals"). It keeps every letter of a council, the university and the State, every certificate and every application, with its sessions, its seats and its paper. The office and the IQAC coordinator write; the principal reads. In the Shalaghar app on your phone, "More", "Approvals" shows what runs out, this session with its seats, the open points, and a letter with its paper; you read there and write on the web.

1. Press "Add a letter". Choose "What it is" and "Who gives it", then "Where it stands": planned, applied for, granted or refused. "Who gives it" starts on your programmes' council. A granted letter needs its number, its date or its paper. A yearly letter needs its "First session" and "Last session"; one that covers three sessions is entered once. Any letter that gives seats needs its first session. Where the last one is left at "Until ended", its seats go on limiting every later session until you enter a newer letter from the same body.
2. Under "Programmes it names, and their seats", tick each programme the letter names and type all its seats, without supernumerary ones. A programme the letter does not name stays unticked; type 0 for a closed one.
3. Attach the paper as a PDF or a picture and press "Save the letter". Write no student's or trustee's name. Once the mandatory disclosure is published, anyone can open the papers of AICTE's granted approval letters on it. A lease or the trust's registration can be kept under "Other" with its last day.
4. "Running out" lists every paper with a last day, the nearest first, and NAAC's grade from the college profile. A second letter for the same session with no last day of its own, such as one for fewer seats, leaves the first one's last day standing. Two buildings have two fire certificates: give each its name, and keep that name when it is renewed.
5. "Session" shows what the college is expected to hold, with the usual day, and each programme's seats by the council, the State and the university. For a session still to come, a paper good today but not on the session's first day reads "Ends before the session". The lowest number on file counts; with no letter the number typed on the programme stands and the missing letter is named. Where more are admitted than the letters allow the row is red; nobody is removed.
6. Under "All letters", search by a number, a name or a programme, or choose who gave it. "These letters (spreadsheet)" downloads what was found, and "Seats by session (spreadsheet)" gives the seats by programme and session with the letters' numbers.
7. Open a letter to put it right. For an entry made by mistake use "Withdraw a wrong entry" with the reason: it stays in the list and counts for nothing, and its open points are closed. "Points to answer" on the letter's page shows what it asks of the college.

## How do I check a session against what AICTE asks?

At a college with a programme under AICTE, open `/admin/approvals` and press "Working sheet for AICTE" (`/admin/approvals/aicte`). It is the college's own reckoning, worked out from the records each time you open it, and not a form of AICTE. The page says which edition of AICTE's handbook its numbers come from.

1. Choose the "Session". "Papers AICTE asks for" shows AICTE's approval and the fire, occupancy and structural certificates as they stand on the register. The structural one is asked only for a building over 30 years old.
2. "Seats and admissions" gives each AICTE programme's approved seats, the students admitted to its first year, the supernumerary ones beside them, how full it is, and for how many years running it was under 30 %; the present session is passed over while nobody is admitted in it.
3. "Teachers" compares each rank asked with the full-time teachers on the staff at any time in the year. Those who came or left within the year count and are named with their dates. Visiting teachers count only up to AICTE's share, and the line says how many were left out. The principal is shown beside and is not counted. Teachers of a department none of whose programmes is compared here are left out, and the page says how many. "Teachers by department" shows the sum, with the same numbers asked and counted as the page of teaching loads.
4. "Computers for students" compares AICTE's number for the students there are with the number the quality desk typed under "Figures the platform does not hold". Until it is typed, the page says so and calls nothing short.
5. Under "What is short", tick the lines somebody is to answer, choose the letter, return or visit they stand "Under", give the "Last day to answer" and "Who answers", and press "Make these points". They are then on "Points to answer". A line that is a point there already stays as it is, so pressing twice makes no second one.
6. "This sheet as a PDF" and "This sheet as a spreadsheet" download the same figures. Rooms, land, laboratories and books are not compared.

## How do I keep the points a council's letter puts to the college?

Open `/admin/approvals/points` ("Points to answer"). It holds what a council, the university or a visiting team asks of the college: conditions, deficiencies, questions, show-cause notices, shortfalls and inspections, each under one letter, return or visit.

1. Under "Add points", choose what they stand "Under" and "What it is", and type "The points", one on each line. A visit that was cancelled is not among the choices.
2. Give "Received on" and "Last day to answer". The page offers 15 days for a question from NAAC and 30 for a show-cause notice; change the day if the letter gives another.
3. Under "Who answers", name one member of staff. They get a notice, see that point and its letter alone, and write the reply on their own page.
4. When the reply is written, press "Open" beside the point, send the reply to the council yourself, and give the day under "Mark the reply sent".
5. When the council answers, close the point as "Accepted" or "No longer asked"; or, under "Asked again", type what is asked now, and the next attempt opens for the same person.

If the person named leaves the college, you get a notice and the page asks you to name another. For an affidavit, press the letter's name under one of its points and then "Points and replies, as a PDF"; points no longer asked are left out. The principal reads this page and changes nothing. A point that names you is at `/staff/points` ("Points I answer"), in the menu under your name. In the app it is under "More", "Points I answer".

## How do I complain of harassment or ragging?

At a college, open `/staff/voice` ("Raise a complaint"), in the menu under your name. A new complaint needs the IQAC module; a case already open stays on the page without it.

1. Choose "What it is about". Under "When did it happen?" give the day if you know it, and write "What happened, and what you would like done". Add a document if you have one.
2. Under "Is it about one of these people?" tick everybody it is about, or "None of these". The list holds the principal, the members of that committee and the office. Whoever you tick cannot open the case and is not told of it. Type anybody else's name, one on each line.
3. Press "Send to the committee".

For harassment, the person you complain about is later given a copy of your words and learns who wrote them. The rules ask for this, so your name cannot be hidden. For ragging it is the other way: the college must protect the identity of whoever reports it. Only those at the college who read the complaint see who you are, and the person you complain about is told what they are said to have done, in the committee's own words and without your name. If you tick everybody who could read the complaint, nobody at the college reads it, and the page says whom to go to outside. It says the same where nobody else at the college could open it yet.

"My cases" on the same page shows each step with its date, the days to know, what the committee found, what the college decided and, while it is open, a box to appeal. It shows no witness, and what others wrote only where it is for you: what an order about you means, the result of your own appeal and, where you are complained of for ragging, what the committee says you are said to have done. If a complaint is about you, its case appears there once your copy has been sent, and a notice tells you to look; write "Your answer" there, once. If the page asks you to "Say whom it is about", the committee does not see your complaint until you have answered.

In the Shalaghar app on your phone the same page is under "More", "Raise a complaint", with a photograph or a file. What you write is not kept on the phone, and without a signal it is not sent.

## Which reminders come about approvals, certificates and points?

They come in the app in the morning, once at each stage, and stop by themselves.

- A lease, a structural stability certificate, an NBA award and the NAAC grade: 365, 180 and 60 days before the last day, to you, the IQAC coordinator and the principal. The NAAC grade's last day is the one in the "College profile".
- A fire safety, occupancy or other certificate, a council's or the university's letter: 180, 60 and 14 days before, to you and the IQAC coordinator. The half-yearly fire maintenance certificate: 30 and 7 days before, to you alone.
- Each of these once more after its last day. One entered late brings only the reminder it is due for that day, and one that ended more than 30 days ago brings none. A newer paper of the same kind on file ends the reminders of the older one. Fire, occupancy and structural stability certificates, leases and papers kept under "other" are told apart by their titles: with one for each building each is reminded of, so give a renewal the title of the one it replaces, or the old one goes on being asked for.
- A point with a last day: 7, 3 and 1 day before and once after it, to the person named; to you from 3 days before, and to the principal too for a condition of the university. They stop when the point is marked as sent or closed. Where nobody is named you are told from 7 days before.
- AICTE's extension of approval and the university's affiliation: when the window opens and once more in its last 14 days, until the application is marked with its day under "Approvals". When the regulator moves its dates, only a college that has not applied is told.


## How do I keep the committees, the faculty records and grievances?

"Committees and minutes" and "Faculty records" are the office's to write; the principal reads them and the IQAC cites them. The minutes and the action taken of the Internal Complaints Committee and the anti-ragging committee are the exception: the IQAC sees only that a meeting was held and on which date, so those minutes are never cited as evidence. When a new file is given for a meeting of these two, the old minutes are deleted and cannot be brought back; the page says so and asks first. Until the principal has confirmed a first member of such a committee, the office writes its minutes and the principal reads them; from then on its confirmed members write and read them, you see the days of its meetings, and the principal still reads the anti-ragging committee's. Nobody who is named in a case opens the minutes of a meeting held while that case ran.

1. "Committees and minutes" at `/admin/committees`: "Add a committee" with "Kind", "Name" and "Members, one per line: name, then a comma and their role", then "Save the committee". Under "Meetings" record "Date", the "Minutes" file and "Action taken" with "Save the meeting". When members change, open "Change this committee", write the new list and press "Save the changes"; do not add a second committee. The members of the Internal Complaints Committee and of the anti-ragging committee are added one at a time instead (below). "Change this meeting" puts a date right or adds minutes that came later, and "Remove this meeting" and "Remove this committee" take away what was entered twice (a committee with meetings on record is not removed, nor one of these two while it has members, once a member was confirmed, or while a complaint of its kind has no other committee). The student council is kept on its own page.
   For the Internal Complaints Committee and the anti-ragging committee open "Add a colleague" on the committee's card: choose the "Colleague", the "Seat" and the "Last day" of the term, and press "Add the member". A student, a parent or a member from outside goes under "Add somebody by name". A colleague shows as "Not confirmed yet" until the principal confirms them, and opens the committee's papers only from then to the last day; until then nobody opens anything by the list. The internal committee takes no principal, head of department or office account. When a member goes, press "Has left the committee": their seat closes at that minute, and the other members are told. Where nobody else could open the committee's cases, the page asks once more first: until a new member is confirmed the head of the college alone reads them, and what needs two people waits. The page lists what the rules ask of the internal committee and the list does not show; it does not stop you.
2. "Faculty records" at `/admin/faculty-records`: for each teacher "Designation", "Appointment", "Highest qualification", "Is the master's degree an M.E. or M.Tech?" ("Not said" until you answer), "Do other duties lower the teaching hours?" (yes or no only: do not write down which duties or why), "Qualified NET, SET or SLET", "Teaching years before joining", "Joined the college on", "APAAR faculty id" and "PAN" (typed once and sealed, shown by its last four), then "Save the record". The teacher reads the answers about the degree and the other duties on their own "My faculty record". "Researcher numbers" on the same card holds the teacher's ORCID, Scopus, Web of Science, VIDWAN and Google Scholar numbers; the teacher can write them too. The three lists of a new record start at "Choose". A joining day you change here is kept in the staff record too, and the other way round; where the two already differ the card says so, and the day you correct is then kept in both. A designation is not carried over: "Teachers whose two records differ", above the list and at `/iqac/documents`, names each teacher whose designation or joining day differs, with both words, and you correct whichever record is wrong.

3. "Student grievances" at `/iqac/grievances` are the office's and the principal's to act on: "Acknowledge", "Resolve" with "What the committee did or decided", or "Send to the Ombudsperson", each within its fifteen-working-day limit. If whoever complained has no account, the page says so after each button, and you tell them yourself. Ragging and harassment have no buttons here: the page shows that a case exists, its reference, the next day the college must keep and its state.

"Cases" at `/cases` is in the office's menu only while nobody who can open cases sits on one of the two committees: the page then says "Name the committee's members". It shows you a committee's cases, each by its reference with no name in the list, only until the principal has confirmed that committee's first member, and records every opening. From then on the office knows only that a case exists, with its dates and state, on "Student grievances". That stays so when every member has left: the principal alone reads the committee's cases until a new member is confirmed, and the page says only that members must be named. A harassment complaint about the principal is read by the office while nobody on the committee can act and no other principal is there to read it; one that the principal made, or is a witness in, is not. A ragging complaint that names the principal while nobody on the committee can act shows the office one thing to do: enter that the police have the report, within 24 hours, and that the district and the university were told. Nothing else of that case is shown to you. Until a committee has had its first confirmed member, "Figures of the year" on that page shows the office its numbers for the yearly report.

Harassment complaints are read by the confirmed members of the Internal Complaints Committee, and by the principal once the committee has reported, or at once where the person who complained is under 18. Ragging complaints are read by the members of the anti-ragging committee and the principal. The office reads one only until its committee has had its first confirmed member, or while the page still waits for the student to say whom it is about, or where a harassment complaint is about the principal and no member is free to take it up. In the counts of grievances such a complaint is no longer past its time limit once its inquiry has ended, though it is still open. A complaint that names somebody, or that they made, is left out of the counts they read, so two people can read different numbers and both are right. Nothing about such a complaint is shown in the "Audit log" of the "Safety centre" either, so that nobody reads there who complained.

When the term of a member of the Internal Complaints Committee or the anti-ragging committee ends within thirty days, the office and the principal are told once, "A committee member's term is ending"; the notice opens "Committees and minutes". The morning notice "A case needs you" reaches the office only for a case that it may open.

In the Shalaghar app on your phone a notice about such a case opens it, while there is a connection; "Cases" is under "More" only for somebody with a seat on one of the two committees. You can enter a step with a photograph there. Nothing of a case stays on the phone, and a step without a signal is refused.

## How do I open a matter of discipline and enter its steps?

"Discipline" at `/cases/discipline` lists the matters about students of the college. Only the office and the principal open it, and every opening is recorded with your name. Nobody who is named in a matter can open this page of it, an office account included.

1. Press "Open a matter". Type the student's name or number, press "Find" and choose the "Student". Write "What the student is said to have done", choose "The incident it comes from" if there is one, give "Day it happened" and "Day it reached the office", and press "Open the matter". Nothing is copied from the incident and nothing is written on it.
2. On the matter open "Enter a step", choose "Notice to the student", write it and press "Enter the step". The student is told in the app and replies there; enter a reply on paper as "Student's reply". "Called to a hearing" and "Hearing" follow the same way. The student reads the notice, the call and the day of the hearing, never a "Note".
3. Under "People" press "Add a person" for a witness or the person it was done to. One entered by mistake goes with "Take off the case" and the reason, while no step or order rests on them; the student the matter is about stays. A step that is wrong is not deleted: press "Strike out" and say why.
4. Under "Finding" press "Enter the finding": "Proved", "Not proved" or "Nothing to answer for". "Proved" and "Not proved" need the notice first, and the page tells you when no hearing is entered.
5. After "Proved", "Propose an order": "Warning", "Suspension" with its "First day" and "Last day", "Expulsion" or "Another action" in your own words. The principal decides it.
6. After an order the student may appeal in the app; "Enter the appeal" is for one that came on paper. When the answer comes, choose "The order stands" or "The order does not stand" and press "Enter the result".
7. "Papers to print" gives the notice, the call to a hearing and the order on paper in English, Hindi or Marathi. Each print is recorded with your name. The witnesses' names are left out; a name spelt another way, or half a name in small letters, is not found, so read a paper before you hand it over.

An order changes no attendance, result or seat: each desk makes its own change. The guardian's pages show nothing of a matter. Under "Keep this matter" mark that a court, the police or a council has asked for it to be kept: choose "Who asks" and press "Keep it", once for each of them.

Five years after a matter closes, its words, names, papers and the list of who opened it are deleted in the night. It is then gone from the list, and only the kind, the days, the finding and the action stay for the figures. Nothing is deleted while a request under "Keep this matter" stands, so press "Mark as ended" beside a request only when that court, the police or that council no longer needs the matter. An appeal opens a matter again, and the five years start anew when it closes. The signatures under the code of conduct are not deleted with it.

## How do I keep the code of conduct and see who has signed it?

"Code of conduct" at `/cases/conduct` holds the college's rules in versions. A version cannot be changed or removed once it is saved.

1. Under "Add a version" give the "First day", write "The rules, in words" or add "The rules, as a file", and press "Save the version". From the first day every student is asked to sign it; what they signed before stays signed.
2. Under "Who has signed" choose the "Version" and the "Class" and press "Show".
3. For students who signed on paper, tick them (or "Everybody in this list") under "Mark as signed on paper", give the "Day they signed" and press "Mark as signed". Your name is kept with the mark, and it cannot be taken back.

## How do I keep the stream records?

"Stream records" at `/admin/stream-records` shows what the college's streams ask it to keep for the year: "Labs and the practical record", "Moot courts and law internships", "Teaching practice" and "NSS and NCC", each with its counts. A college whose streams bring none says so, with "Change the streams".

1. "Lab batches" at `/admin/stream-records/lab-batches`: each division is split into batches by roll number, "Most in a batch" (twenty unless you say), named A, B, C…; "Move" a "Student" "To batch". A change made now applies from the date shown; a lab already marked keeps the batches it was marked with. A student of another division who attends a subject again with this one is listed as "{name} (attends it again)" and is moved to a batch like the others, unless the batch meets another of their hours.
2. "The practical record" at `/admin/stream-records/practicals`: each experiment a student performed, its marks and who signed it. The course's teacher writes; the teacher or a lab in-charge signs, and a signed row is final.
3. "Moot courts" at `/admin/stream-records/moot-courts` (law only): "Record a moot court" with "Name of the moot", "Held on" (today or earlier), "Kind", at least two teams ("Team name", "Choose the team's students", "Outcome"), "Result" and "Judges' notes". A moot entered twice or by mistake is removed from the same page. Under the internship figures, "Each student's internship weeks" lists each law student of a first-degree course with their weeks against the Bar Council's minimum for the whole course; a day entered in two internships counts once, and the figures for the year's return count the final year.
4. "Teaching practice", "The NSS unit" and "The NCC unit" open the duty desks at `/duties/teaching-practice`, `/duties/nss` and `/duties/ncc`, where the office may add, correct and (for a posting) cancel practice schools and postings, enrol students, and record and correct activities with their hours.

The year's figures ("Signed", "Waiting to be signed", "Meeting the BCI weeks", "Final-year student teachers with their weeks served", "NSS hours this year", "Camps") are the ones the council returns and the IQAC read. The NSS and NCC counts here are of everyone who was in the unit at any time since 1 June; the unit's own page counts who is "In the unit today", so after a leaving the two differ until the next June.

"Final-year student teachers with their weeks served" reads, for instance, "3 / 8": of the eight final-year student teachers on the college's education programmes, posted or not, three have served the weeks of school internship asked of their own course. "What each course asks", on the "Teaching practice" desk, gives each programme's figure with the paper it comes from: twenty weeks for the B.Ed., the D.El.Ed., the preschool diploma and, for students who entered by 2021, the older four-year B.A. B.Ed. and B.Sc. B.Ed., four for the M.Ed., and eighteen for the Integrated Teacher Education Programme, which also asks six weeks of field work. The B.P.Ed. asks thirty lessons and no weeks, so its students are left out of "3 / 8" and their lessons on record are shown instead. The app tells the course from the programme's name, code and length; where they do not say, or no figure is held, it says so and leaves those students out too. Give the programme its usual name, such as "B.Ed." or "Integrated Teacher Education Programme", to have it judged. A student teacher is in their final year by the year they entered and the programme's length, so keep each seat's entry year right for a repeater or a lateral entrant. A posting's weeks count only once its days have passed: a posting made today for next term adds nothing until those days go by, and nobody needs to confirm attendance. A posting that runs across 1 June gives each year its own days and its own watched lessons, and counts with its lessons planned in the year it starts; a past year's figure stops at its own 31 May. A posting longer than a year is refused as a typing slip; check the year in its dates. A posting that never happened is cancelled on the desk with a reason: it then counts for nothing, here and in a return prepared afterwards. A return already filed stays as it was.

## What does the office read on "The college"?

"The college" at `/principal/college` is the head's dashboard, which the office reads too: "Waiting for your word" (what the regulations leave to the principal, each with "Decide"), "The college at a glance · {date}" ("Faculty present", "Fees received" and "Scholarships disbursed" for the current year, "Hostel occupancy", "Open grievances", "Open incidents", "NAAC predictor", "NIRF estimate"), "Today's lectures by department", "The ten cheapest metrics to move", "Results and outcomes", "Faculty", "Governance", "Placements and alumni", "Money" and "The accreditation file".

1. Read what waits for the principal and prepare it: a late registration, a forwarded condonation, a concession above the limit, a refund other than the rule gives, a hostel expulsion, a grace proposal, a NAAC document.
2. Read the figures; each is one of the other pages' own numbers, computed on read.

No payment is made in the app; the money figures are the college's own records. The principal's decisions are written to the decision log at `/principal/decisions`, which the office reads.
