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

DUBBING_ENABLED = os.getenv("DUBBING_ENABLED", "1") == "1"
DAILY_CALL_CAP = int(os.getenv("DAILY_CALL_CAP", "1500"))

MAX_DOC_BYTES = 5 * 1024 * 1024
MAX_AUDIO_BYTES = 3 * 1024 * 1024
MAX_VIDEO_BYTES = 25 * 1024 * 1024

FRONTEND_DIST = ROOT / "frontend" / "dist"

# Codes Pendy offers. Dictate and Dubbing spell Odia as or-IN; every other API uses od-IN.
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
