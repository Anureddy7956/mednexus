import re
from functools import lru_cache

from pydantic import field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """All secrets come from the environment (.env in development). Never from the app."""

    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    gemini_api_key: str = ""
    gemini_model: str = "gemini-3.8-flash"
    gemini_fallback_model: str = "gemini-3.5-flash"  # tried when the main model is overloaded
    gemini_thinking_level: str = "LOW"  # LOW = fast, short answers (spoken aloud); MEDIUM/HIGH = slower
    groq_api_key: str = ""  # speech-to-text via Groq Whisper (free plan); Gemini is the fallback
    groq_stt_model: str = "whisper-large-v3"  # most accurate for Kannada/Hindi/Telugu/Tamil
    groq_chat_model: str = "openai/gpt-oss-120b"  # supports strict JSON schema; empty = chat uses Gemini only
    groq_reasoning_effort: str = "low"  # low = fast replies (gpt-oss models only)
    internal_secret: str = ""  # shared with the Node backend; the mobile app never calls this service
    whisper_model: str = "small"  # used only if faster-whisper is installed
    use_paddleocr: bool = False  # set true after `pip install paddleocr paddlepaddle`

    @field_validator("gemini_api_key", "gemini_model", "gemini_fallback_model", "groq_api_key", "groq_stt_model", "groq_chat_model")
    @classmethod
    def _clean(cls, v: str) -> str:
        """Forgive values pasted into a dashboard as `export KEY="value"`, with quotes or spaces."""
        v = v.strip()
        if v.startswith("export "):
            v = v[len("export "):].strip()
        v = re.sub(r"^[A-Z][A-Z0-9_]*=", "", v).strip()
        return v.strip("\"'").strip()


@lru_cache
def settings() -> Settings:
    return Settings()
