Roles: WARDEN

# The warden's guide (school and college)

This guide is for the warden of a hostel at a school or college on Shalaghar: the person who takes the roll call, decides leave, keeps the gate, gives beds, puts up the mess menu and records what happens in the hostel. You start at `/hostel`, the "Hostel" page. The bar carries "Hostel", "Roll call", "Leave" and "Rooms". The "More" menu holds "Tonight", "Visitors" and "Global feed" under "Day to day", and "Expulsions", "Mess menu", "Incidents", "Account", "Leave" and "Staff attendance" under "Running things". At a college the menu adds "Squad, rooms and numbers" and "No-dues". The hostel pages are in the menu only when the school has the Hostel module on. The principal reads these pages but cannot write on them. At a college the pages say "college" and "student" where this guide, quoting a school's pages, says "school" and "pupil".

## What does the Hostel page show?

Open `/hostel` ("Hostel"): "Tonight's roll call, who is out, what waits for you, and who was absent." The tiles count "Boarders", "Out on leave", "Leave to decide" and "Visitors today". Each hostel shows "{occupied} of {beds} beds taken" and either "{slot} roll call taken by {name}." or "{slot} roll call not taken yet." with "Take the roll call". "Absent at the last roll call" lists each boarder with "room {room}". If the office has made no hostel yet, the page reads "The school office has not made a hostel yet."

## How do I take the roll call?

Open `/hostel/rollcall` ("Roll call", or "Take the roll call" on the home page). "Everyone is ticked present; a boarder out on approved leave is ticked on leave. Mark who is absent and save once: their guardians are told at once."

1. Choose the "Hostel" and the "Roll call" ("Morning" or "Night") and press "Open".
2. On the sheet "{hostel}: {slot} roll call, {date}", each boarder ("room {room}, bed {bed}") has "Present", "On leave" and "Absent"; mark who is absent. At a college, a boarder who went out and is past the time to be back opens as "Absent", with "Was due back {time} and has not been signed in. Sign them back in under Leave if they are here."
3. Press "Save the roll call". The toast reads "Roll call saved: {present} present, {onLeave} on leave, {absent} absent."

A sheet already taken reads "Taken {at} by {name}." and cannot be taken twice; "A roll call is for today, or last night's sent this morning." The office alone can correct a roll call once it is taken, under "Correct this roll call" with "Why it is being corrected". Each absent boarder's family is told "{name} was marked absent at tonight's roll call at {hostel}. The warden is looking into it."

## How do I decide leave and keep the gate?

Open `/hostel/leave` ("Leave"): "Asks waiting for a guardian, asks ready for you to decide, and approved leave to sign out and back in at the gate. A late return is told to the office and the family." Switch between "Open", "Today" and "All". Each ask shows its kind ("Home", "In town", "Medical" or at a college "Night out"), "{from} to {to}", and "consent from {name}". At a college "All" shows the newest leave first, a hundred to a page, with "{from} to {to} of {total}, newest first." and "Older" and "Newer"; "Still open" leaves out approved leave nobody used once its last day has passed.

1. An ask "Waiting for a guardian" shows "Waiting for a guardian's consent"; a boarder under eighteen needs that first.
2. On an ask "Waiting for the warden", write "A note (optional)" and press "Approve" or "Decline"; the toast reads "Leave approved; the family is told." or "Leave declined; the family is told."
3. When an approved boarder goes, press "Sign out at the gate" ("{name} signed out."); when they return, "Sign back in" ("{name} is back." or "{name} is back, late: the office and the family are told.").

Open `/hostel/night` ("Tonight"), "Tonight at the gate": "Who is away tonight and by when each is due back: the leave's end, or for an outing at a college the hostel's curfew." "The night before", "Tonight" and "The night after" move the night; each boarder reads "Due back by {time}" (or "Due back by the curfew, {time}") with the state "Not gone out", "Out", "Not back yet", "Back" or "Back late" (at a college a boarder who never came back stays at the top as "Not back yet" on every later day, until signed back in), and the same "Sign out at the gate" and "Sign back in". "The hostels' rules" shows "Curfew {time}" and "Night-outs allowed" or "No night-outs"; "A school's hostel keeps no curfew: a return is late only after the leave's end."

## How do I give a bed, add a room and read a health card?

Open `/hostel/rooms` ("Rooms"): "Who sleeps where, a free bed for a pupil, a bed given up. The office makes the houses; the office and the warden make rooms and allot beds."

1. Under "Give a pupil a bed", choose the "Pupil", the "Bed" ("{hostel}: room {room}, bed {bed}") and "From", and press "Give the bed"; the toast reads "{name} has room {room}, bed {bed}." "Only pupils without a bed are listed, and only free beds. The hostel fee is charged under Fees."
   At a college the page says "Give a student a bed" and "Student", and names a bed "Room {room}, bed {bed} · {hostel}". Each name carries the gender in the student's record, or "gender not on record". A recorded man or woman is not given a bed in a hostel for the other: the office corrects the record first if it is wrong. Where no gender is on record, the student is transgender and the hostel is for one, or the hostel is for boys and girls, the page shows both facts and gives the bed only after you tick "Yes, I have looked at both. Give this bed." The same holds when a boarder is moved to another hostel. Where more than 2,000 students have no bed, "Find a student by name" reaches the rest.
   A boarder out on leave is marked "On leave". At a college one still out past the time to be back is marked "was due back {at} and has not been signed in" instead, as on the roll call.
2. To end a stay, set the "Last day" on the boarder and press "Give up the bed" ("{name}'s bed is given up.").
3. Under each hostel, add a room with "Room number", "Floor", "Beds" and "Kind of room" ("Dormitory", "Shared room", "Single room" or "Sick bay"), and press "Add the room".

"A new hostel" (its name, who boards, "Places" and the "Warden in charge") is the office's form, not the warden's. Each boarder has a "Health card" link to `/hostel/health/{id}`, "Health and emergency card": "What a warden needs at night. Opening it is recorded, and the family sees that you read it." It shows "Blood group", "Allergies", "Conditions", "Medicines", "Food", "Doctor" and "People to call"; "The family and the office have not filled in this card yet." when empty. The fees a boarder pays are not on these pages: the fees module demands the hostel fee and the office's ledger records it.

## How do I sign a visitor in?

Open `/hostel/visitors` ("Visitors"): "Who came to see which boarder, when they came and went, and who let them in."

1. Under "A visitor at the gate", choose "To see", give the "Visitor's name", "Relation" and a "Note", and press "Sign in" ("{name} signed in.").
2. When they leave, press "Sign them out" ("Signed out.").
3. Pick a "Day" and press "Open" to read an earlier day's book; each line says "in {at}", "out {at}" and "let in by {name}".

## How do I put up the mess menu and mark who ate?

Open `/hostel/menu` ("Mess menu"): "Each hostel's week of meals, Monday to Sunday. A meal left empty is not served. Boarders and families read today's."

1. For each hostel, fill in "Breakfast", "Lunch", "Snacks" and "Dinner" for "Monday" to "Sunday" and press "Save the menu".
2. Where the office has ticked "Mark who eats at each meal" for a hostel, "Who ate today ({date})" lists the boarders by meal; tick them and press "Save who ate" ("Saved for {count} boarders.").

A hostel without mess attendance refuses the sheet: "This hostel does not keep mess attendance."

## How do I record an incident?

Open `/hostel/incidents` ("Incidents"): "What happened in the hostel, written in the school's incident log with the hostel's tag. The family is told as the log tells them; the office follows up and closes it there."

1. Under "Record an incident", choose the "Pupil", "What kind" and "How serious", write it "In a line", say "What happened" and "What was done", and tick "Tell the family now" if they should hear at once.
2. Press "Record it". The toast reads "Recorded in the school's incident log."

The list shows each incident with its hostel, kind, seriousness, time, "open" or "closed" and "by {name}". Closing it is the office's, in the school's incident log.

## How do I propose an expulsion?

Open `/hostel/expulsions` ("Expulsions"), "Hostel expulsions": "A proposal to end a boarder's place: the warden or the office proposes it with the reason, the incident it rests on and the day it takes effect; only the principal decides. An approval ends the place on that day and tells the student and the family."

1. Under "Propose an expulsion", choose the "Boarder", "The incident it rests on" (or "No incident"), "Takes effect on" and write "The reason".
2. Press "Send to the principal". The toast reads "Proposed. The principal is told."

Each proposal reads "{hostel} {room} · from {date} · proposed by {name}"; "Withdraw" takes back one that is still asked. "Approve" and "Refuse" are the principal's buttons.

## How do I record that I am in, and apply for leave?

Open `/account/attendance` ("Staff attendance"), the "My attendance" page, and press "I'm in" under "Today"; the toast reads "Checked in. Have a good day." or "Checked in — after {time}, so it is marked late." Open `/account/leave` ("Leave"): "Ask to be away. The office answers, and you see its answer here." Press "Apply for leave", set "First day away", "Last day away" and the "Kind of leave", write "Why" and press "Send to the office"; "Withdraw this request" takes back a waiting one. "Leave this year" shows your balance.

## How do I answer a point the office has named me on?

At a college, a council, the university or a visiting team asks things of the college, and the office may name you to answer one. You get a notice, and the point stands at `/staff/points` ("Points I answer"), in the menu under your name. You see the point, its last day and the letter it stands under, and no other letter.

1. Press "Open the letter" to read it.
2. Write under "Your reply" and, if a paper goes with it, choose one PDF or picture under "Paper with your reply".
3. Press "Save my reply". You can change it until the office has sent it.

The office sends your reply and marks the day; you send nothing to the council yourself. When the office names another person, or the point is closed, it leaves your page. In the Shalaghar app on your phone the same points are under "More", "Points I answer"; there "Attach" takes a PDF, or a photograph you have already taken.

## How do I complain of harassment or ragging?

At a college, open `/staff/voice` ("Raise a complaint"), in the menu under your name. A new complaint needs the IQAC module; a case already open stays on the page without it.

1. Choose "What it is about". Under "When did it happen?" give the day if you know it, and write "What happened, and what you would like done". Add a document if you have one.
2. Under "Is it about one of these people?" tick everybody it is about, or "None of these". The list holds the principal, the members of that committee and the office. Whoever you tick cannot open the case and is not told of it. Type anybody else's name, one on each line.
3. Press "Send to the committee".

For harassment, the person you complain about is later given a copy of your words and learns who wrote them. The rules ask for this, so your name cannot be hidden. For ragging it is the other way: the college must protect the identity of whoever reports it. Only those at the college who read the complaint see who you are, and the person you complain about is told what they are said to have done, in the committee's own words and without your name. If you tick everybody who could read the complaint, nobody at the college reads it, and the page says whom to go to outside. It says the same where nobody else at the college could open it yet.

"My cases" on the same page shows each step with its date, the days to know, what the committee found, what the college decided and, while it is open, a box to appeal. It shows no witness, and what others wrote only where it is for you: what an order about you means, the result of your own appeal and, where you are complained of for ragging, what the committee says you are said to have done. If a complaint is about you, its case appears there once your copy has been sent, and a notice tells you to look; write "Your answer" there, once. If the page asks you to "Say whom it is about", the committee does not see your complaint until you have answered.

In the Shalaghar app on your phone the same page is under "More", "Raise a complaint", with a photograph or a file. What you write is not kept on the phone, and without a signal it is not sent.

## Where are my account, the feed and Vidura?

`/account` ("Account") has "Sign-in and schools", "Preferences" ("Notifications", "Language", "Appearance and reading") and "Devices", with "Sign out" at the foot; its "Leave" card opens `/account/leave`, and "My payslips" appears when the school has the Payroll module on. `/bulletin/global` ("Global feed") shows the posts every school has chosen to share.

Vidura is Shalaghar's assistant. Its one way in is the round button at the bottom right of every page, labelled "Ask Vidura" for screen readers; on a phone-width screen it sits above the bottom bar, and above the page's own round quick-action button where one is shown. The button is there only while Shalaghar's operator has Vidura switched on for the platform and for your school; the office does not switch it. There is no menu entry for Vidura, and opening `/assistant` takes you back to the page you came from with its drawer open.

Pressing the button opens Vidura's drawer. On a computer it docks at the right of the window and the page stays usable beside it, so you can follow the steps while you read them, and it stays open as you move between pages. On a phone it opens as a sheet from the bottom of the screen, and following a link from inside it closes it. Escape closes it, and so does "Close Vidura" (the cross).

For you it answers how to use Shalaghar, which page to open and the steps to take there, and your own records; topic questions from the books are for pupils, teachers, faculty and heads of department. It is not a general chatbot: anything else gets one sentence saying what it is for. Vidura knows the page it opened beside: "How do I use this page?" or "how do I do this here?" is answered from that page's own help and your own figures shown there. Under "My records", or when Vidura picks it, it answers counts from the hostel's own pages (boarders, beds occupied, leave requests open, visitors today), from the platform's own figures and never a list of boarders, and under "Sources" it links the post it read.

1. Type in "Your question" and press "Ask". Do not type names, phone numbers or anyone's details. An empty conversation shows "What Vidura is for" and, under "Try asking", three questions for your role and the page you are on (on a page other than your home the first is "How do I use this page?"); pressing one asks it.
2. To send one question a particular way, choose under "Mode for your next question": "Vidura picks" (the default), "Using Shalaghar" (how the platform works, which page and which steps) or "My records" (your own figures, counts and links, read from the pages you already see). The pick sends only your next question that way, then Vidura picks again, and no pick gets past a refusal. Each answer wears a small label naming the mode it was answered in.
3. Answer "Was this helpful?" with "Yes" or "No".
4. "New conversation" starts afresh. "Your conversations" lists the conversations of the last thirty days inside the drawer: press one to re-read it and ask more in it, "Delete this conversation" removes one sooner, and "Back to the conversation" returns.

Answers are set out with headings, numbered steps, bold for what matters, and a small table when your own figures have several rows. A definition is short (about sixty words) and a how-to gives numbered steps (up to about 250 words). If an answer stops at its length limit it says "The answer stopped at its length limit." and "Go on" continues it; "Go on" counts as one of your questions for the day, and an answer can be continued at most twice. Each person has twenty questions a day, a conversation remembers what was said in it only, and each conversation is deleted thirty days after it was last used.

Your menu has no "Messages", so when Vidura cannot answer it offers no button to write to a person at the school.

## At a college

### How do I decide students' complaints as a member of the grievance committee?

The office adds you with a last day, and the principal confirms you. From then until your last day "Students' complaints" at `/iqac/grievances/committee` is in your menu, on the web and in the app. It lists the students' complaints but those of harassment and ragging. One that is about you is never listed, nor one whose student has not said yet whom it is about; where the student kept their name back you read "Name withheld".

On a complaint you read the student's words and papers and the college's comments, which are due within fifteen days. Three days before the day of the decision, and once more when it is past, the members who can decide it are told. You can press "Ask the student a question" or "Fix a hearing", which tells the student, the office and the other members of the day. After the hearing use "Enter a hearing that was held" and tick the members who sat. "Make the committee's report" then decides the complaint, within fifteen working days of its filing; it needs at least three members who sat, a student member not counted. While fewer than three can sit on a complaint, the office and the principal decide it and the page tells you so. The student reads the report at once and may appeal within fifteen days. If the student has left the college, send them a copy and then use "Enter that the student has a copy".

### What does a seat on the Internal Complaints Committee or the anti-ragging committee open?

The office adds a member with a last day and the principal confirms them; you are then told by a notice, which opens `/admin/committees` ("Committees and minutes"). That page shows you your own committee: its members, its meetings and their minutes. Record a meeting with "Date", the "Minutes" file and "Action taken", and press "Save the meeting"; "Change this meeting" puts one right; a new "Minutes" file takes the place of the old one, which is deleted for good, so the page asks first. Only the confirmed members write and read these; the principal also reads the anti-ragging committee's. Your seat closes the day after your last day, or the minute the office marks you as having left.

### How do I work on a case before a committee I sit on?

"Cases" at `/cases` is in your menu while you are a confirmed member of the Internal Complaints Committee or the anti-ragging committee. It lists your own committee's cases by a reference of eight letters and digits, with the state, the next legal day ("Due by {date}" or "Late: it was due by {date}") and "Waits for you" where you decide a proposal. No name stands in the list. Press the reference to open a case: the page says "Your opening is recorded", since the head of the college and the presiding officer read "Who has looked in". A case that names you is not on your list, and a case opens to you no more from the minute you leave the committee. Papers open one at a time, and each opening is recorded too. On a case you "Enter a step" with its day, "Enter a hearing" with who of the committee was there, members entered by name among them, "Enter the finding" after the inquiry has ended, "Propose an action", and enter an appeal and its result; a wrong step is struck out with the reason and stays to be read. If you are too close to a case, open "Step aside from this case": it closes to you at once, and this is not taken back.

"Papers to print" on a case lists what can be printed now, each in English, Hindi and Marathi: the copy of the complaint for the other side (in a case of ragging the committee's own words in its place, without the name of whoever reported it), the notice of a hearing, the cover of the committee's report, the show-cause notice, an order and, where ragging was not upheld, the reply to whoever complained. A paper appears once what it says is entered. Each print is recorded with your name, like any opening. The witnesses' names are left out; a name spelt another way, or half a name in small letters, is not found, so read a paper before you hand it over. "Figures of the year" on "Cases" (`/cases/report`) shows your own committee's numbers for a year: received, decided, pending for more than 90 days, awareness programmes, and the actions ordered. "Print the sheet" gives them on paper, with numbers and no person. A case that names you is in none of them, and the page always says so.

In the Shalaghar app on your phone, "More", "Cases" opens the same cases with a connection. There you read a case, enter a step or a hearing with a photograph from the camera, take off a person entered by mistake, let a member in, step aside and, where it is yours, decide. Nothing of a case stays on the phone, a step without a signal is refused, and the phone blocks a picture of the screen where it can. A photograph opens in the app and any other paper on the web; the finding, a proposal, an appeal, adding a person, striking out a step and printing are on the web too.

### How do I keep the hostel's safety checks?

Open "Safety register" at `/admin/safety-register` in the menu, or press "Write a hostel check" on the Hostel page. Choose the hostel and the day, say what was checked, and give each fault a line: the fan, the roof, the balcony, the window or the stairs, where it is and what is wrong. Leave the lines empty if nothing was wrong. Once saved, the check opens with more lines, should they not be enough. When a fault is put right, open the check, write the day under "Put right on" and save: the check is done with the last one. A theft, a fire or damage in a hostel goes under "Write an entry". A student who was hurt is written in the incidents, and no student's name belongs in this register.

### How do I log a squad round and move a boarder?

Open `/hostel/squad` ("Squad, rooms and numbers"): "The anti-ragging squad's rounds, a boarder's move to another bed, and the year's numbers for NAAC criterion 5." At a school the page says "For colleges". Tiles show "Occupancy" ("{occupied} of {beds} beds"), "Boarders in {year}", "Hostel incidents", "Squad rounds" ("{n} found something") and "Late returns". Where the college keeps more than one academic year, press a year above the tiles: a past year shows "Beds held on {day}", 31 December of that year; how many beds there were is not kept. The rounds listed below the tiles are the newest of every year.

1. Under "Anti-ragging squad rounds", choose "Where" (a hostel, the campus, the canteen, a bus stop, a private hostel or another place), set "When" (a day and a time), list "Who went", and press "Log a round" ("The round is logged."). If something was found, write it under "What was seen" and tick "The round found something the committee must take up": the office, the principal and the anti-ragging committee are told at once. The note is read by the office, the principal, the anti-ragging committee and whoever wrote it: on a round somebody else logged you see that it found something, not what was written. "Correct" on a round you logged puts a mistake right.
2. Under "Move a boarder", choose the "Boarder", the "Room" and the "Bed" and press "Move".

A college's hostel keeps a curfew and may allow night-outs, which the "Tonight" page applies at the gate; "Night out" is a kind of leave a boarder can ask for only where the hostel allows it.

### How do I clear the hostel's line of a no-dues?

Open `/accounts/no-dues` ("No-dues"): "Before an exam form, on leaving the hostel and on leaving the college, every desk says the student owes it nothing. Each desk clears its own line; a new due reopens it."

1. Choose the event: "Exam form", "Leaving the hostel" or "Leaving the college".
2. Open a student from "Still open for {event}"; the table shows each "Desk" with "Owed", "Items out" and "Status".
3. On the "Hostel" line, write a "Note" if something is still owed, and press "Clear this line".

Only the hostel's line is yours; "Accounts", "Library" and "Laboratory" are those desks'. When every line is cleared the page reads "Every desk has cleared."
