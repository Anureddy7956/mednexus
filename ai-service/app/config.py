import re
from functools import lru_cache

from pydantic import field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """All secrets come from the environment (.env in development). Never from the app."""

    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    groq_api_key: str = ""  # Groq API key (free plan); used for chat, speech-to-text, and vision OCR
    groq_chat_model: str = "openai/gpt-oss-120b"  # supports strict JSON schema
    groq_fast_model: str = "openai/gpt-oss-20b"  # used by router and rewriter
    groq_stt_model: str = "whisper-large-v3"  # most accurate for Kannada/Hindi/Telugu/Tamil
    groq_vision_model: str = ""  # optional vision model; empty = local RapidOCR fallback
    groq_reasoning_effort: str = "low"  # low = fast replies (gpt-oss models only)
    internal_secret: str = ""  # shared with the Node backend; the mobile app never calls this service
    whisper_model: str = "small"  # used only if faster-whisper is installed

    @field_validator(
        "groq_api_key",
        "groq_chat_model",
        "groq_fast_model",
        "groq_stt_model",
        "groq_vision_model",
    )
    @classmethod
    def _clean(cls, v: str) -> str:
        """Forgive values pasted into a dashboard as `export KEY="value"`, with quotes or spaces."""
        v = v.strip()
        if v.startswith("export "):
            v = v[len("export ") :].strip()
        v = re.sub(r"^[A-Z][A-Z0-9_]*=", "", v).strip()
        return v.strip("\"'").strip()


@lru_cache
def settings() -> Settings:
    return Settings()
