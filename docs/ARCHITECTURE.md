# Architecture

![High-level design: nine numbered steps through the web app, the server and eight Sarvam products](architecture.png)

To edit it, open [architecture.excalidraw](architecture.excalidraw) at [excalidraw.com](https://excalidraw.com).

## The big picture

```mermaid
flowchart TB
  subgraph Browser["Browser: React app"]
    Box["One box: talk, type, attach"]
    List["Task list, kept in this browser"]
    Send["Check and send"]
    SW["Service worker: notifications"]
  end

  subgraph Server["Server: FastAPI, one container"]
    Guard["guard.py: limits, daily cap, invite code"]
    Brain["brain.py: sorting, checks, tiny steps"]
    Agent["agent.py: the tool loop"]
    Runs["runs.py: work that outlives the tab"]
    Rem["reminders.py: checks every 20 seconds"]
    Store[("SQLite or Upstash Redis")]
  end

  subgraph Sarvam["Sarvam APIs"]
    Saaras
    Doc["Document AI"]
    Big["Sarvam 105B"]
    TF["Token Factory: DeepSeek V4.1 Flash"]
    Prism["Sarvam Prism"]
    Bulbul
    Tr["Sarvam Translate"]
    Dictate
  end

  Box --> Guard
  List --> Guard
  Send --> Guard
  Guard --> Brain
  Guard --> Agent
  Guard -->|voice| Saaras
  Guard -->|photo or PDF| Doc
  Guard -->|read aloud| Bulbul
  Guard -->|my language| Tr
  Guard -->|say a line| Dictate
  Brain --> Big
  Brain -->|second check| TF
  Brain -->|pick a reason, score an answer| Prism
  Agent --> Big
  Agent -->|checks each draft| Brain
  Agent --> Runs
  Runs --> Store
  Rem --> Store
  Rem -->|Web Push| SW
  Send -->|filled in, the person presses send| Mail["Your Gmail or WhatsApp"]
```

## Where each Sarvam product is used

| # | Product | Model or endpoint | What you see | Code |
|---|---|---|---|---|
| 1 | Sarvam 105B | `/v2/chat/completions`, `sarvam-105b` and `sarvam-105b-conversations` | Sorting, the agent, lessons, reminder lines | `agent.py`, `brain.triage` |
| 2 | Token Factory | `/v2/chat/completions`, `deepseekv4.1-flash-1214` | "Second check passed", or a list of what's off | `brain.check_draft` |
| 3 | Sarvam Prism | `/v2/systemone`, `sarvam-prism` | The reason you're stuck, the check-in verdict, the mock score | `brain.classify_reason`, `made_progress`, `grade_answer` |
| 4 | Saaras | `/speech-to-text`, `saaras:v4` | Speaking your tasks and answers | `sarvam.speech_to_text` |
| 5 | Bulbul | `/text-to-speech`, `bulbul:v3` | "Hear it" on drafts, lessons and steps | `sarvam.text_to_speech` |
| 6 | Dictate | `/v2/dictate` | "Say what to add" on a draft | `sarvam.dictate` |
| 7 | Sarvam Translate | `/translate`, `sarvam-translate:v1` | "Understand it in தமிழ்" | `sarvam.translate` |
| 8 | Document AI | `/doc-ai/v1/job/parse` | Attaching a photo or PDF | `sarvam.parse_document` |

## One task, start to finish

"Split the Goa bill of 18,600 between four of us and send it on the group."

1. The browser records the voice. **Saaras** returns the text.
2. **Sarvam 105B** splits it into tasks and marks each one as Pendy's or yours. Days like "by Friday" are turned into dates by plain code.
3. You tick the task. The agent loop starts on the server, so closing the tab is fine.
4. The agent makes a plan, then calls `calculate`. The sum is done in Python: 18,600 / 4 = 4,650.
5. It calls `prepare_message`. Emails, letters and long messages go to a different model on **Token Factory**, which lists anything that doesn't match your words.
6. A notification says it's ready. You read it, or **Bulbul** reads it to you, and your own WhatsApp opens with the text filled in. You press send.

## Choices worth knowing

- **Code does what code is good at.** Sums, weekdays and detecting the script never depend on a model.
- **A dropped connection is retried** up to three times, so one bad moment doesn't end a run.
- **The key never leaves the server.** Every call passes through `guard.py` first.
- **Nothing is sent for you.** The server has no code that messages other people.
