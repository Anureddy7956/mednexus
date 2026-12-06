"""Speech-to-text through Groq's hosted Whisper (OpenAI-compatible API).

Used before Gemini so voice input does not spend the small Gemini free-tier quota.
"""

import logging
from typing import Optional

import httpx

from .config import settings

log = logging.getLogger(__name__)

GROQ_URL = "https://api.groq.com/openai/v1/audio/transcriptions"
GROQ_LANG = {"en": "en", "kn": "kn", "hi": "hi", "te": "te", "ta": "ta"}
# Groq picks the decoder from the file extension.
EXT = {"audio/mp4": "m4a", "audio/m4a": "m4a", "audio/x-m4a": "m4a", "audio/webm": "webm", "audio/wav": "wav",
       "audio/x-wav": "wav", "audio/mpeg": "mp3", "audio/mp3": "mp3", "audio/ogg": "ogg", "audio/flac": "flac"}


class GroqError(Exception):
    pass


def groq_configured() -> bool:
    return bool(settings().groq_api_key)


def groq_transcribe(audio: bytes, content_type: Optional[str], lang: str) -> str:
    s = settings()
    base = (content_type or "").split(";")[0].strip().lower()
    ext = EXT.get(base, "m4a")
    data = {"model": s.groq_stt_model, "response_format": "json", "temperature": "0"}
    if lang in GROQ_LANG:
        data["language"] = GROQ_LANG[lang]
    try:
        r = httpx.post(
            GROQ_URL,
            headers={"Authorization": f"Bearer {s.groq_api_key}"},
            data=data,
            files={"file": (f"voice.{ext}", audio, base or "audio/mp4")},
            timeout=30,
        )
    except httpx.HTTPError as e:
        raise GroqError(f"Groq unreachable: {e}") from e
    if r.status_code != 200:
        raise GroqError(f"Groq {r.status_code}: {r.text[:300]}")
    return (r.json().get("text") or "").strip()
