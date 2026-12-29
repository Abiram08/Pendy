import os
from pathlib import Path

from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parents[2]
load_dotenv(ROOT / ".env")
load_dotenv(ROOT / "backend" / ".env")

SARVAM_API_KEY = os.getenv("SARVAM_API_KEY", "").strip()
BASE_URL = "https://api.sarvam.ai"

CHAT_MODEL = os.getenv("CHAT_MODEL", "sarvam-105b")
CHAT_MODEL_FAST = "sarvam-105b-conversations"
CHECK_MODEL = os.getenv("CHECK_MODEL", "deepseekv4.1-flash-1214")
DECISION_MODEL = "sarvam-prism"
STT_MODEL = "saaras:v4"
TTS_MODEL = "bulbul:v3"
TRANSLATE_MODEL = "sarvam-translate:v1"

DAILY_CALL_CAP = int(os.getenv("DAILY_CALL_CAP", "1500"))
# When set, only people who opened the link with ?code=<this> can spend credits. Everyone else can still look around.
INVITE_CODE = os.getenv("INVITE_CODE", "").strip()

# Where reminders, finished runs and limits live. Upstash keeps them across restarts; without it, a local file.
UPSTASH_URL = os.getenv("UPSTASH_REDIS_REST_URL", "").strip()
UPSTASH_TOKEN = os.getenv("UPSTASH_REDIS_REST_TOKEN", "").strip()
DB_PATH = os.getenv("PENDY_DB", str(ROOT / "backend" / "pendy.db"))

# Signs push notifications. Render makes one up; without it, the Sarvam key stands in, so it is never a public default.
SECRET = os.getenv("PENDY_SECRET", "").strip() or f"pendy:{SARVAM_API_KEY}"
APP_URL = (os.getenv("APP_URL") or os.getenv("RENDER_EXTERNAL_URL") or "").rstrip("/")

# Email reminders are offered only when both are set.
BREVO_API_KEY = os.getenv("BREVO_API_KEY", "").strip()
MAIL_FROM = os.getenv("MAIL_FROM", "").strip()
MAIL_READY = bool(BREVO_API_KEY and MAIL_FROM)
MAIL_URL = "https://api.brevo.com/v3/smtp/email"

IST_OFFSET = 19800  # India is UTC+5:30; the host's clock is not

MAX_DOC_BYTES = 5 * 1024 * 1024
MAX_AUDIO_BYTES = 3 * 1024 * 1024

FRONTEND_DIST = ROOT / "frontend" / "dist"

# Codes Pendy offers. Dictate spells Odia as or-IN; every other API uses od-IN.
LANGUAGES = {
    "en-IN": "English",
    "ta-IN": "Tamil",
    "hi-IN": "Hindi",
    "te-IN": "Telugu",
    "kn-IN": "Kannada",
    "ml-IN": "Malayalam",
    "bn-IN": "Bengali",
    "mr-IN": "Marathi",
    "gu-IN": "Gujarati",
    "pa-IN": "Punjabi",
    "od-IN": "Odia",
}


def lang_name(code: str) -> str:
    return LANGUAGES.get(code, "English")


def odia_alt(code: str) -> str:
    return "or-IN" if code == "od-IN" else code
