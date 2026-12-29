import asyncio
from datetime import date
from urllib.parse import quote
import json
import time
import uuid
from base64 import urlsafe_b64encode

import http_ece
import httpx
import pytest
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import ec
from fastapi.testclient import TestClient

from app import agent, brain, guard, notify, reminders, runs, sarvam
from app.main import app


def call(name, **args):
    return {"id": f"c-{name}-{uuid.uuid4().hex[:4]}", "function": {"name": name, "arguments": json.dumps(args)}}


@pytest.fixture
def script(monkeypatch):
    """Plays a fixed list of model turns and records what the model was sent."""
    seen = []

    def use(*turns):
        left = list(turns)

        async def fake(messages, tools, **_):
            seen.append(json.loads(json.dumps(messages)))
            return {"content": "", "tool_calls": [left.pop(0)], "finish_reason": "tool_calls"}

        monkeypatch.setattr(sarvam, "chat_tools", fake)

    async def silent(*_):
        return "mp3"

    async def line(title, step, reward, lang):
        return f"nudge: {title}"

    monkeypatch.setattr(sarvam, "text_to_speech", silent)

    async def fine(*_):
        return {"ok": True, "issues": [], "summary": "ok"}

    monkeypatch.setattr(brain, "check_draft", fine)
    monkeypatch.setattr(brain, "reminder_line", line)
    return use, seen


@pytest.fixture
def sent(monkeypatch):
    out = []

    def fake_push(sub, message):
        out.append(message)
        return True

    monkeypatch.setattr(notify, "_push", fake_push)
    return out


@pytest.fixture
def client():
    guard.LIMITS["agent"] = [(50, 3600)]
    with TestClient(app) as c:
        yield c


SUB = {"endpoint": "https://fcm.googleapis.com/fcm/send/abc", "keys": {"p256dh": "x", "auth": "y"}}


def lines(r):
    return [json.loads(x) for x in r.text.splitlines()]


def test_agent_does_a_bill_split(client, script):
    use, _ = script
    use(
        call("make_plan", steps=[{"step": "Split it", "by": "calculate"}, {"step": "Write it", "by": "prepare_message"}]),
        call("calculate", expression="18600/4"),
        call("prepare_message", channel="whatsapp", to="", subject="", body="4650 each"),
        call("finish", summary="Done.", next_step="Send it."),
    )
    events = lines(client.post("/api/agent", json={"goal": "Split 18600 four ways"}))
    assert [e["type"] for e in events if e["type"] not in ("thinking", "tool")] == ["run", "plan", "calc", "message", "done", "state"]
    assert next(e for e in events if e["type"] == "calc")["result"] == "4650"


def test_made_up_address_is_refused_and_given_one_is_kept(client, script):
    use, _ = script
    use(
        call("prepare_message", channel="email", to="made@up.com", subject="Hi", body="x"),
        call("prepare_message", channel="email", to="real@bank.com", subject="Hi", body="x"),
        call("finish", summary="ok", next_step=""),
    )
    events = lines(client.post("/api/agent", json={"goal": "Email real@bank.com about my card"}))
    assert [e["to"] for e in events if e["type"] == "message"] == ["real@bank.com"]


def test_message_cannot_point_at_a_letter_that_is_not_attached(client, script):
    use, _ = script
    use(
        call("prepare_message", channel="email", to="", subject="Leave", body="Please find attached my leave letter."),
        call("prepare_message", channel="email", to="", subject="Leave", body="I request leave on 2 January."),
        call("finish", summary="ok", next_step=""),
    )
    events = lines(client.post("/api/agent", json={"goal": "Leave letter"}))
    assert [e["body"] for e in events if e["type"] == "message"] == ["I request leave on 2 January."]


def test_letter_in_an_email_loses_its_paper_header_and_gets_checked(client, script):
    use, _ = script
    paper = "To\nThe HOD\n\nDate: 29 December 2026\nSubject: Leave\n\nRespected Dr. Meena,\n\nPlease grant me leave.\n\nArjun"
    use(
        call("prepare_message", channel="email", to="", subject="Leave", body=paper),
        call("finish", summary="ok", next_step=""),
    )
    m = next(e for e in lines(client.post("/api/agent", json={"goal": "Leave letter"})) if e["type"] == "message")
    assert m["body"].startswith("Respected Dr. Meena,") and m["check"]["ok"]


def test_a_draft_full_of_blanks_is_sent_back_once(client, script):
    use, seen = script
    holes = "Dear Sir, [Your Name] [Roll No] [Class] [Department]"
    use(
        call("prepare_message", channel="email", to="", subject="x", body=holes),
        call("prepare_message", channel="email", to="", subject="x", body="Dear Sir, [Your Name]"),
        call("finish", summary="ok", next_step=""),
    )
    events = lines(client.post("/api/agent", json={"goal": "x"}))
    assert [e["body"] for e in events if e["type"] == "message"] == ["Dear Sir, [Your Name]"]
    assert "4 blanks" in seen[1][-1]["content"]


def test_drafts_carry_no_emoji_or_made_up_promise():
    body = "Dear Sir,\n\nI need leave on 2 January. I will catch up on any missed coursework.\n\nThank you 🙏🏽"
    assert agent._own_words(body, "leave letter") == "Dear Sir,\n\nI need leave on 2 January.\n\nThank you"
    assert "catch up" in agent._own_words(body, "tell him I'll catch up")
    # The invisible joiners inside Indian scripts must survive.
    assert agent._own_words("क्\u200dष ക്\u200d", "") == "क्\u200dष ക്\u200d"


def test_retry_after_a_broken_answer_repairs_the_history(client, script):
    use, seen = script
    ask = call("ask_user", questions=[{"id": "a", "question": "When?", "hint": ""}])
    use(call("finish", summary="ok", next_step=""))
    history = [{"role": "user", "content": "Task"}, {"role": "assistant", "content": "", "tool_calls": [{**ask, "type": "function"}]}]
    client.post("/api/agent", json={"goal": "x", "messages": history})
    assert seen[0][-1]["role"] == "tool" and seen[0][-1]["tool_call_id"] == ask["id"]


def test_run_survives_a_closed_page_then_replays_and_notifies(sent):
    async def go():
        device = str(uuid.uuid4())
        await notify.add_subscription(device, SUB, "en-IN")
        ended = asyncio.Event()

        async def work():
            for i in range(4):
                await asyncio.sleep(0.02)
                yield {"type": "say", "text": str(i)}

        async def on_end(run):
            assert not run.watched
            await notify.deliver(device, title="Ready", body="x", kind="agent")
            ended.set()

        run = runs.start(work(), on_end)
        page = await runs.follow(run.id)
        first = await anext(page)
        await page.aclose()  # the tab closes
        await asyncio.wait_for(ended.wait(), 2)
        rest = [e["text"] async for e in await runs.follow(run.id, 1)]
        return first["text"], rest

    assert asyncio.run(go()) == ("0", ["1", "2", "3"])
    assert sent[0]["kind"] == "agent"


def test_reminder_fires_once_then_one_more_and_buttons_work(script, sent):
    async def go():
        device = str(uuid.uuid4())
        await notify.add_subscription(device, SUB, "ta-IN")
        await reminders.remember(device, {"id": "t1", "title": "Pay fee", "at": time.time() - 1, "state": "you"}, "ta-IN")
        await asyncio.gather(reminders.tick(), reminders.tick())  # two servers at once
        assert len(sent) == 1 and sent[0]["body"] == "nudge: Pay fee"
        await reminders.act(device, "t1", "done")
        assert await reminders.inbox(device) == [{"id": "t1", "done": True}]
        assert await reminders.inbox(device) == []
        # Cancelled reminders never fire.
        await reminders.remember(device, {"id": "t2", "title": "X", "at": time.time() - 1, "state": "you"}, "en-IN")
        await reminders.remember(device, {"id": "t2", "title": "X", "at": None}, "en-IN")
        await reminders.tick()
        assert len(sent) == 1

    asyncio.run(go())


def test_second_nudge_waits_for_morning():
    ten_pm_ist = 1767112200 - 19800 - (1767112200 - 19800 + 19800) % 86400 + 22 * 3600
    assert (reminders._waking(ten_pm_ist) + 19800) % 86400 / 3600 == 9
    noon = ten_pm_ist - 10 * 3600
    assert reminders._waking(noon) == noon


def test_push_is_encrypted_so_only_that_browser_can_read_it(monkeypatch):
    browser = ec.generate_private_key(ec.SECP256R1())
    raw = browser.public_key().public_bytes(serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint)
    b64 = lambda b: urlsafe_b64encode(b).rstrip(b"=").decode()  # noqa: E731
    auth = b"0123456789abcdef"
    got = {}

    class Ok:
        status_code, text, headers = 201, "", {}

    def post(url, data=None, headers=None, **_):
        got.update(data=data, headers=headers)
        return Ok()

    monkeypatch.setattr("pywebpush.requests.post", post)
    assert notify._push({"endpoint": SUB["endpoint"], "keys": {"p256dh": b64(raw), "auth": b64(auth)}}, {"title": "வணக்கம்"})
    assert json.loads(http_ece.decrypt(got["data"], private_key=browser, auth_secret=auth))["title"] == "வணக்கம்"
    assert notify.PUBLIC_KEY in got["headers"]["Authorization"] or notify.PUBLIC_KEY in str(got["headers"])


def test_push_address_must_be_a_real_push_service(client):
    bad = {**SUB, "endpoint": "https://fcm.googleapis.com.evil.test/x"}
    r = client.post("/api/remember/push", json={"device": str(uuid.uuid4()), "subscription": bad})
    assert r.status_code == 400
    assert not notify.valid_subscription({**SUB, "endpoint": "http://localhost/x"})


def test_visitor_limit_and_forged_ip(client, monkeypatch):
    monkeypatch.setitem(guard.LIMITS, "remember", [(3, 3600)])
    monkeypatch.setenv("RENDER", "true")
    body = {"device": str(uuid.uuid4()), "items": []}
    codes = [
        client.post("/api/remember", json=body, headers={"cf-connecting-ip": "9.9.9.9", "x-forwarded-for": f"1.1.1.{i}"}).status_code
        for i in range(5)
    ]
    assert codes == [200, 200, 200, 429, 429]


def test_calculate_refuses_code():
    assert agent.calculate("1,200 x 3") == "3600"
    assert agent.calculate("__import__('os')").startswith("error")


def test_big_sums_keep_every_rupee():
    assert agent.calculate("1234567.89 * 1") == "1234567.89"
    assert agent.calculate("18600/4") == "4650"
    assert agent.calculate("100/3") == "33.33"


def test_reminder_must_be_a_real_time_still_to_come(client, script):
    use, seen = script
    use(
        call("set_reminder", when="2020-01-01T09:00", note="x"),
        call("set_reminder", when="2099-02-31T09:00", note="x"),
        call("set_reminder", when="2099-02-28T09:00", note="x"),
        call("finish", summary="ok", next_step=""),
    )
    events = lines(client.post("/api/agent", json={"goal": "x"}))
    assert [e["when"] for e in events if e["type"] == "reminder"] == ["2099-02-28T09:00"]
    assert "passed" in seen[1][-1]["content"]


def test_badly_shaped_tool_arguments_do_not_end_the_run(client, script):
    use, _ = script
    use(
        call("add_subtasks", items=["buy stamps", {"title": "Sign it", "due": "2027-02-31"}]),
        {"id": "c1", "function": {"name": "calculate", "arguments": "[1]"}},
        call("make_plan", steps="none"),
        call("finish", summary="ok", next_step=""),
    )
    events = lines(client.post("/api/agent", json={"goal": "x"}))
    assert events[-1]["type"] == "state"
    assert next(e for e in events if e["type"] == "subtasks")["items"] == [{"title": "Sign it", "due": ""}]


@pytest.mark.parametrize(
    ("said", "guess", "expected"),
    [
        ("ଶୁକ୍ରବାର ସୁଦ୍ଧା ହଷ୍ଟେଲ ଫି ଦେବାକୁ ହେବ।", "te-IN", "od-IN"),
        ("शुक्रवारपर्यंत हॉस्टेलची फी भरायची आहे.", "mr-IN", "mr-IN"),
        ("मुझे फीस भरनी है।", "en-IN", "hi-IN"),
        ("Bank ku mail anuppanum", "ta-IN", "ta-IN"),
        ("Email the principal about my leave, அப்புறம் call", "en-IN", "en-IN"),
    ],
)
def test_letters_settle_the_language(said, guess, expected):
    assert brain.language_of(said, guess) == expected


def test_a_nudge_never_comes_back_for_a_task_ticked_off_meanwhile(monkeypatch, sent):
    async def go():
        device = str(uuid.uuid4())
        await notify.add_subscription(device, SUB, "en-IN")
        await reminders.remember(device, {"id": "t1", "title": "Pay", "at": time.time() - 1}, "en-IN")

        async def slow_line(*_):
            await reminders.act(device, "t1", "done")
            return "nudge"

        monkeypatch.setattr(brain, "reminder_line", slow_line)
        await reminders.tick()
        return await reminders.store.zdue(reminders.DUE, time.time() + 90000, 500), device

    left, device = asyncio.run(go())
    assert not [m for m in left if m.startswith(device)]


def test_no_internet_is_said_plainly(client, monkeypatch):
    class Down:
        async def request(self, *_, **__):
            raise httpx.ReadTimeout("x")

    monkeypatch.setattr(sarvam, "client", lambda: Down())
    r = client.post("/api/translate", json={"text": "hello there", "target": "ta-IN", "source": "en-IN"})
    assert r.status_code == 503 and "too long" in r.json()["detail"]


def test_browser_recordings_are_accepted(client, monkeypatch):
    got = {}

    class Reply:
        def json(self):
            return {"transcript": "ok", "language_code": "ta-IN"}

    async def fake(method, url, **kw):
        got["mime"] = kw["files"]["file"][2]
        return Reply()

    monkeypatch.setattr(sarvam, "_request", fake)
    client.post("/api/stt", files={"audio": ("clip.webm", b"x", "audio/webm;codecs=opus")})
    assert got["mime"] == "audio/webm"


@pytest.mark.parametrize(
    ("said", "expected"),
    [
        ("by Friday", "2027-01-01"),
        ("வெள்ளிக்கிழமைக்குள்ள", "2027-01-01"),
        ("शुक्रवार तक", "2027-01-01"),
        ("velli kizhamai kulla", "2027-01-01"),
        ("on Tuesday", "2027-01-05"),  # said on a Tuesday, means the next one
        ("நாளைக்கு", "2026-12-30"),
        ("tonight", "2026-12-29"),
        ("next Friday", ""),
        ("when it's sunny", ""),
        ("by 5 January", ""),
    ],
)
def test_days_are_read_in_any_language(said, expected):
    assert brain.day_named(said, date(2026, 12, 29)) == expected


def test_a_deadline_stays_with_its_own_task(monkeypatch):
    async def fake(*_, **__):
        blank = {"tags": [], "goal": "", "first_step": "", "remind_day": "", "remind_time": "", "due_month": "2027-01", "due_day": "8"}
        return {
            "language": "ta-IN", "summary": "",
            "items": [
                {**blank, "title": "ஓனருக்கு மெசேஜ்", "kind": "message_someone", "deadline_words": "வெள்ளிக்கிழமைக்குள்ள"},
                {**blank, "title": "call home", "kind": "pay", "deadline_words": "by Friday"},
                {**blank, "title": "கரண்ட் பில்", "kind": "pay", "deadline_words": "வெள்ளிக்கிழமைக்குள்ள"},
            ],
        }

    monkeypatch.setattr(sarvam, "chat", fake)
    out = asyncio.run(brain.triage("ஓனருக்கு மெசேஜ். வெள்ளிக்கிழமைக்குள்ள கரண்ட் பில்.", "2026-12-29", "09:00", "en-IN"))
    assert [i["due"] for i in out["items"]] == ["", "", "2027-01-01"]
    assert out["items"][1]["title"] == "Call home"


@pytest.mark.parametrize(
    ("said", "expected"),
    [
        ("Water the tulsi daily", "day"), ("every Sunday", "week"), ("each weekday", "weekday"), ("monthly rent", "month"),
        ("தினமும் செடிக்கு தண்ணி", "day"), ("ஒவ்வொரு ஞாயிறும்", "week"), ("हर महीने", "month"), ("हर सोमवार", "week"), ("har din", "day"),
        ("ప్రతి సోమవారం", "week"), ("প্রতিদিন", "day"), ("દર રવિવારે", "week"),
        ("by Friday", ""), ("reply to everyone on Sunday", ""), ("every form I missed", ""),
    ],
)
def test_how_often_is_read_in_any_language(said, expected):
    assert brain.how_often(said) == expected


def test_a_task_repeats_only_when_they_said_so(monkeypatch):
    async def fake(*_, **__):
        blank = {"tags": [], "goal": "", "first_step": "", "remind_day": "", "remind_time": "", "due_month": "", "due_day": "", "deadline_words": ""}
        return {
            "language": "en-IN", "summary": "",
            "items": [
                {**blank, "title": "Water the plants", "kind": "do_by_hand", "repeat": "day", "repeat_words": "every day"},
                {**blank, "title": "Call Amma", "kind": "phone_call", "repeat": "week", "repeat_words": "every Sunday"},
                {**blank, "title": "Pay the fee", "kind": "pay", "repeat": "month", "repeat_words": "monthly"},
            ],
        }

    monkeypatch.setattr(sarvam, "chat", fake)
    out = asyncio.run(brain.triage("Water the plants every day, call Amma every Sunday, pay the fee.", "2026-12-29", "09:00", "en-IN"))
    assert [(i["repeat"], i["due"]) for i in out["items"]] == [("day", "2026-12-29"), ("week", "2027-01-03"), ("", "")]


def test_a_blank_form_is_asked_for_again(monkeypatch):
    sent = []

    async def fake(method, path, **kw):
        sent.append(kw["json"])
        text = json.dumps({"title": "Apply", "skills": []} if len(sent) > 1 else {"title": "", "skills": []})

        class Reply:
            def json(self):
                return {"choices": [{"message": {"content": text}, "finish_reason": "stop"}]}

        return Reply()

    monkeypatch.setattr(sarvam, "_request", fake)
    out = asyncio.run(sarvam.chat([], schema={"type": "object"}, reasoning="low"))
    assert out["title"] == "Apply"
    assert [b["reasoning_effort"] for b in sent] == ["none", "none"]


def test_steps_come_back_clean(client, monkeypatch):
    async def fake(*_, **__):
        return {"steps": ["1. Open the notes", "- Read page one", "...", "", "3) Try 2 questions"]}

    monkeypatch.setattr(sarvam, "chat", fake)
    r = client.post("/api/steps", json={"title": "Revise DBMS"})
    assert r.json()["steps"] == ["Open the notes", "Read page one", "Try 2 questions"]


def test_page_is_told_when_the_server_forgot_it(client):
    body = {"device": str(uuid.uuid4()), "lang": "en-IN", "items": []}
    assert [client.post("/api/remember", json=body).json()["new"] for _ in range(2)] == [True, False]


def test_invite_only_blocks_spending_but_not_looking(client, script, monkeypatch):
    use, _ = script
    monkeypatch.setattr(guard.config, "INVITE_CODE", "மாம்பழம் 7")
    assert client.get("/api/health").json()["invite_only"] is True
    assert client.post("/api/agent", json={"goal": "x"}).status_code == 403
    assert client.post("/api/agent", json={"goal": "x"}, headers={"X-Pendy-Invite": "wrong"}).status_code == 403
    use(call("finish", summary="ok", next_step=""))
    assert client.post("/api/agent", json={"goal": "x"}, headers={"X-Pendy-Invite": quote("மாம்பழம் 7")}).status_code == 200


@pytest.mark.parametrize("drops, works", [(2, True), (3, False)])
def test_a_line_that_drops_mid_answer_is_tried_again(monkeypatch, drops, works):
    calls = 0

    async def flaky(method, url, **kwargs):
        nonlocal calls
        calls += 1
        if calls <= drops:
            raise httpx.ReadError("dropped")
        return httpx.Response(200, json={})

    async def no_wait(_):
        return None

    async def free():
        return None

    monkeypatch.setattr(sarvam.config, "SARVAM_API_KEY", "test")
    monkeypatch.setattr(sarvam, "client", lambda: type("C", (), {"request": staticmethod(flaky)}))
    monkeypatch.setattr(sarvam, "count_call", free)
    monkeypatch.setattr(sarvam.asyncio, "sleep", no_wait)
    if works:
        assert asyncio.run(sarvam._request("POST", "/x")).status_code == 200
    else:
        with pytest.raises(sarvam.SarvamError, match="can't be reached"):
            asyncio.run(sarvam._request("POST", "/x"))
    assert calls == 3
