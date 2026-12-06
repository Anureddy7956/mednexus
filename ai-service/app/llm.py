"""Thin wrapper around Gemini so the rest of the service never touches the SDK directly
(and tests can swap it for a fake)."""

from typing import Literal, Optional, Protocol

from pydantic import BaseModel, Field

from .config import settings
from .prompts import CHAT_SYSTEM, LANG_NAMES, OCR_SYSTEM, STT_PROMPT


class Action(BaseModel):
    label: str
    action: Literal["book", "remind", "sos"]


class ChatResult(BaseModel):
    reply: str
    severity: Optional[Literal["NOT_SERIOUS", "SEE_DOCTOR", "EMERGENCY"]] = None
    actions: list[Action] = Field(default_factory=list)
    doctor_summary: list[str] = Field(default_factory=list)
    suggestion: Optional[str] = None
    risk: Optional[Literal["CRITICAL", "MODERATE", "LOW"]] = None


class OcrResult(BaseModel):
    text: str
    title: str = ""
    strip_name: Optional[str] = None


class LLM(Protocol):
    def chat(self, lang: str, context: str, history: list[dict], user_input: str) -> ChatResult: ...
    def ocr(self, image: bytes, mime: str, kind: str) -> OcrResult: ...
    def transcribe(self, audio: bytes, mime: str, lang: str) -> str: ...


class NotConfigured(Exception):
    pass


class GeminiLLM:
    def __init__(self) -> None:
        from google import genai

        s = settings()
        if not s.gemini_api_key:
            raise NotConfigured("GEMINI_API_KEY is not set")
        from google.genai import types

        # 20 s per attempt and no hidden SDK retries: _generate() decides when to try the fallback
        # model, so the total wait stays under the backend's 50 s limit.
        self.client = genai.Client(
            api_key=s.gemini_api_key,
            http_options=types.HttpOptions(timeout=20000, retry_options=types.HttpRetryOptions(attempts=1)),
        )
        self.models = [m for m in (s.gemini_model, s.gemini_fallback_model) if m]
        self.thinking_level = s.gemini_thinking_level

    def _generate(self, contents, config):
        """Try the main model, then the fallback if Google reports overload/rate limits."""
        from google.genai import errors, types

        last: Exception | None = None
        for model in self.models:
            try:
                if self.thinking_level and config.thinking_config is None:
                    config.thinking_config = types.ThinkingConfig(thinking_level=self.thinking_level)
                return self.client.models.generate_content(model=model, contents=contents, config=config)
            except errors.APIError as e:
                if e.code not in (429, 500, 503, 504):
                    raise
                last = e
            except Exception as e:  # network timeout
                if "timeout" not in type(e).__name__.lower() and "timed out" not in str(e).lower():
                    raise
                last = e
        assert last is not None
        raise last

    def _json(self, system: str, contents, schema):
        from google.genai import types

        resp = self._generate(
            contents,
            types.GenerateContentConfig(
                system_instruction=system,
                temperature=0.2,
                response_mime_type="application/json",
                response_schema=schema,
            ),
        )
        return schema.model_validate_json(resp.text)

    def chat(self, lang, context, history, user_input):
        from google.genai import types

        contents = [
            types.Content(role="user" if m["role"] == "user" else "model", parts=[types.Part.from_text(text=m["text"])])
            for m in history
        ]
        contents.append(types.Content(role="user", parts=[types.Part.from_text(text=user_input)]))
        system = CHAT_SYSTEM.format(lang=LANG_NAMES.get(lang, "English"), context=context or "Not provided")
        return self._json(system, contents, ChatResult)

    def ocr(self, image, mime, kind):
        from google.genai import types

        parts = [types.Part.from_bytes(data=image, mime_type=mime), f"Document type hint: {kind}"]
        return self._json(OCR_SYSTEM, parts, OcrResult)

    def transcribe(self, audio, mime, lang):
        from google.genai import types

        resp = self._generate(
            [types.Part.from_bytes(data=audio, mime_type=mime), STT_PROMPT.format(lang=LANG_NAMES.get(lang, "English"))],
            types.GenerateContentConfig(temperature=0),
        )
        text = (resp.text or "").strip()
        return "" if text.strip(" .").upper() == "NO_SPEECH" else text


_llm: Optional[LLM] = None


def get_llm() -> LLM:
    global _llm
    if _llm is None:
        _llm = GeminiLLM()
    return _llm


def set_llm(llm: Optional[LLM]) -> None:
    """For tests."""
    global _llm
    _llm = llm
