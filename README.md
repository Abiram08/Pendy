# Pendy

**A website that helps you start the task you keep putting off.**

Built for the Sarvam Year-End Hackathon, track **Stop Procrastinating**.

- Live link: _coming soon_
- Demo video: _coming soon_

## The problem

To-do apps remind you, but they don't help you begin. People put off tasks that feel unpleasant, far away or beyond them, and one more reminder changes none of that. The tasks people put off most are often a notice, a form, a bill or a reply, and that's harder still when the paper is in English and you think in Tamil.

## The idea

You add a task by typing, speaking (in 11 languages) or scanning the paper. When you press **Later**, Pendy doesn't just snooze it. It pauses for a breath, asks *why*, and then helps with that reason:

| You say | Pendy does |
|---|---|
| It's too big | Shows **one tiny first step**. A "how much are you dreading it?" slider sets how small. |
| I don't know how | Asks for missing details (answer by voice in your language), then **writes the first draft**. A second model checks its dates and amounts. |
| I don't feel like it | Starts a **10-minute session** with a spoken pep line, then a **voice check-in**. |
| Not today | Asks **exactly when and where**, and turns it into an if-then plan with a calendar file. |

### Reminders that talk, and a reason to win

- **Spoken reminders.** Type `Pay fees @friday 5pm` or set a time in the task panel. At that time Pendy shows a notification and says a short nudge out loud in your language (Sarvam 105B writes it, Bulbul speaks it). An if-then plan sets its reminder automatically.
- **Sparks.** You earn points for moving, not only for finishing: start a task +5, make a plan +3, finish +10, before the deadline +5, plus +5 for each time you'd pushed it to Later (up to 3). Points build levels (Starter to Legend) and a daily streak.
- **Your own reward.** Give a task a treat ("When I finish, I get ☕ a chai break"). It stays locked until you're done, Pendy reminds you of it when you're stalling, and finishing unlocks it with a small celebration. This is temptation bundling: pairing a task you avoid with something you want ([Milkman et al., 2014](https://doi.org/10.1287/mnsc.2013.1784)).

You can also say the reason in your own words, in any language, and Pendy works out which of the four it is.

### The main flow (try it on the live link)

1. Click **Try it with a sample scholarship notice** (a made-up notice).
2. Pendy reads it, finds the deadline (5 January), what you'll need and how urgent it is.
3. Add the task, then press **Later** and pick **I don't know how**.
4. Answer the questions by voice, in Tamil or any other supported language.
5. Pendy writes the application letter, and a second model checks the dates, amounts and numbers.
6. Edit it, dictate more, read it in your language, download it, and mark it done.

## Which Sarvam product does what

Every product below backs a visible feature. There are no dummy calls.

| # | Feature in Pendy | Sarvam product | Where in code |
|---|---|---|---|
| 1 | Understand spoken tasks, read notices, tiny steps, questions, drafts, if-then plans | **Sarvam 105B** (chat completions) | `backend/app/brain.py` |
| 2 | Urgency score, sorting your reason into one of four, "did the session go well?" | **Sarvam Prism** (Decisions API) | `brain.urgency`, `brain.classify_reason`, `brain.made_progress` |
| 3 | Scan a notice, form or bill into a task | **Document AI** (Parse) | `sarvam.parse_document` |
| 4 | Speak a task, answers, your reason, the check-in | **Saaras v4** (speech to text) | `sarvam.speech_to_text` |
| 5 | Read steps, plans and summaries aloud, pep line, check-in reply | **Bulbul** (text to speech) | `sarvam.text_to_speech` |
| 6 | Read a draft or notice summary in your language | **Sarvam Translate** + language identification | `sarvam.translate`, `sarvam.detect_language` |
| 7 | Dictate more of your letter as clean, ready-to-send text | **Dictate** | `sarvam.dictate` |
| 8 | Second-model check of dates, amounts and numbers in a draft | **Token Factory** (a different open model) | `brain.check_draft` |
| 9 | Dub a short tutorial you've been avoiding into your language | **Content Studio dubbing** | `sarvam.dub_start`, `sarvam.dub_status` |

The live voice check-in uses `sarvam-105b-conversations` for a fast spoken reply.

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

Ideas borrowed from other apps: step breakdown with a spice-style slider (Goblin Tools), a delay count (Amazing Marvin), preview-before-adding a scanned task (Todoist), a pause before acting (one sec), timed sessions (Focusmate).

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

- **Per-visitor rate limits:** 60 AI calls and 60 voice calls an hour, 6 scans an hour, 2 dubs a day.
- **A daily cap on all calls.**
- **Size limits:** files up to 5 MB, voice clips up to 30 seconds, videos up to 25 MB and 60 seconds.
- **A result cache,** so the sample notice is only read once.

## Privacy

Tasks stay in your browser (localStorage). There's no login. Pendy never sends anything to anyone: you review and send every draft yourself. Use made-up documents when trying the demo.

## Known gaps

- **No reminder phone call (Voice Agents).** It needs an agent built in the Sarvam dashboard plus a telephony provider. Pendy uses a browser notification and a calendar file instead.
- **Cowork is not used.** It has no public API in the docs.
- **Plan reminders fire only while the tab is open.** The calendar file is the reliable reminder.
- **Long PDFs:** Document AI Parse handles up to 20 pages, and Pendy reads the first ~12,000 characters.
