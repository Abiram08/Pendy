# Pendy

**A stop-procrastinating agent for students: the everyday tasks they keep putting off, and placement prep. Pendy does the work first, so you only have to check it and send it.**

Built for the Sarvam Year-End Hackathon, track **Stop Procrastinating**: *"Build an agent that gets everyday tasks done for you."*

- Live link: _coming soon_
- Demo video: _coming soon_

## The problem

Placement season is a pile of tasks students keep delaying: the internship form, the cover letter, the cold email to a senior, the graph problems, the system design basics, the mock interview. Each one has a boring setup step (read the post, check eligibility, work out what to write, pick what to practise) and that setup is exactly where people stall. A tracker or a reminder doesn't remove it.

Pendy is not a job tracker and not a LeetCode app. It removes the setup, so starting takes one click.

## What Pendy does

**Start here: brain dump.** Type or say everything you're putting off in one go, in any language. For example: *"leave letter to my HOD for 2 and 3 January, pay the hostel fee by Friday, split the Goa bill of 18,600 between four of us, reply to my landlord in Hindi about the tap, revise DBMS for Monday."* Pendy (Sarvam 105B):
- splits it into separate tasks, with the deadline only when you said one (weekdays are calculated exactly in code, not guessed by the model);
- marks each one **Pendy does it** (anything that is writing: letters, emails, replies, bill splits, plans, translations) or **needs you** (paying, studying, going somewhere);
- for its own tasks, starts the agent straight away, one after another, while you watch them tick off: the bill split comes back as ₹4,650 each with a WhatsApp message ready, the landlord reply in Hindi, the leave letter drafted and checked;
- for yours, gives a tiny first step and a spoken reminder the evening before the deadline.

If a task needs something only you know (your name, a flat number), the agent stops and asks instead of making it up, and the task shows "Pendy needs you".

**The agent shows its plan.** Every run starts with a short plan. Each of Pendy's steps is ticked off only when it has really done it (written the draft, done the sum, prepared the message), and the steps that are yours wait with "Your turn".

**1. Set up once.** Add your resume (paste it or upload the PDF), target role and the topics you keep avoiding. It stays in your browser.

**2. Drop in a job post.** Paste a job link from any board (Internshala, Unstop, a company careers page...), paste the text, or upload a screenshot or PDF. Without being asked, Pendy:
- finds the deadline, exactly as written, and never guesses one;
- checks each eligibility rule against your resume: meets, doesn't meet, or "not in your resume";
- lists the skills the post wants that your resume doesn't show;
- starts drafting the cover letter or cold email the post asks for, with the right address and subject line;
- asks you only for what it doesn't have, with tap-to-answer choices, voice or text in your language;
- has a second model check the draft against the post *and* your resume, so it can't invent marks, projects or dates;
- adds follow-ups (for example "practise Docker basics") and a spoken reminder before the deadline.

**3. Send it now.** Most applications don't die at the start; they die "ready but not sent". When the draft is ready, one button opens a five-minute sprint:
- **Fill the blanks**: anything Pendy left as a placeholder (like *[your GitHub link]*, because it never invents facts) must be filled before you can go on;
- **Read it once**: the email as it will go out, with the second-check result, and a Sarvam voice that reads it back to you (hearing it catches what reading misses);
- **Send it**: your own email opens with the address, subject and text filled in, plus a reminder to attach your resume;
- **Did it go?** Yes, and Pendy celebrates and books a follow-up for a week later, which the agent can draft for you.

"I'm stuck" is always one tap away: *it's not good enough* shows what was checked and lets you change one line, *what if they say no* gets two honest sentences, and *not right now* asks for an exact time and sets a spoken reminder. When that reminder fires, the sprint opens by itself. If an application sits ready for a day, Pendy books a send slot without being asked.

**Your applications** on the home screen shows every job as three steps (prepared, sent, followed up) with the one button that moves it on.

**4. Today's 3.** Each day Pendy picks three things: one application (Sarvam Prism chooses the one with the nearest real deadline), one coding problem from your weak topics (a link you open and mark done), and one 5-minute concept it teaches in your language.

**5. Later asks why.** Press Later on anything and Pendy pauses, asks why, and helps with that reason:

| You say | Pendy does |
|---|---|
| It's too big | Shows **one tiny first step**. A "how much are you dreading it?" slider sets how small. |
| I don't know how | **The agent does it for you**: drafts it, checks it, gets it ready to send. |
| I don't feel like it | Starts a **10-minute session** with a spoken pep line, then a **voice check-in**. |
| Not today | Asks **exactly when and where**, and makes an if-then plan with a reminder and a calendar file. |

**6. Voice mock.** Pendy asks one short interview question out loud in your language. You answer out loud; Prism scores it and Pendy tells you what went well, what to fix, and a stronger 30-second answer.

**7. Progress.** Finishing, starting and practising earn sparks, levels, a streak and badges. The Wins page counts applications drafted, problems solved, concepts learned and mock answers.

**8. Memory.** When you answer one of the agent's questions (your college name, your availability), Pendy saves it so it never asks again. You can see, edit or delete everything it remembers in your profile.

**9. Routines.** While Pendy is open, it works on its own. If you come back later, it catches up first.
- **Morning briefing**, read aloud: what's due and what to do first.
- **Evening wrap-up**: unfinished practice moves to tomorrow, and you get a short recap.
- **Deadline watch**: it sets a reminder when an application is two days from its deadline.
- **Ready-but-unsent watch**: an application prepared more than a day ago and still not sent gets a five-minute send slot.

Everything it did shows up under "Pendy did this for you".

Pendy never sends, submits or applies for you. It gets everything ready; you review it and make the final click. There's no job scraping and no LeetCode login: Pendy opens only the one link you paste (most boards publish the job as structured JobPosting data, which Pendy reads), and if a page needs a login you paste the text instead. Addresses and links are only used if they appear word for word in the post.

### The demo flow (made-up data)

1. **Set up your profile** and click **Use the sample student**.
2. **Add a job post** and click **use sample PDF** (a fictional internship at "Nimbus Ledger Technologies", due 8 January 2027).
3. Pendy reads it. With the sample data you should see: deadline 8 January; B.Tech IT 2027 meets the branch and batch rule; CGPA 7.8 meets 7.0; "full time May to July" is not in the resume; Docker is missing.
4. The agent asks only for what it lacks, such as your college name in the subject line or your availability, answered by voice in Tamil.
5. It writes a cover letter under 250 words, the second check passes, and the email to the post's address is ready with the exact subject format.
6. Today's 3 shows that application, a graphs problem and a 5-minute concept. Try the voice mock.

### Reminders and rewards

- **Spoken reminders.** Type `Revise graphs @friday 5pm` or set a time on any task. Pendy shows a notification and says a short nudge out loud in your language.
- **Sparks.** Start +5, plan +3, mock answer +8, finish +10, before the deadline +5, plus +5 for each time you'd pushed it to Later (up to 3).
- **Your own reward.** Give a task a treat; it unlocks when you're done ([temptation bundling](https://doi.org/10.1287/mnsc.2013.1784)).
- **Badges and a pixel buddy** who looks happy, sleepy or worried depending on how your day is going.

## Which Sarvam product does what

Every product below backs a visible feature. There are no dummy calls.

| # | Feature in Pendy | Sarvam product | Where in code |
|---|---|---|---|
| 1 | **The agent** (tool calling), reading job posts against your resume, today's concept, lessons, mock questions and feedback, tiny steps, if-then plans | **Sarvam 105B** | `backend/app/agent.py`, `backend/app/brain.py` |
| 2 | Which application to do today, deadline urgency, scoring mock answers, sorting your Later reason, judging the 10-minute check-in | **Sarvam Prism** (Decisions API) | `brain.pick_application`, `brain.urgency`, `brain.grade_answer`, `brain.classify_reason`, `brain.made_progress` |
| 3 | Reading job post screenshots/PDFs and resume PDFs | **Document AI** (Parse) | `sarvam.parse_document` |
| 4 | Answering the agent's questions, mock answers, your Later reason, the check-in | **Saaras v4** (speech to text) | `sarvam.speech_to_text` |
| 5 | Mock questions and feedback, lessons, reminders, summaries read aloud | **Bulbul** (text to speech) | `sarvam.text_to_speech` |
| 6 | Reading a draft or summary in your language, and the agent's translate tool | **Sarvam Translate** + language identification | `sarvam.translate`, `sarvam.detect_language` |
| 7 | Dictating more of your cover letter as clean, ready-to-send text | **Dictate** | `sarvam.dictate` |
| 8 | Second-model check of every draft against the post and your resume | **Token Factory** (a different open model) | `brain.check_draft` |
| 9 | Dubbing a short tutorial you've been avoiding into your language | **Content Studio dubbing** | `sarvam.dub_start`, `sarvam.dub_status` |

The live voice check-in, spoken reminders and the morning and evening briefings use `sarvam-105b-conversations` for fast replies.

### Languages

English, Tamil, Hindi, Telugu, Kannada, Malayalam, Bengali, Marathi, Gujarati, Punjabi and Odia. Pick yours in the sidebar. It sets the voice-input language, the language Pendy speaks and writes steps, questions and plans in, and the language of explanations. Saaras, Bulbul, Translate, Dictate, Document AI and dubbing all list these 11 languages in their docs.

## Research behind it, and its limits

| Finding | What it shaped |
|---|---|
| Delay is closely tied to short-term mood repair ([Sirois & Pychyl, 2013](https://eprints.whiterose.ac.uk/id/eprint/91793/)) | Ask why before snoozing |
| Task aversiveness, low self-efficacy, delay and impulsiveness strongly predict procrastination ([Steel, 2007](https://prism.ucalgary.ca/handle/1880/47914)) | The four Later answers |
| CBT-style interventions reduced procrastination more than other kinds ([van Eerde & Klingsieck, 2018](https://dare.uva.nl/id/12627c11-4b2f-401a-b9fc-1a7ee4d7cf91)); overall benefits are small ([Rozental et al., 2018](https://www.frontiersin.org/articles/10.3389/fpsyg.2018.01588/full)) | Small concrete actions, gentle wording, modest claims |
| If-then plans had a medium-to-large effect on reaching goals (d = 0.65, Gollwitzer & Sheeran, 2006, [summary](https://www.socmot.uni-konstanz.de/sites/default/files/Gollwitzer_Oettingen_11_Planning_Goal_Striving.pdf)) | "Not today" asks exactly when and where |
| A pause with an option to back out cut target app opens by 57% over 6 weeks (280 people; the app's maker was involved, [PMC9974409](https://pmc.ncbi.nlm.nih.gov/articles/PMC9974409)) | The breath before the Later reasons |

Pendy's design is **informed by** this research. The studies did not test Pendy, and we don't claim it cures or has been shown to reduce procrastination.

Ideas borrowed from other apps: agent-loop safeguards from [nanobot](https://github.com/HKUDS/nanobot) (answer choices on questions, a guard against repeating the same tool call, one nudge when the model stops without finishing), step breakdown with a spice-style slider (Goblin Tools), a delay count (Amazing Marvin), preview-before-adding a scanned task (Todoist), a pause before acting (one sec), timed sessions (Focusmate).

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

### One-service deploy

The interface uses [shadcn/ui](https://ui.shadcn.com) and Vercel's [AI Elements](https://ai-sdk.dev/elements) (Conversation, Message, Tool, Suggestion, Shimmer) on Tailwind CSS.

The `Dockerfile` builds the React app and serves it from FastAPI on one port:

```bash
docker build -t pendy .
docker run -p 8000:8000 -e SARVAM_API_KEY=your_key pendy   # open http://localhost:8000
```

On Render, `render.yaml` sets this up. Add `SARVAM_API_KEY` in the dashboard.

### Environment variables

| Name | Default | Purpose |
|---|---|---|
| `SARVAM_API_KEY` | (required) | Your Sarvam key. Never commit it. |
| `CHAT_MODEL` | `sarvam-105b` | Main model |
| `CHECK_MODEL` | `deepseekv4.1-flash-1214` | Second-check model on Token Factory |
| `DUBBING_ENABLED` | `1` | Set `0` to hide dubbing (about Rs 40 per minute per language) |
| `DAILY_CALL_CAP` | `1500` | Total Sarvam calls per day across all visitors |

## Protecting a shared key

The live link spends real credits, so the server has:

- **Per-visitor rate limits:** 60 AI calls, 25 agent runs and 60 voice calls an hour, 6 document reads an hour, 2 dubs a day.
- **A daily cap on all calls.**
- **Size limits:** files up to 5 MB, voice clips up to 30 seconds, videos up to 25 MB and 60 seconds.
- **A result cache,** so the sample job post and resume are only read once.

## Privacy

Your profile and tasks stay in your browser (localStorage). There's no login. The resume and job post are sent to Sarvam only to read and draft. A pasted job link is opened once by the server; private and local network addresses are refused. Pendy never sends anything to anyone: you review and send every draft yourself. Use made-up documents when trying the demo.
