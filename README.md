# Pendy

**Say what you're avoiding. Pendy starts doing it, and remembers the rest for you.**

Built for the Sarvam Year-End Hackathon, track **Stop Procrastinating**: *"Build an agent that gets everyday tasks done for you."*

- Live link: https://pendy.onrender.com (anyone can look around; the AI needs the invite link)
- Demo video: _coming soon_

![Pendy's front page: one box that asks what you are avoiding](docs/pendy-home.png)

![Pendy with two tasks ready to send and two that only the person can do](docs/pendy-ready.png)

## The idea

A to-do list is a tidy place to procrastinate. It stores the work and hands it straight back. Pendy takes the work instead:

1. **You talk.** One page, one box. Say or type everything you're putting off, in any of 11 languages, mixed if you like.
2. **It sorts.** Each task lands in one of two groups: *Pendy can do these*, or *Only you can do these*.
3. **You tick, it works.** Ticking a purple box hands the task to the agent. It plans, asks for at most three missing facts, writes, checks its own work and gets the message ready. Close the tab if you like; it carries on.
4. **It remembers.** Pendy sends a notification when something is ready and when a task is due, with the page closed. "Done" and "In 1 hour" work right on the notification.
5. **You press send.** Pendy never sends, submits or pays for you.

## First, a proper to-do list

All of this works without AI, without an account and without spending a credit:

- **Add** one task or a pasted list with *Just add it*. "Call Ravi tomorrow" gets tomorrow's date.
- **Edit** the name, due date, reminder, notes and steps. Star what matters and it stays on top.
- **Repeat** daily, on weekdays, weekly or monthly. Tick it off and the next one appears.
- **See** everything, just today, this week or what's done, and search names, notes and steps.
- **Undo** any tick or removal.
- **Save a copy** of the list as a file and load it on another device.

Sarvam makes the same list quicker: say "water the tulsi daily, call Amma every Sunday" in any of the 11 languages and the dates and repeats are filled in, or press *Break it down for me* and 105B writes the steps.

## What happens to each kind of task

| You said | Pendy does | You do |
|---|---|---|
| "Split the Goa bill of 18,600 between four of us" | Works out 4,650 each in code, not by guessing, and prepares a WhatsApp message | Pick the chat, press send |
| "Leave letter to my HOD for 2 and 3 January" | Asks your name and class, writes the email, has a second model check the facts | Read it once, send it |
| "வீட்டு ஓனருக்கு தண்ணீர் குழாய் ஒழுகுதுன்னு மெசேஜ் அனுப்பணும்" | Writes the message in Tamil | Send it |
| "Pay the hostel fee by Friday" | Keeps the date, gives one tiny first step, nudges you the evening before | Pay it |
| A job post (link, text, screenshot or PDF) | Finds the deadline, checks each rule against your resume, drafts the application, plans your prep | Attach your resume, send it |

**When something is ready**, *Check and send* walks you through the last few minutes, where most tasks die: fill any blank Pendy refused to make up, read or hear it once, understand it in your own language if it had to be in English, then open your own email or WhatsApp with everything filled in.

**When you can't start** something only you can do, Pendy asks why and helps with that reason: a first step so small it's silly, a ten-minute session with a spoken check-in, a checklist it writes for you, or an exact time and place with a reminder.

## Keeping it honest

- **Deadlines and repeats are never guessed.** One counts only if its words are in what you said, and plain days ("by Friday", "வெள்ளிக்கிழமைக்குள்ள", "शुक्रवार तक") are worked out in code.
- **Facts are never invented.** What Pendy doesn't know, it asks or leaves as a visible blank that you must fill before sending.
- **Addresses must come from you.** An email address or link is used only if it appears in what you gave Pendy.
- **A second model checks letters, emails and long messages** against your own words. Anything that doesn't match is listed next to the draft.

## Which Sarvam product does what

Every product below backs something you can see. There are no dummy calls.

| Feature | Sarvam product | Where in code |
|---|---|---|
| The agent (tool calling), sorting what you said, breaking a task into steps, reading job posts, lessons, tiny steps | **Sarvam 105B** | `backend/app/agent.py`, `backend/app/brain.py` |
| Reminder lines, pep talk and the optional spoken briefings | **Sarvam 105B conversations** | `brain.reminder_line` |
| Speaking your tasks, answers and check-ins | **Saaras** (speech to text) | `sarvam.speech_to_text` |
| Hearing a message before you send it, spoken reminders | **Bulbul** (text to speech) | `sarvam.text_to_speech` |
| Adding a line to a draft by voice, cleaned up | **Dictate** | `sarvam.dictate` |
| "Understand it in தமிழ்" on a draft, and the agent's translate tool | **Sarvam Translate** | `sarvam.translate` |
| Reading a photo or PDF of a notice, job post or resume | **Document AI** | `sarvam.parse_document` |
| Working out why you're stuck, judging the ten-minute check-in, scoring mock answers | **Sarvam Prism** (Decisions API) | `brain.classify_reason`, `brain.made_progress`, `brain.grade_answer` |
| The second check of letters, emails and long messages | **Token Factory** (a different open model) | `brain.check_draft` |

Languages: English, Tamil, Hindi, Telugu, Kannada, Malayalam, Bengali, Marathi, Gujarati, Punjabi and Odia. The box works out which one you used, including Tamil or Hindi typed in English letters.

## Try it in two minutes

1. Type a few lines and press **Just add it**. Open one with the pencil, give it a date and press **Break it down for me**.
2. Press the mic and talk, or paste: *Leave letter to my HOD for 2 January. Split the Goa bill of 18,600 between four of us.* Then press the arrow.
3. Press **Do all**. Answer or skip the questions.
4. Press **Remind me** and turn on this device. Then close the tab and wait for the notification.
5. Open **Check and send** on the Goa bill.
6. Placement demo: on an empty list, press **A placement drive** under the box, then **Do this application**. It fills in a sample student and a sample campus notice. The student, college and company are all made up.

## Research behind it, and its limits

| Finding | What it shaped |
|---|---|
| Delay is closely tied to short-term mood repair ([Sirois & Pychyl, 2013](https://eprints.whiterose.ac.uk/id/eprint/91793/)) | "I can't start" asks why before anything else |
| Task aversiveness, low self-efficacy, delay and impulsiveness strongly predict procrastination ([Steel, 2007](https://prism.ucalgary.ca/handle/1880/47914)) | The four reasons it offers |
| CBT-style interventions reduced procrastination more than other kinds ([van Eerde & Klingsieck, 2018](https://dare.uva.nl/id/12627c11-4b2f-401a-b9fc-1a7ee4d7cf91)); overall benefits are small ([Rozental et al., 2018](https://www.frontiersin.org/articles/10.3389/fpsyg.2018.01588/full)) | Small concrete actions, gentle wording, modest claims |
| If-then plans had a medium-to-large effect on reaching goals (d = 0.65, Gollwitzer & Sheeran, 2006, [summary](https://www.socmot.uni-konstanz.de/sites/default/files/Gollwitzer_Oettingen_11_Planning_Goal_Striving.pdf)) | "Not today" asks exactly when and where, and a real notification follows |
| A pause with an option to back out cut target app opens by 57% over 6 weeks (280 people; the app's maker was involved, [PMC9974409](https://pmc.ncbi.nlm.nih.gov/articles/PMC9974409)) | The breath before the reasons |

Pendy's design is **informed by** this research. The studies did not test Pendy, and we don't claim it cures or has been shown to reduce procrastination.

Ideas borrowed from other apps: agent-loop safeguards from [nanobot](https://github.com/HKUDS/nanobot) (answer choices on questions, a guard against repeating the same tool call, one nudge when the model stops without finishing), step breakdown with a spice-style slider (Goblin Tools), a delay count (Amazing Marvin), preview-before-adding a scanned task (Todoist), a pause before acting (one sec), timed sessions (Focusmate).

## How it works

![How Pendy works, one messy sentence from start to finish](docs/how-it-works.png)

[![High-level design: nine numbered steps through the web app, the server and eight Sarvam products](docs/architecture.png)](docs/ARCHITECTURE.md)

The full design is in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

- **Agent runs live on the server.** `runs.py` records every event. The page follows a run and can rejoin it at the exact event it last saw, so a closed tab loses nothing.
- **Reminders are a sorted list of due times** in SQLite or Upstash Redis. `reminders.py` checks it every 20 seconds, removes an entry before sending so two servers never send twice, and nudges once more three hours later, never at night.
- **Notifications use Web Push**, encrypted for one browser. No account and no app install. On an iPhone, add Pendy to the Home Screen first.
- **Model answers are pinned down.** Days, times and task types are picked from fixed lists, because the model could otherwise loop on digits.

## Setup

You need Python 3.11+, [uv](https://docs.astral.sh/uv/), Node 20+ and a Sarvam API key from [indus.sarvam.ai](https://indus.sarvam.ai/key-management).

```bash
git clone https://github.com/Abiram08/Pendy.git
cd Pendy
cp .env.example .env        # then put your key in SARVAM_API_KEY

# backend (terminal 1)
cd backend
uv sync
uv run uvicorn app.main:app --reload --port 8000

# frontend (terminal 2)
cd frontend
npm install
npm run dev                 # open http://localhost:5173
```

Run the tests with `cd backend && uv run pytest`. They use a fake Sarvam and spend no credits.

### Deploy

The `Dockerfile` builds the React app and serves it from FastAPI on one port:

```bash
docker build -t pendy .
docker run -p 8000:8000 -e SARVAM_API_KEY=your_key pendy   # open http://localhost:8000
```

On Render, `render.yaml` sets this up. It asks for `SARVAM_API_KEY` and an `INVITE_CODE`. Two limits of a free host matter here:
- **It sleeps after a quiet spell**, and a sleeping server can't send reminders. Late ones go out when it wakes. Use an always-on plan for reminders on time.
- **It has no lasting disk.** After a restart, Pendy asks each open page for its reminders again. Add Upstash to keep them without that.

### Environment variables

| Name | Default | Purpose |
|---|---|---|
| `SARVAM_API_KEY` | (required) | Your Sarvam key. Never commit it. |
| `DAILY_CALL_CAP` | `1500` | Total Sarvam calls per day across all visitors |
| `INVITE_CODE` | empty | When set, only links ending in `?code=<it>` can use the AI. Others can look around. |
| `PENDY_SECRET` | made from the Sarvam key | Signs push notifications. Render makes one up. |
| `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` | empty | Keeps reminders and limits across restarts |
| `BREVO_API_KEY`, `MAIL_FROM` | empty | Turns on email reminders. Hidden until both are set. |
| `APP_URL` | Render's address | Links in emails |
| `CHAT_MODEL`, `CHECK_MODEL` | `sarvam-105b`, `deepseekv4.1-flash-1214` | Main model and second-check model |

## Protecting a shared key

The live link spends real credits, so the server has:

- **Limits per visitor, by the hour and by the day:** 40 and 150 AI calls, 12 and 30 agent runs, 30 and 100 voice calls, 6 and 15 document reads.
- **An optional invite code.** Set `INVITE_CODE`, and share the link as `https://your-app/?code=your-code`.
- **A daily cap on all calls**, reset at midnight India time. Without Upstash, it also starts again when a free server restarts.
- **Size limits:** files up to 5 MB, voice clips up to 3 MB.
- **A result cache,** so the sample post is read only once.

## Privacy

- Your tasks and profile stay in your browser. There is no login.
- What you say, and any file you add, goes to Sarvam to be read and drafted.
- Agent runs are kept on the server for two days so you can close the tab.
- If you switch reminders on, the server also keeps those tasks' titles, first steps and times under a random device name, plus your push address or confirmed email. *Turn everything off* deletes the addresses, so nothing more can reach you.
- Pendy only ever notifies you. It never messages anyone else.
- Use made-up documents when trying the demo.
