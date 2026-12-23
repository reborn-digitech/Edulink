Roles: LIBRARIAN

# The librarian's guide (school and college)

This guide is for the librarian of a school or college on Shalaghar: the person at the desk who lends and takes back books, keeps the catalogue, writes and waives fines, and counts the shelves. You start at `/library`, the "Library" desk. The bar carries "Library", "Catalogue", "Overdue" and "Reservations". The "More" menu holds "Fines", "Reading room" and "Global feed" under "Day to day", and "Stock-take", "Reports", "Account", "Leave" and "Staff attendance" under "Running things". At a college the menu adds "The college library" and "No-dues". The desk pages are in the menu only when the school has the Library module on; the home page says so when it is off. The principal reads these pages but cannot write on them. At a college the pages say "college" and "student" where this guide, quoting a school's pages, says "school" and "pupil".

## How do I lend a book and take one back?

Open `/library` ("Library"). The tiles count "Overdue", "Ready to collect", "Waiting in the queue" and "Fines due". The header reads "Scan or type a book's number to lend it or take it back. A late book writes its fine; a book someone reserved is held for them."

1. Under "Scan or type a code", type the "Code" ("A book's accession number, a library card, or an ISBN.") and press "Find".
2. A copy on loan shows "with {name}, due {date}" and "Take it back"; press it to return the book.
3. A copy on the shelf shows "Lend to whom? Type a name, a pupil code or a card"; press "Find the person", then "Lend" next to the borrower. Each person shows "holds {count} of {limit}" and "owes {amount}"; the button is disabled for somebody at their limit.
4. Under "Take a book back", scan or type "the accession number of a book coming back" when you do not need the lookup.

The toast reads "Lent "{title}" to {name}, due back on {due}.", ""{title}" is back on the shelf.", ""{title}" is back, late: its fine is written." or ""{title}" is back and held for {name}, first in the queue." A code that finds a book opens the book (with "{count} of {of} on the shelf"); one that finds a person opens their member page. "Nothing in the library has the code {code}." means a mistyped code.

## How do I add books to the catalogue?

Open `/library/catalogue` ("Catalogue"): "Every book the library holds, its copies on the shelf, and the queue for it." Use "Search the catalogue" to find a title; each shows "{count} of {of} on the shelf" and "{count} waiting".

1. Under "Add a book", fill in "Title", "Author", "ISBN" ("Ten or thirteen digits, as printed; leave empty if it has none."), "Publisher", "Year", "Subject", "Language", "Kind of book" and "Rack".
2. Give the "Accession numbers of the copies" ("For example B-0101 B-0102.") and press "Add the book". The toast reads "Added "{title}"."
3. For many books at once, under "Import from a spreadsheet" paste "The rows, header first" (title, author, isbn, copies, accession, and the rest if you have them) and press "Import"; the result reads "{titles} new books, {matched} already here, {copies} copies added, {skipped} rows skipped."

A second import of the same sheet adds nothing, and an ISBN already in the catalogue is refused with "The library already has a book with this ISBN. Add a copy to it instead."

## How do I correct a book, its copies and its queue?

Open a title from the catalogue or the desk (`/library/titles/{id}`). "Copies" lists each accession number with its state ("On the shelf", "On loan", "Lost", "Withdrawn", "Being mended"), "held for {name}" or "seen in the stock-take".

1. Change a copy's "State of the copy" and press "Set"; "Add a copy" adds another accession number.
2. Under "Correct the book", change the fields and press "Save the book".
3. For a periodical, under "Subscription and volumes" set "How often it comes", "Subscribed from" and "Subscribed until" and press "Save the subscription"; record each arrival with "Volume", "Issue" and "Received on" and "Record the volume".

"The queue" lists who is waiting for the book in order, or "Nobody is waiting for this book."

## How do I renew a loan or write a fine?

Open a borrower from the desk (`/library/members/{id}`). The header shows "holds {count} of {limit}" and "owes {amount}".

1. Under "On loan", press "Renew" on a loan; the toast reads "Renewed: due back on {due}."
2. Under "A fine for damage or a lost book", choose "Which book", "For" ("Damage" or "Lost book") and the "Amount in rupees", and press "Write the fine". "A lost book ends the loan and the copy is marked lost. A pupil's fine goes on the fee account where the school has chosen a fee head for fines."
3. Under "Fines", write "Why waive it?" and press "Waive" to let a fine go.

A fine shows "on the fee account" or "paid at the school office". "Record as paid" is the office's button, not the desk's: a counter payment is recorded by the office. "Reservations" lists the borrower's places in queues; "Leave the queue" drops one.

## How do I chase overdue books and keep the queues?

Open `/library/overdue` ("Overdue"): "Loans past their due day, the oldest first.", with "{count} overdue" and "{days} days late" on each. Under "Tell the borrowers", press "Send the notices": "Each borrower, and a pupil's guardians, is told once a day through the app's notices." The result reads "{sent} told now; {already} already told today." One press tells 500 borrowers at most; when more are left it says how many, and a second press tells the next ones. A list longer than 500 goes on over "Next". Open `/library/reservations` ("Reservations"): "Ready ones first: their copy waits at the desk for the person named. Then each book's queue in the order it was placed." A ready one reads "ready at the desk ({accession})"; "Leave the queue" removes a reservation.

## How do I read the fines?

Open `/library/fines` ("Fines"). The header reads "Fines still due: {amount}." Switch between "Show only those due" and "Show every fine"; each fine shows its amount, its reason, "Due", "Paid" or "Waived", and "on the fee account" or "paid at the school office". A fine on the fee account is paid with the fees; "Shalaghar never takes the money."

## How do I count the shelves?

Open `/library/stocktake` ("Stock-take"): "Start a stock-take, scan each book on the shelves, and read what has not been seen. Books out on loan are not looked for."

1. Press "Start a stock-take"; the page reads "Stock-take running since {since}" with tiles "Copies to find", "Seen" and "Not seen yet".
2. Scan or type each "Accession number" and press "Mark seen"; the toast reads "{accession} seen: {seen} of {total}."
3. Read "Not seen yet" (each with "rack {rack}") and press "Finish the stock-take" when done: "The stock-take is finished: {seen} of {total} seen."

## What do the reports and the reading room show?

Open `/library/reports` ("Reports"): tiles "Books", "Copies", "On loan", "Overdue", "Borrowers" and "Fines due" (at a college "Books" counts the titles with a copy on the books and the periodicals, and "Borrowers" those still at the college), then "Loans each month" (the last twelve months), "Borrowed most" ("lent {count} times") and "Overdue by class". Open `/library/reading-room` ("Reading room"): "Sign readers in and out at the desk; the day's register is below." At a college, a reader who forgot to sign out on an earlier day is signed in as usual and the page says which day is still open: show that day, write the time under "Left at" and press "Sign out".

1. Under "Sign a reader in or out", type the "Library card or student code" and press "Sign in" or "Sign out"; "A reader already inside is not signed in twice."
2. Pick a "Day" and press "Show the day" for an earlier register.

Tiles count "Readers", "Students", "Staff", "Inside now", "Not signed out", "Average stay" and "Busiest hour"; the "Register for {day}" table has "Reader", "In", "Out", "Minutes" (a dash where a reader of an earlier day was never signed out) and a "Sign out" column with "Sign {name} out".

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

For you it answers how to use Shalaghar, which page to open and the steps to take there, and your own records; topic questions from the books are for pupils, teachers, faculty and heads of department. It is not a general chatbot: anything else gets one sentence saying what it is for. Vidura knows the page it opened beside: "How do I use this page?" or "how do I do this here?" is answered from that page's own help and your own figures shown there. Under "My records", or when Vidura picks it, it answers counts from the desk's own pages (books overdue, reservations waiting, fines due, copies on loan), from the platform's own figures and never a list of borrowers, and under "Sources" it links the post it read.

1. Type in "Your question" and press "Ask". Do not type names, phone numbers or anyone's details. An empty conversation shows "What Vidura is for" and, under "Try asking", three questions for your role and the page you are on (on a page other than your home the first is "How do I use this page?"); pressing one asks it.
2. To send one question a particular way, choose under "Mode for your next question": "Vidura picks" (the default), "Using Shalaghar" (how the platform works, which page and which steps) or "My records" (your own figures, counts and links, read from the pages you already see). The pick sends only your next question that way, then Vidura picks again, and no pick gets past a refusal. Each answer wears a small label naming the mode it was answered in.
3. Answer "Was this helpful?" with "Yes" or "No".
4. "New conversation" starts afresh. "Your conversations" lists the conversations of the last thirty days inside the drawer: press one to re-read it and ask more in it, "Delete this conversation" removes one sooner, and "Back to the conversation" returns.

Answers are set out with headings, numbered steps, bold for what matters, and a small table when your own figures have several rows. A definition is short (about sixty words) and a how-to gives numbered steps (up to about 250 words). If an answer stops at its length limit it says "The answer stopped at its length limit." and "Go on" continues it; "Go on" counts as one of your questions for the day, and an answer can be continued at most twice. Each person has twenty questions a day, a conversation remembers what was said in it only, and each conversation is deleted thirty days after it was last used.

Your menu has no "Messages", so when Vidura cannot answer it offers no button to write to a person at the school.

## At a college

### What does a seat on the Internal Complaints Committee or the anti-ragging committee open?

The office adds a member with a last day and the principal confirms them; you are then told by a notice, which opens `/admin/committees` ("Committees and minutes"). That page shows you your own committee: its members, its meetings and their minutes. Record a meeting with "Date", the "Minutes" file and "Action taken", and press "Save the meeting"; "Change this meeting" puts one right; a new "Minutes" file takes the place of the old one, which is deleted for good, so the page asks first. Only the confirmed members write and read these; the principal also reads the anti-ragging committee's. Your seat closes the day after your last day, or the minute the office marks you as having left.

### How do I work on a case before a committee I sit on?

"Cases" at `/cases` is in your menu while you are a confirmed member of the Internal Complaints Committee or the anti-ragging committee. It lists your own committee's cases by a reference of eight letters and digits, with the state, the next legal day ("Due by {date}" or "Late: it was due by {date}") and "Waits for you" where you decide a proposal. No name stands in the list. Press the reference to open a case: the page says "Your opening is recorded", since the head of the college and the presiding officer read "Who has looked in". A case that names you is not on your list, and a case opens to you no more from the minute you leave the committee. Papers open one at a time, and each opening is recorded too. On a case you "Enter a step" with its day, "Enter a hearing" with who of the committee was there, members entered by name among them, "Enter the finding" after the inquiry has ended, "Propose an action", and enter an appeal and its result; a wrong step is struck out with the reason and stays to be read. If you are too close to a case, open "Step aside from this case": it closes to you at once, and this is not taken back.

"Papers to print" on a case lists what can be printed now, each in English, Hindi and Marathi: the copy of the complaint for the other side (in a case of ragging the committee's own words in its place, without the name of whoever reported it), the notice of a hearing, the cover of the committee's report, the show-cause notice, an order and, where ragging was not upheld, the reply to whoever complained. A paper appears once what it says is entered. Each print is recorded with your name, like any opening. The witnesses' names are left out; a name spelt another way, or half a name in small letters, is not found, so read a paper before you hand it over. "Figures of the year" on "Cases" (`/cases/report`) shows your own committee's numbers for a year: received, decided, pending for more than 90 days, awareness programmes, and the actions ordered. "Print the sheet" gives them on paper, with numbers and no person. A case that names you is in none of them, and the page always says so.

In the Shalaghar app on your phone, "More", "Cases" opens the same cases with a connection. There you read a case, enter a step or a hearing with a photograph from the camera, take off a person entered by mistake, let a member in, step aside and, where it is yours, decide. Nothing of a case stays on the phone, a step without a signal is refused, and the phone blocks a picture of the screen where it can. A photograph opens in the app and any other paper on the web; the finding, a proposal, an appeal, adding a person, striking out a step and printing are on the web too.

### How do I keep the e-resources and the ISBN list?

Open `/library/college` ("The college library"): "E-resources and their use, a publisher's ISBN list, and this year's numbers for NAAC criterion 4." At a school the page says "For colleges". Tiles show "Titles", "Periodicals", "E-resources" ("opened {n} times"), "Loans in {year}" ("{n} per student") and "Library spend this year" (the lines of the purchase bills headed books, journals and e-resources; "Not recorded" until the office has given the year's bills their heads). Where the college keeps more than one academic year, press a year above the tiles: its loans are divided by that year's students, and what is only known for today reads "Not kept for past years".

1. Under "E-resources", give the "E-resource" name, its "Link" (it must start with https://) and "Kind" ("N-LIST", "DELNET", "E-journal", "E-book", "Database" or "Other") and press "Add". Students and staff open each in a new tab, and the table counts "Opened".
2. Under "A publisher's ISBN list", paste "One book a line" ("ISBN, title, author, publisher, year.") and press "Import": "{added} titles added, {already} already in the catalogue.", and names the ISBNs that fail their check digit. Copies are then added at the desk as the books arrive.

### How do I clear the library's line of a no-dues?

Open `/accounts/no-dues` ("No-dues"): "Before an exam form, on leaving the hostel and on leaving the college, every desk says the student owes it nothing. Each desk clears its own line; a new due reopens it."

1. Choose the event: "Exam form", "Leaving the hostel" or "Leaving the college".
2. Open a student from "Still open for {event}"; the table shows each "Desk" with "Owed", "Items out" and "Status".
3. On the "Library" line, write a "Note" if a book is still out or a fine still due, and press "Clear this line".

Only the library's line is yours; the "Accounts", "Hostel" and "Laboratory" lines are those desks'. When every line is cleared the page reads "Every desk has cleared."; "Everyone is clear" means no active student has an open line for that event.
