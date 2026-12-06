from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """All secrets come from the environment (.env in development). Never from the app."""

    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    gemini_api_key: str = ""
    gemini_model: str = "gemini-3.8-flash"
    gemini_fallback_model: str = "gemini-3.5-flash"  # tried when the main model is overloaded
    gemini_thinking_level: str = "LOW"  # LOW = fast, short answers (spoken aloud); MEDIUM/HIGH = slower
    internal_secret: str = ""  # shared with the Node backend; the mobile app never calls this service
    whisper_model: str = "small"  # used only if faster-whisper is installed
    use_paddleocr: bool = False  # set true after `pip install paddleocr paddlepaddle`


@lru_cache
def settings() -> Settings:
    return Settings()
