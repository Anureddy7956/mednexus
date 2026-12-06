"""Speech-to-text through Groq's hosted Whisper (OpenAI-compatible API)."""

import logging
import string
import time
from typing import Optional

import httpx

from .config import settings
from .groq_client import GroqError, NotConfigured, _key  # noqa: F401

log = logging.getLogger(__name__)

GROQ_URL = "https://api.groq.com/openai/v1/audio/transcriptions"
GROQ_LANG = {"en": "en", "kn": "kn", "hi": "hi", "te": "te", "ta": "ta"}
# Groq picks the decoder from the file extension.
EXT = {
    "audio/mp4": "m4a",
    "audio/m4a": "m4a",
    "audio/x-m4a": "m4a",
    "audio/webm": "webm",
    "audio/wav": "wav",
    "audio/x-wav": "wav",
    "audio/mpeg": "mp3",
    "audio/mp3": "mp3",
    "audio/ogg": "ogg",
    "audio/flac": "flac",
}
HALLUCINATIONS = {"thank you", "thanks for watching", "you", "bye", "thank you for watching", "subtitles by"}
STT_HINT = (
    "Health conversation with an elderly person in India. Words: fever, high fever, cold, cough, "
    "headache, body pain, knee, swelling, swollen, vomiting, loose motions, dizziness, BP tablet, "
    "sugar tablet, doctor, hospital, first aid, medicine, strip."
)


def groq_transcribe(audio: bytes, content_type: Optional[str], lang: str) -> str:
    s = settings()
    key = _key()
    base = (content_type or "").split(";")[0].strip().lower()
    ext = EXT.get(base, "m4a")
    data = {"model": s.groq_stt_model, "response_format": "json", "temperature": "0", "prompt": STT_HINT}
    if lang in GROQ_LANG:
        data["language"] = GROQ_LANG[lang]
    def _post(model: str) -> httpx.Response:
        try:
            return httpx.post(
                GROQ_URL,
                headers={"Authorization": f"Bearer {key}"},
                data={**data, "model": model},
                files={"file": (f"voice.{ext}", audio, base or "audio/mp4")},
                timeout=30,
            )
        except httpx.HTTPError as e:
            raise GroqError(f"Groq unreachable: {e}") from e

    r = _post(s.groq_stt_model)
    if r.status_code == 429:
        time.sleep(2.0)
        r = _post("whisper-large-v3-turbo")
    if r.status_code != 200:
        raise GroqError(f"Groq {r.status_code}: {r.text[:300]}")
    text = (r.json().get("text") or "").strip()
    cleaned = text.lower().translate(str.maketrans("", "", string.punctuation)).strip()
    if not cleaned or (len(audio) < 32 * 1024 and cleaned in HALLUCINATIONS):
        return ""
    return text
